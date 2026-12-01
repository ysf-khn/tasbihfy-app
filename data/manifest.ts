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
  /** table `verses` (surah_number, ayah_number, audio_url, duration, segments) */
  | 'recitation'
  /**
   * tables `surah_list` (surah_number, audio_url, duration) and `segments`
   * (surah_number, ayah_number, duration_sec, timestamp_from, timestamp_to,
   * segments) — QUL's surah-by-surah, "gapless", export.
   */
  | 'recitation_gapless'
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

/**
 * A reciter the app can offer, and the QUL resource their timings come from.
 *
 * `key` is what preferences persist, so it never changes and is never a remote
 * id. `qulId` is only here so the download row in `data/README.md` and the
 * credits screen can name the exact resource — nothing reads it at runtime.
 *
 * Order is the order the reciter picker shows, and the first one present in a
 * build with no explicit default becomes the default.
 *
 * **A reciter has up to two recordings, and they are not one recording cut two
 * ways.** `qulId` is QUL's ayah-by-ayah resource — one file per ayah, which is
 * what the reader plays (§6.4). `gaplessQulId` is their surah-by-surah one —
 * one file per surah, which is what Listen plays (§6.9). Measured against
 * Sudais, not one of the 6,236 ayahs has the same word timings in both after
 * offsetting by the ayah's start, and 593 of them do not even agree on how many
 * segments the ayah has. They are separate takes, so both sets of timings are
 * stored and neither is derived from the other.
 *
 * Either may be absent. A reciter QUL publishes only one way still gets a row;
 * what they carry is what the build found.
 */
type ReciterSpec = {
  key: string;
  /** QUL's ayah-by-ayah resource id, or absent if they have none. */
  qulId?: number;
  /** QUL's surah-by-surah ("gapless") resource id, or absent. */
  gaplessQulId?: number;
  name: string;
  nameArabic: string;
  style: 'murattal' | 'mujawwad';
  match: RegExp[];
  isDefault?: boolean;
};

