/**
 * Where downloaded recitation lives on disk (spec §4.3).
 *
 * Two behaviours share this directory, and the difference between them is the
 * whole of §4.3's "music-app behavior":
 *
 * - **Streaming with cache-as-you-play.** Playback starts from the CDN
 *   immediately and the file lands here as a side effect, so the second listen
 *   is offline whether or not anyone pressed download.
 * - **Explicit download**, per surah per reciter, for guaranteed offline
 *   listening — which is a promise about the future, not about the file, and is
 *   the reason it is a separate action at all.
 *
 * One file per ayah, named by the six-digit key the CDNs use, so a directory
 * listing is a legible inventory and a partial download is a partial directory
 * rather than a corrupt archive.
 *
 * These files are re-downloadable and should be excluded from OS device backups
 * (§7). `expo-file-system` exposes no way to set iOS's exclusion attribute, so
 * they are not — a known gap, recorded rather than papered over, and one that
 * costs a backup its size rather than costing the user anything.
 */

import { Directory, File, Paths } from 'expo-file-system';

import type { Reciter } from './reciters';

/**
 * Where downloaded audio lives. Documents rather than Caches, because §4.3's
 * explicit download is a promise about the future and the OS may not honour a
 * promise made in a cache.
 *
 * This is the only thing the audio layer puts on disk now. It used to share the
 * directory with a `manifests/` cache of fetched timing data; those are bundled
 * in `quran.db` since the corpus started carrying recitations, so there is
 * nothing here but the audio itself.
 */
export const AUDIO_DIR = new Directory(Paths.document, 'audio');

/** `1:1` -> `001001`, the key both audio CDNs name their files by. */
export function ayahFileKey(surah: number, ayah: number): string {
  return `${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}`;
}

export function reciterDirectory(reciter: Reciter): Directory {
  return new Directory(AUDIO_DIR, reciter.key);
}

export function ayahFile(reciter: Reciter, surah: number, ayah: number): File {
  return new File(reciterDirectory(reciter), String(surah), `${ayahFileKey(surah, ayah)}.mp3`);
}

/** The local file if it is there, otherwise nothing — the caller streams. */
export function localAyahUri(reciter: Reciter, surah: number, ayah: number): string | null {
  const file = ayahFile(reciter, surah, ayah);
  return file.exists ? file.uri : null;
}

export interface SurahDownloadState {
  /** Ayahs present on disk. */
  present: number;
  total: number;
  bytes: number;
  complete: boolean;
}

/**
 * How much of a surah is on disk, by counting files rather than by trusting a
 * record of what was downloaded. A record can disagree with the disk; the disk
 * cannot disagree with itself.
 */
export function surahDownloadState(
  reciter: Reciter,
  surah: number,
  ayahCount: number
): SurahDownloadState {
  const directory = new Directory(reciterDirectory(reciter), String(surah));
  if (!directory.exists) return { present: 0, total: ayahCount, bytes: 0, complete: false };

  let present = 0;
  let bytes = 0;
  for (const entry of directory.list()) {
    if (!(entry instanceof File) || entry.extension !== '.mp3') continue;
    present += 1;
    bytes += entry.info().size ?? 0;
  }
  return { present, total: ayahCount, bytes, complete: present >= ayahCount };
}

/**
 * Which surahs this reciter has complete on disk.
 *
 * One listing of the reciter's directory, then one per surah that is actually
 * there — against `surahDownloadState` called 114 times, which is 114 listings
 * of directories that mostly do not exist. That matters because Listen's track
 * list draws all 114 rows and the tab mounts on every cold start (§6.1, §9).
 *
 * `ayahCounts` is the corpus's verses-per-surah, passed in rather than read
 * here: `src/audio/` does not open the database.
 */
export function downloadedSurahs(
  reciter: Reciter,
  ayahCounts: ReadonlyMap<number, number>
): Set<number> {
  const complete = new Set<number>();
  const root = reciterDirectory(reciter);
  if (!root.exists) return complete;

  for (const entry of root.list()) {
    if (entry instanceof File) continue;
    const surah = Number(entry.name);
    const expected = ayahCounts.get(surah);
    if (!expected) continue;

    let present = 0;
    for (const file of entry.list()) {
      if (file instanceof File && file.extension === '.mp3') present += 1;
    }
    if (present >= expected) complete.add(surah);
  }
  return complete;
}

/** Deletes one reciter's copy of one surah — the storage screen's per-item delete. */
export function deleteSurahAudio(reciter: Reciter, surah: number): void {
  const directory = new Directory(reciterDirectory(reciter), String(surah));
  if (directory.exists) directory.delete();
}

/** Every byte of downloaded audio, for the storage screen (§4.3). */
export function audioBytes(): number {
  const measure = (directory: Directory): number => {
    if (!directory.exists) return 0;
    return directory.list().reduce((total, entry) => {
      if (entry instanceof File) return total + (entry.info().size ?? 0);
      return total + measure(entry);
    }, 0);
  };
  return measure(AUDIO_DIR);
}
