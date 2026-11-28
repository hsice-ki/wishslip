import { api, ApiError } from '@/lib/api';
import { importEditLink } from '@/lib/owner';
import { storage } from '@/lib/storage';
import type { ListData, ListKind, Role } from '@/lib/types';

jest.mock('@/lib/storage', () => ({
  storage: {
    saveEditToken: jest.fn(async () => true),
    removeFriend: jest.fn(async () => true),
    mainListId: jest.fn(),
    editToken: jest.fn(),
    setMainListId: jest.fn(async () => true),
  },
}));

const device = jest.mocked(storage);

const answer = (kind: ListKind, role: Role = 'owner') =>
  jest.spyOn(api, 'getList').mockResolvedValue({ list: { kind }, items: [], role } as unknown as ListData);

beforeEach(() => jest.clearAllMocks());

describe('importing an edit link', () => {
  it('stores nothing when the token is refused', async () => {
    answer('main', 'viewer');
    await expect(importEditLink('L', 't')).rejects.toBeInstanceOf(ApiError);
    expect(device.saveEditToken).not.toHaveBeenCalled();
  });

  it('leaves a working main wishlist in place when a second one arrives', async () => {
    answer('main');
    device.mainListId.mockResolvedValue('own');
    device.editToken.mockResolvedValue('own-token');
    await importEditLink('other', 't');
    expect(device.saveEditToken).toHaveBeenCalledWith('other', 't');
    expect(device.setMainListId).not.toHaveBeenCalled();
  });

  it.each([
    ['there is none', null, null],
    ['its key is unreadable', 'own', new Error('locked')],
  ])('adopts the imported main wishlist when %s', async (_name, mainId, failure) => {
    answer('main');
    device.mainListId.mockResolvedValue(mainId);
    if (failure) device.editToken.mockRejectedValue(failure);
    await importEditLink('other', 't');
    expect(device.setMainListId).toHaveBeenCalledWith('other');
  });

  it('never makes an occasion list the main one', async () => {
    answer('occasion');
    await importEditLink('L', 't');
    expect(device.setMainListId).not.toHaveBeenCalled();
  });
});
