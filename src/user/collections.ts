/**
 * Collections and playlists (spec §6.9), which are one thing (§4.4).
 *
 * §6.9's built-in sets "play as playlists", so there is no second concept here:
 * a collection is a name and an ordered list of inclusive ayah ranges, and the
 * shipped ones differ from a user's only by carrying a `presetKey`. The schema
 * note in `schema.ts` has the reasoning; this module is the surface.
 *
 * Two things it deliberately does not do:
 *
 * - **It does not resolve a range to ayahs.** That needs the corpus, and
 *   `src/user/` never opens it — the two databases stay apart (§4.4). A caller
 *   with both open turns a range into a queue; `rangeBounds` below says what to
 *   ask the corpus for.
 * - **It does not know about juz.** §6.9 lists "Juz 1–30" among the built-ins,
 *   but juz boundaries already live in `quran.db` and a copy here could
 *   disagree with them. Listen lists juz from the corpus; this table holds the
 *   sets the corpus cannot express.
 *
 * Writes are synchronous and reactive through `enableChangeListener`, like the
 * rest of `src/user/` — a hook over these tables re-reads when one changes.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

import { newId } from './id';
import { ORDER_GAP, USER_TABLES } from './schema';


/**
 * The tables a hook over collections watches. A **module-level constant** — a
 * fresh array would re-subscribe on every render (§4.4).
 */
export const COLLECTION_TABLES = [USER_TABLES.collections, USER_TABLES.collectionItems] as const;

export interface CollectionItem {
  id: string;
  collectionId: string;
  /** Inclusive, as verse keys. The ends may name different surahs. */
  firstSurah: number;
  firstAyah: number;
  lastSurah: number;
  lastAyah: number;
  position: number;
}

export interface Collection {
  id: string;
  name: string;
  /** Set for the shipped sets, null for anything the user made. */
  presetKey: string | null;
  /** `'friday'`, `'night'`, or null — §6.9's parentheticals. */
  occasion: string | null;
  sortOrder: number;
  items: CollectionItem[];
}

type CollectionRow = {
  id: string;
  name: string;
  preset_key: string | null;
  occasion: string | null;
  sort_order: number;
};

type ItemRow = {
  id: string;
  collection_id: string;
  first_surah: number;
  first_ayah: number;
  last_surah: number;
  last_ayah: number;
  position: number;
};

const toItem = (row: ItemRow): CollectionItem => ({
  id: row.id,
  collectionId: row.collection_id,
  firstSurah: row.first_surah,
  firstAyah: row.first_ayah,
  lastSurah: row.last_surah,
  lastAyah: row.last_ayah,
  position: row.position,
});

/**
 * Every collection with its items, in order.
 *
 * Two queries rather than a join and a group-by: the item count across every
 * collection a person is realistically going to have is small, and two flat
 * reads are easier to keep correct than a join that has to survive a
 * collection with no items (which is a real state — a playlist is created
 * empty).
 */
export function getCollections(db: SQLiteDatabase): Collection[] {
  const rows = db.getAllSync<CollectionRow>(
    `SELECT id, name, preset_key, occasion, sort_order
       FROM collections WHERE deleted_at IS NULL ORDER BY sort_order, created_at`
  );
  const items = db.getAllSync<ItemRow>(
    `SELECT * FROM collection_items WHERE deleted_at IS NULL ORDER BY position`
  );

  const byCollection = new Map<string, CollectionItem[]>();
  for (const row of items) {
    const list = byCollection.get(row.collection_id) ?? [];
    list.push(toItem(row));
    byCollection.set(row.collection_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    presetKey: row.preset_key,
    occasion: row.occasion,
    sortOrder: row.sort_order,
    items: byCollection.get(row.id) ?? [],
  }));
}

/** One collection by its stable key — what a plan (§6.7, M6) stores. */
export function getCollectionByKey(db: SQLiteDatabase, presetKey: string): Collection | null {
  const row = db.getFirstSync<CollectionRow>(
    `SELECT id, name, preset_key, occasion, sort_order
       FROM collections WHERE preset_key = ? AND deleted_at IS NULL`,
    [presetKey]
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    presetKey: row.preset_key,
    occasion: row.occasion,
    sortOrder: row.sort_order,
    items: db
      .getAllSync<ItemRow>(
        `SELECT * FROM collection_items
          WHERE collection_id = ? AND deleted_at IS NULL ORDER BY position`,
        [row.id]
      )
      .map(toItem),
  };
}

export function createCollection(db: SQLiteDatabase, name: string): string {
  const now = Date.now();
  const id = newId();
  const next = db.getFirstSync<{ n: number | null }>(
    'SELECT MAX(sort_order) AS n FROM collections'
  );
  db.runSync(
    `INSERT INTO collections (id, name, preset_key, occasion, sort_order, created_at, updated_at)
     VALUES (?, ?, NULL, NULL, ?, ?, ?)`,
    [id, name, (next?.n ?? 0) + 1, now, now]
  );
  return id;
}

