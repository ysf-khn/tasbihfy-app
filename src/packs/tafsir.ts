/**
 * Tafsir packs (spec §4.3, §6.4's tafsir viewer).
 *
 * Tafsirs are never bundled: Ibn Kathir alone is larger than the whole Quran
 * text, and §11.3's 200 MB Play cap is exactly why the base install stops at
 * text and fonts. So a tafsir arrives as a pack — and a pack, here, is a small
 * SQLite file the app builds on the device out of 114 responses.
 *
 * **Built rather than downloaded**, and for a reason worth stating: there is no
 * single archive to fetch, and building it means the download is resumable at a
 * surah boundary, that a half-finished pack is a usable pack for the surahs it
 * already has, and that the on-device file is in exactly the shape the reader
 * queries. The cost is 114 requests instead of one, which a progress bar makes
 * honest.
 *
 * **Keyed by verse key, not verse id.** `translation_sources.id` taught this
 * lesson once already: an id assigned at build time is not a name. `2:255` is.
 */

import { Directory, File, Paths } from 'expo-file-system';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import type { PackJobContext } from './types';

export const PACKS_DIR = new Directory(Paths.document, 'packs');
const TAFSIR_DIR = new Directory(PACKS_DIR, 'tafsir');

/**
 * The tafsirs the app offers.
 *
 * Ibn Kathir English is §4.3's named default. The rest are the most-asked-for
 * per launch market, and the list is short on purpose — a catalogue of eighty
 * tafsirs is a research tool, not a reader's setting.
 */
export interface TafsirSource {
  /** Stable key, persisted. Also the pack's file name. */
  slug: string;
  /** The Quran Foundation resource id the pack is built from. */
  resourceId: number;
  name: string;
  author: string;
  language: string;
  direction: 'ltr' | 'rtl';
  /** Rough finished size, for the catalogue. Exact size comes off the disk. */
  approximateBytes: number;
}

export const TAFSIRS: readonly TafsirSource[] = [
  {
    slug: 'en-tafisr-ibn-kathir',
    resourceId: 169,
    name: 'Ibn Kathir (Abridged)',
    author: 'Hafiz Ibn Kathir',
    language: 'en',
    direction: 'ltr',
    approximateBytes: 14 * 1024 * 1024,
  },
  {
    slug: 'en-tafsir-maarif-ul-quran',
    resourceId: 168,
    name: 'Maarif-ul-Quran',
    author: 'Mufti Muhammad Shafi',
    language: 'en',
    direction: 'ltr',
    approximateBytes: 18 * 1024 * 1024,
  },
  {
    slug: 'ar-tafsir-muyassar',
    resourceId: 16,
    name: 'التفسير الميسر',
    author: 'مجمع الملك فهد',
    language: 'ar',
    direction: 'rtl',
    approximateBytes: 3 * 1024 * 1024,
  },
  {
    slug: 'ur-tafsir-ibn-kathir',
    resourceId: 160,
    name: 'تفسیر ابنِ کثیر',
    author: 'حافظ ابن کثیر',
    language: 'ur',
    direction: 'rtl',
    approximateBytes: 12 * 1024 * 1024,
  },
];

export function findTafsir(slug: string | undefined): TafsirSource | null {
  return TAFSIRS.find((tafsir) => tafsir.slug === slug) ?? null;
}

export const TAFSIR_PACK_PREFIX = 'tafsir:';
export const tafsirPackId = (slug: string) => `${TAFSIR_PACK_PREFIX}${slug}`;

// ---------------------------------------------------------------------------
// The pack file
// ---------------------------------------------------------------------------

function packFile(slug: string): File {
  return new File(TAFSIR_DIR, `${slug}.db`);
}

export function tafsirPackExists(slug: string): boolean {
  return packFile(slug).exists;
}

export function tafsirPackBytes(slug: string): number {
  const file = packFile(slug);
  return file.exists ? (file.info().size ?? 0) : 0;
}

export function deleteTafsirPack(slug: string): void {
  const file = packFile(slug);
  if (file.exists) file.delete();
}

/**
 * Opens a pack for reading.
 *
 * A third database, and a third context deliberately not taken: like the corpus
 * and the user DB, this never uses `useSQLiteContext()` (see `src/quran/db.tsx`
 * on why). Packs are opened by slug, cached by slug, and closed by nothing —
 * there are at most a handful and they are read-only in practice.
 */
const open = new Map<string, SQLiteDatabase>();

