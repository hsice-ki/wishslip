import { Platform } from 'react-native';

import type { Item, ItemInput, List, ListData, ListKind, Occasion, Theme, Unfurl } from './types';
import { formatDate, localToday } from './wishes';

const CODES = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'gone',
] as const;

export type ErrorCode = (typeof CODES)[number] | 'network' | 'unknown';

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message: string,
    /** Seconds the server asks us to wait, on a `rate_limited` answer. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The field the server refused, so a screen can put the message beside it. */
  get field(): string | undefined {
    return /^(\w+) must /.exec(this.message)?.[1];
  }
}

const NO_MATCH =
  'The edit link saved on this device no longer matches this list. Open the current edit link, or remove the old one from this device.';

const MESSAGES: Record<ErrorCode, string> = {
  bad_request: 'The server did not accept those details. Check the fields and try again.',
  unauthorized: NO_MATCH,
  forbidden: NO_MATCH,
  not_found: 'That list or wish does not exist any more.',
  conflict: 'This changed since you loaded it. Reload and try again.',
  rate_limited: 'Too many requests. Wait a few minutes, then try again.',
  gone: 'This list has expired and was removed.',
  network: 'Could not reach Wishslip. Check your connection and try again.',
  unknown: 'Wishslip had a problem. Try again in a moment.',
};

export const DATE_PAST = 'Pick today or a later date.';
export const DATE_TOO_LATE = 'Pick a date within the next 5 years.';
// A browser date picker shows its own format, so only the native text field names one.
export const DATE_INCOMPLETE =
  Platform.OS === 'web'
    ? 'Enter the full date.'
    : 'Enter the full date as year-month-day, like 2027-03-14.';

function dateTooEarly(earliest: string, now = new Date()): string {
  if (earliest <= localToday(now)) return DATE_PAST;
  if (earliest === localToday(new Date(now.getTime() + 86_400_000))) {
    return 'Pick tomorrow or a later date.';
  }
  return `Pick ${formatDate(earliest)} or a later date.`;
}

const FIELDS: Record<string, string> = {
  title: 'title',
  ownerName: 'name',
  name: 'name',
  note: 'note',
  price: 'price',
  siteName: 'shop name',
  url: 'link',
  imageUrl: 'picture link',
  siteIcon: 'site icon link',
};
const FIELD = `(${Object.keys(FIELDS).join('|')})`;

/** The API's own wording is matched here and never shown. Anything unmatched uses its code. */
const RULES: [RegExp, (...found: string[]) => string][] = [
  [/^eventDate must be (\d{4}-\d{2}-\d{2}) or later$/, (earliest) => dateTooEarly(earliest)],
  [/^eventDate must be \S+ or earlier$/, () => DATE_TOO_LATE],
  [/^eventDate must be a real date/, () => DATE_INCOMPLETE],
  [
    new RegExp(`^${FIELD} must be 1 to (\\d+) characters$`),
    (field, max) => `The ${FIELDS[field]} needs 1 to ${max} characters.`,
  ],
  [
    new RegExp(`^${FIELD} must be a string of at most (\\d+) characters$`),
    (field, max) => `Keep the ${FIELDS[field]} to ${max} characters or fewer.`,
  ],
  [
    new RegExp(`^${FIELD} must be an http or https URL$`),
    (field) => `The ${FIELDS[field]} must start with http or https.`,
  ],
  [
    new RegExp(`^${FIELD} must be at most \\d+ characters once encoded$`),
    (field) => `The ${FIELDS[field]} is too long. Use a shorter one.`,
  ],
  [/^An edit link cannot be used/, () => 'That is an edit link, so it cannot go on a wish.'],
  [/^This list is full$/, () => 'This list is full. Delete a wish before adding another.'],
  [/^This list has ended/, () => 'This list has ended. Choose what happens to it first.'],
  [/already has a main wishlist$/, () => 'This device already has a main wishlist.'],
];

function waitFor(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : [Math.ceil(minutes / 60), 'hour'];
  return `Too many requests. Try again in ${n} ${unit}${n === 1 ? '' : 's'}.`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    for (const [pattern, say] of RULES) {
      const found = pattern.exec(error.message);
      if (found) return say(...found.slice(1));
    }
    if (error.code === 'rate_limited' && error.retryAfter) return waitFor(error.retryAfter);
    return MESSAGES[error.code];
  }
  // Matched by name so the API client does not depend on device storage.
  const device = ['EditKeyError', 'EditSaveError'];
  if (error instanceof Error && device.includes(error.name)) return error.message;
  return MESSAGES.unknown;
}

