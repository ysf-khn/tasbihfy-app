/**
 * React bindings over the writable user DB.
 *
 * The counterpart to `src/quran/hooks.ts`, with one difference that shapes
 * every hook here: the corpus never changes, so its hooks are a plain
 * `useMemo`, while everything in this database can be written at any moment.
 * `useUserQuery` re-reads when the tables it names change — SQLite's own change
 * events are the subscription, so no write has to remember to notify.
 *
 * The reads are synchronous, so a screen mounts with its numbers already in
 * hand and no skeleton (§9). Home's is one row.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import {
  ACTIVITY_TABLES,
  dayTotals,
  getDailySummaries,
  getDailySummary,
  getAllDailySummaries,
  emptySummary,
} from './activity';
import {
  dayKeysBack,
  daysBetween,
  msUntilDayChange,
  shiftDayKey,
  todayKey,
  type DayKey,
} from './day';
import {
  COLLECTION_TABLES,
  getCollectionByKey,
  getCollections,
  type Collection,
} from './collections';
import { useUserDb, useUserQuery } from './db';
import { DHIKR_TABLES, getDhikr, getDhikrs, getSessionsForDay, openSession } from './dhikrs';
import { getGoalMap, getGoals, progressFor } from './goals';
import { getProfilePractices, PROFILE_TABLES } from './profile';
import {
  getBookmarkedVerseIds,
  getBookmarks,
  getCompletedKhatmas,
  getCurrentKhatma,
  BOOKMARK_TABLES,
  KHATMA_TABLES,
  type Bookmark,
  type Khatma,
} from './quran';
import { computeStreaks, dayCompletion } from './streaks';
import type {
  DailySummary,
  Dhikr,
  DhikrSession,
  DayTotals,
  Goal,
  GoalProgress,
  Practice,
  Streak,
} from './types';

const SUMMARY_TABLES = ACTIVITY_TABLES;
const EVERYTHING = [...ACTIVITY_TABLES, ...DHIKR_TABLES, ...PROFILE_TABLES] as const;

/**
 * Today's day key, kept correct across the boundary.
 *
 * Two ways it can change while a screen is mounted: the app sits open through
 * Fajr, or it comes back from the background on a later day. Both are handled —
 * the first by a timeout aimed at the boundary itself, the second by
 * `AppState`, because timers do not fire reliably while suspended.
 */
