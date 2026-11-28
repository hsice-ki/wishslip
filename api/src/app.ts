import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { hashToken, newToken } from './crypto';
import type { Env } from './env';
import { ApiError } from './errors';
import {
  assertDateEditable,
  createList,
  isGone,
  keepList,
  moveToMain,
  toItem,
  toList,
  updateList,
  type ListRow,
} from './lifecycle';
import { injectPreview } from './preview';
import { rateLimit } from './ratelimit';
import * as store from './store';
import { unfurl } from './unfurl/fetch';
import { BlockedUrl } from './unfurl/guard';
import * as validate from './validate';

type App = { Bindings: Env };

export const app = new Hono<App>();

// Only the local Expo web dev server is cross-origin; the deployed app shares the API's origin.
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const localCors = cors({
  origin: (origin) => origin,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowHeaders: ['Authorization', 'Content-Type', 'X-Owner-Key', 'X-Claim-Token'],
});

async function liveList(c: Context<App>, now: Date): Promise<ListRow> {
  const list = await store.findList(c.env.DB, c.req.param('id')!);
  if (!list) throw new ApiError('not_found', 'List not found');
  if (isGone(list, now)) throw new ApiError('gone', 'This list has expired');
  return list;
}

// A wrong token is refused rather than downgraded to viewer, which would show an owner the claims.
async function requireToken(c: Context<App>, list: ListRow): Promise<void> {
  const header = c.req.header('authorization');
  if (!header) throw new ApiError('unauthorized', 'An edit token is required');
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (!token || (await hashToken(token)) !== list.edit_token_hash) {
    throw new ApiError('forbidden', 'This edit token does not match');
  }
}

async function ownedList(c: Context<App>, now: Date): Promise<ListRow> {
  const list = await liveList(c, now);
  await requireToken(c, list);
  return list;
}

async function ownerKeyHash(c: Context<App>): Promise<string> {
  const key = c.req.header('x-owner-key');
  if (!key) throw new ApiError('unauthorized', 'X-Owner-Key is required');
  if (!/^[\w-]{43}$/.test(key)) throw new ApiError('bad_request', 'X-Owner-Key must be 32 bytes as base64url');
  return hashToken(key);
}

app.use(async (c, next) => {
  await next();
  c.header('X-Robots-Tag', 'noindex');
});
// Ahead of the rate limit so a 429 stays readable to the dev app.
app.use('/api/*', (c, next) => (LOCAL_ORIGIN.test(c.req.header('origin') ?? '') ? localCors(c, next) : next()));
app.use('/api/*', rateLimit);
app.use('/l/*', rateLimit);
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 64 * 1024,
    onError: () => {
      throw new ApiError('bad_request', 'Body is too large');
    },
  }),
);

app.post('/api/lists', async (c) => {
  const now = new Date();
  const owner = await ownerKeyHash(c);
  const fields = validate.newList(await validate.readBody(c.req.raw), now);
  const editToken = newToken();
  const list = await createList(c.env.DB, fields, owner, await hashToken(editToken), now);
  return c.json({ list: toList(list, now), editToken }, 201);
});

app.get('/api/lists/:id', async (c) => {
  const now = new Date();
  let list = await liveList(c, now);
  let role: 'owner' | 'viewer' = 'viewer';
  if (c.req.header('authorization')) {
    await requireToken(c, list);
    role = 'owner';
    list = await store.touchList(c.env.DB, list, now);
  }
  const items = await store.listItems(c.env.DB, list.id);
  c.header('Cache-Control', 'no-store');
  return c.json({ list: toList(list, now), items: items.map((item) => toItem(item, list, role, now)), role });
});

app.patch('/api/lists/:id', async (c) => {
  const now = new Date();
  const list = await ownedList(c, now);
  const body = await validate.readBody(c.req.raw);
  assertDateEditable(list, body.eventDate, now);
  const changes = validate.listChanges(body, list.kind, now, list.event_date);
  return c.json({ list: toList(await updateList(c.env.DB, list, changes, now), now) });
});

