/**
 * What reading writes (spec §6.4, §6.7, §6.11).
 *
 * Bookmarks and the last-read pointer are ordinary rows. The interesting part
 * is the third thing the reader writes: **reading goes into the activity
 * ledger**, which is what makes a reading streak, a page count and a khatma
 * possible at all — a last-read pointer cannot say whether someone read
 * yesterday.
 *
 * Three rules hold here, and all three are §6.7's:
 *
 * - **Count what the user did, never score what it was worth.** An ayah counts
 *   because it was on screen long enough to have been read (`READ_DWELL_MS`),
 *   not because it was long, or difficult, or virtuous.
 * - **Never un-count anything.** Khatma coverage bits are only ever set;
 *   deleting a bookmark is a tombstone; closing a reading run leaves the ledger
 *   row exactly as it stands.
 * - **A reading run is one ledger row whose count grows**, not one row per
 *   ayah — the same shape as a dhikr sitting (§6.3), for the same reason.
 *
 * Volume and coverage are kept apart on purpose. "How many ayahs today" is a
 * sum and lives in `activity`; "which pages" and "how far through the mushaf"
 * are sets and live in `reading_pages` and `khatma`, because summing a set
 * counts a page twice the second time it is opened.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { dayKeyFor, type DayKey } from './day';
import { rollupDay, writeActivity } from './activity';
import { newId } from './id';
import { USER_TABLES } from './schema';
import type { ActivitySource, Practice } from './types';

/** The 6,236-ayah spine and the 604 pages of the bundled layout, as bit counts. */
const VERSE_COUNT = 6236;

/**
 * How long an ayah has to stay on screen before it counts as read.
 *
 * Scrolling past forty ayahs in two seconds is not reading forty ayahs, and a
 * counter that says otherwise is the app scoring rather than counting. Two
 * seconds is short enough that ordinary reading never loses an ayah and long
 * enough that a flick through a surah records nothing.
 */
export const READ_DWELL_MS = 2000;

// ---------------------------------------------------------------------------
// Bookmarks (§6.4)
// ---------------------------------------------------------------------------