export function renameCollection(db: SQLiteDatabase, id: string, name: string): void {
  db.runSync('UPDATE collections SET name = ?, updated_at = ? WHERE id = ?', [
    name,
    Date.now(),
    id,
  ]);
}

/**
 * A tombstone, never a delete (§4.4). A merge that only unions rows would
 * otherwise resurrect every playlist the user has ever thrown away.
 *
 * The items are left alone: reads filter by the parent, so tombstoning the
 * collection hides them, and writing N more rows would be N more merge
 * conflicts for one gesture.
 */
export function deleteCollection(db: SQLiteDatabase, id: string): void {
  const now = Date.now();
  db.runSync('UPDATE collections SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
}

/** Appends a range. A whole surah is just `(s, 1)` to `(s, versesCount)`. */
export function addRange(
  db: SQLiteDatabase,
  collectionId: string,
  range: { firstSurah: number; firstAyah: number; lastSurah: number; lastAyah: number }
): string {
  const now = Date.now();
  const id = newId();
  const last = db.getFirstSync<{ n: number | null }>(
    'SELECT MAX(position) AS n FROM collection_items WHERE collection_id = ?',
    [collectionId]
  );
  db.runSync(
    `INSERT INTO collection_items
       (id, collection_id, first_surah, first_ayah, last_surah, last_ayah,
        position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      collectionId,
      range.firstSurah,
      range.firstAyah,
      range.lastSurah,
      range.lastAyah,
      (last?.n ?? 0) + ORDER_GAP,
      now,
      now,
    ]
  );
  return id;
}

export function removeItem(db: SQLiteDatabase, id: string): void {
  const now = Date.now();
  db.runSync('UPDATE collection_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [
    now,
    now,
    id,
  ]);
}

/**
 * Moves `id` to sit between two neighbours, writing **one row**.
 *
 * This is the whole reason `position` is sparse. The obvious implementation —
 * renumber the list 0..n and write every row — turns one drag into N rows each
 * claiming a fresh `updated_at`, and §7.3 merges last-write-wins per row. Two
 * devices reordering different parts of the same playlist would then overwrite
 * each other's entire list rather than each other's one moved item.
 *
 * Pass the ids the item is being dropped between; either may be null at the
 * ends. When the gap between two neighbours has closed — which takes about ten
 * drops into the same place — the list is respaced and that one call writes
 * every row, which is the rare case rather than the usual one.
 */
export function moveItem(
  db: SQLiteDatabase,
  collectionId: string,
  id: string,
  between: { afterId: string | null; beforeId: string | null }
): void {
  const positionOf = (itemId: string | null): number | null => {
    if (!itemId) return null;
    const row = db.getFirstSync<{ position: number }>(
      'SELECT position FROM collection_items WHERE id = ?',
      [itemId]
    );
    return row?.position ?? null;
  };

  const after = positionOf(between.afterId);
  const before = positionOf(between.beforeId);

  let target: number;
  if (after === null && before === null) target = ORDER_GAP;
  else if (after === null) target = (before as number) - ORDER_GAP;
  else if (before === null) target = after + ORDER_GAP;
  else target = Math.floor((after + before) / 2);

  // The gap has closed: no integer sits between the neighbours. Respace, then
  // place. Rare by construction, which is what makes the common path one write.
  if ((after !== null && target <= after) || (before !== null && target >= before)) {
    respace(db, collectionId);
    moveItem(db, collectionId, id, between);
    return;
  }

  db.runSync('UPDATE collection_items SET position = ?, updated_at = ? WHERE id = ?', [
    target,
    Date.now(),
    id,
  ]);
}

function respace(db: SQLiteDatabase, collectionId: string): void {
  const now = Date.now();
  const rows = db.getAllSync<{ id: string }>(
    `SELECT id FROM collection_items
      WHERE collection_id = ? AND deleted_at IS NULL ORDER BY position`,
    [collectionId]
  );
  db.withTransactionSync(() => {
    rows.forEach((row, index) => {
      db.runSync('UPDATE collection_items SET position = ?, updated_at = ? WHERE id = ?', [
        (index + 1) * ORDER_GAP,
        now,
        row.id,
      ]);
    });
  });
}

/**
 * What to ask the corpus for, to turn a range into ayahs.
 *
 * The range is stored as verse keys and the corpus indexes by verse id, so this
 * is the one place the two representations meet. Kept here, next to the rows it
 * describes, so a caller does not have to remember that `last` is inclusive.
 */
export function rangeBounds(item: CollectionItem): {
  first: { surah: number; ayah: number };
  last: { surah: number; ayah: number };
} {
  return {
    first: { surah: item.firstSurah, ayah: item.firstAyah },
    last: { surah: item.lastSurah, ayah: item.lastAyah },
  };
}
