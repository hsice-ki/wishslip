import { freshDevice, listOf } from '../../test/device';

const main = { kind: 'main', title: 'My wishlist', theme: 'plain' } as const;

function setup() {
  const d = freshDevice();
  const create = jest
    .spyOn(d.api, 'createList')
    .mockImplementation(async (_key, body) => ({ list: listOf('M', { kind: body.kind }) }));
  /** The server knows which token opens which list. */
  const holds = (tokens: Record<string, string | undefined> = {}, kind = 'main') =>
    jest.spyOn(d.api, 'getList').mockImplementation(async (id, token) => ({
      list: listOf(id, { kind }),
      items: [],
      role: token && (!(id in tokens) || tokens[id] === token) ? 'owner' : 'viewer',
    }));
  return { ...d, create, holds };
}

const sent = (create: jest.SpyInstance, call = 0): string => create.mock.calls[call][1].editToken;

describe('creating a list', () => {
  it('saves the token before sending it, then clears the pending copy', async () => {
    const d = setup();
    d.create.mockImplementation(async (_key, body) => {
      expect(d.secret('pending.main')).toContain(body.editToken);
      expect(d.secret('ownerKey')).toBeDefined();
      return { list: listOf('M', { kind: 'main' }) };
    });
    const result = await d.owner().createList(main);
    expect(result).toEqual({ openId: 'M', saved: true, message: 'List created' });
    expect(d.secret('edit.M')).toBe(sent(d.create));
    expect(d.secret('main')).toBe('M');
    expect(d.secret('ownMain')).toBe('M');
    expect(d.secret('pending.main')).toBeUndefined();
  });

  it('creates nothing when the device cannot save the token', async () => {
    const d = setup();
    d.fail.write = (key) => key.includes('pending');
    await expect(d.owner().createList(main)).rejects.toThrow('there is no edit link to copy');
    expect(d.create).not.toHaveBeenCalled();
  });

  it('retries with the same token after a lost reply', async () => {
    const d = setup();
    d.create.mockRejectedValueOnce(new d.ApiError('network', 0, 'lost'));
    await expect(d.owner().createList(main)).rejects.toThrow('lost');
    await d.owner().createList(main);
    expect(sent(d.create, 1)).toBe(sent(d.create, 0));
  });

  it('gives a different occasion list its own token', async () => {
    const d = setup();
    d.create.mockRejectedValue(new d.ApiError('network', 0, 'lost'));
    const body = { kind: 'occasion', title: 'A', theme: 'plain' } as const;
    await d.owner().createList(body).catch(() => undefined);
    await d.owner().createList({ ...body, title: 'B' }).catch(() => undefined);
    expect(sent(d.create, 1)).not.toBe(sent(d.create, 0));
  });

  it('stores the server token when an older server ignores ours', async () => {
    const d = setup();
    d.create.mockResolvedValue({ list: listOf('M'), editToken: 'theirs' });
    await d.owner().createList(main);
    expect(d.secret('edit.M')).toBe('theirs');
  });

  it('says so, and keeps the pending token, when the list key will not save', async () => {
    const d = setup();
    d.fail.write = (key) => key.includes('edit.');
    const result = await d.owner().createList(main);
    expect(result.saved).toBe(false);
    expect(result.message).toBe('Edit link not saved. Copy it now.');
    expect(d.secret('pending.main')).toContain(sent(d.create));
  });
});

