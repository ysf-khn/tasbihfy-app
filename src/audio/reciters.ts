/**
 * The reciters the app offers (spec §4.3).
 *
 * **This list is data, not code.** It is whatever `npm run data:build` found in
 * `data/sources/` — one QUL ayah-by-ayah recitation export per reciter, each
 * carrying the audio URL and the word timestamps for all 6,236 ayahs in about
 * 0.9 MB. Adding a reciter is a download and a rebuild, not an edit here.
 *
 * That replaces what this file used to be: three reciters hard-coded beside
 * three remote ids, resolved at runtime through a third-party API. The audio
 * *files* are still not bundled and never will be — one full recitation is
 * 300 MB+ (§4.2) — but where they are is now something the app knows offline,
 * which is what §1 rule 1 asks of everything else in the reader.
 *
 * **A reciter can carry two recordings**, and `hasAyahAudio` / `hasSurahAudio`
 * say which this build has. Ayah-level is the reader's: play from an ayah,
 * repeat one, autoplay to the next, highlight words inside one — all ayah
 * shaped. Surah-level is Listen's (§6.9): one file, no seams, an ayah as a
 * window seeked into rather than loaded. **They are different takes by the same
 * reciter**, not one recording cut two ways, so their timings are never
 * interchangeable — `player.tsx` keeps them apart by mode.
 *
 * **No CDN path is written down anywhere.** Each reciter's URL template is
 * derived from their own export at build time and proved against every row, so
 * a reciter who moves host moves with their next rebuild rather than becoming a
 * silent 404.
 */

import { useMemo } from 'react';

import { useQuranDb } from '@/quran/db';
import { getRecitation, getRecitations } from '@/quran/queries';
import type { Recitation } from '@/quran/types';

/**
 * A reciter, and the recitation of theirs the app plays.
 *
 * This is the corpus's `Recitation` row. The alias is kept because the audio
 * layer, the download manager and the storage screen all speak of a "reciter",
 * and because `reciter.key` is the only field most of them touch.
 */
export type Reciter = Recitation;

/** Every bundled reciter, default first. Empty when none was built in. */
export function useReciters(): Reciter[] {
  const db = useQuranDb();
  return useMemo(() => getRecitations(db), [db]);
}

/**
 * The reciter a stored preference names, or the default, or null.
 *
 * Null is a real answer and means *this build has no recitation data at all*,
 * which is the same shape as a build with no mushaf layout: the feature is off,
 * not broken, and the caller hides its controls rather than showing a player
 * that cannot play. It is a build mistake, not a user state — `data:verify`
 * fails the build loudly — but the reader must not crash on it.
 */
export function useReciter(key: string | undefined): Reciter | null {
  const db = useQuranDb();
  return useMemo(() => getRecitation(db, key), [db, key]);
}
