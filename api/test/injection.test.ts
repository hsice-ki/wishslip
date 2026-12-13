import { describe, expect, it } from 'vitest';
import { call, claim, env, makeItem, makeList } from './helpers';

// Every text a request can carry is attacked here. Add each new input field.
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
