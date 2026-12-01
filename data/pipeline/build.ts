/**
 * `npm run data:build`
 *
 * Reads the QUL exports in `data/sources/` and writes the single read-only
 * database the app bundles: `assets/db/quran.db` (spec §4.1–4.2).
 *
 * Nothing here edits, corrects, or reflows ayah text — spec §1 rule 5. Text is
 * copied verbatim; only the *search index* stores a folded copy.
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

import {
  MUSHAF_META,
  RECITERS,
  SCRIPTS,
  SOURCES,
  TRANSLATION_META,
  type Script,
} from '../manifest.ts';
import { discover, formatBytes, resolve, type Resolution } from './lib/sources.ts';
import { foldArabic, foldLatin, stripMarkup } from '../../src/quran/fold.ts';

const OUTPUT = process.env.QUL_OUTPUT ?? 'assets/db/quran.db';
/** Bump when the schema changes so the app knows to re-copy the asset. */
const SCHEMA_VERSION = 4;

const argv = new Set(process.argv.slice(2));
const allowPartial = argv.has('--allow-partial');

// ---------------------------------------------------------------------------
// Source access helpers
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/**
 * QUL's exporters name the same concept differently across resource types
 * (`surah` / `sura` / `surah_number`, `verse_key` / `ayah_key`). Rather than
 * hard-code one spelling per kind, columns are matched by pattern.
 */
function picker(row: Row) {
  const keys = Object.keys(row);
  return (patterns: RegExp[], label: string): string => {
    for (const pattern of patterns) {
      const hit = keys.find((k) => pattern.test(k));
      if (hit) return hit;
    }
    throw new Error(`could not find a ${label} column among: ${keys.join(', ')}`);
  };
}

function openSource(resolutions: Resolution[], key: string): DatabaseSync | null {
  const found = resolutions.find((r) => r.spec.key === key)?.file;
  return found ? new DatabaseSync(found.path, { readOnly: true }) : null;
}

function firstTable(db: DatabaseSync, pattern: RegExp): string {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  const hit = tables.find((t) => pattern.test(t.name));
  if (!hit) throw new Error(`no table matching ${pattern} (have: ${tables.map((t) => t.name).join(', ')})`);
  return hit.name;
}

function readAll(db: DatabaseSync, table: string): Row[] {
  return db.prepare(`SELECT * FROM "${table}"`).all() as Row[];
}

/**
 * `verse_mapping` on the juz/hizb/rub/manzil/ruku exports is a JSON object of
 * surah -> ayah range, e.g. `{"2": "142-252"}`. Expanded into verse keys.
 */