export interface Bookmark {
  id: string;
  /** Corpus verse id — the stable reference. A page is never stored (§6.11). */
  verseId: number;
  surah: number;
  ayah: number;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

type BookmarkRow = {
  id: string;
  verse_id: number;
  surah: number;
  ayah: number;
  note: string | null;
  created_at: number;
  updated_at: number;
};

function toBookmark(row: BookmarkRow): Bookmark {
  return {
    id: row.id,
    verseId: row.verse_id,
    surah: row.surah,
    ayah: row.ayah,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Newest first — the bookmarks screen, and the reader's own list. */
export function getBookmarks(db: SQLiteDatabase): Bookmark[] {
  return db
    .getAllSync<BookmarkRow>(
      'SELECT * FROM quran_bookmarks WHERE deleted_at IS NULL ORDER BY created_at DESC'
    )
    .map(toBookmark);
}

/**
 * Which of these ayahs are bookmarked — one read for a screenful, rather than
 * one per card. The reader passes the window it is rendering.
 */
export function getBookmarkedVerseIds(
  db: SQLiteDatabase,
  verseIds: readonly number[]
): Set<number> {
  if (verseIds.length === 0) return new Set();
  const placeholders = new Array(verseIds.length).fill('?').join(', ');
  const rows = db.getAllSync<{ verse_id: number }>(
    `SELECT verse_id FROM quran_bookmarks
      WHERE deleted_at IS NULL AND verse_id IN (${placeholders})`,
    [...verseIds]
  );
  return new Set(rows.map((row) => row.verse_id));
}

export function isBookmarked(db: SQLiteDatabase, verseId: number): boolean {
  return (
    db.getFirstSync<{ id: string }>(
      'SELECT id FROM quran_bookmarks WHERE verse_id = ? AND deleted_at IS NULL',
      verseId
    ) !== null
  );
}

/**
 * Bookmarks an ayah, or updates the note on one already bookmarked.
 *
 * A previously deleted bookmark for the same ayah is revived rather than
 * duplicated: the tombstone exists so a sync does not resurrect a delete, not
 * so the same ayah can never be bookmarked again.
 */
export function addBookmark(
  db: SQLiteDatabase,
  verse: { id: number; surah: number; ayah: number },
  note: string | null = null
): string {
  const now = Date.now();
  const existing = db.getFirstSync<{ id: string }>(
    'SELECT id FROM quran_bookmarks WHERE verse_id = ?',
    verse.id
  );

  if (existing) {
    db.runSync(
      'UPDATE quran_bookmarks SET note = ?, deleted_at = NULL, updated_at = ? WHERE id = ?',
      [note, now, existing.id]
    );
    return existing.id;
  }

  const id = newId();
  db.runSync(
    `INSERT INTO quran_bookmarks (id, verse_id, surah, ayah, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, verse.id, verse.surah, verse.ayah, note, now, now]
  );
  return id;
}

/** A tombstone, never a delete — see the header of `schema.ts`. */
export function removeBookmark(db: SQLiteDatabase, verseId: number): void {
  const now = Date.now();
  db.runSync(
    'UPDATE quran_bookmarks SET deleted_at = ?, updated_at = ? WHERE verse_id = ? AND deleted_at IS NULL',
    [now, now, verseId]
  );
}

/** Returns whether the ayah is bookmarked *after* the toggle. */
export function toggleBookmark(
  db: SQLiteDatabase,
  verse: { id: number; surah: number; ayah: number }
): boolean {
  if (isBookmarked(db, verse.id)) {
    removeBookmark(db, verse.id);
    return false;
  }
  addBookmark(db, verse);
  return true;
}

// ---------------------------------------------------------------------------
// Last read (§6.4)
// ---------------------------------------------------------------------------

export interface LastRead {
  surah: number;
  ayah: number;
  /** Epoch ms this surah was last open. */
  at: number;
}

/**
 * Where the reader was left, per surah.
 *
 * A hard requirement rather than a nicety, and the tab bar is why: re-tapping
 * the active tab pops that tab's stack to its root, so a reader who taps Quran
 * twice leaves the reader whether they meant to or not (`NAVIGATION.md`).
 *
 * Deliberately not the ledger. This is a *position*, not something the user
 * did — it moves backwards when they scroll up, and nothing about it should
 * ever count toward a goal.
 */
export function setLastRead(db: SQLiteDatabase, surah: number, ayah: number): void {
  const now = Date.now();
  db.runSync(
    `INSERT INTO last_read (surah, ayah, at, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (surah) DO UPDATE SET
       ayah = excluded.ayah, at = excluded.at, updated_at = excluded.updated_at`,
    [surah, ayah, now, now]
  );
}

/** The most recent position anywhere — Home's resume slot and the index's card. */
export function getLastRead(db: SQLiteDatabase): LastRead | null {
  return db.getFirstSync<LastRead>('SELECT surah, ayah, at FROM last_read ORDER BY at DESC LIMIT 1');
}

/** Where this surah was left, or its first ayah. */
export function getLastReadFor(db: SQLiteDatabase, surah: number): number {
  return (
    db.getFirstSync<{ ayah: number }>('SELECT ayah FROM last_read WHERE surah = ?', surah)?.ayah ?? 1
  );
}

/** Every surah with a position, most recent first — the "continue" list. */
export function getReadingPositions(db: SQLiteDatabase): LastRead[] {
  return db.getAllSync<LastRead>('SELECT surah, ayah, at FROM last_read ORDER BY at DESC');
}

// ---------------------------------------------------------------------------
// Coverage bitmaps
// ---------------------------------------------------------------------------

/**
 * A khatma is coverage, not a position: people read out of order, re-read, and
 * pick up where a plan put them. So it is stored as one bit per ayah — 780
 * bytes for the whole Quran, which is less than a list of what has been read
 * would cost and is exact rather than approximate.
 */
function emptyBitmap(bits: number): Uint8Array {
  return new Uint8Array(Math.ceil(bits / 8));
}

/** Sets a 1-based index. Returns true only if the bit was not already set. */
function setBit(bitmap: Uint8Array, oneBasedIndex: number): boolean {
  const index = oneBasedIndex - 1;
  if (index < 0) return false;
  const byte = index >> 3;
  if (byte >= bitmap.length) return false;
  const mask = 1 << (index & 7);
  if ((bitmap[byte] & mask) !== 0) return false;
  bitmap[byte] |= mask;
  return true;
}

export function hasBit(bitmap: Uint8Array, oneBasedIndex: number): boolean {
  const index = oneBasedIndex - 1;
  const byte = index >> 3;
  return index >= 0 && byte < bitmap.length && (bitmap[byte] & (1 << (index & 7))) !== 0;
}

// ---------------------------------------------------------------------------
// Khatma (§6.7)
// ---------------------------------------------------------------------------

export interface Khatma {
  id: string;
  startedAt: number;
  completedAt: number | null;
  /** Distinct ayahs covered, out of 6,236. */
  ayahs: number;
  /** Distinct pages covered — zero until a layout is bundled (§6.11). */
  pages: number;
  updatedAt: number;
}

type KhatmaRow = {
  id: string;
  started_at: number;
  completed_at: number | null;
  ayahs: number;
  pages: number;
  updated_at: number;
};

function toKhatma(row: KhatmaRow): Khatma {
  return {
    id: row.id,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    ayahs: row.ayahs,
    pages: row.pages,
    updatedAt: row.updated_at,
  };
}

const KHATMA_COLUMNS = 'id, started_at, completed_at, ayahs, pages, updated_at';

/** The khatma in progress, if one has been started. */
export function getCurrentKhatma(db: SQLiteDatabase): Khatma | null {
  const row = db.getFirstSync<KhatmaRow>(
    `SELECT ${KHATMA_COLUMNS} FROM khatma WHERE completed_at IS NULL ORDER BY started_at DESC LIMIT 1`
  );
  return row ? toKhatma(row) : null;
}

/** Finished khatmas, most recent first. A real milestone, so it is kept (§6.7). */
export function getCompletedKhatmas(db: SQLiteDatabase): Khatma[] {
  return db
    .getAllSync<KhatmaRow>(
      `SELECT ${KHATMA_COLUMNS} FROM khatma WHERE completed_at IS NOT NULL ORDER BY completed_at DESC`
    )
    .map(toKhatma);
}

/**
 * Opens a khatma if none is running, and returns it.
 *
 * Called by the first reading run rather than by a button, because a khatma is
 * a description of what someone is doing rather than a commitment they have to
 * make first. Starting one deliberately is `restartKhatma`.
 */
export function openKhatma(db: SQLiteDatabase, at = Date.now()): Khatma {
  const current = getCurrentKhatma(db);
  if (current) return current;

  const id = newId();
  db.runSync(
    `INSERT INTO khatma
       (id, started_at, completed_at, covered_verses, covered_pages, ayahs, pages, updated_at)
     VALUES (?, ?, NULL, ?, ?, 0, 0, ?)`,
    [id, at, emptyBitmap(VERSE_COUNT), emptyBitmap(0), at]
  );
  return { id, startedAt: at, completedAt: null, ayahs: 0, pages: 0, updatedAt: at };
}

/**
 * Closes the running khatma and starts a fresh one.
 *
 * The old row keeps every bit it earned — §6.7 does not un-count anything, and
 * a khatma abandoned two thirds of the way through is still two thirds of the
 * Quran read.
 */
export function restartKhatma(db: SQLiteDatabase): Khatma {
  let started: Khatma | null = null;
  db.withTransactionSync(() => {
    const now = Date.now();
    db.runSync(
      'UPDATE khatma SET completed_at = ?, updated_at = ? WHERE completed_at IS NULL',
      [now, now]
    );
    started = openKhatma(db, now);
  });
  return started ?? openKhatma(db);
}

/**
 * How long the current khatma looks like taking, at the pace so far.
 *
 * §6.7 wants pace — "at this rate, 87 days" — and nothing more: it is a
 * projection of what the user has been doing, not a target they have agreed to
 * and not a deadline they can miss. Null while there is not enough to project
 * from, which is honest rather than encouraging.
 */
export function khatmaPace(
  khatma: Khatma,
  now = Date.now()
): { daysElapsed: number; ayahsPerDay: number; daysRemaining: number } | null {
  const elapsedMs = now - khatma.startedAt;
  const daysElapsed = Math.max(1, Math.round(elapsedMs / 86_400_000));
  if (khatma.ayahs < 20 || elapsedMs < 86_400_000) return null;

  const ayahsPerDay = khatma.ayahs / daysElapsed;
  if (ayahsPerDay <= 0) return null;

  return {
    daysElapsed,
    ayahsPerDay,
    daysRemaining: Math.ceil((VERSE_COUNT - khatma.ayahs) / ayahsPerDay),
  };
}

// ---------------------------------------------------------------------------
// Recording a reading run
// ---------------------------------------------------------------------------

export interface ReadingRun {
  /** The ledger row this run is growing. Omit to start one. */
  id?: string;
  /**
   * Which surface is claiming these ayahs. The reader does not record what the
   * player is reciting and the player does not record what the reader is
   * showing — `source` is how the ledger says which of them counted it (§4.4).
   */
  source: Extract<ActivitySource, 'reader' | 'player'>;
  /** `read` from the reader, `listen` from the player. They share a goal unit. */
  kind: Extract<Practice, 'read' | 'listen'>;
  /** Corpus verse ids that have now been read, cumulative for this run. */
  verseIds: readonly number[];
  /**
   * The pages those ayahs are on, under the layout that was open. Empty when no
   * layout is bundled — with no layout there is no page to have read (§6.11).
   */
  pages?: readonly number[];
  /** Cumulative seconds for this run. */
  seconds?: number;
  /** Where the run has reached, for the ledger row's own surah/ayah. */
  surah: number;
  ayah: number;
  at?: number;
}

/**
 * Records a reading run, its pages, and its contribution to the khatma — in one
 * transaction, so the ledger and its coverage can never disagree.
 *
 * The run is **one row whose count grows**, like a dhikr sitting: `verseIds` is
 * everything the run has covered so far, not what changed since the last call,
 * so a caller that loses track cannot double-count. Returns the row id to pass
 * back next time.
 */
export function recordReadingRun(db: SQLiteDatabase, run: ReadingRun): string {
  const at = run.at ?? Date.now();
  const dayKey = dayKeyFor(new Date(at));
  let id = run.id ?? '';

  db.withTransactionSync(() => {
    id = writeActivity(db, {
      id: run.id,
      kind: run.kind,
      source: run.source,
      count: run.verseIds.length,
      seconds: run.seconds ?? 0,
      surah: run.surah,
      ayah: run.ayah,
      at,
    });

    recordPages(db, dayKey, run.kind, run.pages ?? [], at);
    coverKhatma(db, run.verseIds, run.pages ?? [], at);

    // `writeActivity` rolled the day up before the pages landed, and
    // `daily_summary.pages` is read out of `reading_pages`. Roll it up again so
    // the one row Home reads is the day the day actually was. `rollupDay`
    // recomputes a day whole, so running it twice costs a read, not a drift.
    rollupDay(db, dayKey);
  });

  return id;
}

/** One row per page touched. `INSERT OR IGNORE` is the "a page is a set" rule. */
function recordPages(
  db: SQLiteDatabase,
  dayKey: DayKey,
  kind: Practice,
  pages: readonly number[],
  at: number
): void {
  if (pages.length === 0) return;
  const statement = db.prepareSync(
    `INSERT OR IGNORE INTO reading_pages (day_key, kind, page, at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  try {
    for (const page of pages) {
      statement.executeSync([dayKey, kind, page, at, at]).resetSync();
    }
  } finally {
    statement.finalizeSync();
  }
}

/**
 * Folds a run into the running khatma, opening one if this is the first reading
 * the app has ever seen.
 *
 * Bits are only ever set, and the counters are recomputed from the bits rather
 * than incremented, so a repeated call is a no-op rather than a drift.
 */
function coverKhatma(
  db: SQLiteDatabase,
  verseIds: readonly number[],
  pages: readonly number[],
  at: number
): void {
  if (verseIds.length === 0) return;

  const current = getCurrentKhatma(db) ?? openKhatma(db, at);
  const row = db.getFirstSync<{ covered_verses: Uint8Array; covered_pages: Uint8Array }>(
    'SELECT covered_verses, covered_pages FROM khatma WHERE id = ?',
    current.id
  );
  if (!row) return;

  const verses = new Uint8Array(row.covered_verses);
  let changed = false;
  for (const verseId of verseIds) changed = setBit(verses, verseId) || changed;

  // The page bitmap is grown on demand rather than sized up front: how many
  // pages a mushaf has is a property of the layout, and the layout may not have
  // been bundled when this khatma was opened.
  const highestPage = pages.reduce((max, page) => Math.max(max, page), 0);
  const pageBytes = Math.max(row.covered_pages.length, Math.ceil(highestPage / 8));
  const covered = new Uint8Array(pageBytes);
  covered.set(row.covered_pages);
  for (const page of pages) changed = setBit(covered, page) || changed;

  if (!changed) return;

  const ayahs = popcount(verses);
  const pageCount = popcount(covered);
  const complete = ayahs >= VERSE_COUNT;

  db.runSync(
    `UPDATE khatma
        SET covered_verses = ?, covered_pages = ?, ayahs = ?, pages = ?,
            completed_at = COALESCE(completed_at, ?), updated_at = ?
      WHERE id = ?`,
    [verses, covered, ayahs, pageCount, complete ? at : null, at, current.id]
  );
}

function popcount(bitmap: Uint8Array): number {
  let total = 0;
  for (const byte of bitmap) {
    let value = byte;
    while (value !== 0) {
      total += value & 1;
      value >>= 1;
    }
  }
  return total;
}

/** Tables any read in this module depends on. */
export const QURAN_USER_TABLES = [
  USER_TABLES.bookmarks,
  USER_TABLES.lastRead,
  USER_TABLES.readingPages,
  USER_TABLES.khatma,
] as const;

/** The bookmarks screen and the reader's badge watch only these. */
export const BOOKMARK_TABLES = [USER_TABLES.bookmarks] as const;
export const LAST_READ_TABLES = [USER_TABLES.lastRead] as const;
export const KHATMA_TABLES = [USER_TABLES.khatma] as const;
