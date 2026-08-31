/**
 * What the reader records (spec §6.4, §6.7).
 *
 * M3's one architectural change to the ledger: **reading starts writing to it**,
 * which is what makes a reading streak, a page count and a khatma possible at
 * all. The rule §6.7 imposes is the whole of the design here — *count what the
 * user did, never score what it was worth* — and it settles two questions that
 * would otherwise be arbitrary:
 *
 * - **What counts as having read an ayah?** That it was on screen long enough
 *   to have been read (`READ_DWELL_MS`). Flicking through a surah in two
 *   seconds records nothing, and no ayah is ever worth more than another.
 * - **Who counts it when the player is running?** The player. §4.4 keeps
 *   `source` on the ledger precisely so the same ayah is not counted twice when
 *   the reader and the player are both open, and deduplication is the writer's
 *   job: this recorder switches itself off while audio plays.
 *
 * A reading run is **one ledger row whose count grows**, the same shape as a
 * dhikr sitting (§6.3): `verseIds` is everything the run has covered, not what
 * changed, so a dropped tick cannot double-count.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

import { useUserDb } from '@/user/db';
import { recordReadingRun, READ_DWELL_MS } from '@/user/quran';

import { useQuranDb } from './db';
import { getVersePages } from './queries';

/** How often dwell is checked. Coarse enough to be free, fine enough to be fair. */
const TICK_MS = 1000;

/** An ayah on screen. Both numbers, because the ledger stores a human reference. */
export interface VisibleAyah {
  verseId: number;
  ayah: number;
}

export interface ReadingRecorder {
  /** Call from the list's viewability callback with the ayahs on screen. */
  onVisible: (ayahs: readonly VisibleAyah[]) => void;
}

/**
 * Records reading for one surah while the screen is focused.
 *
 * `enabled` is false while the player is reciting — see the header. `layoutId`
 * is null when no page layout is bundled, and then no page is recorded, which
 * is the honest answer rather than a guess at one (§6.11).
 */
export function useReadingRecorder({
  surah,
  layoutId,
  enabled,
}: {
  surah: number;
  layoutId: number | null;
  enabled: boolean;
}): ReadingRecorder {
  const quranDb = useQuranDb();
  const userDb = useUserDb();

  /** verse id -> when it came on screen. */
  const since = useRef<Map<number, number>>(new Map());
  /** verse id -> its ayah number, for the rows already counted. */
  const ayahOf = useRef<Map<number, number>>(new Map());
  const counted = useRef<Set<number>>(new Set());
  const run = useRef<{ id?: string; startedAt: number }>({ startedAt: 0 });
  // The tick reads `enabled` through a ref rather than depending on it: the
  // interval must not be torn down and restarted every time playback pauses,
  // or a dwell clock would restart with it.
  const enabledRef = useRef(enabled);
  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // A new surah is a new run: the ledger row carries a surah, and growing one
  // row across two surahs would make its reference meaningless.
  useEffect(() => {
    since.current = new Map();
    ayahOf.current = new Map();
    counted.current = new Set();
    run.current = { startedAt: 0 };
  }, [surah]);

  const onVisible = useCallback((ayahs: readonly VisibleAyah[]) => {
    const now = Date.now();
    const next = new Map<number, number>();
    for (const item of ayahs) {
      next.set(item.verseId, since.current.get(item.verseId) ?? now);
      ayahOf.current.set(item.verseId, item.ayah);
    }
    since.current = next;
  }, []);

  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        if (!enabledRef.current) {
          // Restart the dwell clocks rather than pausing them: an ayah that sat
          // on screen while the recitation moved past it was listened to, and
          // the player has already claimed it.
          const now = Date.now();
          since.current = new Map([...since.current.keys()].map((id) => [id, now]));
          return;
        }

        const now = Date.now();
        const promoted: number[] = [];
        for (const [verseId, seenAt] of since.current) {
          if (counted.current.has(verseId)) continue;
          if (now - seenAt < READ_DWELL_MS) continue;
          counted.current.add(verseId);
          promoted.push(verseId);
        }
        if (promoted.length === 0) return;

        if (run.current.startedAt === 0) run.current.startedAt = now;

        const verseIds = [...counted.current].sort((a, b) => a - b);
        const pages =
          layoutId === null
            ? []
            : [...new Set(getVersePages(quranDb, layoutId, promoted).values())];

        // The row points at the furthest ayah the run reached — what "where
        // were they" means for a run, as against `last_read`'s position.
        const furthest = verseIds[verseIds.length - 1];

        run.current.id = recordReadingRun(userDb, {
          id: run.current.id,
          kind: 'read',
          source: 'reader',
          verseIds,
          pages,
          seconds: Math.round((now - run.current.startedAt) / 1000),
          surah,
          ayah: ayahOf.current.get(furthest) ?? 1,
        });
      }, TICK_MS);

      return () => clearInterval(timer);
    }, [layoutId, quranDb, surah, userDb])
  );

  return { onVisible };
}
