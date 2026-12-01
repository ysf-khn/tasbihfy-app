/**
 * One surah's recitation: where each ayah's audio is, and when each word inside
 * it is said (spec §4.3, §6.4).
 *
 * This used to be a network fetch — one manifest per surah from a third-party
 * API, cached to a file under Documents, with all the failure modes that
 * implies: a first play that needed signal, a cache that could be evicted, and
 * an outage that took new audio and new tafsir down together.
 *
 * It is now a read over the bundled corpus. QUL publishes each reciter's
 * ayah-by-ayah recitation as 6,236 rows of URL, duration and word segments;
 * the pipeline packs one into `quran.db` for about 1.4 MB, and this is the read
 * over it. So:
 *
 * - **nothing about playback needs the network except the audio bytes**, which
 *   is the one thing that genuinely has to come down a wire;
 * - word highlight works on the first play, streamed, offline-after-download,
 *   and on a plane with a downloaded surah — with no second thing to fetch and
 *   no second thing to forget;
 * - and no reciter's CDN path is written down in this repository. The template
 *   is derived from each reciter's own export at build time and proved against
 *   every one of their rows.
 *
 * **Segments key on word position, which is aligned across all four scripts**
 * (`Word.position`), so a highlight computed here is correct whichever script
 * the reader is set to — the same property §6.11 relies on for page mode.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { getSurahRecitation } from '@/quran/queries';
import type { RecitedWord } from '@/quran/types';

import type { Reciter } from './reciters';

/** A word's window inside its ayah's audio file, in milliseconds. */
export type WordSegment = RecitedWord;

export interface AyahRecitation {
  /** `'2:255'`. */
  verseKey: string;
  /** The corpus id, so a queue built from this needs no second lookup. */
  verseId: number;
  ayah: number;
  /** Absolute URL of this ayah's audio. */
  url: string;
  segments: WordSegment[];
}

export interface SurahRecitation {
  reciterKey: string;
  surah: number;
  /** Keyed by ayah number. */
  ayahs: Map<number, AyahRecitation>;
}

/**
 * The recitation of one surah, from the bundled corpus.
 *
 * **Synchronous, and returns nothing rather than throwing.** An empty map means
 * this build has no recitation data for that reciter, which is a build mistake
 * rather than a user state (`data:verify` fails on it) — but the player treats
 * a missing URL as one case either way, so there is nothing here for it to
 * catch. Al-Baqarah is 286 rows of a WITHOUT ROWID table read on its primary
 * key; the cost is a seek and a scan, well inside the budget `queries.ts`
 * describes.
 */
export function loadRecitation(
  db: SQLiteDatabase,
  reciter: Reciter,
  surah: number
): SurahRecitation {
  const ayahs = new Map<number, AyahRecitation>();
  for (const recited of getSurahRecitation(db, reciter.id, surah)) {
    ayahs.set(recited.ayah, {
      verseKey: `${recited.surah}:${recited.ayah}`,
      verseId: recited.verseId,
      ayah: recited.ayah,
      url: recited.url,
      segments: recited.words,
    });
  }
  return { reciterKey: reciter.key, surah, ayahs };
}

/**
 * The word being recited at `positionMs`, or null between words.
 *
 * Null is a real answer and is rendered as "no word highlighted": a recitation
 * pauses, and holding the previous word lit through a pause looks like the
 * highlight has stuck.
 */
export function wordAt(ayah: AyahRecitation | undefined, positionMs: number): number | null {
  if (!ayah) return null;
  for (const segment of ayah.segments) {
    if (positionMs >= segment.startMs && positionMs < segment.endMs) return segment.position;
  }
  return null;
}
