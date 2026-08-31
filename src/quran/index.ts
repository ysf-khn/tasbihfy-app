/**
 * The runtime layer over `assets/db/quran.db` (spec §4.2, §6.4).
 *
 * - `db.tsx` opens the bundled corpus and publishes it as `useQuranDb()`.
 * - `queries.ts` reads it, synchronously; `search.ts` searches it, not.
 * - `hooks.ts` is the React surface; `preferences.ts` chooses script and
 *   translations, which change *what* is read, while `display.ts` chooses sizes
 *   and toggles, which change only how it is drawn.
 * - `position.ts` remembers where the reader was left, per surah — over the
 *   writable user DB (§4.4), not MMKV.
 * - `layout.ts` chooses the mushaf page layout and which of the reader's two
 *   views is showing (§6.11).
 * - `fold.ts` is shared with the build-time indexer and must stay free of
 *   React Native imports — the data pipeline imports it directly under Node.
 */

export * from './db';
export * from './display';
export * from './fold';
export * from './hooks';
export * from './layout';
export * from './numerals';
export * from './position';
export * from './preferences';
export * from './queries';
export * from './search';
export * from './types';
