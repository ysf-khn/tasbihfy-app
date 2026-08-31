/**
 * One surah's recitation manifest: where each ayah's audio is, and when each
 * word inside it is said (spec §4.3, §6.4).
 *
 * Spec §4.3: "Segment timestamp data is small — bundle or fetch it with the
 * reciter's metadata, not per download, so text sync works even in streaming
 * mode." This is that. One request per surah returns the file URL *and* the
 * word timestamps for every ayah, and the answer is cached to a file, so:
 *
 * - the **first** play of a surah needs the network, whether streaming or not;
 * - every play after that does not, downloaded or streamed-and-cached;
 * - and word-level highlight works in both modes, because the timestamps never
 *   came from the audio file in the first place.
 *
 * The manifest is the only network dependency the reader's audio has, and it is
 * a few kilobytes. It is cached under Documents rather than Caches because
 * losing it silently disables word highlight on a downloaded surah, which reads
 * as a bug rather than as an eviction.
 *
 * **Segments key on word position, which is aligned across all four scripts**
 * (`Word.position`), so a highlight computed here is correct whichever script
 * the reader is set to — the same property §6.11 relies on for page mode.
 */

import { Directory, File, Paths } from 'expo-file-system';

import type { Reciter } from './reciters';

/** Where downloads and manifests live. One directory per concern (§4.3). */
export const AUDIO_DIR = new Directory(Paths.document, 'audio');

/**
 * A word's window inside its ayah's audio file, in milliseconds.
 *
 * `position` is the 1-based word position the corpus uses, so it lines up with
 * `Word.position` without a mapping. The trailing ayah-number glyph has no
 * segment, which is correct — it is a numeral, not scripture (§6.4).
 */
export interface WordSegment {
  position: number;
  startMs: number;
  endMs: number;
}

export interface AyahRecitation {
  /** `'2:255'`. */
  verseKey: string;
  ayah: number;
  /** Absolute URL of this ayah's audio. */
  url: string;
  segments: WordSegment[];
}

export interface SurahRecitation {
  reciterKey: string;
  surah: number;
  /** Keyed by ayah number. */
  ayahs: Map<number, AyahRecitation>;
  fetchedAt: number;
}

type StoredManifest = {
  reciterKey: string;
  surah: number;
  fetchedAt: number;
  ayahs: { ayah: number; verseKey: string; url: string; segments: number[][] }[];
};

const API_BASE = 'https://api.quran.com/api/v4';

function manifestFile(reciter: Reciter, surah: number): File {
  return new File(AUDIO_DIR, 'manifests', `${reciter.key}-${surah}.json`);
}

/**
 * The API returns protocol-relative URLs for some reciters and CDN-relative
 * ones for others — Husary sits on a quranicaudio mirror while Alafasy and
 * Abdul Basit are on the Quran Foundation CDN. Normalising here is why nothing
 * else in the app has to know that.
 */
function absoluteUrl(url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('//')) return `https:${url}`;
  return `https://verses.quran.com/${url.replace(/^\/+/, '')}`;
}

function toRecitation(stored: StoredManifest): SurahRecitation {
  return {
    reciterKey: stored.reciterKey,
    surah: stored.surah,
    fetchedAt: stored.fetchedAt,
    ayahs: new Map(
      stored.ayahs.map((entry) => [
        entry.ayah,
        {
          verseKey: entry.verseKey,
          ayah: entry.ayah,
          url: entry.url,
          // QUL and the Quran Foundation both ship segments as
          // [index, wordNumber, startMs, endMs]. The first column is the
          // segment's own ordinal and is not the word position — using it
          // would put the highlight one word out on every ayah with a
          // pause marker.
          segments: entry.segments
            .filter((segment) => segment.length >= 4)
            .map((segment) => ({
              position: segment[1],
              startMs: segment[2],
              endMs: segment[3],
            })),
        },
      ])
    ),
  };
}

/** The cached manifest, or null. Synchronous: it is one small file read. */
export function readCachedRecitation(
  reciter: Reciter,
  surah: number
): SurahRecitation | null {
  const file = manifestFile(reciter, surah);
  if (!file.exists) return null;
  try {
    return toRecitation(JSON.parse(file.textSync()) as StoredManifest);
  } catch {
    // A truncated manifest is worth exactly one refetch, not a crash mid-surah.
    return null;
  }
}

/**
 * The manifest for a surah, from the cache or from the network.
 *
 * Rejects when there is neither. That is the one place audio is allowed to need
 * the network (§1 rule 2 is about the *critical path* — opening a surah,
 * counting dhikr, checking prayer times — and none of those is this), and the
 * caller turns it into §9's calm, specific error rather than a raw one.
 */
export async function loadRecitation(
  reciter: Reciter,
  surah: number
): Promise<SurahRecitation> {
  const cached = readCachedRecitation(reciter, surah);
  if (cached) return cached;

  const response = await fetch(
    `${API_BASE}/recitations/${reciter.recitationId}/by_chapter/${surah}` +
      '?fields=segments&per_page=300'
  );
  if (!response.ok) {
    throw new Error(`Recitation data for surah ${surah} could not be fetched.`);
  }

  const body = (await response.json()) as {
    audio_files: { verse_key: string; url: string; segments?: number[][] }[];
  };

  const stored: StoredManifest = {
    reciterKey: reciter.key,
    surah,
    fetchedAt: Date.now(),
    ayahs: body.audio_files.map((entry) => ({
      ayah: Number(entry.verse_key.split(':')[1]),
      verseKey: entry.verse_key,
      url: absoluteUrl(entry.url),
      segments: entry.segments ?? [],
    })),
  };

  const file = manifestFile(reciter, surah);
  file.parentDirectory.create({ intermediates: true, idempotent: true });
  file.create({ overwrite: true, intermediates: true });
  file.write(JSON.stringify(stored));

  return toRecitation(stored);
}

/**
 * The word being recited at `positionMs`, or null between words.
 *
 * Null is a real answer and is rendered as "no word highlighted": a recitation
 * pauses, and holding the previous word lit through a pause looks like the
 * highlight has stuck.
 */
export function wordAt(ayah: AyahRecitation | undefined, positionMs: number): number | null {
  if (!ayah) return null;
  for (const segment of ayah.segments) {
    if (positionMs >= segment.startMs && positionMs < segment.endMs) return segment.position;
  }
  return null;
}

/** Total bytes of cached manifests — the storage screen (§4.3). */
export function manifestBytes(): number {
  const directory = new Directory(AUDIO_DIR, 'manifests');
  if (!directory.exists) return 0;
  return directory
    .list()
    .reduce((total, entry) => total + (entry instanceof File ? (entry.info().size ?? 0) : 0), 0);
}