describe('ensuring a main wishlist', () => {
  it('runs one creation for callers that arrive together, and none once held', async () => {
    const d = setup();
    const { ensureMainList } = d.owner();
    await Promise.all([ensureMainList(), ensureMainList()]);
    expect(await ensureMainList()).toEqual({ saved: true });
    expect(d.create).toHaveBeenCalledTimes(1);
  });

  it('reports an unsaved key, and asks for the same list on the next launch', async () => {
    const d = setup();
    d.fail.write = (key) => key.includes('edit.');
    expect(await d.owner().ensureMainList()).toEqual({ saved: false });
    // Next launch: the in-memory copy is gone and writing works again.
    const first = sent(d.create);
    d.fail.write = undefined;
    const kept = new Map(d.secrets);
    const again = setup();
    kept.forEach((value, key) => again.secrets.set(key, value));
    await again.storage.saveEditToken('other', 'x');
    expect(await again.owner().ensureMainList()).toEqual({ saved: true });
    expect(sent(again.create)).toBe(first);
  });

  it('asks again when the main list is indexed but its key never landed', async () => {
    const d = setup();
    await d.storage.pendingToken('main');
    await d.storage.saveEditToken('M', 't', { main: true });
    d.secrets.delete('wishslip.edit.M');
    expect(await d.owner().ensureMainList()).toEqual({ saved: true });
    expect(d.create).toHaveBeenCalledTimes(1);
  });

  it('never creates over a lost key that has no pending token', async () => {
    const d = setup();
    await d.storage.saveEditToken('M', 't', { main: true });
    d.secrets.delete('wishslip.edit.M');
    await expect(d.owner().ensureMainList()).rejects.toThrow('Could not read your edit key');
    expect(d.create).not.toHaveBeenCalled();
  });

  it('lists the main wishlist again after a reinstall wiped the index', async () => {
    const d = setup();
    d.secrets.set('wishslip.main', 'M');
    d.secrets.set('wishslip.edit.M', 't');
    await d.owner().ensureMainList();
    expect(await d.storage.ownedListIds()).toEqual(['M']);
    expect(d.create).not.toHaveBeenCalled();
  });

  it('remembers a conflict instead of spending another request', async () => {
    const d = setup();
    d.create.mockRejectedValue(new d.ApiError('conflict', 409, 'held'));
    const { ensureMainList } = d.owner();
    await expect(ensureMainList()).rejects.toMatchObject({ code: 'conflict' });
    await expect(ensureMainList()).rejects.toMatchObject({ code: 'conflict' });
    expect(d.create).toHaveBeenCalledTimes(1);
  });
});

describe('edit links', () => {
  it('stores nothing while only looking, or when the token is refused', async () => {
    const d = setup();
    d.holds({ L: 'right' });
    await expect(d.owner().checkEditLink('L', 'wrong')).rejects.toMatchObject({
      code: 'unauthorized',
    });
    expect(await d.owner().checkEditLink('L', 'right')).toMatchObject({
      held: false,
      couldBeMain: true,
    });
    expect(d.secrets.size).toBe(0);
  });

  it('adds a main wishlist without making it the main one', async () => {
    const d = setup();
    await d.storage.saveFriend({ id: 'L', title: 'L' });
    await d.owner().adoptList(listOf('L', { kind: 'main' }), 't');
    expect(d.secret('edit.L')).toBe('t');
    expect(d.secret('main')).toBeUndefined();
    expect(await d.storage.friends()).toEqual([]);
  });

  it('makes it the main one only when asked, and never claims it as this device’s own', async () => {
    const d = setup();
    await d.owner().adoptList(listOf('L', { kind: 'main' }), 't', { asMain: true });
    expect(d.secret('main')).toBe('L');
    expect(d.secret('ownMain')).toBeUndefined();
  });

  it('reports a key that would not save', async () => {
    const d = setup();
    d.fail.write = () => true;
    expect(await d.owner().adoptList(listOf('L'), 't')).toMatchObject({ saved: false });
  });
});

