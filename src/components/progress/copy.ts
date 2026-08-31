/**
 * The words the progress surfaces use (spec §6.7).
 *
 * Kept in one file because the tone is the design here. Every string below is a
 * statement about what happened — a count, a unit, a number of days — and none
 * of them evaluates it. "12 of 10 ayahs" is a fact; "great work" is the app
 * having an opinion about someone's worship, and "you have earned" is worse.
 *
 * The streak line is the load-bearing one. §6.7 requires best and current
 * **together, permanently**, because a broken streak is a fact and not a
 * verdict — so there is no function here that returns only the current streak,
 * and nothing that can phrase a streak as something about to be lost.
 */

import type { Goal, GoalProgress, GoalUnit, Practice, Streak } from '@/user/types';

export const PRACTICE_LABEL: Record<Practice, string> = {
  read: 'Read',
  listen: 'Listen',
  dhikr: 'Dhikr',
  adhkar: 'Adhkar',
  prayer: 'Prayer',
};

/** What the practice's card says it is for, when there is room for a line. */
export const PRACTICE_BLURB: Record<Practice, string> = {
  read: 'Read from the Quran',
  listen: 'Listen to a recitation',
  dhikr: 'Count a dhikr',
  adhkar: 'Morning or evening adhkar',
  prayer: 'Log the five',
};

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** The noun a target is measured in — never bare "count". */
export function unitNoun(practice: Practice, unit: GoalUnit, value: number): string {
  switch (unit) {
    case 'ayahs':
      return plural(value, 'ayah', 'ayahs');
    case 'pages':
      return plural(value, 'page', 'pages');
    case 'minutes':
      return plural(value, 'minute', 'minutes');
    case 'count':
      if (practice === 'prayer') return plural(value, 'prayer', 'prayers');
      if (practice === 'adhkar') return plural(value, 'session', 'sessions');
      return '';
  }
}

/** "7 of 10 ayahs", "40 of 33". */
export function formatProgress(progress: GoalProgress): string {
  const noun = unitNoun(progress.practice, progress.unit, progress.target);
  return `${progress.value} of ${progress.target}${noun ? ` ${noun}` : ''}`;
}

/** "33 a day", for a goal shown outside the context of today. */
export function formatGoal(goal: Goal): string {
  const noun = unitNoun(goal.practice, goal.unit, goal.target);
  return `${goal.target}${noun ? ` ${noun}` : ''} a day`;
}

/**
 * "best 40 · now 2" — §6.7's exact shape, and the only way a streak is ever
 * phrased. Both numbers, always, including when they are the same and when
 * both are zero.
 */
export function formatStreak(streak: Streak): string {
  return `best ${streak.best} · now ${streak.current}`;
}

/** "4 days, 12 pages" — the plain summary a strip or a header carries. */
export function formatDays(days: number): string {
  return `${days} ${plural(days, 'day', 'days')}`;
}
