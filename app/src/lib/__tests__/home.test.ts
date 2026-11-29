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

describe('lists that fail to load', () => {
  async function offline() {
    const d = setup();
    await d.storage.saveEditToken('M', 't', { main: true, own: true });
    await d.storage.saveEditToken('O', 'o');
    await d.home().loadHome();
    jest.spyOn(d.api, 'getList').mockRejectedValue(new d.ApiError('network', 0, 'x'));
    return d;
  }

  it('names them from the last good load and offers one notice for all', async () => {
    const d = await offline();
    const data = await d.home().loadHome();
    expect(data.owned.map((o) => o.name)).toEqual(['M', 'O']);
    expect(d.home().groupFailures(data)).toEqual({
      title: '2 lists did not load',
      message:
        'Not loaded: M and O. Could not reach Wishslip. Check your connection and try again.',
      needsEditLink: false,
    });
  });

  it('forgets a name with its list, and leaves a single failure to its own row', async () => {
    const d = await offline();
    await d.storage.forgetList('O');
    expect(await d.storage.listNames()).toEqual([{ id: 'M', title: 'M' }]);
    expect(d.home().groupFailures(await d.home().loadHome())).toBeNull();
  });

  const failure = (id: string, error: unknown, name?: string) => ({ id, error, name });

  it('counts unnamed lists and gives each reason when they differ', () => {
    const d = setup();
    const network = new d.ApiError('network', 0, 'x');
    const limited = new d.ApiError('rate_limited', 429, 'x');
    const group = (owned: ReturnType<typeof failure>[]) =>
      d.home().groupFailures({ owned, mainId: null, mainError: null });
    expect(group([failure('a', network, 'Sam'), failure('b', network)])?.message).toContain(
      'Not loaded: Sam and 1 more.',
    );
    const mixed = group([failure('a', network, 'Sam'), failure('b', limited)]);
    expect(mixed?.message.split('\n')).toEqual([
      expect.stringMatching(/^Sam: Could not reach/),
      expect.stringMatching(/^A list: Too many requests/),
    ]);
    expect(mixed?.needsEditLink).toBe(false);
  });

  it('ignores lists that need their own row, and counts a main wishlist once', () => {
    const d = setup();
    const network = new d.ApiError('network', 0, 'x');
    const gone = failure('g', new d.ApiError('gone', 410, 'x'), 'Old');
    const group = (owned: ReturnType<typeof failure>[], mainError: unknown) =>
      d.home().groupFailures({ owned, mainId: 'M', mainError });
    const refused = failure('r', new d.ApiError('forbidden', 403, 'x'), 'Bea');
    expect(group([gone, refused, failure('a', network)], null)).toBeNull();
    expect(group([failure('M', network)], network)).toBeNull();
    expect(group([failure('a', network, 'Sam')], network)?.message).toContain(
      'Sam and your wishlist.',
    );
    expect(group([failure('a', network)], new d.ApiError('conflict', 409, 'x'))).toBeNull();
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
    const spy = jest.spyOn(d.api, 'claim').mockResolvedValue({ claimToken: 'c' });
    expect(await d.claims().claimWish('L', 'W', 'Ana')).toEqual({
      status: 'claimed',
      token: spy.mock.calls[0][2],
      saved: true,
    });
    expect(d.secret('claim.W')).toBe(spy.mock.calls[0][2]);
    expect(d.secret('pendingClaim.W')).toBeUndefined();
  });

  it('retries a lost claim with the token it saved before sending', async () => {
    const d = setup();
    const spy = jest
      .spyOn(d.api, 'claim')
      .mockRejectedValueOnce(new d.ApiError('network', 0, 'x'))
      .mockImplementation(async (_list, _item, token) => ({ claimToken: token }));
    expect(await d.claims().claimWish('L', 'W', '')).toMatchObject({ status: 'failed' });
    expect(d.secret('pendingClaim.W')).toEqual(expect.any(String));
    expect(d.secret('claim.W')).toBeUndefined();
    expect(await d.claims().claimWish('L', 'W', '')).toMatchObject({ status: 'claimed' });
    expect(spy.mock.calls[1][2]).toBe(spy.mock.calls[0][2]);
  });

  it('shows nothing as yours after a failed claim that someone else then takes', async () => {
    const d = setup();
    jest.spyOn(d.api, 'claim').mockRejectedValueOnce(new d.ApiError('network', 0, 'x'));
    await d.claims().claimWish('L', 'W', '');
    jest.spyOn(d.api, 'claim').mockRejectedValueOnce(new d.ApiError('conflict', 409, 'x'));
    jest.spyOn(d.api, 'getList').mockResolvedValue({ list: listOf('L'), items: [], role: 'viewer' });
    await d.claims().settleClaims('L', ['W']);
    expect(await d.storage.claimToken('W')).toBeNull();
    expect(d.secret('pendingClaim.W')).toBeUndefined();
  });

  it('settles a lost reply on reload: shown as yours, and undo works', async () => {
    const d = setup();
    const spy = jest
      .spyOn(d.api, 'claim')
      .mockRejectedValueOnce(new d.ApiError('network', 0, 'x'))
      .mockImplementation(async (_list, _item, token) => ({ claimToken: token }));
    await d.claims().claimWish('L', 'W', 'Ana');
    await d.claims().settleClaims('L', ['W']);
    const token = spy.mock.calls[0][2];
    expect(spy.mock.calls[1]).toEqual(['L', 'W', token, 'Ana']);
    expect(await d.storage.claimToken('W')).toBe(token);
    expect(d.secret('pendingClaim.W')).toBeUndefined();
    const unclaim = jest.spyOn(d.api, 'unclaim').mockResolvedValue(undefined);
    expect(await d.claims().undoClaim('L', 'W', token)).toEqual({ status: 'undone' });
    expect(unclaim).toHaveBeenCalledWith('L', 'W', token);
  });

  it('keeps the pending copy when the confirmed copy cannot be saved, so the next load settles it', async () => {
    const d = setup();
    const spy = jest.spyOn(d.api, 'claim').mockImplementation(async (_l, _i, token) => ({ claimToken: token }));
    d.fail.write = (key) => key === 'wishslip.claim.W';
    expect(await d.claims().claimWish('L', 'W', '')).toMatchObject({ status: 'claimed', saved: false });
    const token = spy.mock.calls[0][2];
    expect(d.secret('pendingClaim.W')).toEqual(expect.any(String));
    d.fail.write = () => false;
    await d.claims().settleClaims('L', ['W']);
    expect(d.secret('claim.W')).toBe(token);
    expect(d.secret('pendingClaim.W')).toBeUndefined();
  });

  it('drops a stored copy of a token the server now refuses, even with both keys present', async () => {
    const d = setup();
    jest.spyOn(d.api, 'claim').mockImplementation(async (_l, _i, token) => ({ claimToken: token }));
    jest.spyOn(d.api, 'claim').mockRejectedValueOnce(new d.ApiError('network', 0, 'x'));
    await d.claims().claimWish('L', 'W', '');
    const token = d.secret('pendingClaim.W') && JSON.parse(d.secret('pendingClaim.W')!).token;
    await d.storage.saveClaimToken('W', token);
    jest.spyOn(d.api, 'claim').mockRejectedValueOnce(new d.ApiError('conflict', 409, 'x'));
    jest.spyOn(d.api, 'getList').mockResolvedValue({ list: listOf('L'), items: [], role: 'viewer' });
    await d.claims().settleClaims('L', ['W']);
    expect(d.secret('claim.W')).toBeUndefined();
    expect(d.secret('pendingClaim.W')).toBeUndefined();
  });

  it('does not send a claim whose token cannot be saved, and says so in claim wording', async () => {
    const d = setup();
    d.fail.write = (key) => key.includes('pendingClaim.');
    const spy = jest.spyOn(d.api, 'claim');
    const result = await d.claims().claimWish('L', 'W', '');
    expect(spy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'failed' });
    const error = (result as { error: unknown }).error;
    expect((error as Error).name).toBe('ClaimSaveError');
    const { briefReason } = require('@/lib/api') as typeof import('@/lib/api');
    expect(briefReason(error)).toBe('Your claim was not sent. Allow storage first.');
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
