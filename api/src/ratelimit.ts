import type { MiddlewareHandler } from 'hono';
import { hmac } from './crypto';
import type { Env } from './env';
import { ApiError } from './errors';

const HOURLY = [
  { name: 'lists', methods: ['POST'], limit: 20, path: /^\/api\/lists$/ },
  { name: 'unfurl', methods: ['POST'], limit: 60, path: /^\/api\/unfurl$/ },
  { name: 'claims', methods: ['POST'], limit: 30, path: /^\/api\/lists\/[^/]+\/items\/[^/]+\/claim$/ },
  // A reorder can rewrite up to 500 rows in one call.
  { name: 'order', methods: ['PUT'], limit: 20, path: /^\/api\/lists\/[^/]+\/order$/ },
  { name: 'items', methods: ['POST', 'PATCH', 'DELETE'], limit: 120, path: /^\/api\/lists\/[^/]+\/items(\/[^/]+)?$/ },
];

// One IPv6 customer holds a whole /64, so the limit belongs to the prefix.
export function clientKey(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::').map((side) => (side ? side.split(':') : []));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}

// Counts one hit in the current UTC hour and reports whether it is still within the limit.
async function withinHour(env: Env, name: string, ip: string, limit: number, now: Date) {
  if (!env.IP_HASH_SECRET) throw new Error('IP_HASH_SECRET is not set');
  const window = `${now.toISOString().slice(0, 13)}:00:00.000Z`;
  // Keyed so a database reader cannot brute-force addresses; the window stops tracking across hours.
  const key = `${name}:${await hmac(env.IP_HASH_SECRET, `${window}|${ip}`)}`;
  // Past the limit nothing is written, so a flood cannot use up the daily write quota.
  const row = await env.DB
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1 WHERE count < ?3
       RETURNING count`,
    )
    .bind(key, window, limit)
    .first();
  return row !== null;
}

export const rateLimit: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const ip = clientKey(c.req.header('cf-connecting-ip') ?? 'unknown');
  const hourly = HOURLY.find((rule) => rule.methods.includes(c.req.method) && rule.path.test(c.req.path));
  // The in-memory limiter runs first and shields the database from bursts.
  const allowed =
    (await c.env.GENERAL_LIMIT.limit({ key: ip })).success &&
    (!hourly || (await withinHour(c.env, hourly.name, ip, hourly.limit, new Date())));
  if (!allowed) throw new ApiError('rate_limited', 'Too many requests, try again later');
  await next();
};
