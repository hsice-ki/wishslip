import { api, ApiError, errorMessage, isGone, isRefused } from './api';
import { ensureMainList, isEditKeyError, recoverOwnMain } from './owner';
import { storage } from './storage';
import type { List, ListData } from './types';

/** `name` is the title last seen on this device, for a list that did not load. */
export type Owned = { id: string; data?: ListData; error?: unknown; name?: string };

async function loadOwned(): Promise<Owned[]> {
  const ids = await storage.ownedListIds();
  const names = new Map((await storage.listNames()).map((n) => [n.id, n.title]));
  return Promise.all(
    ids.map(async (id) => {
      try {
        // Fetching with the token also counts as activity, so lists in use do not expire.
        const data = await api.getList(id, await storage.editToken(id));
        const { title } = data.list;
        if (names.get(id) !== title) await storage.saveListName({ id, title });
        return { id, data };
      } catch (error) {
        return { id, error, name: names.get(id) };
      }
    }),
  );
}

const sentence = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** Retrying cannot fix a gone list or a refused key, so each keeps a row with its own buttons. */
export const needsOwnRow = (error: unknown) => isGone(error) || isRefused(error);

/** Folds two or more failed loads into one notice with one retry. Null when there are fewer. */
export function groupFailures({
  owned,
  mainId,
  mainError,
}: {
  owned: Owned[];
  mainId: string | null;
  mainError: unknown;
}) {
  const failed: Pick<Owned, 'name' | 'error'>[] = owned.filter(
    (o) => !o.data && !needsOwnRow(o.error),
  );
  // A main wishlist that was never set up has no row of its own, but its load failed too.
  const elsewhere = mainError instanceof ApiError && mainError.code === 'conflict';
  if (mainError && !elsewhere && !owned.some((o) => o.id === mainId && !o.data)) {
    failed.push({ name: 'your wishlist', error: mainError });
  }
  if (failed.length < 2) return null;

  const reasons = [...new Set(failed.map((f) => errorMessage(f.error)))];
  const named = failed.flatMap((f) => (f.name ? [f.name] : []));
  const others = failed.length - named.length;
  if (named.length && others) named.push(`${others} more`);
  return {
    title: `${failed.length} lists did not load`,
    message:
      reasons.length === 1
        ? [named.length ? `Not loaded: ${sentence(named)}.` : '', reasons[0]].join(' ').trim()
        : failed.map((f) => `${f.name ?? 'A list'}: ${errorMessage(f.error)}`).join('\n'),
    needsEditLink: failed.some((f) => isEditKeyError(f.error)),
  };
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
