import { Parser } from 'htmlparser2';

export interface Unfurl {
  title: string | null;
  imageUrl: string | null;
  siteName: string | null;
  siteIcon: string | null;
  price: string | null;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null;

// Lengths match what the item endpoints accept, so a result can be saved as is.
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  return value.replace(/\s+/g, ' ').trim().slice(0, max).trim() || null;
}

function absoluteWebUrl(value: string | undefined, base: string): string | null {
  if (!value?.trim()) return null;
  const url = URL.parse(value.trim(), base);
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') return null;
  return url.href.length <= 2048 ? url.href : null;
}

// Shows the digits the shop states; only the currency code is turned into its symbol.
function formatPrice(amount: unknown, currency: unknown): string | null {
  const value = clean(typeof amount === 'number' ? String(amount) : amount, 80);
  if (!value) return null;
  const code = clean(currency, 10)?.toUpperCase();
  if (!code) return value;
  const plain = /^\d+(?:\.(\d{1,4}))?$/.exec(value);
  if (plain && /^[A-Z]{3}$/.test(code)) {
    const digits = plain[1]?.length ?? 0;
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(value));
  }
  return `${value} ${code}`;
}

function* jsonNodes(value: unknown, depth = 0): Generator<Json> {
  if (!isObject(value) || depth > 8) return;
  if (!Array.isArray(value)) yield value;
  for (const child of Object.values(value)) yield* jsonNodes(child, depth + 1);
}

function jsonLdPrice(scripts: string[]): string | null {
  for (const script of scripts) {
    let data: unknown;
    try {
      data = JSON.parse(script);
    } catch {
      continue;
    }
    for (const node of jsonNodes(data)) {
      if (![node['@type']].flat().includes('Product')) continue;
      for (const offer of [node.offers].flat().filter(isObject)) {
        const spec = [offer.priceSpecification].flat().find(isObject);
        const price = formatPrice(
          offer.price ?? offer.lowPrice ?? spec?.price,
          offer.priceCurrency ?? spec?.priceCurrency,
        );
        if (price) return price;
      }
    }
  }
  return null;
}

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// shortcut: guesses two-part suffixes like co.uk; use a public suffix list if other endings matter.
function brandLabel(url: string): string {
  const labels = new URL(url).hostname.split('.');
  const twoPart = labels.at(-1)!.length === 2 && /^(co|com|net|org|ac|gov|edu)$/.test(labels.at(-2) ?? '');
  const label = labels.at(twoPart ? -3 : -2) ?? '';
  return /^\d+$/.test(label) ? '' : label;
}

function stripSiteSuffix(title: string, names: string[]): string {
  const needles = names.map(squash).filter(Boolean);
  // Even indexes are segments, odd ones the separators, so what is kept rejoins unchanged.
  const parts = title.split(/( [|–-] )/);
  const isSite = (index: number) => {
    const segment = squash(parts[index]);
    // Very short names occur inside ordinary words, so they must match the whole segment.
    return needles.some((needle) => (needle.length < 4 ? segment === needle : segment.includes(needle)));
  };
  // Cut at the last run of site segments, taking any tagline after it; the first segment always stays.
  let cut = parts.length - 1;
  while (cut >= 2 && !isSite(cut)) cut -= 2;
  while (cut >= 4 && isSite(cut - 2)) cut -= 2;
  return cut >= 2 ? parts.slice(0, cut - 1).join('') : title;
}

export function parseUnfurl(html: string, url: string): Unfurl {
  const meta = new Map<string, string>();
  const scripts: string[] = [];
  let title = '';
  let titleDone = false;
  let icon: string | undefined;
  let capture: 'title' | 'jsonld' | null = null;

  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'meta') {
        const key = (attributes.property || attributes.name)?.toLowerCase();
        if (key && attributes.content?.trim() && !meta.has(key)) meta.set(key, attributes.content);
      } else if (name === 'link') {
        if (attributes.rel?.toLowerCase().split(/\s+/).includes('icon')) icon ??= attributes.href;
      } else if (name === 'title' && !titleDone) {
        capture = 'title';
      } else if (name === 'script' && attributes.type?.toLowerCase() === 'application/ld+json') {
        capture = 'jsonld';
        scripts.push('');
      }
    },
    ontext(text) {
      if (capture === 'title') title += text;
      else if (capture === 'jsonld') scripts[scripts.length - 1] += text;
    },
    onclosetag(name) {
      if (name === 'title' && capture === 'title') titleDone = true;
      if (name === 'title' || name === 'script') capture = null;
    },
  });
  parser.end(html);

  const siteName = clean(meta.get('og:site_name'), 200);
  // Stripped before the 200 cap, which could otherwise cut a suffix in half.
  const fullTitle = clean(meta.get('og:title'), 1000) ?? clean(title, 1000);

  return {
    title: fullTitle && clean(stripSiteSuffix(fullTitle, [siteName ?? '', brandLabel(url)]), 200),
    imageUrl: absoluteWebUrl(meta.get('og:image'), url),
    siteName,
    siteIcon: absoluteWebUrl(icon, url),
    price:
      formatPrice(meta.get('product:price:amount'), meta.get('product:price:currency')) ??
      formatPrice(meta.get('og:price:amount'), meta.get('og:price:currency')) ??
      jsonLdPrice(scripts),
  };
}
