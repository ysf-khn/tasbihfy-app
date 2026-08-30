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

import { SCRIPTS, SOURCES, TRANSLATION_META, type Script } from '../manifest.ts';
import { discover, formatBytes, resolve, type Resolution } from './lib/sources.ts';
import { foldArabic, foldLatin, stripMarkup } from '../../src/quran/fold.ts';

const OUTPUT = process.env.QUL_OUTPUT ?? 'assets/db/quran.db';
/** Bump when the schema changes so the app knows to re-copy the asset. */
const SCHEMA_VERSION = 1;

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
`);

{
  const meta = out.prepare('INSERT OR REPLACE INTO build_meta (key, value) VALUES (?, ?)');
  meta.run('schema_version', String(SCHEMA_VERSION));
  meta.run('built_at', new Date().toISOString());
  meta.run('scripts', loadedScripts.join(','));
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
