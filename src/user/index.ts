/**
 * The writable user database (spec §4.4) and the progress layer over it (§6.7).
 *
 * - `schema.ts` creates it and owns the migrations; `db.tsx` opens it and
 *   publishes it as `useUserDb()`, plus the change-driven version every hook
 *   re-reads on.
 * - `day.ts` decides what a day is — Fajr to Fajr, not midnight.
 * - `activity.ts` is the append-only ledger and the rollup written in the same
 *   transaction as it; `goals.ts` is the pure logic that interprets both.
 * - `streaks.ts` derives best and current, always together and never repairable.
 * - `dhikrs.ts` is §6.3's saved dhikrs and sittings; `profile.ts` is §6.12's
 *   practice picker; `quran.ts` is §6.4's bookmarks and last-read, the reading
 *   runs that go into the ledger, and §6.7's khatma.
 * - `hooks.ts` is the React surface.
 *
 * One rule governs all of it: **count what the user did, never score what it
 * was worth** (§6.7). There is no points, tier, level or hasanat total here,
 * and there is nowhere to add one.
 */

export * from './activity';
export * from './day';
export * from './db';
export * from './dhikrs';
export * from './goals';
export * from './hooks';
export * from './id';
export * from './presets';
export * from './profile';
export * from './quran';
export * from './schema';
export * from './streaks';
export * from './types';
