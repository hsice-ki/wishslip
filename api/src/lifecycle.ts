import { newId } from './crypto';
import { ApiError } from './errors';
import { assignments, type ListChanges } from './store';

export interface ListRow {
  id: string;
  owner_key_hash: string;
  edit_token_hash: string | null;
  kind: 'main' | 'occasion';
  title: string;
  owner_name: string | null;
  occasion: string | null;
  theme: string;
  event_date: string | null;
  created_at: string;
  updated_at: string;
  last_active_at: string;
}

export interface ItemRow {
  id: string;
  list_id: string;
  url: string | null;
  title: string;
  image_url: string | null;
  site_name: string | null;
  site_icon: string | null;
  price: string | null;
  note: string | null;
  starred: number;
  position: number;
  claim_token_hash: string | null;
  claim_name: string | null;
}

export type Role = 'owner' | 'viewer';
export type NewList = Pick<ListRow, 'kind' | 'title' | 'owner_name' | 'occasion' | 'theme' | 'event_date'>;

const DAY_MS = 86_400_000;
const GRACE_DAYS = 30;
const INACTIVE_YEARS = 2;
const CACHE_TTL_MS = DAY_MS;
// Free plan allows 50 D1 queries per invocation: 1 select, 4 per chunk, 3 cleanup.
const CHUNK_SIZE = 500;
const MAX_CHUNKS = 10;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

function addYears(date: Date, years: number): Date {
  const result = new Date(date);
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result;
}

// Yesterday in UTC is still today somewhere, so a date is over only once it is older than this.
export const earliestOpenDate = (now: Date) => isoDate(addDays(now, -1));

export function isEnded(list: ListRow, now: Date): boolean {
  return list.kind === 'occasion' && list.event_date !== null && list.event_date < earliestOpenDate(now);
}

export function expiresAt(list: ListRow): string {
  if (list.event_date) return addDays(new Date(`${list.event_date}T00:00:00Z`), GRACE_DAYS).toISOString();
  return addYears(new Date(list.last_active_at), INACTIVE_YEARS).toISOString();
}

// Only dated lists can be gone: opening an inactive undated list before the job runs revives it.
export function isGone(list: ListRow, now: Date): boolean {
  return list.event_date !== null && now.toISOString() >= expiresAt(list);
}

export function toList(list: ListRow, now: Date) {
  return {
    id: list.id,
    kind: list.kind,
    title: list.title,
    ownerName: list.owner_name,
    occasion: list.occasion,
    theme: list.theme,
    eventDate: list.event_date,
    ended: isEnded(list, now),
    expiresAt: expiresAt(list),
    createdAt: list.created_at,
    updatedAt: list.updated_at,
  };
}

export function toItem(item: ItemRow, list: ListRow, role: Role, now: Date) {
  const showClaim = item.claim_token_hash !== null && (role === 'viewer' || isEnded(list, now));
  return {
    id: item.id,
    url: item.url,
    title: item.title,
    imageUrl: item.image_url,
    siteName: item.site_name,
    siteIcon: item.site_icon,
    price: item.price,
    note: item.note,
    starred: item.starred === 1,
    position: item.position,
    claim: showClaim ? { taken: true as const, name: item.claim_name } : null,
  };
}

export async function createList(
  db: D1Database,
  fields: NewList,
  ownerKeyHash: string,
  editTokenHash: string,
  now: Date,
): Promise<ListRow> {
  const at = now.toISOString();
  const created = await db
    .prepare(
      `INSERT INTO lists (id, owner_key_hash, edit_token_hash, kind, title, owner_name, occasion, theme,
         event_date, created_at, updated_at, last_active_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?10)
       ON CONFLICT (owner_key_hash) WHERE kind = 'main' DO NOTHING
       RETURNING *`,
    )
    .bind(
      newId(),
      ownerKeyHash,
      editTokenHash,
      fields.kind,
      fields.title,
      fields.owner_name,
      fields.occasion,
      fields.theme,
      fields.event_date,
      at,
    )
    .first<ListRow>();
  if (created) return created;

  const adopted = await db
    .prepare(
      `UPDATE lists SET edit_token_hash = ?1, updated_at = ?2, last_active_at = ?2
       WHERE owner_key_hash = ?3 AND kind = 'main' AND edit_token_hash IS NULL
       RETURNING *`,
    )
    .bind(editTokenHash, at, ownerKeyHash)
    .first<ListRow>();
  if (adopted) return adopted;

  throw new ApiError('conflict', 'This device already has a main wishlist');
}

