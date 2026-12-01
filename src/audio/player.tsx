/**
 * The playback engine (spec §6.4's in-reader audio, §6.9's one shared engine).
 *
 * **One player, mounted above the tabs.** The reader and Listen are two entry
 * points to one queue, so a player owned by a tab would become two players
 * fighting over the speaker (`NAVIGATION.md`). M4's Listen surface plugs into
 * this provider rather than replacing it.
 *
 * Three things here are decisions rather than plumbing:
 *
 * - **The position is not React state.** Word-level highlight needs the
 *   playhead ten times a second; putting that in state would re-render every
 *   ayah card on screen ten times a second. So the coarse state (which ayah, is
 *   it playing) is React state and changes rarely, and the playhead goes into a
 *   tiny external store that only the ayah being recited subscribes to.
 * - **A local file is preferred silently.** Nothing in the reader asks whether
 *   a surah is downloaded; `localAyahUri` answers it per ayah, which is what
 *   makes §4.3's cache-as-you-play indistinguishable from a download except in
 *   its promise about the future.
 * - **The player claims what it recites.** §4.4 keeps `source` on the ledger so
 *   the same ayah is not counted twice when the reader and the player are both
 *   open; here that means playback records `listen` and the reader stops
 *   recording `read` for as long as audio is running.
 *
 * Errors are calm and specific (§9): "Audio for this surah isn't downloaded
 * yet" is a sentence; a rejected promise is not.
 */

