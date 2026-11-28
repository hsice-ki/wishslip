import { createScheduledController } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newToken } from '../src/crypto';
import worker from '../src/index';
import { claimWish, createList, expiresAt, isEnded, runDailyJob } from '../src/lifecycle';
import type { ListRow, NewList } from '../src/rows';
import { addItem, findList, listItems } from '../src/store';
import { env } from './helpers';

const db = () => env.DB;
const at = (iso: string) => new Date(iso);
const CREATED = at('2027-01-01T12:00:00Z');

function list(fields: Partial<NewList> = {}, owner = newToken(), now = CREATED) {
  const defaults: NewList = {
    kind: 'occasion',
    title: 'Christmas',
    owner_name: null,
    occasion: 'christmas',
    theme: 'christmas',
    event_date: '2027-03-01',
  };
  return createList(db(), { ...defaults, ...fields }, owner, newToken(), now);
}

const mainOf = (owner: string) =>
  db().prepare("SELECT * FROM lists WHERE owner_key_hash = ? AND kind = 'main'").bind(owner).first<ListRow>();

beforeEach(async () => {
  await db().batch(['lists', 'unfurl_cache', 'rate_limits'].map((table) => db().prepare(`DELETE FROM ${table}`)));
});

describe('derived state', () => {
  it('ends once the event date is over everywhere and reports the next action time', async () => {
    const row = await list();
    expect(isEnded(row, at('2027-03-02T23:59:59Z'))).toBe(false);
    expect(isEnded(row, at('2027-03-03T00:00:00Z'))).toBe(true);
    expect(expiresAt(row)).toBe('2027-03-31T00:00:00.000Z');
    expect(expiresAt(await list({ event_date: null }))).toBe('2029-01-01T12:00:00.000Z');
  });
});

