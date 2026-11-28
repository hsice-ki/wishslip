/** A fresh device for each test: real storage and owner modules over in-memory native stores. */
type Fail = { read?: (key: string) => boolean; write?: (key: string) => boolean };

export function freshDevice() {
  jest.resetModules();
  const secrets = new Map<string, string>();
  const fail: Fail = {};
  jest.doMock('expo-secure-store', () => ({
    getItemAsync: async (key: string) => {
      if (fail.read?.(key)) throw new Error('locked');
      return secrets.get(key) ?? null;
    },
    setItemAsync: async (key: string, value: string) => {
      if (fail.write?.(key)) throw new Error('refused');
      secrets.set(key, value);
    },
    deleteItemAsync: async (key: string) => {
      if (fail.write?.(key)) throw new Error('refused');
      secrets.delete(key);
    },
  }));
  let n = 0;
  jest.doMock('expo-crypto', () => ({
    getRandomBytes: (size: number) => new Uint8Array(size).fill(++n),
  }));
  const plain = require('@react-native-async-storage/async-storage');
  (plain.default ?? plain).clear();
  const { api, ApiError } = require('@/lib/api') as typeof import('@/lib/api');
  const { storage } = require('@/lib/storage') as typeof import('@/lib/storage');
  return {
    api,
    ApiError,
    storage,
    secrets,
    fail,
    secret: (key: string) => secrets.get(`wishslip.${key}`),
    owner: () => require('@/lib/owner') as typeof import('@/lib/owner'),
    home: () => require('@/lib/home') as typeof import('@/lib/home'),
    claims: () => require('@/lib/claims') as typeof import('@/lib/claims'),
  };
}

export const listOf = (id: string, over: object = {}) =>
  ({ id, kind: 'occasion', title: id, ended: false, ...over }) as unknown as import('@/lib/types').List;
