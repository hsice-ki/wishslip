import { api, ApiError } from './api';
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

export const MAIN_ELSEWHERE = 'Open your edit link to get your wishlist back';
