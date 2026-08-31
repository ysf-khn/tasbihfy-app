/**
 * Per-practice daily goals (spec §6.7).
 *
 * The app is five practices, not one, so a single global streak would be either
 * trivial ("opened the app") or punishing ("did everything"). Each practice the
 * user chose at onboarding carries its own small target, and the streak counts
 * days where they met **their own** minimum. Someone who picked only dhikr has
 * a dhikr streak, and nothing on Home implies they are failing at four other
 * things.
 *
 * Two rules from §6.7 are enforced here rather than left to call sites:
 *
 * - **Defaults are deliberately tiny.** One page, three minutes, 33 dhikr. The
 *   low bar is the actual insight of this category, not the streak.
 * - **Targets adapt asymmetrically** — they fall quickly after a bad week and
 *   rise slowly after a good one. Adaptive difficulty that climbs as eagerly as
 *   it drops is how a habit app turns into a source of guilt. See `adaptTarget`.
 *
 * What is *not* here, permanently: any score, tier, level or total that claims
 * to measure what a practice was worth. Count what the user did (§6.7).
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import {
  PRACTICES,
  isPractice,
  type DayTotals,
  type Goal,
  type GoalProgress,
  type GoalUnit,
  type Practice,
  type PracticeTotals,
} from './types';

/**
 * The tiny defaults of §6.7, one per practice.
 *
 * Read is ten ayahs rather than "one page" because a page needs a bundled
 * mushaf layout (§6.11 stage 1), and a build without one would seed a goal that
 * could never be met. Ten is one page's worth at the corpus average, and the
 * unit becomes `pages` in a build that ships a layout.
 */
export const DEFAULT_GOALS: Record<Practice, { target: number; unit: GoalUnit }> = {
  read: { target: 10, unit: 'ayahs' },
  listen: { target: 3, unit: 'minutes' },
  dhikr: { target: 33, unit: 'count' },
  /** One session — the morning or the evening adhkar, whichever they open (M6). */
  adhkar: { target: 1, unit: 'count' },
  /** The five. A "tiny" prayer goal would be the app deciding which to skip. */
  prayer: { target: 5, unit: 'count' },
};

type GoalRow = {
  practice: string;
  target: number;
  unit: string;
  set_at: number;
  updated_at: number;
};

function toGoal(row: GoalRow): Goal | null {
  if (!isPractice(row.practice)) return null;
  return {
    practice: row.practice,
    target: row.target,
    unit: row.unit as GoalUnit,
    setAt: row.set_at,
    updatedAt: row.updated_at,
  };
}

export function getGoals(db: SQLiteDatabase): Goal[] {
  return db
    .getAllSync<GoalRow>('SELECT * FROM goals')
    .map(toGoal)
    .filter((goal): goal is Goal => goal !== null)
    .sort((a, b) => PRACTICES.indexOf(a.practice) - PRACTICES.indexOf(b.practice));
}

export function getGoalMap(db: SQLiteDatabase): Map<Practice, Goal> {
  return new Map(getGoals(db).map((goal) => [goal.practice, goal]));
}

export function getGoal(db: SQLiteDatabase, practice: Practice): Goal | null {
  const row = db.getFirstSync<GoalRow>('SELECT * FROM goals WHERE practice = ?', practice);
  return row ? toGoal(row) : null;
}

/**
 * Writing a goal lives in `activity.ts`, not here: changing a target changes
 * which practices today *met*, so the goal write and the re-rollup of
 * `daily_summary` have to be one transaction. This module stays pure logic and
 * reads, which is what lets the ledger import it without a cycle.
 */

/** How far a day's totals got in a goal's own unit. */
export function valueIn(unit: GoalUnit, totals: PracticeTotals): number {
  switch (unit) {
    case 'minutes':
      return Math.floor(totals.seconds / 60);
    case 'pages':
      return totals.pages;
    case 'ayahs':
    case 'count':
      return totals.count;
  }
}

export function progressFor(
  practice: Practice,
  goal: Goal | null,
  totals: DayTotals
): GoalProgress {
  const unit = goal?.unit ?? DEFAULT_GOALS[practice].unit;
  const target = goal?.target ?? DEFAULT_GOALS[practice].target;
  const value = valueIn(unit, totals[practice]);

  return {
    practice,
    goal,
    value,
    target,
    unit,
    // Clamped: the ring on Home does not overfill, and a day at 400% of a tiny
    // goal is not four days of anything.
    fraction: target > 0 ? Math.min(1, value / target) : 0,
    met: goal !== null && value >= target,
  };
}

/**
 * The practices that met their goal, sorted — exactly what `daily_summary`
 * stores. A practice with no goal cannot be met: the user never asked for it.
 */
export function metPractices(goals: Map<Practice, Goal>, totals: DayTotals): Practice[] {
  return PRACTICES.filter((practice) => {
    const goal = goals.get(practice);
    return goal !== undefined && valueIn(goal.unit, totals[practice]) >= goal.target;
  });
}

/**
 * The asymmetric adaptation of §6.7, given what the user actually managed over
 * a recent window.
 *
 * Falls to the median of the window as soon as the median is below target, and
 * rises by at most a tenth of the way toward it, and only once the window is
 * consistently over. The window is the caller's — a week, in practice.
 *
 * Not wired to a scheduler yet; whoever runs it decides when, and no
 * notification ever announces a change. Returns the target unchanged when there
 * is nothing to say.
 */
export function adaptTarget(current: number, recentValues: readonly number[]): number {
  if (recentValues.length < 3) return current;

  const sorted = [...recentValues].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];

  // Down, immediately and all the way. A target the user is not hitting is the
  // app being wrong about them, and it should stop being wrong today.
  if (median < current) return Math.max(1, Math.round(median));

  // Up only when there is real headroom — meeting the target exactly, every
  // day, leaves it alone. Raising the bar on someone for succeeding at it is
  // the ratchet §6.7 rules out.
  if (median === current) return current;

  // And then by a tenth of the gap, and only if the *worst* day in the window
  // still cleared the target, so one unusual week cannot move it.
  if (sorted[0] < current) return current;
  return current + Math.max(1, Math.round((median - current) / 10));
}
