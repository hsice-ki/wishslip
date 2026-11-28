import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Theme } from './types';

/** The one seam: where strings live. Either method may throw. */
export type Backend = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
};

export type SavedList = { id: string; title: string };

const PREFIX = 'wishslip.';

const deviceBackend: Backend =
  Platform.OS === 'web'
    ? {
        get: async (key) => localStorage.getItem(PREFIX + key),
        set: async (key, value) => {
          if (value === null) localStorage.removeItem(PREFIX + key);
          else localStorage.setItem(PREFIX + key, value);
        },
      }
    : {
        get: (key) => SecureStore.getItemAsync(PREFIX + key),
        set: async (key, value) => {
          if (value === null) await SecureStore.deleteItemAsync(PREFIX + key);
          else await SecureStore.setItemAsync(PREFIX + key, value);
        },
      };

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function createStorage(backend: Backend, randomBytes: (n: number) => Uint8Array) {
  // Holds values the device refused to persist, so the current session keeps working.
  const unsaved = new Map<string, string | null>();

  async function read(key: string): Promise<string | null> {
    if (unsaved.has(key)) return unsaved.get(key)!;
    try {
      return await backend.get(key);
    } catch {
      return null;
    }
  }

  /** Resolves false when the value only lives in memory. */
  async function write(key: string, value: string | null): Promise<boolean> {
    try {
      await backend.set(key, value);
      unsaved.delete(key);
      return true;
    } catch {
      unsaved.set(key, value);
      return false;
    }
  }

  async function readArray<T>(key: string): Promise<T[]> {
    try {
      const parsed = JSON.parse((await read(key)) ?? '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  // Serialises read-modify-write on the indexes so parallel saves do not drop entries.
  let queue: Promise<unknown> = Promise.resolve();
  function update<T>(key: string, change: (current: T[]) => T[]): Promise<boolean> {
    const next = queue.then(async () =>
      write(key, JSON.stringify(change(await readArray<T>(key)))),
    );
    queue = next.catch(() => undefined);
    return next;
  }

  let ownerKeyPromise: Promise<string> | null = null;
  async function loadOwnerKey(): Promise<string> {
    // A failed read must throw: replacing an existing key would orphan the owner's lists.
    const existing = unsaved.get('ownerKey') ?? (await backend.get('ownerKey'));
    if (existing) return existing;
    const key = base64url(randomBytes(32));
    await write('ownerKey', key);
    return key;
  }

  return {
    ownerKey(): Promise<string> {
      ownerKeyPromise ??= loadOwnerKey().catch((error) => {
        ownerKeyPromise = null;
        throw error;
      });
      return ownerKeyPromise;
    },

    // shortcut: each index is one value; SecureStore may refuse over ~2KB (about 80 lists), chunk then.
    ownedListIds: () => readArray<string>('owned'),
    editToken: (listId: string) => read(`edit.${listId}`),
    async saveEditToken(listId: string, token: string): Promise<boolean> {
      const saved = await write(`edit.${listId}`, token);
      const indexed = await update<string>('owned', (ids) =>
        ids.includes(listId) ? ids : [...ids, listId],
      );
      return saved && indexed;
    },
    mainListId: () => read('main'),
    setMainListId: (listId: string) => write('main', listId),
    async forgetList(listId: string): Promise<void> {
      await write(`edit.${listId}`, null);
      await update<string>('owned', (ids) => ids.filter((id) => id !== listId));
      if ((await read('main')) === listId) await write('main', null);
    },

    claimToken: (itemId: string) => read(`claim.${itemId}`),
    saveClaimToken: (itemId: string, token: string) => write(`claim.${itemId}`, token),
    removeClaimToken: (itemId: string) => write(`claim.${itemId}`, null),

    friends: () => readArray<SavedList>('friends'),
    saveFriend: (entry: SavedList) =>
      update<SavedList>('friends', (all) =>
        all.some((f) => f.id === entry.id)
          ? all.map((f) => (f.id === entry.id ? entry : f))
          : [...all, entry],
      ),
    removeFriend: (listId: string) =>
      update<SavedList>('friends', (all) => all.filter((f) => f.id !== listId)),

    firstName: async () => (await read('firstName')) ?? '',
    setFirstName: (name: string) => write('firstName', name.trim().slice(0, 40) || null),

    extraThemes: () => readArray<Theme>('themes'),
    setThemeEnabled: (theme: Theme, enabled: boolean) =>
      update<Theme>('themes', (all) => {
        const others = all.filter((t) => t !== theme);
        return enabled ? [...others, theme] : others;
      }),
  };
}

export const storage = createStorage(deviceBackend, getRandomBytes);
