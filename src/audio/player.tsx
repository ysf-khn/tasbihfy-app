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
 * - **The queue is a list of surahs, and the ayah queue never spans one.**
 *   §6.9 wants a queue sheet of "upcoming surahs", and both modes can answer
 *   that question the same way only if a surah is the unit. So each queue entry
 *   is started on its own — asking for its own gapless recording and falling
 *   back on its own — and `stepProgramme` is the single place playback crosses
 *   a surah. Mixed availability, repeat scopes and the sleep timer's content
 *   boundaries all fall out of that rather than being special-cased.
 * - **The sleep timer's two halves are different mechanisms.** Minutes are a
 *   `setTimeout`; "end of surah" and "end of playlist" are boundaries only the
 *   advance paths can see, and they are checked *before* repeat, because a
 *   timer the user armed outranks a loop they left on.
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
import { getChapter } from '@/quran/queries';
import { useUserDb } from '@/user/db';
import { recordReadingRun } from '@/user/quran';

import { localAyahUri } from './files';
import {
  POSITION_WRITE_INTERVAL_MS,
  forgetPosition,
  rememberPosition,
  rememberedPosition,
} from './positions';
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

/**
 * What ends playback by itself (spec §6.9's sleep timer).
 *
 * Two of the five options are a clock and three are not, which is the whole
 * reason this is a tagged union rather than a number of minutes. "15 minutes"
 * can be a `setTimeout`; "end of surah" and "end of playlist" are *content*
 * boundaries that only the engine can see, and they are the ones that matter —
 * being cut off mid-ayah is exactly what someone falling asleep to recitation
 * does not want.
 */
export type SleepTimerKind = 'off' | 'minutes' | 'surah' | 'playlist';

export interface SleepTimer {
  kind: SleepTimerKind;
  /** `minutes` only: the chosen length, and the epoch ms it fires at. */
  minutes?: number;
  endsAt?: number;
}

