import { createScheduledController } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { newToken } from '../src/crypto';
import worker from '../src/index';
import { createList, expiresAt, isEnded, runDailyJob, type ListRow, type NewList } from '../src/lifecycle';
import { addItem, claimItem, findList, listItems } from '../src/store';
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
    await claimItem(db(), row.id, taken.id, 'hash', null);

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
