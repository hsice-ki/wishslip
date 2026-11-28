import { api, ApiError, errorMessage } from './api';
import type { NewList } from './api';
import { settled } from './queue';
import { EditKeyError, storage } from './storage';
import type { List, ListData } from './types';
import { moveMessage } from './wishes';

/** What every owner action tells a screen: where to go, whether the keys stuck, what to say. */
export type Outcome = { openId: string | null; saved: boolean; message: string };

const UNSAVED = 'This device would not save your edit rights. Copy the edit link now.';

const outcome = (openId: string | null, saved: boolean, message: string): Outcome => ({
  openId,
  saved,
  message: saved ? message : `${message === 'List created' ? '' : `${message} `}${UNSAVED}`,
});

/** The device's main wishlist id, only while its key can be read. */
async function workingMain(): Promise<string | null> {
  const id = await storage.mainListId();
  const token = id ? await storage.editToken(id).catch(() => null) : null;
  return token ? id : null;
}

/** Creates a list. The edit token is on the device before the server hears of it. */
export async function createList(body: NewList): Promise<Outcome> {
  const ownerKey = await storage.ownerKey();
  const main = body.kind === 'main';
  // One owner has one main wishlist, so every attempt at it shares a token.
  const token = await storage.pendingToken(body.kind, main ? '' : JSON.stringify(body));
  const ownerName = (await storage.firstName()) || undefined;
  const result = await api.createList(ownerKey, { ownerName, ...body, editToken: token });
  const { id } = result.list;
  const saved = await storage.saveEditToken(id, result.editToken ?? token, {
    own: main,
    main: main && !(await workingMain()),
  });
  // Kept when saving failed, so a later launch can ask for the same list again.
  if (saved) await storage.clearPendingToken(body.kind);
  return outcome(id, saved, 'List created');
}

let pending: Promise<{ saved: boolean }> | null = null;
// Remembered so every visit home does not spend a rate-limited request on the same answer.
let conflict: ApiError | null = null;

async function createMain(): Promise<Outcome> {
  if (conflict) throw conflict;
  try {
    return await createList({ kind: 'main', title: 'My wishlist', theme: 'plain' });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'conflict') conflict = error;
    throw error;
  }
}

/**
 * Makes sure this device holds a main wishlist. The server may hand back one it created itself.
 * Rejects with a `conflict` ApiError when the main wishlist belongs to another edit link.
 */