import {
  setAudioModeAsync,
  useAudioPlayer,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { useQuranDb } from '@/quran/db';
import { useUserDb } from '@/user/db';
import { recordReadingRun } from '@/user/quran';

import { localAyahUri } from './files';
import { useAudioSettings, type RepeatMode } from './preferences';
import { loadRecitation, wordAt, type SurahRecitation } from './recitation';
import type { Reciter } from './reciters';
import {
  ayahAtMs,
  loadGaplessSurah,
  windowOf,
  wordAtMs,
  type GaplessSurah,
} from './surah-recitation';

// ---------------------------------------------------------------------------
// The playhead store
// ---------------------------------------------------------------------------

let positionMs = 0;
const positionListeners = new Set<() => void>();

function publishPosition(next: number): void {
  if (Math.abs(next - positionMs) < 1) return;
  positionMs = next;
  positionListeners.forEach((listener) => listener());
}

function subscribePosition(listener: () => void): () => void {
  positionListeners.add(listener);
  return () => {
    positionListeners.delete(listener);
  };
}

function readPosition(): number {
  return positionMs;
}

/**
 * The playhead, in milliseconds **on the current source's clock**.
 *
 * That is into the current ayah's file in `ayah` mode and into the whole surah
 * file in `surah` mode. The difference never has to be unpicked, because the
 * word timings are stored on the same clock in each case: `ayah_recitations`
 * measures from the start of the ayah and `surah_ayah_timings` measures from
 * the start of the surah. So a segment comparison is valid in both modes
 * without knowing which one it is in — which is the single property that keeps
 * two modes from becoming two engines.
 *
 * What is *not* portable is arithmetic that treats this as a fraction of an
 * ayah. In surah mode it reaches an hour and a half.
 *
 * Subscribe from the smallest component that needs it — in practice the one
 * ayah being recited. Everything else reads `usePlayback()`, which changes when
 * the ayah does and not before.
 */
export function usePlayheadMs(): number {
  return useSyncExternalStore(subscribePosition, readPosition, readPosition);
}

// ---------------------------------------------------------------------------
// The duration store
// ---------------------------------------------------------------------------
//
// Separate from the playhead and from React state on purpose. A scrubber needs
// the total as well as the position, but the total changes once per source
// while the position changes ten times a second — and putting it in the context
// would re-render every consumer of `usePlayback()` on a load.

let durationMs = 0;
const durationListeners = new Set<() => void>();

function publishDuration(next: number): void {
  if (Math.abs(next - durationMs) < 1) return;
  durationMs = next;
  durationListeners.forEach((listener) => listener());
}

function subscribeDuration(listener: () => void): () => void {
  durationListeners.add(listener);
  return () => {
    durationListeners.delete(listener);
  };
}

function readDuration(): number {
  return durationMs;
}

/**
 * The length of the current source, in milliseconds, or 0 before it loads.
 *
 * The player's own figure rather than the database's: QUL's `duration` column
 * disagrees with its own timings on 7 of Sudais's 114 surahs, by as much as two
 * minutes, so it is fit for a track list and not for a scrubber.
 */
export function useSourceDurationMs(): number {
  return useSyncExternalStore(subscribeDuration, readDuration, readDuration);
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

/** One ayah in the queue. Carries the corpus id so the ledger needs no lookup. */
export interface QueueItem {
  verseId: number;
  surah: number;
  ayah: number;
}

/**
 * Which of the reciter's two recordings is playing (§6.4 against §6.9).
 *
 * - `ayah` — one file per ayah, a queue, and advancing means loading the next
 *   file. What the reader wants: play from an ayah, repeat one, stop at the end
 *   of the surah.
 * - `surah` — one file for the whole surah, and an ayah is a *window* into it.
 *   Advancing is time passing; "next ayah" is a seek, not a load. What Listen
 *   wants: no seam between ayahs, and a scrubber over the real thing.
 *
 * The mode is set by how playback was started, not by which tab is open —
 * `playFrom` is ayah mode and `playSurah` is surah mode. It is exposed because
 * the UI legitimately differs: a scrubber over a surah is meaningful and a
 * scrubber over one ayah is not.
 */
export type PlaybackMode = 'ayah' | 'surah';

export interface PlaybackState {
  /** Null when nothing has been played this launch. */
  current: QueueItem | null;
  playing: boolean;
  /** True between pressing play and the first frame of audio. */
  loading: boolean;
  /** §9's calm, specific message, or null. */
  error: string | null;
  /** Null when this build carries no recitation data — see `preferences.ts`. */
  reciter: Reciter | null;
  repeat: RepeatMode;
  speed: number;

  mode: PlaybackMode;

  /** Plays from this ayah to the end of the surah, one file per ayah. */
  playFrom: (item: QueueItem, queue: readonly QueueItem[]) => void;
  /**
   * Plays a whole surah as one file (§6.9), optionally from an ayah inside it.
   *
   * **Falls back to the ayah queue when this reciter has no surah recording**,
   * which is most of them — QUL publishes the two separately. The surah still
   * plays, with a seam between ayahs, and `mode` says which happened rather
   * than the caller having to ask in advance.
   */
  playSurah: (surah: number, startAyah?: number) => void;
  /**
   * Seeks, in milliseconds on the current source's clock — so into the surah
   * file in surah mode and into the current ayah's file in ayah mode. Ignored
   * when nothing is playing.
   */
  seek: (ms: number) => void;
  toggle: () => void;
  pause: () => void;
  stop: () => void;
  next: () => void;
  previous: () => void;
  /** The word position being recited in `current`, or null between words. */
  wordPositionAt: (playhead: number) => number | null;
}

const PlaybackContext = createContext<PlaybackState | null>(null);

/**
 * Available everywhere below the root layout. Returns null above the provider
 * rather than throwing, so a screen can be written once and still render in a
 * context that has no audio — the design-check screens, and tests.
 */
export function usePlayback(): PlaybackState | null {
  return use(PlaybackContext);
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const settings = useAudioSettings();
  const quranDb = useQuranDb();
  const userDb = useUserDb();
  const player = useAudioPlayer(null, { updateInterval: 100 });

  const [current, setCurrent] = useState<QueueItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<PlaybackMode>('ayah');

  const queue = useRef<QueueItem[]>([]);
  const index = useRef(0);
  const recitation = useRef<SurahRecitation | null>(null);
  /**
   * The surah-mode source. Non-null exactly when `mode === 'surah'`, and held
   * in a ref rather than in state because the status listener reads it ten
   * times a second to answer "which ayah is this".
   */
  const gapless = useRef<GaplessSurah | null>(null);
  /** The ayah surah mode last reported, so a change can be detected without state. */
  const gaplessAyah = useRef<number | null>(null);
  /** `playSurah`'s fallback calls `playFrom`, which is declared after it. */
  const playFromRef = useRef<(item: QueueItem, items: readonly QueueItem[]) => void>(() => {});
  /** The ledger row this listening run is growing, and what it has covered. */
  const run = useRef<{ id?: string; verseIds: number[]; startedAt: number }>({
    verseIds: [],
    startedAt: 0,
  });

  // Background playback and lock-screen controls (§6.9). `doNotMix` is required
  // for the OS to associate its transport controls with this player at all.
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {
      // An audio session that will not configure is not worth failing a launch
      // over: playback still works, it just does not survive the lock screen.
    });
  }, []);

  useEffect(() => {
    player.setPlaybackRate(settings.speed, 'high');
  }, [player, settings.speed]);

  // ---- Advancing -----------------------------------------------------------

  const playIndex = useCallback(
    async (nextIndex: number) => {
      const item = queue.current[nextIndex];
      if (!item) {
        setPlaying(false);
        setLoading(false);
        return;
      }

      // Entering ayah mode. Dropping the surah source here rather than in each
      // caller is what guarantees the two modes' timings can never be mixed —
      // they are different recordings, and a stale window would drift the
      // highlight by up to a minute and a half.
      index.current = nextIndex;
      gapless.current = null;
      gaplessAyah.current = null;
      setMode('ayah');
      publishPosition(0);
      publishDuration(0);
      setCurrent(item);
      setError(null);
      setLoading(true);

      try {
        const reciter = settings.reciter;
        if (!reciter) throw new Error('no recitation data in this build');

        // Reading the corpus, not fetching — so this is a plain call and the
        // only thing left that can fail here is the audio itself.
        if (
          recitation.current?.surah !== item.surah ||
          recitation.current?.reciterKey !== reciter.key
        ) {
          recitation.current = loadRecitation(quranDb, reciter, item.surah);
        }
        const source =
          localAyahUri(reciter, item.surah, item.ayah) ??
          recitation.current.ayahs.get(item.ayah)?.url;

        if (!source) throw new Error('missing source');

        player.replace({ uri: source });
        player.setPlaybackRate(settings.speed, 'high');
        player.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
        setError(
          `Audio for surah ${item.surah} isn’t downloaded yet, and it can’t be reached right now.`
        );
      } finally {
        setLoading(false);
      }
    },
    [player, quranDb, settings.reciter, settings.speed]
  );

  /**
   * Starts the surah as one file (§6.9), or falls back to the ayah queue.
   *
   * The fallback is not a failure path: QUL publishes the two recordings
   * separately and most reciters have only one, so "this reciter has no gapless
   * recording" is an ordinary state. The surah still plays either way, and
   * `mode` reports which happened.
   */
  const playSurah = useCallback(
    (surah: number, startAyah?: number) => {
      const reciter = settings.reciter;
      if (!reciter) {
        setError('This build has no recitation data.');
        return;
      }

      const loaded = loadGaplessSurah(quranDb, reciter, surah);
      if (!loaded) {
        // No surah recording. Play it ayah by ayah instead — `AyahRecitation`
        // carries the corpus id, so the queue the ledger wants is already here.
        const ayahs: QueueItem[] = [...loadRecitation(quranDb, reciter, surah).ayahs.values()]
          .sort((a, b) => a.ayah - b.ayah)
          .map((entry) => ({ verseId: entry.verseId, surah, ayah: entry.ayah }));
        const start = ayahs.find((item) => item.ayah === (startAyah ?? ayahs[0]?.ayah));
        if (!start) {
          setError(`This build has no audio for surah ${surah}.`);
          return;
        }
        playFromRef.current(start, ayahs);
        return;
      }

      const window = startAyah ? windowOf(loaded, startAyah) : loaded.ayahs[0];
      if (!window) {
        setError(`There is no ayah ${startAyah} in surah ${surah}.`);
        return;
      }

      gapless.current = loaded;
      gaplessAyah.current = window.ayah;
      queue.current = [];
      index.current = 0;
      recitation.current = null;
      run.current = { verseIds: [], startedAt: Date.now() };

      setMode('surah');
      setCurrent({ verseId: window.verseId, surah, ayah: window.ayah });
      setError(null);
      setLoading(true);

      try {
        // No local-file check: §4.3 downloads one file per ayah, and a surah
        // recording has no entry in that layout. Gapless therefore always
        // streams for now — recorded here rather than silently.
        player.replace({ uri: loaded.url });
        player.setPlaybackRate(settings.speed, 'high');
        // Published before the first status update, so anything reading the
        // playhead between now and then sees this ayah rather than the last one.
        publishPosition(window.startMs);
        publishDuration(0);
        if (window.startMs > 0) player.seekTo(window.startMs / 1000);
        player.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
        setError(`Surah ${surah} can’t be reached right now.`);
      } finally {
        setLoading(false);
      }
    },
    [player, quranDb, settings.reciter, settings.speed]
  );

  /**
   * Records what has been recited, as one ledger row whose count grows — the
   * same shape as a dhikr sitting (§6.3) and a reading run (§6.4).
   */
  const countListened = useCallback(
    (item: QueueItem) => {
      if (run.current.verseIds.includes(item.verseId)) return;
      run.current.verseIds.push(item.verseId);

      run.current.id = recordReadingRun(userDb, {
        id: run.current.id,
        kind: 'listen',
        source: 'player',
        verseIds: run.current.verseIds,
        seconds: Math.round((Date.now() - run.current.startedAt) / 1000),
        surah: item.surah,
        ayah: item.ayah,
      });
    },
    [userDb]
  );

  const advance = useCallback(() => {
    const item = queue.current[index.current];
    if (item) countListened(item);

    if (settings.repeat === 'verse') {
      void playIndex(index.current);
      return;
    }

    const next = index.current + 1;
    if (next < queue.current.length) {
      void playIndex(next);
      return;
    }

    // End of the surah. `surah` loops it; anything else stops, because autoplay
    // that runs on into the next surah is a decision the user did not make.
    if (settings.repeat === 'surah' && queue.current.length > 0) {
      void playIndex(0);
      return;
    }
    setPlaying(false);
  }, [countListened, playIndex, settings.repeat]);

  // ---- Status --------------------------------------------------------------

  // The status listener is attached once per player and must not be torn down
  // whenever the repeat mode changes, so it reaches its callbacks through refs.
  const advanceRef = useRef(advance);
  useEffect(() => {
    advanceRef.current = advance;
  }, [advance]);

  const countListenedRef = useRef(countListened);
  useEffect(() => {
    countListenedRef.current = countListened;
  }, [countListened]);

  /**
   * Surah mode's whole advance mechanism, run on each status update.
   *
   * There is no queue and no load: the ayah is *derived* from the playhead, so
   * "advancing" is noticing that the derived answer changed. Three things
   * happen here and nothing else does:
   *
   * 1. **Repeat-one** is a seek backwards, because the ayah is a window rather
   *    than a file and there is nothing to replay. It is checked before the
   *    boundary below so a repeating ayah never counts twice.
   * 2. **The ayah that was left is counted**, once, on the same ledger row —
   *    §4.4's `source` keeps this from double-counting against the reader.
   * 3. **`setCurrent` only when the ayah actually changes.** This runs ten
   *    times a second; setting state unconditionally would re-render every
   *    consumer of `usePlayback()` at that rate, which is the exact thing the
   *    playhead store exists to avoid.
   */
  const tickSurah = useCallback(
    (playheadMs: number) => {
      const loaded = gapless.current;
      if (!loaded) return;

      if (settings.repeat === 'verse' && gaplessAyah.current !== null) {
        const window = windowOf(loaded, gaplessAyah.current);
        if (window && playheadMs > window.endMs) {
          player.seekTo(window.startMs / 1000);
          return;
        }
      }

      const window = ayahAtMs(loaded, playheadMs);
      // Null is the silence between ayahs. Holding the last answer through it
      // is right: the ayah has not changed, the reciter is breathing.
      if (!window || window.ayah === gaplessAyah.current) return;

      const left = gaplessAyah.current;
      if (left !== null) {
        const previous = windowOf(loaded, left);
        if (previous) {
          countListenedRef.current({
            verseId: previous.verseId,
            surah: loaded.surah,
            ayah: previous.ayah,
          });
        }
      }

      gaplessAyah.current = window.ayah;
      setCurrent({ verseId: window.verseId, surah: loaded.surah, ayah: window.ayah });
    },
    [player, settings.repeat]
  );


  /**
   * The end of the surah file. `surah` repeat starts it again; anything else
   * stops, because running on into the next surah is a decision the listener
   * did not make — the same rule ayah mode follows at the end of its queue.
   */
  const finishSurah = useCallback(() => {
    const loaded = gapless.current;
    if (!loaded) return;

    const last = gaplessAyah.current === null ? null : windowOf(loaded, gaplessAyah.current);
    if (last) {
      countListenedRef.current({
        verseId: last.verseId,
        surah: loaded.surah,
        ayah: last.ayah,
      });
    }

    if (settings.repeat === 'off') {
      setPlaying(false);
      return;
    }
    gaplessAyah.current = null;
    player.seekTo(0);
    player.play();
  }, [player, settings.repeat]);

  const tickSurahRef = useRef(tickSurah);
  useEffect(() => {
    tickSurahRef.current = tickSurah;
  }, [tickSurah]);

  const finishSurahRef = useRef(finishSurah);
  useEffect(() => {
    finishSurahRef.current = finishSurah;
  }, [finishSurah]);


  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
      const playheadMs = status.currentTime * 1000;
      publishPosition(playheadMs);
      publishDuration((status.duration ?? 0) * 1000);

      // Surah mode has no queue to advance through, so the two are exclusive.
      if (gapless.current) {
        tickSurahRef.current(playheadMs);
        if (status.didJustFinish) finishSurahRef.current();
        return;
      }
      if (status.didJustFinish) advanceRef.current();
    });
    return () => subscription.remove();
  }, [player]);

  // ---- Controls ------------------------------------------------------------

  const playFrom = useCallback(
    (item: QueueItem, items: readonly QueueItem[]) => {
      queue.current = [...items];
      run.current = { verseIds: [], startedAt: Date.now() };
      const start = Math.max(
        0,
        items.findIndex((entry) => entry.verseId === item.verseId)
      );
      void playIndex(start);
    },
    [playIndex]
  );

  const toggle = useCallback(() => {
    if (!current) return;
    if (player.playing) {
      player.pause();
      setPlaying(false);
    } else {
      player.play();
      setPlaying(true);
    }
  }, [current, player]);

  const pause = useCallback(() => {
    player.pause();
    setPlaying(false);
  }, [player]);

  const stop = useCallback(() => {
    player.pause();
    setPlaying(false);
    setCurrent(null);
    queue.current = [];
    gapless.current = null;
    gaplessAyah.current = null;
    setMode('ayah');
    run.current = { verseIds: [], startedAt: 0 };
    // The store holds the last source's offset otherwise, and in surah mode a
    // stale offset resolves to a real-looking ayah of a surah nobody is playing.
    publishPosition(0);
    publishDuration(0);
  }, [player]);

  /** Milliseconds on the current source's clock — see `usePlayheadMs`. */
  const seek = useCallback(
    (ms: number) => {
      if (!current) return;
      const target = Math.max(0, ms);
      // Surah mode's current ayah is derived from the playhead, so a seek has
      // to forget where it was or `tickSurah` will count every ayah it skipped
      // over as listened to. Scrubbing past ten ayahs is not hearing them.
      if (gapless.current) gaplessAyah.current = null;
      player.seekTo(target / 1000);
      publishPosition(target);
    },
    [current, player]
  );

  /**
   * In surah mode this is a seek inside one file, not a load — which is the
   * whole point of the mode, and why it is instant.
   */
  const stepSurah = useCallback(
    (delta: number): boolean => {
      const loaded = gapless.current;
      if (!loaded) return false;

      const at = ayahAtMs(loaded, positionMs)?.ayah ?? gaplessAyah.current;
      const index = loaded.ayahs.findIndex((window) => window.ayah === at);
      const target = loaded.ayahs[Math.max(0, index + delta)];
      if (!target) return true;

      if (delta > 0) {
        const left = loaded.ayahs[index];
        if (left) {
          countListenedRef.current({
            verseId: left.verseId,
            surah: loaded.surah,
            ayah: left.ayah,
          });
        }
      }

      gaplessAyah.current = target.ayah;
      setCurrent({ verseId: target.verseId, surah: loaded.surah, ayah: target.ayah });
      player.seekTo(target.startMs / 1000);
      publishPosition(target.startMs);
      if (!player.playing) {
        player.play();
        setPlaying(true);
      }
      return true;
    },
    [player]
  );

  const next = useCallback(() => {
    if (stepSurah(1)) return;
    const item = queue.current[index.current];
    if (item) countListened(item);
    void playIndex(index.current + 1);
  }, [countListened, playIndex, stepSurah]);

  const previous = useCallback(() => {
    // Restart the ayah before stepping back, which is what a listener means by
    // "previous" nine times out of ten. In surah mode "more than two seconds
    // in" is measured from the ayah's own start, not from the file's.
    const loaded = gapless.current;
    if (loaded) {
      const window = ayahAtMs(loaded, positionMs);
      if (window && positionMs - window.startMs > 2000) {
        seek(window.startMs);
        return;
      }
      stepSurah(-1);
      return;
    }

    if (positionMs > 2000) {
      void playIndex(index.current);
      return;
    }
    void playIndex(Math.max(0, index.current - 1));
  }, [playIndex, seek, stepSurah]);

  const wordPositionAt = useCallback(
    (playhead: number) => {
      if (!current || !settings.wordHighlight) return null;
      // Each mode's segments are on the same clock as its playhead, so neither
      // branch has to convert anything — see `usePlayheadMs`.
      if (gapless.current) return wordAtMs(gapless.current, playhead);
      return wordAt(recitation.current?.ayahs.get(current.ayah), playhead);
    },
    [current, settings.wordHighlight]
  );

  useEffect(() => {
    playFromRef.current = playFrom;
  }, [playFrom]);

  const value = useMemo<PlaybackState>(
    () => ({
      current,
      playing,
      loading,
      error,
      reciter: settings.reciter,
      repeat: settings.repeat,
      speed: settings.speed,
      mode,
      playFrom,
      playSurah,
      seek,
      toggle,
      pause,
      stop,
      next,
      previous,
      wordPositionAt,
    }),
    [
      current,
      playing,
      loading,
      error,
      settings.reciter,
      settings.repeat,
      settings.speed,
      mode,
      playFrom,
      playSurah,
      seek,
      toggle,
      pause,
      stop,
      next,
      previous,
      wordPositionAt,
    ]
  );

  return <PlaybackContext value={value}>{children}</PlaybackContext>;
}

/** Exposed for the lock-screen metadata the Listen surface will set in M4. */
export type { AudioPlayer };
