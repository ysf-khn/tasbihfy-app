/**
 * Opening the writable user database (spec §4.4).
 *
 * The second of the app's two databases. The corpus (`src/quran/db.tsx`) is
 * 38.8 MB, ships in the binary and is opened `query_only`; this one is created
 * empty on first launch, is the only thing the app writes to, and is what a
 * backup or a sync would carry. They are kept rigorously apart:
 * `useSQLiteContext()` is global — whichever `SQLiteProvider` is innermost wins
 * — so neither database uses it. The corpus is `useQuranDb()` and this is
 * `useUserDb()`, and a query can never reach the wrong one by accident.
 *
 * **Reads are synchronous and writes are too.** Everything here is by primary
 * key or bounded by a single day, so the frame budget is not in question, and
 * §6.3 wants a dhikr session autosaved on every tap with no debounce and no
 * flush queue — which is only simple if the write is a plain function call.
 *
 * **Reactivity comes from SQLite, not from a store.** The database is opened
 * with `enableChangeListener`, so any write anywhere — the counter, the reader,
 * a repair pass — bumps the version that `useUserDbVersion` publishes, and
 * every hook over it re-reads. Nothing has to remember to notify.
 */

import {
  addDatabaseChangeListener,
  SQLiteProvider,
  useSQLiteContext,
  type SQLiteDatabase,
  type SQLiteOpenOptions,
} from 'expo-sqlite';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { closeStaleSessions } from './dhikrs';
import { migrateUserDb, USER_DB_NAME } from './schema';

/** Stable identity: `SQLiteProvider` re-opens whenever this object changes. */
const USER_OPEN_OPTIONS: SQLiteOpenOptions = {
  // What makes `useUserDbVersion` work. Without it no change events are emitted
  // and every screen would render whatever it read when it mounted.
  enableChangeListener: true,
};

/**
 * Runs once per open, before anything is allowed to query. Module-level so its
 * identity is stable — `SQLiteProvider` keys its open effect on this function.
 */
async function initUserDb(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(
    [
      // A dhikr session writes on every tap while an animation runs. WAL keeps
      // those writes from blocking the reads Home is doing on the same thread.
      'PRAGMA journal_mode = WAL;',
      // WAL makes NORMAL safe: a crash cannot corrupt the database, only lose
      // the last transaction. Paying a full fsync per tap is not worth one tap.
      'PRAGMA synchronous = NORMAL;',
      // Off by default in SQLite, and the ledger has real references.
      'PRAGMA foreign_keys = ON;',
    ].join('')
  );

  migrateUserDb(db);

  // A sitting the app was killed in the middle of should not still be offered
  // as something to resume days later. Its ledger row is untouched — the count
  // already happened and §6.7 does not un-count it.
  closeStaleSessions(db);
}

// ---------------------------------------------------------------------------
// Change tracking
// ---------------------------------------------------------------------------

const tableVersions = new Map<string, number>();
const listeners = new Set<() => void>();
let anyVersion = 0;
let notifyQueued = false;

/**
 * SQLite's update hook fires once per row, so a transaction that writes an
 * activity row and its rollup would notify twice, and a repair pass over a
 * hundred rows a hundred times. Versions are bumped immediately — a snapshot
 * taken during a render is never stale — but subscribers are told once, after
 * the current task, by which time the transaction has finished.
 */
function bumpTable(table: string): void {
  tableVersions.set(table, (tableVersions.get(table) ?? 0) + 1);
  anyVersion += 1;

  if (notifyQueued) return;
  notifyQueued = true;
  setTimeout(() => {
    notifyQueued = false;
    listeners.forEach((listener) => listener());
  }, 0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function versionOf(tables: readonly string[]): number {
  if (tables.length === 0) return anyVersion;
  let sum = 0;
  for (const table of tables) sum += tableVersions.get(table) ?? 0;
  return sum;
}

/**
 * A number that changes whenever one of `tables` is written to — the dependency
 * a `useMemo` over a synchronous read needs.
 *
 * Pass a module-level constant array: like any dependency, a fresh array on
 * every render re-subscribes on every render.
 */
export function useUserDbVersion(tables: readonly string[] = []): number {
  const snapshot = useCallback(() => versionOf(tables), [tables]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

const UserDbContext = createContext<SQLiteDatabase | null>(null);

export type UserDbProviderProps = {
  children: ReactNode;
  /**
   * Rendered until the database is open — one frame after first launch, since
   * there is nothing to copy and the migration creates empty tables.
   */
  fallback?: ReactNode;
  /**
   * Called if the open or a migration fails. Without a handler the error is
   * rethrown to the nearest error boundary. There is no degraded mode: this
   * database is where everything the user has done lives.
   */
  onError?: (error: Error) => void;
};

export function UserDbProvider({ children, fallback = null, onError }: UserDbProviderProps) {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);

  return (
    <>
      {/*
        Same shape as `QuranDbProvider`, and for the same reason:
        `SQLiteProvider` renders nothing until the database is ready and offers
        no fallback of its own, so it is given only the bridge as a child.
      */}
      <SQLiteProvider
        databaseName={USER_DB_NAME}
        options={USER_OPEN_OPTIONS}
        onInit={initUserDb}
        onError={onError}>
        <UserDbBridge onChange={setDb} />
      </SQLiteProvider>
      <UserDbContext value={db}>{db ? children : fallback}</UserDbContext>
    </>
  );
}

function UserDbBridge({ onChange }: { onChange: (db: SQLiteDatabase | null) => void }) {
  const db = useSQLiteContext();

  useEffect(() => {
    onChange(db);
    // `SQLiteProvider` closes the database when it unmounts; drop the handle
    // with it so nothing queries a closed connection.
    return () => onChange(null);
  }, [db, onChange]);

  useEffect(() => {
    // The listener is process-wide and fires for every open database, so events
    // are filtered by file: the corpus does not emit any (it is opened without
    // a change listener and is read-only), but a future attached database would.
    const subscription = addDatabaseChangeListener(({ databaseFilePath, tableName }) => {
      if (databaseFilePath.endsWith(USER_DB_NAME)) bumpTable(tableName);
    });
    return () => subscription.remove();
  }, []);

  return null;
}

/**
 * The open user database. Only callable below `<UserDbProvider>`, where it is
 * never null — the provider withholds its children until it is ready.
 */
export function useUserDb(): SQLiteDatabase {
  const db = use(UserDbContext);
  if (!db) throw new Error('useUserDb must be used inside <UserDbProvider>');
  return db;
}

/**
 * A synchronous read, re-run whenever one of `tables` changes.
 *
 * The pattern every hook in this module is built from, and the counterpart to
 * `src/quran/hooks.ts` — with one difference that matters: the corpus never
 * changes, so its hooks are a plain `useMemo`, while everything here has to
 * re-read after a write.
 */
export function useUserQuery<T>(
  tables: readonly string[],
  read: (db: SQLiteDatabase) => T,
  /**
   * Whatever else the read depends on. Primitives only: they are joined into
   * one key rather than spread into the dependency array, because the array has
   * to be a literal of fixed length for the compiler to check it.
   */
  deps: readonly (string | number | boolean | null | undefined)[] = []
): T {
  const db = useUserDb();
  const version = useUserDbVersion(tables);
  const key = deps.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is re-created every render by design; `key` stands in for what it closes over.
  return useMemo(() => read(db), [db, version, key]);
}
