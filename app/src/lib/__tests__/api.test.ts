import {
  api,
  ApiError,
  briefReason,
  DATE_PAST,
  DATE_TOO_LATE,
  errorMessage,
} from '@/lib/api';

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
  ['claim without a name', () => api.claim('L', 'I', 'ct'), 'POST', '/lists/L/items/I/claim', {}, { claimToken: 'ct' }],
  ['claim with a name', () => api.claim('L', 'I', 'ct', 'Sam'), 'POST', '/lists/L/items/I/claim', {}, { claimToken: 'ct', name: 'Sam' }],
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

describe('error messages', () => {
  // Local noon, so "today" is the same day in whatever zone the test runs.
  beforeEach(() => jest.useFakeTimers({ now: new Date(2026, 10, 28, 12) }));
  afterEach(() => jest.useRealTimers());

  const said = (message: string, code: ApiError['code'] = 'bad_request') =>
    errorMessage(new ApiError(code, 400, message));

  it.each([
    ['eventDate must be 2026-11-27 or later', DATE_PAST],
    ['eventDate must be 2026-11-28 or later', DATE_PAST],
    ['eventDate must be 2026-11-29 or later', 'Pick tomorrow or a later date.'],
    ['eventDate must be 2026-12-05 or later', 'Pick December 5, 2026 or a later date.'],
    ['eventDate must be 2031-11-28 or earlier', DATE_TOO_LATE],
    ['title must be 1 to 80 characters', 'The title needs 1 to 80 characters.'],
    [
      'siteName must be a string of at most 200 characters',
      'Keep the shop name to 200 characters or fewer.',
    ],
    ['imageUrl must be an http or https URL', 'The picture link must start with http or https.'],
    ['url must be at most 2048 characters once encoded', 'The link is too long. Use a shorter one.'],
    [
      'An edit link cannot be used as a wish link',
      'That is an edit link, so it cannot go on a wish.',
    ],
  ])('words "%s" plainly', (raw, plain) => expect(said(raw)).toBe(plain));

  it('words the conflicts a person can fix', () => {
    expect(said('This list is full', 'conflict')).toBe(
      'This list is full. Delete a wish before adding another.',
    );
    expect(said('This list has ended: keep it, move its wishes or delete it', 'conflict')).toBe(
      'This list has ended. Choose what happens to it first.',
    );
  });

  it('never shows server text it does not know', () => {
    const unknown = [
      'itemIds must list every wish exactly once',
      'theme must be one of a, b',
      'SQL oops',
    ];
    for (const raw of unknown) {
      expect(said(raw)).toBe(
        'The server did not accept those details. Check the fields and try again.',
      );
    }
  });

  it('says a rejected edit key no longer matches, and what to do', () => {
    expect(said('This edit token does not match', 'forbidden')).toMatch(
      /no longer matches this list\. Open the current edit link/,
    );
  });

  it('names the refused field', () => {
    const date = 'eventDate must be a real date as YYYY-MM-DD';
    expect(new ApiError('bad_request', 400, date).field).toBe('eventDate');
    expect(new ApiError('conflict', 409, 'This list is full').field).toBeUndefined();
  });
});

describe('toast reasons', () => {
  const failed = (code: ApiError['code'], message = 'raw server text') =>
    briefReason(new ApiError(code, 400, message));

  it.each<[ApiError['code'], string]>([
    ['network', 'Check your connection.'],
    ['forbidden', 'Edit link is wrong.'],
    ['unauthorized', 'Edit link is wrong.'],
    ['not_found', 'It was removed.'],
    ['gone', 'It was removed.'],
    ['rate_limited', 'Try again later.'],
    ['bad_request', 'Check the details.'],
    ['conflict', 'Try again.'],
    ['unknown', 'Try again.'],
  ])('gives %s a few words', (code, words) => expect(failed(code)).toBe(words));

  it('names a full or ended list, and device storage', () => {
    expect(failed('conflict', 'This list is full')).toBe('The list is full.');
    expect(failed('conflict', 'This list has ended')).toBe('The list has ended.');
    const device = Object.assign(new Error('long text'), { name: 'EditSaveError' });
    expect(briefReason(device)).toBe('Allow storage first.');
  });
});

describe('rate limit wait', () => {
  it.each([
    [30, 'Too many requests. Try again in 1 minute.'],
    [600, 'Too many requests. Try again in 10 minutes.'],
    [32_000, 'Too many requests. Try again in 9 hours.'],
  ])('says how long %i seconds is', (seconds, message) => {
    expect(errorMessage(new ApiError('rate_limited', 429, 'x', seconds))).toBe(message);
  });
});
