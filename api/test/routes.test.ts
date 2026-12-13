import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { hashToken, hmac, newToken } from '../src/crypto';
import { moveToMain } from '../src/lifecycle';
import { clientKey } from '../src/ratelimit';
import { findList, reorderItems } from '../src/store';
import { call, claim, daysFromNow, env, makeItem, makeList, setEventDate } from './helpers';

const errorCode = (result: { data?: { error?: { code: string } } }) => result.data?.error?.code;

describe('lists', () => {
  it('creates a list with 22 char ids and stores only token hashes', async () => {
    const list = await makeList({ eventDate: daysFromNow(10), ownerName: 'Ada' });
    expect(list.id).toMatch(/^[\w-]{22}$/);
    expect(list.token).toMatch(/^[\w-]{43}$/);
    expect(list.list).toMatchObject({ kind: 'occasion', occasion: 'other', ownerName: 'Ada', ended: false });
    expect(list.list.expiresAt).toBe(`${daysFromNow(40)}T00:00:00.000Z`);
    const row = await env.DB.prepare('SELECT * FROM lists WHERE id = ?').bind(list.id).first();
    expect(JSON.stringify(row)).not.toContain(list.token);
    expect(JSON.stringify(row)).not.toContain(list.ownerKey);
  });

  it('allows one main list per owner key', async () => {
    const main = { kind: 'main', title: 'My wishlist', theme: 'plain' };
    const { ownerKey } = await makeList(main);
    const second = await call('/api/lists', { method: 'POST', headers: { 'x-owner-key': ownerKey }, body: main });
    expect(second.status).toBe(409);
    expect(errorCode(second)).toBe('conflict');
  });

  it.each([
    [{ title: '' }],
    [{ title: 'x'.repeat(81) }],
    [{ theme: 'neon' }],
    [{ eventDate: '2027-02-30' }],
    [{ eventDate: '2000-01-01' }],
    [{ eventDate: daysFromNow(-2) }],
    [{ kind: 'main', eventDate: '2099-01-01' }],
  ])('rejects invalid list %o', async (fields) => {
    const result = await call('/api/lists', {
      method: 'POST',
      headers: { 'x-owner-key': newToken() },
      body: { kind: 'occasion', title: 'A', theme: 'plain', ...fields },
    });
    expect(result.status).toBe(400);
    expect(errorCode(result)).toBe('bad_request');
  });

  it('requires a well formed owner key', async () => {
    expect((await call('/api/lists', { method: 'POST', body: {} })).status).toBe(401);
    const weak = await call('/api/lists', { method: 'POST', headers: { 'x-owner-key': 'abc' }, body: {} });
    expect(weak.status).toBe(400);
  });

  it('updates and deletes only with the right token', async () => {
    const list = await makeList();
    const path = `/api/lists/${list.id}`;
    expect((await call(path, { method: 'PATCH', body: { title: 'x' } })).status).toBe(401);
    expect((await call(path, { method: 'PATCH', token: newToken(), body: { title: 'x' } })).status).toBe(403);
    expect((await call(path, { token: newToken() })).status).toBe(403);
    const patched = await call(path, { method: 'PATCH', token: list.token, body: { title: 'New', theme: 'eid' } });
    expect(patched.data.list).toMatchObject({ title: 'New', theme: 'eid' });
    expect((await call(path, { method: 'DELETE', token: list.token })).status).toBe(204);
    expect(errorCode(await call(path))).toBe('not_found');
  });

  it.each([false, true])('requires tomorrow or later for a new date, claimed: %s', async (claimed) => {
    const list = await makeList({ eventDate: daysFromNow(5) });
    const item = await makeItem(list);
    if (claimed) await claim(list.id, item, 'Sam');
    const patch = (body: object) => call(`/api/lists/${list.id}`, { method: 'PATCH', token: list.token, body });
    for (const eventDate of [daysFromNow(-2), daysFromNow(-1), daysFromNow(0)]) {
      const refused = await patch({ title: 'Sneaky', eventDate });
      expect(refused.status).toBe(400);
      expect(errorCode(refused)).toBe('bad_request');
    }
    const unchanged = await call(`/api/lists/${list.id}`, { token: list.token });
    expect(unchanged.data.list).toMatchObject({ title: 'Birthday', eventDate: daysFromNow(5) });
    expect((await patch({ eventDate: daysFromNow(1) })).status).toBe(200);
    expect((await patch({ eventDate: null })).data.list.eventDate).toBeNull();
    expect((await patch({ title: 'Renamed' })).status).toBe(200);
  });

  it('caps eventDate at five years ahead on create and update', async () => {
    const list = await makeList({ eventDate: daysFromNow(5 * 365) });
    const patch = (eventDate: string) =>
      call(`/api/lists/${list.id}`, { method: 'PATCH', token: list.token, body: { eventDate } });
    for (const eventDate of [daysFromNow(5 * 366 + 2), '9999-12-15']) {
      expect((await patch(eventDate)).status).toBe(400);
      const created = await call('/api/lists', {
        method: 'POST',
        headers: { 'x-owner-key': newToken() },
        body: { kind: 'occasion', title: 'A', theme: 'plain', eventDate },
      });
      expect(created.status).toBe(400);
    }
  });

  it('accepts a resent stored date on a claimed list', async () => {
    const list = await makeList({ eventDate: daysFromNow(0) });
    await claim(list.id, await makeItem(list));
    const result = await call(`/api/lists/${list.id}`, {
      method: 'PATCH',
      token: list.token,
      body: { eventDate: daysFromNow(0) },
    });
    expect(result.status).toBe(200);
  });

  it('accepts yesterday UTC on create, as it is still today somewhere', async () => {
    const list = await makeList({ eventDate: daysFromNow(-1) });
    expect(list.list).toMatchObject({ ended: false, expiresAt: `${daysFromNow(29)}T00:00:00.000Z` });
  });

  it('ignores a resent stored eventDate, even a passed one', async () => {
    const list = await makeList();
    const stored = daysFromNow(-10);
    await setEventDate(list.id, stored);
    const patch = (body: object) => call(`/api/lists/${list.id}`, { method: 'PATCH', token: list.token, body });
    const resent = await patch({ title: 'Renamed', eventDate: stored });
    expect(resent.status).toBe(200);
    expect(resent.data.list).toMatchObject({ title: 'Renamed', eventDate: stored, ended: true });
    for (const eventDate of [daysFromNow(-9), daysFromNow(-1), daysFromNow(30), null]) {
      const moved = await patch({ eventDate });
      expect(moved.status).toBe(409);
      expect(errorCode(moved)).toBe('conflict');
    }
  });

  it('bumps activity on every owner write and updatedAt on wish writes', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const path = `/api/lists/${list.id}`;
    const old = '2020-01-01T00:00:00.000Z';
    const writes: [string, string, object?][] = [
      ['PATCH', path, { title: 'x' }],
      ['POST', `${path}/items`, { title: 'y' }],
      ['PATCH', `${path}/items/${item}`, { note: 'n' }],
      ['PUT', `${path}/order`],
      ['DELETE', `${path}/items/${item}`],
    ];
    for (const [method, target, body] of writes) {
      const ids = (await call(path)).data.items.map((i: { id: string }) => i.id);
      await env.DB.prepare('UPDATE lists SET last_active_at = ?1, updated_at = ?1 WHERE id = ?2')
        .bind(old, list.id)
        .run();
      const sent = method === 'PUT' ? { itemIds: ids } : body;
      const result = await call(target, { method, token: list.token, body: sent });
      expect(result.status, `${method} ${target}`).toBeLessThan(300);
      const row = await env.DB.prepare('SELECT last_active_at, updated_at FROM lists WHERE id = ?')
        .bind(list.id)
        .first<{ last_active_at: string; updated_at: string }>();
      expect(row!.last_active_at, `${method} ${target}`).not.toBe(old);
      expect(row!.updated_at, `${method} ${target}`).not.toBe(old);
    }
  });

  it.each([
    ['PATCH', '', { title: 'x' }],
    ['DELETE', '', undefined],
    ['POST', '/keep', undefined],
    ['POST', '/move-to-main', undefined],
    ['POST', '/items', { title: 'x' }],
    ['PATCH', '/items/ITEM', { title: 'x' }],
    ['DELETE', '/items/ITEM', undefined],
    ['PUT', '/order', { itemIds: [] }],
  ])('guards %s /api/lists/:id%s', async (method, suffix, body) => {
    const list = await makeList();
    const item = await makeItem(list);
    const path = `/api/lists/${list.id}${suffix.replace('ITEM', item)}`;
    expect((await call(path, { method, body })).status).toBe(401);
    expect((await call(path, { method, body, token: newToken() })).status).toBe(403);
    await setEventDate(list.id, daysFromNow(-31));
    const gone = await call(path, { method, body, token: list.token });
    expect(gone.status).toBe(410);
    expect(errorCode(gone)).toBe('gone');
  });

  it('answers gone to claims and drops list tags from a gone preview', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    await setEventDate(list.id, daysFromNow(-31));
    const path = `/api/lists/${list.id}/items/${item}/claim`;
    expect((await call(path, { method: 'POST' })).status).toBe(410);
    expect((await call(path, { method: 'DELETE', headers: { 'x-claim-token': newToken() } })).status).toBe(410);
    expect((await call(`/l/${list.id}`)).text).not.toContain('og:title');
  });

  it('rejects a body over 64 KB', async () => {
    const list = await makeList();
    const result = await call(`/api/lists/${list.id}/items`, {
      method: 'POST',
      token: list.token,
      body: { title: 'x', note: 'n'.repeat(70_000) },
    });
    expect(result.status).toBe(400);
    expect(result.data.error.message).toBe('Body is too large');
  });

  it('bumps lastActiveAt on owner reads only', async () => {
    const list = await makeList();
    const old = '2020-01-01T00:00:00.000Z';
    await env.DB.prepare('UPDATE lists SET last_active_at = ? WHERE id = ?').bind(old, list.id).run();
    const read = () => env.DB.prepare('SELECT last_active_at AS at FROM lists WHERE id = ?').bind(list.id).first('at');
    await call(`/api/lists/${list.id}`);
    expect(await read()).toBe(old);
    await call(`/api/lists/${list.id}`, { token: list.token });
    expect(await read()).not.toBe(old);
  });

  it('answers gone for a list past its expiry that the job has not removed', async () => {
    const list = await makeList();
    await setEventDate(list.id, daysFromNow(-31));
    const result = await call(`/api/lists/${list.id}`);
    expect(result.status).toBe(410);
    expect(errorCode(result)).toBe('gone');
  });
});

