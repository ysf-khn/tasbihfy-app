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
 * **Whole surahs, however many, are the first case.** A multi-surah range such
 * as Juz 'Amma (78:1 to 114:6) is stored as one row and covers thirty-seven
 * whole surahs, so it plays as thirty-seven surah files in turn rather than as
 * 564 ayah files — `surahQueueOf` is where that is worked out, and the engine's
 * queue is a list of surahs for exactly this reason.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { getChapter, getVerseRange } from '@/quran/queries';
import type { Collection } from '@/user/collections';

import type { PlaybackState, QueueItem } from './player';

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
 * The collection as a **queue of surahs**, or null when it is not one.
 *
 * An item qualifies when it starts at ayah 1 of its first surah and ends at the
 * last ayah of its last surah — so it covers whole surahs and nothing partial.
 * A multi-surah item expands: Juz 'Amma is stored as the single range 78:1 to
 * 114:6 and comes back as the thirty-seven surahs 78…114, which is what closes
 * the gap this module used to record. Streaming 564 ayah files to play it was a
 * limitation of the engine's queue, not of the data; now that the queue holds
 * surahs, the data was always right.
 *
 * Null for anything partial — "Ayatul Kursi and the last two of Al-Baqarah" is
 * three ayahs out of the middle of a surah and can only be an ayah queue.
 */
export function surahQueueOf(
  quranDb: SQLiteDatabase,
  collection: Collection
): number[] | null {
  const queue: number[] = [];
  for (const item of collection.items) {
    if (item.firstAyah !== 1) return null;
    const last = getChapter(quranDb, item.lastSurah);
    if (!last || last.versesCount !== item.lastAyah) return null;
    if (item.lastSurah < item.firstSurah) return null;
    for (let surah = item.firstSurah; surah <= item.lastSurah; surah += 1) queue.push(surah);
  }
  return queue.length > 0 ? queue : null;
}

/**
 * Plays a collection, in whichever mode its shape allows.
 *
 * Both of §6.9's collection surfaces — the shelf on the Listen index and the
 * collection screen — press the same play button, so the choice lives here
 * rather than twice. It takes the engine rather than returning a plan because
 * the plan is two different calls, and a caller holding a tagged union would
 * have to re-derive which one from it.
 */
export function startCollection(
  playback: PlaybackState,
  quranDb: SQLiteDatabase,
  collection: Collection
): void {
  const surahs = surahQueueOf(quranDb, collection);
  if (surahs) {
    playback.playSurahs(surahs);
    return;
  }
  const queue = collectionQueue(quranDb, collection);
  if (queue.length > 0) playback.playFrom(queue[0], queue);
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
