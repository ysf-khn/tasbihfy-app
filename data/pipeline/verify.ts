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

/**
 * A check with a tolerance, for the places where QUL's own data is imperfect
 * and the build copies it faithfully rather than inventing a better number.
 *
 * It still fails — just at the scale that means something is actually wrong
 * (a mismatched file, the wrong recording) rather than at the scale that means
 * a human typed a duration in by hand.
 */
function atMost(label: string, actual: number, limit: number, detail?: string) {
  const ok = actual <= limit;
  if (!ok) failures++;
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${label.padEnd(34)} ${actual}${ok ? ` (<= ${limit})` : ` (expected <= ${limit})`}`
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

// --- Mushaf page layout (spec §6.11, stage 1) -------------------------------
//
// Skipped rather than failed when no layout is bundled: stage 1 is one
// downloaded file (`mushaf.qpc_v2`), and a build without it is a usable app
// with no page numbers, not a broken one.

/** A pre-M3 build has no layout tables at all, which is a skip, not a failure. */
const hasLayoutTables =
  one<{ n: number }>(
    "SELECT COUNT(*) n FROM sqlite_master WHERE type = 'table' AND name = 'mushaf_layouts'"
  ).n === 1;

const layouts = !hasLayoutTables ? [] : all<{
  id: number;
  key: string;
  short_name: string;
  pages_count: number;
  lines_per_page: number;
}>('SELECT id, key, short_name, pages_count, lines_per_page FROM mushaf_layouts ORDER BY id');

console.log('\nMUSHAF LAYOUT');
if (!hasLayoutTables) {
  console.log('  --   this database predates the layout tables — rebuild it with');
  console.log('       `npm run data:build`.');
} else if (layouts.length === 0) {
  console.log('  --   none bundled — page numbers, page navigation and per-page');
  console.log('       bookmarks are all off. Download the layout in data/README.md.');
} else {
  check(
    'exactly one default layout',
    one<{ n: number }>('SELECT COUNT(*) n FROM mushaf_layouts WHERE is_default = 1').n,
    1
  );
  for (const layout of layouts) {
    // The declared page and line counts are the export's own; the point of
    // checking is that the lines actually written agree with them.
    check(
      `${layout.short_name} pages`,
      one<{ n: number }>('SELECT COUNT(DISTINCT page) n FROM mushaf_lines WHERE layout_id = ?', layout.id).n,
      layout.pages_count
    );
    check(
      `${layout.short_name} lines per page`,
      one<{ n: number }>(
        'SELECT MAX(c) n FROM (SELECT COUNT(*) c FROM mushaf_lines WHERE layout_id = ? GROUP BY page)',
        layout.id
      ).n,
      layout.lines_per_page
    );
    check(
      `${layout.short_name} line types`,
      one<{ n: number }>(
        `SELECT COUNT(*) n FROM mushaf_lines
          WHERE layout_id = ? AND line_type NOT IN ('ayah', 'surah_name', 'basmallah')`,
        layout.id
      ).n,
      0
    );
    // A word range that does not resolve to real words would render a blank
    // line on a page and be invisible until someone turned to it.
    check(
      `${layout.short_name} unresolved word ranges`,
      one<{ n: number }>(
        `SELECT COUNT(*) n FROM mushaf_lines l
          WHERE l.layout_id = ? AND l.line_type = 'ayah'
            AND (l.first_word_id IS NULL OR l.last_word_id IS NULL
                 OR NOT EXISTS (SELECT 1 FROM words w WHERE w.id = l.first_word_id)
                 OR NOT EXISTS (SELECT 1 FROM words w WHERE w.id = l.last_word_id))`,
        layout.id
      ).n,
      0
    );
    // Every ayah has to be on a page, or a reading position can land nowhere.
    check(
      `${layout.short_name} ayahs with a page`,
      one<{ n: number }>('SELECT COUNT(*) n FROM verse_pages WHERE layout_id = ?', layout.id).n,
      one<{ n: number }>('SELECT COUNT(*) n FROM verses').n
    );
    check(
      `${layout.short_name} pages run 1..n`,
      one<{ n: number }>('SELECT MAX(page) n FROM verse_pages WHERE layout_id = ?', layout.id).n,
      layout.pages_count
    );
    // Page numbers must not go backwards as the mushaf is read in order.
    check(
      `${layout.short_name} page order`,
      one<{ n: number }>(
        `SELECT COUNT(*) n FROM (
           SELECT page, LAG(page) OVER (ORDER BY verse_id) AS previous
             FROM verse_pages WHERE layout_id = ?
         ) WHERE previous IS NOT NULL AND page < previous`,
        layout.id
      ).n,
      0
    );
  }
}

// --- Recitations ------------------------------------------------------------
//
// Unlike a layout, a build with none of these is not a usable app with a
// feature switched off — it is an app with no audio at all, because there is
// nowhere else for a URL to come from since the API dependency went. So an
// empty catalogue is a FAIL here, not a skip.

const hasRecitationTables =
  one<{ n: number }>(
    "SELECT COUNT(*) n FROM sqlite_master WHERE type = 'table' AND name = 'recitations'"
  ).n === 1;

const recitations = !hasRecitationTables
  ? []
  : all<{
      id: number;
      key: string;
      name: string;
      url_template: string | null;
      surah_url_template: string | null;
    }>('SELECT id, key, name, url_template, surah_url_template FROM recitations ORDER BY id');

console.log('\nRECITATIONS');
if (!hasRecitationTables) {
  console.log('  --   this database predates the recitation tables — rebuild it with');
  console.log('       `npm run data:build`.');
} else {
  check('reciters bundled', recitations.length > 0, true, 'audio is dead without at least one');
  if (recitations.length > 0) {
    check(
      'exactly one default reciter',
      one<{ n: number }>('SELECT COUNT(*) n FROM recitations WHERE is_default = 1').n,
      1
    );
  }
  // One row per ayah of whatever corpus was built — 6,236 against real QUL
  // sources, fewer against the fixtures.
  const corpusAyahs = one<{ n: number }>('SELECT COUNT(*) n FROM verses').n;
  for (const recitation of recitations) {
    check(
      `${recitation.key} carries at least one recording`,
      recitation.url_template !== null || recitation.surah_url_template !== null,
      true,
      'a reciter with neither an ayah nor a surah template cannot be played'
    );

    // ---- the ayah-by-ayah recording, which the reader plays ---------------
    if (recitation.url_template === null) {
      console.log(`  --   ${recitation.key} has no ayah-by-ayah recording in this build`);
    } else {
    check(
      `${recitation.key} ayahs`,
      one<{ n: number }>('SELECT COUNT(*) n FROM ayah_recitations WHERE recitation_id = ?', recitation.id)
        .n,
      corpusAyahs
    );
    // Every ayah must resolve to a URL somehow — its own, or the template.
    check(
      `${recitation.key} ayahs with no URL`,
      recitation.url_template
        ? 0
        : one<{ n: number }>(
            'SELECT COUNT(*) n FROM ayah_recitations WHERE recitation_id = ? AND url IS NULL',
            recitation.id
          ).n,
      0
    );
    // A segment blob is 10 bytes per word, so a length that is not a multiple
    // of 10 means the packing and the unpacking disagree — which would show up
    // as a highlight drifting rather than as an error.
    check(
      `${recitation.key} malformed segment blobs`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM ayah_recitations WHERE recitation_id = ? AND LENGTH(segments) % 10 <> 0',
        recitation.id
      ).n,
      0
    );
    // Timings are useless if they point at words the corpus does not have. The
    // trailing ayah-number glyph is a word row with no segment, so segments per
    // ayah may be fewer than words — never more.
    check(
      `${recitation.key} ayahs with timings`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM ayah_recitations WHERE recitation_id = ? AND LENGTH(segments) > 0',
        recitation.id
      ).n,
      corpusAyahs
    );
    }

    // ---- the surah-by-surah recording, which Listen plays (§6.9) ----------
    //
    // A different take by the same reciter, so these are checked on their own
    // terms rather than against the ayah tables. Nothing here compares the two.
    if (recitation.surah_url_template === null) {
      console.log(`  --   ${recitation.key} has no surah-by-surah recording in this build`);
      continue;
    }

    const surahCount = one<{ n: number }>('SELECT COUNT(*) n FROM chapters').n;
    check(
      `${recitation.key} surah files`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM surah_recitations WHERE recitation_id = ?',
        recitation.id
      ).n,
      surahCount
    );
    check(
      `${recitation.key} surah ayah timings`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM surah_ayah_timings WHERE recitation_id = ?',
        recitation.id
      ).n,
      corpusAyahs
    );
    check(
      `${recitation.key} surah malformed segment blobs`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM surah_ayah_timings WHERE recitation_id = ? AND LENGTH(segments) % 10 <> 0',
        recitation.id
      ).n,
      0
    );
    // A window that runs backwards is incoherent on any reading, so this one is
    // absolute.
    check(
      `${recitation.key} surah windows running backwards`,
      one<{ n: number }>(
        'SELECT COUNT(*) n FROM surah_ayah_timings WHERE recitation_id = ? AND end_ms < start_ms',
        recitation.id
      ).n,
      0
    );
    // Consecutive windows overlapping is not. QUL's Sudais export has 8 across
    // 6,236 ayahs — seven of them by under three seconds, and 69:2 starting at
    // zero, which is plainly a slip in their data. The text verbatim rule means
    // the build copies it rather than smoothing it, so this is bounded instead
    // of zeroed: `ayahAt` resolves an overlap to the earlier ayah, which is
    // deterministic, and a scale beyond this would mean a real mismatch.
    atMost(
      `${recitation.key} surah windows overlapping`,
      one<{ n: number }>(
        `SELECT COUNT(*) n FROM (
           SELECT t.start_ms,
                  LAG(t.end_ms) OVER (PARTITION BY v.surah ORDER BY v.ayah) AS previous_end
             FROM surah_ayah_timings t
             JOIN verses v ON v.id = t.verse_id
            WHERE t.recitation_id = ?
         ) WHERE previous_end IS NOT NULL AND start_ms < previous_end`,
        recitation.id
      ).n,
      Math.ceil(corpusAyahs * 0.005),
      'more than half a percent means the timings and the audio are not the same recording'
    );
    // `surah_list.duration` is metadata QUL fills in separately, and where it
    // disagrees with its own timings it is the one that is wrong: the timings
    // are 118 monotonic windows and the duration is a single scalar. Sudais has
    // 7 of 114 surahs stating a length shorter than their last ayah's end, by 9
    // to 121 seconds -- Al-Mu'minun (23) is the worst, 1,114 s of timings in a
    // file it calls 993 s, and is the one to listen to on a device.
    //
    // So the timings are the authority and the player reads the real length off
    // the audio anyway. What this bounds is the *shape* of the disagreement: a
    // handful of hand-typed scalars is QUL being QUL, but most of an export
    // disagreeing would mean the timings and the audio are not the same
    // recording, which is the failure worth catching.
    atMost(
      `${recitation.key} surahs whose duration undercuts their timings`,
      one<{ n: number }>(
        `SELECT COUNT(*) n FROM (
           SELECT s.duration * 1000 AS file_ms, MAX(t.end_ms) AS last_end
             FROM surah_ayah_timings t
             JOIN verses v ON v.id = t.verse_id
             JOIN surah_recitations s
               ON s.recitation_id = t.recitation_id AND s.surah = v.surah
            WHERE t.recitation_id = ? AND s.duration IS NOT NULL
            GROUP BY v.surah
         ) WHERE last_end > file_ms + 2000`,
        recitation.id
      ).n,
      Math.ceil(surahCount * 0.15),
      'most of this export disagrees with itself: the timings are not for this audio'
    );
  }
}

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
