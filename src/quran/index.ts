/**
 * The runtime layer over `assets/db/quran.db` (spec §4.2, §6.4).
 *
 * - `db.tsx` opens the bundled corpus and publishes it as `useQuranDb()`.
 * - `queries.ts` reads it, synchronously; `search.ts` searches it, not.
 * - `hooks.ts` is the React surface; `preferences.ts` chooses script and
 *   translations.
 * - `fold.ts` is shared with the build-time indexer and must stay free of
 *   React Native imports — the data pipeline imports it directly under Node.
 */

export * from './db';
export * from './fold';
export * from './hooks';
export * from './preferences';
export * from './queries';
export * from './search';
export * from './types';
