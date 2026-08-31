/**
 * The playback engine and everything the reader needs to drive it (spec §6.4,
 * §6.9).
 *
 * - `player.tsx` is the one engine, mounted above the tabs — Quran and Listen
 *   are two entry points to one queue, so a player owned by a tab would become
 *   two players.
 * - `reciters.ts` is the three first-class reciters; `recitation.ts` fetches and
 *   caches the per-surah manifest that carries both the file URLs and the word
 *   timestamps, so word highlight works streamed as well as downloaded.
 * - `files.ts` is where downloaded ayahs live; `preferences.ts` is reciter,
 *   speed, repeat and the two follow-along toggles.
 *
 * What is *not* here: anything that records what was listened to. That is the
 * activity ledger's (§4.4), and the player writes to it through
 * `src/user/quran.ts` like every other surface.
 */

export * from './files';
export * from './player';
export * from './preferences';
export * from './recitation';
export * from './reciters';
