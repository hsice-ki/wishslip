# API contract (v1)

Hono on Cloudflare Workers, D1 (SQLite). Base path `/api`. JSON in and out. The same Worker serves the Expo web build as static assets and the share-link preview HTML.

## Auth headers

| Header | Meaning |
|---|---|
| `Authorization: Bearer <editToken>` | Owner of the list in the path. |
| `X-Owner-Key: <ownerKey>` | Device owner key. Sent when creating lists and when moving wishes to the main wishlist. |
| `X-Claim-Token: <claimToken>` | Undo a claim. |

Tokens are 32 random bytes, base64url. The server stores only SHA-256 hashes of edit tokens, owner keys, and claim tokens. IDs (`listId`, `itemId`) are 16 random bytes base64url (22 chars).

## Types

```ts
type Theme = "plain" | "birthday" | "christmas" | "valentines" | "hanukkah" | "eid" | "diwali";
type Occasion = "birthday" | "christmas" | "valentines" | "other";

interface List {
  id: string;
  kind: "main" | "occasion";
  title: string;            // 1..80 chars
  ownerName: string | null; // 0..40 chars
  occasion: Occasion | null;   // null for main
  theme: Theme;
  eventDate: string | null; // YYYY-MM-DD
  ended: boolean;           // occasion list whose eventDate has passed and is awaiting the owner's choice
  expiresAt: string | null; // ISO timestamp when the server will act (auto-move/delete)
  createdAt: string;
  updatedAt: string;
}

interface Item {
  id: string;
  url: string | null;       // http(s) only
  title: string;            // 1..200
  imageUrl: string | null;  // http(s) only
  siteName: string | null;
  siteIcon: string | null;
  price: string | null;     // display string as the shop states it, e.g. "$39.99"
  note: string | null;      // 0..500
  starred: boolean;
  position: number;
  claim: { taken: true; name: string | null } | null; // omitted rules below
}
```

Claim visibility: `claim` is `null` in owner-authenticated responses unless `kind === "occasion"` and `eventDate` is before today (UTC). Viewer responses always include it.

Ordering: starred wishes first, then `position` ascending.

## Endpoints

| Method + path | Auth | Body | Returns |
|---|---|---|---|
| `POST /api/lists` | `X-Owner-Key` | `{ kind, title, ownerName?, occasion?, theme, eventDate? }` | `201 { list, editToken }`. Only one `main` list per owner key: a second returns `409`. |
| `GET /api/lists/:id` | optional Bearer | | `{ list, items, role: "owner" \| "viewer" }`. Owner GET bumps `lastActiveAt`. |
| `PATCH /api/lists/:id` | Bearer | any of `title, ownerName, occasion, theme, eventDate` | `{ list }` |
| `DELETE /api/lists/:id` | Bearer | | `204` |
| `POST /api/lists/:id/keep` | Bearer | | Ended occasion list becomes ongoing: `eventDate = null`, `ended = false`. `{ list }` |
| `POST /api/lists/:id/move-to-main` | Bearer + `X-Owner-Key` | | Moves unclaimed wishes to the owner key's main list (created if missing, title "My wishlist"), deletes this list. `{ mainListId, moved }`. If the main list was created, also returns `mainEditToken`. |
| `POST /api/lists/:id/items` | Bearer | `{ url?, title, imageUrl?, siteName?, siteIcon?, price?, note?, starred? }` | `201 { item }` appended last |
| `PATCH /api/lists/:id/items/:itemId` | Bearer | any Item editable field | `{ item }` |
| `DELETE /api/lists/:id/items/:itemId` | Bearer | | `204` |
| `PUT /api/lists/:id/order` | Bearer | `{ itemIds: string[] }` (must be the full set) | `204` |
| `POST /api/lists/:id/items/:itemId/claim` | none | `{ name? }` | `201 { claimToken }`. `409` if already taken. |
| `DELETE /api/lists/:id/items/:itemId/claim` | `X-Claim-Token` | | `204`, `403` if the token does not match |
| `POST /api/unfurl` | none | `{ url }` | `{ title, imageUrl, siteName, siteIcon, price }` (any field may be null). Never throws on shop failure: returns nulls plus `siteIcon` from `/favicon.ico` when reachable. |

Errors: `{ error: { code, message } }` with codes `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `gone` (expired list).

## Unfurl rules

- Only `http:`/`https:` URLs. Resolve and refuse private, loopback, link-local, and metadata IP ranges (SSRF guard). Max 3 redirects, 5s timeout, read at most 1 MB of HTML.
- Read `og:title`, `og:image`, `og:site_name`, `product:price:amount` + `product:price:currency`, `og:price:*`, JSON-LD `Product.offers.price/priceCurrency`, then `<title>` and `<link rel=icon>` as fallbacks.
- Cache results in D1 for 24h keyed by normalised URL.

## Share preview

`GET /l/:id` returns the web app's `index.html` with these tags injected: `og:title` = "`<ownerName>`'s `<title>`" (or just the title), `og:description` = "See the wish list on Wishslip", no `og:image`, plus `<meta name="robots" content="noindex">`. Every response also sends `X-Robots-Tag: noindex`.

## Rate limits (Workers Rate Limiting binding, per IP)

- `POST /api/lists`: 20 per hour.
- `POST /api/unfurl`: 60 per hour.
- Claims: 30 per hour.
- Everything else: 300 per minute.

## Scheduled job (daily cron)

1. Occasion lists past `eventDate` get `ended = true`.
2. Ended lists past `eventDate + 30 days`: move unclaimed wishes to the owner key's main list (create if missing), delete the occasion list.
3. Lists with no `eventDate` and `lastActiveAt` older than 2 years: delete.
4. Purge unfurl cache rows older than 24h.

`expiresAt` reports the next action time: `eventDate + 30d` for occasion lists with a date, `lastActiveAt + 2y` otherwise.
