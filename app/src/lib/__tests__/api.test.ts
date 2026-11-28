import { api, ApiError, errorMessage } from '@/lib/api';

const reply = (status: number, body?: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  }) as Response;

let fetchMock: jest.Mock;
beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://api.test/';
  fetchMock = jest.fn(async () => reply(200, {}));
  global.fetch = fetchMock;
});

const call = () => {
  const [url, init] = fetchMock.mock.calls[0];
  return { url, ...init, body: init.body && JSON.parse(init.body) };
};

type Case = [string, () => Promise<unknown>, string, string, object?, object?];

const cases: Case[] = [
  ['createList', () => api.createList('key', { kind: 'main', title: 'T', theme: 'plain', editToken: 'et' }), 'POST', '/lists', { 'X-Owner-Key': 'key' }, { kind: 'main', title: 'T', theme: 'plain', editToken: 'et' }],
  ['getList as viewer', () => api.getList('L'), 'GET', '/lists/L'],
  ['getList as owner', () => api.getList('L', 'tok'), 'GET', '/lists/L', { Authorization: 'Bearer tok' }],
  ['updateList', () => api.updateList('L', 'tok', { title: 'N' }), 'PATCH', '/lists/L', { Authorization: 'Bearer tok' }, { title: 'N' }],
  ['deleteList', () => api.deleteList('L', 'tok'), 'DELETE', '/lists/L', { Authorization: 'Bearer tok' }],
  ['keepList', () => api.keepList('L', 'tok'), 'POST', '/lists/L/keep', { Authorization: 'Bearer tok' }],
  ['moveToMain', () => api.moveToMain('L', 'tok', 'key', 'mt'), 'POST', '/lists/L/move-to-main', { Authorization: 'Bearer tok', 'X-Owner-Key': 'key' }, { mainEditToken: 'mt' }],
  ['addItem', () => api.addItem('L', 'tok', { title: 'W' }), 'POST', '/lists/L/items', { Authorization: 'Bearer tok' }, { title: 'W' }],
  ['updateItem', () => api.updateItem('L', 'I', 'tok', { starred: true }), 'PATCH', '/lists/L/items/I', { Authorization: 'Bearer tok' }, { starred: true }],
  ['deleteItem', () => api.deleteItem('L', 'I', 'tok'), 'DELETE', '/lists/L/items/I', { Authorization: 'Bearer tok' }],
  ['reorder', () => api.reorder('L', 'tok', ['b', 'a']), 'PUT', '/lists/L/order', { Authorization: 'Bearer tok' }, { itemIds: ['b', 'a'] }],
  ['claim without a name', () => api.claim('L', 'I'), 'POST', '/lists/L/items/I/claim', {}, {}],
  ['claim with a name', () => api.claim('L', 'I', 'Sam'), 'POST', '/lists/L/items/I/claim', {}, { name: 'Sam' }],
  ['unclaim', () => api.unclaim('L', 'I', 'ct'), 'DELETE', '/lists/L/items/I/claim', { 'X-Claim-Token': 'ct' }],
  ['unfurl', () => api.unfurl('https://shop.test/x'), 'POST', '/unfurl', {}, { url: 'https://shop.test/x' }],
];

describe('api client', () => {
  it.each(cases)('%s', async (...[, run, method, path, headers, body]: Case) => {
    await run();
    expect(call().url).toBe(`https://api.test/api${path}`);
    expect(call().method).toBe(method);
    expect(call().headers ?? {}).toMatchObject(headers ?? {});
    expect(call().body).toEqual(body);
  });

  it('keeps ids inside their path segment', async () => {
    await api.getList('a/b?c');
    expect(call().url).toBe('https://api.test/api/lists/a%2Fb%3Fc');
  });

  it('resolves 204 with nothing', async () => {
    fetchMock.mockResolvedValue(reply(204));
    await expect(api.deleteList('L', 'tok')).resolves.toBeUndefined();
  });

  it.each(['bad_request', 'unauthorized', 'forbidden', 'not_found', 'conflict', 'rate_limited', 'gone'])(
    'surfaces %s as a typed error',
    async (code) => {
      fetchMock.mockResolvedValue(reply(400, { error: { code, message: 'm' } }));
      const error = await api.getList('L').catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code, status: 400 });
      expect(errorMessage(error)).not.toBe(errorMessage(new Error()));
    },
  );

  it('maps unknown bodies, non-JSON success and failed requests', async () => {
    fetchMock.mockResolvedValueOnce(reply(502));
    await expect(api.getList('L')).rejects.toMatchObject({ code: 'unknown', status: 502 });
    fetchMock.mockResolvedValueOnce(reply(200));
    await expect(api.getList('L')).rejects.toMatchObject({ code: 'unknown' });
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(api.getList('L')).rejects.toMatchObject({ code: 'network', status: 0 });
  });
});
