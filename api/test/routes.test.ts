import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { hashToken, hmac, newToken } from '../src/crypto';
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

  it('refuses to PATCH eventDate into the past, and allows yesterday without claims', async () => {
    const list = await makeList({ eventDate: daysFromNow(5) });
    await makeItem(list);
    const path = `/api/lists/${list.id}`;
    const patch = (eventDate: string) => call(path, { method: 'PATCH', token: list.token, body: { eventDate } });
    const past = await patch(daysFromNow(-2));
    expect(past.status).toBe(400);
    expect(errorCode(past)).toBe('bad_request');
    const yesterday = await patch(daysFromNow(-1));
    expect(yesterday.status).toBe(200);
    expect(yesterday.data.list.ended).toBe(false);
  });

  it('requires tomorrow or later for a new date once a wish is claimed', async () => {
    const list = await makeList({ eventDate: daysFromNow(5) });
    await makeItem(list);
    await claim(list.id, await makeItem(list), 'Sam');
    const patch = (body: object) => call(`/api/lists/${list.id}`, { method: 'PATCH', token: list.token, body });
    for (const eventDate of [daysFromNow(-1), daysFromNow(0)]) {
      const refused = await patch({ title: 'Sneaky', eventDate });
      expect(refused.status).toBe(400);
      expect(errorCode(refused)).toBe('bad_request');
    }
    const unchanged = await call(`/api/lists/${list.id}`, { token: list.token });
    expect(unchanged.data.list).toMatchObject({ title: 'Birthday', eventDate: daysFromNow(5) });
    expect((await patch({ eventDate: daysFromNow(1) })).status).toBe(200);
    expect((await patch({ eventDate: null })).data.list.eventDate).toBeNull();
    expect((await patch({ eventDate: daysFromNow(-1) })).status).toBe(400);
    expect((await patch({ title: 'Renamed' })).status).toBe(200);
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

describe('claims', () => {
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
    expect(second.data).toEqual({ mainListId: first.data.mainListId, moved: 2 });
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

  it('limits other requests to 300 a minute', async () => {
    const statuses = [];
    for (let i = 0; i < 305; i++) {
      statuses.push((await call('/api/lists/missing', { headers: { 'cf-connecting-ip': '203.0.113.11' } })).status);
    }
    expect(statuses[0]).toBe(404);
    expect(statuses).toContain(429);
  });
});

describe('rate limit hashing', () => {
  it('stores an HMAC of the window and address', async () => {
    await env.DB.prepare('DELETE FROM rate_limits').run();
    const ip = '203.0.113.12';
    await call('/api/unfurl', { method: 'POST', body: {}, headers: { 'cf-connecting-ip': ip } });
    const row = await env.DB.prepare('SELECT key, window_start AS at FROM rate_limits').first<{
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
