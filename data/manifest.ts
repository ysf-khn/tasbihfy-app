/**
 * What the bundled Quran database is built from (spec §4.1–4.2).
 *
 * QUL has no API — its resources are downloaded and packaged with the app. The
 * download links are generated in the browser, so files are fetched by hand and
 * dropped into `data/sources/`; this manifest is the record of exactly which
 * resource each one is, so the set is reproducible.
 *
 * Column shapes below are taken from QUL's own exporters
 * (TarteelAI/quranic-universal-library, `lib/exporter/*.rb`), not guessed.
 */

export const QUL_BASE = 'https://qul.tarteel.ai/resources';

/** The shape of a QUL SQLite export, inferred from its tables and columns. */
export type SourceKind =
  /** table `verses` (id, verse_key, surah, ayah, text) */
  | 'verses'
  /** table `words` (id, location, surah, ayah, word, text) */
  | 'words'
  /** table `translation` (surah_number, ayah_number, ayah_key, text) */
  | 'translation'
  /** table `word_translation` (surah_number, ayah_number, word_number, text) */
  | 'word_translation'
  /** table `transliterations` (sura, ayah, ayah_key, text) */
  | 'transliterations'
  /** table `word_transliteration` (surah_number, ayah_number, word_number, text) */
  | 'word_transliteration'
  /** tables `info` (name, number_of_pages, lines_per_page, font_name) and `pages` */
  | 'mushaf_layout'
  | 'meta_chapters'
  | 'meta_verses'
  | 'meta_juz'
  | 'meta_hizb'
  | 'meta_rub'
  | 'meta_manzil'
  | 'meta_ruku'
  | 'meta_sajdah';

export type SourceSpec = {
  /** Stable key used by the builder and by `data/sources/mapping.json`. */
  key: string;
  /** Human label for the resolution report. */
  label: string;
  /** QUL resource page the file comes from. */
  url: string;
  kind: SourceKind;
  /**
   * Patterns tried against the downloaded file name, in order, to auto-resolve
   * which file is which. First match wins, so more specific patterns come
   * first across the whole manifest.
   */
  match: RegExp[];
  /** A build without this cannot produce a usable database. */
  required: boolean;
};

/** The four scripts that ship in the binary, ayah by ayah. */
export const SCRIPTS = ['uthmani', 'uthmani_simple', 'imlaei', 'indopak'] as const;
export type Script = (typeof SCRIPTS)[number];

export const SOURCES: SourceSpec[] = [
  // ---- Quran text, ayah by ayah -------------------------------------------
  {
    key: 'script.uthmani_simple',
    label: 'Uthmani simple — Ayah by Ayah',
    url: `${QUL_BASE}/quran-script/82`,
    kind: 'verses',
    match: [/uthmani[-_ ]?simple/i],
    required: true,
  },
  {
    key: 'script.uthmani',
    label: 'Uthmani — Ayah by Ayah',
    url: `${QUL_BASE}/quran-script/88`,
    kind: 'verses',
    match: [/uthmani/i],
    required: true,
  },
  {
    key: 'script.imlaei',
    label: 'Imlaei — Ayah by Ayah',
    url: `${QUL_BASE}/quran-script/83`,
    kind: 'verses',
    match: [/imlaei/i],
    required: true,
  },
  {
    key: 'script.indopak',
    label: 'IndoPak — Ayah by Ayah',
    url: `${QUL_BASE}/quran-script/90`,
    kind: 'verses',
    match: [/indopak/i],
    required: true,
  },

  // ---- Quran text, word by word -------------------------------------------
  // Powers tap-a-word and the audio word highlight (spec §6.4).
  {
    key: 'words.uthmani_simple',
    label: 'Uthmani simple — Word by Word',
    url: `${QUL_BASE}/quran-script/53`,
    kind: 'words',
    match: [/uthmani[-_ ]?simple/i],
    required: false,
  },
  {
    key: 'words.uthmani',
    label: 'Uthmani — Word by Word',
    url: `${QUL_BASE}/quran-script/56`,
    kind: 'words',
    match: [/uthmani/i],
    required: true,
  },
  {
    key: 'words.imlaei',
    label: 'Imlaei — Word by Word',
    url: `${QUL_BASE}/quran-script/54`,
    kind: 'words',
    match: [/imlaei/i],
    required: false,
  },
  {
    key: 'words.indopak',
    label: 'IndoPak — Word by Word',
    url: `${QUL_BASE}/quran-script/55`,
    kind: 'words',
    match: [/indopak/i],
    required: true,
  },

  // ---- Word-by-word gloss -------------------------------------------------
  {
    key: 'wbw.translation.en',
    label: 'English Word by Word Translation',
    url: `${QUL_BASE}/translation/92`,
    kind: 'word_translation',
    match: [/./],
    required: true,
  },
  {
    key: 'wbw.transliteration.en',
    label: 'English word-by-word transliteration',
    url: `${QUL_BASE}/transliteration/71`,
    kind: 'word_transliteration',
    match: [/./],
    required: true,
  },

  // ---- Ayah transliteration ----------------------------------------------
  {
    key: 'translit.ayah.en',
    label: 'English transliteration — Ayah by Ayah',
    url: `${QUL_BASE}/transliteration/72`,
    kind: 'transliterations',
    match: [/./],
    required: true,
  },

  // ---- Bundled translations ----------------------------------------------
  // Saheeh International is the English default; the rest are the most-used
  // translation per launch market (spec §4.2).
  {
    key: 'translation.en.saheeh',
    label: 'Saheeh International (English)',
    url: `${QUL_BASE}/translation/193`,
    kind: 'translation',
    match: [/saheeh|sahih/i],
    required: true,
  },
  {
    key: 'translation.ur.junagarhi',
    label: 'Maulana Muhammad Junagarhi (Urdu)',
    url: `${QUL_BASE}/translation/305`,
    kind: 'translation',
    match: [/junagar/i, /(^|[-_])ur([-_]|$)/i],
    required: false,
  },
  {
    key: 'translation.tr.diyanet',
    label: 'Diyanet İşleri (Turkish)',
    url: `${QUL_BASE}/translation/148`,
    kind: 'translation',
    match: [/diyanet|turkish/i, /(^|[-_])tr([-_]|$)/i],
    required: false,
  },
  {
    key: 'translation.id.kemenag',
    label: 'Indonesian Islamic Affairs Ministry',
    url: `${QUL_BASE}/translation/224`,
    kind: 'translation',
    match: [/indonesian|kemenag/i, /(^|[-_])id([-_]|$)/i],
    required: false,
  },

  // ---- Mushaf page layout (spec §6.11, stage 1) ---------------------------
  // The line table only — a few hundred KB, and it is what buys page numbers,
  // page navigation and per-page bookmarks. The per-page *glyph fonts* that
  // make a page look printed are tens of MB and are a downloadable pack
  // (§4.3), never a bundled source. See `MUSHAF_META`.
  {
    key: 'mushaf.qpc_v2',
    label: 'KFGQPC V2 layout (1421H print) — 604 pages, 15 lines',
    url: `${QUL_BASE}/mushaf-layout/10`,
    kind: 'mushaf_layout',
    match: [/v2|1421|madani|qpc/i, /./],
    required: false,
  },

  // ---- Metadata -----------------------------------------------------------
  {
    key: 'meta.surah',
    label: 'Metadata — surah names',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_chapters',
    match: [/./],
    required: true,
  },
  {
    key: 'meta.ayah',
    label: 'Metadata — ayah',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_verses',
    match: [/./],
    required: true,
  },
  {
    key: 'meta.juz',
    label: 'Metadata — juz',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_juz',
    match: [/./],
    required: true,
  },
  {
    key: 'meta.hizb',
    label: 'Metadata — hizb',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_hizb',
    match: [/./],
    required: true,
  },
  {
    key: 'meta.rub',
    label: 'Metadata — rub',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_rub',
    match: [/./],
    required: false,
  },
  {
    key: 'meta.manzil',
    label: 'Metadata — manzil',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_manzil',
    match: [/./],
    required: false,
  },
  {
    key: 'meta.ruku',
    label: 'Metadata — ruku',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_ruku',
    match: [/./],
    required: false,
  },
  {
    key: 'meta.sajdah',
    label: 'Metadata — sajda',
    url: `${QUL_BASE}/quran-metadata`,
    kind: 'meta_sajdah',
    match: [/./],
    required: true,
  },
];