app.delete('/api/lists/:id', async (c) => {
  const list = await ownedList(c, new Date());
  await store.deleteList(c.env.DB, list.id);
  return c.body(null, 204);
});

app.post('/api/lists/:id/keep', async (c) => {
  const now = new Date();
  const list = await ownedList(c, now);
  return c.json({ list: toList(await keepList(c.env.DB, list, now), now) });
});

app.post('/api/lists/:id/move-to-main', async (c) => {
  const now = new Date();
  const list = await ownedList(c, now);
  const owner = await ownerKeyHash(c);
  const mainEditToken = newToken();
  const { mainListId, moved, created } = await moveToMain(
    c.env.DB,
    list,
    owner,
    await hashToken(mainEditToken),
    now,
  );
  return c.json({ mainListId, moved, ...(created && { mainEditToken }) });
});

app.post('/api/lists/:id/items', async (c) => {
  const now = new Date();
  const list = await ownedList(c, now);
  const fields = validate.newItem(await validate.readBody(c.req.raw));
  const item = await store.addItem(c.env.DB, list.id, fields);
  return c.json({ item: toItem(item, list, 'owner', now) }, 201);
});

app.patch('/api/lists/:id/items/:itemId', async (c) => {
  const now = new Date();
  const list = await ownedList(c, now);
  const changes = validate.itemChanges(await validate.readBody(c.req.raw));
  const item = await store.updateItem(c.env.DB, list.id, c.req.param('itemId'), changes);
  return c.json({ item: toItem(item, list, 'owner', now) });
});

app.delete('/api/lists/:id/items/:itemId', async (c) => {
  const list = await ownedList(c, new Date());
  await store.deleteItem(c.env.DB, list.id, c.req.param('itemId'));
  return c.body(null, 204);
});

app.put('/api/lists/:id/order', async (c) => {
  const list = await ownedList(c, new Date());
  await store.reorderItems(c.env.DB, list.id, validate.itemIds(await validate.readBody(c.req.raw)));
  return c.body(null, 204);
});

app.post('/api/lists/:id/items/:itemId/claim', async (c) => {
  const list = await liveList(c, new Date());
  const body = await validate.readBody(c.req.raw, true);
  const name = validate.optionalText(body.name, 'name', 40);
  const claimToken = newToken();
  await store.claimItem(c.env.DB, list.id, c.req.param('itemId'), await hashToken(claimToken), name);
  return c.json({ claimToken }, 201);
});

app.delete('/api/lists/:id/items/:itemId/claim', async (c) => {
  const list = await liveList(c, new Date());
  const token = c.req.header('x-claim-token');
  if (!token) throw new ApiError('unauthorized', 'X-Claim-Token is required');
  await store.unclaimItem(c.env.DB, list.id, c.req.param('itemId'), await hashToken(token));
  return c.body(null, 204);
});

app.post('/api/unfurl', async (c) => {
  const body = await validate.readBody(c.req.raw);
  const url = typeof body.url === 'string' && body.url.length <= 2048 ? URL.parse(body.url.trim()) : null;
  if (!url) throw new ApiError('bad_request', 'url must be a valid link');
  try {
    return c.json(await unfurl(c.env.DB, url, new Date()));
  } catch (error) {
    if (error instanceof BlockedUrl) throw new ApiError('bad_request', error.message);
    throw error;
  }
});

app.get('/l/:id', async (c) => {
  const list = await store.findList(c.env.DB, c.req.param('id'));
  // "/" is the asset binding's address for index.html; "/index.html" only redirects there.
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url));
  if (!page.ok) return new Response(page.body, page);
  return injectPreview(page, list && !isGone(list, new Date()) ? list : null);
});

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: { code: 'not_found', message: 'No such endpoint' } }, 404);
  }
  return c.env.ASSETS.fetch(c.req.raw).then((response) => new Response(response.body, response));
});

app.onError((error, c) => {
  if (!(error instanceof ApiError)) console.error(error);
  const { code, message, status } =
    error instanceof ApiError ? error : new ApiError('internal', 'Something went wrong');
  return c.json({ error: { code, message } }, status);
});
