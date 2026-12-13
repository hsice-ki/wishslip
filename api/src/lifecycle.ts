import { newId, sameHash } from './crypto';
import { ApiError } from './errors';
import { assignments, MAX_WISHES, type ItemRow, type ListChanges, type ListRow, type NewList, type Role } from './rows';
import { findItem, findList } from './store';

const DAY_MS = 86_400_000;
const GRACE_DAYS = 30;
const INACTIVE_YEARS = 2;
const MAX_YEARS_AHEAD = 5;
const CACHE_TTL_MS = DAY_MS;
const RETRY_WINDOW_MS = 10 * 60_000;
const CHUNK_SIZE = 500;
// Free plan allows 50 D1 queries per invocation: 1 select, 5 per batch (retries included), 3 cleanup.
const MAX_BATCHES = 9;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

function addYears(date: Date, years: number): Date {
  const result = new Date(date);
  result.setUTCFullYear(result.getUTCFullYear() + years);
  return result;
}

// Yesterday in UTC is still today somewhere, so a date is over only once it is older than this.
const earliestOpenDate = (now: Date) => isoDate(addDays(now, -1));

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

export async function openList(db: D1Database, id: string, now: Date): Promise<ListRow> {
  const list = await findList(db, id);
  if (!list) throw new ApiError('not_found', 'List not found');
  if (isGone(list, now)) throw new ApiError('gone', 'This list has expired');
  return list;
}

function assertDateRange(date: string, earliest: string, now: Date): void {
  if (date < earliest) throw new ApiError('bad_request', `eventDate must be ${earliest} or later`);
  const latest = isoDate(addYears(now, MAX_YEARS_AHEAD));
  if (date > latest) throw new ApiError('bad_request', `eventDate must be ${latest} or earlier`);
}

