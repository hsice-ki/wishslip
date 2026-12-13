import { viewerIntro } from '@/lib/wishes';
import { accents, base, colorsFor } from '@/lib/theme';
import type { Item, List, Theme } from '@/lib/types';
import {
  applyOrder,
  expiresSoon,
  findUrl,
  homeTitle,
  isEditLink,
  latestDate,
  listChanges,
  localToday,
  moveMessage,
  ownerBanner,
  parseEditLink,
  parseShareLink,
  isRealDate,
  moveWish,
  sortWishes,
  toHttpUrl,
  tomorrowUtc,
  tokenFromUrl,
  visibleItems,
} from '@/lib/wishes';

const now = new Date('2026-12-26T12:00:00Z');

const list = (over: Partial<List> = {}): List => ({
  id: 'L',
  kind: 'occasion',
  title: 'T',
  ownerName: null,
  occasion: 'christmas',
  theme: 'plain',
  eventDate: '2026-12-25',
  ended: false,
  expiresAt: null,
  createdAt: '',
  updatedAt: '',
  ...over,
});

const wish = (id: string, position: number, starred = false): Item => ({
  id,
  url: null,
  title: id,
  imageUrl: null,
  siteName: null,
  siteIcon: null,
  price: null,
  note: null,
  starred,
  position,
  claim: { taken: true, name: 'Ana' },
});

const ids = (items: Item[] | null) => items?.map((w) => w.id);

describe('claim visibility', () => {
  const items = [wish('a', 0)];
  it.each<[string, Partial<List>, boolean]>([
    ['main wishlist', { kind: 'main', eventDate: null }, false],
    ['main wishlist wrongly marked ended', { kind: 'main', ended: true }, false],
    ['occasion the server has not ended, whatever the device date says', {}, false],
    ['ended occasion', { ended: true }, true],
  ])('owner of %s', (_name, over, shown) => {
    expect(!!visibleItems(list(over), items, 'owner')[0].claim).toBe(shown);
  });

  it('always shows claims to viewers', () => {
    expect(visibleItems(list({ kind: 'main' }), items, 'viewer')[0].claim).not.toBeNull();
  });
});

describe('ordering', () => {
  const items = [wish('a', 2), wish('b', 0), wish('c', 3, true), wish('d', 1, true)];

  it('puts starred wishes first, then position', () => {
    expect(ids(sortWishes(items))).toEqual(['d', 'c', 'b', 'a']);
  });

  it('keeps starred first after a drag across the boundary', () => {
    const [d, c, b, a] = sortWishes(items);
    const next = applyOrder([b, d, a, c]);
    expect(ids(next)).toEqual(['d', 'c', 'b', 'a']);
    expect(sortWishes(next)).toEqual(next);
  });

  it('moves one step inside a group only', () => {
    expect(ids(moveWish(items, 'a', -1))).toEqual(['d', 'c', 'a', 'b']);
    expect(moveWish(items, 'b', -1)).toBeNull();
    expect(moveWish(items, 'd', -1)).toBeNull();
    expect(moveWish(items, 'a', 1)).toBeNull();
  });
});

