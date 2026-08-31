/**
 * Local FTS5 search over the corpus (spec §6.4).
 *
 * `verse_search` stores a **folded** copy of every ayah — one row per verse,
 * carrying the distinct folded spelling from each of the four scripts, plus the
 * bundled translations. The query has to be folded by the same code that built
 * the index or it silently matches nothing, which is why both sides import
 * `./fold`. That is also why nothing here is ever displayed: the index is a
 * lookup key, and display text always comes back out of `verse_texts`
 * (spec §1 rule 5).
 *
 * Unlike the reads in `queries.ts` this is asynchronous — not because anything
 * is remote (nothing is) but because of which thread does the work.
 * expo-sqlite's `*Async` methods run on a native background queue, so the JS
 * thread stays free while SQLite scans. That matters here and not for a surah
 * read, for two reasons:
 *
 * - This runs **per keystroke**, and the thread it would otherwise block is the
 *   one handling the keystroke, the caret and the results list.
 * - Its cost is bounded by what the user typed, not by the schema. A one-letter
 *   prefix matches most of the corpus, and `ORDER BY bm25` ranks every match
 *   before `LIMIT` applies — ~12 ms on desktop, so plausibly 25–50 ms on a
 *   phone. A surah read is bounded at 286 ayahs; this is not.
 *
 * `useVerseSearch` debounces on top, which is a separate saving: it stops ten
 * keystrokes from issuing ten queries. The two do different jobs.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { foldArabic, foldLatin } from './fold';
import { getVersesByIds, type ReadOptions } from './queries';
import type { VerseContent } from './types';

/** Which indexed column a query runs against. */
export type SearchField = 'arabic' | 'translation';

export interface SearchOptions extends ReadOptions {
  /** Defaults to `'auto'`: Arabic input searches the ayah text, anything else the translations. */
  field?: SearchField | 'auto';
  /** Hits per page. Default 20, capped at 200. */
  limit?: number;
  offset?: number;
}

export interface SearchResults {
  /** The folded terms that were actually matched — the basis for highlighting. */
  terms: string[];
  field: SearchField;
  hits: VerseContent[];
  /** Total matching ayahs, not the length of `hits`. */
  total: number;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;

/** Arabic, Arabic Supplement, Extended-A, and the presentation forms. */
const ARABIC_CHARACTER =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** Whether input should be read as Arabic — one Arabic letter is enough. */
export function isArabicQuery(input: string): boolean {
  return ARABIC_CHARACTER.test(input);
}

/**
 * Build an FTS5 MATCH expression.
 *
 * Every term is quoted, and any quote inside it doubled, so nothing a user types
 * can be read as FTS syntax — `AND`, `NEAR`, `*` and `^` included. The last term
 * gets a prefix wildcard because this runs while the user is still typing.
 */
export function matchExpression(field: SearchField, terms: readonly string[]): string {
  const quoted = terms.map((term, index) => {
    const escaped = `"${term.replace(/"/gu, '""')}"`;
    return index === terms.length - 1 ? `${escaped}*` : escaped;
  });
  return `${field} : (${quoted.join(' AND ')})`;
}

/**
 * Fold a raw query into the terms the index holds. Terms with no letter or
 * digit are dropped: a quoted run of pure punctuation tokenizes to nothing and
 * would match nothing, and an entirely empty expression is an FTS syntax error.
 */
function queryTerms(query: string, field: SearchField): string[] {
  const folded = field === 'arabic' ? foldArabic(query) : foldLatin(query);
  return folded.split(' ').filter((term) => WORD_CHARACTER.test(term));
}

export async function searchVerses(
  db: SQLiteDatabase,
  query: string,
  options: SearchOptions
): Promise<SearchResults> {
  const { field: requested = 'auto', limit = DEFAULT_LIMIT, offset = 0, ...readOptions } = options;
  const field: SearchField =
    requested === 'auto' ? (isArabicQuery(query) ? 'arabic' : 'translation') : requested;

  const terms = queryTerms(query, field);
  if (terms.length === 0) return { terms, field, hits: [], total: 0 };

  const match = matchExpression(field, terms);

  // bm25 is negative and more negative is better, so ascending is best-first.
  const ranked = await db.getAllAsync<{ rowid: number }>(
    `SELECT rowid FROM verse_search
      WHERE verse_search MATCH ?
      ORDER BY bm25(verse_search)
      LIMIT ? OFFSET ?`,
    [match, Math.min(limit, MAX_LIMIT), offset]
  );

  const counted = await db.getFirstAsync<{ total: number }>(
    'SELECT count(*) AS total FROM verse_search WHERE verse_search MATCH ?',
    match
  );

  // `verse_search.rowid` is `verses.id`. Reading the display text is a handful
  // of indexed lookups — cheap enough to stay on the synchronous path.
  const ids = ranked.map((row) => row.rowid);
  const contents = getVersesByIds(db, ids, readOptions);
  const byId = new Map(contents.map((content) => [content.verse.id, content]));

  return {
    terms,
    field,
    hits: ids.flatMap((id) => {
      const content = byId.get(id);
      return content ? [content] : [];
    }),
    total: counted?.total ?? 0,
  };
}
