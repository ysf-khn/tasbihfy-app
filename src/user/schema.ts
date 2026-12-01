/**
 * The writable user database (spec §4.4).
 *
 * The whole of §4.4 is created here, in one migration, including the tables
 * that no code writes to yet — bookmarks (M3), the prayer log (M5), dua
 * favourites (M6). That is the point of landing this in M2: the schema is
 * decided once, at the milestone that needs the database anyway, rather than
 * three times after the counter, the reader and the prayer log have each
 * invented their own state. The table list is the spec's, not a guess.
 *
 * Three conventions hold across every table, and all three exist for §7:
 *
 * - **Text primary keys** (`src/user/id.ts`), so a row means the same thing on
 *   every device and a merge never has to renumber anything.
 * - **`updated_at` on every row**, epoch ms. Merges are last-write-wins per row
 *   by timestamp comparison, never whole-table overwrites — which is what makes
 *   both restore-from-backup and optional account sync safe.
 * - **Deletes are tombstones** (`deleted_at`), because a merge that only unions
 *   rows would otherwise resurrect everything the user has ever deleted. Reads
 *   filter them; nothing but a purge removes a row.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_GOALS } from './goals';
import { newId } from './id';
import { COLLECTION_PRESETS, DHIKR_PRESETS } from './presets';
import { DEFAULT_PRACTICES } from './types';

/** File name in the app's SQLite directory. Never an asset — this one is created. */
export const USER_DB_NAME = 'tasbihfy.db';

/** Every table a hook can watch. Names, not strings scattered through queries. */
export const USER_TABLES = {
  dhikrs: 'dhikrs',
  dhikrSessions: 'dhikr_sessions',
  activity: 'activity',
  dailySummary: 'daily_summary',
  goals: 'goals',
  profile: 'profile',
  prayerLog: 'prayer_log',
  bookmarks: 'quran_bookmarks',
  lastRead: 'last_read',
  duaFavorites: 'dua_favorites',
  settings: 'settings_snapshot',
  readingPages: 'reading_pages',
  khatma: 'khatma',
  collections: 'collections',
  collectionItems: 'collection_items',
} as const;

/** Bumped by adding a migration below, never by editing one that has shipped. */
export const USER_SCHEMA_VERSION = 3;

