import type { ListPatch } from './api';
import type { Item, List, Occasion, Role, Theme } from './types';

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

/** A new list may be for today, as the owner's calendar has it. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** A changed date must be at least tomorrow in UTC. */
export const tomorrowUtc = (now = new Date()) => isoDay(new Date(now.getTime() + 86_400_000));

/** Dates may be at most 5 years ahead. */
export function latestDate(now = new Date()): string {
  const date = new Date(now);
  date.setUTCFullYear(date.getUTCFullYear() + 5);
  return isoDay(date);
}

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

/** The one banner above an owner's list, or null when there is nothing to warn about. */
export function ownerBanner(list: List, now = new Date()): string | null {
  const ended = list.kind === 'occasion' && list.ended;
  const date = expiresSoon(list, now) ? formatDate(list.expiresAt!) : null;
  if (ended) {
    const deadline = date
      ? ` If you have not chosen by ${date}, unclaimed wishes move to your wishlist and this list is deleted.`
      : '';
    return `This occasion has passed. Choose what happens to the list.${deadline}`;
  }
  if (!date) return null;
  return list.kind === 'occasion' && list.eventDate
    ? `On ${date}, unclaimed wishes move to your wishlist and this list is deleted.`
    : `This list will be deleted on ${date} if it stays unused. Opening it counts as use.`;
}

export const wishCount = (n: number) => `${n} ${n === 1 ? 'wish' : 'wishes'}`;

export function moveMessage(moved: number, skipped = 0): string {
  const done = `Moved ${wishCount(moved)}.`;
  return skipped > 0 ? `Moved ${moved}. ${skipped} did not fit: wishlist full.` : done;
}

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

/** A second main wishlist came from another device's edit link, so say which is which. */
export function homeTitle(list: List, mainId: string | null, mainCount: number): string {
  const other = list.kind === 'main' && mainCount > 1 && list.id !== mainId;
  return other ? `${list.title} (from another device)` : list.title;
}

type ListForm = {
  title: string;
  ownerName: string;
  theme: Theme;
  occasion: Occasion;
  eventDate: string | null;
};

/** Only what the owner changed and may change: main lists have no occasion, ended lists no date. */
export function listChanges(list: List, form: ListForm): ListPatch {
  const changes: ListPatch = {};
  if (form.title !== list.title) changes.title = form.title;
  const ownerName = form.ownerName.trim() || null;
  if (ownerName !== list.ownerName) changes.ownerName = ownerName;
  if (form.theme !== list.theme) changes.theme = form.theme;
  if (list.kind === 'main') return changes;
  if (form.occasion !== (list.occasion ?? 'other')) changes.occasion = form.occasion;
  if (!list.ended && form.eventDate !== list.eventDate) changes.eventDate = form.eventDate;
  return changes;
}

const EDIT_PATH = /\/e\/([A-Za-z0-9_-]+)\/?#([A-Za-z0-9_-]{16,})(?![A-Za-z0-9_-])/;

/** Finds "https://host/e/<id>#<token>", or the app scheme form, in pasted or shared text. */
export function parseEditLink(text: string): { id: string; token: string } | null {
  const match = text.match(EDIT_PATH);
  return match ? { id: match[1], token: match[2] } : null;
}

/** The list id of a share link from `origin`. Other sites' "/l/" pages are shops, not lists. */
export function parseShareLink(text: string, origin: string): string | null {
  if (!origin) return null;
  const at = text.toLowerCase().indexOf(`${origin.toLowerCase()}/l/`);
  const match =
    at < 0 ? null : text.slice(at + origin.length).match(/^\/l\/([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/);
  return match ? match[1] : null;
}

/**
 * True for anything that would publish edit rights if saved on a wish. Our ids are 22 characters
 * and tokens 43, which keeps shop addresses with their own "/e/" path out.
 */
export function isEditLink(text: string, origin = ''): boolean {
  return (
    /\/e\/[A-Za-z0-9_-]{22}\/?#[A-Za-z0-9_-]{43}/.test(text) ||
    /wishslip:\/\/\/?e\//i.test(text) ||
    (!!origin && text.toLowerCase().includes(`${origin.toLowerCase()}/e/`))
  );
}

/** Reads the secret from "/e/<id>#<token>". */
export function tokenFromUrl(url: string): string | null {
  const token = url.split('#')[1] ?? '';
  return /^[A-Za-z0-9_-]{16,}$/.test(token) ? token : null;
}

/** What a friend is told before claiming. Claims on a list without a date never reach the owner. */
export function viewerIntro({ kind, eventDate, ownerName }: Pick<List, 'kind' | 'eventDate' | 'ownerName'>) {
  const until = kind === 'main' || !eventDate ? '' : ' until the date has passed';
  return `Pick a gift. ${ownerName || 'The owner'} will not see who is getting what${until}.`;
}

/** `month` is `YYYY-MM`. UTC throughout, so the device's time zone never moves a day. */
export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split('-').map(Number);
  return isoDay(new Date(Date.UTC(year, m - 1 + by, 1))).slice(0, 7);
}

/** The cells of a Sunday-first month grid: nulls up to the 1st, then each day as `YYYY-MM-DD`. */
export function monthCells(month: string): (string | null)[] {
  const [year, m] = month.split('-').map(Number);
  const lead = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];
}
