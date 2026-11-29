import { assertPublicUrl, BlockedUrl } from './guard';
import { parseUnfurl, type Unfurl } from './parse';

const MAX_REDIRECTS = 3;
const MAX_BYTES = 1_048_576;
// Page 10s plus favicon 2s stays under the app's 15s abort, leaving time for D1.
const PAGE_TIMEOUT_MS = 10_000;
const ICON_TIMEOUT_MS = 2_000;
const CACHE_TTL_MS = 86_400_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; WishslipBot/1.0)';

const NOTHING: Unfurl = { title: null, imageUrl: null, siteName: null, siteIcon: null, price: null };

// Redirects are followed by hand so every hop passes the SSRF guard.
async function guardedFetch(start: URL, accept: string, signal: AbortSignal) {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(url, signal);
    const response = await fetch(url.href, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': USER_AGENT, accept },
    });
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) return { response, url };
    await response.body?.cancel();
    url = new URL(location, url);
  }
  throw new Error('Too many redirects');
}

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get('content-type') ?? '')?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder();
  }
  let html = '';
  let remaining = MAX_BYTES;
  while (remaining > 0) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value.subarray(0, remaining), { stream: true });
    remaining -= value.byteLength;
  }
  await reader.cancel();
  return html + decoder.decode();
}

async function fetchPage(url: URL, signal: AbortSignal): Promise<Unfurl | null> {
  const { response, url: finalUrl } = await guardedFetch(url, 'text/html,application/xhtml+xml', signal);
  if (!response.ok || !/html/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    return null;
  }
  const page = parseUnfurl(await readCapped(response), finalUrl.href);
  page.siteIcon ??= await favicon(finalUrl);
  return page;
}

async function favicon(page: URL): Promise<string | null> {
  try {
    const { response, url } = await guardedFetch(
      new URL('/favicon.ico', page),
      'image/*',
      AbortSignal.timeout(ICON_TIMEOUT_MS),
    );
    await response.body?.cancel();
    // Some shops answer unknown paths with an HTML page and status 200.
    const isHtml = /html/i.test(response.headers.get('content-type') ?? '');
    return response.ok && !isHtml ? url.href : null;
  } catch {
    return null;
  }
}

export async function unfurl(db: D1Database, url: URL, now: Date): Promise<Unfurl> {
  const key = new URL(url);
  key.hash = '';

  const cached = await db
    .prepare('SELECT data FROM unfurl_cache WHERE url = ? AND fetched_at > ?')
    .bind(key.href, new Date(now.getTime() - CACHE_TTL_MS).toISOString())
    .first<{ data: string }>();
  if (cached) return JSON.parse(cached.data);

  // One deadline covers DNS, every redirect and the body.
  const signal = AbortSignal.timeout(PAGE_TIMEOUT_MS);

  // A refused first address is the caller's error; anything after that is the shop failing.
  try {
    await assertPublicUrl(key, signal);
  } catch (error) {
    if (error instanceof BlockedUrl) throw error;
    return NOTHING;
  }

  let page: Unfurl | null = null;
  try {
    page = await fetchPage(key, signal);
  } catch (error) {
    console.warn('unfurl failed', key.hostname, error);
  }
  if (!page) return { ...NOTHING, siteIcon: await favicon(key) };

  await db
    .prepare('INSERT OR REPLACE INTO unfurl_cache (url, data, fetched_at) VALUES (?, ?, ?)')
    .bind(key.href, JSON.stringify(page), now.toISOString())
    .run();
  return page;
}