describe('dates and links', () => {
  it('shows the expiry banner within 7 days', () => {
    expect(expiresSoon(list({ expiresAt: '2027-01-02T00:00:00Z' }), now)).toBe(true);
    expect(expiresSoon(list({ expiresAt: '2027-01-03T00:00:00Z' }), now)).toBe(false);
    expect(expiresSoon(list(), now)).toBe(false);
  });

  it('bounds new and changed dates', () => {
    expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(tomorrowUtc(now)).toBe('2026-12-27');
    expect(latestDate(now)).toBe('2031-12-26');
  });

  it('puts one banner on an ended list, with the deadline once it is near', () => {
    const soon = { expiresAt: '2027-01-02T00:00:00Z' };
    expect(ownerBanner(list({ ended: true }), now)).toBe(
      'This occasion has passed. Choose what happens to the list.',
    );
    expect(ownerBanner(list({ ...soon, ended: true }), now)).toBe(
      'This occasion has passed. Choose what happens to the list. If you have not chosen by January 2, 2027, unclaimed wishes move to your wishlist and this list is deleted.',
    );
    expect(ownerBanner(list(soon), now)).toContain('On January 2, 2027, unclaimed wishes move');
    expect(ownerBanner(list({ ...soon, kind: 'main', eventDate: null }), now)).toContain(
      'if it stays unused',
    );
    expect(ownerBanner(list(), now)).toBeNull();
  });

  it('words a partial move', () => {
    expect(moveMessage(1)).toBe('Moved 1 wish.');
    expect(moveMessage(3, 0)).toBe('Moved 3 wishes.');
    expect(moveMessage(2, 4)).toBe(
      'Moved 2. 4 did not fit: wishlist full.',
    );
  });

  it('rejects impossible dates', () => {
    expect(isRealDate('2027-03-14')).toBe(true);
    expect(isRealDate('2027-02-30')).toBe(false);
    expect(isRealDate('14/03/2027')).toBe(false);
  });

  it('accepts only web links', () => {
    expect(toHttpUrl('shop.test/x')).toBe('https://shop.test/x');
    expect(toHttpUrl('javascript:alert(1)')).toBeNull();
    expect(toHttpUrl('file:///etc/passwd')).toBeNull();
    expect(toHttpUrl('two words')).toBeNull();
    expect(findUrl('Look at https://shop.test/x?a=1.')).toBe('https://shop.test/x?a=1');
    expect(findUrl('no link here')).toBeNull();
  });

  it('reads the edit token from the fragment only', () => {
    const token = 'abcdefghijklmnop_-12';
    expect(tokenFromUrl(`https://x.test/e/L#${token}`)).toBe(token);
    expect(tokenFromUrl(`https://x.test/e/L?t=${token}`)).toBeNull();
    expect(tokenFromUrl('https://x.test/e/L#bad token')).toBeNull();
  });
});

describe('list settings changes', () => {
  const form = { title: 'N', ownerName: 'Bea', theme: 'eid', occasion: 'birthday', eventDate: '2027-01-01' } as const;

  it('sends only the changed fields', () => {
    const same = { title: 'T', ownerName: '', theme: 'plain', occasion: 'christmas', eventDate: '2026-12-25' } as const;
    expect(listChanges(list(), same)).toEqual({});
    expect(listChanges(list(), { ...same, eventDate: null })).toEqual({ eventDate: null });
    expect(listChanges(list(), form)).toEqual(form);
  });

  it('sends a changed owner name, and null to remove one', () => {
    const same = {
      title: 'T',
      theme: 'plain',
      occasion: 'christmas',
      eventDate: '2026-12-25',
    } as const;
    const named = list({ ownerName: 'Sam' });
    expect(listChanges(named, { ...same, ownerName: ' Sam ' })).toEqual({});
    expect(listChanges(named, { ...same, ownerName: '' })).toEqual({ ownerName: null });
    expect(listChanges(list({ kind: 'main' }), { ...same, ownerName: 'Bea' })).toEqual({
      ownerName: 'Bea',
    });
  });

  it('limits a main wishlist to title and theme', () => {
    const main = list({ kind: 'main', occasion: null, eventDate: null });
    expect(listChanges(main, form)).toEqual({ title: 'N', ownerName: 'Bea', theme: 'eid' });
  });

  it('never sends a date for an ended list', () => {
    expect(listChanges(list({ ended: true }), form)).not.toHaveProperty('eventDate');
  });
});

describe('two main wishlists', () => {
  const main = list({ id: 'a', kind: 'main', title: 'My wishlist' });

  it('labels only the one that is not this device’s', () => {
    expect(homeTitle(main, 'a', 2)).toBe('My wishlist');
    expect(homeTitle(main, 'b', 2)).toBe('My wishlist (from another device)');
    expect(homeTitle(main, 'b', 1)).toBe('My wishlist');
    expect(homeTitle(list({ id: 'c' }), 'a', 2)).toBe('T');
  });
});

