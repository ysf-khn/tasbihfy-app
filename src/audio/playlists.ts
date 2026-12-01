/**
 * Turning a collection into something the player can play (spec §6.9).
 *
 * This is the one place §4.4's collections meet the corpus. The user database
 * stores an item as two verse *keys* and never opens `quran.db`; the engine
 * wants a queue of corpus ids. Both databases are open here, which is why the
 * bridge lives in `src/audio/` rather than in either of them.
 *
 * **A collection plays in whichever mode suits its shape**, which is the only
 * real decision in this file:
 *
 * - One item covering exactly one whole surah — Al-Kahf, Al-Mulk — plays
 *   **gaplessly**, as a single file, because that is what the recording is for
 *   and a seam every few seconds is the thing §6.9 separates Listen to avoid.
 * - Anything else plays as an **ayah queue**: mixed ranges cannot be expressed
 *   as surah files at all. "Ayatul Kursi and the last two of Al-Baqarah" is
 *   three ayahs out of the middle of a surah.
 *
 * **A known limit, recorded rather than hidden:** a multi-surah range such as
 * Juz 'Amma (78:1 to 114:6, 564 ayahs across 37 surahs) falls into the second
 * case and streams 564 small files. It would be better as 37 surah files played
 * in turn, but the engine plays one surah at a time — there is no surah-level
 * queue yet. That is engine work, not a change here.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { getChapter, getVerseRange } from '@/quran/queries';
import type { Collection } from '@/user/collections';

import type { QueueItem } from './player';

/**
 * Every ayah of a collection, in the order its items are arranged.
 *
 * Ranges are resolved one at a time rather than merged, because the order is
 * the playlist's rather than the mushaf's: a user can put An-Nas before
 * Al-Fatihah, and "last two of Al-Baqarah" may legitimately sit before
 * "Ayatul Kursi". A duplicate ayah across two items is kept — it was put there
 * twice on purpose.
 */
export function collectionQueue(quranDb: SQLiteDatabase, collection: Collection): QueueItem[] {
  return collection.items.flatMap((item) =>
    getVerseRange(
      quranDb,
      { surah: item.firstSurah, ayah: item.firstAyah },
      { surah: item.lastSurah, ayah: item.lastAyah }
    )
  );
}

/**
 * The surah this collection *is*, when it is exactly one whole surah.
 *
 * Returns null for anything else — several items, a partial surah, or a range
 * that crosses a surah boundary. The caller uses it to choose gapless playback
 * over the ayah queue, so a false positive here would play the wrong thing;
 * both ends are checked against the corpus rather than assumed from ayah 1.
 */
export function wholeSurahOf(quranDb: SQLiteDatabase, collection: Collection): number | null {
  if (collection.items.length !== 1) return null;
  const [item] = collection.items;
  if (item.firstSurah !== item.lastSurah) return null;
  if (item.firstAyah !== 1) return null;

  const chapter = getChapter(quranDb, item.firstSurah);
  if (!chapter || chapter.versesCount !== item.lastAyah) return null;
  return item.firstSurah;
}

/** How many ayahs a collection covers, for a subtitle. One read per item. */
export function collectionLength(quranDb: SQLiteDatabase, collection: Collection): number {
  return collectionQueue(quranDb, collection).length;
}

/**
 * `18:1–18:110` as `Al-Kahf`, `2:285–2:286` as `Al-Baqarah 285–286`.
 *
 * A whole surah is named rather than numbered, because that is how anyone
 * refers to it; a partial range keeps its ayah numbers, because that is the
 * only thing distinguishing it from the whole.
 */
export function describeRange(
  quranDb: SQLiteDatabase,
  item: { firstSurah: number; firstAyah: number; lastSurah: number; lastAyah: number }
): string {
  const first = getChapter(quranDb, item.firstSurah);
  const firstName = first?.nameSimple ?? `Surah ${item.firstSurah}`;

  if (item.firstSurah !== item.lastSurah) {
    const last = getChapter(quranDb, item.lastSurah);
    return `${firstName} ${item.firstAyah} — ${last?.nameSimple ?? item.lastSurah} ${item.lastAyah}`;
  }
  if (item.firstAyah === 1 && first && first.versesCount === item.lastAyah) return firstName;
  if (item.firstAyah === item.lastAyah) return `${firstName} ${item.firstAyah}`;
  return `${firstName} ${item.firstAyah}–${item.lastAyah}`;
}
