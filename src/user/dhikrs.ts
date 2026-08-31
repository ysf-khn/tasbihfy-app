/**
 * Saved dhikrs and the sittings spent on them (spec §6.3, §4.4).
 *
 * Two objects, and the distinction matters. A **dhikr** is a saved thing with a
 * name, an Arabic text and a target. A **session** is one sitting with one of
 * them, and it is what carries the count.
 *
 * **Sessions autosave on every tap.** SQLite is fast enough that no debounce
 * and no flush queue are needed, and a killed app never loses a count — the
 * tap that was on screen is already on disk. Every statement below is by
 * primary key for that reason.
 *
 * **A tap moves two rows: the session and the ledger.** They are written in one
 * transaction, so the counter and Home can never disagree. The ledger row is
 * keyed by the session id, so a sitting is one event whose count grows rather
 * than a hundred events — see `ActivityInput.id`.
 *
 * **Resetting closes the sitting, it does not zero it.** Otherwise the ledger
 * row would be rewritten to zero and 33 completed repetitions would vanish from
 * the day. §6.7 counts what the user did; nothing here may un-count it.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { rollupDay, writeActivity } from './activity';
import { dayKeyFor, todayKey, type DayKey } from './day';
import { newId } from './id';
import { DHIKR_PRESETS } from './presets';
import { USER_TABLES } from './schema';
import type { Dhikr, DhikrSession } from './types';

// ---------------------------------------------------------------------------
// Dhikrs
// ---------------------------------------------------------------------------

type DhikrRow = {
  id: string;
  name: string;
  arabic: string | null;
  transliteration: string | null;
  translation: string | null;
  target: number;
  favorite: number;
  preset_key: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

function toDhikr(row: DhikrRow): Dhikr {
  return {
    id: row.id,
    name: row.name,
    arabic: row.arabic,
    transliteration: row.transliteration,
    translation: row.translation,
    target: row.target,
    favorite: row.favorite === 1,
    presetKey: row.preset_key,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Favourites first, then the user's order. Tombstoned rows never appear. */
export function getDhikrs(db: SQLiteDatabase): Dhikr[] {
  return db
    .getAllSync<DhikrRow>(
      `SELECT * FROM dhikrs
        WHERE deleted_at IS NULL
        ORDER BY favorite DESC, sort_order, created_at`
    )
    .map(toDhikr);
}

export function getDhikr(db: SQLiteDatabase, id: string): Dhikr | null {
  const row = db.getFirstSync<DhikrRow>(
    'SELECT * FROM dhikrs WHERE id = ? AND deleted_at IS NULL',
    id
  );
  return row ? toDhikr(row) : null;
}

export interface DhikrInput {
  name: string;
  arabic?: string | null;
  transliteration?: string | null;
  translation?: string | null;
  target: number;
  favorite?: boolean;
}

