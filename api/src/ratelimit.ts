import type { MiddlewareHandler } from 'hono';
import { hmac } from './crypto';
import type { Env } from './env';
import { ApiError } from './errors';

const HOURLY = [
  { name: 'lists', limit: 20, path: /^\/api\/lists$/ },
  { name: 'unfurl', limit: 60, path: /^\/api\/unfurl$/ },
  { name: 'claims', limit: 30, path: /^\/api\/lists\/[^/]+\/items\/[^/]+\/claim$/ },
];

// Counts one hit in the current UTC hour and reports whether it is still within the limit.
async function withinHour(env: Env, name: string, ip: string, limit: number, now: Date) {
  if (!env.IP_HASH_SECRET) throw new Error('IP_HASH_SECRET is not set');
  const window = `${now.toISOString().slice(0, 13)}:00:00.000Z`;
  // Keyed so a database reader cannot brute-force addresses; the window stops tracking across hours.
  const key = `${name}:${await hmac(env.IP_HASH_SECRET, `${window}|${ip}`)}`;
  const row = await env.DB
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(key, window)
    .first<{ count: number }>();
  return row!.count <= limit;
}

export const rateLimit: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  const hourly = c.req.method === 'POST' ? HOURLY.find((rule) => rule.path.test(c.req.path)) : undefined;
  const allowed = hourly
    ? await withinHour(c.env, hourly.name, ip, hourly.limit, new Date())
    : (await c.env.GENERAL_LIMIT.limit({ key: ip })).success;
  if (!allowed) throw new ApiError('rate_limited', 'Too many requests, try again later');
  await next();
};
