import type { Item, List, Role } from './types';

/** Starred wishes first, then position. */
export function sortWishes(items: Item[]): Item[] {
  return [...items].sort(
    (a, b) => Number(b.starred) - Number(a.starred) || a.position - b.position,
  );
}

/** Takes the order the owner dragged to and returns it as the server will show it. */
export function applyOrder(ordered: Item[]): Item[] {
  return sortWishes(ordered.map((wish, position) => ({ ...wish, position })));
}

/** Moves one wish a step within its starred group. Returns null when it cannot move. */
export function moveWish(items: Item[], id: string, step: -1 | 1): Item[] | null {
  const sorted = sortWishes(items);
  const from = sorted.findIndex((w) => w.id === id);
  const to = from + step;
  if (from < 0 || !sorted[to] || sorted[to].starred !== sorted[from].starred) return null;
  [sorted[from], sorted[to]] = [sorted[to], sorted[from]];
  return applyOrder(sorted);
}

/** Second spoiler guard. Only the server decides when an occasion list has ended. */
export function visibleItems(list: List, items: Item[], role: Role): Item[] {
  const sorted = sortWishes(items);
  if (role === 'viewer' || (list.kind === 'occasion' && list.ended)) return sorted;
  return sorted.map((wish) => ({ ...wish, claim: null }));
}

/** The oldest date the server accepts: yesterday in UTC, which is still today somewhere. */
export const earliestDate = (now = new Date()) =>
  new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function expiresSoon(list: List, now = new Date()): boolean {
  if (!list.expiresAt) return false;
  return Date.parse(list.expiresAt) - now.getTime() <= 7 * 24 * 60 * 60 * 1000;
}

export function formatDate(iso: string): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const wishCount = (n: number) => `${n} ${n === 1 ? 'wish' : 'wishes'}`;

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Accepts only http(s). Bare domains get https. */
export function toHttpUrl(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    const web = url.protocol === 'http:' || url.protocol === 'https:';
    return web && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** Shop apps share text like "Look at this https://shop.example/x". */
export function findUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? toHttpUrl(match[0].replace(/[).,!?]+$/, '')) : toHttpUrl(text);
}

/** Reads the secret from "/e/<id>#<token>". */
export function tokenFromUrl(url: string): string | null {
  const token = url.split('#')[1] ?? '';
  return /^[A-Za-z0-9_-]{16,}$/.test(token) ? token : null;
}