// An ended list has shown its claims, so moving its date would hide them again for another round.
export function assertDateEditable(list: ListRow, requested: unknown, now: Date): void {
  if (requested !== undefined && requested !== list.event_date && isEnded(list, now)) {
    throw new ApiError('conflict', 'This list has ended: keep it, move its wishes or delete it');
  }
}

export async function updateList(db: D1Database, list: ListRow, changes: ListChanges, now: Date): Promise<ListRow> {
  const date = changes.event_date;
  // With claims, a date before tomorrow would reveal them within a day of the edit.
  const needsNoClaims = typeof date === 'string' && date < isoDate(addDays(now, 1));
  const guard = needsNoClaims
    ? 'AND NOT EXISTS (SELECT 1 FROM items WHERE list_id = lists.id AND claim_token_hash IS NOT NULL)'
    : '';
  const { sql, values } = assignments({ ...changes, updated_at: now.toISOString() });
  // The guard sits in the UPDATE so a claim cannot land between the check and the write.
  const updated = await db
    .prepare(`UPDATE lists SET ${sql.join(', ')} WHERE id = ? ${guard} RETURNING *`)
    .bind(...values, list.id)
    .first<ListRow>();
  if (updated) return updated;
  if (needsNoClaims) throw new ApiError('bad_request', 'eventDate must be tomorrow or later for this list');
  throw new ApiError('not_found', 'List not found');
}

export async function keepList(db: D1Database, list: ListRow, now: Date): Promise<ListRow> {
  if (!isEnded(list, now)) throw new ApiError('conflict', 'This list has not ended');
  const at = now.toISOString();
  const kept = await db
    .prepare('UPDATE lists SET event_date = NULL, updated_at = ?1, last_active_at = ?1 WHERE id = ?2 RETURNING *')
    .bind(at, list.id)
    .first<ListRow>();
  if (!kept) throw new ApiError('not_found', 'List not found');
  return kept;
}

interface Move {
  sourceId: string;
  ownerKeyHash: string;
}

interface TransferOptions {
  mainEditTokenHash: string | null;
  // The daily job passes false so it never creates an empty main list nobody asked for.
  createIfEmpty: boolean;
}

