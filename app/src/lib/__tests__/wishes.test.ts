import { accents, base, colorsFor } from '@/lib/theme';
import type { Item, List, Theme } from '@/lib/types';
import {
  applyOrder,
  earliestDate,
  expiresSoon,
  findUrl,
  isRealDate,
  moveWish,
  sortWishes,
  toHttpUrl,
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

  it('accepts dates from yesterday in UTC', () => {
    expect(earliestDate(now)).toBe('2026-12-25');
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
    });
  }
});
