import type { MiddlewareHandler } from 'hono';
import { hmac } from './crypto';
import type { Env } from './env';
import { ApiError } from './errors';

// Per-address hourly limits, one per request. Reorders are also charged by the rows they move.
const HOURLY = [
  { name: 'lists', methods: ['POST'], limit: 20, path: /^\/api\/lists$/ },
  { name: 'unfurl', methods: ['POST'], limit: 60, path: /^\/api\/unfurl$/ },
  { name: 'claims', methods: ['POST'], limit: 30, path: /^\/api\/lists\/[^/]+\/items\/[^/]+\/claim$/ },
  { name: 'items', methods: ['POST', 'PATCH', 'DELETE'], limit: 300, path: /^\/api\/lists\/[^/]+\/items(\/[^/]+)?$/ },
];

// Any other write, so a new route is limited without being listed here.
const OTHER_WRITES = { name: 'writes', limit: 300 };
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

export const REORDER_ROWS_PER_HOUR = 4_000;
// Rows D1 writes in a UTC day, index rows included. The free plan stops all writes at 100,000.
export const DAILY_ROWS_PER_ADDRESS = 5_000;
export const DAILY_ROWS_TOTAL = 80_000;
// What anyone can start without holding a list. The total stops only these, keeping room for people with lists.
const OPENS_NEW = /^\/api\/(lists|unfurl)$/;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
export const secondsToNextHour = (now: Date) => Math.ceil((HOUR_MS - (now.getTime() % HOUR_MS)) / 1000);
const secondsToNextDay = (now: Date) => Math.ceil((DAY_MS - (now.getTime() % DAY_MS)) / 1000);
const limited = (retryAfter: number) => new ApiError('rate_limited', 'Too many requests, try again later', retryAfter);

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

// Keyed so a database reader cannot brute-force addresses; the window stops tracking across windows.
async function addressKey(env: Env, name: string, window: string, ip: string) {
  if (!env.IP_HASH_SECRET) throw new Error('IP_HASH_SECRET is not set');
  return `${name}:${await hmac(env.IP_HASH_SECRET, `${window}|${ip}`)}`;
}

// Adds cost to this address's count for the current UTC hour, unless that would pass the limit; then nothing is written.
export async function chargeHour(env: Env, name: string, ip: string, cost: number, limit: number, now: Date) {
  const window = `${now.toISOString().slice(0, 13)}:00:00.000Z`;
  const key = await addressKey(env, name, window, ip);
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

const TOTAL_KEY = 'rows:all';
const dayWindow = (now: Date) => `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;

async function rowsToday(env: Env, ip: string, now: Date) {
  const window = dayWindow(now);
  const key = await addressKey(env, 'rows', window, ip);
  const { results } = await env.DB
    .prepare('SELECT key, count FROM rate_limits WHERE key IN (?1, ?2) AND window_start = ?3')
    .bind(key, TOTAL_KEY, window)
    .all<{ key: string; count: number }>();
  const countOf = (wanted: string) => results.find((row) => row.key === wanted)?.count ?? 0;
  return { address: countOf(key), total: countOf(TOTAL_KEY) };
}

async function recordRows(env: Env, ip: string, rows: number, now: Date) {
  const window = dayWindow(now);
  const add = env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, ?3)
     ON CONFLICT (key, window_start) DO UPDATE SET count = count + ?3`,
  );
  // The 2 is for these two counter rows themselves.
  const keys = [await addressKey(env, 'rows', window, ip), TOTAL_KEY];
  await env.DB.batch(keys.map((key) => add.bind(key, window, rows + 2)));
}

type Metered = D1PreparedStatement & { raw: D1PreparedStatement };

// Counts the rows each query wrote, as D1 reports them. `first` reports nothing, so it runs as `all`.
function metered(db: D1Database) {
  let rows = 0;
  const count = <T extends D1Result>(result: T) => {
    rows += result.meta.rows_written ?? 0;
    return result;
  };
  const wrap = (raw: D1PreparedStatement): Metered =>
    ({
      raw,
      bind: (...values: unknown[]) => wrap(raw.bind(...values)),
      run: async () => count(await raw.run()),
      all: async () => count(await raw.all()),
      first: async (column?: string) => {
        const row = count(await raw.all<Record<string, unknown>>()).results[0];
        return row === undefined ? null : column === undefined ? row : row[column];
      },
    }) as unknown as Metered;
  return {
    db: {
      prepare: (sql: string) => wrap(db.prepare(sql)),
      batch: async (statements: Metered[]) => (await db.batch(statements.map((s) => s.raw))).map(count),
    } as unknown as D1Database,
    rows: () => rows,
  };
}

export const rateLimit: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const now = new Date();
  const ip = addressOf(c.req.raw);
  // The in-memory limiter runs first and shields the database from bursts.
  if (!(await c.env.GENERAL_LIMIT.limit({ key: ip })).success) throw limited(60);

  const env = c.env;
  const meter = metered(env.DB);
  c.env = { ...env, DB: meter.db };
  try {
    if (WRITE_METHODS.includes(c.req.method)) {
      // shortcut: checked before the request and added after it, so parallel requests can overshoot by
      // what they write; the hourly limits bound that. Reserve rows up front if it ever matters.
      const used = await rowsToday(env, ip, now);
      const opensNew = c.req.method === 'POST' && OPENS_NEW.test(c.req.path);
      if (used.address >= DAILY_ROWS_PER_ADDRESS || (opensNew && used.total >= DAILY_ROWS_TOTAL)) {
        throw limited(secondsToNextDay(now));
      }
      const hourly =
        HOURLY.find((rule) => rule.methods.includes(c.req.method) && rule.path.test(c.req.path)) ?? OTHER_WRITES;
      if (!(await chargeHour(c.env, hourly.name, ip, 1, hourly.limit, now))) throw limited(secondsToNextHour(now));
    }
    await next();
  } finally {
    // A failed count must not turn a write that happened into an error the app would retry.
    if (meter.rows()) await recordRows(env, ip, meter.rows(), now).catch(console.error);
  }
};