export function ensureMainList(): Promise<{ saved: boolean }> {
  pending ??= (async () => {
    const id = await storage.mainListId();
    if (id) {
      try {
        const token = await storage.editToken(id);
        if (token) {
          // A reinstall keeps the key but loses the index, so list it again.
          const listed = (await storage.ownedListIds()).includes(id);
          return { saved: listed || (await storage.saveEditToken(id, token)) };
        }
      } catch (error) {
        // An unconfirmed creation can still be asked for again with the same token.
        if (!(await storage.hasPendingToken('main'))) throw error;
      }
    }
    return { saved: (await createMain()).saved };
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/**
 * For a device whose main wishlist came from an edit link: the server may have moved an expired
 * list into a wishlist under this device's owner key that nobody holds yet. Resolves true if asked.
 */
export async function recoverOwnMain(): Promise<boolean> {
  if (await storage.ownMainId()) return false;
  try {
    await createMain();
    return true;
  } catch {
    // Home reports its own load errors, and the next visit tries again.
    return false;
  }
}

/** Reads a list as its owner when this device holds the key, and never as a viewer by mistake. */
export async function loadList(id: string): Promise<ListData & { token: string | null }> {
  await settled(id);
  // The token is read first so an owner is never shown the viewer's claims.
  const token = await storage.editToken(id);
  const result = await api.getList(id, token);
  if (token && result.role !== 'owner') {
    throw new ApiError('unauthorized', 401, 'Edit token rejected');
  }
  return { ...result, token };
}

/** Looks at an edit link without storing anything. Throws when the token is refused. */
export async function checkEditLink(
  listId: string,
  token: string,
): Promise<{ list: List; held: boolean; couldBeMain: boolean }> {
  const { list, role } = await api.getList(listId, token);
  if (role !== 'owner') throw new ApiError('unauthorized', 401, 'Edit token rejected');
  const held = (await storage.editToken(listId).catch(() => null)) === token;
  const couldBeMain = list.kind === 'main' && (await storage.mainListId()) !== listId;
  return { list, held, couldBeMain };
}

/** Stores edit rights the person agreed to. `asMain` needs their separate agreement. */
export async function adoptList(
  list: List,
  token: string,
  { asMain = false } = {},
): Promise<Outcome> {
  const saved = await storage.saveEditToken(list.id, token, { main: asMain });
  await storage.removeFriend(list.id);
  return outcome(list.id, saved, 'Edit link opened');
}

/** Moves unclaimed wishes of an ended list to the main wishlist. */
export async function moveToMain(listId: string, token: string): Promise<Outcome> {
  const ownerKey = await storage.ownerKey();
  const offered = await storage.pendingToken('main');
  let result;
  try {
    result = await api.moveToMain(listId, token, ownerKey, offered);
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'not_found')) throw error;
    return alreadyMoved(listId);
  }
  const mainId = result.mainListId;
  let held = !!(await storage.editToken(mainId).catch(() => null));
  let saved = true;
  if (!held) {
    // The wishlist may have been made with our token now or by an attempt whose reply was lost.
    const candidate = result.mainEditToken ?? offered;
    const ours =
      !!result.mainEditToken ||
      (await api.getList(mainId, candidate).then(
        (d) => d.role === 'owner',
        () => false,
      ));
    if (ours) {
      saved = await storage.saveEditToken(mainId, candidate, {
        own: true,
        main: !(await workingMain()),
      });
      held = true;
    }
  }
  if (held && saved) await storage.clearPendingToken('main');
  const moved = moveMessage(result.moved, result.skipped);
  // Wishes that did not fit stay here, so this list and its key must survive.
  if (result.skipped) return outcome(listId, saved, moved);
  await forgetList(listId);
  // Without its edit token the wishlist would open as a viewer and show claims.
  return outcome(held ? mainId : null, saved, moved);
}

/**
 * The source list is gone: an earlier move got through and its reply was lost. Asking for the main
 * wishlist with the same token returns the one that move made.
 */
async function alreadyMoved(listId: string): Promise<Outcome> {
  const own = await storage.ownMainId();
  const token = own ? await storage.editToken(own).catch(() => null) : null;
  const answers =
    !!token &&
    (await api.getList(own!, token).then(
      () => true,
      () => false,
    ));
  const main = answers
    ? { openId: own, saved: true }
    : await createList({ kind: 'main', title: 'My wishlist', theme: 'plain' });
  // Forgotten only now that the server has proved it is the right one.
  await forgetList(listId);
  return outcome(main.openId, main.saved, 'Those wishes were already moved.');
}

export async function deleteList(listId: string, token: string): Promise<Outcome> {
  await api.deleteList(listId, token);
  await forgetList(listId);
  return outcome(null, true, 'List deleted');
}

/** Drops a list from this device only. Call it when the person asked. */
export async function forgetList(listId: string): Promise<void> {
  await storage.forgetList(listId);
  await storage.removeFriend(listId);
}

export function importMessage(error: unknown): string {
  const refused =
    error instanceof ApiError && (error.code === 'unauthorized' || error.code === 'forbidden');
  return refused
    ? 'The secret part does not match this list. Copy the whole edit link and open it again.'
    : errorMessage(error);
}

export const isEditKeyError = (error: unknown) => error instanceof EditKeyError;

export const MAIN_ELSEWHERE = 'Open your edit link to get your wishlist back';
