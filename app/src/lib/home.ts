import { api, isGone } from './api';
import { ensureMainList, recoverOwnMain } from './owner';
import { storage } from './storage';
import type { List, ListData } from './types';

export type Owned = { id: string; data?: ListData; error?: unknown };

async function loadOwned(): Promise<Owned[]> {
  const ids = await storage.ownedListIds();
  return Promise.all(
    ids.map(async (id) => {
      try {
        // Fetching with the token also counts as activity, so lists in use do not expire.
        return { id, data: await api.getList(id, await storage.editToken(id)) };
      } catch (error) {
        return { id, error };
      }
    }),
  );
}

/** Nothing here removes a key: a "gone" answer can come from a wrong address or database. */
export async function loadHome() {
  let mainError: unknown = null;
  let unsaved = false;
  await ensureMainList().then(
    ({ saved }) => void (unsaved = !saved),
    (error) => void (mainError = error),
  );
  let owned = await loadOwned();
  const mainId = await storage.mainListId();
  const expired = owned.some((o) => o.id !== mainId && isGone(o.error));
  if (expired && (await recoverOwnMain())) owned = await loadOwned();
  return {
    owned,
    friends: await storage.friends(),
    mainId: await storage.mainListId(),
    ownMainId: await storage.ownMainId(),
    mainError,
    unsaved,
  };
}

/** Lists a shared link can be added to, with this device's main wishlist first and preselected. */
export async function loadAddChoices() {
  let failure: unknown = null;
  let unsaved = false;
  await ensureMainList().then(
    ({ saved }) => void (unsaved = !saved),
    (error) => void (failure = error),
  );
  const owned = await loadOwned();
  const mainId = await storage.mainListId();
  const rank = (list: List) => (list.id === mainId ? 0 : list.kind === 'main' ? 1 : 2);
  const lists = owned
    .flatMap((o) => (o.data ? [o.data.list] : []))
    .sort((a, b) => rank(a) - rank(b));
  const failed = owned.filter((o) => !o.data);
  if (!lists.length) throw failure ?? failed[0]?.error;
  return {
    lists,
    mainId,
    ownMainId: await storage.ownMainId(),
    // Null when the main wishlist is missing, so another list is never picked silently.
    preselected: lists[0].id === mainId ? mainId : null,
    problem: failure ?? failed[0]?.error ?? null,
    unsaved,
  };
}