describe('pasted edit links', () => {
  const token = 'abcdefghijklmnop_-12';

  it('finds a link inside shared text', () => {
    expect(parseEditLink(`My list: https://x.test/e/L#${token}. Enjoy`)).toEqual({
      id: 'L',
      token,
    });
  });

  it('spots edit links that must not go on a wish', () => {
    const real = `https://other.test/e/${'i'.repeat(22)}#${'t'.repeat(43)}`;
    expect(isEditLink(`see ${real}`)).toBe(true);
    expect(isEditLink('wishslip://e/abc')).toBe(true);
    expect(isEditLink('https://app.test/e/abc', 'https://app.test')).toBe(true);
    expect(isEditLink(`https://shop.test/e/${token}#reviews`, 'https://app.test')).toBe(false);
    expect(isEditLink('https://app.test/l/abc', 'https://app.test')).toBe(false);
  });

  it('reads web and app scheme links', () => {
    for (const link of [`https://x.test/e/L-1_a#${token}`, ` wishslip://e/L-1_a#${token}\n`]) {
      expect(parseEditLink(link)).toEqual({ id: 'L-1_a', token });
    }
  });

  it('refuses share links and incomplete links', () => {
    expect(parseEditLink('https://x.test/l/L')).toBeNull();
    expect(parseEditLink(`https://x.test/l/L#${token}`)).toBeNull();
    expect(parseEditLink('https://x.test/e/L')).toBeNull();
    expect(parseEditLink('https://x.test/e/L#short')).toBeNull();
    expect(parseEditLink(`https://x.test/e/a/b#${token}`)).toBeNull();
  });
});

describe('pasted share links', () => {
  const id = 'i'.repeat(22);

  it('finds the list id in text from this app only', () => {
    expect(parseShareLink(`Our list: https://app.test/l/${id}. Enjoy`, 'https://app.test')).toBe(id);
    expect(parseShareLink(`https://shop.test/l/${id}`, 'https://app.test')).toBeNull();
    expect(parseShareLink(`https://app.test/l/${id}`, '')).toBeNull();
  });

  it('refuses edit links and short ids', () => {
    const origin = 'https://app.test';
    expect(parseShareLink(`https://app.test/e/${id}#${'t'.repeat(43)}`, origin)).toBeNull();
    expect(parseShareLink(`https://app.test/l/abc`, origin)).toBeNull();
  });
});

describe('theme contrast (WCAG)', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  for (const scheme of ['light', 'dark'] as const) {
    it(`${scheme}: text pairs reach 4.5, rings and outlines reach 3`, () => {
      const c = base[scheme];
      for (const text of [c.ink, c.muted]) {
        for (const background of [c.ground, c.card]) {
          expect(ratio(text, background)).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const theme of Object.keys(accents) as Theme[]) {
        const t = colorsFor(theme, scheme);
        expect([theme, ratio(t.onAccent, t.accent) >= 4.5]).toEqual([theme, true]);
        expect([theme, ratio(t.mark, t.ground) >= 3]).toEqual([theme, true]);
        expect([theme, ratio(t.mark, t.card) >= 3]).toEqual([theme, true]);
      }
      for (const background of [c.ground, c.card, c.hover]) {
        expect(ratio(c.danger, background)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe('viewerIntro', () => {
  it('promises secrecy only as long as it lasts', () => {
    expect(viewerIntro({ kind: 'occasion', eventDate: '2027-03-14', ownerName: 'Ami' })).toBe(
      'Pick a gift. Ami will not see who is getting what until the date has passed.',
    );
    expect(viewerIntro({ kind: 'main', eventDate: null, ownerName: null })).toBe(
      'Pick a gift. The owner will not see who is getting what.',
    );
  });
});
