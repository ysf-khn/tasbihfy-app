/**
 * One surah as a single recording, and where every ayah sits inside it
 * (spec §6.9).
 *
 * This is the **second** of a reciter's two recordings, and the one Listen
 * plays. `recitation.ts` is the other: one file per ayah, which is what the
 * reader wants because the reader plays *from* an ayah, repeats one, and
 * autoplays to the next. Listening is the opposite shape — one file, no seams,
 * often with the screen off — and 286 sequential requests with a gap between
 * each is the wrong answer to it.
 *
 * **They are different takes, not one recording cut two ways.** Measured across
 * all 6,236 of Sudais's ayahs, offsetting these word timings by the ayah's own
 * start reproduces the ayah-by-ayah timings zero times; 593 ayahs do not agree
 * on how many segments they have, and the worst divergence is 98 seconds. So
 * the two must never be mixed inside one playback session, and nothing here is
 * derived from the other table.
 *
 * **Every time in here is absolute into the surah file.** That is deliberate
 * and it is what makes the engine simple: the audio player's own clock is also
 * absolute into the surah file, so the playhead and these segments are already
 * on the same clock and `wordAt` works unchanged. Seeking to an ayah is a seek,
 * not a different file.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { getSurahAudio } from '@/quran/queries';
import type { RecitedWord } from '@/quran/types';

import type { Reciter } from './reciters';

/** One ayah's window inside the surah file, on the surah file's clock. */
export interface SurahAyahWindow {
  verseId: number;
  ayah: number;
  startMs: number;
  endMs: number;
  segments: RecitedWord[];
}

export interface GaplessSurah {
  reciterKey: string;
  surah: number;
  /** The one file. */
  url: string;
  /**
   * Seconds, as QUL ships it — and **not to be trusted as the file's length**.
   * 7 of Sudais's 114 surahs state a length shorter than their own last ayah's
   * end, Al-Mu'minun by 121 seconds. It is here for a track list that wants a
   * duration before the audio loads; once loaded, the player's own duration is
   * the real one.
   */
  durationSeconds: number | null;
  /** In ayah order, which is also start order. */
  ayahs: SurahAyahWindow[];
}

/**
 * The gapless recording of one surah, or null when this reciter has none.
 *
 * **Null is a real answer the caller must handle.** QUL publishes some reciters
 * ayah-by-ayah only and some surah-by-surah only, so "this reciter cannot be
 * listened to gaplessly" is an ordinary state rather than a build mistake. The
 * engine falls back to the ayah queue, which still plays the surah — with
 * seams.
 *
 * Synchronous, like every other corpus read (§9): one row from
 * `surah_recitations` and one primary-key scan of `surah_ayah_timings`.
 */
export function loadGaplessSurah(
  db: SQLiteDatabase,
  reciter: Reciter,
  surah: number
): GaplessSurah | null {
  if (!reciter.hasSurahAudio) return null;
  const audio = getSurahAudio(db, reciter.id, surah);
  if (!audio || audio.ayahs.length === 0) return null;

  return {
    reciterKey: reciter.key,
    surah,
    url: audio.url,
    durationSeconds: audio.durationSeconds,
    ayahs: audio.ayahs.map((entry) => ({
      verseId: entry.verseId,
      ayah: entry.ayah,
      startMs: entry.startMs,
      endMs: entry.endMs,
      segments: entry.words,
    })),
  };
}

/**
 * The ayah playing at `playheadMs`, or null in the silence between them.
 *
 * A linear scan. It runs on every status update — ten times a second — so it is
 * worth saying why that is fine: Al-Baqarah is 286 windows of three numbers,
 * which is a few microseconds, and the alternative is an index that has to stay
 * correct across seeks. The playhead is not React state, so this does not
 * re-render anything by itself.
 *
 * QUL's windows occasionally overlap by a second or two — 8 of Sudais's 6,236,
 * one of them 69:2 starting at zero, which is plainly a slip in their data.
 * The earlier ayah wins. That is arbitrary but deterministic, and determinism
 * is the property that matters: the alternative is a text panel that flickers
 * between two answers for one playhead.
 */
export function ayahAtMs(surah: GaplessSurah, playheadMs: number): SurahAyahWindow | null {
  for (const window of surah.ayahs) {
    if (playheadMs < window.startMs) return null;
    if (playheadMs <= window.endMs) return window;
  }
  return null;
}

/** The window for one ayah number, for seeking to it. */
export function windowOf(surah: GaplessSurah, ayah: number): SurahAyahWindow | null {
  return surah.ayahs.find((window) => window.ayah === ayah) ?? null;
}

/**
 * The word being recited at `playheadMs`, or null between words.
 *
 * Takes the whole surah rather than one window because in this mode the ayah is
 * derived from the playhead, so the caller usually has the surah and the
 * playhead and nothing else. Null is a real answer and renders as "no word
 * highlighted" — holding the previous word lit through a pause in the
 * recitation looks like the highlight has stuck.
 */
export function wordAtMs(surah: GaplessSurah, playheadMs: number): number | null {
  const window = ayahAtMs(surah, playheadMs);
  if (!window) return null;
  for (const segment of window.segments) {
    if (playheadMs >= segment.startMs && playheadMs < segment.endMs) return segment.position;
  }
  return null;
}
