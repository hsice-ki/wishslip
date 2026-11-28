import { ApiError } from './errors';
import { earliestOpenDate, type ListRow, type NewList } from './lifecycle';
import type { ItemChanges, ListChanges } from './store';

export type Body = Record<string, unknown>;

const THEMES = ['plain', 'birthday', 'christmas', 'valentines', 'hanukkah', 'eid', 'diwali'];
const OCCASIONS = ['birthday', 'christmas', 'valentines', 'other'];

const bad = (message: string) => new ApiError('bad_request', message);

export async function readBody(request: Request, optional = false): Promise<Body> {
  const raw = await request.text();
  if (optional && raw.trim() === '') return {};
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw bad('Body must be valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw bad('Body must be a JSON object');
  return body as Body;
}

function required(value: unknown, field: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 1 || text.length > max) throw bad(`${field} must be 1 to ${max} characters`);
  return text;
}

export function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim().length > max) {
    throw bad(`${field} must be a string of at most ${max} characters`);
  }
  return value.trim() || null;
}

function oneOf(value: unknown, field: string, allowed: string[]): string {
  if (typeof value !== 'string' || !allowed.includes(value)) throw bad(`${field} must be one of ${allowed.join(', ')}`);
  return value;
}

// Rejects other schemes so a stored link can never run script when the app opens it.
function webUrl(value: unknown, field: string): string | null {
  const text = optionalText(value, field, 2048);
  if (text === null) return null;
  const url = URL.parse(text);
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') throw bad(`${field} must be an http or https URL`);
  return url.href;
}

function eventDate(value: unknown, now: Date): string | null {
  if (value === null) return null;
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  // The round trip rejects dates like 02-30 that Date silently rolls over.
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw bad('eventDate must be a real date as YYYY-MM-DD');
  }
  // A past date would end the list at once and show its owner the claims.
  if (value < earliestOpenDate(now)) throw bad('eventDate cannot be in the past');
  return value;
}

export function listChanges(
  body: Body,
  kind: ListRow['kind'],
  now: Date,
  storedDate?: string | null,
): ListChanges {
  const changes: ListChanges = {};
  if (body.title !== undefined) changes.title = required(body.title, 'title', 80);
  if (body.ownerName !== undefined) changes.owner_name = optionalText(body.ownerName, 'ownerName', 40);
  if (body.theme !== undefined) changes.theme = oneOf(body.theme, 'theme', THEMES);
  if (kind === 'main') {
    if (body.occasion != null || body.eventDate != null) throw bad('A main wishlist has no occasion or eventDate');
  } else {
    if (body.occasion !== undefined) changes.occasion = oneOf(body.occasion, 'occasion', OCCASIONS);
    // Clients resend the stored date with other edits, even after it has passed.
    if (body.eventDate !== undefined && body.eventDate !== storedDate) {
      changes.event_date = eventDate(body.eventDate, now);
    }
  }
  return changes;
}

export function newList(body: Body, now: Date): NewList {
  const kind = oneOf(body.kind, 'kind', ['main', 'occasion']) as ListRow['kind'];
  const changes = listChanges({ ...body, occasion: body.occasion ?? undefined }, kind, now);
  return {
    kind,
    title: required(body.title, 'title', 80),
    owner_name: changes.owner_name ?? null,
    occasion: kind === 'main' ? null : (changes.occasion ?? 'other'),
    theme: oneOf(body.theme, 'theme', THEMES),
    event_date: changes.event_date ?? null,
  };
}

export function itemChanges(body: Body): ItemChanges {
  const changes: ItemChanges = {};
  if (body.title !== undefined) changes.title = required(body.title, 'title', 200);
  if (body.url !== undefined) changes.url = webUrl(body.url, 'url');
  if (body.imageUrl !== undefined) changes.image_url = webUrl(body.imageUrl, 'imageUrl');
  if (body.siteIcon !== undefined) changes.site_icon = webUrl(body.siteIcon, 'siteIcon');
  if (body.siteName !== undefined) changes.site_name = optionalText(body.siteName, 'siteName', 200);
  if (body.price !== undefined) changes.price = optionalText(body.price, 'price', 100);
  if (body.note !== undefined) changes.note = optionalText(body.note, 'note', 500);
  if (body.starred !== undefined) {
    if (typeof body.starred !== 'boolean') throw bad('starred must be true or false');
    changes.starred = body.starred ? 1 : 0;
  }
  return changes;
}

export function newItem(body: Body) {
  return { ...itemChanges(body), title: required(body.title, 'title', 200) };
}

export function itemIds(body: Body): string[] {
  const ids = body.itemIds;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw bad('itemIds must be a list of ids');
  return ids;
}