describe('wishes', () => {
  it('appends, edits, orders starred first, and deletes', async () => {
    const list = await makeList();
    const a = await makeItem(list, { title: 'A', url: 'https://shop.example/a', price: '$1' });
    const b = await makeItem(list, { title: 'B' });
    const c = await makeItem(list, { title: 'C', starred: true });
    const ids = async () => (await call(`/api/lists/${list.id}`)).data.items.map((i: { id: string }) => i.id);
    expect(await ids()).toEqual([c, a, b]);

    const order = await call(`/api/lists/${list.id}/order`, {
      method: 'PUT',
      token: list.token,
      body: { itemIds: [b, c, a] },
    });
    expect(order.status).toBe(204);
    expect(await ids()).toEqual([c, b, a]);

    const edited = await call(`/api/lists/${list.id}/items/${a}`, {
      method: 'PATCH',
      token: list.token,
      body: { note: 'blue', price: null },
    });
    expect(edited.data.item).toMatchObject({ title: 'A', note: 'blue', price: null });

    const path = `/api/lists/${list.id}/items/${a}`;
    expect((await call(path, { method: 'DELETE', token: list.token })).status).toBe(204);
    expect((await call(path, { method: 'DELETE', token: list.token })).status).toBe(404);
  });

  it('order PUT rejects partial, duplicate and foreign sets', async () => {
    const list = await makeList();
    const a = await makeItem(list);
    const b = await makeItem(list);
    const other = await makeItem(await makeList());
    for (const itemIds of [[a], [a, a], [a, other], [a, b, other]]) {
      const result = await call(`/api/lists/${list.id}/order`, { method: 'PUT', token: list.token, body: { itemIds } });
      expect(result.status).toBe(400);
    }
  });

  it('rejects non web links and cross list access', async () => {
    const list = await makeList();
    const result = await call(`/api/lists/${list.id}/items`, {
      method: 'POST',
      token: list.token,
      body: { title: 'x', url: 'javascript:alert(1)' },
    });
    expect(result.status).toBe(400);
    const foreign = await makeItem(await makeList());
    const patch = await call(`/api/lists/${list.id}/items/${foreign}`, {
      method: 'PATCH',
      token: list.token,
      body: { title: 'mine' },
    });
    expect(patch.status).toBe(404);
    expect((await claim(list.id, foreign)).status).toBe(404);
  });
});

