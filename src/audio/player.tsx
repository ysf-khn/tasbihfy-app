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
 * The playhead, in milliseconds into the current ayah.
 *
 * Subscribe from the smallest component that needs it — in practice the one
 * ayah being recited. Everything else reads `usePlayback()`, which changes when
 * the ayah does and not before.
 */
export function usePlayheadMs(): number {
  return useSyncExternalStore(subscribePosition, readPosition, readPosition);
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

  /** Plays from this ayah to the end of the surah. */
  playFrom: (item: QueueItem, queue: readonly QueueItem[]) => void;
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

  const queue = useRef<QueueItem[]>([]);
  const index = useRef(0);
  const recitation = useRef<SurahRecitation | null>(null);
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

      index.current = nextIndex;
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
  // whenever the repeat mode changes, so it reaches `advance` through a ref.
  const advanceRef = useRef(advance);
  useEffect(() => {
    advanceRef.current = advance;
  }, [advance]);

  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
      publishPosition(status.currentTime * 1000);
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
    run.current = { verseIds: [], startedAt: 0 };
  }, [player]);

  const next = useCallback(() => {
    const item = queue.current[index.current];
    if (item) countListened(item);
    void playIndex(index.current + 1);
  }, [countListened, playIndex]);

  const previous = useCallback(() => {
    // Restart the ayah before stepping back, which is what a listener means by
    // "previous" nine times out of ten.
    if (positionMs > 2000) {
      void playIndex(index.current);
      return;
    }
    void playIndex(Math.max(0, index.current - 1));
  }, [playIndex]);

  const wordPositionAt = useCallback(
    (playhead: number) => {
      if (!current || !settings.wordHighlight) return null;
      return wordAt(recitation.current?.ayahs.get(current.ayah), playhead);
    },
    [current, settings.wordHighlight]
  );

  const value = useMemo<PlaybackState>(
    () => ({
      current,
      playing,
      loading,
      error,
      reciter: settings.reciter,
      repeat: settings.repeat,
      speed: settings.speed,
      playFrom,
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
      playFrom,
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
