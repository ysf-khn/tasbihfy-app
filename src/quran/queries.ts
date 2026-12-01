/**
 * Reads over the bundled corpus (spec §6.4).
 *
 * **These are synchronous**, and that is a thread decision, not a locality one:
 * expo-sqlite runs its `*Sync` methods inline on the JS thread and its `*Async`
 * methods on a native background queue. Everything here is local either way.
 *
 * Spec §9 asks that local content render synchronously and that skeletons
 * appear only where a download is genuinely pending — which is only possible if
 * a screen can pull its ayahs during render. Against the real 38.8 MB database:
 *
 * | Query                                         | Cost    |
 * | --------------------------------------------- | ------- |
 * | all 114 chapters                              | 0.15 ms |
 * | Al-Baqarah, 286 ayahs, text + transliteration | 1.3 ms  |
 * | Al-Baqarah, two translations                  | 1.3 ms  |
 * | every word of Al-Baqarah (~6,100)             | 8.6 ms  |
 *
 * **Those are desktop numbers** — `node:sqlite` against this same file, not a
 * phone. Same SQLite and same query plans, but expect 2–4x on device, so treat
 * the last row as 20–35 ms until someone profiles it on real hardware.
 *
 * Nothing here is anywhere near perceptible as a pause; the budget being spent
 * is the 16.7 ms frame. A one-off cost at mount is invisible. The same cost
 * inside a scroll is a dropped frame, which is why `getWords` takes a list of
 * verse ids rather than a surah: callers fetch the visible window. Search is the
 * other costly read and is asynchronous for a different reason — see
 * `search.ts`.
 *
 * Every function takes the database explicitly and returns plain data. The
 * React bindings are in `hooks.ts`.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { foldArabic, foldLatin } from './fold';
import {
  ARABIC_SCRIPTS,
  type ArabicScript,
  type Attribution,
  type BuildInfo,
  type Chapter,
  type DivisionEntry,
  type DivisionKind,
  type MushafLayout,
  type MushafLine,
  type MushafLineType,
  type MushafPage,
  type RecitedAyah,
  type RecitedWord,
  type Recitation,
  type RevelationPlace,
  type SajdahType,
  type SurahAudio,
  type SurahTrack,
  type TranslationSource,
  type Verse,
  type VerseContent,
  type VerseTranslation,
  type Word,
} from './types';

/** What a verse read needs to know beyond which verses to read. */
export interface ReadOptions {
  script: ArabicScript;
  /**
   * `translation_sources.id`s to include, in display order. Ids are assigned at
   * build time — persist `TranslationSource.key` and resolve it, never the id.
   */
  translations?: readonly number[];
}

// --- Row shapes and mapping -------------------------------------------------

type ChapterRow = {
  id: number;
  name_simple: string;
  name_complex: string | null;
  name_arabic: string;
  revelation_order: number | null;
  revelation_place: string | null;
  verses_count: number;
  bismillah_pre: number;
};

function toChapter(row: ChapterRow): Chapter {
  return {
    id: row.id,
    nameSimple: row.name_simple,
    nameComplex: row.name_complex,
    nameArabic: row.name_arabic,
    revelationOrder: row.revelation_order,
    revelationPlace: (row.revelation_place as RevelationPlace | null) ?? null,
    versesCount: row.verses_count,
    bismillahPre: row.bismillah_pre === 1,
  };
}

type VerseRow = {
  id: number;
  surah: number;
  ayah: number;
  verse_key: string;
  words_count: number | null;
  juz: number | null;
  hizb: number | null;
  rub: number | null;
  manzil: number | null;
  ruku: number | null;
  sajdah_type: string | null;
};

function toVerse(row: VerseRow): Verse {
  return {
    id: row.id,
    surah: row.surah,
    ayah: row.ayah,
    verseKey: row.verse_key,
    wordsCount: row.words_count ?? 0,
    juz: row.juz ?? 0,
    hizb: row.hizb ?? 0,
    rub: row.rub ?? 0,
    manzil: row.manzil ?? 0,
    ruku: row.ruku ?? 0,
    sajdah: (row.sajdah_type as SajdahType | null) ?? null,
  };
}