const MIGRATION_1 = `
-- §6.3. A dhikr the user counts. The shipped set is seeded below as ordinary
-- rows, so renaming, retargeting or deleting one behaves like any other.
CREATE TABLE dhikrs (
  id              TEXT    PRIMARY KEY NOT NULL,
  name            TEXT    NOT NULL,
  arabic          TEXT,
  transliteration TEXT,
  translation     TEXT,
  target          INTEGER NOT NULL,
  favorite        INTEGER NOT NULL DEFAULT 0,
  preset_key      TEXT    UNIQUE,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  deleted_at      INTEGER
);
CREATE INDEX dhikrs_order ON dhikrs (deleted_at, favorite DESC, sort_order);

-- §6.3. One sitting with one dhikr. Written on every tap, so every statement
-- against it is by primary key.
CREATE TABLE dhikr_sessions (
  id           TEXT    PRIMARY KEY NOT NULL,
  dhikr_id     TEXT    NOT NULL REFERENCES dhikrs (id),
  count        INTEGER NOT NULL DEFAULT 0,
  -- The target as it was during this sitting. Retargeting the dhikr later must
  -- not rewrite what a past session was measured against.
  target       INTEGER NOT NULL,
  started_at   INTEGER NOT NULL,
  completed_at INTEGER,
  day_key      TEXT    NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX dhikr_sessions_day ON dhikr_sessions (day_key);
CREATE INDEX dhikr_sessions_dhikr ON dhikr_sessions (dhikr_id, started_at DESC);

-- §4.4 activity ledger. Append-only: rows are inserted and, for a sitting still
-- in progress, updated in place — never deleted. day_key is denormalised at
-- write time from that day's Fajr (§6.7); deriving it at read time would
-- silently re-bucket history the first time the user crosses a timezone.
CREATE TABLE activity (
  id         TEXT    PRIMARY KEY NOT NULL,
  kind       TEXT    NOT NULL,
  at         INTEGER NOT NULL,
  day_key    TEXT    NOT NULL,
  surah      INTEGER,
  ayah       INTEGER,
  count      INTEGER NOT NULL DEFAULT 0,
  seconds    INTEGER NOT NULL DEFAULT 0,
  source     TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX activity_day ON activity (day_key, kind);
CREATE INDEX activity_kind_at ON activity (kind, at DESC);

-- §4.4 rollup. One row per day, written in the same transaction as the activity
-- row that changed it, because Home renders with no skeleton (§9) and mounts on
-- every cold start (§6.1) — its stats have to be one row read, never an
-- aggregate over a log that grows for years.
CREATE TABLE daily_summary (
  day_key       TEXT    PRIMARY KEY NOT NULL,
  ayahs         INTEGER NOT NULL DEFAULT 0,
  pages         INTEGER NOT NULL DEFAULT 0,
  seconds       INTEGER NOT NULL DEFAULT 0,
  dhikr_count   INTEGER NOT NULL DEFAULT 0,
  prayers       INTEGER NOT NULL DEFAULT 0,
  -- Comma-separated practice names, sorted. Which ones, not how many: the
  -- lattice year needs the fraction and Home needs the names.
  practices_met TEXT    NOT NULL DEFAULT '',
  updated_at    INTEGER NOT NULL
);

-- §6.7. Per practice, against the user's own minimum. There is no global goal
-- and no global streak.
CREATE TABLE goals (
  practice   TEXT    PRIMARY KEY NOT NULL,
  target     INTEGER NOT NULL,
  unit       TEXT    NOT NULL,
  set_at     INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- §6.12. The practices chosen at onboarding and their order on Home. It does
-- not change the tab bar — see §6.1 for why that line is drawn where it is.
CREATE TABLE profile (
  practice   TEXT    PRIMARY KEY NOT NULL,
  position   INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- M5 (§6.5). Tap-to-mark, five a day, bucketed by the same Fajr day key.
CREATE TABLE prayer_log (
  id         TEXT    PRIMARY KEY NOT NULL,
  day_key    TEXT    NOT NULL,
  prayer     TEXT    NOT NULL,
  prayed_at  INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE (day_key, prayer)
);

-- M3 (§6.4).
CREATE TABLE quran_bookmarks (
  id         TEXT    PRIMARY KEY NOT NULL,
  verse_id   INTEGER NOT NULL,
  surah      INTEGER NOT NULL,
  ayah       INTEGER NOT NULL,
  note       TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX quran_bookmarks_verse ON quran_bookmarks (verse_id) WHERE deleted_at IS NULL;

-- M3 (§6.4). One row per surah; the most recent of them is Home's resume slot.
-- src/quran/position.ts writes it.
CREATE TABLE last_read (
  surah      INTEGER PRIMARY KEY NOT NULL,
  ayah       INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- M6 (§6.6).
CREATE TABLE dua_favorites (
  id         TEXT    PRIMARY KEY NOT NULL,
  dua_key    TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

-- M7 (§4.4, §7). A mirror of the MMKV prefs, so a backup restores settings too.
CREATE TABLE settings_snapshot (
  key        TEXT PRIMARY KEY NOT NULL,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

/**
 * M3 (§6.7, §6.11). What reading writes beyond the ledger row.
 *
 * Both tables exist because a page number and a khatma are *coverage*
 * questions, and the ledger answers volume questions. "How many ayahs today" is
 * a sum; "which pages" and "how far through the mushaf" are sets, and summing a
 * set counts a page twice the second time it is opened.
 */
const MIGRATION_2 = `
-- Which mushaf pages a practice touched on a day, one row per page.
--
-- The page number is denormalised at write time, exactly as day_key is: a page
-- is a property of the *layout* (§6.11), so a reader who switches layouts
-- afterwards must not silently rewrite what they read last month. What the row
-- records is that a page was read, under whatever mushaf was open at the time.
--
-- Empty for as long as no layout is bundled, which is the honest answer: with
-- no layout there is no page to have read.
CREATE TABLE reading_pages (
  day_key    TEXT    NOT NULL,
  kind       TEXT    NOT NULL,
  page       INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day_key, kind, page)
) WITHOUT ROWID;