function* expandVerseMapping(mapping: string): Generator<string> {
  const parsed = JSON.parse(mapping) as Record<string, string>;
  for (const [surah, range] of Object.entries(parsed)) {
    const [from, to] = range.split('-');
    const start = Number(from);
    const end = to === undefined ? start : Number(to);
    for (let ayah = start; ayah <= end; ayah++) yield `${surah}:${ayah}`;
  }
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

const files = discover();
const resolutions = resolve(files);
const missingRequired = resolutions.filter((r) => !r.file && r.spec.required);

if (files.length === 0) {
  console.error('Nothing in data/sources/. See data/README.md for what to download.');
  process.exit(1);
}
if (missingRequired.length > 0 && !allowPartial) {
  console.error('Missing required sources:\n');
  for (const { spec } of missingRequired) console.error(`  ${spec.key}  ${spec.label}\n    ${spec.url}`);
  console.error('\nRun `npm run data:inspect` for the full picture, or pass --allow-partial.');
  process.exit(1);
}

mkdirSync(dirname(OUTPUT), { recursive: true });
rmSync(OUTPUT, { force: true });

const out = new DatabaseSync(OUTPUT);
out.exec(`
  PRAGMA journal_mode = OFF;
  PRAGMA synchronous = OFF;

  CREATE TABLE chapters (
    id               INTEGER PRIMARY KEY,
    name_simple      TEXT NOT NULL,
    name_complex     TEXT,
    name_arabic      TEXT NOT NULL,
    revelation_order INTEGER,
    revelation_place TEXT,
    verses_count     INTEGER NOT NULL,
    bismillah_pre    INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE verses (
    id           INTEGER PRIMARY KEY,   -- 1..6236, QUL verse_index
    surah        INTEGER NOT NULL,
    ayah         INTEGER NOT NULL,
    verse_key    TEXT NOT NULL UNIQUE,
    words_count  INTEGER,
    juz          INTEGER,
    hizb         INTEGER,
    rub          INTEGER,
    manzil       INTEGER,
    ruku         INTEGER,
    sajdah_type  TEXT                   -- NULL, 'recommended' or 'obligatory'
  );

  CREATE TABLE verse_texts (
    verse_id INTEGER NOT NULL,
    script   TEXT NOT NULL,
    text     TEXT NOT NULL,
    PRIMARY KEY (verse_id, script)
  ) WITHOUT ROWID;

  CREATE TABLE words (
    id       INTEGER PRIMARY KEY,       -- QUL word_index
    verse_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    location TEXT NOT NULL UNIQUE       -- 'surah:ayah:word'
  );

  CREATE TABLE word_texts (
    word_id INTEGER NOT NULL,
    script  TEXT NOT NULL,
    text    TEXT NOT NULL,
    PRIMARY KEY (word_id, script)
  ) WITHOUT ROWID;

  CREATE TABLE word_glosses (
    word_id         INTEGER PRIMARY KEY,
    translation     TEXT,
    transliteration TEXT
  );

  CREATE TABLE verse_transliterations (
    verse_id INTEGER PRIMARY KEY,
    text     TEXT NOT NULL
  );

  CREATE TABLE translation_sources (
    id        INTEGER PRIMARY KEY,
    key       TEXT NOT NULL UNIQUE,
    slug      TEXT NOT NULL UNIQUE,
    name      TEXT NOT NULL,
    language  TEXT NOT NULL,
    direction TEXT NOT NULL,
    qul_url   TEXT NOT NULL
  );

  CREATE TABLE translations (
    source_id INTEGER NOT NULL,
    verse_id  INTEGER NOT NULL,
    text      TEXT NOT NULL,
    PRIMARY KEY (source_id, verse_id)
  ) WITHOUT ROWID;

  -- Diacritic-insensitive search (spec §6.4). rowid is verses.id. The indexed
  -- text is folded; display text always comes from verse_texts.
  CREATE VIRTUAL TABLE verse_search USING fts5(
    arabic,
    translation,
    tokenize = "unicode61 remove_diacritics 2"
  );

  -- Mushaf page layout, stage 1 (spec §6.11): the line table only. The
  -- per-page glyph fonts that make a page look printed are a download (§4.3).
  CREATE TABLE mushaf_layouts (
    id             INTEGER PRIMARY KEY,
    key            TEXT NOT NULL UNIQUE,   -- the manifest key, safe to persist
    slug           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    short_name     TEXT NOT NULL,
    pages_count    INTEGER NOT NULL,
    lines_per_page INTEGER NOT NULL,
    font_name      TEXT,
    qul_url        TEXT NOT NULL,
    is_default     INTEGER NOT NULL DEFAULT 0
  );

  -- One row per LINE, not per page. line_type is 'ayah', 'surah_name' or
  -- 'basmallah': ayah lines carry a word range and no surah, surah-name lines
  -- carry the surah and no range, basmallah lines carry neither.
  --
  -- first_word_id / last_word_id are QUL word_index values, which is exactly
  -- what words.id already holds — so the layout joins onto the corpus with no
  -- id mapping, and onto the audio segment timestamps for free.
  CREATE TABLE mushaf_lines (
    layout_id     INTEGER NOT NULL,
    page          INTEGER NOT NULL,
    line          INTEGER NOT NULL,
    line_type     TEXT    NOT NULL,
    is_centered   INTEGER NOT NULL DEFAULT 0,
    first_word_id INTEGER,
    last_word_id  INTEGER,
    surah         INTEGER,
    PRIMARY KEY (layout_id, page, line)
  ) WITHOUT ROWID;

  -- Derived, not stored on verses: a verse's page is the page of the line
  -- holding its first word, and two layouts genuinely disagree about it. This
  -- table is that derivation done once at build time rather than per read.
  CREATE TABLE verse_pages (
    layout_id INTEGER NOT NULL,
    verse_id  INTEGER NOT NULL,
    page      INTEGER NOT NULL,
    PRIMARY KEY (layout_id, verse_id)
  ) WITHOUT ROWID;

  -- One reciter, and where their recitation of every ayah is (spec §4.3).
  --
  -- The *audio* is not here and never will be — this is the timing and URL
  -- data that used to come from a third-party API at runtime, which made
  -- playback the one part of the reader that could not work on a plane. It is
  -- ~0.9 MB per reciter.
  --
  -- url_template is the whole URL with the six-digit surah+ayah key replaced
  -- by a {key} placeholder, and it is only set when *every* one of the 6,236
  -- rows fits it. The builder proves that rather than assuming it; where a row
  -- does not fit, ayah_recitations.url carries the exception. Nothing is
  -- hard-coded — the template is derived from the data, which is what makes it
  -- safe.
  --
  -- A reciter can carry two recordings: ayah-by-ayah, which the reader plays,
  -- and surah-by-surah ("gapless"), which Listen plays. The *_template and
  -- qul_* columns come in pairs for that reason, and either half may be NULL --
  -- what a reciter carries is what the build found.
  CREATE TABLE recitations (
    id                 INTEGER PRIMARY KEY,
    key                TEXT NOT NULL UNIQUE, -- persisted in preferences, never an id
    name               TEXT NOT NULL,
    name_arabic        TEXT NOT NULL,
    style              TEXT NOT NULL,        -- 'murattal' | 'mujawwad'
    url_template       TEXT,                 -- ayah-by-ayah
    surah_url_template TEXT,                 -- surah-by-surah
    qul_url            TEXT,                 -- the ayah-by-ayah resource page
    qul_surah_url      TEXT,                 -- the surah-by-surah resource page
    is_default         INTEGER NOT NULL DEFAULT 0
  );

  -- segments is a packed blob, 10 bytes per segment, little-endian:
  -- u16 word position, u32 start ms, u32 end ms. Stored this way because the
  -- JSON QUL ships is 2.5 MB per reciter against 0.74 MB packed, and because
  -- the reader wants one ayah's timings at a time — which is one blob read and
  -- a DataView, not a query over 77,409 rows.
  --
  -- The position is QUL's 1-based word position, which is words.position and
  -- is aligned across all four scripts. Words with no segment of their own are
  -- simply absent, which is a real answer: a merged segment is labelled with
  -- its last word, and wordAt returns null between segments.
  CREATE TABLE ayah_recitations (
    recitation_id INTEGER NOT NULL,
    verse_id      INTEGER NOT NULL,
    url           TEXT,       -- NULL when url_template derives it
    duration      INTEGER,    -- seconds, as QUL ships it
    segments      BLOB,
    PRIMARY KEY (recitation_id, verse_id)
  ) WITHOUT ROWID;

  -- The surah-by-surah recording: one audio file per surah (spec §6.9).
  --
  -- This is a *different recording*, not the ayah files concatenated. Measured
  -- across Sudais's 6,236 ayahs, none has the same word timings in both after
  -- offsetting by the ayah's own start, and 593 disagree on how many segments
  -- the ayah even has. So nothing here is derived from ayah_recitations, and
  -- the two must never be mixed within one playback session.
  CREATE TABLE surah_recitations (
    recitation_id INTEGER NOT NULL,
    surah         INTEGER NOT NULL,
    url           TEXT,       -- NULL when surah_url_template derives it
    duration      INTEGER,    -- seconds, as QUL ships it
    PRIMARY KEY (recitation_id, surah)
  ) WITHOUT ROWID;

  -- Where each ayah sits inside its surah file, and its word timings there.
  --
  -- start_ms/end_ms are absolute into the surah file, which is what makes an
  -- ayah-aware scrubber and "repeat this ayah" possible without cutting the
  -- audio: seeking to an ayah is a seek, not a different file. The longest is
  -- Al-Baqarah at 5,952,145 ms, so u32 holds these with room to spare.
  --
  -- segments is the same 10-byte pack as ayah_recitations, and absolute on the
  -- same clock. About 0.8 MB per reciter: 0.76 MB of segments, 0.05 MB here.
  CREATE TABLE surah_ayah_timings (
    recitation_id INTEGER NOT NULL,
    verse_id      INTEGER NOT NULL,
    start_ms      INTEGER NOT NULL,
    end_ms        INTEGER NOT NULL,
    segments      BLOB,
    PRIMARY KEY (recitation_id, verse_id)
  ) WITHOUT ROWID;

  -- Attribution for the in-app credits screen (spec §4.1).
  CREATE TABLE attributions (
    key   TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    url   TEXT NOT NULL
  );

  CREATE TABLE build_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const counts: Record<string, number> = {};
const tx = <T>(fn: () => T): T => {
  out.exec('BEGIN');
  try {
    const result = fn();
    out.exec('COMMIT');
    return result;
  } catch (error) {
    out.exec('ROLLBACK');
    throw error;
  }
};

// --- Verse spine, from the ayah metadata export ----------------------------

const verseIdByKey = new Map<string, number>();

{
  const db = openSource(resolutions, 'meta.ayah');
  if (!db) throw new Error('meta.ayah is required to build the verse spine');
  const rows = readAll(db, firstTable(db, /^verses$/i));
  const pick = picker(rows[0]);
  const idCol = pick([/^id$/i], 'verse id');
  const surahCol = pick([/^surah/i, /^sura/i, /chapter/i], 'surah');
  const ayahCol = pick([/^ayah_number$/i, /^ayah$/i, /verse_number/i], 'ayah');
  const keyCol = pick([/verse_key/i, /ayah_key/i], 'verse key');
  const wordsCol = pick([/words_count/i], 'words count');

  const insert = out.prepare(
    'INSERT INTO verses (id, surah, ayah, verse_key, words_count) VALUES (?, ?, ?, ?, ?)'
  );
  tx(() => {
    for (const row of rows) {
      const id = Number(row[idCol]);
      const key = String(row[keyCol]);
      verseIdByKey.set(key, id);
      insert.run(id, Number(row[surahCol]), Number(row[ayahCol]), key, Number(row[wordsCol]));
    }
  });
  counts.verses = rows.length;
  db.close();
}

// --- Chapters ---------------------------------------------------------------

{
  const db = openSource(resolutions, 'meta.surah');
  if (db) {
    const rows = readAll(db, firstTable(db, /^chapters$/i));
    const pick = picker(rows[0]);
    const insert = out.prepare(
      `INSERT INTO chapters
       (id, name_simple, name_complex, name_arabic, revelation_order, revelation_place, verses_count, bismillah_pre)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const simple = pick([/name_simple/i], 'name_simple');
    const complex = pick([/name_complex/i, /^name$/i], 'name');
    const arabic = pick([/name_arabic/i], 'name_arabic');
    const order = pick([/revelation_order/i], 'revelation_order');
    const place = pick([/revelation_place/i], 'revelation_place');
    const count = pick([/verses_count/i], 'verses_count');
    const bismillah = pick([/bismillah/i], 'bismillah_pre');

    tx(() => {
      for (const row of rows) {
        insert.run(
          Number(row.id),
          String(row[simple]),
          row[complex] == null ? null : String(row[complex]),
          String(row[arabic]),
          row[order] == null ? null : Number(row[order]),
          row[place] == null ? null : String(row[place]),
          Number(row[count]),
          row[bismillah] ? 1 : 0
        );
      }
    });
    counts.chapters = rows.length;
    db.close();
  }
}

