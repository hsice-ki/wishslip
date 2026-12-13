import { webOrigin } from './links';
import { findUrl, isEditLink, parseEditLink, parseShareLink, tokenFromUrl } from './wishes';

// Handed over in memory, so a token typed or shared inside the app never enters an address.
const offered = new Map<string, string>();

/** The route for an edit link found inside the app. */
export function editRoute({ id, token }: { id: string; token: string }) {
  offered.set(id, token);
  return { pathname: '/e/[id]' as const, params: { id } };
}

type Shared = { webUrl?: string | null; text?: string | null; meta?: { title?: string } | null };

/** Where a Wishslip link inside any of these texts goes. An edit link wins over a share link. */
export function linkRoute(...texts: (string | null | undefined)[]) {
  for (const text of texts) {
    const edit = parseEditLink(text ?? '');
    // The edit link screen asks before anything is added to this device.
    if (edit) return editRoute(edit);
  }
  for (const text of texts) {
    const id = parseShareLink(text ?? '', webOrigin());
    if (id) return { pathname: '/l/[id]' as const, params: { id } };
  }
  return null;
}

/** Where a link shared from another app goes. An edit link must never become a wish. */
export function shareRoute(shared: Shared) {
  const link = linkRoute(shared.text, shared.webUrl);
  if (link) return link;
  const found = findUrl(shared.webUrl ?? shared.text ?? '');
  // An edit link too damaged to open is dropped rather than offered as a wish.
  const secret = [shared.webUrl, shared.text].some((v) => v && isEditLink(v));
  const url = found && !secret ? found : '';
  const title = secret ? '' : (shared.meta?.title ?? (url ? '' : (shared.text ?? '')));
  return { pathname: '/add' as const, params: { url, title: title.slice(0, 200) } };
}

/**
 * The token for `/e/<id>`: from the opened address, then from inside the app. A linking URL that
 * belongs to some other list is ignored.
 */
export function routeToken(id: string, url: string | null, hash: string | undefined) {
  const parsed = parseEditLink(url ?? '');
  if (parsed?.id === id) return parsed.token;
  return tokenFromUrl(`#${hash ?? ''}`) ?? offered.get(id) ?? null;
}
