import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { ListKind, Theme } from './types';

/** The one seam: where strings live. Either method may throw. */
export type Backend = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
};

export type SavedList = { id: string; title: string };

/** Thrown instead of answering "no edit key", which would show an owner the viewer view. */
export class EditKeyError extends Error {
  constructor() {
    super('Could not read your edit key on this device. Open your edit link to restore it.');
    this.name = 'EditKeyError';
  }
}

/** Thrown before anything is created, because a key that is not saved cannot be recovered. */
export class EditSaveError extends Error {
  constructor() {
    super(
      'This device could not save an edit key, so there is no edit link to copy and nothing was changed. Allow storage for Wishslip, then try again.',
    );
    this.name = 'EditSaveError';
  }
}

/** Thrown before a claim is sent, because a claim whose token is not saved cannot be retried or undone. */
export class ClaimSaveError extends Error {
  constructor() {
    super('Your claim was not sent. Allow storage for Wishslip, then try again.');
    this.name = 'ClaimSaveError';
  }
}

const PREFIX = 'wishslip.';

const webBackend: Backend = {
  // Blocked browser storage holds nothing, so a failed read means there is no value.
  get: async (key) => {
    try {
      return localStorage.getItem(PREFIX + key);
    } catch {
      return null;
    }
  },
  set: async (key, value) => {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, value);
  },
};

/** Secrets and the main list ids, one key each. On iOS these survive a reinstall. */
const secretBackend: Backend =
  Platform.OS === 'web'
    ? webBackend
    : {
        get: (key) => SecureStore.getItemAsync(PREFIX + key),
        set: async (key, value) => {
          if (value === null) await SecureStore.deleteItemAsync(PREFIX + key);
          else await SecureStore.setItemAsync(PREFIX + key, value);
        },
      };

