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
const SCHEMA_VERSION = 3;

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
  CREATE TABLE recitations (
    id           INTEGER PRIMARY KEY,
    key          TEXT NOT NULL UNIQUE,   -- persisted in preferences, never an id
    name         TEXT NOT NULL,
    name_arabic  TEXT NOT NULL,
    style        TEXT NOT NULL,          -- 'murattal' | 'mujawwad'
    url_template TEXT,
    qul_url      TEXT NOT NULL,
    is_default   INTEGER NOT NULL DEFAULT 0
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
       (id, key, name, name_arabic, style, url_template, qul_url, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertAyah = out.prepare(
    `INSERT INTO ayah_recitations (recitation_id, verse_id, url, duration, segments)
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

  /** 10 bytes per segment: u16 position, u32 start ms, u32 end ms. */
  function packSegments(raw: unknown): Uint8Array {
    let parsed: unknown;
    try {
      parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return new Uint8Array(0);
    }
    if (!Array.isArray(parsed)) return new Uint8Array(0);

    // QUL ships [ordinal, wordPosition, startMs, endMs] and the numbers are
    // strings. The first column is the segment's own ordinal, not a word — it
    // has gaps in 13 ayahs, which is proof enough that it is not a position.
    const rows = parsed
      .filter((entry): entry is unknown[] => Array.isArray(entry) && entry.length >= 4)
      .map((entry) => entry.map(Number))
      .filter(
        (entry) =>
          Number.isFinite(entry[1]) && Number.isFinite(entry[2]) && Number.isFinite(entry[3])
      );

    const buffer = new Uint8Array(rows.length * 10);
    const view = new DataView(buffer.buffer);
    rows.forEach((entry, i) => {
      view.setUint16(i * 10, entry[1], true);
      view.setUint32(i * 10 + 2, entry[2], true);
      view.setUint32(i * 10 + 6, entry[3], true);
    });
    return buffer;
  }

  let recitationId = 0;
  const loaded: string[] = [];

  for (const spec of SOURCES.filter((s) => s.kind === 'recitation')) {
    const db = openSource(resolutions, spec.key);
    if (!db) continue;
    const meta = RECITERS.find((r) => `recitation.${r.key}` === spec.key);
    if (!meta) throw new Error(`no RECITERS entry for ${spec.key}`);

    // One row per ayah of the corpus being built — 6,236 against real QUL
    // sources, fewer against the fixtures. Comparing to the spine rather than
    // to a literal is what makes the same check meaningful in both.
    const rows = readAll(db, firstTable(db, /^verses$/i));
    if (rows.length !== verseIdByKey.size) {
      throw new Error(
        `${spec.key}: has ${rows.length.toLocaleString()} rows against a corpus of ` +
          `${verseIdByKey.size.toLocaleString()} ayahs`
      );
    }

    const pick = picker(rows[0]);
    const surahCol = pick([/^surah_number$/i, /^surah$/i], 'surah_number');
    const urlCol = pick([/audio_url/i, /^url$/i], 'audio_url');
    const durationCol = pick([/^duration$/i], 'duration');
    const segmentsCol = pick([/^segments$/i], 'segments');
    // Optional: some packages carry a `2:255`-shaped key and some do not.
    const keyCol = Object.keys(rows[0]).find((column) => /verse_key|ayah_key/i.test(column));

    // The template is derived from the first row and then *proved* against
    // every other one. A URL that does not fit keeps its own copy.
    const firstKey = String(rows[0][urlCol]).match(AUDIO_KEY);
    const template = firstKey
      ? String(rows[0][urlCol]).replace(firstKey[1] + firstKey[2], '{key}')
      : null;
    const fits = (url: string, key: string) =>
      template !== null && template.replace('{key}', key) === url;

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
        spec.url,
        meta.isDefault ? 1 : 0
      );

      // Ordinal of each row *within its surah*, which is what an ayah number
      // has to be. The export's own `ayah_number` is not it — see above.
      const seenInSurah = new Map<number, number>();

      rows.forEach((row, i) => {
        const url = String(row[urlCol] ?? '');
        const keyed = url.match(AUDIO_KEY);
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
          throw new Error(`${spec.key}: row ${i + 1} names ${verseKey}, which is not an ayah`);
        }
        if (verseId !== i + 1) {
          throw new Error(
            `${spec.key}: row ${i + 1} names ${verseKey}, which is verse ${verseId}. ` +
              'The export is not in mushaf order, or an ayah is missing.'
          );
        }
        if (keyed && Number(keyed[1]) !== surah) {
          throw new Error(
            `${spec.key}: row ${i + 1} has surah_number ${surah} against a URL for ${Number(keyed[1])}`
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
          packSegments(row[segmentsCol])
        );
      });
    });

    counts[`recitation:${meta.key}`] = rows.length;
    if (exceptions > 0) counts[`recitation:${meta.key} off-template urls`] = exceptions;
    loaded.push(meta.key);
    db.close();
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