describe('client generated tokens', () => {
  const post = (ownerKey: string, body: object) =>
    call('/api/lists', {
      method: 'POST',
      headers: { 'x-owner-key': ownerKey },
      body: { kind: 'occasion', title: 'A', theme: 'plain', ...body },
    });
  const listsOf = async (ownerKey: string) =>
    env.DB.prepare('SELECT count(*) AS n FROM lists WHERE owner_key_hash = ?')
      .bind(await hashToken(ownerKey))
      .first('n');

  it.each(['main', 'occasion'])('creates a %s list with the token and replays it on retry', async (kind) => {
    const [ownerKey, editToken] = [newToken(), newToken()];
    const first = await post(ownerKey, { kind, editToken });
    expect(first.status).toBe(201);
    expect(first.data.editToken).toBe(editToken);
    const retry = await post(ownerKey, { kind, editToken, title: 'Changed' });
    expect(retry.status).toBe(201);
    expect(retry.data).toEqual(first.data);
    expect(await listsOf(ownerKey)).toBe(1);
    expect((await call(`/api/lists/${first.data.list.id}`, { token: editToken })).data.role).toBe('owner');
  });

  it('creates one list for parallel retries', async () => {
    const [ownerKey, editToken] = [newToken(), newToken()];
    for (const kind of ['main', 'occasion']) {
      const results = await Promise.all([1, 2, 3].map(() => post(ownerKey, { kind, editToken })));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(results.map((r) => r.data.list.id)).size).toBe(1);
    }
    expect(await listsOf(ownerKey)).toBe(2);
  });

  it('replays an occasion list for 10 minutes and a main list at any age', async () => {
    const [ownerKey, editToken] = [newToken(), newToken()];
    const occasion = await post(ownerKey, { editToken });
    const main = await post(ownerKey, { kind: 'main', editToken });
    const age = async (minutes: number) =>
      env.DB.prepare('UPDATE lists SET created_at = ? WHERE owner_key_hash = ?')
        .bind(new Date(Date.now() - minutes * 60_000).toISOString(), await hashToken(ownerKey))
        .run();
    await age(9);
    expect((await post(ownerKey, { editToken })).data.list.id).toBe(occasion.data.list.id);
    await age(11);
    expect((await post(ownerKey, { editToken })).data.list.id).not.toBe(occasion.data.list.id);
    expect((await post(ownerKey, { kind: 'main', editToken })).data.list.id).toBe(main.data.list.id);
  });

  it('replays a retry whose date has since become too old', async () => {
    const [ownerKey, editToken] = [newToken(), newToken()];
    const first = await post(ownerKey, { editToken, eventDate: daysFromNow(-1) });
    const retry = await post(ownerKey, { editToken, eventDate: daysFromNow(-2) });
    expect(retry.status).toBe(201);
    expect(retry.data.list.id).toBe(first.data.list.id);
  });

  it('does not replay for another owner key or another token', async () => {
    const [ownerKey, editToken] = [newToken(), newToken()];
    const first = await post(ownerKey, { kind: 'main', editToken });
    expect((await post(ownerKey, { kind: 'main', editToken: newToken() })).status).toBe(409);
    const other = await post(newToken(), { kind: 'main', editToken });
    expect(other.data.list.id).not.toBe(first.data.list.id);
  });

  it.each(['short', 'x'.repeat(44), '!'.repeat(43), 5])('rejects the token %s', async (editToken) => {
    expect((await post(newToken(), { editToken })).status).toBe(400);
    const list = await makeList();
    await setEventDate(list.id, daysFromNow(-2));
    const move = await call(`/api/lists/${list.id}/move-to-main`, {
      method: 'POST',
      token: list.token,
      headers: { 'x-owner-key': list.ownerKey },
      body: { mainEditToken: editToken },
    });
    expect(move.status).toBe(400);
  });

  const ended = async (ownerKey = newToken()) => {
    const list = await makeList({}, ownerKey);
    await makeItem(list);
    await setEventDate(list.id, daysFromNow(-2));
    return list;
  };
  const move = (list: { id: string; token: string; ownerKey: string }, body?: object) =>
    call(`/api/lists/${list.id}/move-to-main`, {
      method: 'POST',
      token: list.token,
      headers: { 'x-owner-key': list.ownerKey },
      body,
    });
  const roleOf = async (id: string, token: string) => (await call(`/api/lists/${id}`, { token })).status;

  it('creates the main list with mainEditToken, and a create retry finds it', async () => {
    const mainEditToken = newToken();
    const list = await ended();
    const result = await move(list, { mainEditToken });
    expect(result.data.mainEditToken).toBe(mainEditToken);
    expect(await roleOf(result.data.mainListId, mainEditToken)).toBe(200);
    const recovered = await post(list.ownerKey, { kind: 'main', editToken: mainEditToken });
    expect(recovered.data.list.id).toBe(result.data.mainListId);
  });

  it('adopts a token-less main list only with a token the client sent', async () => {
    const list = await ended();
    const created = await move(list);
    const mainId = created.data.mainListId;
    await env.DB.prepare('UPDATE lists SET edit_token_hash = NULL WHERE id = ?').bind(mainId).run();

    const without = await move(await ended(list.ownerKey));
    expect(without.data).not.toHaveProperty('mainEditToken');

    const mainEditToken = newToken();
    const adopted = await move(await ended(list.ownerKey), { mainEditToken });
    expect(adopted.data).toMatchObject({ mainListId: mainId, mainEditToken });
    expect(await roleOf(mainId, mainEditToken)).toBe(200);

    const late = await move(await ended(list.ownerKey), { mainEditToken: newToken() });
    expect(late.data).not.toHaveProperty('mainEditToken');
    expect(await roleOf(mainId, mainEditToken)).toBe(200);
  });

  it('uses mainEditToken when POST adopts a token-less main list', async () => {
    const list = await ended();
    const mainId = (await move(list)).data.mainListId;
    await env.DB.prepare('UPDATE lists SET edit_token_hash = NULL WHERE id = ?').bind(mainId).run();
    const editToken = newToken();
    const adopted = await post(list.ownerKey, { kind: 'main', editToken });
    expect(adopted.data).toMatchObject({ editToken, list: { id: mainId } });
    expect(await roleOf(mainId, editToken)).toBe(200);
  });
});

