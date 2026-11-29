import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertPublicUrl, BlockedUrl, isPublicAddress } from '../src/unfurl/guard';
import { unfurl as unfurlPage } from '../src/unfurl/fetch';
import { parseUnfurl } from '../src/unfurl/parse';
import { call } from './helpers';

const BASE = 'https://shop.example/p/teapot?v=1';

describe('parser', () => {
  it('reads Open Graph tags and resolves relative links', () => {
    const html = `<html><head>
      <!-- <meta property="og:title" content="commented out"> -->
      <meta property="og:title" content="Teapot &amp; Cups">
      <meta property="og:image" content="/img/teapot.jpg">
      <meta property="og:site_name" content="Shop">
      <meta property="product:price:amount" content="39.99">
      <meta property="product:price:currency" content="USD">
      <link rel="shortcut icon" href="//cdn.shop.example/i.png">
      <title>ignored</title></head></html>`;
    expect(parseUnfurl(html, BASE)).toEqual({
      title: 'Teapot & Cups',
      imageUrl: 'https://shop.example/img/teapot.jpg',
      siteName: 'Shop',
      siteIcon: 'https://cdn.shop.example/i.png',
      price: '$39.99',
    });
  });

  it('reads a price from JSON-LD inside a graph and skips broken blocks', () => {
    const html = `<script type="application/ld+json">{ broken</script>
      <script type="application/ld+json">
      {"@graph":[{"@type":"BreadcrumbList"},{"@type":["Product"],"offers":[{"price":1299,"priceCurrency":"GBP"}]}]}
      </script>`;
    expect(parseUnfurl(html, BASE).price).toBe('£1,299');
  });

  it('reads og:price tags and keeps amounts it cannot format as stated', () => {
    const html = `<meta property="og:price:amount" content="1.299,00"><meta property="og:price:currency" content="EUR">`;
    expect(parseUnfurl(html, BASE).price).toBe('1.299,00 EUR');
  });

  it('falls back to title and icon, ignoring non web links', () => {
    const html = `<title>
        Plain   page </title><svg><title>logo</title></svg>
      <link rel="icon" href="/favicon.svg"><meta property="og:image" content="javascript:alert(1)">`;
    expect(parseUnfurl(html, BASE)).toEqual({
      title: 'Plain page',
      imageUrl: null,
      siteName: null,
      siteIcon: 'https://shop.example/favicon.svg',
      price: null,
    });
  });

  it('returns nulls for a page with nothing', () => {
    expect(Object.values(parseUnfurl('', BASE))).toEqual([null, null, null, null, null]);
  });

  it.each([
    ['https://books.toscrape.com/x', '', 'A Light in the Attic | Books to Scrape - Sandbox', 'A Light in the Attic'],
    ['https://cdn.example/x', 'The Tea Shop', 'Teapot – The Tea Shop', 'Teapot'],
    ['https://www.acme.co.uk/x', '', 'Anvil - Large - Acme UK | ACME', 'Anvil - Large'],
    ['https://www.acme.com/x', '', 'Acme Anvil - 5 kg - Acme', 'Acme Anvil - 5 kg'],
    ['https://www.acme.com/x', '', 'Anvil - Large - Black', 'Anvil - Large - Black'],
    ['https://www.acme.com/x', '', 'Acme - Anvil', 'Acme - Anvil'],
    ['https://www.acme.com/x', 'Acme', 'Acme', 'Acme'],
    ['https://www.acme.com/x', '', 'Anvil-Acme|Acme', 'Anvil-Acme|Acme'],
    ['https://www.hm.com/x', '', 'Shirt - Ashmere', 'Shirt - Ashmere'],
    ['https://www.hm.com/x', '', 'Shirt | H&M', 'Shirt'],
    ['http://93.184.216.34/x', '', 'Lego set - 216', 'Lego set - 216'],
  ])('strips only a site suffix: %s %s %s', (url, siteName, raw, expected) => {
    const html = `<meta property="og:site_name" content="${siteName}"><title>${raw}</title>`;
    expect(parseUnfurl(html, url).title).toBe(expected);
  });

  it('strips the suffix from og:title, which wins over title', () => {
    const html = `<title>Other</title><meta property="og:title" content="Teapot | Shop">`;
    expect(parseUnfurl(html, BASE).title).toBe('Teapot');
  });
});

describe('SSRF guard', () => {
  const signal = () => AbortSignal.timeout(1000);

  it.each([
    'http://127.0.0.1/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.100.100.200/',
    'http://0.0.0.0/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://localhost/',
    'http://localhost./',
    'http://api.localhost/',
    'http://metadata.google.internal/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'ftp://shop.example/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://user:pw@shop.example/',
    'http://shop.example:22/',
    'https://shop.example:6379/',
    'http://shop.example:443/',
    'http://93.184.216.34:8080/',
    'http://[64:ff9b::7f00:1]/',
    'http://[2002:7f00:1::]/',
    'http://[3fff::1]/',
  ])('refuses %s', async (url) => {
    await expect(assertPublicUrl(new URL(url), signal())).rejects.toBeInstanceOf(BlockedUrl);
  });

  it('allows public addresses', () => {
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:4700::6810:84e5')).toBe(true);
    expect(isPublicAddress('172.32.0.1')).toBe(true);
    expect(isPublicAddress('2001:db8::1')).toBe(false);
    expect(isPublicAddress('3fff:fff::1')).toBe(false);
    expect(isPublicAddress('3fff:1000::1')).toBe(true);
  });
});

