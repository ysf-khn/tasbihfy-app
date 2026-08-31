/**
 * React bindings over `queries.ts` and `search.ts`.
 *
 * The reads are synchronous (see the budget table in `queries.ts`), so these
 * hooks are `useMemo` over a direct call — no loading state, no effect, no
 * skeleton. A screen mounts with its ayahs already in hand, which is what
 * spec §9 asks for.
 *
 * Search is the exception: it is asynchronous and debounced, so
 * `useVerseSearch` does carry a pending flag.
 *
 * Array arguments (`translations`, `verseIds`) are dependencies by identity.
 * Pass a stable array — one from `useReadingSettings`, or your own `useMemo` —
 * or the query re-runs on every render.
 */

import { useEffect, useMemo, useState } from 'react';

import { useQuranDb } from './db';
import {
  findChapters,
  getAttributions,
  getBuildInfo,
  getChapter,
  getChapters,
  getDivisionIndex,
  getHizb,
  getJuz,
  getLineWords,
  getMushafPage,
  getPageFirstVerse,
  getSurah,
  getTranslationSources,
  getVerse,
  getVersePage,
  getVersePages,
  getVersesByIds,
  getWords,
  type ReadOptions,
} from './queries';
import { searchVerses, type SearchOptions, type SearchResults } from './search';
import type {
  ArabicScript,
  Attribution,
  BuildInfo,
  Chapter,
  DivisionEntry,
  DivisionKind,
  MushafLine,
  MushafPage,
  TranslationSource,
  Verse,
  VerseContent,
  Word,
} from './types';

/** How long typing has to pause before a search runs. */
export const SEARCH_DEBOUNCE_MS = 200;

export function useChapters(): Chapter[] {
  const db = useQuranDb();
  return useMemo(() => getChapters(db), [db]);
}

export function useChapter(surah: number): Chapter | null {
  const db = useQuranDb();
  return useMemo(() => getChapter(db, surah), [db, surah]);
}

/** The surah index's search field. Returns every chapter for an empty query. */
export function useChapterSearch(query: string): Chapter[] {
  const db = useQuranDb();
  return useMemo(() => findChapters(db, query), [db, query]);
}

export function useSurah(
  surah: number,
  options: ReadOptions,
  range?: { fromAyah?: number; toAyah?: number }
): VerseContent[] {
  const db = useQuranDb();
  const { script, translations } = options;
  const fromAyah = range?.fromAyah;
  const toAyah = range?.toAyah;
  return useMemo(
    () => getSurah(db, surah, { script, translations }, { fromAyah, toAyah }),
    [db, surah, script, translations, fromAyah, toAyah]
  );
}

export function useJuz(juz: number, options: ReadOptions): VerseContent[] {
  const db = useQuranDb();
  const { script, translations } = options;
  return useMemo(() => getJuz(db, juz, { script, translations }), [db, juz, script, translations]);
}

export function useHizb(hizb: number, options: ReadOptions): VerseContent[] {
  const db = useQuranDb();
  const { script, translations } = options;
  return useMemo(
    () => getHizb(db, hizb, { script, translations }),
    [db, hizb, script, translations]
  );
}

export function useVerse(reference: string | number, options: ReadOptions): VerseContent | null {
  const db = useQuranDb();
  const { script, translations } = options;
  return useMemo(
    () => getVerse(db, reference, { script, translations }),
    [db, reference, script, translations]
  );
}

export function useVersesByIds(
  verseIds: readonly number[],
  options: ReadOptions
): VerseContent[] {
  const db = useQuranDb();
  const { script, translations } = options;
  return useMemo(
    () => getVersesByIds(db, verseIds, { script, translations }),
    [db, verseIds, script, translations]
  );
}

/** Words for the ayahs currently on screen — pass the visible window, not a surah. */
export function useWords(
  verseIds: readonly number[],
  script: ArabicScript
): Map<number, Word[]> {
  const db = useQuranDb();
  return useMemo(() => getWords(db, verseIds, script), [db, verseIds, script]);
}

export function useDivisionIndex(kind: DivisionKind): DivisionEntry[] {
  const db = useQuranDb();
  return useMemo(() => getDivisionIndex(db, kind), [db, kind]);
}

// --- Mushaf page layout (spec §6.11, stage 1) -------------------------------