// --- Divisions: juz, hizb, rub, manzil, ruku --------------------------------

for (const [key, column, table] of [
  ['meta.juz', 'juz', /^juz$/i],
  ['meta.hizb', 'hizb', /^hizbs?$/i],
  ['meta.rub', 'rub', /^rubs?$/i],
  ['meta.manzil', 'manzil', /^manzils?$/i],
  ['meta.ruku', 'ruku', /^rukus?$/i],
] as const) {
  const db = openSource(resolutions, key);
  if (!db) continue;
  const rows = readAll(db, firstTable(db, table));
  const pick = picker(rows[0]);
  const numberCol = pick([new RegExp(`^${column}_number$`, 'i'), /_number$/i], `${column} number`);
  const mappingCol = pick([/verse_mapping/i], 'verse_mapping');

  const update = out.prepare(`UPDATE verses SET ${column} = ? WHERE verse_key = ?`);
  let assigned = 0;
  tx(() => {
    for (const row of rows) {
      const number = Number(row[numberCol]);
      for (const verseKey of expandVerseMapping(String(row[mappingCol]))) {
        if (!verseIdByKey.has(verseKey)) continue;
        update.run(number, verseKey);
        assigned++;
      }
    }
  });
  counts[column] = assigned;
  db.close();
}

// --- Sajdah -----------------------------------------------------------------

{
  const db = openSource(resolutions, 'meta.sajdah');
  if (db) {
    const rows = readAll(db, firstTable(db, /sajda/i));
    if (rows.length > 0) {
      const pick = picker(rows[0]);
      const keyCol = pick([/verse_key/i, /ayah_key/i], 'verse key');
      let typeCol: string | null = null;
      try {
        typeCol = pick([/sajdah_type/i, /^type$/i, /recommended/i], 'sajdah type');
      } catch {
        typeCol = null;
      }
      const update = out.prepare('UPDATE verses SET sajdah_type = ? WHERE verse_key = ?');
      tx(() => {
        for (const row of rows) {
          const type = typeCol ? String(row[typeCol] ?? 'recommended') : 'recommended';
          update.run(type, String(row[keyCol]));
        }
      });
      counts.sajdah = rows.length;
    }
    db.close();
  }
}

// --- Verse text, per script -------------------------------------------------