describe('edit links as wishes', () => {
  const links = [
    'https://wishslip.test/e/abc#secret',
    'http://WISHSLIP.test./e/abc',
    'https://wishslip.test:8443/e/abc',
    'https://wishslip.test/x/../e/abc',
  ];

  it.each(links)('refuses %s on add, edit and unfurl', async (url) => {
    const list = await makeList();
    const item = await makeItem(list);
    const base = `/api/lists/${list.id}/items`;
    const results = [
      await call(base, { method: 'POST', token: list.token, body: { title: 'x', url } }),
      await call(`${base}/${item}`, { method: 'PATCH', token: list.token, body: { url } }),
      await call('/api/unfurl', { method: 'POST', body: { url } }),
    ];
    for (const result of results) {
      expect(result.status).toBe(400);
      expect(errorCode(result)).toBe('bad_request');
      expect(result.text).not.toContain('secret');
    }
    expect((await call(`/api/lists/${list.id}`)).data.items).toHaveLength(1);
  });

  it.each(['https://shop.example/e/abc', 'https://wishslip.test/l/abc', 'https://wishslip.test/eggs'])(
    'allows %s',
    async (url) => {
      const list = await makeList();
      const result = await call(`/api/lists/${list.id}/items`, {
        method: 'POST',
        token: list.token,
        body: { title: 'x', url },
      });
      expect(result.status).toBe(201);
    },
  );
});

describe('wish limits', () => {
  const fill = (listId: string, total: number, prefix: string) =>
    env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ?2 - 1)
       INSERT INTO items (id, list_id, title, position) SELECT ?3 || i, ?1, 'x', i FROM n`,
    )
      .bind(listId, total, prefix)
      .run();

  it('holds 500 wishes at most and can reorder all of them', async () => {
    const list = await makeList();
    await fill(list.id, 499, `${list.id}-`);
    await makeItem(list);
    const full = await call(`/api/lists/${list.id}/items`, { method: 'POST', token: list.token, body: { title: 'x' } });
    expect(full.status).toBe(409);
    expect(full.data.error).toEqual({ code: 'conflict', message: 'This list is full' });

    const ids = (await call(`/api/lists/${list.id}`)).data.items.map((i: { id: string }) => i.id).reverse();
    const order = await call(`/api/lists/${list.id}/order`, { method: 'PUT', token: list.token, body: { itemIds: ids } });
    expect(order.status).toBe(204);
    expect((await call(`/api/lists/${list.id}`)).data.items.map((i: { id: string }) => i.id)).toEqual(ids);
  });

  it('reorders with a number of reads that grows with the list, not its square', async () => {
    const list = await makeList();
    await fill(list.id, 500, `${list.id}-`);
    const ids = Array.from({ length: 500 }, (_, i) => `${list.id}-${499 - i}`);
    let rowsRead = 0;
    const metered = {
      prepare: (sql: string) => {
        const statement = env.DB.prepare(sql);
        return {
          bind: (...values: unknown[]) => {
            const bound = statement.bind(...values);
            return {
              all: () => bound.all(),
              run: async () => {
                const result = await bound.run();
                rowsRead += result.meta.rows_read;
                return result;
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    await reorderItems(metered, list.id, ids, async () => true);
    expect(rowsRead).toBeLessThan(3_000);
  });

  it('charges a reorder by the wishes it moves and refuses past 4,000 an hour, writing nothing', async () => {
    const list = await makeList();
    await fill(list.id, 500, `${list.id}-`);
    const forward = Array.from({ length: 500 }, (_, i) => `${list.id}-${i}`);
    const backward = [...forward].reverse();
    const headers = { 'cf-connecting-ip': '203.0.113.16' };
    const reorder = (itemIds: string[]) =>
      call(`/api/lists/${list.id}/order`, { method: 'PUT', token: list.token, body: { itemIds }, headers });
    // A full reverse moves 500 wishes and costs 502, so seven fit in 4,000 and the eighth does not.
    for (let i = 0; i < 7; i++) expect((await reorder(i % 2 ? forward : backward)).status).toBe(204);
    expect((await reorder(forward)).status).toBe(429);
    expect((await call(`/api/lists/${list.id}`)).data.items.map((i: { id: string }) => i.id)).toEqual(backward);
  });

  it('writes only the wishes whose position changes', async () => {
    const list = await makeList();
    await fill(list.id, 3, `${list.id}-`);
    let changed = 0;
    const metered = {
      prepare: (sql: string) => {
        const statement = env.DB.prepare(sql);
        return {
          bind: (...values: unknown[]) => {
            const bound = statement.bind(...values);
            return {
              all: () => bound.all(),
              run: async () => {
                const result = await bound.run();
                changed += result.meta.changes;
                return result;
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    await reorderItems(metered, list.id, [2, 1, 0].map((i) => `${list.id}-${i}`), async () => true);
    expect(changed).toBe(2);
  });

  it('moves what fits to a full main list, reports the rest and keeps the occasion list', async () => {
    const main = await makeList({ kind: 'main', title: 'Mine' });
    await fill(main.id, 499, `${main.id}-`);
    const list = await makeList({}, main.ownerKey);
    const first = await makeItem(list);
    const second = await makeItem(list);
    const third = await makeItem(list);
    await claim(list.id, third);
    await setEventDate(list.id, daysFromNow(-2));
    const move = () =>
      call(`/api/lists/${list.id}/move-to-main`, {
        method: 'POST',
        token: list.token,
        headers: { 'x-owner-key': main.ownerKey },
      });

    expect((await move()).data).toEqual({ mainListId: main.id, moved: 1, skipped: 1 });
    const kept = await call(`/api/lists/${list.id}`, { token: list.token });
    expect(kept.data.list).toMatchObject({ ended: true });
    expect(kept.data.items.map((i: { id: string }) => i.id)).toEqual([second, third]);
    expect((await move()).data).toMatchObject({ moved: 0, skipped: 1 });

    await call(`/api/lists/${main.id}/items/${first}`, { method: 'DELETE', token: main.token });
    expect((await move()).data).toMatchObject({ moved: 1, skipped: 0 });
    expect((await call(`/api/lists/${list.id}`)).status).toBe(404);
  });

  it('answers not found when the list vanished before the move', async () => {
    const list = await makeList();
    await setEventDate(list.id, daysFromNow(-2));
    const row = (await findList(env.DB, list.id))!;
    await env.DB.prepare('DELETE FROM lists WHERE id = ?').bind(list.id).run();
    await expect(moveToMain(env.DB, row, 'other-owner', 'hash', new Date())).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM lists WHERE owner_key_hash = 'other-owner'").first('n')).toBe(0);
  });

  it('checks the link length after encoding', async () => {
    const list = await makeList();
    const post = (url: string) =>
      call(`/api/lists/${list.id}/items`, { method: 'POST', token: list.token, body: { title: 'x', url } });
    expect((await post(`https://shop.example/${'\u00e9'.repeat(500)}`)).status).toBe(400);
    expect((await post(`https://shop.example/${'\u00e9'.repeat(300)}`)).status).toBe(201);
  });
});

