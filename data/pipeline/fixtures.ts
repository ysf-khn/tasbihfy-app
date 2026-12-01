/**
 * `npm run data:fixtures`
 *
 * Writes a small set of synthetic databases shaped exactly like QUL's exports,
 * so the pipeline can be exercised without the real downloads. It also serves
 * as executable documentation of the input schemas, which are taken from
 * TarteelAI/quranic-universal-library `lib/exporter/*.rb`.
 *
 * The Arabic in here is deliberately NOT Quran text — it is dhikr vocabulary,
 * so no fixture can ever be mistaken for scripture.
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = process.env.QUL_SOURCES ?? '.tmp/fixtures';

/** surah -> ayah count. A handful of short surahs is enough to exercise joins. */
const SURAHS: [number, number, string, string][] = [
  [1, 7, 'Al-Fatihah', 'الفاتحة'],
  [112, 4, 'Al-Ikhlas', 'الإخلاص'],
  [113, 5, 'Al-Falaq', 'الفلق'],
  [114, 6, 'An-Nas', 'الناس'],
];

const WORDS_PER_AYAH = 4;
/** Diacritics and an alef wasla, so search folding gets a real workout. */
const WORD_FORMS = ['سُبْحَانَ', 'ٱللّٰهِ', 'وَبِحَمْدِهِ', 'ٱلْعَظِيمِ'];

type Verse = { id: number; surah: number; ayah: number; key: string };

const verses: Verse[] = [];
{
  let id = 0;
  for (const [surah, ayahCount] of SURAHS) {
    for (let ayah = 1; ayah <= ayahCount; ayah++) {
      id++;
      verses.push({ id, surah, ayah, key: `${surah}:${ayah}` });
    }
  }
}

function make(name: string, ddl: string, insert: string, rows: unknown[][]): void {
  const path = join(OUT_DIR, name);
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  db.exec(ddl);
  const statement = db.prepare(insert);
  db.exec('BEGIN');
  for (const row of rows) statement.run(...(row as never[]));
  db.exec('COMMIT');
  db.close();
}

mkdirSync(OUT_DIR, { recursive: true });

// --- Quran script, ayah by ayah (ExportQuranAyahScript) ---------------------
for (const script of ['uthmani-simple', 'uthmani', 'imlaei', 'indopak']) {
  make(
    `${script}-ayah-by-ayah.db`,
    'CREATE TABLE verses (id INTEGER, verse_key TEXT, surah INTEGER, ayah INTEGER, text TEXT);',
    'INSERT INTO verses (id, verse_key, surah, ayah, text) VALUES (?, ?, ?, ?, ?)',
    verses.map((v) => [v.id, v.key, v.surah, v.ayah, `${WORD_FORMS.join(' ')} [${script}]`])
  );
}

// --- Quran script, word by word (ExportQuranWordScript) ---------------------
const wordRows: { id: number; location: string; surah: number; ayah: number; word: number }[] = [];
{
  let id = 0;
  for (const verse of verses) {
    for (let word = 1; word <= WORDS_PER_AYAH; word++) {
      id++;
      wordRows.push({ id, location: `${verse.key}:${word}`, surah: verse.surah, ayah: verse.ayah, word });
    }
  }
}

for (const script of ['uthmani-simple', 'uthmani', 'imlaei', 'indopak']) {
  make(
    `${script}-word-by-word.db`,
    'CREATE TABLE words (id INTEGER, location TEXT, surah INTEGER, ayah INTEGER, word INTEGER, text TEXT);',
    'INSERT INTO words (id, location, surah, ayah, word, text) VALUES (?, ?, ?, ?, ?, ?)',
    wordRows.map((w) => [w.id, w.location, w.surah, w.ayah, w.word, WORD_FORMS[w.word - 1]])
  );
}

// --- Word gloss (ExportWordTranslation / ExportWordTransliteration) ---------
make(
  'english-word-by-word-translation.db',
  'CREATE TABLE word_translation (surah_number INTEGER, ayah_number INTEGER, word_number TEXT, text TEXT);',
  'INSERT INTO word_translation (surah_number, ayah_number, word_number, text) VALUES (?, ?, ?, ?)',
  wordRows.map((w) => [w.surah, w.ayah, String(w.word), `gloss-${w.word}`])
);

