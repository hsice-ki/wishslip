import { freshDevice, listOf } from '../../test/device';

function setup(gone: string[] = []) {
  const d = freshDevice();
  jest.spyOn(d.api, 'getList').mockImplementation(async (id) => {
    if (gone.includes(id)) throw new d.ApiError('not_found', 404, 'gone');
    const kind = id.startsWith('M') ? 'main' : 'occasion';
    return { list: listOf(id, { kind }), items: [], role: 'owner' };
  });
  const create = jest
    .spyOn(d.api, 'createList')
    .mockResolvedValue({ list: listOf('Mnew', { kind: 'main' }) });
  return { ...d, create };
}

describe('home', () => {
  it('keeps the key of a main wishlist the server says is gone', async () => {
    const d = setup(['M']);
    await d.storage.saveEditToken('M', 't', { main: true, own: true });
    const data = await d.home().loadHome();
    expect(data.owned).toHaveLength(1);
    expect(d.secret('edit.M')).toBe('t');
    expect(d.secret('main')).toBe('M');
    expect(d.create).not.toHaveBeenCalled();
  });

  it('adopts its own main wishlist when a list expired and the main one was imported', async () => {
    const d = setup(['O']);
    await d.storage.saveEditToken('Mimported', 't', { main: true });
    await d.storage.saveEditToken('O', 'o');
    const data = await d.home().loadHome();
    expect(d.create).toHaveBeenCalledTimes(1);
    expect(data.ownMainId).toBe('Mnew');
    expect(data.mainId).toBe('Mimported');
    expect(data.owned.map((o) => o.id)).toContain('Mnew');
    await d.home().loadHome();
    expect(d.create).toHaveBeenCalledTimes(1);
  });

  it('asks for nothing when no list is gone', async () => {
    const d = setup();
    await d.storage.saveEditToken('Mimported', 't', { main: true });
    await d.home().loadHome();
    expect(d.create).not.toHaveBeenCalled();
  });

  it('reports an unsaved main key', async () => {
    const d = setup();
    d.fail.write = (key) => key.includes('edit.');
    expect((await d.home().loadHome()).unsaved).toBe(true);
  });
});

describe('choosing a list for a shared link', () => {
  async function twoMains(gone: string[] = []) {
    const d = setup(gone);
    await d.storage.saveEditToken('Mown', 'a', { main: true, own: true });
    await d.storage.saveEditToken('Mimported', 'b');
    await d.storage.saveEditToken('O', 'o');
    return d;
  }

  it('puts the device’s main wishlist first and preselects it', async () => {
    const d = await twoMains();
    const data = await d.home().loadAddChoices();
    expect(data.lists.map((l) => l.id)).toEqual(['Mown', 'Mimported', 'O']);
    expect(data.preselected).toBe('Mown');
    expect(data.problem).toBeNull();
  });

  it('preselects nothing and reports the failure when the main wishlist did not load', async () => {
    const d = await twoMains(['Mown']);
    const data = await d.home().loadAddChoices();
    expect(data.preselected).toBeNull();
    expect(data.problem).toMatchObject({ code: 'not_found' });
  });
});

describe('claims', () => {
  it('stores the token of a claim', async () => {
    const d = setup();
    jest.spyOn(d.api, 'claim').mockResolvedValue({ claimToken: 'c' });
    expect(await d.claims().claimWish('L', 'W', 'Ana')).toEqual({
      status: 'claimed',
      token: 'c',
      saved: true,
    });
    expect(d.secret('claim.W')).toBe('c');
  });

  it.each([
    [false, 'taken'],
    [true, 'ended'],
  ])('reads a 409 on a list with ended=%s as %s', async (ended, status) => {
    const d = setup();
    jest.spyOn(d.api, 'claim').mockRejectedValue(new d.ApiError('conflict', 409, 'x'));
    jest
      .spyOn(d.api, 'getList')
      .mockResolvedValue({ list: listOf('L', { ended }), items: [], role: 'viewer' });
    expect(await d.claims().claimWish('L', 'W', '')).toEqual({ status });
    expect(d.secret('claim.W')).toBeUndefined();
  });

  it('drops a token the server refuses with 403', async () => {
    const d = setup();
    await d.storage.saveClaimToken('W', 'old');
    jest.spyOn(d.api, 'unclaim').mockRejectedValue(new d.ApiError('forbidden', 403, 'x'));
    expect(await d.claims().undoClaim('L', 'W', 'old')).toEqual({ status: 'elsewhere' });
    expect(d.secret('claim.W')).toBeUndefined();
  });

  it('keeps the token when undo fails for another reason', async () => {
    const d = setup();
    await d.storage.saveClaimToken('W', 'c');
    jest.spyOn(d.api, 'unclaim').mockRejectedValue(new d.ApiError('network', 0, 'x'));
    expect(await d.claims().undoClaim('L', 'W', 'c')).toMatchObject({ status: 'failed' });
    expect(d.secret('claim.W')).toBe('c');
  });
});