describe('claims', () => {
  it('refuses a claim on an ended list but still lets a claimer undo', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const early = await makeItem(list);
    const first = await claim(list.id, early);
    await setEventDate(list.id, daysFromNow(-2));
    const late = await claim(list.id, item);
    expect(late.status).toBe(409);
    expect(errorCode(late)).toBe('conflict');
    const undo = await call(`/api/lists/${list.id}/items/${early}/claim`, {
      method: 'DELETE',
      headers: { 'x-claim-token': first.data.claimToken },
    });
    expect(undo.status).toBe(204);
  });

  it('hides claims from the owner until the date passes, and always shows viewers', async () => {
    const list = await makeList({ eventDate: daysFromNow(0) });
    const item = await makeItem(list);
    expect((await claim(list.id, item, 'Sam')).status).toBe(201);
    const path = `/api/lists/${list.id}`;

    const before = await call(path, { token: list.token });
    expect(before.data.role).toBe('owner');
    expect(before.data.items[0].claim).toBeNull();
    expect(before.text).not.toContain('Sam');
    const patched = await call(`${path}/items/${item}`, { method: 'PATCH', token: list.token, body: { note: 'n' } });
    expect(patched.data.item.claim).toBeNull();

    const viewer = await call(path);
    expect(viewer.data.role).toBe('viewer');
    expect(viewer.data.items[0].claim).toEqual({ taken: true, name: 'Sam' });

    await setEventDate(list.id, daysFromNow(-1));
    expect((await call(path, { token: list.token })).data.items[0].claim).toBeNull();

    await setEventDate(list.id, daysFromNow(-2));
    const after = await call(path, { token: list.token });
    expect(after.data.list.ended).toBe(true);
    expect(after.data.items[0].claim).toEqual({ taken: true, name: 'Sam' });
  });

  it('never reveals main wishlist claims to the owner', async () => {
    const list = await makeList({ kind: 'main', title: 'Mine' });
    const item = await makeItem(list);
    await claim(list.id, item);
    expect((await call(`/api/lists/${list.id}`, { token: list.token })).data.items[0].claim).toBeNull();
  });

  it('refuses a second claim and only the claimer can undo', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const first = await claim(list.id, item);
    const second = await claim(list.id, item);
    expect(second.status).toBe(409);
    expect(errorCode(second)).toBe('conflict');

    const path = `/api/lists/${list.id}/items/${item}/claim`;
    const wrong = await call(path, { method: 'DELETE', headers: { 'x-claim-token': newToken() } });
    expect(wrong.status).toBe(403);
    expect(errorCode(wrong)).toBe('forbidden');
    expect((await call(path, { method: 'DELETE' })).status).toBe(401);

    const undo = await call(path, { method: 'DELETE', headers: { 'x-claim-token': first.data.claimToken } });
    expect(undo.status).toBe(204);
    expect((await claim(list.id, item)).status).toBe(201);
  });

  it('accepts a claim with no body', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const result = await call(`/api/lists/${list.id}/items/${item}/claim`, { method: 'POST' });
    expect(result.status).toBe(201);
  });

  it('answers a retry with the stored token after the list ends, and still refuses new claims', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const other = await makeItem(list);
    const claimToken = newToken();
    const path = `/api/lists/${list.id}/items/${item}/claim`;
    expect((await call(path, { method: 'POST', body: { claimToken } })).status).toBe(201);
    await setEventDate(list.id, daysFromNow(-2));
    expect((await call(path, { method: 'POST', body: { claimToken } })).status).toBe(201);
    const fresh = await call(`/api/lists/${list.id}/items/${other}/claim`, { method: 'POST', body: { claimToken: newToken() } });
    expect(fresh.status).toBe(409);
    expect(fresh.data.error.message).toBe('This list has ended');
  });

  it('answers a retry of a lost claim with the same token, but a different claimer gets 409', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const path = `/api/lists/${list.id}/items/${item}/claim`;
    const claimToken = newToken();
    const first = await call(path, { method: 'POST', body: { name: 'Sam', claimToken } });
    const retry = await call(path, { method: 'POST', body: { name: 'Sam', claimToken } });
    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(retry.data.claimToken).toBe(claimToken);
    expect((await call(path, { method: 'POST', body: { claimToken: newToken() } })).status).toBe(409);
  });
});