make(
  'english-wbw-transliteration.db',
  'CREATE TABLE word_transliteration (surah_number INTEGER, ayah_number INTEGER, word_number TEXT, text TEXT);',
  'INSERT INTO word_transliteration (surah_number, ayah_number, word_number, text) VALUES (?, ?, ?, ?)',
  wordRows.map((w) => [w.surah, w.ayah, String(w.word), `translit-${w.word}`])
);

// --- Ayah transliteration (ExportTransliteration) --------------------------
make(
  'transliteration-ayah-by-ayah.db',
  'CREATE TABLE transliterations (sura INTEGER, ayah INTEGER, ayah_key TEXT, text TEXT);',
  'INSERT INTO transliterations (sura, ayah, ayah_key, text) VALUES (?, ?, ?, ?)',
  verses.map((v) => [v.surah, v.ayah, v.key, `subhana llahi wa bihamdihi (${v.key})`])
);

// --- Translations (ExportTranslation, "simple" variant) --------------------
for (const [file, blurb] of [
  ['saheeh-international-simple.db', 'Saheeh sample'],
  ['junagarhi-simple.db', 'Urdu sample'],
  ['diyanet-turkish-simple.db', 'Turkish sample'],
  ['indonesian-ministry-simple.db', 'Indonesian sample'],
] as const) {
  make(
    file,
    'CREATE TABLE translation (surah INTEGER, ayah INTEGER, ayah_key TEXT, text TEXT);',
    'INSERT INTO translation (surah, ayah, ayah_key, text) VALUES (?, ?, ?, ?)',
    verses.map((v) => [v.surah, v.ayah, v.key, `${blurb} for ${v.key}`])
  );
}

