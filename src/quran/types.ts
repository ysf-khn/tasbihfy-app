/**
 * The shape of `assets/db/quran.db` as the app sees it (spec §4.1–4.2).
 *
 * SQLite columns are snake_case; everything crossing into the app is camelCase
 * and `queries.ts` owns the mapping. Nothing here is nullable-because-maybe:
 * the corpus is complete for all 6,236 ayahs in all four scripts, so a null
 * genuinely means the dataset has no value (an ayah with no sajdah, a chapter
 * with no bismillah).
 *
 * What is deliberately absent is tafsir: it is a downloadable pack (§4.3), not
 * an empty column here. Mushaf page numbers are present but indirect — see
 * `MushafLayout`, and §6.11 on why no ayah has *a* page.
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

// --- Mushaf page layout (spec §6.11, stage 1) -------------------------------

/**
 * One bundled page layout.
 *
 * **A page number is a property of the layout, not of the ayah.** The layouts
 * genuinely disagree — 15-line Madani is 604 pages, the 13- and 16-line IndoPak
 * mushafs are neither 604 nor each other — so two people reading the same ayah
 * in different layouts are on different pages and both are right. Anything that
 * stores a position (last-read, bookmarks, widgets, deep links) stores the
 * **verse**, and renders a page number only for display.
 *
 * `key` is the manifest key and is safe to persist; `id` is assigned at build
 * time and is not, for the same reason as `TranslationSource.id`.
 */
export interface MushafLayout {
  id: number;
  key: string;
  slug: string;
  /** `'Madani — KFGQPC V2 (1421H)'`. */
  name: string;
  /** `'Madani'` — what fits in a header. */
  shortName: string;
  pagesCount: number;
  linesPerPage: number;
  /** The glyph font family the *stage 2* pack would supply. Null until then. */
  fontName: string | null;
  qulUrl: string;
  isDefault: boolean;
}

/**
 * What a line of a printed page holds.
 *
 * `ayah` lines carry a word range and no surah; `surah_name` lines carry the
 * surah and no range; `basmallah` lines carry neither.
 */
export type MushafLineType = 'ayah' | 'surah_name' | 'basmallah';

export interface MushafLine {
  page: number;
  line: number;
  type: MushafLineType;
  isCentered: boolean;
  /**
   * QUL `word_index` values, which is exactly what `words.id` holds — so a line
   * joins straight onto the corpus, and onto the audio segment timestamps that
   * key on the same ids. Null on non-ayah lines.
   */
  firstWordId: number | null;
  lastWordId: number | null;
  surah: number | null;
}

/**
 * A page as the reader needs it: its lines, and the ayahs they cover.
 *
 * Stage 1 renders these lines as **Unicode text from `verse_texts`**, not as
 * page glyphs — the glyph fonts are stage 2 (§6.11). That is why this page is
 * still accessible to a screen reader and still selectable, and why its
 * justification is the OS's rather than the printer's.
 */
export interface MushafPage {
  layoutId: number;
  page: number;
  lines: MushafLine[];
  /** Verse ids appearing on the page, in mushaf order. */
  verseIds: number[];
  juz: number;
  hizb: number;
  /** Surahs the page touches, in order. */
  surahs: number[];
}

/**
 * A reciter the app can play, as the bundled corpus knows them (spec §4.3).
 *
 * The *audio* is not bundled and never will be — one full recitation is 300 MB+
 * (§4.2). What is bundled is where each ayah's file lives and when each word
 * inside it is said, which is ~0.9 MB per reciter and is what used to require a
 * third-party API at runtime.
 *
 * `key` is the manifest key and is what preferences persist; `id` is assigned
 * at build time and is not, for the same reason as `TranslationSource.id`.
 */
export interface Recitation {
  id: number;
  key: string;
  name: string;
  nameArabic: string;
  /** Murattal is measured recitation; mujawwad is the ornamented style. */
  style: 'murattal' | 'mujawwad';
  qulUrl: string | null;
  /**
   * Whether this reciter carries the surah-by-surah recording Listen plays
   * (§6.9), as well as or instead of the ayah-by-ayah one the reader plays.
   * Not every reciter is published both ways, and the two are **separate
   * recordings** rather than one audio cut two ways.
   */
  hasAyahAudio: boolean;
  hasSurahAudio: boolean;
  isDefault: boolean;
}

/**
 * A word's window inside its ayah's audio file, in milliseconds.
 *
 * `position` is the corpus's own 1-based `Word.position`, which is aligned
 * across all four scripts — so a highlight computed from it is correct whatever
 * script the reader is set to, and correct in page mode too (§6.11).
 *
 * Not every word has one. QUL occasionally merges a run of words into a single
 * segment labelled with the last of them, and the trailing ayah-number glyph
 * never has one because it is a numeral rather than scripture (§6.4).
 */
export interface RecitedWord {
  position: number;
  startMs: number;
  endMs: number;
}

/** One ayah of one reciter's recitation: where the audio is, and its timings. */
export interface RecitedAyah {
  verseId: number;
  surah: number;
  ayah: number;
  /** Absolute URL. Resolved from the reciter's template at read time. */
  url: string;
  /** Seconds, as QUL ships it. Null when the export did not carry one. */
  durationSeconds: number | null;
  words: RecitedWord[];
}

/**
 * One surah of one reciter's **surah-by-surah** recording (§6.9).
 *
 * The whole surah is one audio file, so an ayah is a *window* into it rather
 * than a file of its own: `ayahs` carries every ayah's start and end on the
 * same clock, which is what lets Listen scrub by ayah, repeat one, and show
 * the text panel without a gap between ayahs.
 *
 * These timings have nothing to do with `RecitedAyah`'s. It is a different
 * take by the same reciter — measured across Sudais's 6,236 ayahs, not one of
 * them lines up after offsetting. Never mix the two in one session.
 */
export interface SurahAudio {
  surah: number;
  /** Absolute URL. Resolved from the reciter's template at read time. */
  url: string;
  /** Seconds, as QUL ships it. Null when the export did not carry one. */
  durationSeconds: number | null;
  ayahs: SurahAudioAyah[];
}

/** One ayah's window inside a surah file, and its word timings in it. */
export interface SurahAudioAyah {
  verseId: number;
  ayah: number;
  /** Milliseconds into the *surah* file, not into the ayah. */
  startMs: number;
  endMs: number;
  words: RecitedWord[];
}

/**
 * One row of Listen's track list: a surah this reciter has gapless, and roughly
 * how long it runs. Approximate by nature — see `getSurahTracks`.
 */
export interface SurahTrack {
  surah: number;
  durationSeconds: number | null;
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
  /** Manifest keys of the page layouts bundled — empty until §6.11 stage 1 ships. */
  layouts: string[];
  sourceCount: number;
}
