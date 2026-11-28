import { createStorage } from '@/lib/storage';
import type { Backend } from '@/lib/storage';

function memory() {
  const values = new Map<string, string>();
  const backend: Backend = {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
  return { values, backend };
}

const random = (n: number) => new Uint8Array(n).map((_, i) => i * 7 + 250);

describe('storage', () => {
  it('generates the owner key once, as 32 bytes base64url', async () => {
    const { backend } = memory();
    const randomBytes = jest.fn(random);
    const storage = createStorage(backend, randomBytes);
    const [a, b] = await Promise.all([storage.ownerKey(), storage.ownerKey()]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await createStorage(backend, randomBytes).ownerKey()).toBe(a);
    expect(randomBytes).toHaveBeenCalledTimes(1);
  });

  it('never replaces the owner key when reading it fails', async () => {
    const { values, backend } = memory();
    values.set('ownerKey', 'existing');
    let broken = true;
    const storage = createStorage(
      {
        ...backend,
        get: async (key) => {
          if (broken) throw new Error('locked');
          return backend.get(key);
        },
      },
      random,
    );
    await expect(storage.ownerKey()).rejects.toThrow('locked');
    expect(values.get('ownerKey')).toBe('existing');
    broken = false;
    expect(await storage.ownerKey()).toBe('existing');
  });

  it('keeps every edit token when saved in parallel, and forgets one list', async () => {
    const storage = createStorage(memory().backend, random);
    await Promise.all([storage.saveEditToken('a', 'ta'), storage.saveEditToken('b', 'tb')]);
    await storage.setMainListId('a');
    expect(await storage.ownedListIds()).toEqual(['a', 'b']);
    expect(await storage.editToken('b')).toBe('tb');
    await storage.forgetList('a');
    expect(await storage.ownedListIds()).toEqual(['b']);
    expect(await storage.editToken('a')).toBeNull();
    expect(await storage.mainListId()).toBeNull();
  });

  it('holds values in memory and reports false when the device refuses to write', async () => {
    const refusing: Backend = {
      get: async () => null,
      set: async () => {
        throw new Error('quota');
      },
    };
    const storage = createStorage(refusing, random);
    expect(await storage.saveEditToken('a', 'ta')).toBe(false);
    expect(await storage.editToken('a')).toBe('ta');
    expect(await storage.ownedListIds()).toEqual(['a']);
    expect(await storage.ownerKey()).toBe(await storage.ownerKey());
  });

  it('stores claim tokens, friends, first name and extra themes', async () => {
    const { values, backend } = memory();
    const storage = createStorage(backend, random);
    await storage.saveClaimToken('w1', 'c1');
    expect(await storage.claimToken('w1')).toBe('c1');
    await storage.removeClaimToken('w1');
    expect(await storage.claimToken('w1')).toBeNull();

    await storage.saveFriend({ id: 'f', title: 'Old' });
    await storage.saveFriend({ id: 'f', title: 'New' });
    expect(await storage.friends()).toEqual([{ id: 'f', title: 'New' }]);
    await storage.removeFriend('f');
    expect(await storage.friends()).toEqual([]);

    await storage.setFirstName('  Sam ');
    expect(await storage.firstName()).toBe('Sam');
    await storage.setThemeEnabled('eid', true);
    await storage.setThemeEnabled('eid', true);
    expect(await storage.extraThemes()).toEqual(['eid']);
    await storage.setThemeEnabled('eid', false);
    expect(await storage.extraThemes()).toEqual([]);

    values.set('friends', 'not json');
    expect(await storage.friends()).toEqual([]);
  });
});