/** A toast has two narrow lines, so it gets a few words where a page gets `errorMessage`. */
export function briefReason(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.message === 'This list is full') return 'The list is full.';
    if (/^This list has ended/.test(error.message)) return 'The list has ended.';
    if (error.code === 'network') return 'Check your connection.';
    if (isRefused(error)) return 'Edit link is wrong.';
    if (isGone(error)) return 'It was removed.';
    if (error.code === 'rate_limited') return 'Try again later.';
    if (error.code === 'bad_request') return 'Check the details.';
  }
  if (error instanceof Error && error.name === 'EditSaveError') return 'Allow storage first.';
  if (error instanceof Error && error.name === 'ClaimSaveError') return 'Your claim was not sent. Allow storage first.';
  if (error instanceof Error && error.name === 'EditKeyError') return 'Edit key unreadable.';
  return 'Try again.';
}

export const isGone = (error: unknown) =>
  error instanceof ApiError && (error.code === 'not_found' || error.code === 'gone');

/** The server turned down the edit key this device holds. */
export const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.code === 'unauthorized' || error.code === 'forbidden');

/** Origin that serves both the API and the web app. Empty means same origin. */
export function apiOrigin(): string {
  if (Platform.OS === 'web') return '';
  return (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
}

type Options = { method?: string; body?: unknown; headers?: Record<string, string> };

async function request<T>(path: string, { method = 'GET', body, headers }: Options = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${apiOrigin()}/api${path}`, {
      method,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    }).catch(() => {
      throw new ApiError('network', 0, 'Request failed');
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const code = CODES.find((c) => c === data?.error?.code) ?? 'unknown';
      const retryAfter = Number(response.headers?.get('retry-after')) || undefined;
      throw new ApiError(code, response.status, data?.error?.message ?? `HTTP ${response.status}`, retryAfter);
    }
    // A 2xx without JSON means something other than the API answered, such as the web app's HTML.
    if (data === null) throw new ApiError('unknown', response.status, 'Response was not JSON');
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

const bearer = (editToken: string) => ({ Authorization: `Bearer ${editToken}` });
const listPath = (id: string) => `/lists/${encodeURIComponent(id)}`;
const itemPath = (id: string, itemId: string) =>
  `${listPath(id)}/items/${encodeURIComponent(itemId)}`;

export type NewList = {
  kind: ListKind;
  title: string;
  ownerName?: string;
  occasion?: Occasion;
  theme: Theme;
  eventDate?: string;
};

export type ListPatch = Partial<
  Pick<List, 'title' | 'ownerName' | 'occasion' | 'theme' | 'eventDate'>
>;

export const api = {
  createList: (ownerKey: string, body: NewList & { editToken: string }) =>
    request<{ list: List; editToken?: string }>('/lists', {
      method: 'POST',
      body,
      headers: { 'X-Owner-Key': ownerKey },
    }),
  getList: (id: string, editToken?: string | null) =>
    request<ListData>(listPath(id), { headers: editToken ? bearer(editToken) : undefined }),
  updateList: (id: string, editToken: string, body: ListPatch) =>
    request<{ list: List }>(listPath(id), { method: 'PATCH', body, headers: bearer(editToken) }),
  deleteList: (id: string, editToken: string) =>
    request<void>(listPath(id), { method: 'DELETE', headers: bearer(editToken) }),
  keepList: (id: string, editToken: string) =>
    request<{ list: List }>(`${listPath(id)}/keep`, {
      method: 'POST',
      headers: bearer(editToken),
    }),
  moveToMain: (id: string, editToken: string, ownerKey: string, mainEditToken: string) =>
    request<{ mainListId: string; moved: number; skipped?: number; mainEditToken?: string }>(
      `${listPath(id)}/move-to-main`,
      {
        method: 'POST',
        body: { mainEditToken },
        headers: { ...bearer(editToken), 'X-Owner-Key': ownerKey },
      },
    ),
  addItem: (id: string, editToken: string, body: ItemInput) =>
    request<{ item: Item }>(`${listPath(id)}/items`, {
      method: 'POST',
      body,
      headers: bearer(editToken),
    }),
  updateItem: (id: string, itemId: string, editToken: string, body: Partial<ItemInput>) =>
    request<{ item: Item }>(itemPath(id, itemId), {
      method: 'PATCH',
      body,
      headers: bearer(editToken),
    }),
  deleteItem: (id: string, itemId: string, editToken: string) =>
    request<void>(itemPath(id, itemId), { method: 'DELETE', headers: bearer(editToken) }),
  reorder: (id: string, editToken: string, itemIds: string[]) =>
    request<void>(`${listPath(id)}/order`, {
      method: 'PUT',
      body: { itemIds },
      headers: bearer(editToken),
    }),
  claim: (id: string, itemId: string, claimToken: string, name?: string) =>
    request<{ claimToken: string }>(`${itemPath(id, itemId)}/claim`, {
      method: 'POST',
      body: name ? { claimToken, name } : { claimToken },
    }),
  unclaim: (id: string, itemId: string, claimToken: string) =>
    request<void>(`${itemPath(id, itemId)}/claim`, {
      method: 'DELETE',
      headers: { 'X-Claim-Token': claimToken },
    }),
  unfurl: (url: string) => request<Unfurl>('/unfurl', { method: 'POST', body: { url } }),
};