const VERSE_COLUMNS =
  'v.id, v.surah, v.ayah, v.verse_key, v.words_count, v.juz, v.hizb, v.rub, v.manzil, v.ruku, v.sajdah_type';

/**
 * A `WHERE` fragment over `verses v`, reused by the verse read and the
 * translation read so both describe the same set without materialising a list
 * of ids in between.
 */
type Selection = { where: string; params: (string | number)[] };

function placeholders(count: number): string {
  return new Array(count).fill('?').join(', ');
}

// --- Chapters ---------------------------------------------------------------

export function getChapters(db: SQLiteDatabase): Chapter[] {
  return db.getAllSync<ChapterRow>('SELECT * FROM chapters ORDER BY id').map(toChapter);
}

export function getChapter(db: SQLiteDatabase, surah: number): Chapter | null {
  const row = db.getFirstSync<ChapterRow>('SELECT * FROM chapters WHERE id = ?', surah);
  return row ? toChapter(row) : null;
}

/** Latin names compare without punctuation, so "fatiha" reaches Al-Fātiĥah. */
function foldChapterName(name: string): string {
  return foldLatin(name).replace(/[^a-z0-9 ]/gu, '');
}

/**
 * The surah index's search field (spec §6.4). Matching runs in JS over 114 rows
 * rather than in SQL so the query can be folded the same way search folds —
 * "fatiha" finds Al-Fātiĥah and الفاتحه finds الفاتحة.
 */
export function findChapters(db: SQLiteDatabase, query: string): Chapter[] {
  const chapters = getChapters(db);
  const trimmed = query.trim();
  if (!trimmed) return chapters;

  const number = Number(trimmed);
  if (Number.isInteger(number) && number >= 1 && number <= 114) {
    const exact = chapters.find((chapter) => chapter.id === number);
    if (exact) return [exact];
  }

  const latin = foldChapterName(trimmed);
  const arabic = foldArabic(trimmed);

  return chapters.filter((chapter) => {
    if (arabic && foldArabic(chapter.nameArabic).includes(arabic)) return true;
    if (!latin) return false;
    return [chapter.nameSimple, chapter.nameComplex ?? ''].some((name) =>
      foldChapterName(name).includes(latin)
    );
  });
}

// --- Verses -----------------------------------------------------------------

function readVerses(
  db: SQLiteDatabase,
  selection: Selection,
  { script, translations = [] }: ReadOptions
): VerseContent[] {
  const rows = db.getAllSync<VerseRow & { text: string; transliteration: string | null }>(
    `SELECT ${VERSE_COLUMNS}, vt.text AS text, tl.text AS transliteration
       FROM verses v
       JOIN verse_texts vt ON vt.verse_id = v.id AND vt.script = ?
       LEFT JOIN verse_transliterations tl ON tl.verse_id = v.id
      WHERE ${selection.where}
      ORDER BY v.id`,
    [script, ...selection.params]
  );

  const byVerse = new Map<number, VerseTranslation[]>();
  if (translations.length > 0) {
    const translationRows = db.getAllSync<{
      verse_id: number;
      source_id: number;
      text: string;
    }>(
      `SELECT t.verse_id, t.source_id, t.text
         FROM translations t
         JOIN verses v ON v.id = t.verse_id
        WHERE ${selection.where} AND t.source_id IN (${placeholders(translations.length)})`,
      [...selection.params, ...translations]
    );
    for (const row of translationRows) {
      const list = byVerse.get(row.verse_id) ?? [];
      list.push({ sourceId: row.source_id, text: row.text });
      byVerse.set(row.verse_id, list);
    }
  }

  return rows.map((row) => ({
    verse: toVerse(row),
    text: row.text,
    transliteration: row.transliteration,
    // Ordered as the caller asked, not as SQLite returned them: stacked
    // translations have to keep the reader's chosen order.
    translations: translations.flatMap((sourceId) => {
      const found = byVerse.get(row.id)?.find((entry) => entry.sourceId === sourceId);
      return found ? [found] : [];
    }),
  }));
}

