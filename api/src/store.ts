import { newId } from './crypto';
import { ApiError } from './errors';
import type { ItemRow, ListRow } from './lifecycle';

export type ListChanges = Partial<Pick<ListRow, 'title' | 'owner_name' | 'occasion' | 'theme' | 'event_date'>>;
export type ItemChanges = Partial<
  Pick<ItemRow, 'url' | 'title' | 'image_url' | 'site_name' | 'site_icon' | 'price' | 'note' | 'starred'>
>;

const noItem = () => new ApiError('not_found', 'Wish not found');

// Column names come only from the validators' fixed keys, never from the request.
export function assignments(changes: object) {
  const entries = Object.entries(changes);
  return { sql: entries.map(([column]) => `${column} = ?`), values: entries.map(([, value]) => value) };
}

export function findList(db: D1Database, id: string) {
  return db.prepare('SELECT * FROM lists WHERE id = ?').bind(id).first<ListRow>();
}

export async function touchList(db: D1Database, list: ListRow, now: Date): Promise<ListRow> {
  const at = now.toISOString();
  await db.prepare('UPDATE lists SET last_active_at = ? WHERE id = ?').bind(at, list.id).run();
  return { ...list, last_active_at: at };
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
  const item = await db
    .prepare(
      `INSERT INTO items (id, list_id, url, title, image_url, site_name, site_icon, price, note, starred, position)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
         (SELECT COALESCE(MAX(position), -1) + 1 FROM items WHERE list_id = ?2))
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
    )
    .first<ItemRow>();
  return item!;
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

export async function reorderItems(db: D1Database, listId: string, itemIds: string[]) {
  const current = new Set((await listItems(db, listId)).map((item) => item.id));
  const requested = new Set(itemIds);
  const fullSet =
    requested.size === itemIds.length && requested.size === current.size && itemIds.every((id) => current.has(id));
  if (!fullSet) throw new ApiError('bad_request', 'itemIds must list every wish exactly once');
  await db
    .prepare(
      `UPDATE items SET position = (SELECT key FROM json_each(?1) WHERE value = items.id)
       WHERE list_id = ?2 AND id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(itemIds), listId)
    .run();
}

export async function claimItem(
  db: D1Database,
  listId: string,
  itemId: string,
  tokenHash: string,
  name: string | null,
) {
  const { meta } = await db
    .prepare(
      `UPDATE items SET claim_token_hash = ?, claim_name = ?
       WHERE id = ? AND list_id = ? AND claim_token_hash IS NULL`,
    )
    .bind(tokenHash, name, itemId, listId)
    .run();
  if (meta.changes) return;
  await findItem(db, listId, itemId);
  throw new ApiError('conflict', 'Someone is already getting this');
}

export async function unclaimItem(db: D1Database, listId: string, itemId: string, tokenHash: string) {
  const { meta } = await db
    .prepare(
      `UPDATE items SET claim_token_hash = NULL, claim_name = NULL
       WHERE id = ? AND list_id = ? AND claim_token_hash = ?`,
    )
    .bind(itemId, listId, tokenHash)
    .run();
  if (meta.changes) return;
  await findItem(db, listId, itemId);
  throw new ApiError('forbidden', 'This claim token does not match');
}
