import type { D1Migration } from 'cloudflare:test';
import { env as bindings, exports } from 'cloudflare:workers';
import { newToken } from '../src/crypto';
import type { Env } from '../src/env';

export const env = bindings as unknown as Env & { TEST_MIGRATIONS: D1Migration[] };

const worker = (exports as unknown as { default: Fetcher }).default;

export const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

interface Call {
  method?: string;
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
}

let visitor = 0;

export async function call(path: string, { method = 'GET', body, token, headers = {} }: Call = {}) {
  const response = await worker.fetch(`https://wishslip.test${path}`, {
    method,
    headers: {
      // A fresh address per call keeps rate limits out of tests that are not about them.
      'cf-connecting-ip': `test-${crypto.randomUUID()}-${visitor++}`,
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('json');
  return { status: response.status, headers: response.headers, text, data: isJson ? JSON.parse(text) : undefined };
}

export async function makeList(fields: Record<string, unknown> = {}, ownerKey = newToken()) {
  const { status, data } = await call('/api/lists', {
    method: 'POST',
    headers: { 'x-owner-key': ownerKey },
    body: { kind: 'occasion', title: 'Birthday', theme: 'birthday', ...fields },
  });
  if (status !== 201) throw new Error(`create list failed: ${status} ${JSON.stringify(data)}`);
  return { id: data.list.id as string, token: data.editToken as string, ownerKey, list: data.list };
}

export async function makeItem(list: { id: string; token: string }, fields: Record<string, unknown> = {}) {
  const { data } = await call(`/api/lists/${list.id}/items`, {
    method: 'POST',
    token: list.token,
    body: { title: 'Teapot', ...fields },
  });
  return data.item.id as string;
}

export async function claim(listId: string, itemId: string, name?: string) {
  return call(`/api/lists/${listId}/items/${itemId}/claim`, { method: 'POST', body: { name } });
}

// Writes D1 directly because the API rejects dates that are already expired.
export async function setEventDate(listId: string, date: string) {
  await env.DB.prepare('UPDATE lists SET event_date = ? WHERE id = ?').bind(date, listId).run();
}
