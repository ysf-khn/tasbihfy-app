/**
 * Row identity in the writable user DB (spec §4.4).
 *
 * Every user table is keyed by one of these rather than by
 * `INTEGER PRIMARY KEY`, and that is a sync decision, not a style one. Section 7
 * merges the user DB row by row — a union for the append-only ledger,
 * last-write-wins by `updated_at` for everything else — and both only work if a
 * row means the same thing on every device. Autoincrement ids collide across
 * devices, so restoring a backup or turning on sync would have to renumber
 * every row and rewrite every reference. Deciding it now costs 20 bytes a row;
 * deciding it later costs a migration of the whole database.
 *
 * The value is time-ordered so that ids sort by creation and an index over them
 * appends rather than splits pages. It is not a UUIDv4: there is no CSPRNG in
 * the JS runtime without another native module, and nothing here needs one —
 * these are database keys, never secrets or capabilities.
 */

const ALPHABET_BASE = 36;
const RANDOM_CHARS = 10;

/**
 * Guards against two ids in the same millisecond colliding on this device,
 * which `Math.random` alone would allow far more often than its bit count
 * suggests. Across devices the random suffix is what separates them.
 */
let lastStamp = 0;
let sequence = 0;

export function newId(): string {
  const stamp = Date.now();
  if (stamp === lastStamp) {
    sequence += 1;
  } else {
    lastStamp = stamp;
    sequence = 0;
  }

  let random = '';
  for (let i = 0; i < RANDOM_CHARS; i += 1) {
    random += Math.floor(Math.random() * ALPHABET_BASE).toString(ALPHABET_BASE);
  }

  return `${stamp.toString(ALPHABET_BASE)}${sequence.toString(ALPHABET_BASE)}-${random}`;
}