export function useTodayKey(): DayKey {
  const [key, setKey] = useState(todayKey);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const check = () => {
      setKey((current) => {
        const next = todayKey();
        return next === current ? current : next;
      });
      clearTimeout(timer);
      timer = setTimeout(check, msUntilDayChange());
    };

    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  return key;
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

/** The one row Home reads (§4.4). */
export function useDailySummary(dayKey: DayKey): DailySummary {
  return useUserQuery(SUMMARY_TABLES, (db) => getDailySummary(db, dayKey), [dayKey]);
}

export function useToday(): DailySummary {
  return useDailySummary(useTodayKey());
}

/**
 * Inclusive, oldest first, and **dense** — a day the ledger has no row for comes
 * back as an empty summary rather than being missing.
 *
 * The strip and the lattice year draw one cell per day, so a sparse result
 * would silently shorten the year. It is also the honest shape: a day with
 * nothing in it is a day, and §6.7 lets absence be visible.
 */
export function useDaySummaries(fromKey: DayKey, toKey: DayKey): DailySummary[] {
  return useUserQuery(
    SUMMARY_TABLES,
    (db) => {
      const rows = new Map(
        getDailySummaries(db, fromKey, toKey).map((summary) => [summary.dayKey, summary])
      );
      const span = daysBetween(fromKey, toKey);
      const days: DailySummary[] = [];
      for (let offset = 0; offset <= span; offset += 1) {
        const key = shiftDayKey(fromKey, offset);
        days.push(rows.get(key) ?? emptySummary(key));
      }
      return days;
    },
    [fromKey, toKey]
  );
}

/** The last `days` days ending today — the strip on Home and the lattice year. */
export function useRecentDays(days: number): DailySummary[] {
  const today = useTodayKey();
  const range = useMemo(() => dayKeysBack(today, days), [today, days]);
  return useDaySummaries(range[0], range[range.length - 1]);
}

/** Per-kind totals for a day, straight from the ledger. Not for Home. */
export function useDayTotals(dayKey: DayKey): DayTotals {
  return useUserQuery(SUMMARY_TABLES, (db) => dayTotals(db, dayKey), [dayKey]);
}

// ---------------------------------------------------------------------------
// Goals, profile, streaks
// ---------------------------------------------------------------------------

export function useGoals(): Goal[] {
  return useUserQuery(SUMMARY_TABLES, getGoals);
}

/** The practices the user chose, in the order Home draws them (§6.12). */
export function useProfilePractices(): Practice[] {
  return useUserQuery(PROFILE_TABLES, getProfilePractices);
}

/**
 * Where each chosen practice stands today, in its own unit — the rings on Home.
 *
 * Ordered by the profile, so personalisation shows up as the order of the cards
 * and nowhere else.
 */
export function useTodayProgress(): GoalProgress[] {
  const today = useTodayKey();
  return useUserQuery(
    EVERYTHING,
    (db) => {
      const goals = getGoalMap(db);
      const totals = dayTotals(db, today);
      return getProfilePractices(db).map((practice) =>
        progressFor(practice, goals.get(practice) ?? null, totals)
      );
    },
    [today]
  );
}

/**
 * Best and current for every practice (§6.7). Always both, permanently.
 *
 * One pass over every day the ledger knows about, memoised against the database
 * version — so it runs on a write, not on a render.
 */
export function useStreaks(): Map<Practice, Streak> {
  const today = useTodayKey();
  return useUserQuery(
    SUMMARY_TABLES,
    (db) => computeStreaks(getAllDailySummaries(db), today),
    [today]
  );
}

export function useStreak(practice: Practice): Streak {
  const streaks = useStreaks();
  return (
    streaks.get(practice) ?? { practice, current: 0, best: 0, lastMet: null }
  );
}

/** How full each day's star is drawn in the lattice year (§6.7). */
export function useDayCompletions(days: number): { dayKey: DayKey; completion: number }[] {
  const summaries = useRecentDays(days);
  const goalCount = useGoals().length;
  return useMemo(
    () =>
      summaries.map((summary) => ({
        dayKey: summary.dayKey,
        completion: dayCompletion(summary, goalCount),
      })),
    [summaries, goalCount]
  );
}

// ---------------------------------------------------------------------------
// Quran — bookmarks and khatma (§6.4, §6.7)
// ---------------------------------------------------------------------------

/** Every bookmark, newest first. */
export function useBookmarks(): Bookmark[] {
  return useUserQuery(BOOKMARK_TABLES, getBookmarks);
}

/**
 * Which of the ayahs on screen are bookmarked — one read for the window rather
 * than one per card. Pass the visible window, as `useWords` asks for.
 */
export function useBookmarkedVerses(verseIds: readonly number[]): Set<number> {
  return useUserQuery(BOOKMARK_TABLES, (db) => getBookmarkedVerseIds(db, verseIds), [
    verseIds.join(','),
  ]);
}

/**
 * The khatma in progress, or null before any reading has been recorded.
 *
 * Null is a real state and not a hole to fill: nothing starts a khatma but
 * reading, because §6.7 wants a description of what someone is doing rather
 * than a commitment they have to make first.
 */
export function useCurrentKhatma(): Khatma | null {
  return useUserQuery(KHATMA_TABLES, getCurrentKhatma);
}

/** Finished khatmas, most recent first. A real milestone, so they are kept. */
export function useCompletedKhatmas(): Khatma[] {
  return useUserQuery(KHATMA_TABLES, getCompletedKhatmas);
}

// ---------------------------------------------------------------------------
// Dhikr
// ---------------------------------------------------------------------------

export function useDhikrs(): Dhikr[] {
  return useUserQuery(DHIKR_TABLES, getDhikrs);
}

export function useDhikr(id: string | null): Dhikr | null {
  return useUserQuery(DHIKR_TABLES, (db) => (id ? getDhikr(db, id) : null), [id]);
}

export function useSessionsToday(): DhikrSession[] {
  const today = useTodayKey();
  return useUserQuery(DHIKR_TABLES, (db) => getSessionsForDay(db, today), [today]);
}

/**
 * The sitting the counter is on: today's unfinished one for this dhikr, or a
 * new one.
 *
 * Deliberately not a `useUserQuery`. The session is opened once, when the
 * screen arrives at a dhikr, and re-reading it on every write would fight the
 * counter — which writes on every tap. The count on screen is React state; this
 * only supplies the row it is saved to. `restart` is `resetSession`'s hook: the
 * sitting so far is closed, never zeroed.
 */
export function useCounterSession(dhikrId: string | null): {
  session: DhikrSession | null;
  restart: (next: DhikrSession) => void;
} {
  const db = useUserDb();
  const [restarted, setRestarted] = useState<DhikrSession | null>(null);

  // `openSession` resumes today's unfinished sitting before it creates one, so
  // running it again — a re-render, a remount, StrictMode's double invoke —
  // returns the same row rather than a second one. That idempotence is what
  // lets it sit in a memo instead of an effect, and the screen mount with a
  // session already in hand rather than a frame of null.
  const opened = useMemo(
    () => (dhikrId ? openSession(db, dhikrId) : null),
    [db, dhikrId]
  );

  const restart = useCallback((next: DhikrSession) => setRestarted(next), []);
  const session = restarted?.dhikrId === dhikrId ? restarted : opened;

  return { session, restart };
}

// --- Collections and playlists (§6.9) ----------------------------------------

/**
 * Every collection, shipped and user-made, in order.
 *
 * Re-reads whenever either table changes, so a rename or a reorder lands on
 * the Listen tab without anything having to tell it. The read is synchronous
 * and small — §9 wants local content on screen with no skeleton.
 */
export function useCollections(): Collection[] {
  return useUserQuery(COLLECTION_TABLES, getCollections);
}

/** One collection by its row id — what a detail screen is routed with. */
export function useCollection(id: string | undefined): Collection | null {
  return useUserQuery(
    COLLECTION_TABLES,
    (db) => (id ? (getCollections(db).find((entry) => entry.id === id) ?? null) : null),
    [id]
  );
}

/**
 * One collection by its stable key — what a plan (§6.7, M6) and Home's
 * occasion cards point at, since a uuid differs per device.
 */
export function useCollectionByKey(presetKey: string): Collection | null {
  return useUserQuery(COLLECTION_TABLES, (db) => getCollectionByKey(db, presetKey), [presetKey]);
}