describe('moving to the main wishlist', () => {
  async function ended() {
    const d = setup();
    await d.storage.saveEditToken('O', 'ot');
    const move = jest
      .spyOn(d.api, 'moveToMain')
      .mockImplementation(async () => ({ mainListId: 'M', moved: 2 }));
    return { ...d, move };
  }

  it('saves its token first, adopts the wishlist it made, and forgets the source', async () => {
    const d = await ended();
    d.move.mockImplementation(async (_id, _t, _k, mainEditToken) => {
      expect(d.secret('pending.main')).toContain(mainEditToken);
      return { mainListId: 'M', moved: 2, mainEditToken };
    });
    const result = await d.owner().moveToMain('O', 'ot');
    expect(result).toEqual({ openId: 'M', saved: true, message: 'Moved 2 wishes.' });
    expect(d.secret('edit.M')).toBe(d.move.mock.calls[0][3]);
    expect(d.secret('main')).toBe('M');
    expect(d.secret('edit.O')).toBeUndefined();
    expect(d.secret('pending.main')).toBeUndefined();
  });

  it('moves nothing when the token cannot be saved', async () => {
    const d = await ended();
    d.fail.write = (key) => key.includes('pending');
    await expect(d.owner().moveToMain('O', 'ot')).rejects.toThrow('nothing was changed');
    expect(d.move).not.toHaveBeenCalled();
  });

  it('keeps the source list and its key when wishes are left behind', async () => {
    const d = await ended();
    d.move.mockResolvedValue({ mainListId: 'M', moved: 1, skipped: 3 });
    d.holds({ M: 'someone else' });
    const result = await d.owner().moveToMain('O', 'ot');
    expect(result.openId).toBe('O');
    expect(result.message).toContain('3 did not fit');
    expect(d.secret('edit.O')).toBe('ot');
    expect(d.secret('edit.M')).toBeUndefined();
  });

  it('does not open a main wishlist it has no key for', async () => {
    const d = await ended();
    d.holds({ M: 'someone else' });
    expect(await d.owner().moveToMain('O', 'ot')).toMatchObject({ openId: null });
    expect(d.secret('edit.M')).toBeUndefined();
  });

  it('keeps the existing key when the wishlist is already held', async () => {
    const d = await ended();
    await d.storage.saveEditToken('M', 'held', { main: true, own: true });
    expect(await d.owner().moveToMain('O', 'ot')).toMatchObject({ openId: 'M' });
    expect(d.secret('edit.M')).toBe('held');
  });

  it('recovers when a retry finds the source already gone', async () => {
    const d = await ended();
    d.move.mockRejectedValueOnce(new d.ApiError('network', 0, 'lost'));
    await expect(d.owner().moveToMain('O', 'ot')).rejects.toThrow('lost');
    d.move.mockRejectedValueOnce(new d.ApiError('not_found', 404, 'gone'));
    const result = await d.owner().moveToMain('O', 'ot');
    expect(sent(d.create)).toBe(d.move.mock.calls[0][3]);
    expect(result).toMatchObject({ openId: 'M', message: 'Those wishes were already moved.' });
    expect(d.secret('edit.M')).toBe(sent(d.create));
    expect(d.secret('edit.O')).toBeUndefined();
  });

  it('keeps the source key when that recovery fails too', async () => {
    const d = await ended();
    d.move.mockRejectedValue(new d.ApiError('not_found', 404, 'wrong server'));
    d.create.mockRejectedValue(new d.ApiError('not_found', 404, 'wrong server'));
    await expect(d.owner().moveToMain('O', 'ot')).rejects.toThrow('wrong server');
    expect(d.secret('edit.O')).toBe('ot');
  });
});

describe('reading and removing a list', () => {
  it('never falls back to the viewer view when the server rejects a held token', async () => {
    const d = setup();
    await d.storage.saveEditToken('L', 'stale');
    d.holds({ L: 'fresh' });
    await expect(d.owner().loadList('L')).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('does not ask the server when the key cannot be read', async () => {
    const d = setup();
    const get = d.holds();
    d.fail.read = (key) => key.includes('edit.');
    await expect(d.owner().loadList('L')).rejects.toThrow('Could not read your edit key');
    expect(get).not.toHaveBeenCalled();
  });

  it('reads as a viewer without a key', async () => {
    const d = setup();
    d.holds();
    expect(await d.owner().loadList('L')).toMatchObject({ token: null, role: 'viewer' });
  });

  it('forgets a deleted list, and keeps it when deleting fails', async () => {
    const d = setup();
    await d.storage.saveEditToken('L', 't');
    const remove = jest.spyOn(d.api, 'deleteList').mockRejectedValueOnce(new Error('no'));
    await expect(d.owner().deleteList('L', 't')).rejects.toThrow('no');
    expect(d.secret('edit.L')).toBe('t');
    remove.mockResolvedValue(undefined);
    expect(await d.owner().deleteList('L', 't')).toMatchObject({ openId: null });
    expect(d.secret('edit.L')).toBeUndefined();
  });
});