/** Which page an ayah starts on. Null with no layout bundled, or no such ayah. */
export function useVersePage(layoutId: number | null, verseId: number | null): number | null {
  const db = useQuranDb();
  return useMemo(
    () => (layoutId === null || verseId === null ? null : getVersePage(db, layoutId, verseId)),
    [db, layoutId, verseId]
  );
}

/** Pages for a window of ayahs — what the reader header tracks while scrolling. */
export function useVersePages(
  layoutId: number | null,
  verseIds: readonly number[]
): Map<number, number> {
  const db = useQuranDb();
  return useMemo(
    () => (layoutId === null ? new Map<number, number>() : getVersePages(db, layoutId, verseIds)),
    [db, layoutId, verseIds]
  );
}

export function useMushafPage(layoutId: number | null, page: number): MushafPage | null {
  const db = useQuranDb();
  return useMemo(
    () => (layoutId === null ? null : getMushafPage(db, layoutId, page)),
    [db, layoutId, page]
  );
}

/** Where "go to page 47" lands. */
export function usePageFirstVerse(layoutId: number | null, page: number): Verse | null {
  const db = useQuranDb();
  return useMemo(
    () => (layoutId === null ? null : getPageFirstVerse(db, layoutId, page)),
    [db, layoutId, page]
  );
}

/**
 * The words of every ayah line on a page, keyed by line number.
 *
 * One read per line rather than one per page, because a line is the unit the
 * page draws and the ranges do not overlap. A page is fifteen of them at most.
 */
export function usePageLineWords(
  lines: readonly MushafLine[],
  script: ArabicScript
): Map<number, Word[]> {
  const db = useQuranDb();
  return useMemo(() => {
    const byLine = new Map<number, Word[]>();
    for (const line of lines) {
      if (line.type !== 'ayah') continue;
      byLine.set(line.line, getLineWords(db, line, script));
    }
    return byLine;
  }, [db, lines, script]);
}

export function useTranslationSources(): TranslationSource[] {
  const db = useQuranDb();
  return useMemo(() => getTranslationSources(db), [db]);
}

export function useAttributions(): Attribution[] {
  const db = useQuranDb();
  return useMemo(() => getAttributions(db), [db]);
}

export function useBuildInfo(): BuildInfo {
  const db = useQuranDb();
  return useMemo(() => getBuildInfo(db), [db]);
}

export interface VerseSearchState {
  results: SearchResults | null;
  /** True from the first keystroke until results for that query land. */
  isSearching: boolean;
  error: Error | null;
}

/** The last search that finished, and the inputs that produced it. */
type CompletedSearch = { token: string; results: SearchResults | null; error: Error | null };

const NOTHING_SEARCHED: CompletedSearch = { token: '', results: null, error: null };

/**
 * Debounced FTS search.
 *
 * Only the async completion writes state — pending and idle are derived by
 * comparing the query on screen with the one that produced the last results, so
 * typing never triggers a render just to raise a flag. The previous hits stay
 * visible while the next query runs, which reads as a list settling rather than
 * a list blinking out.
 */
export function useVerseSearch(
  query: string,
  options: SearchOptions & { debounceMs?: number }
): VerseSearchState {
  const db = useQuranDb();
  const {
    script,
    translations,
    field,
    limit,
    offset,
    debounceMs = SEARCH_DEBOUNCE_MS,
  } = options;
  const [completed, setCompleted] = useState<CompletedSearch>(NOTHING_SEARCHED);

  // Identifies a search by everything that changes its result, so switching
  // script or translation re-runs it and is correctly reported as pending.
  const token = [query, script, translations?.join('+') ?? '', field, limit, offset].join('|');

  useEffect(() => {
    if (query.trim() === '') return;

    let cancelled = false;
    const timer = setTimeout(() => {
      searchVerses(db, query, { script, translations, field, limit, offset }).then(
        (results) => {
          if (!cancelled) setCompleted({ token, results, error: null });
        },
        (error: Error) => {
          if (!cancelled) setCompleted({ token, results: null, error });
        }
      );
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [db, token, query, script, translations, field, limit, offset, debounceMs]);

  const settled = completed.token === token;
  const idle = query.trim() === '';

  return {
    results: idle ? null : completed.results,
    isSearching: !idle && !settled,
    error: settled ? completed.error : null,
  };
}