describe('ending', () => {
  const move = (list: { id: string; token: string }, ownerKey: string) =>
    call(`/api/lists/${list.id}/move-to-main`, {
      method: 'POST',
      token: list.token,
      headers: { 'x-owner-key': ownerKey },
    });

  it('refuses keep and move before the list ends', async () => {
    const list = await makeList({ eventDate: daysFromNow(-1) });
    expect((await move(list, list.ownerKey)).status).toBe(409);
    const keep = await call(`/api/lists/${list.id}/keep`, { method: 'POST', token: list.token });
    expect(keep.status).toBe(409);
  });

  it('requires the owner key to move', async () => {
    const list = await makeList();
    await setEventDate(list.id, daysFromNow(-2));
    const result = await call(`/api/lists/${list.id}/move-to-main`, { method: 'POST', token: list.token });
    expect(result.status).toBe(401);
  });

  it('keeps an ended list as ongoing', async () => {
    const list = await makeList();
    await setEventDate(list.id, daysFromNow(-2));
    const keep = await call(`/api/lists/${list.id}/keep`, { method: 'POST', token: list.token });
    expect(keep.data.list).toMatchObject({ eventDate: null, ended: false });
  });

  it('move-to-main creates the main list, skips claimed wishes, then appends to it', async () => {
    const list = await makeList({ ownerName: 'Ada' });
    const free = await makeItem(list, { title: 'free' });
    const taken = await makeItem(list, { title: 'taken' });
    await claim(list.id, taken);
    await setEventDate(list.id, daysFromNow(-2));

    const first = await move(list, list.ownerKey);
    expect(first.status).toBe(200);
    expect(first.data.moved).toBe(1);
    expect(first.data.mainEditToken).toMatch(/^[\w-]{43}$/);
    expect((await call(`/api/lists/${list.id}`)).status).toBe(404);

    const mainPath = `/api/lists/${first.data.mainListId}`;
    const main = await call(mainPath, { token: first.data.mainEditToken });
    expect(main.data.list).toMatchObject({ kind: 'main', title: 'My wishlist', ownerName: 'Ada' });
    expect(main.data.items.map((i: { id: string }) => i.id)).toEqual([free]);

    const next = await makeList({}, list.ownerKey);
    const x = await makeItem(next, { title: 'x' });
    const y = await makeItem(next, { title: 'y' });
    await setEventDate(next.id, daysFromNow(-2));
    const second = await move(next, list.ownerKey);
    expect(second.data).toEqual({ mainListId: first.data.mainListId, moved: 2, skipped: 0 });
    const merged = (await call(mainPath)).data.items;
    expect(merged.map((i: { id: string }) => i.id)).toEqual([free, x, y]);
    expect(new Set(merged.map((i: { position: number }) => i.position)).size).toBe(3);
  });
});

describe('rate limits', () => {
  it('allows 20 list creations per hour per address', async () => {
    const create = () =>
      call('/api/lists', {
        method: 'POST',
        headers: { 'x-owner-key': newToken(), 'cf-connecting-ip': '203.0.113.9' },
        body: { kind: 'occasion', title: 'A', theme: 'plain' },
      });
    for (let i = 0; i < 20; i++) expect((await create()).status).toBe(201);
    const blocked = await create();
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked)).toBe('rate_limited');
    const stored = await env.DB.prepare('SELECT key FROM rate_limits').all<{ key: string }>();
    expect(JSON.stringify(stored.results)).not.toContain('203.0.113.9');
  });

  it('allows 30 claims per hour per address', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    const attempt = () =>
      call(`/api/lists/${list.id}/items/${item}/claim`, {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.10' },
      });
    for (let i = 0; i < 30; i++) expect((await attempt()).status).not.toBe(429);
    expect((await attempt()).status).toBe(429);
  });

  it('allows 300 item writes per hour per address', async () => {
    const list = await makeList();
    const headers = { 'cf-connecting-ip': '203.0.113.14' };
    const write = () => call(`/api/lists/${list.id}/items`, { method: 'POST', token: list.token, body: { title: 'x' }, headers });
    for (let i = 0; i < 300; i++) expect((await write()).status).toBe(201);
    expect((await write()).status).toBe(429);
  });

  it('limits other requests to 300 a minute', async () => {
    const statuses = [];
    for (let i = 0; i < 305; i++) {
      statuses.push((await call('/api/lists/missing', { headers: { 'cf-connecting-ip': '203.0.113.11' } })).status);
    }
    expect(statuses[0]).toBe(404);
    expect(statuses).toContain(429);
  });
});

