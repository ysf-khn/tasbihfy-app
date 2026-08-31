/**
 * Audio packs — one reciter's recitation of one surah (spec §4.3).
 *
 * Per surah rather than per reciter, because "download all of Alafasy" is 300+
 * MB and almost nobody wants all of it before they want any of it. The manager
 * still queues thirty of these if the user asks for a juz.
 *
 * The unit of progress is one ayah file, which is also the unit of resumption:
 * a cancelled download leaves every ayah it finished on disk, and restarting is
 * the same call skipping what is there. That is what makes §4.3's
 * cache-as-you-play and its explicit download the same pile of files.
 */

import { Directory, File } from 'expo-file-system';

import { ayahFile, reciterDirectory } from '@/audio/files';
import { loadRecitation } from '@/audio/recitation';
import type { Reciter } from '@/audio/reciters';

import type { PackJobContext } from './types';

export const AUDIO_PACK_PREFIX = 'audio:';
export const audioPackId = (reciterKey: string, surah: number) =>
  `${AUDIO_PACK_PREFIX}${reciterKey}:${surah}`;

/**
 * Downloads every ayah of a surah that is not already on disk.
 *
 * The recitation manifest is fetched first and deliberately: it carries the
 * file URLs *and* the word timestamps, so a downloaded surah has working word
 * highlight offline without a second thing to download or a second thing to
 * forget.
 */
export async function downloadSurahAudio(
  reciter: Reciter,
  surah: number,
  ayahCount: number,
  context: PackJobContext
): Promise<void> {
  const recitation = await loadRecitation(reciter, surah);

  new Directory(reciterDirectory(reciter), String(surah)).create({
    intermediates: true,
    idempotent: true,
  });

  for (let ayah = 1; ayah <= ayahCount; ayah += 1) {
    if (context.isCancelled()) return;
    context.onProgress(ayah - 1, ayahCount);

    const destination = ayahFile(reciter, surah, ayah);
    if (destination.exists) continue;

    const url = recitation.ayahs.get(ayah)?.url;
    if (!url) continue;

    await File.downloadFileAsync(url, destination, { idempotent: true });
  }

  context.onProgress(ayahCount, ayahCount);
}