const loadedScripts: Script[] = [];
for (const script of SCRIPTS) {
  const db = openSource(resolutions, `script.${script}`);
  if (!db) continue;
  const rows = readAll(db, firstTable(db, /^verses$/i));
  const pick = picker(rows[0]);
  const keyCol = pick([/verse_key/i, /ayah_key/i], 'verse key');
  const textCol = pick([/^text$/i], 'text');

  const insert = out.prepare('INSERT INTO verse_texts (verse_id, script, text) VALUES (?, ?, ?)');
  let inserted = 0;
  tx(() => {
    for (const row of rows) {
      const verseId = verseIdByKey.get(String(row[keyCol]));
      if (verseId === undefined) continue;
      insert.run(verseId, script, String(row[textCol]));
      inserted++;
    }
  });
  counts[`text:${script}`] = inserted;
  loadedScripts.push(script);
  db.close();
}

// --- Words ------------------------------------------------------------------

const wordIdByLocation = new Map<string, number>();

for (const script of SCRIPTS) {
  const db = openSource(resolutions, `words.${script}`);
  if (!db) continue;
  const rows = readAll(db, firstTable(db, /^words$/i));
  const pick = picker(rows[0]);
  const idCol = pick([/^id$/i], 'word id');
  const locationCol = pick([/^location$/i], 'location');
  const textCol = pick([/^text$/i], 'text');

  const insertWord = out.prepare(
    'INSERT OR IGNORE INTO words (id, verse_id, position, location) VALUES (?, ?, ?, ?)'
  );
  const insertText = out.prepare('INSERT INTO word_texts (word_id, script, text) VALUES (?, ?, ?)');

  let inserted = 0;
  tx(() => {
    for (const row of rows) {
      const location = String(row[locationCol]);
      const [surah, ayah, position] = location.split(':');
      const verseId = verseIdByKey.get(`${surah}:${ayah}`);
      if (verseId === undefined) continue;

      const id = Number(row[idCol]);
      insertWord.run(id, verseId, Number(position), location);
      wordIdByLocation.set(location, id);
      insertText.run(id, script, String(row[textCol]));
      inserted++;
    }
  });
  counts[`words:${script}`] = inserted;
  db.close();
}

// --- Word-by-word gloss ------------------------------------------------------

for (const [key, column] of [
  ['wbw.translation.en', 'translation'],
  ['wbw.transliteration.en', 'transliteration'],
] as const) {
  const db = openSource(resolutions, key);
  if (!db) continue;
  const rows = readAll(db, firstTable(db, /^word_(translation|transliteration)$/i));
  const pick = picker(rows[0]);
  const surahCol = pick([/surah/i, /sura/i], 'surah');
  const ayahCol = pick([/ayah/i], 'ayah');
  const wordCol = pick([/word_number/i, /^word$/i], 'word number');
  const textCol = pick([/^text$/i], 'text');

  const upsert = out.prepare(
    `INSERT INTO word_glosses (word_id, ${column}) VALUES (?, ?)
     ON CONFLICT(word_id) DO UPDATE SET ${column} = excluded.${column}`
  );
  let inserted = 0;
  tx(() => {
    for (const row of rows) {
      const location = `${row[surahCol]}:${row[ayahCol]}:${row[wordCol]}`;
      const wordId = wordIdByLocation.get(location);
      if (wordId === undefined) continue;
      upsert.run(wordId, String(row[textCol]));
      inserted++;
    }
  });
  counts[`gloss:${column}`] = inserted;
  db.close();
}

// --- Ayah transliteration ----------------------------------------------------

{
  const db = openSource(resolutions, 'translit.ayah.en');
  if (db) {
    const rows = readAll(db, firstTable(db, /^transliterations?$/i));
    const pick = picker(rows[0]);
    const keyCol = pick([/ayah_key/i, /verse_key/i], 'verse key');
    const textCol = pick([/^text$/i], 'text');
    const insert = out.prepare(
      'INSERT OR REPLACE INTO verse_transliterations (verse_id, text) VALUES (?, ?)'
    );
    let inserted = 0;
    tx(() => {
      for (const row of rows) {
        const verseId = verseIdByKey.get(String(row[keyCol]));
        if (verseId === undefined) continue;
        insert.run(verseId, String(row[textCol]));
        inserted++;
      }
    });
    counts.transliteration = inserted;
    db.close();
  }
}

// --- Translations -------------------------------------------------------------

const translationTextByVerse = new Map<number, string[]>();