describe('POST /api/unfurl', () => {
  afterEach(() => vi.restoreAllMocks());

  type Route = (url: URL) => Response | undefined;

  // Answers DNS lookups and shop requests so no test touches the network.
  function network(route: Route, addresses: Record<string, string> = {}) {
    const seen: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname === 'cloudflare-dns.com') {
        const name = url.searchParams.get('name')!;
        const data = addresses[name] ?? '93.184.216.34';
        return Response.json({ Answer: url.searchParams.get('type') === 'A' ? [{ type: 1, data }] : [] });
      }
      seen.push(url.href);
      return route(url) ?? new Response('missing', { status: 404 });
    });
    return seen;
  }

  const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  const icon = () => new Response('i', { headers: { 'content-type': 'image/x-icon' } });
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
  const unfurl = (url: string) => call('/api/unfurl', { method: 'POST', body: { url } });

  it('follows redirects, adds the favicon, and caches for 24h', async () => {
    const seen = network((url) => {
      if (url.pathname === '/a') return redirect('/b');
      if (url.pathname === '/b') return html('<title>Cached</title>');
      if (url.pathname === '/favicon.ico') return icon();
    });
    const first = await unfurl('https://one.example/a#top');
    expect(first.data).toEqual({
      title: 'Cached',
      imageUrl: null,
      siteName: null,
      siteIcon: 'https://one.example/favicon.ico',
      price: null,
    });
    const requests = seen.length;
    expect((await unfurl('https://ONE.example:443/a')).data).toEqual(first.data);
    expect(seen).toHaveLength(requests);
  });

  it('refuses a private target with bad_request', async () => {
    network(() => undefined, { 'sneaky.example': '10.0.0.5' });
    for (const url of ['http://127.0.0.1/', 'https://sneaky.example/', 'ftp://shop.example/']) {
      const result = await unfurl(url);
      expect(result.status).toBe(400);
      expect(result.data.error.code).toBe('bad_request');
    }
  });

  it.each(['::1', 'fd00::1', '64:ff9b::a00:1', '2002:a00:1::', '::ffff:10.0.0.1'])(
    'refuses a host whose AAAA answer is %s',
    async (address) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const type = new URL(input instanceof Request ? input.url : input).searchParams.get('type');
        return Response.json({
          Answer: [type === 'A' ? { type: 1, data: '93.184.216.34' } : { type: 28, data: address }],
        });
      });
      expect((await unfurl('https://six.example/')).status).toBe(400);
    },
  );

  it('never fetches a private redirect target', async () => {
    const seen = network((url) => (url.pathname === '/a' ? redirect('http://169.254.169.254/') : undefined));
    const result = await unfurl('https://two.example/a');
    expect(result.status).toBe(200);
    expect(result.data.title).toBeNull();
    expect(seen.some((url) => url.includes('169.254'))).toBe(false);
  });

  it('stops after 3 redirects', async () => {
    const seen = network((url) => (url.pathname === '/favicon.ico' ? undefined : redirect(`${url.pathname}x`)));
    expect((await unfurl('https://three.example/a')).data.title).toBeNull();
    expect(seen.filter((url) => !url.endsWith('favicon.ico'))).toHaveLength(4);
  });

  it('returns nulls plus the favicon when the shop fails', async () => {
    network((url) => (url.pathname === '/favicon.ico' ? icon() : new Response('no', { status: 503 })));
    const result = await unfurl('https://four.example/p');
    expect(result.status).toBe(200);
    expect(result.data).toMatchObject({ title: null, siteIcon: 'https://four.example/favicon.ico' });
  });

  it('reads at most 1 MB', async () => {
    network((url) =>
      url.pathname === '/p' ? html(`${' '.repeat(1_048_576)}<title>too late</title>`) : undefined,
    );
    expect((await unfurl('https://five.example/p')).data.title).toBeNull();
  });

  describe('slow shops', () => {
    // Answers the shop after `ms` of fake time, or stops when the request is aborted.
    function slowShop(ms: number) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.hostname === 'cloudflare-dns.com') {
          return Response.json({ Answer: url.searchParams.get('type') === 'A' ? [{ type: 1, data: '93.184.216.34' }] : [] });
        }
        if (url.pathname === '/favicon.ico') return icon();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, ms);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(init.signal!.reason);
          });
        });
        return html('<title>Slow</title>');
      });
    }

    beforeEach(() => {
      vi.useFakeTimers();
      // Fake timers do not drive AbortSignal.timeout, so the deadline uses the same fake clock.
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms);
        return controller.signal;
      });
    });

    afterEach(() => vi.useRealTimers());

    // The unfurl module alone: the Worker test pool does not run fake timers.
    const noCache = { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }) }) } as unknown as D1Database;

    it('waits 7s for a shop slower than the old 5s deadline', async () => {
      slowShop(7_000);
      const pending = unfurlPage(noCache, new URL('https://slow.example/p'), new Date());
      await vi.advanceTimersByTimeAsync(8_000);
      expect((await pending).title).toBe('Slow');
    });

    it('gives up on an 11s shop with nulls and the favicon within 12s', async () => {
      slowShop(11_000);
      const started = Date.now();
      const settled = unfurlPage(noCache, new URL('https://stuck.example/p'), new Date()).then((page) => ({ page, at: Date.now() }));
      await vi.advanceTimersByTimeAsync(15_000);
      const { page, at } = await settled;
      expect(page).toMatchObject({ title: null, siteIcon: 'https://stuck.example/favicon.ico' });
      expect(at - started).toBeLessThanOrEqual(12_000);
    });
  });
});
