/**
 * Streaks and the lattice year (spec §6.7).
 *
 * A streak here is a count of days on which the user met **their own** minimum,
 * per practice. There is no global streak: the app is five practices, and one
 * number over all of them would be either trivial or punishing.
 *
 * What this module deliberately cannot express:
 *
 * - **Nothing reports a loss.** `current` and `best` are always returned
 *   together, because a broken streak is a fact, not a verdict, and "best 40 ·
 *   now 2" is the honest way to show it. There is no `brokenYesterday`, no
 *   `daysUntilLost`, and nothing to hang a loss-aversion notification off.
 * - **Nothing can be repaired.** A streak is derived from the ledger every time
 *   it is read, so there is no stored counter to top up — which is what makes
 *   streak repair, paid or otherwise, unimplementable rather than merely
 *   unimplemented.
 *
 * **Today never breaks a streak.** A run that reached yesterday is still
 * current: the day is not over, and telling someone at 9 a.m. that they have
 * lost something is the prompting §6.7 rules out.
 */

import { daysBetween, shiftDayKey, todayKey, type DayKey } from './day';
import { PRACTICES, type DailySummary, type Practice, type Streak } from './types';

/**
 * Every practice's streak, from the day summaries in ascending `day_key` order.
 *
 * One pass over every day the ledger knows about — a few hundred short rows a
 * year, and the caller memoises it against the database version. If it ever
 * stops being cheap, the fix is a rolling `streak_state` row, not a different
 * definition of a streak.
 */
export function computeStreaks(
  summaries: readonly DailySummary[],
  today: DayKey = todayKey()
): Map<Practice, Streak> {
  const yesterday = shiftDayKey(today, -1);

  const state = new Map<
    Practice,
    { run: number; best: number; lastMet: DayKey | null }
  >(PRACTICES.map((practice) => [practice, { run: 0, best: 0, lastMet: null }]));

  for (const summary of summaries) {
    for (const practice of summary.practicesMet) {
      const entry = state.get(practice);
      if (!entry) continue;

      // A run continues only across consecutive days. A gap of two or more —
      // including days the ledger has no row for at all — starts a new one.
      const consecutive = entry.lastMet !== null && daysBetween(entry.lastMet, summary.dayKey) === 1;
      entry.run = consecutive ? entry.run + 1 : 1;
      entry.best = Math.max(entry.best, entry.run);
      entry.lastMet = summary.dayKey;
    }
  }

  return new Map(
    PRACTICES.map((practice) => {
      const entry = state.get(practice)!;
      const alive = entry.lastMet === today || entry.lastMet === yesterday;
      return [
        practice,
        {
          practice,
          current: alive ? entry.run : 0,
          best: entry.best,
          lastMet: entry.lastMet,
        } satisfies Streak,
      ];
    })
  );
}

/**
 * How full one day's star is drawn in the lattice year (§6.7) — the share of
 * the practices the user asked for that they met.
 *
 * Zero when nothing is being tracked, rather than one: an empty goal set means
 * the app has been told to ask nothing, and a year of full stars for doing
 * nothing would be the app flattering the user.
 */
export function dayCompletion(summary: DailySummary, goalCount: number): number {
  if (goalCount <= 0) return 0;
  return Math.min(1, summary.practicesMet.length / goalCount);
}