describe('daily job', () => {
  it('moves unclaimed wishes at date + 30 days and not a day earlier', async () => {
    const row = await list();
    const free = await addItem(db(), row.id, { title: 'free' });
    const taken = await addItem(db(), row.id, { title: 'taken' });
    await claimWish(db(), row, taken.id, 'hash', null, CREATED);

    await runDailyJob(db(), at('2027-03-30T23:00:00Z'));
    expect(await findList(db(), row.id)).not.toBeNull();

    await runDailyJob(db(), at('2027-03-31T03:00:00Z'));
    expect(await findList(db(), row.id)).toBeNull();
    const main = await mainOf(row.owner_key_hash);
    expect(main?.edit_token_hash).toBeNull();
    expect((await listItems(db(), main!.id)).map((i) => i.id)).toEqual([free.id]);
    expect(await db().prepare('SELECT count(*) AS n FROM items').first('n')).toBe(1);
  });

  it('lets the next main list creation adopt the one it made, once', async () => {
    const row = await list();
    await addItem(db(), row.id, { title: 'free' });
    await runDailyJob(db(), at('2027-04-01T03:00:00Z'));
    const orphan = await mainOf(row.owner_key_hash);

    const fields: Partial<NewList> = { kind: 'main', title: 'Ignored', occasion: null, event_date: null };
    const adopted = await list(fields, row.owner_key_hash);
    expect(adopted).toMatchObject({ id: orphan!.id, title: 'My wishlist', theme: 'plain' });
    expect(adopted.edit_token_hash).not.toBeNull();
    await expect(list(fields, row.owner_key_hash)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('clears a mass expiry in one run within 50 queries, oldest first', async () => {
    // 1200 lists over 400 owners, inserted newest first so row order cannot fake date order.
    const series = 'WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1199)';
    const wishes = (prefix: string, position: number) =>
      db().prepare(
        `${series} INSERT INTO items (id, list_id, title, position)
         SELECT '${prefix}' || i, 'l' || i, 'x', ${position} FROM n`,
      );
    await db().batch([
      db().prepare(
        `${series} INSERT INTO lists (id, owner_key_hash, kind, title, theme, event_date, created_at,
           updated_at, last_active_at)
         SELECT 'l' || i, 'o' || (i % 400), 'occasion', 'x', 'plain',
           CASE i / 400 WHEN 0 THEN '2027-02-03' WHEN 1 THEN '2027-02-02' ELSE '2027-02-01' END,
           '2027-01-01', '2027-01-01', '2027-01-01' FROM n`,
      ),
      wishes('a', 0),
      wishes('b', 1),
    ]);
    let queries = 0;
    const counted = {
      prepare: (sql: string) => (queries++, db().prepare(sql)),
      batch: (statements: D1PreparedStatement[]) => db().batch(statements),
    } as unknown as D1Database;

    await runDailyJob(counted, at('2027-04-01T03:00:00Z'));

    expect(queries).toBeLessThanOrEqual(50);
    const count = (from: string) => db().prepare(`SELECT count(*) AS n FROM ${from}`).first('n');
    expect(await count("lists WHERE kind = 'occasion'")).toBe(0);
    expect(await count("lists WHERE kind = 'main'")).toBe(400);
    expect(await count('items')).toBe(2400);
    // Owner o7 has lists in all three date groups, split across chunks.
    const main = await mainOf('o7');
    const items = await listItems(db(), main!.id);
    expect(items.map((item) => item.id)).toEqual(['a807', 'b807', 'a407', 'b407', 'a7', 'b7']);
    expect(items.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('appends after the wishes already on the main list, oldest list first', async () => {
    const owner = newToken();
    const main = await list({ kind: 'main', occasion: null, event_date: null }, owner);
    const own = await addItem(db(), main.id, { title: 'own' });
    const later = await list({ event_date: '2027-02-20' }, owner);
    const earlier = await list({ event_date: '2027-02-10' }, owner);
    const b = await addItem(db(), later.id, { title: 'b' });
    const a = await addItem(db(), earlier.id, { title: 'a' });
    await runDailyJob(db(), at('2027-04-01T03:00:00Z'));
    expect((await listItems(db(), main.id)).map((item) => item.id)).toEqual([own.id, a.id, b.id]);
  });

  // Fills a list with wishes in one statement; positions start at 0.
  const fill = (listId: string, prefix: string, total: number) =>
    db()
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?2 - 1)
         INSERT INTO items (id, list_id, title, position) SELECT ?3 || i, ?1, 'x', i FROM n`,
      )
      .bind(listId, total, prefix)
      .run();
  const held = (listId: string) =>
    db().prepare('SELECT count(*) AS n FROM items WHERE list_id = ?').bind(listId).first('n');

  it('moves what fits into a full main list and keeps the rest as an ongoing list', async () => {
    const owner = newToken();
    const main = await list({ kind: 'main', occasion: null, event_date: null }, owner);
    await fill(main.id, 'm', 498);
    const row = await list({}, owner);
    await fill(row.id, 'w', 5);
    await claimWish(db(), row, 'w0', 'hash', null, CREATED);
    const now = at('2027-04-01T03:00:00Z');

    await runDailyJob(db(), now);

    expect(await held(main.id)).toBe(500);
    expect((await listItems(db(), main.id)).slice(-2).map((i) => [i.id, i.position])).toEqual([
      ['w1', 498],
      ['w2', 499],
    ]);
    expect(await findList(db(), row.id)).toMatchObject({ event_date: null, last_active_at: now.toISOString() });
    expect((await listItems(db(), row.id)).map((i) => i.id)).toEqual(['w0', 'w3', 'w4']);
  });

  it('shares the room between lists of one owner, oldest first', async () => {
    const owner = newToken();
    const older = await list({ event_date: '2027-02-01' }, owner);
    const newer = await list({ event_date: '2027-02-02' }, owner);
    await fill(older.id, 'a', 300);
    await fill(newer.id, 'b', 300);
    await runDailyJob(db(), at('2027-04-01T03:00:00Z'));
    const main = await mainOf(owner);
    expect(await held(main!.id)).toBe(500);
    expect(await findList(db(), older.id)).toBeNull();
    expect(await held(newer.id)).toBe(100);
  });

  it('reads little more than the wishes it moves', async () => {
    const owner = newToken();
    const main = await list({ kind: 'main', occasion: null, event_date: null }, owner);
    await fill(main.id, 'm', 250);
    await fill((await list({}, owner)).id, 'w', 250);
    let rowsRead = 0;
    const metered = {
      prepare: (sql: string) => db().prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        const results = await db().batch(statements);
        rowsRead += results.reduce((sum, result) => sum + result.meta.rows_read, 0);
        return results;
      },
    } as unknown as D1Database;
    await runDailyJob(metered, at('2027-04-01T03:00:00Z'));
    expect(await held(main.id)).toBe(500);
    // The old per-wish MAX(position) read over 60,000 rows here.
    expect(rowsRead).toBeLessThan(10_000);
  });

  it('splits a failing chunk so the other lists still finish, within the query limit', async () => {
    const rows: ListRow[] = [];
    for (let day = 10; day < 18; day++) rows.push(await list({ event_date: `2027-02-${day}` }));
    for (const [index, row] of rows.entries()) await fill(row.id, `w${index}-`, 1);
    let queries = 0;
    const poisoned = {
      prepare: (sql: string) => {
        queries++;
        const statement = db().prepare(sql);
        return {
          bind: (...values: unknown[]) => {
            const bound = statement.bind(...values);
            const hit = String(values[0]).includes(rows[2].id);
            return Object.assign(bound, { poisoned: hit });
          },
          all: () => statement.all(),
        };
      },
      batch: (statements: (D1PreparedStatement & { poisoned?: boolean })[]) =>
        statements.some((s) => s.poisoned) ? Promise.reject(new Error('boom')) : db().batch(statements),
    } as unknown as D1Database;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    await runDailyJob(poisoned, at('2027-04-01T03:00:00Z'));
    log.mockRestore();

    const left = await db().prepare("SELECT id FROM lists WHERE kind = 'occasion'").all<{ id: string }>();
    expect(left.results).toEqual([{ id: rows[2].id }]);
    expect(queries).toBeLessThanOrEqual(50);
  });

  it('creates no main list when there is nothing to move', async () => {
    const row = await list();
    await runDailyJob(db(), at('2027-04-01T03:00:00Z'));
    expect(await findList(db(), row.id)).toBeNull();
    expect(await mainOf(row.owner_key_hash)).toBeNull();
  });

  it('keeps an inactive main list that receives wishes in the same run', async () => {
    const owner = newToken();
    const main = await list(
      { kind: 'main', occasion: null, event_date: null },
      owner,
      at('2020-01-01T00:00:00Z'),
    );
    const row = await list({}, owner);
    await addItem(db(), row.id, { title: 'free' });
    await runDailyJob(db(), at('2027-04-01T03:00:00Z'));
    expect(await listItems(db(), main.id)).toHaveLength(1);
  });

  it('deletes undated lists after 2 years without activity', async () => {
    const stale = await list({ event_date: null }, newToken(), at('2025-01-01T00:00:00Z'));
    const fresh = await list({ event_date: null }, newToken(), at('2025-01-03T00:00:00Z'));
    await runDailyJob(db(), at('2027-01-02T00:00:00Z'));
    expect(await findList(db(), stale.id)).toBeNull();
    expect(await findList(db(), fresh.id)).not.toBeNull();
  });

  it('purges old cache and rate limit rows', async () => {
    const insert = (url: string, fetched: string) =>
      db().prepare("INSERT INTO unfurl_cache VALUES (?, '{}', ?)").bind(url, fetched).run();
    await insert('old', '2027-01-01T00:00:00.000Z');
    await insert('new', '2027-01-01T23:00:00.000Z');
    await db().prepare("INSERT INTO rate_limits VALUES ('k', '2027-01-01T00:00:00.000Z', 1)").run();
    await runDailyJob(db(), at('2027-01-02T03:00:00Z'));
    const cache = await db().prepare('SELECT url FROM unfurl_cache').all();
    expect(cache.results).toEqual([{ url: 'new' }]);
    expect(await db().prepare('SELECT count(*) AS n FROM rate_limits').first('n')).toBe(0);
  });

  it('runs from the scheduled handler', async () => {
    const row = await list();
    const controller = createScheduledController({ scheduledTime: at('2027-04-01T03:00:00Z') });
    await worker.scheduled(controller, env);
    expect(await findList(db(), row.id)).toBeNull();
  });
});
