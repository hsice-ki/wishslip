# API contract (v1)

Hono on Cloudflare Workers, D1 (SQLite). Base path `/api`. JSON in and out. The same Worker serves the Expo web build as static assets and the share-link preview HTML.

## Auth headers

| Header | Meaning |
|---|---|
| `Authorization: Bearer <editToken>` | Owner of the list in the path. |
| `X-Owner-Key: <ownerKey>` | Device owner key. Sent when creating lists and when moving wishes to the main wishlist. |
| `X-Claim-Token: <claimToken>` | Undo a claim. |

Tokens are 32 random bytes, base64url. Clients generate edit tokens themselves and save them on the device before sending (`editToken` on `POST /api/lists`, `mainEditToken` on move-to-main), so a lost response or failed storage never strands a list. Retrying a create with the same owner key and token is idempotent: the server returns `201` with the existing list when the token hash matches. If a client omits the token, the server generates one. Claims work the same way with `claimToken`: the client saves it before sending, and a retry with the same token returns `201` again, even if the list has ended since. The server stores only SHA-256 hashes of edit tokens, owner keys, and claim tokens. IDs (`listId`, `itemId`) are 16 random bytes base64url (22 chars).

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

Claim visibility: `claim` is `null` in owner-authenticated responses unless the list is `ended` (see the eventDate rule under Errors). Viewer responses always include it.

Ordering: starred wishes first, then `position` ascending.

## Endpoints

| Method + path | Auth | Body | Returns |
|---|---|---|---|
| `POST /api/lists` | `X-Owner-Key` | `{ kind, title, ownerName?, occasion?, theme, eventDate? }` | `201 { list, editToken }`. Only one `main` list per owner key: a second returns `409`. Exception: a main list the server created (cron auto-move) has no edit token yet; the next `POST` of `kind: "main"` with that owner key adopts it and returns `201 { list, editToken }` for the existing list, ignoring the body fields. |
| `GET /api/lists/:id` | optional Bearer | | `{ list, items, role: "owner" \| "viewer" }`. Owner GET bumps `lastActiveAt` (once a day). |
| `PATCH /api/lists/:id` | Bearer | any of `title, ownerName, occasion, theme, eventDate` | `{ list }` |
| `DELETE /api/lists/:id` | Bearer | | `204` |
| `POST /api/lists/:id/keep` | Bearer | | Ended occasion list becomes ongoing: `eventDate = null`, `ended = false`. `{ list }` |
| `POST /api/lists/:id/move-to-main` | Bearer + `X-Owner-Key` | | `409` unless the list is ended (prevents learning claims early). Moves unclaimed wishes to the owner key's main list (created if missing, title "My wishlist"), deletes this list. `{ mainListId, moved }`. If the main list was created, also returns `mainEditToken`. |
| `POST /api/lists/:id/items` | Bearer | `{ url?, title, imageUrl?, siteName?, siteIcon?, price?, note?, starred? }` | `201 { item }` appended last |
| `PATCH /api/lists/:id/items/:itemId` | Bearer | any Item editable field | `{ item }` |
| `DELETE /api/lists/:id/items/:itemId` | Bearer | | `204` |
| `PUT /api/lists/:id/order` | Bearer | `{ itemIds: string[] }` (must be the full set) | `204` |
| `POST /api/lists/:id/items/:itemId/claim` | none | `{ name?, claimToken? }` | `201 { claimToken }`. Returns the sent `claimToken`, or a new one. Resending the same token for the same wish returns `201` again. `409` if already taken by another token. |
| `DELETE /api/lists/:id/items/:itemId/claim` | `X-Claim-Token` | | `204`, `403` if the token does not match |
| `POST /api/unfurl` | none | `{ url }` | `{ title, imageUrl, siteName, siteIcon, price }` (any field may be null). Never throws on shop failure: returns nulls plus `siteIcon` from `/favicon.ico` when reachable. |

Errors: `{ error: { code, message } }` with codes `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `gone` (expired list, before the daily job removes it), `internal` (500).

`eventDate` must be yesterday (UTC) or later on create and update; resending the stored value is a no-op. A list is `ended`, and claims are revealed to the owner, once `eventDate` is earlier than yesterday (UTC), meaning the date is over in every timezone. An ended list's `eventDate` cannot change (`409`); it only takes keep, move-to-main, or delete. On update, a new non-null `eventDate` must be tomorrow (UTC) or later, whether or not wishes are claimed, so the rule leaks nothing about claims. Clearing it to `null` is allowed and never reveals. `eventDate` is at most 5 years ahead.

Claims on an ended list return `409`. A list holds at most 500 wishes (`409` "This list is full"). If move-to-main cannot fit every unclaimed wish, it moves what fits, returns `{ mainListId, moved, skipped }`, and keeps the occasion list.

CORS: allowed only for `http://localhost:<port>` and `http://127.0.0.1:<port>` (local Expo web dev).

Wish URLs pointing at this app's own `/e/` path are rejected with `400`, so an edit link can never be published as a wish.

## Unfurl rules

- Only `http:`/`https:` URLs. Resolve and refuse private, loopback, link-local, and metadata IP ranges (SSRF guard). Max 3 redirects, 10s timeout for the page (favicon adds at most 2s more), read at most 1 MB of HTML.
- Read `og:title`, `og:image`, `og:site_name`, `product:price:amount` + `product:price:currency`, `og:price:*`, JSON-LD `Product.offers.price/priceCurrency`, then `<title>` and `<link rel=icon>` as fallbacks.
- Cache results in D1 for 24h keyed by normalised URL.

## Share preview

`GET /l/:id` returns the web app's `index.html` with these tags injected: `og:title` = "`<ownerName>`'s `<title>`" (or just the title), `og:description` = "See the wish list on Wishslip", no `og:image`, plus `<meta name="robots" content="noindex">`. Every response also sends `X-Robots-Tag: noindex`.

## Rate limits (per IP)

Counters are fixed windows in D1 keyed by hashed IP (the Workers Rate Limiting binding only supports 10s or 60s periods). The per-minute limit uses the binding. A refused request gets `429` with `Retry-After` in seconds.

Per request, per hour:

- `POST /api/lists`: 20.
- `POST /api/unfurl`: 60.
- Claims: 30.
- `POST`, `PATCH`, `DELETE` on `/api/lists/:id/items` and `/api/lists/:id/items/:itemId`: 300.
- Every other `POST`, `PUT`, `PATCH` or `DELETE`: 300, shared.

By rows written:

- `PUT /api/lists/:id/order`: 4,000 rows per hour. A reorder costs the wishes it moves, plus 2 for the list row and the counter. One that does not fit writes nothing.
- Per address and UTC day: 5,000 rows, counted from D1's `rows_written` (index rows included). Past it, every write is refused. Reads still work.
- All addresses together and UTC day: 80,000 rows. Past it, only `POST /api/lists` and `POST /api/unfurl` are refused, so people with a list can keep using it.

Everything, reads included: 300 per minute.

An owner `GET` moves `lastActiveAt` at most once a day.

## Scheduled job (daily cron)

1. `ended` is computed on read (eventDate earlier than yesterday UTC); the job does not store it.
2. Ended lists past `eventDate + 30 days`: move unclaimed wishes to the owner key's main list (create if missing), delete the occasion list.
3. Lists with no `eventDate` and `lastActiveAt` older than 2 years: delete.
4. Purge unfurl cache rows older than 24h and rate-limit counters older than 24h.

`expiresAt` reports the next action time: `eventDate + 30d` for occasion lists with a date, `lastActiveAt + 2y` otherwise.