/** A whole surah, or a slice of one. Ayah bounds are inclusive. */
export function getSurah(
  db: SQLiteDatabase,
  surah: number,
  options: ReadOptions,
  range?: { fromAyah?: number; toAyah?: number }
): VerseContent[] {
  const selection: Selection = { where: 'v.surah = ?', params: [surah] };
  if (range?.fromAyah !== undefined) {
    selection.where += ' AND v.ayah >= ?';
    selection.params.push(range.fromAyah);
  }
  if (range?.toAyah !== undefined) {
    selection.where += ' AND v.ayah <= ?';
    selection.params.push(range.toAyah);
  }
  return readVerses(db, selection, options);
}

/** One juz, in mushaf order — it crosses surah boundaries. */
export function getJuz(db: SQLiteDatabase, juz: number, options: ReadOptions): VerseContent[] {
  return readVerses(db, { where: 'v.juz = ?', params: [juz] }, options);
}

export function getHizb(db: SQLiteDatabase, hizb: number, options: ReadOptions): VerseContent[] {
  return readVerses(db, { where: 'v.hizb = ?', params: [hizb] }, options);
}

/** A single ayah, by `'2:255'` or by verse id. */
export function getVerse(
  db: SQLiteDatabase,
  reference: string | number,
  options: ReadOptions
): VerseContent | null {
  const selection: Selection =
    typeof reference === 'number'
      ? { where: 'v.id = ?', params: [reference] }
      : { where: 'v.verse_key = ?', params: [reference] };
  return readVerses(db, selection, options)[0] ?? null;
}

/** Arbitrary ayahs — bookmarks, a share card, a page of search hits. */
export function getVersesByIds(
  db: SQLiteDatabase,
  verseIds: readonly number[],
  options: ReadOptions
): VerseContent[] {
  if (verseIds.length === 0) return [];
  return readVerses(
    db,
    { where: `v.id IN (${placeholders(verseIds.length)})`, params: [...verseIds] },
    options
  );
}

// --- Words ------------------------------------------------------------------

type WordRow = {
  id: number;
  verse_id: number;
  position: number;
  location: string;
  text: string;
  translation: string | null;
  transliteration: string | null;
  words_count: number | null;
};

/**
 * Words for the given ayahs, grouped by verse id and ordered by position.
 *
 * Takes verse ids rather than a surah because the cost scales with the words
 * read: a screenful is well under a millisecond, all of Al-Baqarah is 8.6 ms.
 * Fetch the window being rendered.
 */
export function getWords(
  db: SQLiteDatabase,
  verseIds: readonly number[],
  script: ArabicScript
): Map<number, Word[]> {
  const grouped = new Map<number, Word[]>();
  if (verseIds.length === 0) return grouped;

  // Chunked to stay clear of SQLite's bound-parameter limit, 999 on older
  // builds.
  for (let start = 0; start < verseIds.length; start += 400) {
    const chunk = verseIds.slice(start, start + 400);
    const rows = db.getAllSync<WordRow>(
      `SELECT w.id, w.verse_id, w.position, w.location, wt.text,
              g.translation, g.transliteration, v.words_count
         FROM words w
         JOIN verses v ON v.id = w.verse_id
         JOIN word_texts wt ON wt.word_id = w.id AND wt.script = ?
         LEFT JOIN word_glosses g ON g.word_id = w.id
        WHERE w.verse_id IN (${placeholders(chunk.length)})
        ORDER BY w.verse_id, w.position`,
      [script, ...chunk]
    );

    for (const row of rows) {
      const list = grouped.get(row.verse_id) ?? [];
      list.push({
        id: row.id,
        verseId: row.verse_id,
        position: row.position,
        location: row.location,
        text: row.text,
        translation: row.translation,
        transliteration: row.transliteration,
        // `words_count` excludes the trailing ayah-number glyph, so anything
        // past it is that glyph.
        isEndOfAyah: row.position > (row.words_count ?? row.position),
      });
      grouped.set(row.verse_id, list);
    }
  }

  return grouped;
}

// --- Navigation -------------------------------------------------------------

