/**
 * Downloadable packs and the manager over them (spec §4.3).
 *
 * - `types.ts` describes a pack and a job; `manager.tsx` runs them one at a
 *   time with progress, pause/resume, retry and the Wi-Fi-only gate.
 * - `tafsir.ts` is §6.4's tafsir viewer's supply — a SQLite pack the app builds
 *   on the device, surah by surah, so a half-finished download is a usable one.
 * - `audio.ts` is one reciter's recitation of one surah, sharing every file with
 *   §4.3's cache-as-you-play.
 * - `storage.ts` is the storage screen's arithmetic and its per-pack delete.
 *
 * Post-launch, §6.11 stage 2's page-font packs join these under `kind: 'fonts'`
 * without the manager changing.
 */

export * from './audio';
export * from './manager';
export * from './storage';
export * from './tafsir';
export * from './types';
