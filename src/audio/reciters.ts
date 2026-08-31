/**
 * The reciters the app offers (spec §4.3).
 *
 * Three first-class options, as the spec names them: Mishary Alafasy as the
 * default, with Husary and Abdul Basit alongside. This is not the full
 * catalogue and is not meant to be — a reciter list is a menu, and a menu of
 * twelve is a worse answer than a menu of three when two of the three are the
 * ones almost everyone wants.
 *
 * **Ayah-level audio, not surah-level.** The reader plays from an ayah, repeats
 * an ayah, autoplays to the next ayah and highlights words inside one — all of
 * which are ayah-shaped, and all of which a single surah-length file would have
 * to seek into. M4's Listen surface is the one that wants a continuous file
 * (§6.9), and it can have one; this is the reader's engine.
 *
 * **The audio URL is not hard-coded here**, and deliberately: the reciters do
 * not all sit on the same host (Husary is on a quranicaudio mirror, the other
 * two on the Quran Foundation CDN), and a base path pasted into a constant is a
 * silent 404 the day it moves. `recitation.ts` fetches one small manifest per
 * surah that carries both the file URLs and the word timestamps, and caches it
 * — one request, two answers, and nothing to keep in step by hand.
 */

/** A reciter, and the recitation of theirs the app plays. */
export interface Reciter {
  /** Stable key, persisted in preferences. Never an id from a remote catalogue. */
  key: string;
  name: string;
  nameArabic: string;
  /** Murattal is measured recitation; mujawwad is the ornamented style. */
  style: 'murattal' | 'mujawwad';
  /**
   * The Quran Foundation recitation id, used to fetch the per-surah manifest of
   * file URLs and word timestamps. Remote id, so it lives beside the key rather
   * than replacing it.
   */
  recitationId: number;
}

export const RECITERS: readonly Reciter[] = [
  {
    key: 'alafasy',
    name: 'Mishary Rashid Alafasy',
    nameArabic: 'مشاري راشد العفاسي',
    style: 'murattal',
    recitationId: 7,
  },
  {
    key: 'husary',
    name: 'Mahmoud Khalil Al-Husary',
    nameArabic: 'محمود خليل الحصري',
    style: 'murattal',
    recitationId: 6,
  },
  {
    key: 'abdulbasit',
    name: 'Abdul Basit Abdul Samad',
    nameArabic: 'عبد الباسط عبد الصمد',
    style: 'murattal',
    recitationId: 2,
  },
];

/** Spec §4.3 names Alafasy the default. */
export const DEFAULT_RECITER_KEY = 'alafasy';

export function findReciter(key: string | undefined): Reciter {
  return RECITERS.find((reciter) => reciter.key === key) ?? RECITERS[0];
}