/** Whitelist — the only values ever interpolated into the division query. */
const DIVISION_COLUMNS: Record<DivisionKind, string> = {
  juz: 'juz',
  hizb: 'hizb',
  rub: 'rub',
  manzil: 'manzil',
  ruku: 'ruku',
};

/**
 * Where each division starts, for the jump drawer (spec §6.4): 30 juz, 60 hizb,
 * 240 rub, 7 manzil, 558 ruku.
 */
export function getDivisionIndex(db: SQLiteDatabase, kind: DivisionKind): DivisionEntry[] {
  const column = DIVISION_COLUMNS[kind];

  const rows = db.getAllSync<{
    id: number;
    number: number;
    verse_key: string;
    surah: number;
    ayah: number;
    name_simple: string;
    name_arabic: string;
  }>(
    `SELECT v.id, v.${column} AS number, v.verse_key, v.surah, v.ayah,
            c.name_simple, c.name_arabic
       FROM verses v
       JOIN chapters c ON c.id = v.surah
      WHERE v.id IN (SELECT MIN(id) FROM verses GROUP BY ${column})
      ORDER BY number`
  );

  return rows.map((row) => ({
    kind,
    number: row.number,
    verseId: row.id,
    verseKey: row.verse_key,
    surah: row.surah,
    ayah: row.ayah,
    surahName: row.name_simple,
    surahNameArabic: row.name_arabic,
  }));
}

export type QuranReference =
  | { kind: 'verse'; verse: Verse }
  | { kind: 'chapter'; chapter: Chapter };

const VERSE_REFERENCE = /^(\d{1,3})\s*[:.\-/\s]\s*(\d{1,3})$/u;
const CHAPTER_REFERENCE = /^(\d{1,3})$/u;

/**
 * The "go to ayah" quick input (spec §6.4). Accepts `2:255`, `2 255`, `2.255`
 * and a bare surah number, and returns null unless the reference actually
 * exists — `2:300` is not an ayah.
 */
export function resolveReference(db: SQLiteDatabase, input: string): QuranReference | null {
  const trimmed = input.trim();

  const verseMatch = VERSE_REFERENCE.exec(trimmed);
  if (verseMatch) {
    const row = db.getFirstSync<VerseRow>(
      `SELECT ${VERSE_COLUMNS} FROM verses v WHERE v.verse_key = ?`,
      `${Number(verseMatch[1])}:${Number(verseMatch[2])}`
    );
    return row ? { kind: 'verse', verse: toVerse(row) } : null;
  }

  const chapterMatch = CHAPTER_REFERENCE.exec(trimmed);
  if (chapterMatch) {
    const chapter = getChapter(db, Number(chapterMatch[1]));
    return chapter ? { kind: 'chapter', chapter } : null;
  }

  return null;
}

// --- Mushaf page layout (spec §6.11, stage 1) -------------------------------
//
// Every read here returns nothing when no layout is bundled, rather than
// throwing: stage 1 is one downloaded file, and a build without it is a working
// app with the page features switched off. Callers branch on `getLayouts()`
// being empty once, high up, and the reader hides its page controls.

type LayoutRow = {
  id: number;
  key: string;
  slug: string;
  name: string;
  short_name: string;
  pages_count: number;
  lines_per_page: number;
  font_name: string | null;
  qul_url: string;
  is_default: number;
};

function toLayout(row: LayoutRow): MushafLayout {
  return {
    id: row.id,
    key: row.key,
    slug: row.slug,
    name: row.name,
    shortName: row.short_name,
    pagesCount: row.pages_count,
    linesPerPage: row.lines_per_page,
    fontName: row.font_name,
    qulUrl: row.qul_url,
    isDefault: row.is_default === 1,
  };
}

export function getLayouts(db: SQLiteDatabase): MushafLayout[] {
  return db
    .getAllSync<LayoutRow>('SELECT * FROM mushaf_layouts ORDER BY is_default DESC, id')
    .map(toLayout);
}

/** The layout a stored key names, or the default, or nothing at all. */
export function getLayout(db: SQLiteDatabase, key?: string | null): MushafLayout | null {
  const layouts = getLayouts(db);
  if (layouts.length === 0) return null;
  return (
    (key ? layouts.find((layout) => layout.key === key) : undefined) ??
    layouts.find((layout) => layout.isDefault) ??
    layouts[0]
  );
}