export function createDhikr(db: SQLiteDatabase, input: DhikrInput): string {
  const id = newId();
  const now = Date.now();
  const next = db.getFirstSync<{ next: number }>(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM dhikrs'
  );

  db.runSync(
    `INSERT INTO dhikrs
       (id, name, arabic, transliteration, translation, target, favorite, sort_order,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.name.trim(),
      input.arabic ?? null,
      input.transliteration ?? null,
      input.translation ?? null,
      Math.max(1, Math.round(input.target)),
      input.favorite ? 1 : 0,
      next?.next ?? 0,
      now,
      now,
    ]
  );
  return id;
}

/**
 * Edits a saved dhikr. Only the fields given change.
 *
 * Retargeting does not touch sittings already recorded: `dhikr_sessions.target`
 * is a snapshot, so a session that reached 33 of 33 stays complete even after
 * the target is raised to 100.
 */
export function updateDhikr(db: SQLiteDatabase, id: string, patch: Partial<DhikrInput>): void {
  const sets: string[] = [];
  const values: (string | number | null)[] = [];

  const push = (column: string, value: string | number | null) => {
    sets.push(`${column} = ?`);
    values.push(value);
  };

  if (patch.name !== undefined) push('name', patch.name.trim());
  if (patch.arabic !== undefined) push('arabic', patch.arabic);
  if (patch.transliteration !== undefined) push('transliteration', patch.transliteration);
  if (patch.translation !== undefined) push('translation', patch.translation);
  if (patch.target !== undefined) push('target', Math.max(1, Math.round(patch.target)));
  if (patch.favorite !== undefined) push('favorite', patch.favorite ? 1 : 0);
  if (sets.length === 0) return;

  push('updated_at', Date.now());
  values.push(id);
  db.runSync(`UPDATE dhikrs SET ${sets.join(', ')} WHERE id = ?`, values);
}

export function setDhikrFavorite(db: SQLiteDatabase, id: string, favorite: boolean): void {
  updateDhikr(db, id, { favorite });
}

/**
 * Tombstones a dhikr.
 *
 * Not a delete: sessions reference it, so the counter's history would lose its
 * name, and §7's merge would resurrect a hard-deleted row on the next sync.
 */
export function deleteDhikr(db: SQLiteDatabase, id: string): void {
  const now = Date.now();
  db.runSync('UPDATE dhikrs SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
}

/**
 * Puts back any shipped dhikr the user has deleted, leaving everything they
 * wrote or edited alone — what "restore the default list" in Settings does.
 */
export function restorePresetDhikrs(db: SQLiteDatabase): void {
  const now = Date.now();
  db.withTransactionSync(() => {
    DHIKR_PRESETS.forEach((preset, index) => {
      const existing = db.getFirstSync<{ id: string; deleted_at: number | null }>(
        'SELECT id, deleted_at FROM dhikrs WHERE preset_key = ?',
        preset.key
      );

      if (existing) {
        if (existing.deleted_at !== null) {
          db.runSync('UPDATE dhikrs SET deleted_at = NULL, updated_at = ? WHERE id = ?', [
            now,
            existing.id,
          ]);
        }
        return;
      }

      db.runSync(
        `INSERT INTO dhikrs
           (id, name, arabic, transliteration, translation, target, preset_key, sort_order,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          preset.name,
          preset.arabic,
          preset.transliteration,
          preset.translation,
          preset.target,
          preset.key,
          index,
          now,
          now,
        ]
      );
    });
  });
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

type SessionRow = {
  id: string;
  dhikr_id: string;
  count: number;
  target: number;
  started_at: number;
  completed_at: number | null;
  day_key: string;
  updated_at: number;
};

function toSession(row: SessionRow): DhikrSession {
  return {
    id: row.id,
    dhikrId: row.dhikr_id,
    count: row.count,
    target: row.target,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    dayKey: row.day_key,
    updatedAt: row.updated_at,
  };
}

export function getSession(db: SQLiteDatabase, id: string): DhikrSession | null {
  const row = db.getFirstSync<SessionRow>('SELECT * FROM dhikr_sessions WHERE id = ?', id);
  return row ? toSession(row) : null;
}

/**
 * The sitting the counter should show for a dhikr: today's unfinished one, or a
 * new one.
 *
 * Resuming rather than always starting fresh is what makes leaving the screen
 * — or the app being killed — cost nothing. It is scoped to today because a
 * count left running for a week is not a sitting anyone means to continue.
 */
export function openSession(db: SQLiteDatabase, dhikrId: string): DhikrSession {
  const today = todayKey();
  const existing = db.getFirstSync<SessionRow>(
    `SELECT * FROM dhikr_sessions
      WHERE dhikr_id = ? AND day_key = ? AND completed_at IS NULL
      ORDER BY started_at DESC
      LIMIT 1`,
    [dhikrId, today]
  );
  if (existing) return toSession(existing);

  const dhikr = getDhikr(db, dhikrId);
  if (!dhikr) throw new Error(`No dhikr ${dhikrId}`);

  const id = newId();
  const now = Date.now();
  db.runSync(
    `INSERT INTO dhikr_sessions
       (id, dhikr_id, count, target, started_at, completed_at, day_key, updated_at)
     VALUES (?, ?, 0, ?, ?, NULL, ?, ?)`,
    [id, dhikrId, dhikr.target, now, dayKeyFor(new Date(now)), now]
  );

  return {
    id,
    dhikrId,
    count: 0,
    target: dhikr.target,
    startedAt: now,
    completedAt: null,
    dayKey: dayKeyFor(new Date(now)),
    updatedAt: now,
  };
}

