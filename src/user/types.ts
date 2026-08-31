/**
 * The shapes the writable user DB stores (spec §4.4) and the vocabulary the
 * rest of the app uses to talk about progress (§6.7).
 */

import type { DayKey } from './day';

/**
 * The five practices. `activity.kind` is one of these, onboarding's picker
 * (§6.12) multi-selects over them, and each carries its own goal and its own
 * streak — there is no global streak (§6.7).
 */
export const PRACTICES = ['read', 'listen', 'dhikr', 'adhkar', 'prayer'] as const;
export type Practice = (typeof PRACTICES)[number];

export function isPractice(value: string): value is Practice {
  return (PRACTICES as readonly string[]).includes(value);
}

/**
 * The surface an activity came from.
 *
 * It exists so the same ayah is not counted twice when the reader and the
 * player are both open (§4.4). Deduplication is the writer's job — the reader
 * does not record ayahs the player is currently reciting — and this column is
 * how the ledger records which of them claimed it.
 */
export type ActivitySource =
  | 'counter'
  | 'reader'
  | 'player'
  | 'adhkar'
  | 'prayer'
  /** Backfilled by a repair pass or an import rather than done in the app. */
  | 'restored';

/** A row of the append-only ledger. */
export interface Activity {
  id: string;
  kind: Practice;
  /** Epoch ms. */
  at: number;
  dayKey: DayKey;
  surah: number | null;
  ayah: number | null;
  /**
   * What was counted, in the practice's own natural unit: ayahs for `read` and
   * `listen`, repetitions for `dhikr`, completed sessions for `adhkar`, one per
   * prayer for `prayer`.
   */
  count: number;
  seconds: number;
  source: ActivitySource;
  updatedAt: number;
}

/**
 * One rolled-up row per day — what Home reads.
 *
 * A rollup, not a cache to be rebuilt: it is written in the same transaction as
 * the activity row that changed it, because Home renders with no skeleton (§9)
 * and mounts on every cold start (§6.1), so its stats have to be one row read.
 */
export interface DailySummary {
  dayKey: DayKey;
  /** Read and listened, summed. See `ActivitySource` on why that is not double counting. */
  ayahs: number;
  /**
   * Distinct mushaf pages touched that day, across every practice — a page read
   * and then listened to is one page. Zero for as long as no page layout is
   * bundled (§6.11 stage 1), which is the honest answer: with no layout there
   * is no page to have read.
   */
  pages: number;
  seconds: number;
  dhikrCount: number;
  prayers: number;
  /** The practices that met their own goal that day. */
  practicesMet: Practice[];
  updatedAt: number;
}

/**
 * The units a goal can be set in.
 *
 * `pages` only counts once a mushaf layout is bundled (§6.11 stage 1) — a page
 * goal in a build without one could never be met, which is the manufactured
 * failure §6.7 refuses.
 */
export type GoalUnit = 'ayahs' | 'pages' | 'minutes' | 'count';

/** A per-practice daily target, against the user's own minimum (§6.7). */
export interface Goal {
  practice: Practice;
  target: number;
  unit: GoalUnit;
  /** Epoch ms the target was last set — adaptive targets need to know how stale it is. */
  setAt: number;
  updatedAt: number;
}

/** Where a practice stands today, in its goal's unit. */
export interface GoalProgress {
  practice: Practice;
  goal: Goal | null;
  value: number;
  target: number;
  unit: GoalUnit;
  /** Clamped to 1. The ring on Home does not overfill. */
  fraction: number;
  met: boolean;
}

/**
 * Best and current, always together and permanently (§6.7). A broken streak is
 * a fact, not a verdict, so nothing here reports a *loss*.
 */
export interface Streak {
  practice: Practice;
  current: number;
  best: number;
  /** The most recent day the practice met its goal, or null if it never has. */
  lastMet: DayKey | null;
}

/** A saved dhikr (§6.3). */
export interface Dhikr {
  id: string;
  name: string;
  arabic: string | null;
  transliteration: string | null;
  translation: string | null;
  target: number;
  favorite: boolean;
  /** Set on the dhikrs seeded at first launch, so a reset knows what it shipped with. */
  presetKey: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * One sitting with one dhikr, autosaved on every tap (§6.3) so a killed app
 * never loses a count.
 */
export interface DhikrSession {
  id: string;
  dhikrId: string;
  count: number;
  /** The target at the time — editing the dhikr later must not rewrite history. */
  target: number;
  startedAt: number;
  completedAt: number | null;
  dayKey: DayKey;
  updatedAt: number;
}

/** A practice the user chose at onboarding, and where it sits on Home (§6.12). */
export interface ProfilePractice {
  practice: Practice;
  position: number;
  updatedAt: number;
}

/** What one practice added up to on one day, in its own natural units. */
export interface PracticeTotals {
  /** Ayahs, repetitions, sessions or prayers — see `Activity.count`. */
  count: number;
  seconds: number;
  /** Distinct pages, from `reading_pages`. Zero with no layout bundled (§6.11). */
  pages: number;
}

/** Every practice's totals for a day, including the ones at zero. */
export type DayTotals = Record<Practice, PracticeTotals>;

export function emptyTotals(): DayTotals {
  return {
    read: { count: 0, seconds: 0, pages: 0 },
    listen: { count: 0, seconds: 0, pages: 0 },
    dhikr: { count: 0, seconds: 0, pages: 0 },
    adhkar: { count: 0, seconds: 0, pages: 0 },
    prayer: { count: 0, seconds: 0, pages: 0 },
  };
}

/**
 * What a skipped onboarding leaves the user with (spec §6.12: "skipping leaves
 * the app fully usable on the defaults").
 *
 * Only the practices the app can actually record today. Offering a goal for
 * something that cannot yet be done would put a card on Home that is
 * permanently unmet — the opposite of §6.7's refusal to manufacture failure.
 * Each later milestone adds its own here as it lands: listen in M4, prayer in
 * M5, adhkar in M6. Existing installs keep whatever the user chose; this is
 * only the seed.
 */
export const DEFAULT_PRACTICES: readonly Practice[] = ['read', 'dhikr'];

/**
 * The practices the app can record **today**, and so the only ones onboarding
 * offers (§6.12).
 *
 * Distinct from `DEFAULT_PRACTICES`, which is what a skipped onboarding
 * pre-selects out of these. Offering a practice the app cannot yet record
 * would put a goal on Home that can never be met, which is the manufactured
 * failure §6.7 refuses; showing it greyed out would be an advertisement in the
 * middle of a first run. Each milestone adds its own word here: listen in M4,
 * prayer in M5, adhkar in M6.
 */
export const AVAILABLE_PRACTICES: readonly Practice[] = ['read', 'dhikr'];
