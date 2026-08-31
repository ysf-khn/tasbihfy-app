/**
 * The counter's milestones (spec §6.3: 25/50/75/100% with encouragement).
 *
 * Every line here had to pass one test, from §6.7: **count what the user did,
 * never score what it was worth.** So a milestone marks a position in the
 * count — a quarter, a half, the target — and says nothing about the worth of
 * the dhikr, the reward earned, or the user's standing. "A quarter of the way"
 * is a fact about a number. "You have earned…" would be the app issuing
 * receipts for worship, which is the thing most likely to offend the people who
 * care most.
 *
 * They are also quiet. A milestone appears, and it is gone at the next tap; it
 * never blocks, never asks for anything, and never appears twice for the same
 * threshold in one sitting.
 */

export interface Milestone {
  /** Fraction of the target this marks. */
  at: number;
  message: string;
}

export const MILESTONES: readonly Milestone[] = [
  { at: 0.25, message: 'A quarter of the way' },
  { at: 0.5, message: 'Halfway' },
  { at: 0.75, message: 'Three quarters' },
  { at: 1, message: 'Complete' },
];

/**
 * The milestone a tap just crossed, if any.
 *
 * Compares the count before and after rather than testing the count alone, so
 * a target that a single tap overshoots — 33 reached from 32 with a target of
 * 33 — still reports it, and a count arrived at from above (which cannot happen
 * while counting up, but can after an edit) reports nothing.
 */
export function crossedMilestone(
  previous: number,
  current: number,
  target: number
): Milestone | null {
  if (target <= 0 || current <= previous) return null;

  // Highest first: a tap that crosses two thresholds at once — possible with a
  // target of 2 or 3 — announces the further one.
  for (let index = MILESTONES.length - 1; index >= 0; index -= 1) {
    const milestone = MILESTONES[index];
    const threshold = Math.ceil(target * milestone.at);
    if (previous < threshold && current >= threshold) return milestone;
  }
  return null;
}

/** Whether the count has reached the target — where the success haptic fires. */
export function isComplete(count: number, target: number): boolean {
  return target > 0 && count >= target;
}