/** The lengths §6.9 names. */
export const SLEEP_MINUTES = [15, 30, 60] as const;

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

  /**
   * The surahs queued, in order — §6.9's queue sheet.
   *
   * **The queue is a list of surahs in both modes**, which is the one idea that
   * makes a queue sheet possible at all. Surah mode plays one file per entry;
   * ayah mode plays one entry's ayahs and then moves to the next entry. Neither
   * mode spans a surah inside its own queue.
   *
   * Empty for an arbitrary ayah selection — the reader's "play from 2:255" over
   * a range, or a playlist of part-surahs, which is not surah-shaped and has no
   * honest row-per-surah rendering.
   */
  queueSurahs: readonly number[];
  /** Index into `queueSurahs` of what is playing, or 0 when there is no queue. */
  queueIndex: number;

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
   * Plays a list of surahs in turn (§6.9's playlists and the queue sheet).
   *
   * Each entry is started on its own, so a reciter whose surah recordings are
   * only partly published plays gaplessly where they exist and ayah by ayah
   * where they do not — `mode` reports what the current entry got.
   */
  playSurahs: (surahs: readonly number[], startIndex?: number, startAyah?: number) => void;
  /** Starts the queue entry at `index`. The queue itself is unchanged. */
  playQueueAt: (index: number) => void;
  /** Appends a surah to the queue without interrupting what is playing. */
  addToQueue: (surah: number) => void;
  /** Removes a queue entry. Removing the one playing moves to what replaces it. */
  removeFromQueue: (index: number) => void;
  /** Reorders the queue. What is playing keeps playing, wherever it lands. */
  moveInQueue: (from: number, to: number) => void;

  /** §6.9's sleep timer. `{ kind: 'off' }` when nothing is armed. */
  sleep: SleepTimer;
  /** Arming the same kind twice restarts a clock and is a no-op for a boundary. */
  setSleepTimer: (kind: SleepTimerKind, minutes?: number) => void;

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

  const [sleep, setSleep] = useState<SleepTimer>({ kind: 'off' });

  const queue = useRef<QueueItem[]>([]);
  const index = useRef(0);
  const recitation = useRef<SurahRecitation | null>(null);
  /**
   * The surah queue, and where in it we are.
   *
   * **The ayah queue never spans surahs.** `queue.current` holds one surah's
   * ayahs (or the reader's own selection); moving between surahs is always
   * `stepProgramme`, in both modes. That is what makes mixed availability free —
   * each entry asks for its own gapless recording and falls back on its own —
   * and it is why there is no parallel bookkeeping between the two queues.
   *
   * Refs because the status listener reads them ten times a second; `queueView`
   * is the copy React renders, written only when the queue or the index change.
   */
  const surahs = useRef<number[]>([]);
  const surahAt = useRef(0);
  const [queueView, setQueueView] = useState<{ surahs: number[]; at: number }>({
    surahs: [],
    at: 0,
  });
  /**
   * The surah-mode source. Non-null exactly when `mode === 'surah'`, and held
   * in a ref rather than in state because the status listener reads it ten
   * times a second to answer "which ayah is this".
   */
  const gapless = useRef<GaplessSurah | null>(null);
  /** The ayah surah mode last reported, so a change can be detected without state. */
  const gaplessAyah = useRef<number | null>(null);
  /** `startSurah`'s ayah fallback, which is declared after it. */
  const enqueueAyahsRef = useRef<(item: QueueItem, items: readonly QueueItem[]) => void>(() => {});
  /** The advance paths move between queue entries, which are declared after them. */
  const startEntryRef = useRef<(at: number, startAyah?: number) => void>(() => {});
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

  // ---- The lock screen -----------------------------------------------------

  /** The metadata last handed to the OS, so an unchanged ayah is not re-sent. */
  const lockScreen = useRef<string | null>(null);
  /** Which mode the controls were registered for — the seek buttons differ. */
  const lockScreenMode = useRef<PlaybackMode | null>(null);

  /**
   * Registering for lock-screen controls is **not** cosmetic on Android.
   *
   * `shouldPlayInBackground` alone buys about three minutes before the OS stops
   * the session; a player that owns the notification keeps going. So §6.9's
   * "background playback" and its "lock-screen and notification controls" are
   * one requirement rather than two, and this effect is what makes listening
   * with the phone in a pocket work at all.
   *
   * There is no `artworkUrl`: §6.9 rules out shipping scraped reciter photos,
   * and the monogram is drawn with Skia rather than being a file with a URL. An
   * absent field leaves the OS to draw the app icon, which is honest.
   */
  useEffect(() => {
    if (!current) {
      if (lockScreen.current !== null) {
        player.clearLockScreenControls();
        lockScreen.current = null;
        lockScreenMode.current = null;
      }
      return;
    }

    const chapter = getChapter(quranDb, current.surah);
    const metadata = {
      title: chapter?.nameSimple ?? `Surah ${current.surah}`,
      artist: settings.reciter?.name ?? 'Tasbihfy',
      // Only in ayah mode, where the file *is* the ayah. In surah mode the ayah
      // changes ten times a minute and a notification rewriting itself that
      // often is noise rather than information.
      albumTitle: mode === 'ayah' ? `Ayah ${current.ayah}` : undefined,
    };

    const key = `${metadata.title}|${metadata.artist}|${metadata.albumTitle ?? ''}`;
    if (key === lockScreen.current && mode === lockScreenMode.current) return;

    // The seek buttons are an option of registration rather than of the
    // metadata, so a mode change has to re-register rather than update.
    if (lockScreen.current === null || mode !== lockScreenMode.current) {
      player.setActiveForLockScreen(true, metadata, {
        // Scrubbing a ninety-minute surah from the lock screen is useful;
        // scrubbing a twelve-second ayah file is not.
        showSeekForward: mode === 'surah',
        showSeekBackward: mode === 'surah',
      });
    } else {
      player.updateLockScreenMetadata(metadata);
    }
    lockScreen.current = key;
    lockScreenMode.current = mode;
  }, [current, mode, player, quranDb, settings.reciter]);

  // ---- The queue -----------------------------------------------------------

  /** Writes the renderable copy of the queue. Cheap, and called only on change. */
  const publishQueue = useCallback(() => {
    setQueueView((previous) =>
      previous.at === surahAt.current &&
      previous.surahs.length === surahs.current.length &&
      previous.surahs.every((surah, at) => surah === surahs.current[at])
        ? previous
        : { surahs: [...surahs.current], at: surahAt.current }
    );
  }, []);

  // ---- The sleep timer -----------------------------------------------------

  const sleepRef = useRef(sleep);
  useEffect(() => {
    sleepRef.current = sleep;
  }, [sleep]);

  const setSleepTimer = useCallback((kind: SleepTimerKind, minutes?: number) => {
    if (kind !== 'minutes') {
      setSleep({ kind });
      return;
    }
    const length = minutes ?? SLEEP_MINUTES[1];
    setSleep({ kind, minutes: length, endsAt: Date.now() + length * 60_000 });
  }, []);

  /**
   * The clock half. **Pause rather than stop**, so the place is kept: someone
   * who falls asleep at 67:12 opens the app in the morning at 67:12.
   *
   * No fade-out, which is a deliberate omission rather than an oversight — a
   * fade over recitation would mean lowering the volume on the Qur'an mid-word,
   * and the boundary options below exist precisely so nobody has to.
   */
  useEffect(() => {
    if (sleep.kind !== 'minutes' || sleep.endsAt === undefined) return;
    const id = setTimeout(
      () => {
        player.pause();
        setPlaying(false);
        setSleep({ kind: 'off' });
      },
      Math.max(0, sleep.endsAt - Date.now())
    );
    return () => clearTimeout(id);
  }, [player, sleep]);

  /**
   * The content half: has the timer consumed this boundary?
   *
   * Called from the *automatic* advance paths only. Pressing next at the end of
   * a surah is not the end of a surah arriving — the listener is awake, and a
   * sleep timer that fought the transport would be a bug rather than a feature.
   *
   * A timer set to `playlist` lets a surah boundary pass; one set to `surah`
   * also stops at the end of the playlist, because that is a surah ending too.
   */
  const sleepAt = useCallback(
    (boundary: 'surah' | 'playlist'): boolean => {
      const timer = sleepRef.current;
      if (timer.kind !== 'surah' && timer.kind !== 'playlist') return false;
      if (timer.kind === 'playlist' && boundary === 'surah') return false;
      player.pause();
      setPlaying(false);
      setSleep({ kind: 'off' });
      return true;
    },
    [player]
  );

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
  const startSurah = useCallback(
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
        // `playFrom` would reset the surah queue; this entry is *in* one.
        enqueueAyahsRef.current(start, ayahs);
        return;
      }

      const window = startAyah ? windowOf(loaded, startAyah) : loaded.ayahs[0];
      if (!window) {
        setError(`There is no ayah ${startAyah} in surah ${surah}.`);
        return;
      }

      // §6.9's position memory. An explicit ayah wins — it is something the
      // user just asked for — so this is only consulted when there is none.
      const resumeMs =
        startAyah === undefined ? rememberedPosition(reciter.key, surah) : null;
      const from = resumeMs ?? window.startMs;
      const at = resumeMs === null ? window : (ayahAtMs(loaded, resumeMs) ?? window);

      gapless.current = loaded;
      gaplessAyah.current = at.ayah;
      queue.current = [];
      index.current = 0;
      recitation.current = null;
      // One ledger row per surah. A queue of thirty-seven would otherwise grow
      // one row's `verseIds` to five hundred entries and re-write it each time.
      run.current = { verseIds: [], startedAt: Date.now() };

      setMode('surah');
      setCurrent({ verseId: at.verseId, surah, ayah: at.ayah });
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
        publishPosition(from);
        publishDuration(0);
        if (from > 0) player.seekTo(from / 1000);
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

  /** Starts the queue entry at `at`. The queue itself is not touched. */
  const startEntry = useCallback(
    (at: number, startAyah?: number) => {
      const surah = surahs.current[at];
      if (surah === undefined) return;
      surahAt.current = at;
      publishQueue();
      startSurah(surah, startAyah);
    },
    [publishQueue, startSurah]
  );

  useEffect(() => {
    startEntryRef.current = startEntry;
  }, [startEntry]);

  /**
   * Moves one entry along the queue. **The only way playback crosses a surah**,
   * in either mode, which is why both modes' advance paths end here.
   *
   * Returns false at the ends, so the caller can tell "the surah finished" from
   * "the playlist finished" — two different boundaries for the sleep timer and
   * for repeat.
   */
  const stepProgramme = useCallback((delta: number): boolean => {
    const at = surahAt.current + delta;
    if (at < 0 || at >= surahs.current.length) return false;
    startEntryRef.current(at);
    return true;
  }, []);

  const playSurahs = useCallback(
    (list: readonly number[], startIndex = 0, startAyah?: number) => {
      if (list.length === 0) return;
      surahs.current = [...list];
      surahAt.current = 0;
      startEntry(Math.min(Math.max(0, startIndex), list.length - 1), startAyah);
    },
    [startEntry]
  );

  const playSurah = useCallback(
    (surah: number, startAyah?: number) => playSurahs([surah], 0, startAyah),
    [playSurahs]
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

    // The end of this surah. The ayah queue never spans more than one surah,
    // so reaching its end and reaching a surah boundary are the same moment.
    if (sleepAt('surah')) return;
    if (settings.repeat === 'surah' && queue.current.length > 0) {
      void playIndex(0);
      return;
    }

    // The next surah in the queue. Autoplay never runs on past what was queued,
    // which is the rule §6.9's playlists ask for and the reader's single surah
    // gets for free: its queue has one entry.
    if (stepProgramme(1)) return;

    if (sleepAt('playlist')) return;
    if (settings.repeat === 'playlist') {
      if (surahs.current.length > 0) {
        startEntryRef.current(0);
        return;
      }
      // An arbitrary ayah selection is its own playlist.
      if (queue.current.length > 0) {
        void playIndex(0);
        return;
      }
    }
    setPlaying(false);
  }, [countListened, playIndex, settings.repeat, sleepAt, stepProgramme]);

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
   * The end of the surah file, which is a **content boundary**: the sleep timer
   * gets first refusal, then repeat, then the queue. Running on past the queue
   * is a decision the listener did not make — the same rule `advance` follows.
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

    // A surah played to its end has no position worth keeping: the next play
    // starts at the start. `rememberPosition` would reach the same answer
    // through its near-the-end rule, but only if the last status update landed
    // close enough to the end, which is not a thing to depend on.
    forgetPosition(loaded.reciterKey, loaded.surah);

    if (sleepAt('surah')) return;

    // Repeat-one on the *last* ayah: the file ends before `tickSurah` can see
    // the window overrun, so the backward seek has to happen here instead.
    if (settings.repeat === 'verse' && last) {
      player.seekTo(last.startMs / 1000);
      player.play();
      return;
    }

    if (settings.repeat === 'surah') {
      gaplessAyah.current = null;
      player.seekTo(0);
      player.play();
      return;
    }

    if (stepProgramme(1)) return;

    if (sleepAt('playlist')) return;
    if (settings.repeat === 'playlist' && surahs.current.length > 0) {
      startEntryRef.current(0);
      return;
    }
    setPlaying(false);
  }, [player, settings.repeat, sleepAt, stepProgramme]);

  /**
   * Commits the playhead for §6.9's position memory, at most once every few
   * seconds. The listener fires ten times a second; thirty-six thousand writes
   * an hour to record a number read once, at the next launch, is not a trade
   * worth making, and being five seconds out is only being five seconds out.
   */
  const lastSaved = useRef(0);
  const savePosition = useCallback((playheadMs: number, sourceMs: number, force = false) => {
    const loaded = gapless.current;
    if (!loaded) return;
    const now = Date.now();
    if (!force && now - lastSaved.current < POSITION_WRITE_INTERVAL_MS) return;
    lastSaved.current = now;
    rememberPosition(loaded.reciterKey, loaded.surah, playheadMs, sourceMs);
  }, []);

  const savePositionRef = useRef(savePosition);
  useEffect(() => {
    savePositionRef.current = savePosition;
  }, [savePosition]);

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
        savePositionRef.current(playheadMs, (status.duration ?? 0) * 1000);
        if (status.didJustFinish) finishSurahRef.current();
        return;
      }
      if (status.didJustFinish) advanceRef.current();
    });
    return () => subscription.remove();
  }, [player]);

  // ---- Controls ------------------------------------------------------------

  /** Ayah mode's entry point, without touching the surah queue. */
  const enqueueAyahs = useCallback(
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

  const playFrom = useCallback(
    (item: QueueItem, items: readonly QueueItem[]) => {
      // A selection within one surah is a one-entry queue — which is what the
      // reader always passes, so its mini-player and the queue sheet agree with
      // each other. A selection that spans surahs is not surah-shaped and gets
      // no queue at all, rather than a row-per-surah that cannot be reordered
      // without lying about which ayahs are in it.
      const only = items.length > 0 ? items[0].surah : null;
      surahs.current =
        only !== null && items.every((entry) => entry.surah === only) ? [only] : [];
      surahAt.current = 0;
      publishQueue();
      enqueueAyahs(item, items);
    },
    [enqueueAyahs, publishQueue]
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
    // Pausing is the most likely way a surah is left, so the position is
    // committed now rather than waiting out the interval.
    savePosition(positionMs, durationMs, true);
  }, [player, savePosition]);

  const stop = useCallback(() => {
    player.pause();
    setPlaying(false);
    savePosition(positionMs, durationMs, true);
    setCurrent(null);
    queue.current = [];
    gapless.current = null;
    gaplessAyah.current = null;
    surahs.current = [];
    surahAt.current = 0;
    publishQueue();
    setMode('ayah');
    // A sleep timer is about *this* listening session. Stopping ends it, so an
    // armed timer must not survive to cut short whatever is played next hour.
    setSleep({ kind: 'off' });
    run.current = { verseIds: [], startedAt: 0 };
    // The store holds the last source's offset otherwise, and in surah mode a
    // stale offset resolves to a real-looking ayah of a surah nobody is playing.
    publishPosition(0);
    publishDuration(0);
  }, [player, publishQueue, savePosition]);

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
      const target = loaded.ayahs[index + delta];
      if (!target) {
        // Off either end of the surah: the queue takes over. No sleep-timer
        // check — this is a press, not a boundary arriving on its own.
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
        stepProgramme(delta > 0 ? 1 : -1);
        return true;
      }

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
    [player, stepProgramme]
  );

  const next = useCallback(() => {
    if (stepSurah(1)) return;
    const item = queue.current[index.current];
    if (item) countListened(item);
    if (index.current + 1 < queue.current.length) {
      void playIndex(index.current + 1);
      return;
    }
    stepProgramme(1);
  }, [countListened, playIndex, stepProgramme, stepSurah]);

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
    if (index.current > 0) {
      void playIndex(index.current - 1);
      return;
    }
    // At the first ayah of the entry, "previous" is the previous surah — and if
    // there is none, restarting this one, which is what a transport should do.
    if (!stepProgramme(-1)) void playIndex(0);
  }, [playIndex, seek, stepProgramme, stepSurah]);

  // ---- Editing the queue ---------------------------------------------------
  //
  // All three keep **what is playing playing**: the current source is never
  // reloaded, only `surahAt` is re-pointed at wherever the current entry ended
  // up. The one exception is removing the entry that is playing, which has
  // nowhere to point and so starts whatever takes its place.

  const playQueueAt = useCallback((at: number) => startEntry(at), [startEntry]);

  const addToQueue = useCallback(
    (surah: number) => {
      surahs.current = [...surahs.current, surah];
      publishQueue();
    },
    [publishQueue]
  );

  const removeFromQueue = useCallback(
    (at: number) => {
      if (at < 0 || at >= surahs.current.length) return;
      const playingThis = at === surahAt.current;
      surahs.current = surahs.current.filter((_, i) => i !== at);
      if (!playingThis) {
        if (at < surahAt.current) surahAt.current -= 1;
        publishQueue();
        return;
      }
      if (surahs.current.length === 0) {
        surahAt.current = 0;
        publishQueue();
        stop();
        return;
      }
      startEntry(Math.min(at, surahs.current.length - 1));
    },
    [publishQueue, startEntry, stop]
  );

  const moveInQueue = useCallback(
    (from: number, to: number) => {
      const list = surahs.current;
      if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return;
      // Identify the current entry by position before the splice, then find
      // where that same position landed — which is the only way to follow it
      // when the move is the current entry itself.
      const marked = list.map((surah, at) => ({ surah, playing: at === surahAt.current }));
      const [moved] = marked.splice(from, 1);
      marked.splice(to, 0, moved);
      surahs.current = marked.map((entry) => entry.surah);
      surahAt.current = Math.max(
        0,
        marked.findIndex((entry) => entry.playing)
      );
      publishQueue();
    },
    [publishQueue]
  );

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
    enqueueAyahsRef.current = enqueueAyahs;
  }, [enqueueAyahs]);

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
      queueSurahs: queueView.surahs,
      queueIndex: queueView.at,
      playFrom,
      playSurah,
      playSurahs,
      playQueueAt,
      addToQueue,
      removeFromQueue,
      moveInQueue,
      sleep,
      setSleepTimer,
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
      queueView,
      playFrom,
      playSurah,
      playSurahs,
      playQueueAt,
      addToQueue,
      removeFromQueue,
      moveInQueue,
      sleep,
      setSleepTimer,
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
