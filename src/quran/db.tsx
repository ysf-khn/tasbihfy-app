/**
 * Opening the bundled Quran corpus (spec §4.2).
 *
 * `assets/db/quran.db` is a 38.8 MB build output that ships inside the binary.
 * expo-sqlite cannot query it in place, so on first launch it is copied into
 * the app's SQLite directory; every launch after that opens the copy.
 *
 * Two things this module is careful about:
 *
 * 1. **Re-copying when — and only when — the bundled file changes.** Copying
 *    38.8 MB on every launch would be absurd, but never copying again would
 *    leave an app update running against the previous corpus. The Metro asset
 *    registry already carries an MD5 of the bundled file, so that hash is the
 *    version stamp: it is compared with the one recorded in MMKV at the last
 *    successful open, and `forceOverwrite` is set only when they differ.
 *
 * 2. **Not owning `useSQLiteContext()`.** The writable user DB (§4.4) is a
 *    second, separate database, and expo-sqlite's context is global — whichever
 *    `SQLiteProvider` is innermost wins. So the corpus is published through its
 *    own named context and `useQuranDb()`, and the two databases can never be
 *    confused for each other.
 */

import { Asset } from 'expo-asset';
import {
  SQLiteProvider,
  useSQLiteContext,
  type SQLiteDatabase,
  type SQLiteOpenOptions,
  type SQLiteProviderAssetSource,
} from 'expo-sqlite';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { kv, KV_KEYS } from '@/storage/kv';

const QURAN_DB_MODULE = require('@/assets/db/quran.db');

/** File name of the copy in the app's SQLite directory. */
export const QURAN_DB_NAME = 'quran.db';

/**
 * `PRAGMA user_version` the pipeline writes; a mismatch is a build error.
 *
 * **This must equal `SCHEMA_VERSION` in `data/pipeline/build.ts`.** They are
 * two constants because the pipeline is a separate TypeScript project, and
 * nothing but this comment keeps them in step — a drift is not a degraded
 * feature, it is a launch that throws before the first query. v3 adds the
 * `recitations` / `ayah_recitations` tables (§4.3).
 */
export const QURAN_SCHEMA_VERSION = 3;

/**
 * Stable across renders on purpose: `SQLiteProvider` re-opens the database
 * whenever this object's identity changes.
 */
const QURAN_OPEN_OPTIONS: SQLiteOpenOptions = {
  // Nothing writes to the corpus, so there are no changes to listen for.
  enableChangeListener: false,
};

/**
 * Identity of the bundled file. `Asset.hash` is the MD5 Metro recorded at
 * bundle time, so it changes exactly when `npm run data:build` produces a
 * different database. It is null only if an asset ever ships without a hash,
 * in which case the schema version is a coarse fallback.
 */
function bundledStamp(): string {
  return Asset.fromModule(QURAN_DB_MODULE).hash ?? `schema-${QURAN_SCHEMA_VERSION}`;
}

let assetSource: SQLiteProviderAssetSource | undefined;

function quranAssetSource(): SQLiteProviderAssetSource {
  assetSource ??= {
    assetId: QURAN_DB_MODULE,
    forceOverwrite: kv.getString(KV_KEYS.quranDbStamp) !== bundledStamp(),
  };
  return assetSource;
}

/**
 * Runs once per open, before anything is allowed to query. Module-level so its
 * identity is stable — `SQLiteProvider` keys its open effect on this function.
 */
async function initQuranDb(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version !== QURAN_SCHEMA_VERSION) {
    throw new Error(
      `quran.db reports schema v${version}, this build expects v${QURAN_SCHEMA_VERSION}. ` +
        'Run `npm run data:build && npm run data:verify`, then rebuild the app.'
    );
  }

  await db.execAsync(
    [
      // ~4 MB of page cache. The corpus is 38.8 MB and search touches the FTS
      // index repeatedly while the user types; the 2 MB default re-reads pages
      // it just evicted.
      'PRAGMA cache_size = -4000;',
      // The corpus is read-only by contract (§1 rule 5: ayah text is never
      // edited in code). User writes belong in the separate DB from §4.4, so a
      // write against this connection is a bug and should fail loudly.
      'PRAGMA query_only = ON;',
    ].join('')
  );

  kv.set(KV_KEYS.quranDbStamp, bundledStamp());
}

const QuranDbContext = createContext<SQLiteDatabase | null>(null);

export type QuranDbProviderProps = {
  children: ReactNode;
  /**
   * Rendered until the corpus is open. On every launch but the first this is a
   * frame or two; on the first it covers the copy out of the bundle.
   */
  fallback?: ReactNode;
  /**
   * Called if the copy or the open fails — a full disk, essentially. Without a
   * handler the error is rethrown to the nearest error boundary. There is no
   * degraded mode: no corpus, no reader.
   */
  onError?: (error: Error) => void;
};

export function QuranDbProvider({ children, fallback = null, onError }: QuranDbProviderProps) {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);

  return (
    <>
      {/*
        `SQLiteProvider` renders nothing until the database is ready and offers
        no fallback of its own, so it is given only the bridge as a child. The
        real children hang off our own context, outside it, which is what lets
        `fallback` show during the first-launch copy.
      */}
      <SQLiteProvider
        databaseName={QURAN_DB_NAME}
        assetSource={quranAssetSource()}
        options={QURAN_OPEN_OPTIONS}
        onInit={initQuranDb}
        onError={onError}>
        <QuranDbBridge onChange={setDb} />
      </SQLiteProvider>
      <QuranDbContext value={db}>{db ? children : fallback}</QuranDbContext>
    </>
  );
}

function QuranDbBridge({ onChange }: { onChange: (db: SQLiteDatabase | null) => void }) {
  const db = useSQLiteContext();

  useEffect(() => {
    onChange(db);
    // `SQLiteProvider` closes the database when it unmounts; drop the handle
    // with it so nothing queries a closed connection.
    return () => onChange(null);
  }, [db, onChange]);

  return null;
}

/**
 * The open corpus. Only callable below `<QuranDbProvider>`, where it is never
 * null — the provider withholds its children until the database is ready.
 */
export function useQuranDb(): SQLiteDatabase {
  const db = use(QuranDbContext);
  if (!db) throw new Error('useQuranDb must be used inside <QuranDbProvider>');
  return db;
}