/**
 * Which page an ayah starts on, in the given layout.
 *
 * Derived at build time rather than read time, and derived from the verse's
 * **first** word — an ayah that spans a page break belongs to the page it
 * starts on, which is what a stable reading position requires.
 */
export function getVersePage(
  db: SQLiteDatabase,
  layoutId: number,
  verseId: number
): number | null {
  const row = db.getFirstSync<{ page: number }>(
    'SELECT page FROM verse_pages WHERE layout_id = ? AND verse_id = ?',
    [layoutId, verseId]
  );
  return row?.page ?? null;
}

/** Page numbers for a set of ayahs at once — the reader header while scrolling. */
export function getVersePages(
  db: SQLiteDatabase,
  layoutId: number,
  verseIds: readonly number[]
): Map<number, number> {
  const pages = new Map<number, number>();
  if (verseIds.length === 0) return pages;

  for (let start = 0; start < verseIds.length; start += 400) {
    const chunk = verseIds.slice(start, start + 400);
    const rows = db.getAllSync<{ verse_id: number; page: number }>(
      `SELECT verse_id, page FROM verse_pages
        WHERE layout_id = ? AND verse_id IN (${placeholders(chunk.length)})`,
      [layoutId, ...chunk]
    );
    for (const row of rows) pages.set(row.verse_id, row.page);
  }
  return pages;
}

/** The first ayah of a page — where "go to page 47" lands. */
export function getPageFirstVerse(
  db: SQLiteDatabase,
  layoutId: number,
  page: number
): Verse | null {
  const row = db.getFirstSync<VerseRow>(
    `SELECT ${VERSE_COLUMNS} FROM verses v
       JOIN verse_pages p ON p.verse_id = v.id AND p.layout_id = ?
      WHERE p.page = ?
      ORDER BY v.id
      LIMIT 1`,
    [layoutId, page]
  );
  return row ? toVerse(row) : null;
}

/**
 * One page: its lines, and the ayahs they cover.
 *
 * The verse list is not the same as the lines' word ranges resolved one by one
 * — an ayah continued from the previous page appears on this page's first line
 * without starting here, and the reader still has to render it. So the range is
 * taken from the first and last word on the page and widened to whole ayahs.
 */
export function getMushafPage(
  db: SQLiteDatabase,
  layoutId: number,
  page: number
): MushafPage | null {
  const lineRows = db.getAllSync<{
    page: number;
    line: number;
    line_type: string;
    is_centered: number;
    first_word_id: number | null;
    last_word_id: number | null;
    surah: number | null;
  }>(
    `SELECT page, line, line_type, is_centered, first_word_id, last_word_id, surah
       FROM mushaf_lines
      WHERE layout_id = ? AND page = ?
      ORDER BY line`,
    [layoutId, page]
  );
  if (lineRows.length === 0) return null;

  const lines: MushafLine[] = lineRows.map((row) => ({
    page: row.page,
    line: row.line,
    type: row.line_type as MushafLineType,
    isCentered: row.is_centered === 1,
    firstWordId: row.first_word_id,
    lastWordId: row.last_word_id,
    surah: row.surah,
  }));

  const wordIds = lines.flatMap((line) =>
    line.firstWordId !== null && line.lastWordId !== null
      ? [line.firstWordId, line.lastWordId]
      : []
  );

  let verses: { id: number; surah: number; juz: number; hizb: number }[] = [];
  if (wordIds.length > 0) {
    verses = db.getAllSync<{ id: number; surah: number; juz: number; hizb: number }>(
      `SELECT DISTINCT v.id, v.surah, v.juz, v.hizb
         FROM words w
         JOIN verses v ON v.id = w.verse_id
        WHERE w.id BETWEEN ? AND ?
        ORDER BY v.id`,
      [Math.min(...wordIds), Math.max(...wordIds)]
    );
  }

  return {
    layoutId,
    page,
    lines,
    verseIds: verses.map((verse) => verse.id),
    juz: verses[0]?.juz ?? 0,
    hizb: verses[0]?.hizb ?? 0,
    // Ordered as the page reads, not as a Set iterates.
    surahs: verses.reduce<number[]>((list, verse) => {
      if (list[list.length - 1] !== verse.surah) list.push(verse.surah);
      return list;
    }, []),
  };
}

