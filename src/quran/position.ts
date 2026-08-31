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
 * **It now lives in the writable user DB** (§4.4's `last_read`), which is what
 * this module was always waiting for: a position is something a backup should
 * carry and a sync should merge, and MMKV carries neither. As promised, this is
 * the only module that changed.
 *
 * A position is deliberately *not* ledger activity. It moves backwards when the
 * user scrolls up, and nothing about it should ever count toward a goal — what
 * counts is in `src/user/quran.ts`.
 */

import { useMemo } from 'react';

import { useUserDb, useUserQuery } from '@/user/db';
import {
  getLastRead,
  getLastReadFor,
  getReadingPositions,
  setLastRead,
  LAST_READ_TABLES,
  type LastRead,
} from '@/user/quran';
import type { SQLiteDatabase } from 'expo-sqlite';

export interface ReadingPosition {
  surah: number;
  ayah: number;
}

/**
 * Records the top visible ayah.
 *
 * Deliberately not a hook: the reader calls this from a scroll callback, where
 * triggering a re-render would be actively harmful. It takes the database
 * rather than reaching for one, so the caller resolves it once at mount instead
 * of once per ayah crossed.
 */
export function recordReadingPosition(
  db: SQLiteDatabase,
  surah: number,
  ayah: number
): void {
  setLastRead(db, surah, ayah);
}

/**
 * The stored position for a surah, read once. Not reactive on purpose — the
 * reader uses it to decide where to open, and a value that changed underneath
 * it while scrolling would fight the user.
 */
export function readingPositionFor(db: SQLiteDatabase, surah: number): number {
  return getLastReadFor(db, surah);
}

/** The most recent position anywhere, for the continue-reading card. */
export function useLastRead(): ReadingPosition | null {
  const position = useUserQuery(LAST_READ_TABLES, getLastRead);
  return useMemo(
    () => (position ? { surah: position.surah, ayah: position.ayah } : null),
    [position]
  );
}

/** Every surah with a position, most recent first. */
export function useReadingPositions(): LastRead[] {
  return useUserQuery(LAST_READ_TABLES, getReadingPositions);
}

/** The database the reader's scroll callback writes to, resolved once at mount. */
export function useReadingPositionWriter(): (surah: number, ayah: number) => void {
  const db = useUserDb();
  return useMemo(() => (surah: number, ayah: number) => setLastRead(db, surah, ayah), [db]);
}
