import { createStorage, EditKeyError, EditSaveError } from '@/lib/storage';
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

const failing = async (): Promise<never> => {
  throw new Error('locked');
};

const random = (n: number) => new Uint8Array(n).map((_, i) => i * 7 + 250);

function device() {
  const secrets = memory();
  const plain = memory();
  return { secrets, plain, storage: createStorage(secrets.backend, plain.backend, random) };
}

describe('storage', () => {
  it('generates the owner key once, as 32 bytes base64url', async () => {
    const { secrets, plain } = device();
    const randomBytes = jest.fn(random);
    const storage = createStorage(secrets.backend, plain.backend, randomBytes);
    const [a, b] = await Promise.all([storage.ownerKey(), storage.ownerKey()]);
    expect(a).toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await createStorage(secrets.backend, plain.backend, randomBytes).ownerKey()).toBe(a);
    expect(randomBytes).toHaveBeenCalledTimes(1);
  });

  it('never replaces the owner key when reading it fails', async () => {
    const { secrets, plain } = device();
    secrets.values.set('ownerKey', 'existing');
    const get = jest.fn(secrets.backend.get).mockImplementationOnce(failing);
    const storage = createStorage({ ...secrets.backend, get }, plain.backend, random);
    await expect(storage.ownerKey()).rejects.toThrow('locked');
    expect(secrets.values.get('ownerKey')).toBe('existing');
    expect(await storage.ownerKey()).toBe('existing');
  });

  it('keeps one secret per key and everything else in plain storage', async () => {
    const { secrets, plain, storage } = device();
    await storage.ownerKey();
    await storage.saveEditToken('a', 'ta');
    await storage.saveEditToken('a', 'ta', { main: true, own: true });
    await storage.pendingToken('occasion', 'x');
    await storage.saveClaimToken('w', 'cw');
    await storage.saveFriend({ id: 'f', title: 'F' });
    await storage.setFirstName('Sam');
    await storage.setThemeEnabled('eid', true);
    expect([...secrets.values.keys()].sort()).toEqual([
      'claim.w',
      'edit.a',
      'main',
      'ownMain',
      'ownerKey',
      'pending.occasion',
    ]);
    expect([...plain.values.keys()].sort()).toEqual([
      'firstName',
      'friends',
      'owned',
      'themes',
    ]);
  });

  it('holds far more than 80 lists without a large secret value', async () => {
    const { secrets, storage } = device();
    const ids = Array.from({ length: 200 }, (_, i) => `list-${i}`.padEnd(22, 'x'));
    await Promise.all(ids.map((id) => storage.saveEditToken(id, 't'.repeat(43))));
    expect(await storage.ownedListIds()).toEqual(ids);
    expect(Math.max(...[...secrets.values.values()].map((v) => v.length))).toBe(43);
  });

  it('forgets one list', async () => {
    const { storage } = device();
    await Promise.all([storage.saveEditToken('a', 'ta'), storage.saveEditToken('b', 'tb')]);
    await storage.saveEditToken('a', 'ta', { main: true, own: true });
    await storage.forgetList('a');
    expect(await storage.ownedListIds()).toEqual(['b']);
    expect(await storage.editToken('a')).toBeNull();
    expect(await storage.editToken('b')).toBe('tb');
    expect(await storage.mainListId()).toBeNull();
    expect(await storage.ownMainId()).toBeNull();
  });

  it('throws instead of answering "viewer" when the secret store cannot be read', async () => {
    const { secrets, plain } = device();
    const storage = createStorage({ ...secrets.backend, get: failing }, plain.backend, random);
    await expect(storage.editToken('any')).rejects.toBeInstanceOf(EditKeyError);
    await expect(storage.editToken('any')).rejects.toThrow(
      'Could not read your edit key on this device. Open your edit link to restore it.',
    );
    expect(await storage.claimToken('w')).toBeNull();
  });

  it('throws when a listed list has lost its key, and recovers on a new save', async () => {
    const { secrets, storage } = device();
    await storage.saveEditToken('a', 'ta');
    secrets.values.delete('edit.a');
    await expect(storage.editToken('a')).rejects.toBeInstanceOf(EditKeyError);
    await storage.saveEditToken('a', 'again');
    expect(await storage.editToken('a')).toBe('again');
  });

  it('does not overwrite an index it could not read', async () => {
    const { secrets, plain } = device();
    plain.values.set('owned', '["kept"]');
    const storage = createStorage(secrets.backend, { ...plain.backend, get: failing }, random);
    expect(await storage.saveEditToken('new', 't')).toBe(false);
    expect(plain.values.get('owned')).toBe('["kept"]');
  });

  it('holds values in memory and reports false when the device refuses to write', async () => {
    const refusing: Backend = { get: async () => null, set: failing };
    const storage = createStorage(refusing, refusing, random);
    expect(await storage.saveEditToken('a', 'ta')).toBe(false);
    expect(await storage.editToken('a')).toBe('ta');
    expect(await storage.ownedListIds()).toEqual(['a']);
    await expect(storage.ownerKey()).rejects.toBeInstanceOf(EditSaveError);
    await expect(storage.pendingToken('main')).rejects.toBeInstanceOf(EditSaveError);
  });

  it('saves a pending token before handing it out, and reuses it for the same request', async () => {
    const { secrets, plain } = device();
    let n = 0;
    const storage = createStorage(secrets.backend, plain.backend, (size) =>
      new Uint8Array(size).fill(++n),
    );
    const first = await storage.pendingToken('occasion', 'a');
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secrets.values.get('pending.occasion')).toContain(first);
    expect(await storage.pendingToken('occasion', 'a')).toBe(first);
    expect(await storage.pendingToken('occasion', 'b')).not.toBe(first);
    await storage.clearPendingToken('occasion');
    expect(await storage.hasPendingToken('occasion')).toBe(false);
  });

  it('does not replace a pending token it could not read', async () => {
    const { secrets, plain } = device();
    const storage = createStorage({ ...secrets.backend, get: failing }, plain.backend, random);
    await expect(storage.pendingToken('main')).rejects.toThrow('locked');
    expect(secrets.values.size).toBe(0);
  });

  it('leaves a damaged index alone', async () => {
    const { plain, storage } = device();
    plain.values.set('owned', 'not json');
    expect(await storage.ownedListIds()).toEqual([]);
    expect(await storage.saveEditToken('a', 't')).toBe(false);
    expect(plain.values.get('owned')).toBe('not json');
  });

  it('stores claim tokens, friends, first name and extra themes', async () => {
    const { plain, storage } = device();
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

    plain.values.set('friends', 'not json');
    expect(await storage.friends()).toEqual([]);
  });
});