/**
 * The words of one ayah line, in order — what a page line actually draws.
 *
 * Stage 1 draws Unicode words from `word_texts`; stage 2 swaps in the page's own
 * glyph font over the same word ids (§6.11). Callers pass a `Map` from
 * `getWords` where they already have one, so a page costs a single word read.
 */
export function getLineWords(
  db: SQLiteDatabase,
  line: MushafLine,
  script: ArabicScript
): Word[] {
  if (line.firstWordId === null || line.lastWordId === null) return [];
  return db
    .getAllSync<WordRow>(
      `SELECT w.id, w.verse_id, w.position, w.location, wt.text,
              g.translation, g.transliteration, v.words_count
         FROM words w
         JOIN verses v ON v.id = w.verse_id
         JOIN word_texts wt ON wt.word_id = w.id AND wt.script = ?
         LEFT JOIN word_glosses g ON g.word_id = w.id
        WHERE w.id BETWEEN ? AND ?
        ORDER BY w.id`,
      [script, line.firstWordId, line.lastWordId]
    )
    .map((row) => ({
      id: row.id,
      verseId: row.verse_id,
      position: row.position,
      location: row.location,
      text: row.text,
      translation: row.translation,
      transliteration: row.transliteration,
      isEndOfAyah: row.position > (row.words_count ?? row.position),
    }));
}

// --- Catalogue --------------------------------------------------------------

export function getTranslationSources(db: SQLiteDatabase): TranslationSource[] {
  return db
    .getAllSync<{
      id: number;
      key: string;
      slug: string;
      name: string;
      language: string;
      direction: string;
      qul_url: string;
    }>('SELECT * FROM translation_sources ORDER BY id')
    .map((row) => ({
      id: row.id,
      key: row.key,
      slug: row.slug,
      name: row.name,
      language: row.language,
      direction: row.direction === 'rtl' ? 'rtl' : 'ltr',
      qulUrl: row.qul_url,
    }));
}

// --- Recitations (spec §4.3, §6.4) ------------------------------------------
//
// The audio layer used to fetch this from a third-party API, one manifest per
// surah, cached to a file. It is bundled now, which is why playback no longer
// has a network dependency the rest of the reader does not have. Everything
// here returns nothing when no reciter is bundled, exactly as the layout reads
// do — `src/audio/reciters.ts` branches on that once, high up.

type RecitationRow = {
  id: number;
  key: string;
  name: string;
  name_arabic: string;
  style: string;
  url_template: string | null;
  surah_url_template: string | null;
  qul_url: string | null;
  qul_surah_url: string | null;
  is_default: number;
};

export function getRecitations(db: SQLiteDatabase): Recitation[] {
  return db
    .getAllSync<RecitationRow>('SELECT * FROM recitations ORDER BY is_default DESC, id')
    .map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      nameArabic: row.name_arabic,
      style: row.style === 'mujawwad' ? 'mujawwad' : 'murattal',
      qulUrl: row.qul_url ?? row.qul_surah_url,
      // Which recordings this build carries. Derived from the templates rather
      // than from a count, so it costs nothing: a reciter with no template for
      // a mode has no playable rows in it either.
      hasAyahAudio: row.url_template !== null,
      hasSurahAudio: row.surah_url_template !== null,
      isDefault: row.is_default === 1,
    }));
}

/** The reciter a stored key names, or the default, or nothing at all. */
export function getRecitation(db: SQLiteDatabase, key: string | undefined): Recitation | null {
  const all = getRecitations(db);
  if (all.length === 0) return null;
  return (
    (key ? all.find((recitation) => recitation.key === key) : undefined) ??
    all.find((recitation) => recitation.isDefault) ??
    all[0]
  );
}

/** `1:1` -> `001001`, the key the ayah-file CDNs name their files by. */
function audioKey(surah: number, ayah: number): string {
  return `${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}`;
}

