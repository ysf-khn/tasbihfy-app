/**
 * `npm run data:verify`
 *
 * Checks the built database is actually usable before it ships: structural
 * integrity, that every ayah can be rendered without tofu by the font assigned
 * to its script, and that search finds what a user would type.
 *
 * Run it after every `data:build`. It exits non-zero on failure.
 */

import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

import { foldArabic } from '../../src/quran/fold.ts';
import { familyName, mappedCodepoints } from './lib/font.ts';

const DB = process.env.QUL_OUTPUT ?? 'assets/db/quran.db';

if (!existsSync(DB)) {
  console.error(`${DB} does not exist — run \`npm run data:build\` first.`);
  process.exit(1);
}

const db = new DatabaseSync(DB, { readOnly: true });
const one = <T>(sql: string, ...params: unknown[]) => db.prepare(sql).get(...(params as never[])) as T;
const all = <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as never[])) as T[];

let failures = 0;
function check(label: string, actual: unknown, expected: unknown, detail?: string) {
  const ok = String(actual) === String(expected);
  if (!ok) failures++;
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${label.padEnd(34)} ${actual}${ok ? '' : ` (expected ${expected})`}`
  );
  if (!ok && detail) console.log(`       ${detail}`);
}

// --- Structure --------------------------------------------------------------

console.log('STRUCTURE');
check('verses', one<{ n: number }>('SELECT COUNT(*) n FROM verses').n, 6236);
check('chapters', one<{ n: number }>('SELECT COUNT(*) n FROM chapters').n, 114);
check('distinct juz', one<{ n: number }>('SELECT COUNT(DISTINCT juz) n FROM verses').n, 30);
check('distinct hizb', one<{ n: number }>('SELECT COUNT(DISTINCT hizb) n FROM verses').n, 60);
check('verses missing juz', one<{ n: number }>('SELECT COUNT(*) n FROM verses WHERE juz IS NULL').n, 0);
check(
  'chapter counts match verses',
  one<{ n: number }>(
    'SELECT COUNT(*) n FROM chapters c WHERE c.verses_count <> (SELECT COUNT(*) FROM verses v WHERE v.surah = c.id)'
  ).n,
  0
);
check(
  'empty ayah text',
  one<{ n: number }>("SELECT COUNT(*) n FROM verse_texts WHERE TRIM(text) = ''").n,
  0
);
check(
  'orphan words',
  one<{ n: number }>('SELECT COUNT(*) n FROM words w LEFT JOIN verses v ON v.id = w.verse_id WHERE v.id IS NULL').n,
  0
);
check('search rows', one<{ n: number }>('SELECT COUNT(*) n FROM verse_search').n, 6236);
check(
  'ayahs missing a translation',
  one<{ n: number }>(
    `SELECT COUNT(*) n FROM verses v WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.verse_id = v.id)`
  ).n,
  0
);

// --- Font coverage ----------------------------------------------------------
//
// Which face renders which script. Must stay in step with `arabicFontFamily`
// in src/theme/typography.ts.
const SCRIPT_FONTS: Record<string, string> = {
  uthmani: 'assets/fonts/UthmanicHafs-Regular.ttf',
  uthmani_simple: 'assets/fonts/UthmanicHafs-Regular.ttf',
  imlaei: 'assets/fonts/Amiri-Regular.ttf',
  indopak: 'assets/fonts/IndoPakNastaleeq-Regular.ttf',
};

/** Invisible formatting characters: no glyph is expected or needed. */
const NON_RENDERING = new Set([0x20, 0x2002, 0x2003, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0xfeff]);

console.log('\nFONT COVERAGE — every codepoint used must be mapped, or it renders as tofu');
const usedByScript = new Map<string, Set<number>>();
for (const { script, text } of all<{ script: string; text: string }>(
  'SELECT script, text FROM verse_texts'
)) {
  const set = usedByScript.get(script) ?? new Set<number>();
  for (const ch of text) set.add(ch.codePointAt(0)!);
  usedByScript.set(script, set);
}

for (const [script, used] of usedByScript) {
  const file = SCRIPT_FONTS[script];
  if (!file || !existsSync(file)) {
    console.log(`  FAIL ${script.padEnd(34)} no font assigned (${file ?? 'none'})`);
    failures++;
    continue;
  }
  const mapped = mappedCodepoints(file);
  const missing = [...used].filter((cp) => !mapped.has(cp) && !NON_RENDERING.has(cp)).sort((a, b) => a - b);
  const label = `${script} -> ${familyName(file)}`;
  check(label, missing.length, 0, missing.map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`).join(' '));
}

// --- Search -----------------------------------------------------------------
//
// The scripts disagree on rasm (ٱلصِّرَٰط vs ٱلصِّرَاط), so every spelling has to be
// indexed or a search for the modern form silently returns nothing.

console.log('\nSEARCH — every script spelling of the same ayah must find it');
let searchFailures = 0;
let sampled = 0;
const sample = all<{ id: number; verse_key: string }>(
  'SELECT id, verse_key FROM verses WHERE id % 97 = 0 ORDER BY id'
);
for (const verse of sample) {
  const texts = all<{ text: string }>('SELECT text FROM verse_texts WHERE verse_id = ?', verse.id);
  for (const { text } of texts) {
    // The run has to be consecutive: a phrase query built from non-adjacent
    // words is not a phrase that appears in the ayah, and would fail for the
    // wrong reason.
    const words = foldArabic(text).split(' ').filter(Boolean);
    if (words.length < 3) continue;
    const query = words.slice(0, 3).join(' ');
    sampled++;
    const hit = one<{ n: number } | undefined>(
      'SELECT COUNT(*) n FROM verse_search WHERE rowid = ? AND arabic MATCH ?',
      verse.id,
      `"${query}"`
    );
    if (!hit || hit.n === 0) {
      if (searchFailures < 3) console.log(`       miss: ${verse.verse_key} "${query}"`);
      searchFailures++;
    }
  }
}
check(`round-trip over ${sampled} script/ayah pairs`, searchFailures, 0);

for (const [label, term] of [
  ['modern spelling', 'الصراط'],
  ['uthmani rasm', 'الصرط'],
] as const) {
  const n = one<{ n: number }>('SELECT COUNT(*) n FROM verse_search WHERE arabic MATCH ?', foldArabic(term)).n;
  check(`${label} "${term}"`, n > 0, true);
}

db.close();

console.log(`\n${failures === 0 ? 'All checks passed.' : `${failures} check(s) FAILED.`}\n`);
process.exit(failures === 0 ? 0 : 1);
