import { redirectSystemPath } from '@/app/+native-intent';
import { flash, takeFlash } from '@/lib/flash';
import { editLink, shareLink } from '@/lib/links';
import { createLoader } from '@/lib/loader';
import type { LoadState } from '@/lib/loader';
import { ApiError } from '@/lib/api';
import {
  createLookup,
  filledIn,
  lookupFailure,
  lookupProblem,
  relinked,
  startDraft,
  typed,
} from '@/lib/lookup';
import { queued, settled } from '@/lib/queue';
import { editRoute, routeToken, shareRoute } from '@/lib/share';
import type { Unfurl } from '@/lib/types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const id = 'i'.repeat(22);
const token = 't'.repeat(43);
const link = `https://app.test/e/${id}#${token}`;

describe('links', () => {
  beforeEach(() => (process.env.EXPO_PUBLIC_API_URL = 'https://app.test/'));

  it('puts the token only in the edit link fragment', () => {
    expect(editLink(id, token)).toBe(link);
    expect(shareLink(id)).toBe(`https://app.test/l/${id}`);
  });
});

describe('shared into the app', () => {
  it('sends a shop link to Add a wish', () => {
    expect(shareRoute({ text: 'Look https://shop.test/x', meta: { title: 'Mug' } })).toEqual({
      pathname: '/add',
      params: { url: 'https://shop.test/x', title: 'Mug' },
    });
  });

  it('opens a shared friend list instead of making it a wish', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://app.test/';
    expect(shareRoute({ text: `Our list ${shareLink(id)}` })).toEqual({
      pathname: '/l/[id]',
      params: { id },
    });
  });

  it('keeps plain text as the title', () => {
    expect(shareRoute({ text: 'A blue mug' }).params).toEqual({ url: '', title: 'A blue mug' });
  });

  it.each([{ text: `My list ${link}` }, { webUrl: link }])(
    'sends an edit link to the edit route, with the token kept out of it: %o',
    (shared) => {
      expect(shareRoute(shared)).toEqual({ pathname: '/e/[id]', params: { id } });
      expect(routeToken(id, null, undefined)).toBe(token);
    },
  );

  it('never offers a damaged edit link as a wish', () => {
    const shared = { text: 'wishslip://e/abc', meta: { title: 'wishslip://e/abc' } };
    expect(shareRoute(shared).params).toEqual({ url: '', title: '' });
  });

  it('redirects the iOS share address home and leaves routes alone', () => {
    expect(redirectSystemPath({ path: 'wishslip://dataUrl=x', initial: true })).toBe('/');
    expect(redirectSystemPath({ path: `/e/${id}`, initial: false })).toBe(`/e/${id}`);
  });
});

describe('edit route token', () => {
  it('takes a token handed over inside the app, for that list only', () => {
    editRoute({ id: 'handed', token });
    expect(routeToken('handed', 'https://app.test/settings', undefined)).toBe(token);
    expect(routeToken('another', null, undefined)).toBeNull();
  });

  it('uses the linking URL only for the same list', () => {
    expect(routeToken(id, link, undefined)).toBe(token);
    expect(routeToken('other', link, 'p'.repeat(43))).toBe('p'.repeat(43));
    expect(routeToken('other', link, undefined)).toBeNull();
    expect(routeToken(id, 'wishslip://dataUrl=x#y', token)).toBe(token);
  });
});

describe('flash messages', () => {
  it('shows once, for the right list', () => {
    flash('a', 'Wish added');
    expect(takeFlash('b')).toBeNull();
    expect(takeFlash('a')).toEqual({ text: 'Wish added' });
    expect(takeFlash('a')).toBeNull();
  });
});

const found = (over: Partial<Unfurl> = {}): Unfurl => ({
  title: null,
  price: null,
  imageUrl: null,
  siteName: null,
  siteIcon: null,
  ...over,
});