describe('rate limit abuse', () => {
  it('allows 60 unfurls an hour and stops counting at the limit', async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
    const attempt = () =>
      call('/api/unfurl', { method: 'POST', body: {}, headers: { 'cf-connecting-ip': '203.0.113.13' } });
    for (let i = 0; i < 60; i++) expect((await attempt()).status).toBe(400);
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(429);
    expect(await env.DB.prepare("SELECT count FROM rate_limits WHERE key LIKE 'unfurl:%'").first('count')).toBe(60);
  });

  it('puts the per minute limiter in front of the hourly counter', async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
    const blocked = { ...env, GENERAL_LIMIT: { limit: async () => ({ success: false }) } };
    const response = await app.request('/api/unfurl', { method: 'POST' }, blocked);
    expect(response.status).toBe(429);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM rate_limits').first('n')).toBe(0);
  });

  it('shares one bucket across an IPv6 /64', async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
    for (const ip of ['2001:db8:1:2::1', '2001:0db8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:3::1']) {
      await call('/api/unfurl', { method: 'POST', body: {}, headers: { 'cf-connecting-ip': ip } });
    }
    const counts = await env.DB.prepare("SELECT count FROM rate_limits WHERE key LIKE 'unfurl:%' ORDER BY count").all();
    expect(counts.results).toEqual([{ count: 1 }, { count: 2 }]);
  });

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::1', '0:0:0:0'],
    ['2001:db8::', '2001:db8:0:0'],
    ['2001:db8::5:6:7:8', '2001:db8:0:0'],
    ['fe80:1:2:3:4:5:6:7', 'fe80:1:2:3'],
    ['::ffff:203.0.113.7', '::ffff:203.0.113.7'],
  ])('keys %s as %s', (ip, key) => {
    expect(clientKey(ip)).toBe(key);
  });
});