// --- Metadata (ExportQuranMetaData) ----------------------------------------
make(
  'quran-metadata-surah.db',
  `CREATE TABLE chapters (id INTEGER PRIMARY KEY, name TEXT, name_simple TEXT, name_arabic TEXT,
    revelation_order INTEGER, revelation_place TEXT, verses_count INTEGER, bismillah_pre INTEGER);`,
  `INSERT INTO chapters (id, name, name_simple, name_arabic, revelation_order, revelation_place, verses_count, bismillah_pre)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  SURAHS.map(([id, count, latin, arabic], index) => [
    id,
    latin,
    latin,
    arabic,
    index + 1,
    'makkah',
    count,
    id === 1 ? 0 : 1,
  ])
);

make(
  'quran-metadata-ayah.db',
  `CREATE TABLE verses (id INTEGER PRIMARY KEY, surah_number INTEGER, ayah_number INTEGER,
    verse_key TEXT, words_count INTEGER, text TEXT);`,
  'INSERT INTO verses (id, surah_number, ayah_number, verse_key, words_count, text) VALUES (?, ?, ?, ?, ?, ?)',
  verses.map((v) => [v.id, v.surah, v.ayah, v.key, WORDS_PER_AYAH, WORD_FORMS.join(' ')])
);

/** Divisions carry a JSON `verse_mapping` of surah -> ayah range. */
function divisionRows(buckets: number): unknown[][] {
  const perBucket = Math.ceil(verses.length / buckets);
  const rows: unknown[][] = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    const slice = verses.slice(bucket * perBucket, (bucket + 1) * perBucket);
    if (slice.length === 0) continue;
    const mapping: Record<string, string> = {};
    for (const verse of slice) {
      const existing = mapping[verse.surah];
      mapping[verse.surah] = existing ? `${existing.split('-')[0]}-${verse.ayah}` : `${verse.ayah}`;
    }
    rows.push([
      bucket + 1,
      slice.length,
      slice[0].key,
      slice[slice.length - 1].key,
      JSON.stringify(mapping),
    ]);
  }
  return rows;
}

for (const [file, table, column, buckets] of [
  ['quran-metadata-juz.db', 'juz', 'juz_number', 2],
  ['quran-metadata-hizb.db', 'hizbs', 'hizb_number', 4],
  ['quran-metadata-rub.db', 'rub', 'rub_number', 8],
  ['quran-metadata-manzil.db', 'manzil', 'manzil_number', 2],
  ['quran-metadata-ruku.db', 'ruku', 'ruku_number', 5],
] as const) {
  make(
    file,
    `CREATE TABLE ${table} (${column} INTEGER PRIMARY KEY, verses_count INTEGER,
      first_verse_key TEXT, last_verse_key TEXT, verse_mapping TEXT);`,
    `INSERT INTO ${table} (${column}, verses_count, first_verse_key, last_verse_key, verse_mapping)
     VALUES (?, ?, ?, ?, ?)`,
    divisionRows(buckets)
  );
}

make(
  'quran-metadata-sajdah.db',
  'CREATE TABLE sajdah (id INTEGER PRIMARY KEY, verse_key TEXT, sajdah_type TEXT);',
  'INSERT INTO sajdah (id, verse_key, sajdah_type) VALUES (?, ?, ?)',
  [
    [1, '113:2', 'recommended'],
    [2, '114:3', 'obligatory'],
  ]
);

// --- Mushaf page layout (ExportMushafLayout) --------------------------------
//
// One row per LINE, not per page — the shape spec §6.11 is built on. The
// fixture lays the synthetic corpus out at three ayah lines per page, with a
// surah-name line and (except for Al-Fatihah, whose basmala is ayah 1) a
// basmallah line wherever a surah opens, so the builder's page derivation and
// the reader's page view are both exercised without the real download.
{
  const LINES_PER_PAGE = 6;
  const AYAHS_PER_LINE = 1;

  const lines: unknown[][] = [];
  let page = 1;
  let line = 0;

  const push = (
    lineType: 'ayah' | 'surah_name' | 'basmallah',
    firstWordId: number | null,
    lastWordId: number | null,
    surah: number | null
  ) => {
    if (line >= LINES_PER_PAGE) {
      page++;
      line = 0;
    }
    line++;
    lines.push([page, line, lineType, lineType !== 'ayah' ? 1 : 0, firstWordId, lastWordId, surah]);
  };

  const wordsOf = (verseKey: string) => wordRows.filter((w) => w.location.startsWith(`${verseKey}:`));

  for (const [surah, , ,] of SURAHS) {
    push('surah_name', null, null, surah);
    if (surah !== 1) push('basmallah', null, null, null);

    const surahVerses = verses.filter((v) => v.surah === surah);
    for (let index = 0; index < surahVerses.length; index += AYAHS_PER_LINE) {
      const slice = surahVerses.slice(index, index + AYAHS_PER_LINE);
      const first = wordsOf(slice[0].key)[0];
      const lastWords = wordsOf(slice[slice.length - 1].key);
      push('ayah', first.id, lastWords[lastWords.length - 1].id, null);
    }
  }

  const path = join(OUT_DIR, 'mushaf-layout-qpc-v2.db');
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE info (name TEXT, number_of_pages INTEGER, lines_per_page INTEGER, font_name TEXT);
    CREATE TABLE pages (page_number INTEGER, line_number INTEGER, line_type TEXT,
      is_centered INTEGER, first_word_id INTEGER, last_word_id INTEGER, surah_number INTEGER);
  `);
  db.prepare('INSERT INTO info (name, number_of_pages, lines_per_page, font_name) VALUES (?, ?, ?, ?)').run(
    'KFGQPC V2 layout (fixture)',
    page,
    LINES_PER_PAGE,
    'qpc-v2'
  );
  const insertLine = db.prepare(
    `INSERT INTO pages (page_number, line_number, line_type, is_centered, first_word_id, last_word_id, surah_number)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  db.exec('BEGIN');
  for (const row of lines) insertLine.run(...(row as never[]));
  db.exec('COMMIT');
  db.close();
}

// --- Ayah recitation (ExportAyahRecitation) ---------------------------------
//
// The audio URL and the word timings for every ayah, which is what ships in
// `quran.db` so playback needs no API (spec §4.3). Two properties of the real
// export are reproduced deliberately, because the builder is written against
// both and a fixture that smoothed them over would not exercise it:
//
//  - `ayah_number` is a **global** 1..N counter that does not reset per surah,
//    so it disagrees with the ayah in `audio_url` for everything after surah 1;
//  - `segments` is a JSON string of `[ordinal, wordPosition, startMs, endMs]`
//    with the numbers as strings, and the ordinal is not the word position.
{
  const path = join(OUT_DIR, 'ayah-recitation-alafasy-recitation.db');
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE verses (surah_number INTEGER, ayah_number INTEGER, audio_url TEXT,
      duration INTEGER, segments TEXT);
  `);
  const insert = db.prepare(
    'INSERT INTO verses (surah_number, ayah_number, audio_url, duration, segments) VALUES (?, ?, ?, ?, ?)'
  );

  const WORD_MS = 800;
  db.exec('BEGIN');
  verses.forEach((verse, index) => {
    const key = `${String(verse.surah).padStart(3, '0')}${String(verse.ayah).padStart(3, '0')}`;
    const segments: string[][] = [];
    for (let word = 1; word <= WORDS_PER_AYAH; word++) {
      const start = (word - 1) * WORD_MS + 100;
      segments.push([String(word - 1), String(word), String(start), String(start + WORD_MS - 10)]);
    }
    insert.run(
      verse.surah,
      index + 1, // global, not per surah — this is the real export's shape
      `https://audio.example.test/Alafasy/mp3/${key}.mp3`,
      Math.ceil((WORDS_PER_AYAH * WORD_MS) / 1000),
      JSON.stringify(segments)
    );
  });
  db.exec('COMMIT');
  db.close();
}