function openPack(slug: string): SQLiteDatabase | null {
  if (!tafsirPackExists(slug)) return null;
  const cached = open.get(slug);
  if (cached) return cached;

  const db = openDatabaseSync(`${slug}.db`, undefined, TAFSIR_DIR.uri);
  db.execSync(TAFSIR_SCHEMA);
  open.set(slug, db);
  return db;
}

const TAFSIR_SCHEMA = `
CREATE TABLE IF NOT EXISTS tafsir (
  verse_key TEXT PRIMARY KEY NOT NULL,
  text      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pack_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
`;

/**
 * The tafsir for one ayah, as it was published.
 *
 * Ibn Kathir comments on runs of ayahs rather than on each one, so the same
 * passage is returned for every ayah in the run — which is what the source
 * does, and correcting it would be editing a commentary to fit a UI.
 */
export function getTafsir(slug: string, verseKey: string): string | null {
  const db = openPack(slug);
  if (!db) return null;
  return (
    db.getFirstSync<{ text: string }>('SELECT text FROM tafsir WHERE verse_key = ?', verseKey)
      ?.text ?? null
  );
}

/** How much of the tafsir is on the device, in surahs. */
export function tafsirCoverage(slug: string): { surahs: number; verses: number } {
  const db = openPack(slug);
  if (!db) return { surahs: 0, verses: 0 };
  const row = db.getFirstSync<{ surahs: number; verses: number }>(
    `SELECT COUNT(DISTINCT SUBSTR(verse_key, 1, INSTR(verse_key, ':') - 1)) AS surahs,
            COUNT(*) AS verses
       FROM tafsir`
  );
  return { surahs: row?.surahs ?? 0, verses: row?.verses ?? 0 };
}

// ---------------------------------------------------------------------------
// Building the pack
// ---------------------------------------------------------------------------

const API_BASE = 'https://api.quran.com/api/v4';
const SURAH_COUNT = 114;

/**
 * Fetches every surah's tafsir into the pack, skipping what is already there.
 *
 * Resumable by construction: the unit is a surah, the pack is written surah by
 * surah, and a run that is cancelled or fails leaves every surah it finished on
 * disk. Retrying is the same call.
 */
export async function buildTafsirPack(
  source: TafsirSource,
  context: PackJobContext
): Promise<void> {
  TAFSIR_DIR.create({ intermediates: true, idempotent: true });

  // No `file.create()` first: `openDatabaseSync` creates the file, and an empty
  // file created beside it is a zero-byte database SQLite would have to adopt.
  const db = openDatabaseSync(`${source.slug}.db`, undefined, TAFSIR_DIR.uri);
  db.execSync(TAFSIR_SCHEMA);
  open.set(source.slug, db);

  const done = new Set(
    db
      .getAllSync<{ surah: string }>(
        "SELECT DISTINCT SUBSTR(verse_key, 1, INSTR(verse_key, ':') - 1) AS surah FROM tafsir"
      )
      .map((row) => Number(row.surah))
      .filter((surah) => surah > 0)
      .map(String)
  );

  for (let surah = 1; surah <= SURAH_COUNT; surah += 1) {
    if (context.isCancelled()) return;
    context.onProgress(surah - 1, SURAH_COUNT);
    if (done.has(String(surah))) continue;

    const response = await fetch(
      `${API_BASE}/tafsirs/${source.resourceId}/by_chapter/${surah}?per_page=300`
    );
    if (!response.ok) {
      throw new Error(`Surah ${surah} of ${source.name} could not be downloaded.`);
    }
    const body = (await response.json()) as {
      tafsirs: { verse_key: string; text: string | null }[];
    };

    db.withTransactionSync(() => {
      for (const entry of body.tafsirs) {
        if (!entry.text) continue;
        db.runSync('INSERT OR REPLACE INTO tafsir (verse_key, text) VALUES (?, ?)', [
          entry.verse_key,
          entry.text,
        ]);
      }
      db.runSync('INSERT OR REPLACE INTO pack_meta (key, value) VALUES (?, ?)', [
        'last_surah',
        String(surah),
      ]);
    });
  }

  context.onProgress(SURAH_COUNT, SURAH_COUNT);
  db.runSync('INSERT OR REPLACE INTO pack_meta (key, value) VALUES (?, ?)', [
    'complete',
    String(Date.now()),
  ]);
}

/** Whether the pack finished — a partial pack is usable but not complete. */
export function tafsirPackComplete(slug: string): boolean {
  const db = openPack(slug);
  if (!db) return false;
  return (
    db.getFirstSync<{ value: string }>("SELECT value FROM pack_meta WHERE key = 'complete'") !==
    null
  );
}