/**
 * Writes the count for a sitting — one call per tap.
 *
 * The session row and its ledger row move together in one transaction, so the
 * number on the counter and the number on Home are the same number. The ledger
 * row is keyed by the session id, which is why a tap is an update rather than a
 * hundredth insert.
 */
export function setSessionCount(db: SQLiteDatabase, sessionId: string, count: number): void {
  const value = Math.max(0, Math.round(count));
  const now = Date.now();

  db.withTransactionSync(() => {
    const session = db.getFirstSync<SessionRow>(
      'SELECT * FROM dhikr_sessions WHERE id = ?',
      sessionId
    );
    if (!session) return;

    db.runSync('UPDATE dhikr_sessions SET count = ?, updated_at = ? WHERE id = ?', [
      value,
      now,
      sessionId,
    ]);

    // No seconds. A sitting is measured in repetitions, and wall-clock time
    // between opening the screen and the last tap is not time spent in dhikr —
    // a session resumed at 8 p.m. that was opened at dawn would claim fourteen
    // hours. §6.7 rules out counting time-in-app as progress for exactly this
    // reason, so `daily_summary.seconds` stays what it should be: time read and
    // listened to.
    writeActivity(db, {
      id: sessionId,
      kind: 'dhikr',
      source: 'counter',
      count: value,
      at: session.started_at,
    });
  });
}

/** Marks a sitting finished — at the target, or when the user closes it out. */
export function completeSession(db: SQLiteDatabase, sessionId: string): void {
  db.runSync('UPDATE dhikr_sessions SET completed_at = ?, updated_at = ? WHERE id = ?', [
    Date.now(),
    Date.now(),
    sessionId,
  ]);
}

/**
 * Starts the count again.
 *
 * The sitting so far is **closed, not erased**: its ledger row keeps every
 * repetition, and a fresh session begins at zero. A reset that zeroed the row
 * would delete a completed 33 from the day, which §6.7 does not allow. A
 * sitting that never got past zero is reused rather than left as litter.
 */
export function resetSession(db: SQLiteDatabase, sessionId: string): DhikrSession {
  const session = getSession(db, sessionId);
  if (!session) throw new Error(`No session ${sessionId}`);
  if (session.count === 0) return session;

  completeSession(db, sessionId);
  return openSession(db, session.dhikrId);
}

/** Today's sittings, most recent first — the counter's history strip. */
export function getSessionsForDay(db: SQLiteDatabase, dayKey: DayKey = todayKey()): DhikrSession[] {
  return db
    .getAllSync<SessionRow>(
      'SELECT * FROM dhikr_sessions WHERE day_key = ? ORDER BY started_at DESC',
      dayKey
    )
    .map(toSession);
}

/**
 * Closes sittings left open on days that have passed, so they stop being
 * offered as something to resume. Their ledger rows are untouched — the count
 * already happened.
 *
 * Runs once at startup. The re-rollup is belt and braces: the ledger row was
 * written on the last tap, so the summary should already be right.
 */
export function closeStaleSessions(db: SQLiteDatabase): number {
  const today = todayKey();
  const stale = db.getAllSync<{ id: string; day_key: string }>(
    'SELECT id, day_key FROM dhikr_sessions WHERE completed_at IS NULL AND day_key < ?',
    today
  );
  if (stale.length === 0) return 0;

  const now = Date.now();
  db.withTransactionSync(() => {
    for (const row of stale) {
      db.runSync('UPDATE dhikr_sessions SET completed_at = ?, updated_at = ? WHERE id = ?', [
        now,
        now,
        row.id,
      ]);
    }
    for (const dayKey of new Set(stale.map((row) => row.day_key))) {
      rollupDay(db, dayKey);
    }
  });

  return stale.length;
}

export const DHIKR_TABLES = [USER_TABLES.dhikrs, USER_TABLES.dhikrSessions] as const;
