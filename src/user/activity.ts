/**
 * The activity ledger and the rollup over it (spec §4.4, §6.7).
 *
 * Progress, streaks and khatma tracking all need history, not state — a
 * last-read pointer cannot tell you whether someone read yesterday. So the
 * writable DB is built around an append-only log of what the user did, and the
 * aggregates are rolled up rather than recomputed.
 *
 * Three things about this module are decisions rather than plumbing:
 *
 * - **The rollup is written in the same transaction as the row that changed
 *   it.** Home renders with no skeleton (§9) and mounts on every cold start
 *   (§6.1), so its stats have to be one row read — never an aggregate over a
 *   log that grows for years. `daily_summary` is therefore a rollup, not a
 *   cache to be rebuilt.
 * - **A day is recomputed whole, not adjusted by a delta.** `rollupDay` reads
 *   that day's activity rows and overwrites the summary. It is bounded by one
 *   day of one user's practice, it makes the ledger the only source of truth,
 *   and it is self-healing: a summary that ever drifts is repaired by the next
 *   write to that day rather than staying wrong forever.
 * - **Goals are written here too.** Changing a target changes which practices
 *   today met, so the goal write and the re-rollup are one transaction. See the
 *   note in `goals.ts`.
 *
 * `day_key` is denormalised at write time from that day's Fajr (`day.ts`).
 * Deriving it at read time would silently re-bucket history the first time the
 * user crosses a timezone, quietly rewriting a streak they earned.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { dayKeyFor, todayKey, type DayKey } from './day';
import { USER_TABLES } from './schema';
import { DEFAULT_GOALS, getGoalMap, metPractices } from './goals';
import { newId } from './id';
import {
  emptyTotals,
  isPractice,
  type Activity,
  type ActivitySource,
  type DailySummary,
  type DayTotals,
  type GoalUnit,
  type Practice,
} from './types';

export interface ActivityInput {
  kind: Practice;
  source: ActivitySource;
  /** In the practice's own unit — see `Activity.count`. */
  count?: number;
  seconds?: number;
  surah?: number | null;
  ayah?: number | null;
  /** Epoch ms; defaults to now. The day key is derived from it. */
  at?: number;
  /**
   * Supply to keep writing to one event.
   *
   * A dhikr sitting is one event whose count grows, not a hundred events, and
   * §6.3 autosaves it on every tap — so the counter passes its session id and
   * the row is updated in place. That is the one exception to append-only, and
   * it is safe for the merge in §7: a sitting happens on exactly one device, so
   * last-write-wins on `updated_at` always picks the device that was counting.
   */
  id?: string;
}

/**
 * Appends an event to the ledger — or updates the one at `input.id` — and folds
 * the day it belongs to back into `daily_summary`.
 *
 * Returns the row id, which the counter keeps for its next tap.
 */
export function recordActivity(db: SQLiteDatabase, input: ActivityInput): string {
  let id = '';
  db.withTransactionSync(() => {
    id = writeActivity(db, input);
  });
  return id;
}

/**
 * The same write, without opening a transaction — for a caller that already has
 * one open and needs its own rows to land or fail with the ledger's.
 *
 * `dhikr_sessions` is the reason this exists: a tap has to move the session row
 * and the ledger row together or not at all, and SQLite has no nested
 * transactions.
 */
export function writeActivity(db: SQLiteDatabase, input: ActivityInput): string {
  const id = input.id ?? newId();
  const at = input.at ?? Date.now();
  const dayKey = dayKeyFor(new Date(at));
  const now = Date.now();

  db.runSync(
    `INSERT INTO activity
       (id, kind, at, day_key, surah, ayah, count, seconds, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       at = excluded.at,
       surah = excluded.surah,
       ayah = excluded.ayah,
       count = excluded.count,
       seconds = excluded.seconds,
       updated_at = excluded.updated_at`,
    [
      id,
      input.kind,
      at,
      dayKey,
      input.surah ?? null,
      input.ayah ?? null,
      Math.max(0, Math.round(input.count ?? 0)),
      Math.max(0, Math.round(input.seconds ?? 0)),
      input.source,
      now,
    ]
  );
  rollupDay(db, dayKey);

  return id;
}

