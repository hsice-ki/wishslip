import { api, ApiError, errorMessage } from './api';
import type { NewList } from './api';
import { storage } from './storage';
import type { List } from './types';

/** Creates a list and keeps its edit token. `saved` is false when the device refused to store it. */
export async function createList(body: NewList): Promise<{ list: List; saved: boolean }> {
  const ownerName = (await storage.firstName()) || undefined;
  const { list, editToken } = await api.createList(await storage.ownerKey(), {
    ownerName,
    ...body,
  });
  const saved = await storage.saveEditToken(list.id, editToken);
  if (list.kind === 'main') await storage.setMainListId(list.id);
  return { list, saved };
}

let pending: Promise<void> | null = null;
// Remembered so every visit home does not spend a rate-limited request on the same answer.
let conflict: ApiError | null = null;

/**
 * Makes sure this device holds a main wishlist. The server may hand back one it created itself.
 * Rejects with a `conflict` ApiError when the main wishlist belongs to another edit link.
 */
export function ensureMainList(): Promise<void> {
  pending ??= (async () => {
    const id = await storage.mainListId();
    if (id && (await storage.editToken(id))) return;
    if (conflict) throw conflict;
    try {
      await createList({ kind: 'main', title: 'My wishlist', theme: 'plain' });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') conflict = error;
      throw error;
    }
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/**
 * Gains edit rights from an edit link. The token is checked first, so a bad link cannot
 * overwrite a working one. `saved` is false when the device refused to store it.
 */
export async function importEditLink(listId: string, token: string): Promise<{ saved: boolean }> {
  const { list, role } = await api.getList(listId, token);
  if (role !== 'owner') throw new ApiError('unauthorized', 401, 'Edit token rejected');
  const saved = await storage.saveEditToken(listId, token);
  await storage.removeFriend(listId);
  if (list.kind === 'main') {
    // A working main wishlist keeps its place. A second one is only labelled, never merged.
    const mainId = await storage.mainListId();
    const working = mainId ? await storage.editToken(mainId).catch(() => null) : null;
    if (!working) await storage.setMainListId(listId);
  }
  return { saved };
}

export function importMessage(error: unknown): string {
  const refused =
    error instanceof ApiError && (error.code === 'unauthorized' || error.code === 'forbidden');
  return refused
    ? 'The secret part does not match this list. Copy the whole edit link and open it again.'
    : errorMessage(error);
}

export const MAIN_ELSEWHERE = 'Open your edit link to get your wishlist back';