/** `2` -> `002`, the key the surah-file CDNs name their files by. */
function surahKey(surah: number): string {
  return String(surah).padStart(3, '0');
}

/**
 * 10 bytes per segment, little-endian: u16 position, u32 start, u32 end.
 *
 * The blob is read straight out of SQLite and walked once. A trailing partial
 * record is ignored rather than throwing — a truncated blob should cost the
 * highlight, not the recitation.
 */
function unpackSegments(blob: Uint8Array | null): RecitedWord[] {
  if (!blob || blob.byteLength < 10) return [];
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const words: RecitedWord[] = [];
  for (let offset = 0; offset + 10 <= blob.byteLength; offset += 10) {
    words.push({
      position: view.getUint16(offset, true),
      startMs: view.getUint32(offset + 2, true),
      endMs: view.getUint32(offset + 6, true),
    });
  }
  return words;
}

/**
 * One surah of one reciter, ayah by ayah.
 *
 * A whole surah at once rather than an ayah at a time because the player wants
 * the next ayah's URL before the current one ends, and Al-Baqarah is 286 rows
 * of a WITHOUT ROWID table on its primary key — one seek and a scan.
 */
export function getSurahRecitation(
  db: SQLiteDatabase,
  recitationId: number,
  surah: number
): RecitedAyah[] {
  const template = db.getFirstSync<{ url_template: string | null }>(
    'SELECT url_template FROM recitations WHERE id = ?',
    [recitationId]
  );
  if (!template) return [];

  const rows = db.getAllSync<{
    verse_id: number;
    surah: number;
    ayah: number;
    url: string | null;
    duration: number | null;
    segments: Uint8Array | null;
  }>(
    `SELECT a.verse_id, v.surah, v.ayah, a.url, a.duration, a.segments
       FROM ayah_recitations a
       JOIN verses v ON v.id = a.verse_id
      WHERE a.recitation_id = ? AND v.surah = ?
      ORDER BY v.ayah`,
    [recitationId, surah]
  );

  return rows.flatMap((row) => {
    const url =
      row.url ?? template.url_template?.replace('{key}', audioKey(row.surah, row.ayah)) ?? null;
    // A row with neither an explicit URL nor a template is not playable, and
    // dropping it here is what lets the player treat "missing" as one case.
    if (!url) return [];
    return [
      {
        verseId: row.verse_id,
        surah: row.surah,
        ayah: row.ayah,
        url,
        durationSeconds: row.duration,
        words: unpackSegments(row.segments),
      },
    ];
  });
}

/**
 * One surah of one reciter's **surah-by-surah** recording (spec §6.9).
 *
 * One file and one list of windows into it, which is the shape Listen needs:
 * the player loads a single URL and seeks, instead of queuing 286 of them.
 * Returns null when this reciter has no surah recording in this build — which
 * is a real answer the caller has to handle, not an error, because a reciter
 * can be published one way and not the other.
 *
 * Synchronous and one seek per table, like every other read here (§9).
 */
export function getSurahAudio(
  db: SQLiteDatabase,
  recitationId: number,
  surah: number
): SurahAudio | null {
  const reciter = db.getFirstSync<{ surah_url_template: string | null }>(
    'SELECT surah_url_template FROM recitations WHERE id = ?',
    [recitationId]
  );
  if (!reciter) return null;

  const file = db.getFirstSync<{ url: string | null; duration: number | null }>(
    'SELECT url, duration FROM surah_recitations WHERE recitation_id = ? AND surah = ?',
    [recitationId, surah]
  );
  if (!file) return null;

  const url = file.url ?? reciter.surah_url_template?.replace('{surah}', surahKey(surah)) ?? null;
  if (!url) return null;

  const rows = db.getAllSync<{
    verse_id: number;
    ayah: number;
    start_ms: number;
    end_ms: number;
    segments: Uint8Array | null;
  }>(
    `SELECT t.verse_id, v.ayah, t.start_ms, t.end_ms, t.segments
       FROM surah_ayah_timings t
       JOIN verses v ON v.id = t.verse_id
      WHERE t.recitation_id = ? AND v.surah = ?
      ORDER BY v.ayah`,
    [recitationId, surah]
  );

  return {
    surah,
    url,
    durationSeconds: file.duration,
    ayahs: rows.map((row) => ({
      verseId: row.verse_id,
      ayah: row.ayah,
      startMs: row.start_ms,
      endMs: row.end_ms,
      words: unpackSegments(row.segments),
    })),
  };
}


