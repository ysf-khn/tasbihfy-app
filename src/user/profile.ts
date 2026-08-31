/**
 * The practices the user chose, and their order on Home (spec §6.12, §4.4).
 *
 * This is the personalisation core. "What brings you here?" is a multi-select
 * over the five practices, and its answer sets which cards Home shows and in
 * what order, which goals exist, and — from M5 — which reminders are scheduled.
 *
 * **It does not change the tab bar.** Five is Android's ceiling, and changing
 * the set would remount the navigator; §6.1 draws that line and this module
 * stays on the Home side of it.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { rollupDay, setGoal } from './activity';
import { todayKey } from './day';
import { DEFAULT_GOALS } from './goals';
import { USER_TABLES } from './schema';
import { isPractice, type Practice, type ProfilePractice } from './types';

type ProfileRow = { practice: string; position: number; updated_at: number };

/** The chosen practices, in the order Home draws them. */
export function getProfile(db: SQLiteDatabase): ProfilePractice[] {
  return db
    .getAllSync<ProfileRow>('SELECT * FROM profile ORDER BY position')
    .filter((row): row is ProfileRow & { practice: Practice } => isPractice(row.practice))
    .map((row) => ({
      practice: row.practice,
      position: row.position,
      updatedAt: row.updated_at,
    }));
}

export function getProfilePractices(db: SQLiteDatabase): Practice[] {
  return getProfile(db).map((entry) => entry.practice);
}

/**
 * Replaces the chosen set, in the given order, and keeps `goals` in step:
 * a newly chosen practice gets its tiny default target, and a dropped one loses
 * the goal that asked something of the user.
 *
 * **Dropping a practice never touches the ledger.** Every activity row for it
 * survives, and so does the `practices_met` of every past day. Changing what
 * the app asks for is not the same as editing what the user did — and it is
 * reversible for exactly that reason.
 *
 * One transaction, ending in a re-rollup: today's `practices_met` depends on
 * which goals exist, so it has to be recomputed before anything reads it.
 */
export function setProfilePractices(db: SQLiteDatabase, practices: readonly Practice[]): void {
  const now = Date.now();
  const chosen = [...new Set(practices)];

  db.withTransactionSync(() => {
    const existing = new Set(getProfilePractices(db));

    db.runSync('DELETE FROM profile');
    chosen.forEach((practice, position) => {
      db.runSync('INSERT INTO profile (practice, position, updated_at) VALUES (?, ?, ?)', [
        practice,
        position,
        now,
      ]);
      existing.delete(practice);
    });

    // Anything still in `existing` was deselected.
    for (const dropped of existing) {
      db.runSync('DELETE FROM goals WHERE practice = ?', dropped);
    }

    // A chosen practice with no goal gets the default; one that already has a
    // goal keeps the target the user set. Re-picking a practice must not reset
    // an intention they deliberately changed.
    const withGoals = new Set(
      db.getAllSync<{ practice: string }>('SELECT practice FROM goals').map((row) => row.practice)
    );
    for (const practice of chosen) {
      if (withGoals.has(practice)) continue;
      const goal = DEFAULT_GOALS[practice];
      db.runSync(
        'INSERT INTO goals (practice, target, unit, set_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [practice, goal.target, goal.unit, now, now]
      );
    }

    rollupDay(db, todayKey());
  });
}

/**
 * The whole of onboarding's two personalisation screens in one call: the
 * practice picker (`practices`, in the order they were offered) and the daily
 * intention (`targets`, in each practice's default unit).
 *
 * Targets are optional per practice — §6.12's screens are skippable, and
 * skipping the intention leaves the tiny default in place.
 */
export function applyOnboarding(
  db: SQLiteDatabase,
  practices: readonly Practice[],
  targets: Partial<Record<Practice, number>> = {}
): void {
  setProfilePractices(db, practices);
  for (const practice of practices) {
    const target = targets[practice];
    if (target !== undefined) setGoal(db, practice, target);
  }
}

export const PROFILE_TABLES = [USER_TABLES.profile, USER_TABLES.goals] as const;
