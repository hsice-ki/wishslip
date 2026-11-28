import { Platform } from 'react-native';

import type { Item, ItemInput, List, ListData, ListKind, Occasion, Theme, Unfurl } from './types';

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
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const MESSAGES: Record<ErrorCode, string> = {
  bad_request: 'The server did not accept those details. Check the fields and try again.',
  unauthorized: 'This device does not have edit rights for this list.',
  forbidden: 'This device is not allowed to do that.',
  not_found: 'That list or wish does not exist any more.',
  conflict: 'This changed since you loaded it. Reload and try again.',
  rate_limited: 'Too many requests. Wait a few minutes, then try again.',
  gone: 'This list has expired and was removed.',
  network: 'Could not reach Wishslip. Check your connection and try again.',
  unknown: 'Wishslip had a problem. Try again in a moment.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return MESSAGES[error.code];
  // Matched by name so the API client does not depend on device storage.
  const device = ['EditKeyError', 'EditSaveError'];
  if (error instanceof Error && device.includes(error.name)) return error.message;
  return MESSAGES.unknown;
}

export const isGone = (error: unknown) =>
  error instanceof ApiError && (error.code === 'not_found' || error.code === 'gone');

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
      throw new ApiError(code, response.status, data?.error?.message ?? `HTTP ${response.status}`);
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
  claim: (id: string, itemId: string, name?: string) =>
    request<{ claimToken: string }>(`${itemPath(id, itemId)}/claim`, {
      method: 'POST',
      body: name ? { name } : {},
    }),
  unclaim: (id: string, itemId: string, claimToken: string) =>
    request<void>(`${itemPath(id, itemId)}/claim`, {
      method: 'DELETE',
      headers: { 'X-Claim-Token': claimToken },
    }),
  unfurl: (url: string) => request<Unfurl>('/unfurl', { method: 'POST', body: { url } }),
};
