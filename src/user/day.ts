/**
 * What a day is (spec §6.7).
 *
 * **The habit day runs Fajr to Fajr, not midnight.** Prayer times are computed
 * on device (§6.5), so unlike a generic habit app this one can afford a correct
 * boundary. It matters in both directions: all five prayers stay in one bucket,
 * and Isha prayed at 1 a.m. counts for the night it belonged to rather than
 * starting a new day.
 *
 * This is **not** the Hijri date boundary, which turns at Maghrib and has its
 * own sunset-aware logic in §6.2. Two boundaries, two purposes; conflating them
 * is a bug. The ledger's `day_key` is this one.
 *
 * Until M5 there is no location and no prayer engine, so the boundary falls
 * back to a fixed local hour — see `FALLBACK_FAJR_MINUTES` for what that means
 * for streaks recorded before then. M5 calls `setDayBoundary` once, at startup,
 * with the real Fajr; nothing else in the app has to change.
 */

/** A local calendar date, `YYYY-MM-DD`. Sorts lexicographically. */
export type DayKey = string;

/**
 * The boundary before M5: 05:00 local.
 *
 * It is deliberately early rather than a midnight-equivalent. Fajr ranges from
 * roughly 03:00 to 06:30 over a year at temperate latitudes, and the cost of
 * the two errors is not symmetric — a boundary later than Fajr splits a
 * morning's prayers across two days, while one earlier than Fajr only lets a
 * very early riser start the next day a little too soon.
 */
export const FALLBACK_FAJR_MINUTES = 5 * 60;

/**
 * Minutes after local midnight at which the habit day rolls over, for the
 * calendar date the given instant falls on.
 */
let fajrMinutesOn: (date: Date) => number = () => FALLBACK_FAJR_MINUTES;

/**
 * Installs the real boundary (M5). Called once with a function over the prayer
 * engine; every `day_key` written after that is exact.
 *
 * Days already in the ledger keep the key they were written with — `day_key` is
 * denormalised at write time precisely so that history is never re-bucketed
 * underneath the user (§4.4).
 */
export function setDayBoundary(resolver: (date: Date) => number): void {
  fajrMinutesOn = resolver;
}

/** True while the boundary is still the fixed-hour fallback, for §6.8 to say so. */
export function isDayBoundaryExact(): boolean {
  return fajrMinutesOn(new Date()) !== FALLBACK_FAJR_MINUTES;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** The local calendar date of a `Date`, with no timezone round trip. */
export function formatDayKey(date: Date): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of a day key. Parsed by parts — `new Date('2026-08-31')` is UTC. */
export function parseDayKey(key: DayKey): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * The habit day an instant belongs to. Anything before that morning's Fajr
 * belongs to the day before — which is the whole point of the boundary.
 */
export function dayKeyFor(at: Date = new Date()): DayKey {
  const minutes = at.getHours() * 60 + at.getMinutes();
  if (minutes >= fajrMinutesOn(at)) return formatDayKey(at);

  const previous = new Date(at);
  previous.setDate(previous.getDate() - 1);
  return formatDayKey(previous);
}

export function todayKey(): DayKey {
  return dayKeyFor();
}

/** `days` may be negative. Goes through a `Date` so month and DST ends behave. */
export function shiftDayKey(key: DayKey, days: number): DayKey {
  const date = parseDayKey(key);
  date.setDate(date.getDate() + days);
  return formatDayKey(date);
}

/** `count` keys ending at `key`, oldest first — the strip and the lattice year. */
export function dayKeysBack(key: DayKey, count: number): DayKey[] {
  const keys: DayKey[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) keys.push(shiftDayKey(key, -offset));
  return keys;
}

/** Whole days from `from` to `to`, so a gap in the ledger can be measured. */
export function daysBetween(from: DayKey, to: DayKey): number {
  const ms = parseDayKey(to).getTime() - parseDayKey(from).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * Milliseconds until the habit day rolls over.
 *
 * A screen that shows "today" is wrong the moment Fajr passes, and the app is
 * frequently open across it — the boundary is early in the morning precisely
 * because that is when people are praying. One timeout is cheaper and more
 * accurate than polling for a date change.
 */
export function msUntilDayChange(from: Date = new Date()): number {
  const next = parseDayKey(shiftDayKey(dayKeyFor(from), 1));
  next.setMinutes(fajrMinutesOn(next));
  const ms = next.getTime() - from.getTime();
  // A boundary that has somehow already passed (the resolver changed under us)
  // is worth re-checking on the next tick rather than never.
  return ms > 0 ? ms : 1_000;
}