{
  let sourceId = 0;
  const insertSource = out.prepare(
    `INSERT INTO translation_sources (id, key, slug, name, language, direction, qul_url)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertText = out.prepare(
    'INSERT INTO translations (source_id, verse_id, text) VALUES (?, ?, ?)'
  );

  for (const spec of SOURCES.filter((s) => s.kind === 'translation')) {
    const db = openSource(resolutions, spec.key);
    if (!db) continue;
    const meta = TRANSLATION_META[spec.key];
    if (!meta) throw new Error(`no TRANSLATION_META entry for ${spec.key}`);

    const rows = readAll(db, firstTable(db, /^translation$/i));
    const pick = picker(rows[0]);
    const keyCol = pick([/ayah_key/i, /verse_key/i], 'verse key');
    const textCol = pick([/^text$/i], 'text');

    sourceId++;
    const id = sourceId;
    let inserted = 0;
    tx(() => {
      insertSource.run(id, spec.key, meta.slug, meta.name, meta.language, meta.direction, spec.url);
      for (const row of rows) {
        const verseId = verseIdByKey.get(String(row[keyCol]));
        if (verseId === undefined) continue;
        const text = String(row[textCol]);
        insertText.run(id, verseId, text);
        const bucket = translationTextByVerse.get(verseId) ?? [];
        bucket.push(stripMarkup(text));
        translationTextByVerse.set(verseId, bucket);
        inserted++;
      }
    });
    counts[`translation:${meta.slug}`] = inserted;
    db.close();
  }
}

// --- Mushaf page layout (spec §6.11, stage 1) -------------------------------

const loadedLayouts: string[] = [];

{
  let layoutId = 0;
  const insertLayout = out.prepare(
    `INSERT INTO mushaf_layouts
       (id, key, slug, name, short_name, pages_count, lines_per_page, font_name, qul_url, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertLine = out.prepare(
    `INSERT INTO mushaf_lines
       (layout_id, page, line, line_type, is_centered, first_word_id, last_word_id, surah)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const spec of SOURCES.filter((s) => s.kind === 'mushaf_layout')) {
    const db = openSource(resolutions, spec.key);
    if (!db) continue;
    const meta = MUSHAF_META[spec.key];
    if (!meta) throw new Error(`no MUSHAF_META entry for ${spec.key}`);

    const info = (readAll(db, firstTable(db, /^info$/i))[0] ?? {}) as Row;
    const infoPick = picker(info);
    const pagesCol = infoPick([/number_of_pages/i, /pages/i], 'number_of_pages');
    const linesCol = infoPick([/lines_per_page/i, /lines/i], 'lines_per_page');
    let fontName: string | null = null;
    try {
      fontName = String(info[infoPick([/font_name/i], 'font_name')] ?? '') || null;
    } catch {
      fontName = null;
    }

    const rows = readAll(db, firstTable(db, /^pages$/i));
    const pick = picker(rows[0]);
    const pageCol = pick([/^page_number$/i, /^page$/i], 'page_number');
    const lineCol = pick([/^line_number$/i, /^line$/i], 'line_number');
    const typeCol = pick([/^line_type$/i, /^type$/i], 'line_type');
    const centredCol = pick([/is_centered/i, /centered/i], 'is_centered');
    const firstCol = pick([/first_word_id/i], 'first_word_id');
    const lastCol = pick([/last_word_id/i], 'last_word_id');
    const surahCol = pick([/^surah_number$/i, /^surah$/i], 'surah_number');

    layoutId++;
    const id = layoutId;
    tx(() => {
      insertLayout.run(
        id,
        spec.key,
        meta.slug,
        meta.name,
        meta.shortName,
        Number(info[pagesCol]),
        Number(info[linesCol]),
        fontName,
        spec.url,
        meta.isDefault ? 1 : 0
      );
      // A line carries only the columns its type has, and QUL writes the
      // others as the **empty string**, not NULL — `first_word_id` is `''` on
      // a surah-name line, `surah_number` is `''` on an ayah line. `== null`
      // does not catch that, and `Number('')` is 0, which would make a
      // surah-name line claim word 0 and widen every page's word range down to
      // the start of the corpus.
      const absent = (value: unknown): number | null =>
        value == null || value === '' ? null : Number(value);

      for (const row of rows) {
        insertLine.run(
          id,
          Number(row[pageCol]),
          Number(row[lineCol]),
          String(row[typeCol]),
          row[centredCol] ? 1 : 0,
          absent(row[firstCol]),
          absent(row[lastCol]),
          absent(row[surahCol])
        );
      }
    });
    counts[`layout:${meta.slug}`] = rows.length;
    loadedLayouts.push(spec.key);
    db.close();
  }

  // Derive the page of every ayah, once. The page is the one whose ayah line
  // holds the verse's *first* word — an ayah that spans a page break belongs
  // to the page it starts on, which is what "page 47 of 604" has to mean for
  // a reading position to be stable.
  if (loadedLayouts.length > 0) {
    out.exec('CREATE INDEX idx_mushaf_lines_words ON mushaf_lines (layout_id, first_word_id, last_word_id);');
    const derived = tx(() =>
      out
        .prepare(
          `INSERT INTO verse_pages (layout_id, verse_id, page)
           SELECT l.layout_id, fw.verse_id, MIN(l.page)
             FROM (SELECT verse_id, MIN(id) AS word_id FROM words GROUP BY verse_id) fw
             JOIN mushaf_lines l
               ON l.line_type = 'ayah'
              AND fw.word_id BETWEEN l.first_word_id AND l.last_word_id
            GROUP BY l.layout_id, fw.verse_id`
        )
        .run()
    );
    counts['layout:verse pages'] = Number(derived.changes);
  }
}

// --- Recitations (spec §4.3, §6.4) ---------------------------------------------

{
  const insertRecitation = out.prepare(
    `INSERT INTO recitations
       (id, key, name, name_arabic, style, url_template, surah_url_template,
        qul_url, qul_surah_url, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertAyah = out.prepare(
    `INSERT INTO ayah_recitations (recitation_id, verse_id, url, duration, segments)
     VALUES (?, ?, ?, ?, ?)`
  );
  const insertSurah = out.prepare(
    `INSERT INTO surah_recitations (recitation_id, surah, url, duration)
     VALUES (?, ?, ?, ?)`
  );
  const insertTiming = out.prepare(
    `INSERT INTO surah_ayah_timings (recitation_id, verse_id, start_ms, end_ms, segments)
     VALUES (?, ?, ?, ?, ?)`
  );

  /**
   * QUL's ayah-recitation export numbers ayahs **globally**: `ayah_number` runs
   * 1..6236 across the whole mushaf and does not reset per surah, so surah 2
   * ayah 1 is row 8 and carries `ayah_number = 8`. Reading it as the ayah
   * within the surah misaligns every surah after Al-Fatiha — silently, because
   * the row count is still 6,236 and every ayah still has audio.
   *
   * So the verse is taken from the row's position, which is structural, and
   * cross-checked against the six-digit key in `audio_url`, which is the
   * reciter's own filing. They must agree, or the build fails.
   */
  const AUDIO_KEY = /(\d{3})(\d{3})\.[a-z0-9]+(?:\?|$)/i;

  /**
   * 10 bytes per segment: u16 position, u32 start ms, u32 end ms.
   *
   * **QUL's two recitation exports ship different tuples**, so the caller says
   * which rather than the function guessing by length:
   *
   * - `ordinalFirst` — the ayah-by-ayah export's `[ordinal, position, start,
   *   end]`. The leading column is the segment's own ordinal, not a word: it
   *   has gaps in 13 ayahs, which is proof enough.
   * - `positionFirst` — the surah-by-surah export's `[position, start, end]`.
   *   There is no ordinal, and the leading column really is the word: across
   *   all 6,236 of Sudais's ayahs it never exceeds the ayah's word count. It is
   *   non-monotonic in 668 of them, which is QUL's noise and harmless — a
   *   playhead lookup asks which segment covers it, not which is next.
   *
   * Positions are QUL's 1-based `words.position`, aligned across all four
   * scripts. Times are whatever clock the export uses: into the ayah file for
   * one, into the surah file for the other.
   */
  type SegmentLayout = 'ordinalFirst' | 'positionFirst';

  function packSegments(raw: unknown, layout: SegmentLayout): Uint8Array {
    let parsed: unknown;
    try {
      parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return new Uint8Array(0);
    }
    if (!Array.isArray(parsed)) return new Uint8Array(0);

    const at = layout === 'ordinalFirst' ? 1 : 0;
    const width = at + 3;

    // The numbers arrive as strings in some packages and as numbers in others.
    const rows = parsed
      .filter((entry): entry is unknown[] => Array.isArray(entry) && entry.length >= width)
      .map((entry) => entry.map(Number))
      .filter((entry) =>
        [at, at + 1, at + 2].every((i) => Number.isFinite(entry[i]) && entry[i] >= 0)
      );

    const buffer = new Uint8Array(rows.length * 10);
    const view = new DataView(buffer.buffer);
    rows.forEach((entry, i) => {
      view.setUint16(i * 10, entry[at], true);
      view.setUint32(i * 10 + 2, entry[at + 1], true);
      view.setUint32(i * 10 + 6, entry[at + 2], true);
    });
    return buffer;
  }

  type GaplessSurah = {
    surah: number;
    /** The three-digit key as the reciter files it, e.g. `002`. */
    key: string;
    url: string;
    duration: number | null;
  };
  type GaplessTiming = {
    verseKey: string;
    startMs: number;
    endMs: number;
    segments: Uint8Array;
  };

  /**
   * Read QUL's surah-by-surah export.
   *
   * Three things about this export are not what the ayah-by-ayah one does, and
   * each would be a silent wrong answer rather than a crash:
   *
   * 1. **Every row appears twice.** Sudais's ships 230 `surah_list` rows and
   *    12,472 `segments` rows — each surah under two CDN paths
   *    (`.../abdurrahmaan_as_sudais/...` and `.../abdulrahmanAlSudais/...`)
   *    with byte-identical timings. The duplicates are dropped and counted; if
   *    two rows for one ayah ever *disagree*, that is a build failure rather
   *    than a coin toss.
   * 2. **`surah_list` carries NULL-surah rows** — Sudais's has a `000.mp3`
   *    1,396 seconds long. Not a surah, so not ours.
   * 3. **`ayah_number` is per surah here**, unlike the ayah-by-ayah export
   *    where it runs 1..6236 globally. Reading it the other way round would
   *    misalign everything after Al-Fatiha, so the opposite assumption is
   *    asserted rather than trusted.
   */
  function readGapless(
    db: DatabaseSync,
    key: string
  ): {
    template: string | null;
    surahs: GaplessSurah[];
    timings: GaplessTiming[];
    duplicatesDropped: number;
  } {
    let duplicatesDropped = 0;

    // ---- the surah files --------------------------------------------------

    const surahRows = readAll(db, firstTable(db, /^surah_list$/i));
    if (surahRows.length === 0) throw new Error(`${key}: surah_list is empty`);
    const sPick = picker(surahRows[0]);
    const sSurah = sPick([/^surah_number$/i, /^surah$/i], 'surah_number');
    const sUrl = sPick([/audio_url/i, /^url$/i], 'audio_url');
    const sDuration = sPick([/^duration$/i], 'duration');

    const bySurah = new Map<number, GaplessSurah>();
    for (const row of surahRows) {
      const surah = Number(row[sSurah]);
      const url = String(row[sUrl] ?? '');
      if (!Number.isFinite(surah) || surah < 1 || !url) continue; // the NULL rows
      if (bySurah.has(surah)) {
        duplicatesDropped += 1;
        continue;
      }
      const keyed = url.match(AUDIO_KEY_SURAH);
      const duration = Number(row[sDuration]);
      bySurah.set(surah, {
        surah,
        key: keyed ? keyed[1] : String(surah).padStart(3, '0'),
        url,
        duration: Number.isFinite(duration) ? duration : null,
      });
    }

    const surahs = [...bySurah.values()].sort((a, b) => a.surah - b.surah);
    // Derived from the first file and proved against every other one, exactly
    // as the ayah template is. A surah that does not fit keeps its own URL.
    const firstUrl = surahs[0]?.url ?? '';
    const firstMatch = firstUrl.match(AUDIO_KEY_SURAH);
    const template = firstMatch ? firstUrl.replace(firstMatch[1], '{surah}') : null;

    // ---- where each ayah sits inside them ---------------------------------

    const segRows = readAll(db, firstTable(db, /^segments$/i));
    if (segRows.length === 0) throw new Error(`${key}: segments is empty`);
    const tPick = picker(segRows[0]);
    const tSurah = tPick([/^surah_number$/i, /^surah$/i], 'surah_number');
    const tAyah = tPick([/^ayah_number$/i, /^ayah$/i], 'ayah_number');
    const tFrom = tPick([/^timestamp_from$/i, /^from$/i], 'timestamp_from');
    const tTo = tPick([/^timestamp_to$/i, /^to$/i], 'timestamp_to');
    const tSegments = tPick([/^segments$/i], 'segments');

    const seen = new Map<string, { from: number; to: number; raw: string }>();
    const timings: GaplessTiming[] = [];
    const lowestAyah = new Map<number, number>();

    for (const row of segRows) {
      const surah = Number(row[tSurah]);
      const ayah = Number(row[tAyah]);
      if (!Number.isFinite(surah) || !Number.isFinite(ayah)) continue;
      const verseKey = `${surah}:${ayah}`;
      const from = Number(row[tFrom]);
      const to = Number(row[tTo]);
      const raw = String(row[tSegments] ?? '');

      const previous = seen.get(verseKey);
      if (previous) {
        if (previous.from !== from || previous.to !== to || previous.raw !== raw) {
          throw new Error(
            `${key}: ${verseKey} appears twice with different timings. ` +
              'The export carries more than one recording and the build cannot pick.'
          );
        }
        duplicatesDropped += 1;
        continue;
      }
      seen.set(verseKey, { from, to, raw });

      lowestAyah.set(surah, Math.min(lowestAyah.get(surah) ?? ayah, ayah));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
        throw new Error(`${key}: ${verseKey} has timestamps ${from}..${to}`);
      }
      timings.push({
        verseKey,
        startMs: from,
        endMs: to,
        segments: packSegments(raw, 'positionFirst'),
      });
    }

    // Point 3. Every surah must start at ayah 1; a global counter would make
    // surah 2 start at 8, and the misalignment would otherwise be invisible.
    for (const [surah, lowest] of lowestAyah) {
      if (lowest !== 1) {
        throw new Error(
          `${key}: surah ${surah} starts at ayah ${lowest}. ` +
            'This export numbers ayahs globally, which the surah-by-surah reader does not expect.'
        );
      }
    }

    if (timings.length !== verseIdByKey.size) {
      throw new Error(
        `${key}: has ${timings.length.toLocaleString()} ayah timings against a corpus of ` +
          `${verseIdByKey.size.toLocaleString()} ayahs`
      );
    }

    return { template, surahs, timings, duplicatesDropped };
  }

  /** `.../002255.mp3` — the six-digit surah+ayah key of an ayah file. */
  const AUDIO_KEY_AYAH = AUDIO_KEY;
  /** `.../002.mp3` — the three-digit surah key of a surah file. */
  const AUDIO_KEY_SURAH = /(\d{3})\.[a-z0-9]+(?:\?|$)/i;

  let recitationId = 0;
  const loaded: string[] = [];

  // Iterating the reciters, not the sources, is what makes one reciter one row
  // whichever of their two recordings this build happens to have — and keeps
  // the ids in manifest order, which is the order the picker shows.
  for (const meta of RECITERS) {
    const ayahSpec = SOURCES.find((s) => s.key === `recitation.${meta.key}`);
    const gaplessSpec = SOURCES.find((s) => s.key === `recitation.${meta.key}.gapless`);
    const db = ayahSpec ? openSource(resolutions, ayahSpec.key) : null;
    const gaplessDb = gaplessSpec ? openSource(resolutions, gaplessSpec.key) : null;
    if (!db && !gaplessDb) continue;

    // ---- the ayah-by-ayah recording (§6.4) ---------------------------------

    // One row per ayah of the corpus being built — 6,236 against real QUL
    // sources, fewer against the fixtures. Comparing to the spine rather than
    // to a literal is what makes the same check meaningful in both.
    const rows = db ? readAll(db, firstTable(db, /^verses$/i)) : [];
    if (db && rows.length !== verseIdByKey.size) {
      throw new Error(
        `${ayahSpec!.key}: has ${rows.length.toLocaleString()} rows against a corpus of ` +
          `${verseIdByKey.size.toLocaleString()} ayahs`
      );
    }

    const pick = db ? picker(rows[0]) : null;
    const surahCol = pick ? pick([/^surah_number$/i, /^surah$/i], 'surah_number') : '';
    const urlCol = pick ? pick([/audio_url/i, /^url$/i], 'audio_url') : '';
    const durationCol = pick ? pick([/^duration$/i], 'duration') : '';
    const segmentsCol = pick ? pick([/^segments$/i], 'segments') : '';
    // Optional: some packages carry a `2:255`-shaped key and some do not.
    const keyCol = db
      ? Object.keys(rows[0]).find((column) => /verse_key|ayah_key/i.test(column))
      : undefined;

    // The template is derived from the first row and then *proved* against
    // every other one. A URL that does not fit keeps its own copy.
    const firstKey = db ? String(rows[0][urlCol]).match(AUDIO_KEY_AYAH) : null;
    const template = firstKey
      ? String(rows[0][urlCol]).replace(firstKey[1] + firstKey[2], '{key}')
      : null;
    const fits = (url: string, key: string) =>
      template !== null && template.replace('{key}', key) === url;

    // ---- the surah-by-surah recording (§6.9) -------------------------------

    const gapless = gaplessDb ? readGapless(gaplessDb, gaplessSpec!.key) : null;

    recitationId += 1;
    const id = recitationId;
    let exceptions = 0;

    tx(() => {
      insertRecitation.run(
        id,
        meta.key,
        meta.name,
        meta.nameArabic,
        meta.style,
        template,
        gapless?.template ?? null,
        db ? (ayahSpec!.url ?? null) : null,
        gaplessDb ? (gaplessSpec!.url ?? null) : null,
        meta.isDefault ? 1 : 0
      );

      // Ordinal of each row *within its surah*, which is what an ayah number
      // has to be. The export's own `ayah_number` is not it — see above.
      const seenInSurah = new Map<number, number>();

      rows.forEach((row, i) => {
        const url = String(row[urlCol] ?? '');
        const keyed = url.match(AUDIO_KEY_AYAH);
        const surah = Number(row[surahCol]);
        const ordinal = (seenInSurah.get(surah) ?? 0) + 1;
        seenInSurah.set(surah, ordinal);

        // Join on ayah identity, never on row order — QUL names that as the
        // mistake to avoid, and this export is exactly where it bites. Identity
        // is taken from an explicit key if the package carries one, else from
        // the six-digit key in `audio_url`, else from the ordinal within the
        // surah. Row position is then only a cross-check.
        const explicit = keyCol ? String(row[keyCol] ?? '') : '';
        const verseKey = /^\d+:\d+$/.test(explicit)
          ? explicit
          : keyed
            ? `${Number(keyed[1])}:${Number(keyed[2])}`
            : `${surah}:${ordinal}`;

        const verseId = verseIdByKey.get(verseKey);
        if (verseId === undefined) {
          throw new Error(
            `${ayahSpec!.key}: row ${i + 1} names ${verseKey}, which is not an ayah`
          );
        }
        if (verseId !== i + 1) {
          throw new Error(
            `${ayahSpec!.key}: row ${i + 1} names ${verseKey}, which is verse ${verseId}. ` +
              'The export is not in mushaf order, or an ayah is missing.'
          );
        }
        if (keyed && Number(keyed[1]) !== surah) {
          throw new Error(
            `${ayahSpec!.key}: row ${i + 1} has surah_number ${surah} ` +
              `against a URL for ${Number(keyed[1])}`
          );
        }

        const derivable = keyed ? fits(url, keyed[1] + keyed[2]) : false;
        if (!derivable) exceptions += 1;

        const duration = Number(row[durationCol]);
        insertAyah.run(
          id,
          verseId,
          derivable ? null : url,
          Number.isFinite(duration) ? duration : null,
          packSegments(row[segmentsCol], 'ordinalFirst')
        );
      });

      // The surah files and where every ayah sits inside them. Written in the
      // same transaction as the reciter's row, so a reciter is never half here.
      if (gapless) {
        for (const surah of gapless.surahs) {
          const derivable =
            gapless.template !== null &&
            gapless.template.replace('{surah}', surah.key) === surah.url;
          if (!derivable) exceptions += 1;
          insertSurah.run(id, surah.surah, derivable ? null : surah.url, surah.duration);
        }
        for (const timing of gapless.timings) {
          const verseId = verseIdByKey.get(timing.verseKey);
          if (verseId === undefined) {
            throw new Error(
              `${gaplessSpec!.key}: names ${timing.verseKey}, which is not an ayah`
            );
          }
          insertTiming.run(id, verseId, timing.startMs, timing.endMs, timing.segments);
        }
      }
    });

    if (db) {
      counts[`recitation:${meta.key}`] = rows.length;
      db.close();
    }
    if (gapless) {
      counts[`recitation:${meta.key} gapless surahs`] = gapless.surahs.length;
      counts[`recitation:${meta.key} gapless ayahs`] = gapless.timings.length;
      if (gapless.duplicatesDropped > 0) {
        counts[`recitation:${meta.key} gapless duplicate rows dropped`] = gapless.duplicatesDropped;
      }
      gaplessDb!.close();
    }
    if (exceptions > 0) counts[`recitation:${meta.key} off-template urls`] = exceptions;
    loaded.push(meta.key);
  }

  // Exactly one default, and it has to be one that is actually here. The
  // manifest's preferred default is Alafasy; a build without him falls back to
  // the first reciter present rather than shipping a default nobody can play.
  if (loaded.length > 0) {
    const hasDefault = out
      .prepare('SELECT COUNT(*) AS n FROM recitations WHERE is_default = 1')
      .get() as { n: number };
    if (hasDefault.n !== 1) {
      out.exec('UPDATE recitations SET is_default = 0');
      out.exec('UPDATE recitations SET is_default = 1 WHERE id = (SELECT MIN(id) FROM recitations)');
    }
  }
}

// --- Search index --------------------------------------------------------------

{
  // Index every script's spelling, not just one.
  //
  // Folding removes diacritics but must not rewrite rasm, and the scripts
  // genuinely disagree on spelling: Uthmani has ٱلصِّرَٰط where Imlaei and IndoPak
  // have ٱلصِّرَاط, and ٱلْكِتَٰب against ٱلْكِتَاب. Indexing Uthmani alone means a
  // search for الصراط — the modern spelling almost everyone types — matches
  // nothing. Collecting the distinct folded forms per verse makes either
  // spelling hit; identical forms collapse, so the cost is small.
  const rows = out
    .prepare('SELECT verse_id, text FROM verse_texts')
    .all() as { verse_id: number; text: string }[];

  const formsByVerse = new Map<number, Set<string>>();
  for (const { verse_id, text } of rows) {
    const forms = formsByVerse.get(verse_id) ?? new Set<string>();
    forms.add(foldArabic(text));
    formsByVerse.set(verse_id, forms);
  }

  const insert = out.prepare(
    'INSERT INTO verse_search (rowid, arabic, translation) VALUES (?, ?, ?)'
  );
  tx(() => {
    for (const [verseId, forms] of formsByVerse) {
      const translations = translationTextByVerse.get(verseId) ?? [];
      insert.run(verseId, [...forms].join(' '), foldLatin(translations.join(' • ')));
    }
  });
  counts.search = formsByVerse.size;
  out
    .prepare('INSERT INTO build_meta (key, value) VALUES (?, ?)')
    .run('search_scripts', loadedScripts.join(','));
}

// --- Attribution, indexes, finish ------------------------------------------------

{
  const insert = out.prepare('INSERT OR REPLACE INTO attributions (key, label, url) VALUES (?, ?, ?)');
  tx(() => {
    for (const { spec, file } of resolutions) {
      if (file) insert.run(spec.key, spec.label, spec.url);
    }
    insert.run(
      'qul',
      'Quranic Universal Library (QUL), Tarteel AI',
      'https://qul.tarteel.ai'
    );
  });
}

out.exec(`
  CREATE INDEX idx_verses_surah ON verses (surah, ayah);
  CREATE INDEX idx_verses_juz ON verses (juz);
  CREATE INDEX idx_verses_hizb ON verses (hizb);
  CREATE INDEX idx_words_verse ON words (verse_id, position);
  CREATE INDEX idx_translations_verse ON translations (verse_id);
  CREATE INDEX idx_verse_pages_page ON verse_pages (layout_id, page, verse_id);
`);

{
  const meta = out.prepare('INSERT OR REPLACE INTO build_meta (key, value) VALUES (?, ?)');
  meta.run('schema_version', String(SCHEMA_VERSION));
  meta.run('built_at', new Date().toISOString());
  meta.run('scripts', loadedScripts.join(','));
  meta.run('layouts', loadedLayouts.join(','));
  meta.run('source_count', String(resolutions.filter((r) => r.file).length));
}

out.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
out.exec('ANALYZE;');
out.exec('VACUUM;');
out.close();

// --- Report -----------------------------------------------------------------------

console.log(`\nBuilt ${OUTPUT} (${formatBytes(statSync(OUTPUT).size)})\n`);
for (const [label, value] of Object.entries(counts)) {
  console.log(`  ${label.padEnd(26)} ${value.toLocaleString()}`);
}

const skipped = resolutions.filter((r) => !r.file);
if (skipped.length > 0) {
  console.log('\nNot included (no source file):');
  for (const { spec } of skipped) console.log(`  ${spec.key}${spec.required ? '  [REQUIRED]' : ''}`);
}
console.log();
