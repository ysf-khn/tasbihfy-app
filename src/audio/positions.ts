/**
 * Where each surah was left, per reciter (spec §6.9's "position memory per
 * surah per reciter").
 *
 * **MMKV rather than the user DB**, which is the one decision here and it cuts
 * against §4.4's instinct. The reader's position is a row (`last_read`) because
 * where someone has read to is part of their practice and a backup should carry
 * it. This is not that: it is a few seconds of a recording, per reciter, and
 * restoring it onto a new phone would resume a stream the user has no memory of
 * starting. It is cache, so it lives where cache lives.
 *
 * **Only surah mode writes here.** Ayah mode's "position" is an offset into a
 * twelve-second file; the thing worth remembering there is the ayah, and the
 * reader already stores that (`src/quran/position.ts`).
 *
 * The resume rule is the other decision. Both ends are cut off:
 *
 * - Under `RESUME_FLOOR_MS` there is nothing to resume to. Picking up two
 *   seconds in is indistinguishable from the start and costs a seek.
 * - Within `RESUME_CEILING_MS` of the end, the surah was effectively finished.
 *   Resuming there would play eight seconds and stop, which reads as broken.
 *
 * Between those, playback resumes. An explicit ayah — tapping an ayah in the
 * text panel, or `playSurah(s, 12)` — always wins over a remembered position,
 * because it is a thing the user just asked for.
 */

import { kv } from '@/storage/kv';

/** Below this, resuming is the same as starting. */
const RESUME_FLOOR_MS = 30_000;
/** This close to the end, the surah is finished. */
const RESUME_CEILING_MS = 20_000;

/**
 * How often a playing position is committed. The playhead arrives ten times a
 * second and MMKV is fast, but writing 36,000 times an hour to record a number
 * nobody reads until the next launch is not free, and the cost of being five
 * seconds out is being five seconds out.
 */
export const POSITION_WRITE_INTERVAL_MS = 5_000;

function key(reciterKey: string, surah: number): string {
  return `audio.position.${reciterKey}.${surah}`;
}

/**
 * Records a position, or forgets it.
 *
 * A position that fails the resume rule is **deleted** rather than stored, so
 * the store holds only positions that would actually be resumed — and finishing
 * a surah clears it, which is what makes playing it again start at the start.
 */
export function rememberPosition(
  reciterKey: string,
  surah: number,
  positionMs: number,
  durationMs: number
): void {
  const resumable =
    positionMs >= RESUME_FLOOR_MS &&
    (durationMs <= 0 || positionMs <= durationMs - RESUME_CEILING_MS);

  if (resumable) kv.set(key(reciterKey, surah), Math.round(positionMs));
  else kv.remove(key(reciterKey, surah));
}

/** The remembered position in milliseconds, or null. */
export function rememberedPosition(reciterKey: string, surah: number): number | null {
  const stored = kv.getNumber(key(reciterKey, surah));
  if (stored === undefined || !Number.isFinite(stored) || stored < RESUME_FLOOR_MS) return null;
  return stored;
}

export function forgetPosition(reciterKey: string, surah: number): void {
  kv.remove(key(reciterKey, surah));
}
