import { newId } from './crypto';
import { ApiError } from './errors';
import { assignments, MAX_WISHES, type ItemChanges, type ItemRow, type ListRow } from './rows';

const noItem = () => new ApiError('not_found', 'Wish not found');

export function findList(db: D1Database, id: string) {
  return db.prepare('SELECT * FROM lists WHERE id = ?').bind(id).first<ListRow>();
}

export async function deleteList(db: D1Database, id: string) {
  await db.prepare('DELETE FROM lists WHERE id = ?').bind(id).run();
}

export async function listItems(db: D1Database, listId: string) {
  const { results } = await db
    .prepare('SELECT * FROM items WHERE list_id = ? ORDER BY starred DESC, position, id')
    .bind(listId)
    .all<ItemRow>();
  return results;
}

export async function findItem(db: D1Database, listId: string, itemId: string): Promise<ItemRow> {
  const item = await db
    .prepare('SELECT * FROM items WHERE id = ? AND list_id = ?')
    .bind(itemId, listId)
    .first<ItemRow>();
  if (!item) throw noItem();
  return item;
}

export async function addItem(db: D1Database, listId: string, fields: ItemChanges & { title: string }) {
  // The cap is part of the insert so parallel requests cannot pass it together.
  const item = await db
    .prepare(
      `INSERT INTO items (id, list_id, url, title, image_url, site_name, site_icon, price, note, starred, position)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
         (SELECT COALESCE(MAX(position), -1) + 1 FROM items WHERE list_id = ?2)
       WHERE (SELECT COUNT(*) FROM items WHERE list_id = ?2) < ?11
       RETURNING *`,
    )
    .bind(
      newId(),
      listId,
      fields.url ?? null,
      fields.title,
      fields.image_url ?? null,
      fields.site_name ?? null,
      fields.site_icon ?? null,
      fields.price ?? null,
      fields.note ?? null,
      fields.starred ?? 0,
      MAX_WISHES,
    )
    .first<ItemRow>();
  if (!item) throw new ApiError('conflict', 'This list is full');
  return item;
}

export async function updateItem(db: D1Database, listId: string, itemId: string, changes: ItemChanges) {
  if (Object.keys(changes).length === 0) return findItem(db, listId, itemId);
  const { sql, values } = assignments(changes);
  const item = await db
    .prepare(`UPDATE items SET ${sql.join(', ')} WHERE id = ? AND list_id = ? RETURNING *`)
    .bind(...values, itemId, listId)
    .first<ItemRow>();
  if (!item) throw noItem();
  return item;
}

export async function deleteItem(db: D1Database, listId: string, itemId: string) {
  const { meta } = await db.prepare('DELETE FROM items WHERE id = ? AND list_id = ?').bind(itemId, listId).run();
  if (!meta.changes) throw noItem();
}

export async function reorderItems(
  db: D1Database,
  listId: string,
  itemIds: string[],
  charge: (cost: number) => Promise<boolean>,
) {
  const current = new Map((await listItems(db, listId)).map((item) => [item.id, item.position]));
  const requested = new Set(itemIds);
  const fullSet =
    requested.size === itemIds.length && requested.size === current.size && itemIds.every((id) => current.has(id));
  if (!fullSet) throw new ApiError('bad_request', 'itemIds must list every wish exactly once');
  const changed = itemIds.filter((id, index) => current.get(id) !== index).length;
  // The cost is the rows this call writes: moved wishes, the list row and the rate-limit counter.
  if (!(await charge(changed + 2))) throw new ApiError('rate_limited', 'Too many requests, try again later');
  if (changed === 0) return;
  // The unary plus keeps SQLite off the list index, so each id is one primary key lookup.
  await db
    .prepare(
      `UPDATE items SET position = wanted.key FROM json_each(?1) AS wanted
       WHERE items.id = wanted.value AND +items.list_id = ?2 AND items.position != wanted.key`,
    )
    .bind(JSON.stringify(itemIds), listId)
    .run();
}
