import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

import { SOURCES, type SourceKind, type SourceSpec } from '../../manifest.ts';

/** Overridable so the pipeline can be smoke-tested against fixtures. */
export const SOURCES_DIR = process.env.QUL_SOURCES ?? 'data/sources';
export const MAPPING_FILE = join(SOURCES_DIR, 'mapping.json');

export type DiscoveredFile = {
  path: string;
  name: string;
  bytes: number;
  tables: { name: string; columns: string[]; rows: number }[];
  kind: SourceKind | null;
};

/**
 * QUL names its exports from the resource title, so file names are not
 * predictable enough to key on. The shape of the export is, though — these are
 * the table signatures its exporters produce.
 */
function inferKind(tables: DiscoveredFile['tables']): SourceKind | null {
  const has = (name: string) => tables.find((t) => t.name.toLowerCase() === name);
  const columnsOf = (name: string) => has(name)?.columns.map((c) => c.toLowerCase()) ?? [];

  // The mushaf layout export is the only one with an `info` table, and its
  // `pages` table is one row per *line* rather than per page (spec §6.11).
  if (has('pages') && has('info')) return 'mushaf_layout';

  // The surah-by-surah recitation is the only export with a `surah_list`. It
  // also has a `segments` table of its own, which is why this is tested before
  // anything that looks at `verses` — and why the two recitation kinds never
  // have to be told apart by file name.
  if (has('surah_list') && has('segments')) return 'recitation_gapless';

  if (has('verses')) {
    // Three different exports use a `verses` table and only the columns tell
    // them apart: the ayah-metadata one carries `words_count`, the
    // ayah-recitation one carries `audio_url`, and the script one carries
    // neither. Without the `audio_url` test a recitation resolves as a script
    // export and its `text` column does not exist.
    const columns = columnsOf('verses');
    if (columns.includes('audio_url')) return 'recitation';
    return columns.includes('words_count') ? 'meta_verses' : 'verses';
  }
  if (has('words')) return 'words';
  if (has('translation')) return 'translation';
  if (has('word_translation')) return 'word_translation';
  if (has('transliterations') || has('transliteration')) return 'transliterations';
  if (has('word_transliteration')) return 'word_transliteration';
  if (has('chapters')) return 'meta_chapters';
  if (has('juz')) return 'meta_juz';
  if (has('hizbs') || has('hizb')) return 'meta_hizb';
  if (has('rub') || has('rubs')) return 'meta_rub';
  if (has('manzil') || has('manzils')) return 'meta_manzil';
  if (has('ruku') || has('rukus')) return 'meta_ruku';

  const sajdah = tables.find((t) => /sajda/i.test(t.name));
  if (sajdah) return 'meta_sajdah';

  return null;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(db|sqlite|sqlite3)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

export function discover(dir = SOURCES_DIR): DiscoveredFile[] {
  return walk(dir).map((path) => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const tableNames = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all() as { name: string }[];

      const tables = tableNames.map(({ name }) => ({
        name,
        columns: (db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map(
          (c) => c.name
        ),
        rows: (db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n,
      }));

      return {
        path,
        name: basename(path),
        bytes: statSync(path).size,
        tables,
        kind: inferKind(tables),
      };
    } finally {
      db.close();
    }
  });
}

export type Resolution = {
  spec: SourceSpec;
  file: DiscoveredFile | null;
  /** How the file was chosen, for the report. */
  via: 'mapping' | 'match' | null;
};

function readMapping(): Record<string, string> {
  if (!existsSync(MAPPING_FILE)) return {};
  try {
    return JSON.parse(readFileSync(MAPPING_FILE, 'utf8')) as Record<string, string>;
  } catch (error) {
    throw new Error(`${MAPPING_FILE} is not valid JSON: ${(error as Error).message}`);
  }
}

/**
 * Bind each manifest entry to a downloaded file. Explicit entries in
 * `mapping.json` win; otherwise the first unclaimed file of the right shape
 * whose name matches is taken. Manifest order is significant — narrower
 * patterns (`uthmani-simple`) are listed before broader ones (`uthmani`).
 */
export function resolve(files: DiscoveredFile[]): Resolution[] {
  const mapping = readMapping();
  const claimed = new Set<string>();
  const byPath = new Map(files.map((f) => [relative('.', f.path).replace(/\\/g, '/'), f]));

  return SOURCES.map((spec) => {
    const mapped = mapping[spec.key];
    if (mapped) {
      const normalised = mapped.replace(/\\/g, '/');
      const file =
        byPath.get(normalised) ??
        byPath.get(`${SOURCES_DIR}/${normalised}`) ??
        files.find((f) => f.name === basename(normalised));
      if (!file) {
        throw new Error(
          `mapping.json points "${spec.key}" at "${mapped}", which is not in ${SOURCES_DIR}`
        );
      }
      claimed.add(file.path);
      return { spec, file, via: 'mapping' as const };
    }

    const candidates = files.filter((f) => f.kind === spec.kind && !claimed.has(f.path));
    const file = candidates.find((f) => spec.match.some((re) => re.test(f.name))) ?? null;
    if (file) claimed.add(file.path);
    return { spec, file, via: file ? ('match' as const) : null };
  });
}

export function unclaimed(files: DiscoveredFile[], resolutions: Resolution[]): DiscoveredFile[] {
  const used = new Set(resolutions.map((r) => r.file?.path).filter(Boolean));
  return files.filter((f) => !used.has(f.path));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