describe('wish lookup', () => {
  const unopened = 'Could not open that link. Check it and try again, or fill in the details below.';

  it('tells a page that would not open from one without details', () => {
    expect(lookupProblem(found({ title: 'Mug' }))).toBeNull();
    expect(lookupProblem(found())).toBe(unopened);
    expect(lookupProblem(found({ siteIcon: 'https://shop.test/i.ico' }))).toBe(unopened);
    expect(lookupProblem(found({ price: '$9' }))).toBe(
      'The shop did not share the details. Fill them in below.',
    );
  });

  it('asks to check a link the API turns down, and words other failures by cause', () => {
    expect(lookupFailure(new ApiError('bad_request', 400, 'This address is not allowed'))).toBe(
      unopened,
    );
    expect(lookupFailure(new ApiError('network', 0, 'Request failed'))).toBe(
      'Could not read that page. Could not reach Wishslip. Check your connection and try again. You can fill in the details below.',
    );
  });

  it('fills empty fields and keeps typed ones', () => {
    let draft = typed(startDraft({}), 'title', "Mum's mug, size L");
    draft = relinked(draft, 'https://shop.test/a');
    draft = filledIn(draft, found({ title: 'SEO title', price: '$9' }));
    expect(draft.values).toMatchObject({ title: "Mum's mug, size L", price: '$9' });
  });

  it('drops the old link’s details as soon as the link changes', () => {
    let draft = relinked(startDraft({}), 'https://shop.test/a');
    draft = filledIn(draft, found({ title: 'A', price: '$9', imageUrl: 'https://shop.test/a.png' }));
    draft = typed(draft, 'price', '$12');
    draft = relinked(draft, 'https://shop.test/b');
    expect(draft.values).toMatchObject({ title: '', imageUrl: '', price: '$12' });
  });

  it('keeps a saved wish’s title and drops its shop details on a new link', () => {
    const draft = relinked(
      startDraft({ id: 'W', url: 'https://shop.test/a', title: 'My title', price: '$9' }),
      'https://shop.test/b',
    );
    expect(draft.values).toMatchObject({ title: 'My title', price: '' });
  });

  it('replaces a shared title with the shop title', () => {
    const draft = startDraft({ url: 'https://shop.test/a', title: 'Shared' });
    expect(filledIn(draft, found({ title: 'Shop' })).values.title).toBe('Shop');
  });

  it('ignores answers overtaken by a newer lookup or an edited link', async () => {
    const answers = [deferred<Unfurl>(), deferred<Unfurl>(), deferred<Unfurl>()];
    let call = 0;
    const lookup = createLookup(() => answers[call++].promise);
    const a = lookup.run('https://shop.test/a');
    const b = lookup.run('https://shop.test/b');
    answers[1].resolve(found({ title: 'B' }));
    answers[0].resolve(found({ title: 'A' }));
    expect(await a).toBeNull();
    expect(await b).toEqual({ found: found({ title: 'B' }) });
    const c = lookup.run('https://shop.test/c');
    lookup.changed('https://shop.test/typed');
    answers[2].resolve(found({ title: 'C' }));
    expect(await c).toBeNull();
  });
});

describe('loading order', () => {
  function harness(load: () => Promise<number>) {
    let state: LoadState<number> = { data: null, error: null, loading: true };
    const loader = createLoader(load, (change) => (state = change(state)));
    return { ...loader, state: () => state };
  }

  it('keeps only the newest answer', async () => {
    const answers = [deferred<number>(), deferred<number>()];
    let call = 0;
    const h = harness(() => answers[call++].promise);
    h.reload();
    h.reload();
    answers[1].resolve(2);
    answers[0].resolve(1);
    await tick();
    expect(h.state()).toMatchObject({ data: 2, loading: false });
  });

  it('loads again when a local edit interrupts a load', async () => {
    const answers = [deferred<number>(), deferred<number>(), deferred<number>()];
    let call = 0;
    const h = harness(() => answers[call++].promise);
    h.reload();
    answers[0].resolve(1);
    await tick();
    h.reload();
    h.setData(() => 10);
    expect(h.state().data).toBe(10);
    expect(call).toBe(3);
    answers[1].resolve(2);
    await tick();
    expect(h.state().data).toBe(10);
    answers[2].resolve(3);
    await tick();
    expect(h.state()).toMatchObject({ data: 3, loading: false });
  });

  it('does not reload for an edit when nothing is loading', async () => {
    const load = jest.fn(async () => 1);
    const h = harness(load);
    await h.reload();
    h.setData((n) => n + 1);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('write queue', () => {
  it('runs writes for a list in order, carries on after a failure, and lets reads wait', async () => {
    const first = deferred<void>();
    const log: string[] = [];
    const a = queued('L', async () => {
      await first.promise;
      log.push('a');
      throw new Error('a failed');
    });
    const reading = settled('L').then(() => log.push('read'));
    // Queued after the read started, in the same tick, so the read still waits for it.
    const b = queued('L', async () => void log.push('b'));
    await queued('other', async () => void log.push('other'));
    first.resolve();
    await expect(a).rejects.toThrow('a failed');
    await Promise.all([b, reading]);
    expect(log).toEqual(['other', 'a', 'b', 'read']);
  });
});
