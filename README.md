# Wishslip

A year-round wish list app for families. Make a list, add things from shop links, and send one link to friends. No account needed.

Status: local beta. The app and its server run on one computer, and testers on the same network use them. Nothing is deployed to the internet yet.

## What it does

- Keeps one main wishlist plus lists for occasions such as birthdays and Christmas.
- Fills in the title, picture and price from a pasted shop link, where the shop provides them.
- Shares a list with a view-only link. A separate private edit link opens the list on another device.
- Lets friends claim a wish, so two people do not buy the same gift. The owner cannot see claims before the occasion date.
- Saves friends' lists on your device.
- Offers a theme per list: Plain, Birthday, Christmas and Valentine's, with Hanukkah, Eid and Diwali under Settings. Light and dark follow the device.

## Layout

| Folder | Contents |
|---|---|
| `app/` | Expo (React Native) app for Android, iOS and the web |
| `api/` | Hono API on Cloudflare Workers with a D1 database; it also serves the web app |
| `docs/` | API contract, decisions, roadmap, deploy and Android testing guides |
| `anti-slop/` | Design and accessibility audit reports |

`CONTEXT.md` defines the terms used in the code. `DESIGN.md` describes the look.

## How to run

You need Node.js and npm. The project was built with Node 26. From the repository root:

```
cd api && npm run local
```

It installs anything missing, builds the web app, creates `api/.dev.vars` with a random secret if there is none, migrates the local database and starts the server. Open `http://localhost:8787`. Extra arguments go to `wrangler dev`, for example `npm run local -- --port 8795`.

To let other devices on your network connect, run `npm run local -- --ip 0.0.0.0` and give testers `http://<your computer's address>:8787`. Anyone on that network can then reach the server, and the connection is not encrypted. Do this only on a network you trust.

## Android beta

The install file is attached to the beta release on the Releases page. It has one server address built in, so it works only on the network where that address is the computer running the server. For any other address, build a new file: see `docs/deploy.md` and `docs/android-testing.md`.

## Tests

```
cd api && npm test && npm run typecheck
cd app && npm test && npm run typecheck
```

`npm test` in `api/` includes the SQL injection checks in `api/test/injection.test.ts`. Add each new input field to them.

## Not ready yet

- Not tested on a real phone, on iPhone, or with a screen reader.
- The Privacy Policy and Terms are drafts without a contact address, and need legal review.
- Not deployed. `docs/deploy.md` lists the steps; the Cloudflare steps have not been run.
- No app icon yet.

Planned work is in `docs/roadmap.md` and the GitHub issues.

## Logo drafts

Not chosen yet.

![Nine logo drafts: torn W, wrapped parcel and gift tag, three of each](docs/design/logos/round-2/preview.png)