/** Translation metadata that QUL's export does not carry in the file itself. */
export const TRANSLATION_META: Record<
  string,
  { slug: string; name: string; language: string; direction: 'ltr' | 'rtl' }
> = {
  'translation.en.saheeh': {
    slug: 'saheeh-international',
    name: 'Saheeh International',
    language: 'en',
    direction: 'ltr',
  },
  'translation.ur.junagarhi': {
    slug: 'junagarhi',
    name: 'Maulana Muhammad Junagarhi',
    language: 'ur',
    direction: 'rtl',
  },
  'translation.tr.diyanet': {
    slug: 'diyanet',
    name: 'Diyanet İşleri',
    language: 'tr',
    direction: 'ltr',
  },
  'translation.id.kemenag': {
    slug: 'kemenag',
    name: 'Kementerian Agama RI',
    language: 'id',
    direction: 'ltr',
  },
};

/**
 * Layout metadata QUL's `info` table does not carry in a form worth trusting.
 *
 * `number_of_pages` and `lines_per_page` come out of the export itself and are
 * checked against these; the key, the display name and the default flag are
 * ours, because they are what the app persists and shows. Exactly one layout
 * may be `isDefault`.
 *
 * **A page number is a property of the layout, not of the ayah** (spec §6.11).
 * The layouts genuinely disagree — 15-line Madani is 604 pages, the 13- and
 * 16-line IndoPak mushafs are neither 604 nor each other — so nothing stores a
 * page. Positions store the verse key and a page is derived for display.
 */
export const MUSHAF_META: Record<
  string,
  { slug: string; name: string; shortName: string; isDefault: boolean }
> = {
  'mushaf.qpc_v2': {
    slug: 'qpc-v2',
    name: 'Madani — KFGQPC V2 (1421H)',
    shortName: 'Madani',
    isDefault: true,
  },
};

/**
 * Fonts are not part of the database build, but they come from the same place
 * and the app is incomplete without them (spec §5.2).
 */
export const FONTS = [
  {
    label: 'QPC Hafs font (KFGQPC Uthmanic Hafs)',
    url: `${QUL_BASE}/font/245`,
    target: 'assets/fonts/',
    format: 'ttf',
  },
  {
    label: 'IndoPak Nastaleeq font — the "With Waqf Lazmi" variant',
    url: `${QUL_BASE}/font/242`,
    target: 'assets/fonts/',
    format: 'ttf',
  },
];