describe('write budgets', () => {
  const today = () => `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const seed = async (key: string, count: number) => {
    await env.DB.prepare('INSERT INTO rate_limits VALUES (?1, ?2, ?3)').bind(key, today(), count).run();
  };
  const used = (key: string) =>
    env.DB.prepare('SELECT count FROM rate_limits WHERE key = ?1 AND window_start = ?2').bind(key, today()).first<number>('count');
  const keyFor = async (ip: string) => `rows:${await hmac('test-secret', `${today()}|${ip}`)}`;
  const create = (ip: string) =>
    call('/api/lists', {
      method: 'POST',
      headers: { 'x-owner-key': newToken(), 'cf-connecting-ip': ip },
      body: { kind: 'occasion', title: 'A', theme: 'plain' },
    });
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
  });

  it('counts the rows a request really writes, index rows included', async () => {
    expect((await create('203.0.113.20')).status).toBe(201);
    const rows = await used(await keyFor('203.0.113.20'));
    // A list and its indexes, the hourly counter and the two daily counters.
    expect(rows).toBeGreaterThanOrEqual(6);
    expect(rows).toBeLessThan(20);
    expect(await used('rows:all')).toBe(rows);
  });

  it('refuses every write from an address past 5,000 rows a day, but still reads', async () => {
    const list = await makeList();
    const ip = '203.0.113.21';
    await seed(await keyFor(ip), 5_000);
    const headers = { 'cf-connecting-ip': ip };
    const path = `/api/lists/${list.id}`;
    const blocked = await call(path, { method: 'DELETE', token: list.token, headers });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await call(path, { headers })).status).toBe(200);
  });

  it('past 80,000 rows in all, stops new lists and lookups but not people with a list', async () => {
    const list = await makeList();
    const item = await makeItem(list);
    await env.DB.prepare('DELETE FROM rate_limits').run();
    await seed('rows:all', 80_000);
    expect((await create('203.0.113.22')).status).toBe(429);
    expect((await call('/api/unfurl', { method: 'POST', body: {} })).status).toBe(429);
    expect((await claim(list.id, item)).status).toBe(201);
    expect((await call(`/api/lists/${list.id}`, { method: 'PATCH', token: list.token, body: { title: 'x' } })).status).toBe(200);
  });

  it('limits a write route with no rule of its own to 300 an hour', async () => {
    const list = await makeList();
    const headers = { 'cf-connecting-ip': '203.0.113.23' };
    const rename = () =>
      call(`/api/lists/${list.id}`, { method: 'PATCH', token: newToken(), body: { title: 'x' }, headers });
    for (let i = 0; i < 300; i++) expect((await rename()).status).toBe(403);
    const blocked = await rename();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeLessThanOrEqual(3600);
  });

  it('writes nothing for a second owner read on the same day', async () => {
    const list = await makeList();
    await env.DB.prepare('DELETE FROM rate_limits').run();
    const headers = { 'cf-connecting-ip': '203.0.113.24' };
    await call(`/api/lists/${list.id}`, { token: list.token, headers });
    expect(await env.DB.prepare('SELECT count(*) AS n FROM rate_limits').first('n')).toBe(0);
  });
});

describe('rate limit hashing', () => {
  it('stores an HMAC of the window and address', async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
    const ip = '203.0.113.12';
    await call('/api/unfurl', { method: 'POST', body: {}, headers: { 'cf-connecting-ip': ip } });
    const row = await env.DB.prepare("SELECT key, window_start AS at FROM rate_limits WHERE key LIKE 'unfurl:%'").first<{
      key: string;
      at: string;
    }>();
    expect(row!.key).toBe(`unfurl:${await hmac('test-secret', `${row!.at}|${ip}`)}`);
    expect(row!.key).not.toContain(await hashToken(`${row!.at}|${ip}`));
  });

  it('answers internal when the secret is missing', async () => {
    const response = await app.request('/api/unfurl', { method: 'POST' }, { ...env, IP_HASH_SECRET: '' });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: 'internal' } });
  });
});

describe('CORS', () => {
  const preflight = (path: string, origin: string) =>
    call(path, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PATCH' } });

  it.each(['http://localhost:8081', 'http://127.0.0.1:19006'])('allows %s', async (origin) => {
    const options = await preflight('/api/lists/x', origin);
    expect(options.status).toBe(204);
    expect(options.headers.get('access-control-allow-origin')).toBe(origin);
    expect(options.headers.get('access-control-allow-methods')).toContain('PATCH');
    expect(options.headers.get('access-control-allow-headers')).toContain('X-Claim-Token');
    const failed = await call('/api/lists/missing', { headers: { origin } });
    expect(failed.status).toBe(404);
    expect(failed.headers.get('access-control-allow-origin')).toBe(origin);
  });

  it.each([
    'https://localhost:8081',
    'http://localhost',
    'http://localhost.evil.example:80',
    'http://evil.example:8081',
    'http://127.0.0.1.evil.example:80',
    'null',
  ])('refuses %s', async (origin) => {
    const results = [
      await preflight('/api/lists', origin),
      await call('/api/lists/missing', { headers: { origin } }),
    ];
    for (const result of results) {
      expect(result.headers.get('access-control-allow-origin')).toBeNull();
      expect(result.headers.get('access-control-allow-methods')).toBeNull();
    }
  });

  it('is not offered outside the API', async () => {
    const page = await call('/l/unknown', { headers: { origin: 'http://localhost:8081' } });
    expect(page.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('share preview', () => {
  it('injects escaped tags and noindex into index.html', async () => {
    const list = await makeList({ ownerName: 'Ada', title: '<script>"Wishes"</script>' });
    const page = await call(`/l/${list.id}`);
    expect(page.status).toBe(200);
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
    expect(page.text).toContain(
      `<meta property="og:title" content="Ada's &lt;script&gt;&quot;Wishes&quot;&lt;/script&gt;">`,
    );
    expect(page.text).toContain('content="See the wish list on Wishslip"');
    expect(page.text).toContain('<meta name="robots" content="noindex">');
    expect(page.text).not.toContain('stale title');
    expect(page.text).not.toContain('og:image');
    expect(page.text).toContain('<div id="root">');
  });

  it('serves the app without list tags for an unknown id', async () => {
    const page = await call('/l/unknown');
    expect(page.status).toBe(200);
    expect(page.text).not.toContain('og:title');
    expect(page.text).toContain('noindex');
  });

  it('answers unknown API paths with the error shape', async () => {
    const result = await call('/api/nope');
    expect(result.status).toBe(404);
    expect(errorCode(result)).toBe('not_found');
    expect(result.headers.get('x-robots-tag')).toBe('noindex');
  });
});

describe('SQL injection', () => {
  const PAYLOADS = ["'; DROP TABLE lists; --", '" OR 1=1 --', "x'), ('y'); DELETE FROM items; --", "1; UPDATE items SET claim_name = 'a'"];
  const tables = async () => {
    const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    return results.map((row) => row.name);
  };
  const count = (table: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>('n');

  it.each(PAYLOADS)('stores %s as plain text in every free-text field', async (payload) => {
    const bystander = await makeList();
    await makeItem(bystander);
    const before = { tables: await tables(), items: await count('items') };

    const list = await makeList({ title: payload, ownerName: payload });
    const path = `/api/lists/${list.id}`;
    const item = await makeItem(list, { title: payload, siteName: payload, price: payload, note: payload });
    const url = `https://shop.example/?q=${encodeURIComponent(payload)}`;
    const edit = await call(`${path}/items/${item}`, {
      method: 'PATCH',
      token: list.token,
      body: { title: payload, url, imageUrl: url, siteIcon: url },
    });
    expect(edit.status).toBe(200);
    expect((await call(path, { method: 'PATCH', token: list.token, body: { title: payload, ownerName: payload } })).status).toBe(200);
    expect((await claim(list.id, item, payload)).status).toBe(201);

    const read = (await call(path)).data;
    expect(read.list).toMatchObject({ title: payload, ownerName: payload });
    expect(read.items).toHaveLength(1);
    expect(read.items[0]).toMatchObject({ title: payload, siteName: payload, price: payload, note: payload, url: new URL(url).href });
    expect(read.items[0].claim.name).toBe(payload);
    expect(await tables()).toEqual(before.tables);
    expect(await count('items')).toBe(before.items! + 1);
    expect((await call(`/api/lists/${bystander.id}`)).status).toBe(200);
  });

  it.each(PAYLOADS)('refuses or ignores %s everywhere else', async (payload) => {
    const list = await makeList();
    const item = await makeItem(list);
    const path = `/api/lists/${list.id}`;
    const id = encodeURIComponent(payload);
    const before = { tables: await tables(), lists: await count('lists'), items: await count('items') };
    const patch = (body: object) => call(path, { method: 'PATCH', token: list.token, body });
    const header = (name: string) => ({ [name]: payload });

    for (const body of [{ theme: payload }, { occasion: payload }, { eventDate: payload }]) {
      expect((await patch(body)).status).toBe(400);
    }
    // A key that is not a known field never becomes a column name.
    expect((await patch({ [`title = 'x' WHERE 1=1; --`]: payload, [payload]: 1 })).status).toBe(200);
    expect((await call(`${path}/items/${item}`, { method: 'PATCH', token: list.token, body: { [payload]: 1, starred: payload } })).status).toBe(400);
    expect((await call(`${path}/order`, { method: 'PUT', token: list.token, body: { itemIds: [payload] } })).status).toBe(400);
    expect((await call(`/api/lists/${id}`)).status).toBe(404);
    expect((await call(`${path}/items/${id}/claim`, { method: 'POST' })).status).toBe(404);
    expect((await call(`/l/${id}`)).status).toBe(200);
    expect((await call(path, { token: payload })).status).toBe(403);
    expect((await call(`${path}/items/${item}/claim`, { method: 'POST', body: { claimToken: payload } })).status).toBe(400);
    expect((await call('/api/lists', { method: 'POST', headers: header('x-owner-key'), body: {} })).status).toBe(400);
    expect((await call('/api/unfurl', { method: 'POST', body: { url: payload } })).status).toBe(400);
    expect((await call('/api/unfurl', { method: 'POST', body: { url: `http://127.0.0.1/?q=${id}` } })).status).toBe(400);
    await claim(list.id, item);
    const unclaim = await call(`${path}/items/${item}/claim`, { method: 'DELETE', headers: header('x-claim-token') });
    expect(unclaim.status).toBe(403);

    expect(await tables()).toEqual(before.tables);
    expect(await count('lists')).toBe(before.lists);
    expect(await count('items')).toBe(before.items);
    expect((await call(path)).data.list.title).toBe('Birthday');
  });
});