export const RECITERS: ReciterSpec[] = [
  {
    key: 'alafasy',
    qulId: 118,
    name: 'Mishary Rashid Alafasy',
    nameArabic: 'مشاري راشد العفاسي',
    style: 'murattal',
    match: [/afasy|afasi/i],
    isDefault: true,
  },
  {
    key: 'husary',
    qulId: 110,
    name: 'Mahmoud Khalil Al-Husary',
    nameArabic: 'محمود خليل الحصري',
    style: 'murattal',
    match: [/husary|husari|hussary/i],
  },
  {
    key: 'abdulbasit',
    qulId: 114,
    name: 'Abdul Basit Abdul Samad',
    nameArabic: 'عبد الباسط عبد الصمد',
    style: 'murattal',
    match: [/abdul[-_ ]?basit|basit/i],
  },
  {
    key: 'sudais',
    qulId: 102,
    // QUL also lists Sudais ayah-by-ayah as /116 and surah-by-surah under
    // several joint "Sudais and Shuraym" resources. 102 and 407 are the two
    // solo Hafs/murattal ones with segments; the rest are different recordings.
    gaplessQulId: 407,
    name: 'Abdur-Rahman As-Sudais',
    nameArabic: 'عبد الرحمن السديس',
    style: 'murattal',
    match: [/sudais|sudays/i],
  },
  {
    key: 'shuraim',
    qulId: 107,
    name: 'Saud Al-Shuraim',
    nameArabic: 'سعود الشريم',
    style: 'murattal',
    match: [/shuraim|shuraym|shureim/i],
  },
  {
    key: 'muaiqly',
    qulId: 113,
    name: "Maher Al-Mu'aiqly",
    nameArabic: 'ماهر المعيقلي',
    style: 'murattal',
    match: [/muaiqly|mu[-_ ]?aiqly|muaiqli|maher/i],
  },
  {
    key: 'minshawi',
    qulId: 108,
    name: 'Muhammad Siddiq Al-Minshawi',
    nameArabic: 'محمد صديق المنشاوي',
    style: 'murattal',
    match: [/minshawi|minshawy|menshawi/i],
  },
  {
    key: 'shatri',
    qulId: 117,
    name: 'Abu Bakr Al-Shatri',
    nameArabic: 'أبو بكر الشاطري',
    style: 'murattal',
    match: [/shatri|shaatri/i],
  },
  {
    key: 'ghamdi',
    qulId: 119,
    name: 'Saad Al-Ghamdi',
    nameArabic: 'سعد الغامدي',
    style: 'murattal',
    match: [/ghamdi|ghamidi/i],
  },
  {
    key: 'dosari',
    qulId: 103,
    name: 'Yasser Al-Dosari',
    nameArabic: 'ياسر الدوسري',
    style: 'murattal',
    match: [/dosari|dossari|dussary|dosary/i],
  },
  {
    key: 'rifai',
    qulId: 104,
    name: 'Hani Ar-Rifai',
    nameArabic: 'هاني الرفاعي',
    style: 'murattal',
    match: [/rifai|rifa'i|rifaai/i],
  },
  {
    key: 'tablawi',
    qulId: 106,
    name: 'Mohamed Al-Tablawi',
    nameArabic: 'محمد الطبلاوي',
    style: 'murattal',
    match: [/tablawi|tablaawi/i],
  },
  {
    key: 'tunaiji',
    qulId: 109,
    name: 'Khalifa Al-Tunaiji',
    nameArabic: 'خليفة الطنيجي',
    style: 'murattal',
    match: [/tunaiji|taniji|tunayji/i],
  },
];

/**
 * Both recordings of every reciter, as two source entries each.
 *
 * The *same* match patterns serve both, which is safe because the resolver
 * filters on `kind` before it looks at the name: QUL's two Sudais files are
 * `ayah-recitation-…` and `surah-recitation-…`, and both match `/sudais/i`, but
 * only one of them has a `surah_list` table.
 */
const RECITATION_SOURCES: SourceSpec[] = RECITERS.flatMap((reciter) => [
  ...(reciter.qulId
    ? [
        {
          key: `recitation.${reciter.key}`,
          label: `${reciter.name} — Ayah by Ayah, with segments`,
          url: `${QUL_BASE}/recitation/${reciter.qulId}`,
          kind: 'recitation' as const,
          match: reciter.match,
          required: false,
        },
      ]
    : []),
  ...(reciter.gaplessQulId
    ? [
        {
          key: `recitation.${reciter.key}.gapless`,
          label: `${reciter.name} — Surah by Surah, with segments`,
          url: `${QUL_BASE}/recitation/${reciter.gaplessQulId}`,
          kind: 'recitation_gapless' as const,
          match: reciter.match,
          required: false,
        },
      ]
    : []),
]);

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
  // Two layouts, because the two readerships read different books: §4.2
  // defaults the *script* to IndoPak across PK/IN/BD/LK/NP/AF, and an IndoPak
  // reader's mushaf is the 16-line Taj print, not the 604-page Madani. Neither
  // is "the" page number — see `MUSHAF_META`.
  //
  // No catch-all pattern here any more. With one layout `/./` was a harmless
  // fallback; with two it would hand whichever file the directory walk reached
  // first to whichever spec was declared first.
  {
    key: 'mushaf.qpc_v2',
    label: 'KFGQPC V2 layout (1421H print) — 604 pages, 15 lines',
    url: `${QUL_BASE}/mushaf-layout/10`,
    kind: 'mushaf_layout',
    match: [/qpc[-_ ]?v2|v2[-_ ]?15|1421|madani/i],
    required: false,
  },
  {
    key: 'mushaf.indopak_taj16',
    label: 'IndoPak 16 lines layout (Taj Company)',
    url: `${QUL_BASE}/mushaf-layout/11`,
    kind: 'mushaf_layout',
    match: [/indopak.*16|16[-_ ]?lines?.*taj|taj.*16[-_ ]?lines?|16[-_ ]?lines?/i],
    required: false,
  },

  // ---- Recitations (spec §4.3, §6.4) --------------------------------------
  // The *timings and the file URLs*, not the audio — 6,236 rows of
  // `audio_url` + `duration` + `segments`, ~0.9 MB in the built database once
  // the URLs collapse to a template and the segments to a blob. The audio
  // itself is still streamed or downloaded per ayah and is never bundled
  // (§4.2: one full mushaf is 300 MB+).
  //
  // Every one of these is optional and the build works with none of them, but
  // a build with none has no audio at all — there is nowhere else for a URL to
  // come from any more. `data:verify` says so loudly.
  //
  // **Take the "Ayah by Ayah" download, not "Surah by Surah".** The reader
  // plays from an ayah, repeats one and autoplays to the next; a surah-by-surah
  // export gives one file per surah and timings measured into it, which is
  // M4's Listen shape (§6.9), not this one.
  ...RECITATION_SOURCES,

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
  'mushaf.indopak_taj16': {
    slug: 'indopak-taj-16',
    name: 'IndoPak — Taj Company, 16 lines',
    shortName: 'IndoPak 16',
    isDefault: false,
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
