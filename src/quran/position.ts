/**
 * Where the reader was left (spec §6.4: "reading position restored per surah,
 * not just globally").
 *
 * This is a hard requirement rather than a nicety, and the tab bar is why:
 * re-tapping the active tab pops that tab's stack to its root, so a reader who
 * taps Quran twice leaves the reader whether they meant to or not. Landing back
 * at ayah 1 of Al-Baqarah after that would be a bug, not a mild annoyance. See
 * `NAVIGATION.md`, consequence 5.
 *
 * Two things are stored: a position per surah, and the single most recent one
 * for Home's and the index's continue-reading card. Both live in MMKV because
 * the writable user DB of spec §4.4 does not exist yet; when it does, this
 * module is the only thing that has to change, and MMKV keeps the mirror that
 * §4.4 already asks for.
 */

import { useMemo } from 'react';
import { useMMKVString } from 'react-native-mmkv';

import { kv, KV_KEYS } from '@/storage/kv';

export interface ReadingPosition {
  surah: number;
  ayah: number;
}

/** surah number (as a string key) -> the ayah last shown at the top. */
type PositionMap = Record<string, number>;

function parse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // A corrupt preference is not worth failing a screen over — the cost of
    // being wrong here is one lost scroll position.
    return fallback;
  }
}

/**
 * Records the top visible ayah. Deliberately not a hook: the reader calls this
 * from a scroll callback, where triggering a re-render would be actively
 * harmful. MMKV writes are memory-mapped, so calling it once per ayah crossed
 * is cheap.
 */
export function recordReadingPosition(surah: number, ayah: number): void {
  const positions = parse<PositionMap>(kv.getString(KV_KEYS.quranPositions), {});
  if (positions[surah] === ayah) return;

  positions[surah] = ayah;
  kv.set(KV_KEYS.quranPositions, JSON.stringify(positions));
  kv.set(KV_KEYS.quranLastRead, JSON.stringify({ surah, ayah } satisfies ReadingPosition));
}

/**
 * The stored position for a surah, read once. Not reactive on purpose — the
 * reader uses it to decide where to open, and a value that changed underneath
 * it while scrolling would fight the user.
 */
export function readingPositionFor(surah: number): number {
  return parse<PositionMap>(kv.getString(KV_KEYS.quranPositions), {})[surah] ?? 1;
}

/** The most recent position anywhere, for the continue-reading card. */
export function useLastRead(): ReadingPosition | null {
  const [raw] = useMMKVString(KV_KEYS.quranLastRead, kv);
  return useMemo(() => {
    const value = parse<ReadingPosition | null>(raw, null);
    if (!value || !Number.isInteger(value.surah) || !Number.isInteger(value.ayah)) return null;
    return value;
  }, [raw]);
}