// --- Surah recitation (ExportSurahRecitation) -------------------------------
//
// The surah-by-surah, "gapless", export Listen plays (spec §6.9). Three
// properties of the real export are reproduced deliberately, because the
// builder defends against all three and a tidy fixture would exercise none:
//
//  - every row appears **twice**, under two CDN paths with identical timings,
//    which is what QUL's Sudais export actually ships;
//  - `surah_list` carries a **NULL-surah row** (a `000.mp3` that is not a
//    surah at all);
//  - `ayah_number` is **per surah** here, the opposite of the ayah-by-ayah
//    export above, and `segments` is `[wordPosition, startMs, endMs]` with no
//    leading ordinal. Timings are absolute into the surah file.
//
// It is a *different reciter* from the ayah fixture on purpose: the two
// together are a build where one reciter has only ayah audio and the other has
// only surah audio, which is the case the schema allows and the real downloads
// have never yet produced.
{
  const path = join(OUT_DIR, 'surah-recitation-sudais.db');
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE surah_list (surah_number INTEGER, audio_url TEXT, duration INTEGER);
    CREATE TABLE segments (surah_number INTEGER, ayah_number INTEGER, duration_sec INTEGER,
      timestamp_from INTEGER, timestamp_to INTEGER, segments TEXT);
  `);
  const insertSurah = db.prepare(
    'INSERT INTO surah_list (surah_number, audio_url, duration) VALUES (?, ?, ?)'
  );
  const insertSegment = db.prepare(
    `INSERT INTO segments (surah_number, ayah_number, duration_sec, timestamp_from,
       timestamp_to, segments) VALUES (?, ?, ?, ?, ?, ?)`
  );

  const WORD_MS = 900;
  const GAP_MS = 250;
  const HOSTS = ['as_sudais', 'abdulrahmanAlSudais'];

  db.exec('BEGIN');

  // The NULL-surah row, with and without a URL, exactly as QUL ships it.
  insertSurah.run(null, null, 1396);
  insertSurah.run(null, `https://audio.example.test/surah/${HOSTS[1]}/mp3/000.mp3`, 1396);

  // Where each ayah sits inside its own surah's file.
  const clock = new Map<number, number>();
  for (const verse of verses) {
    const from = clock.get(verse.surah) ?? 0;
    const segments: number[][] = [];
    for (let word = 1; word <= WORDS_PER_AYAH; word++) {
      const start = from + (word - 1) * WORD_MS + 100;
      segments.push([word, start, start + WORD_MS - 10]);
    }
    const to = from + WORDS_PER_AYAH * WORD_MS;
    clock.set(verse.surah, to + GAP_MS);
    for (const _host of HOSTS) {
      insertSegment.run(
        verse.surah,
        verse.ayah, // per surah here — the opposite of the ayah export
        Math.ceil((to - from) / 1000),
        from,
        to,
        JSON.stringify(segments)
      );
    }
  }

  for (const [surah, end] of [...clock].sort((a, b) => a[0] - b[0])) {
    const key = String(surah).padStart(3, '0');
    for (const host of HOSTS) {
      insertSurah.run(
        surah,
        `https://audio.example.test/surah/${host}/mp3/${key}.mp3`,
        Math.ceil(end / 1000)
      );
    }
  }

  db.exec('COMMIT');
  db.close();
}

console.log(`Wrote fixture sources to ${OUT_DIR}/`);
console.log(`Build against them with:\n  QUL_SOURCES=${OUT_DIR} QUL_OUTPUT=.tmp/quran.db npm run data:build`);
