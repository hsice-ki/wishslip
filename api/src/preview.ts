import type { ListRow } from './lifecycle';

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function injectPreview(page: Response, list: ListRow | null): Response {
  const tags = ['<meta name="robots" content="noindex">'];
  if (list) {
    const title = list.owner_name ? `${list.owner_name}'s ${list.title}` : list.title;
    tags.push(
      `<meta property="og:title" content="${escapeHtml(title)}">`,
      '<meta property="og:description" content="See the wish list on Wishslip">',
    );
  }
  const rewritten = new HTMLRewriter()
    .on('meta[property^="og:"], meta[name="robots"]', { element: (element) => void element.remove() })
    .on('head', { element: (head) => void head.append(tags.join(''), { html: true }) })
    .transform(page);
  const response = new Response(rewritten.body, rewritten);
  // The asset's validators describe the untouched file, not this per-list page.
  response.headers.delete('etag');
  response.headers.delete('content-length');
  response.headers.set('cache-control', 'no-cache');
  return response;
}
