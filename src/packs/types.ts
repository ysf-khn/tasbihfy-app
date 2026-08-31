/**
 * Downloadable packs (spec §4.3).
 *
 * Three kinds of content are too big to bundle and are fetched on demand:
 * audio per reciter, tafsirs, and — post-launch — the mushaf page fonts of
 * §6.11 stage 2. They share one manager because they share one set of
 * requirements: per-item progress, pause/resume, retry, a Wi-Fi-only toggle,
 * and a storage screen with per-pack delete.
 *
 * What they do *not* share is how they are fetched, which is why a pack is
 * described here and executed by its own module. An audio surah is N files off
 * a CDN; a tafsir is 114 API responses folded into one SQLite file. Pretending
 * those are the same job would mean pretending a tafsir can be paused
 * byte-wise, which it cannot.
 */

/** What a pack holds. `fonts` is reserved for §6.11 stage 2, post-launch. */
export type PackKind = 'audio' | 'tafsir' | 'fonts';

/**
 * A pack's identity, stable across launches and safe to persist.
 *
 * `audio:alafasy:2` is Alafasy's Al-Baqarah; `tafsir:en-tafisr-ibn-kathir` is
 * Ibn Kathir in English. The shape is deliberate: it sorts, it greps, and it
 * survives a catalogue being renumbered.
 */
export type PackId = string;

export interface Pack {
  id: PackId;
  kind: PackKind;
  /** `'Al-Baqarah'`, `'Ibn Kathir (Abridged)'`. */
  name: string;
  /** `'Mishary Rashid Alafasy · 286 ayahs'`. */
  detail: string;
  /** Bytes, once known. Estimated before a download and exact after one. */
  bytes: number;
}

export type PackStatus =
  /** Not on the device. */
  | 'absent'
  /** Waiting behind another job, or behind the Wi-Fi-only rule. */
  | 'queued'
  | 'downloading'
  | 'paused'
  /** On the device and complete. */
  | 'ready'
  | 'failed';

export interface PackProgress {
  id: PackId;
  status: PackStatus;
  /** 0–1. Units are the pack's own — files for audio, surahs for a tafsir. */
  fraction: number;
  /** What the pack is waiting for or what went wrong, in §9's calm tone. */
  message: string | null;
}

/**
 * A job the manager can run.
 *
 * `run` is expected to be interruptible at a unit boundary and to leave what it
 * has already fetched on disk — every pack here is built out of many small
 * pieces, so a cancelled download is a partial pack that a retry continues
 * rather than a corrupt one that has to be thrown away.
 */
export interface PackJob {
  id: PackId;
  kind: PackKind;
  run: (context: PackJobContext) => Promise<void>;
}

export interface PackJobContext {
  /** Report a unit done — the manager turns it into a fraction. */
  onProgress: (done: number, total: number) => void;
  /** True once the user has paused or cancelled. Check it between units. */
  isCancelled: () => boolean;
}
