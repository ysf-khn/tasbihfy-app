/**
 * What is on the device, and how to get rid of it (spec §4.3's storage screen).
 *
 * Sizes are measured off the disk rather than remembered, for the same reason
 * `surahDownloadState` counts files: a record of what was downloaded can
 * disagree with the disk, and when it does it is the record that is wrong.
 */

import { audioBytes, deleteSurahAudio } from '@/audio/files';
import { manifestBytes } from '@/audio/recitation';
import type { Reciter } from '@/audio/reciters';

import { deleteTafsirPack, TAFSIRS, tafsirPackBytes } from './tafsir';

export interface StorageLine {
  key: string;
  label: string;
  detail: string;
  bytes: number;
  /** Null where there is nothing to delete. */
  remove: (() => void) | null;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/**
 * Every downloaded thing, largest first.
 *
 * The recitation manifests are listed separately and are tiny, but they are
 * listed: a storage screen that hides a category is a storage screen someone
 * will stop trusting the first time the numbers do not add up.
 */
export function storageLines(reciters: readonly Reciter[]): StorageLine[] {
  const lines: StorageLine[] = [];

  const audio = audioBytes();
  const manifests = manifestBytes();
  if (audio > manifests) {
    lines.push({
      key: 'audio',
      label: 'Recitation',
      detail: reciters.map((reciter) => reciter.name).join(', '),
      bytes: audio - manifests,
      remove: null,
    });
  }
  if (manifests > 0) {
    lines.push({
      key: 'manifests',
      label: 'Recitation timings',
      detail: 'Word timings, so highlight works offline',
      bytes: manifests,
      remove: null,
    });
  }

  for (const tafsir of TAFSIRS) {
    const bytes = tafsirPackBytes(tafsir.slug);
    if (bytes === 0) continue;
    lines.push({
      key: `tafsir:${tafsir.slug}`,
      label: tafsir.name,
      detail: tafsir.author,
      bytes,
      remove: () => deleteTafsirPack(tafsir.slug),
    });
  }

  return lines.sort((a, b) => b.bytes - a.bytes);
}

/** One reciter's copy of one surah — the per-item delete beside a surah row. */
export function removeSurahAudio(reciter: Reciter, surah: number): void {
  deleteSurahAudio(reciter, surah);
}
