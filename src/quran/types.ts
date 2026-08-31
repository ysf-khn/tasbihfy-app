/**
 * The shape of `assets/db/quran.db` as the app sees it (spec §4.1–4.2).
 *
 * SQLite columns are snake_case; everything crossing into the app is camelCase
 * and `queries.ts` owns the mapping. Nothing here is nullable-because-maybe:
 * the corpus is complete for all 6,236 ayahs in all four scripts, so a null
 * genuinely means the dataset has no value (an ayah with no sajdah, a chapter
 * with no bismillah).
 *
 * What is deliberately absent: mushaf page numbers and tafsir. Both are v2
 * downloadable packs (§4.3), not empty columns here.
 */

import type { ArabicScript } from '@/theme/typography';

export type { ArabicScript };

/** The four scripts that ship, in the order the script picker shows them. */
export const ARABIC_SCRIPTS: readonly ArabicScript[] = [
  'uthmani',
  'uthmani_simple',
  'imlaei',
  'indopak',
];

/**
 * `verses.sajdah_type` — QUL's own vocabulary, passed through unedited. A
 * *required* sajdah is one of the four the jurists agree on; *optional* covers
 * the eleven that are recommended rather than obligatory.
 */
export type SajdahType = 'required' | 'optional';

export type RevelationPlace = 'makkah' | 'madinah';

export interface Chapter {
  /** 1–114. */
  id: number;
  /** `'Al-Fatihah'` — plain ASCII, what search and URLs use. */
  nameSimple: string;
  /** `'Al-Fātiĥah'` — with diacritics, for display. */
  nameComplex: string | null;
  /** `'الفاتحة'`. */
  nameArabic: string;
  revelationOrder: number | null;
  revelationPlace: RevelationPlace | null;
  versesCount: number;
  /**
   * Whether the basmala is printed above the surah rather than being part of
   * it. False for exactly two surahs: Al-Fatihah, where the basmala *is* ayah
   * 1, and At-Tawbah, which has none.
   */
  bismillahPre: boolean;
}

/** A row of the 6,236-ayah spine. `id` is mushaf order, so ranges are ordered. */
export interface Verse {
  id: number;
  surah: number;
  ayah: number;
  /** `'2:255'`. */
  verseKey: string;
  /** Words excluding the end-of-ayah number token — see `Word.isEndOfAyah`. */
  wordsCount: number;
  juz: number;
  hizb: number;
  rub: number;
  manzil: number;
  ruku: number;
  sajdah: SajdahType | null;
}

export interface VerseTranslation {
  sourceId: number;
  text: string;
}

/** A verse with everything needed to render one ayah card (spec §6.4). */
export interface VerseContent {
  verse: Verse;
  /** Ayah text in the requested script, verbatim from QUL (§1 rule 5). */
  text: string;
  /** English ayah-level transliteration, for the transliteration toggle. */
  transliteration: string | null;
  /** One entry per requested translation source, in the order requested. */
  translations: VerseTranslation[];
}

/** One word of an ayah, for tap-a-word and the audio word highlight (§6.4). */
export interface Word {
  id: number;
  verseId: number;
  /** 1-based, and aligned across all four scripts — audio timestamps key on it. */
  position: number;
  /** `'2:255:1'`. */
  location: string;
  /**
   * Word text in the requested script. Empty for exactly one word in the
   * corpus — `2:181:15` in `uthmani_simple`, which QUL exports blank. Rendering
   * skips empty tokens rather than dropping the row, so positions stay aligned
   * with the other scripts.
   */
  text: string;
  /** English word-by-word gloss. `'(255)'` on the end-of-ayah token. */
  translation: string | null;
  transliteration: string | null;
  /**
   * True for the trailing ayah-number glyph, which QUL ships as a word. It is
   * a numeral, not scripture: exclude it from word-by-word gloss lists and from
   * audio word highlighting.
   */
  isEndOfAyah: boolean;
}

/** A bundled translation (spec §4.2). `key` is stable across builds; `id` is not. */
export interface TranslationSource {
  id: number;
  /** `'translation.en.saheeh'` — the manifest key, safe to persist. */
  key: string;
  slug: string;
  name: string;
  /** ISO 639-1. */
  language: string;
  direction: 'ltr' | 'rtl';
  qulUrl: string;
}

/** A division of the mushaf used by the jump drawer (spec §6.4). */
export type DivisionKind = 'juz' | 'hizb' | 'rub' | 'manzil' | 'ruku';

/** Where a division starts, with enough context to label it in a list. */
export interface DivisionEntry {
  kind: DivisionKind;
  number: number;
  verseId: number;
  verseKey: string;
  surah: number;
  ayah: number;
  surahName: string;
  surahNameArabic: string;
}

/** A credit line for the in-app credits screen (spec §4.1). */
export interface Attribution {
  key: string;
  label: string;
  url: string;
}

/** `build_meta`, written by `npm run data:build`. */
export interface BuildInfo {
  schemaVersion: number;
  builtAt: string;
  /** Scripts present in `verse_texts`. */
  scripts: ArabicScript[];
  /** Scripts whose folded spelling went into the FTS index. */
  searchScripts: ArabicScript[];
  sourceCount: number;
}