// Set-based so the query count does not grow with the number of lists. Run inside one batch (one
// transaction), so a claim cannot land between the move and the delete. Earlier moves go first.
function transferStatements(db: D1Database, moves: Move[], options: TransferOptions, now: Date) {
  const at = now.toISOString();
  const json = JSON.stringify(moves.map((move) => ({ ...move, newMainId: newId() })));
  return [
    db
      .prepare(
        `INSERT INTO lists (id, owner_key_hash, edit_token_hash, kind, title, owner_name, theme,
           created_at, updated_at, last_active_at)
         SELECT move.value ->> 'newMainId', move.value ->> 'ownerKeyHash', ?2, 'main', 'My wishlist',
           source.owner_name, 'plain', ?3, ?3, ?3
         FROM json_each(?1) AS move JOIN lists AS source ON source.id = move.value ->> 'sourceId'
         WHERE ?4 OR EXISTS (SELECT 1 FROM items WHERE list_id = source.id AND claim_token_hash IS NULL)
         ORDER BY move.key
         ON CONFLICT (owner_key_hash) WHERE kind = 'main' DO NOTHING`,
      )
      .bind(json, options.mainEditTokenHash, at, options.createIfEmpty ? 1 : 0),
    // Receiving wishes counts as activity, or the inactivity step could delete them.
    db
      .prepare(
        `UPDATE lists SET updated_at = ?2, last_active_at = ?2
         WHERE kind = 'main' AND owner_key_hash IN (
           SELECT move.value ->> 'ownerKeyHash' FROM json_each(?1) AS move
           JOIN items ON items.list_id = move.value ->> 'sourceId' AND items.claim_token_hash IS NULL)`,
      )
      .bind(json, at),
    db
      .prepare(
        `UPDATE items SET list_id = moved.main_id, position = moved.position
         FROM (
           SELECT wish.id AS item_id, main.id AS main_id,
             (SELECT COALESCE(MAX(position), -1) FROM items WHERE list_id = main.id)
               + ROW_NUMBER() OVER (PARTITION BY main.id ORDER BY move.key, wish.position, wish.id) AS position
           FROM json_each(?1) AS move
           JOIN items AS wish ON wish.list_id = move.value ->> 'sourceId' AND wish.claim_token_hash IS NULL
           JOIN lists AS main ON main.owner_key_hash = move.value ->> 'ownerKeyHash' AND main.kind = 'main'
         ) AS moved
         WHERE items.id = moved.item_id`,
      )
      .bind(json),
    db.prepare("DELETE FROM lists WHERE id IN (SELECT value ->> 'sourceId' FROM json_each(?1))").bind(json),
  ];
}

export async function moveToMain(
  db: D1Database,
  list: ListRow,
  ownerKeyHash: string,
  mainEditTokenHash: string,
  now: Date,
) {
  // Moving early would show the owner which wishes are claimed.
  if (!isEnded(list, now)) throw new ApiError('conflict', 'This list has not ended');
  const move = { sourceId: list.id, ownerKeyHash };
  const [created, , moved, , main] = await db.batch<{ id: string }>([
    ...transferStatements(db, [move], { mainEditTokenHash, createIfEmpty: true }, now),
    db.prepare("SELECT id FROM lists WHERE owner_key_hash = ? AND kind = 'main'").bind(ownerKeyHash),
  ]);
  return {
    mainListId: main.results[0]!.id,
    moved: moved.meta.changes,
    created: created.meta.changes > 0,
  };
}

// Ended is derived from eventDate on read, so the contract's "mark ended" step needs no write.
export async function runDailyJob(db: D1Database, now: Date): Promise<void> {
  // shortcut: at most 5000 lists a run, the rest wait a day; use Queues if one date ever expires more.
  const { results: expired } = await db
    .prepare(
      `SELECT id AS sourceId, owner_key_hash AS ownerKeyHash FROM lists
       WHERE kind = 'occasion' AND event_date <= ?1 ORDER BY event_date, created_at, id LIMIT ?2`,
    )
    .bind(isoDate(addDays(now, -GRACE_DAYS)), CHUNK_SIZE * MAX_CHUNKS)
    .all<Move>();

  for (let start = 0; start < expired.length; start += CHUNK_SIZE) {
    const chunk = expired.slice(start, start + CHUNK_SIZE);
    try {
      await db.batch(transferStatements(db, chunk, { mainEditTokenHash: null, createIfEmpty: false }, now));
    } catch (error) {
      console.error('auto-move failed', chunk[0].sourceId, chunk.length, error);
    }
  }

  await db.batch([
    db
      .prepare('DELETE FROM lists WHERE event_date IS NULL AND last_active_at <= ?1')
      .bind(addYears(now, -INACTIVE_YEARS).toISOString()),
    db
      .prepare('DELETE FROM unfurl_cache WHERE fetched_at <= ?1')
      .bind(new Date(now.getTime() - CACHE_TTL_MS).toISOString()),
    db
      .prepare('DELETE FROM rate_limits WHERE window_start <= ?1')
      .bind(new Date(now.getTime() - DAY_MS / 24).toISOString()),
  ]);
}