/** Everything else, including indexes that grow without limit. */
const plainBackend: Backend =
  Platform.OS === 'web'
    ? webBackend
    : {
        get: (key) => AsyncStorage.getItem(PREFIX + key),
        set: async (key, value) => {
          if (value === null) await AsyncStorage.removeItem(PREFIX + key);
          else await AsyncStorage.setItem(PREFIX + key, value);
        },
      };

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function createStorage(
  secrets: Backend,
  plain: Backend,
  randomBytes: (n: number) => Uint8Array,
) {
  // Holds values the device refused to persist, so the current session keeps working.
  const unsaved = new Map<string, string | null>();

  async function load(backend: Backend, key: string): Promise<string | null> {
    return unsaved.has(key) ? unsaved.get(key)! : backend.get(key);
  }

  const loadOrNull = (backend: Backend, key: string) => load(backend, key).catch(() => null);

  /** Resolves false when the value only lives in memory. */
  async function write(backend: Backend, key: string, value: string | null): Promise<boolean> {
    try {
      await backend.set(key, value);
      unsaved.delete(key);
      return true;
    } catch {
      unsaved.set(key, value);
      return false;
    }
  }

  /** For keys that must be on the device before they are sent anywhere. */
  async function persist(key: string, value: string, fail: () => Error = () => new EditSaveError()): Promise<void> {
    if (await write(secrets, key, value)) return;
    unsaved.delete(key);
    throw fail();
  }

  /** Null means the stored index is damaged. */
  function parseArray<T>(text: string | null): T[] | null {
    try {
      const parsed = JSON.parse(text ?? '[]');
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  const readArray = async <T>(key: string) =>
    parseArray<T>(await loadOrNull(plain, key)) ?? [];

  // Serialises read-modify-write on the indexes so parallel saves do not drop entries.
  let queue: Promise<unknown> = Promise.resolve();
  function update<T>(key: string, change: (current: T[]) => T[]): Promise<boolean> {
    const next = queue.then(async () => {
      let current: T[] | null;
      try {
        current = parseArray<T>(await load(plain, key));
      } catch {
        current = null;
      }
      // Writing now would replace an index we could not see.
      return current ? write(plain, key, JSON.stringify(change(current))) : false;
    });
    queue = next.catch(() => undefined);
    return next;
  }

  let ownerKeyPromise: Promise<string> | null = null;
  async function loadOwnerKey(): Promise<string> {
    // A failed read must throw: replacing an existing key would orphan the owner's lists.
    const existing = await load(secrets, 'ownerKey');
    if (existing) return existing;
    const key = base64url(randomBytes(32));
    await persist('ownerKey', key);
    return key;
  }

  type PendingClaim = { token: string; name: string | null };
  // Throws when the secret cannot be read, so a caller never overwrites a token it could not see.
  async function readPendingClaim(itemId: string): Promise<PendingClaim | null> {
    const text = await load(secrets, `pendingClaim.${itemId}`);
    try {
      const parsed = JSON.parse(text ?? 'null');
      return typeof parsed?.token === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  type Pending = { for: string; token: string };
  async function readPending(slot: ListKind): Promise<Pending | null> {
    const text = await load(secrets, `pending.${slot}`);
    try {
      const parsed = JSON.parse(text ?? 'null');
      return typeof parsed?.token === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Adds an entry to a list-name index, or renames the one with its id. */
  const upsert = (key: string, entry: SavedList) =>
    update<SavedList>(key, (all) =>
      all.some((f) => f.id === entry.id)
        ? all.map((f) => (f.id === entry.id ? entry : f))
        : [...all, entry],
    );
  const drop = (key: string, listId: string) =>
    update<SavedList>(key, (all) => all.filter((f) => f.id !== listId));

  return {
    ownerKey(): Promise<string> {
      ownerKeyPromise ??= loadOwnerKey().catch((error) => {
        ownerKeyPromise = null;
        throw error;
      });
      return ownerKeyPromise;
    },

    /**
     * The edit token for a list the server has not confirmed yet. Saved before it is returned,
     * and the same one comes back for the same request until it is cleared.
     */
    async pendingToken(slot: ListKind, request = ''): Promise<string> {
      const pending = await readPending(slot);
      if (pending && pending.for === request) return pending.token;
      const token = base64url(randomBytes(32));
      await persist(`pending.${slot}`, JSON.stringify({ for: request, token }));
      return token;
    },
    hasPendingToken: (slot: ListKind) =>
      readPending(slot).then(
        (pending) => !!pending,
        () => false,
      ),
    clearPendingToken: (slot: ListKind) => write(secrets, `pending.${slot}`, null),

    ownedListIds: () => readArray<string>('owned'),
    /** Null means this device never had edit rights. Throws EditKeyError when it cannot tell. */
    async editToken(listId: string): Promise<string | null> {
      let token: string | null;
      try {
        token = await load(secrets, `edit.${listId}`);
      } catch {
        throw new EditKeyError();
      }
      // A listed list without its key means the key was lost, for example in a device restore.
      if (!token && (await readArray<string>('owned')).includes(listId)) throw new EditKeyError();
      return token;
    },
    /**
     * `main` makes it the wishlist this device adds to. `own` records that this device's owner key
     * holds it. Resolves false when any part only lives in memory.
     */
    async saveEditToken(
      listId: string,
      token: string,
      { main = false, own = false } = {},
    ): Promise<boolean> {
      const results = [await write(secrets, `edit.${listId}`, token)];
      results.push(
        await update<string>('owned', (ids) => (ids.includes(listId) ? ids : [...ids, listId])),
      );
      if (main) results.push(await write(secrets, 'main', listId));
      if (own) results.push(await write(secrets, 'ownMain', listId));
      return results.every(Boolean);
    },
    mainListId: () => loadOrNull(secrets, 'main'),
    ownMainId: () => loadOrNull(secrets, 'ownMain'),
    async forgetList(listId: string): Promise<void> {
      // The index goes first, so a half-finished forget never looks like a lost key.
      await update<string>('owned', (ids) => ids.filter((id) => id !== listId));
      await write(secrets, `edit.${listId}`, null);
      await drop('names', listId);
      for (const key of ['main', 'ownMain']) {
        if ((await loadOrNull(secrets, key)) === listId) await write(secrets, key, null);
      }
    },

    /**
     * A claim the server may not have confirmed, saved before it is sent. A retry keeps the token
     * and takes the new name. Throws ClaimSaveError when it cannot be saved.
     */
    async savePendingClaim(itemId: string, name: string): Promise<string> {
      const token = (await readPendingClaim(itemId))?.token ?? base64url(randomBytes(32));
      await persist(`pendingClaim.${itemId}`, JSON.stringify({ token, name: name || null }), () => new ClaimSaveError());
      return token;
    },
    /** Null when there is none, or it cannot be read. */
    pendingClaim: (itemId: string) => readPendingClaim(itemId).catch(() => null),
    dropPendingClaim: (itemId: string) => write(secrets, `pendingClaim.${itemId}`, null),
    /**
     * Makes a confirmed claim this device's. The pending copy goes only after the claim is saved,
     * so a failed save leaves it to settle on the next load. False when the token only lives in memory.
     */
    async promoteClaim(itemId: string, token: string): Promise<boolean> {
      const saved = await write(secrets, `claim.${itemId}`, token);
      if (saved) await write(secrets, `pendingClaim.${itemId}`, null);
      return saved;
    },
    claimToken: (itemId: string) => loadOrNull(secrets, `claim.${itemId}`),
    saveClaimToken: (itemId: string, token: string) => write(secrets, `claim.${itemId}`, token),
    removeClaimToken: (itemId: string) => write(secrets, `claim.${itemId}`, null),

    /** Titles of owned lists, kept so a list that fails to load can still be named. */
    listNames: () => readArray<SavedList>('names'),
    saveListName: (entry: SavedList) => upsert('names', entry),

    friends: () => readArray<SavedList>('friends'),
    saveFriend: (entry: SavedList) => upsert('friends', entry),
    removeFriend: (listId: string) => drop('friends', listId),

    /** Whether a list was ever shared from this device, so first-time advice is given once. */
    sharedBefore: async () => !!(await loadOrNull(plain, 'shared')),
    markShared: () => write(plain, 'shared', '1'),

    firstName: async () => (await loadOrNull(plain, 'firstName')) ?? '',
    setFirstName: (name: string) => write(plain, 'firstName', name.trim().slice(0, 40) || null),

    extraThemes: () => readArray<Theme>('themes'),
    setThemeEnabled: (theme: Theme, enabled: boolean) =>
      update<Theme>('themes', (all) => {
        const others = all.filter((t) => t !== theme);
        return enabled ? [...others, theme] : others;
      }),
  };
}

export const storage = createStorage(secretBackend, plainBackend, getRandomBytes);