/** Per-resource credit for the credits screen the licences require (spec §4.1). */
/**
 * Every surah this reciter has a gapless recording of, for Listen's track list
 * (spec §6.9).
 *
 * Returns the surah numbers and QUL's stated durations, not the windows — a
 * track list needs 114 rows, and loading every ayah's timings to draw them
 * would be 6,236 blobs for a screen that shows none of them. `getSurahAudio`
 * is the per-surah read, made when one is played.
 *
 * The duration is QUL's and is **approximate**: 7 of Sudais's 114 surahs state
 * a length shorter than their own last ayah's end. Fine for "about 18 min" in a
 * list; not fine for a scrubber, which uses the player's own figure.
 */
export function getSurahTracks(db: SQLiteDatabase, recitationId: number): SurahTrack[] {
  return db
    .getAllSync<{ surah: number; duration: number | null }>(
      'SELECT surah, duration FROM surah_recitations WHERE recitation_id = ? ORDER BY surah',
      [recitationId]
    )
    .map((row) => ({ surah: row.surah, durationSeconds: row.duration }));
}

/**
 * Every ayah in an inclusive range, as a playable queue (spec §6.9).
 *
 * This is where §4.4's collections meet the corpus. A collection item is stored
 * as two verse *keys* — §6.11's rule, and the only form the user database can
 * seed without a corpus connection — and the corpus orders by verse id, so the
 * two ends are resolved here and the span between them read in one scan. A
 * range may cross surahs: Juz 'Amma is 78:1 to 114:6, which is one range and
 * 564 ayahs.
 *
 * Returns nothing when either end names an ayah that does not exist, rather
 * than clamping. A range that has drifted out of the corpus is a bug to see,
 * not a shorter playlist to wonder about.
 */
export function getVerseRange(
  db: SQLiteDatabase,
  first: { surah: number; ayah: number },
  last: { surah: number; ayah: number }
): { verseId: number; surah: number; ayah: number }[] {
  const bound = (at: { surah: number; ayah: number }) =>
    db.getFirstSync<{ id: number }>('SELECT id FROM verses WHERE surah = ? AND ayah = ?', [
      at.surah,
      at.ayah,
    ])?.id ?? null;

  const from = bound(first);
  const to = bound(last);
  if (from === null || to === null || to < from) return [];

  return db
    .getAllSync<{ id: number; surah: number; ayah: number }>(
      'SELECT id, surah, ayah FROM verses WHERE id BETWEEN ? AND ? ORDER BY id',
      [from, to]
    )
    .map((row) => ({ verseId: row.id, surah: row.surah, ayah: row.ayah }));
}

export function getAttributions(db: SQLiteDatabase): Attribution[] {
  return db.getAllSync<Attribution>('SELECT key, label, url FROM attributions ORDER BY key');
}

export function getBuildInfo(db: SQLiteDatabase): BuildInfo {
  const rows = db.getAllSync<{ key: string; value: string }>('SELECT key, value FROM build_meta');
  const meta = new Map(rows.map((row) => [row.key, row.value]));

  const scriptList = (value: string | undefined): ArabicScript[] =>
    (value ?? '')
      .split(',')
      .filter((name): name is ArabicScript => ARABIC_SCRIPTS.includes(name as ArabicScript));

  return {
    schemaVersion: Number(meta.get('schema_version') ?? 0),
    builtAt: meta.get('built_at') ?? '',
    scripts: scriptList(meta.get('scripts')),
    searchScripts: scriptList(meta.get('search_scripts')),
    layouts: (meta.get('layouts') ?? '').split(',').filter(Boolean),
    sourceCount: Number(meta.get('source_count') ?? 0),
  };
}