/** One ledger row, for a caller resuming a sitting it started earlier. */
export function getActivity(db: SQLiteDatabase, id: string): Activity | null {
  const row = db.getFirstSync<ActivityRow>('SELECT * FROM activity WHERE id = ?', id);
  return row ? toActivity(row) : null;
}

type ActivityRow = {
  id: string;
  kind: string;
  at: number;
  day_key: string;
  surah: number | null;
  ayah: number | null;
  count: number;
  seconds: number;
  source: string;
  updated_at: number;
};

function toActivity(row: ActivityRow): Activity | null {
  if (!isPractice(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind,
    at: row.at,
    dayKey: row.day_key,
    surah: row.surah,
    ayah: row.ayah,
    count: row.count,
    seconds: row.seconds,
    source: row.source as ActivitySource,
    updatedAt: row.updated_at,
  };
}

/**
 * What each practice added up to on one day, straight from the ledger.
 *
 * The one aggregate the app runs, and it is bounded by a single day over an
 * index on `day_key`. Home never calls it — Home reads the summary row.
 */
export function dayTotals(db: SQLiteDatabase, dayKey: DayKey): DayTotals {
  const totals = emptyTotals();
  const rows = db.getAllSync<{ kind: string; count: number; seconds: number }>(
    `SELECT kind, SUM(count) AS count, SUM(seconds) AS seconds
       FROM activity
      WHERE day_key = ?
      GROUP BY kind`,
    dayKey
  );

  for (const row of rows) {
    if (!isPractice(row.kind)) continue;
    totals[row.kind] = { count: row.count, seconds: row.seconds, pages: 0 };
  }

  // Pages are a set, not a sum (§6.11): a page re-opened is not a second page.
  // `reading_pages` holds one row per page touched, so counting rows is the
  // answer and the ledger never has to carry a page column it could double.
  const pageRows = db.getAllSync<{ kind: string; pages: number }>(
    `SELECT kind, COUNT(*) AS pages FROM reading_pages WHERE day_key = ? GROUP BY kind`,
    dayKey
  );
  for (const row of pageRows) {
    if (!isPractice(row.kind)) continue;
    totals[row.kind] = { ...totals[row.kind], pages: row.pages };
  }

  return totals;
}

/**
 * Recomputes one day's summary from the ledger.
 *
 * Call inside a transaction that has just written to that day. Exported because
 * a goal change and a repair pass both need it, not because screens do.
 */
export function rollupDay(db: SQLiteDatabase, dayKey: DayKey): void {
  const totals = dayTotals(db, dayKey);
  const goals = getGoalMap(db);

  // Read and listened, summed. Not double counting: a writer never records an
  // ayah the other surface is already claiming, which is what `source` is for.
  const ayahs = totals.read.count + totals.listen.count;
  const seconds = Object.values(totals).reduce((sum, practice) => sum + practice.seconds, 0);

  // Distinct across practices as well as within one: a page read and then
  // listened to is one page of the mushaf either way.
  const pages =
    db.getFirstSync<{ pages: number }>(
      'SELECT COUNT(DISTINCT page) AS pages FROM reading_pages WHERE day_key = ?',
      dayKey
    )?.pages ?? 0;

  db.runSync(
    `INSERT INTO daily_summary
       (day_key, ayahs, pages, seconds, dhikr_count, prayers, practices_met, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (day_key) DO UPDATE SET
       ayahs = excluded.ayahs,
       pages = excluded.pages,
       seconds = excluded.seconds,
       dhikr_count = excluded.dhikr_count,
       prayers = excluded.prayers,
       practices_met = excluded.practices_met,
       updated_at = excluded.updated_at`,
    [
      dayKey,
      ayahs,
      // Zero for as long as no page layout is bundled (§6.11 stage 1) — with no
      // layout there is no page to have read, which is the honest answer rather
      // than a guess at one.
      pages,
      seconds,
      totals.dhikr.count,
      totals.prayer.count,
      metPractices(goals, totals).join(','),
      Date.now(),
    ]
  );
}

// ---------------------------------------------------------------------------
// Goals — written here because a target change re-rolls the day. See goals.ts.
// ---------------------------------------------------------------------------

/**
 * Sets or replaces a practice's target. `set_at` moves with it, because
 * `adaptTarget` needs to know how long the current target has been in force.
 */
export function setGoal(
  db: SQLiteDatabase,
  practice: Practice,
  target: number,
  unit: GoalUnit = DEFAULT_GOALS[practice].unit
): void {
  const now = Date.now();
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO goals (practice, target, unit, set_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (practice) DO UPDATE SET
         target = excluded.target,
         unit = excluded.unit,
         set_at = excluded.set_at,
         updated_at = excluded.updated_at`,
      [practice, Math.max(1, Math.round(target)), unit, now, now]
    );
    rollupDay(db, todayKey());
  });
}

/**
 * Drops a practice's goal — what deselecting it in Settings or onboarding does.
 *
 * The ledger keeps every activity row for that practice. Removing a goal stops
 * the app asking anything of the user; it never erases what they did, and past
 * days keep the `practices_met` they earned.
 */
export function removeGoal(db: SQLiteDatabase, practice: Practice): void {
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM goals WHERE practice = ?', practice);
    rollupDay(db, todayKey());
  });
}

// ---------------------------------------------------------------------------
// Reading the rollup
// ---------------------------------------------------------------------------

type SummaryRow = {
  day_key: string;
  ayahs: number;
  pages: number;
  seconds: number;
  dhikr_count: number;
  prayers: number;
  practices_met: string;
  updated_at: number;
};

function toSummary(row: SummaryRow): DailySummary {
  return {
    dayKey: row.day_key,
    ayahs: row.ayahs,
    pages: row.pages,
    seconds: row.seconds,
    dhikrCount: row.dhikr_count,
    prayers: row.prayers,
    practicesMet: row.practices_met.split(',').filter(isPractice),
    updatedAt: row.updated_at,
  };
}

/** A day with nothing in it, so callers never branch on null. */
export function emptySummary(dayKey: DayKey): DailySummary {
  return {
    dayKey,
    ayahs: 0,
    pages: 0,
    seconds: 0,
    dhikrCount: 0,
    prayers: 0,
    practicesMet: [],
    updatedAt: 0,
  };
}

/** The one row Home reads. */
export function getDailySummary(db: SQLiteDatabase, dayKey: DayKey): DailySummary {
  const row = db.getFirstSync<SummaryRow>(
    'SELECT * FROM daily_summary WHERE day_key = ?',
    dayKey
  );
  return row ? toSummary(row) : emptySummary(dayKey);
}

/** Inclusive range, oldest first — the two-week strip and the lattice year. */
export function getDailySummaries(
  db: SQLiteDatabase,
  fromKey: DayKey,
  toKey: DayKey
): DailySummary[] {
  return db
    .getAllSync<SummaryRow>(
      `SELECT * FROM daily_summary
        WHERE day_key BETWEEN ? AND ?
        ORDER BY day_key`,
      [fromKey, toKey]
    )
    .map(toSummary);
}

/** Every day the ledger knows about, oldest first. Used by streaks and §6.7's year. */
export function getAllDailySummaries(db: SQLiteDatabase): DailySummary[] {
  return db
    .getAllSync<SummaryRow>('SELECT * FROM daily_summary ORDER BY day_key')
    .map(toSummary);
}

/** Tables any read in this module depends on. */
export const ACTIVITY_TABLES = [
  USER_TABLES.activity,
  USER_TABLES.dailySummary,
  USER_TABLES.goals,
  USER_TABLES.readingPages,
] as const;
