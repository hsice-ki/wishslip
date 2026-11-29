import type { MiddlewareHandler } from 'hono';
import { hmac } from './crypto';
import type { Env } from './env';
import { ApiError } from './errors';

// Per-address hourly limits, one per request. Reorders are charged by rows written instead.
const HOURLY = [
  { name: 'lists', methods: ['POST'], limit: 20, path: /^\/api\/lists$/ },
  { name: 'unfurl', methods: ['POST'], limit: 60, path: /^\/api\/unfurl$/ },
  { name: 'claims', methods: ['POST'], limit: 30, path: /^\/api\/lists\/[^/]+\/items\/[^/]+\/claim$/ },
  { name: 'items', methods: ['POST', 'PATCH', 'DELETE'], limit: 300, path: /^\/api\/lists\/[^/]+\/items(\/[^/]+)?$/ },
];

export const REORDER_ROWS_PER_HOUR = 4_000;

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

export const addressOf = (request: Request) => clientKey(request.headers.get('cf-connecting-ip') ?? 'unknown');

// Adds cost to this address's count for the current UTC hour, unless that would pass the limit; then nothing is written.
export async function chargeHour(env: Env, name: string, ip: string, cost: number, limit: number, now: Date) {
  if (!env.IP_HASH_SECRET) throw new Error('IP_HASH_SECRET is not set');
  const window = `${now.toISOString().slice(0, 13)}:00:00.000Z`;
  // Keyed so a database reader cannot brute-force addresses; the window stops tracking across hours.
  const key = `${name}:${await hmac(env.IP_HASH_SECRET, `${window}|${ip}`)}`;
  const row = await env.DB
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) SELECT ?1, ?2, ?4 WHERE ?4 <= ?3
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + ?4 WHERE count + ?4 <= ?3
       RETURNING count`,
    )
    .bind(key, window, limit, cost)
    .first();
  return row !== null;
}

export const rateLimit: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const ip = addressOf(c.req.raw);
  const hourly = HOURLY.find((rule) => rule.methods.includes(c.req.method) && rule.path.test(c.req.path));
  // The in-memory limiter runs first and shields the database from bursts.
  const allowed =
    (await c.env.GENERAL_LIMIT.limit({ key: ip })).success &&
    (!hourly || (await chargeHour(c.env, hourly.name, ip, 1, hourly.limit, new Date())));
  if (!allowed) throw new ApiError('rate_limited', 'Too many requests, try again later');
  await next();
};