export async function createList(
  db: D1Database,
  fields: NewList,
  ownerKeyHash: string,
  editTokenHash: string,
  now: Date,
): Promise<ListRow> {
  const at = now.toISOString();
  const retryCutoff = new Date(now.getTime() - RETRY_WINDOW_MS).toISOString();
  // The same owner and token mean an earlier attempt whose response was lost.
  const earlierAttempt = (owner: string, token: string, kind: string, cutoff: string) =>
    `FROM lists WHERE owner_key_hash = ${owner} AND edit_token_hash = ${token} AND kind = ${kind}
       AND (kind = 'main' OR created_at > ${cutoff})`;
  const findEarlier = () =>
    db
      .prepare(`SELECT * ${earlierAttempt('?1', '?2', '?3', '?4')}`)
      .bind(ownerKeyHash, editTokenHash, fields.kind, retryCutoff)
      .first<ListRow>();

  // Looked up before the date check, so a retry that crosses midnight still succeeds.
  const earlier = await findEarlier();
  if (earlier) return earlier;
  if (fields.event_date !== null) assertDateRange(fields.event_date, earliestOpenDate(now), now);

  // The lookup is repeated inside the insert so parallel retries cannot both create a list.
  const created = await db
    .prepare(
      `INSERT INTO lists (id, owner_key_hash, edit_token_hash, kind, title, owner_name, occasion, theme,
         event_date, created_at, updated_at, last_active_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?10
       WHERE NOT EXISTS (SELECT 1 ${earlierAttempt('?2', '?3', '?4', '?11')})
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
      retryCutoff,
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

  const raced = await findEarlier();
  if (raced) return raced;

  throw new ApiError('conflict', 'This device already has a main wishlist');
}

// Records owner activity; wishesChanged also marks the list as updated.
export async function touchList(db: D1Database, list: ListRow, now: Date, wishesChanged = false): Promise<ListRow> {
  const at = now.toISOString();
  const touched = { ...list, last_active_at: at, updated_at: wishesChanged ? at : list.updated_at };
  // Only a wish change writes updated_at, so a read cannot put back an older one.
  await db
    .prepare('UPDATE lists SET last_active_at = ?1, updated_at = COALESCE(?2, updated_at) WHERE id = ?3')
    .bind(at, wishesChanged ? at : null, list.id)
    .run();
  return touched;
}

export async function patchList(db: D1Database, list: ListRow, changes: ListChanges, now: Date): Promise<ListRow> {
  const next = { ...changes };
  // Clients resend the stored date with other edits, even after it has passed.
  if (next.event_date === list.event_date) delete next.event_date;
  if (next.event_date !== undefined) {
    // An ended list has shown its claims, so moving its date would hide them again for another round.
    if (isEnded(list, now)) {
      throw new ApiError('conflict', 'This list has ended: keep it, move its wishes or delete it');
    }
    // Tomorrow at the earliest for every list, so the answer never depends on whether wishes are claimed.
    if (next.event_date !== null) assertDateRange(next.event_date, isoDate(addDays(now, 1)), now);
  }
  const at = now.toISOString();
  const { sql, values } = assignments({ ...next, updated_at: at, last_active_at: at });
  const updated = await db
    .prepare(`UPDATE lists SET ${sql.join(', ')} WHERE id = ? RETURNING *`)
    .bind(...values, list.id)
    .first<ListRow>();
  if (!updated) throw new ApiError('not_found', 'List not found');
  return updated;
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

export async function claimWish(
  db: D1Database,
  list: ListRow,
  itemId: string,
  tokenHash: string,
  name: string | null,
  now: Date,
): Promise<void> {
  // A retry with the stored token succeeds even after the list ended; a new claim never does.
  const item = await findItem(db, list.id, itemId);
  if (sameHash(tokenHash, item.claim_token_hash)) return;
  // A claim made after the date would be deleted with the list when its wishes move.
  if (isEnded(list, now)) throw new ApiError('conflict', 'This list has ended');
  const { meta } = await db
    .prepare(
      `UPDATE items SET claim_token_hash = ?, claim_name = ?
       WHERE id = ? AND list_id = ? AND claim_token_hash IS NULL`,
    )
    .bind(tokenHash, name, itemId, list.id)
    .run();
  if (meta.changes) return;
  // A concurrent retry with the same token may have won the race.
  if (sameHash(tokenHash, (await findItem(db, list.id, itemId)).claim_token_hash)) return;
  throw new ApiError('conflict', 'Someone is already getting this');
}

export async function unclaimWish(db: D1Database, list: ListRow, itemId: string, tokenHash: string): Promise<void> {
  const { meta } = await db
    .prepare(
      `UPDATE items SET claim_token_hash = NULL, claim_name = NULL
       WHERE id = ? AND list_id = ? AND claim_token_hash = ?`,
    )
    .bind(itemId, list.id, tokenHash)
    .run();
  if (meta.changes) return;
  await findItem(db, list.id, itemId);
  throw new ApiError('forbidden', 'This claim token does not match');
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

const SOURCE_IDS = "(SELECT value ->> 'sourceId' FROM json_each(?1))";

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
    // Moves only what fits; each main list is counted once, however many wishes it receives.
    db
      .prepare(
        `UPDATE items SET list_id = moved.main_id, position = moved.position
         FROM (
           WITH moving AS (
             SELECT wish.id AS item_id, main.id AS main_id,
               ROW_NUMBER() OVER (PARTITION BY main.id ORDER BY move.key, wish.position, wish.id) AS seq
             FROM json_each(?1) AS move
             JOIN items AS wish ON wish.list_id = move.value ->> 'sourceId' AND wish.claim_token_hash IS NULL
             JOIN lists AS main ON main.owner_key_hash = move.value ->> 'ownerKeyHash' AND main.kind = 'main'
           ),
           room AS (
             SELECT target.main_id, COUNT(held.id) AS held, COALESCE(MAX(held.position), -1) AS last
             FROM (SELECT DISTINCT main_id FROM moving) AS target
             LEFT JOIN items AS held ON held.list_id = target.main_id
             GROUP BY target.main_id
           )
           SELECT moving.item_id, moving.main_id, room.last + moving.seq AS position
           FROM moving JOIN room ON room.main_id = moving.main_id
           WHERE moving.seq <= ?2 - room.held
         ) AS moved
         WHERE items.id = moved.item_id`,
      )
      .bind(json, MAX_WISHES),
    // A list with a wish that did not fit survives.
    db
      .prepare(
        `DELETE FROM lists WHERE id IN ${SOURCE_IDS}
         AND NOT EXISTS (SELECT 1 FROM items WHERE list_id = lists.id AND claim_token_hash IS NULL)`,
      )
      .bind(json),
  ];
}

export async function moveToMain(
  db: D1Database,
  list: ListRow,
  ownerKeyHash: string,
  mainEditTokenHash: string,
  now: Date,
  // Only a token the client already saved may claim a token-less main list: a lost reply cannot strand it.
  adopt = false,
) {
  // Moving early would show the owner which wishes are claimed.
  if (!isEnded(list, now)) throw new ApiError('conflict', 'This list has not ended');
  const move = { sourceId: list.id, ownerKeyHash };
  const [source, , , , moved, , main, left] = await db.batch<{ id: string; edit_token_hash: string; n: number }>([
    db.prepare('SELECT id FROM lists WHERE id = ?').bind(list.id),
    db
      .prepare(
        `UPDATE lists SET edit_token_hash = ?1, updated_at = ?2, last_active_at = ?2
         WHERE ?3 AND owner_key_hash = ?4 AND kind = 'main' AND edit_token_hash IS NULL
           AND EXISTS (SELECT 1 FROM lists WHERE id = ?5)`,
      )
      .bind(mainEditTokenHash, now.toISOString(), adopt ? 1 : 0, ownerKeyHash, list.id),
    ...transferStatements(db, [move], { mainEditTokenHash, createIfEmpty: true }, now),
    db
      .prepare("SELECT id, edit_token_hash FROM lists WHERE owner_key_hash = ? AND kind = 'main'")
      .bind(ownerKeyHash),
    db.prepare('SELECT COUNT(*) AS n FROM items WHERE list_id = ? AND claim_token_hash IS NULL').bind(list.id),
    db
      .prepare('UPDATE lists SET updated_at = ?1, last_active_at = ?1 WHERE id = ?2')
      .bind(now.toISOString(), list.id),
  ]);
  // Another request removed the list between the lookup and this batch.
  if (!source.results.length) throw new ApiError('not_found', 'List not found');
  return {
    mainListId: main.results[0]!.id,
    moved: moved.meta.changes,
    skipped: left.results[0]!.n,
    // True when the main list was created or adopted with this token, now or on an earlier attempt.
    ownsMain: main.results[0]!.edit_token_hash === mainEditTokenHash,
  };
}

function autoMoveStatements(db: D1Database, moves: Move[], now: Date) {
  const json = JSON.stringify(moves);
  return [
    ...transferStatements(db, moves, { mainEditTokenHash: null, createIfEmpty: false }, now),
    // A list left over because the main list is full becomes ongoing, so its owner can still open it.
    db
      .prepare(
        `UPDATE lists SET event_date = NULL, updated_at = ?2, last_active_at = ?2 WHERE id IN ${SOURCE_IDS}`,
      )
      .bind(json, now.toISOString()),
  ];
}

// Ended is derived from eventDate on read, so the contract's "mark ended" step needs no write.
export async function runDailyJob(db: D1Database, now: Date): Promise<void> {
  // shortcut: at most 4500 lists a run, the rest wait a day; use Queues if one date ever expires more.
  const { results: expired } = await db
    .prepare(
      `SELECT id AS sourceId, owner_key_hash AS ownerKeyHash FROM lists
       WHERE kind = 'occasion' AND event_date <= ?1 ORDER BY event_date, created_at, id LIMIT ?2`,
    )
    .bind(isoDate(addDays(now, -GRACE_DAYS)), CHUNK_SIZE * MAX_BATCHES)
    .all<Move>();

  const queue: Move[][] = [];
  for (let start = 0; start < expired.length; start += CHUNK_SIZE) {
    queue.push(expired.slice(start, start + CHUNK_SIZE));
  }
  for (let batches = 0; batches < MAX_BATCHES && queue.length; batches++) {
    const chunk = queue.shift()!;
    try {
      await db.batch(autoMoveStatements(db, chunk, now));
    } catch (error) {
      console.error('auto-move failed', chunk[0].sourceId, chunk.length, error);
      // Halves go to the back so one bad list cannot hold up the rest.
      const half = Math.ceil(chunk.length / 2);
      if (chunk.length > 1) queue.push(chunk.slice(0, half), chunk.slice(half));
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
      .bind(new Date(now.getTime() - DAY_MS).toISOString()),
  ]);
}