-- §6.7's khatma: a real religious milestone rather than an invented badge, and
-- the app's only long-horizon marker.
--
-- Coverage is a bitmap rather than a pointer, because a khatma is not a
-- position: people read out of order, re-read, and pick up where a plan put
-- them. 6,236 ayahs is 780 bytes and 604 pages is 76, so the exact answer costs
-- less than the approximate one would. ayahs and pages are the popcounts,
-- kept in step in the same transaction so nothing has to count bits to render.
--
-- Bits are only ever set. §6.7: never un-count anything.
CREATE TABLE khatma (
  id             TEXT    PRIMARY KEY NOT NULL,
  started_at     INTEGER NOT NULL,
  completed_at   INTEGER,
  covered_verses BLOB    NOT NULL,
  covered_pages  BLOB    NOT NULL,
  ayahs          INTEGER NOT NULL DEFAULT 0,
  pages          INTEGER NOT NULL DEFAULT 0,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX khatma_open ON khatma (completed_at, started_at DESC);
`;

/**
 * §6.9's collections and playlists, which are one thing rather than two.
 *
 * The spec says the built-in collections "play as playlists", so they are not a
 * separate concept with a separate table — they are seeded rows with a
 * `preset_key`, exactly as the shipped dhikrs are. Everything that follows from
 * that is deliberate:
 *
 * - **A plan can point at one.** §6.7's plans (M6) are "a thin frame over 6.9's
 *   collections", and Friday's Al-Kahf is the same object whether it is read or
 *   listened to. A stable `preset_key` is what a plan stores, because a uuid
 *   differs per device and a name can be edited.
 * - **An item is an ayah range, not a surah.** §6.9 asks for "any ayah ranges",
 *   and a surah is simply a range that happens to start at ayah 1 — so Al-Kahf,
 *   Juz 'Amma and "Ayatul Kursi + the last two of Al-Baqarah" are all the same
 *   shape, and a user playlist needs no second kind of row.
 * - **Ranges are verse keys, never verse ids.** §6.11's rule, and also a
 *   practical one: this migration runs with no corpus connection open, so an
 *   id-based range could not be seeded. The corpus resolves a key to an id when
 *   the queue is built.
 * - **`position` is sparse, with gaps.** Reordering by rewriting every row
 *   would turn one drag into N rows all claiming a new `updated_at`, and §7.3
 *   merges last-write-wins per row — so a reorder on one device would fight a
 *   reorder on another across the whole playlist instead of in one place. A
 *   move writes the single row that moved, at the midpoint of its neighbours.
 */
const MIGRATION_3 = `
CREATE TABLE collections (
  id         TEXT    PRIMARY KEY NOT NULL,
  name       TEXT    NOT NULL,
  -- Set for the shipped collections, NULL for anything the user made. UNIQUE
  -- so a merge can never land two copies of the same shipped row.
  preset_key TEXT    UNIQUE,
  -- 'friday', 'night', or NULL. The occasion is why the set exists (6.9), and
  -- it is what lets Home surface the right one on the right day without a
  -- second table of rules.
  occasion   TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX collections_order ON collections (deleted_at, sort_order);

CREATE TABLE collection_items (
  id            TEXT    PRIMARY KEY NOT NULL,
  collection_id TEXT    NOT NULL,
  -- An inclusive ayah range, as verse keys. first and last may name different
  -- surahs: Juz 'Amma is one range from 78:1 to 114:6.
  first_surah   INTEGER NOT NULL,
  first_ayah    INTEGER NOT NULL,
  last_surah    INTEGER NOT NULL,
  last_ayah     INTEGER NOT NULL,
  -- Sparse. See the note above on why a reorder must write one row.
  position      INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX collection_items_order
  ON collection_items (collection_id, deleted_at, position);
`;

/** Ordered by target version; index 0 takes the database from 0 to 1. */
const MIGRATIONS: readonly ((db: SQLiteDatabase) => void)[] = [
  (db) => {
    db.execSync(MIGRATION_1);
    seedPresetDhikrs(db);
    seedDefaultProfile(db);
  },
  (db) => db.execSync(MIGRATION_2),
  (db) => {
    db.execSync(MIGRATION_3);
    seedPresetCollections(db);
  },
];

/**
 * The shipped collections (§6.9), as ordinary rows.
 *
 * `ORDER_GAP` is the spacing the sparse `position` column starts at: a item
 * dropped between two neighbours takes the midpoint, and only a collection
 * reordered into the same gap about ten times needs the positions rewritten.
 */
export const ORDER_GAP = 1024;

function seedPresetCollections(db: SQLiteDatabase): void {
  const now = Date.now();
  COLLECTION_PRESETS.forEach((preset, index) => {
    const id = newId();
    db.runSync(
      `INSERT INTO collections
         (id, name, preset_key, occasion, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, preset.name, preset.key, preset.occasion, index, now, now]
    );
    preset.ranges.forEach((range, position) => {
      db.runSync(
        `INSERT INTO collection_items
           (id, collection_id, first_surah, first_ayah, last_surah, last_ayah,
            position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          id,
          range.firstSurah,
          range.firstAyah,
          range.lastSurah,
          range.lastAyah,
          (position + 1) * ORDER_GAP,
          now,
          now,
        ]
      );
    });
  });
}

function seedPresetDhikrs(db: SQLiteDatabase): void {
  const now = Date.now();
  const statement = db.prepareSync(
    `INSERT INTO dhikrs
       (id, name, arabic, transliteration, translation, target, preset_key, sort_order,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  try {
    DHIKR_PRESETS.forEach((preset, index) => {
      statement
        .executeSync([
          newId(),
          preset.name,
          preset.arabic,
          preset.transliteration,
          preset.translation,
          preset.target,
          preset.key,
          index,
          now,
          now,
        ])
        .resetSync();
    });
  } finally {
    statement.finalizeSync();
  }
}

/**
 * The profile and goals a user who skips onboarding starts with (§6.12 rule 1:
 * it never blocks, and skipping leaves the app fully usable on the defaults).
 *
 * Seeding rather than falling back at read time is what lets onboarding's
 * practice picker open with something already chosen, and what lets Settings
 * treat "never onboarded" and "onboarded and kept the defaults" as the same
 * state — which they are.
 */
function seedDefaultProfile(db: SQLiteDatabase): void {
  const now = Date.now();
  DEFAULT_PRACTICES.forEach((practice, position) => {
    db.runSync('INSERT INTO profile (practice, position, updated_at) VALUES (?, ?, ?)', [
      practice,
      position,
      now,
    ]);
    const goal = DEFAULT_GOALS[practice];
    db.runSync(
      'INSERT INTO goals (practice, target, unit, set_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [practice, goal.target, goal.unit, now, now]
    );
  });
}

/**
 * Brings the database up to `USER_SCHEMA_VERSION`.
 *
 * Each step runs in its own transaction, so a migration that fails leaves
 * `user_version` at the last one that succeeded rather than at a version whose
 * tables only half exist. `PRAGMA user_version` cannot be parameterised, which
 * is why it is interpolated — the value is a module constant, never input.
 */
export function migrateUserDb(db: SQLiteDatabase): void {
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version > USER_SCHEMA_VERSION) {
    throw new Error(
      `The user database is at schema v${version}, newer than this build's ` +
        `v${USER_SCHEMA_VERSION}. Downgrading would drop data it does not know about.`
    );
  }

  while (version < USER_SCHEMA_VERSION) {
    const migration = MIGRATIONS[version];
    db.withTransactionSync(() => {
      migration(db);
      db.execSync(`PRAGMA user_version = ${version + 1}`);
    });
    version += 1;
  }
}
