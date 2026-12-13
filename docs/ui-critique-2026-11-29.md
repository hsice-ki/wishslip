# Wishslip UI critique, 2026-11-29

## Verdict

Wishslip is tidy and consistent, but it looks like a working prototype. It does not look copied. Its problem is that almost nothing makes it look like Wishslip: grey ground, white cards, outline buttons, one flat accent. The one identity idea, the slip with a tear line, is barely visible. The core task, adding a wish, is a long database form.

## What was checked

- About 145 screenshots viewed as contact sheets, out of about 600 on this machine. The rest are older runs or repeats. About 44 of the 145 were viewed at reduced size.
- Android emulator and web, phone and 1100px, light and dark.
- Source for theme, cards, sheets, Home, owner, viewer, New list and the wish form.
- The app was not run. Screenshots come from earlier runs on 2026-11-28 and some predate current `main`.
- Almost all test wishes have no picture. The look with real shop pictures is mostly unseen.
- No competitor apps were compared, so "not a ripoff" rests on judgement only.
- Screenshots live in temporary folders under `%TEMP%\claude`.

## Keep

- Plain, sentence-case copy with real verbs.
- Two-column wish grid, steady 16px spacing.
- Claiming takes two taps and explains who can see it.
- Delete actions ask first and are red.
- Dark mode works. Empty and error states exist.
- No gradients, glows or glass.

## Ranked fixes

Rank is by effect on whether someone installs the app and keeps using it. Size: S under a day, M a few days, L about a week. Sizes are estimates.

### P0: stops it looking like a real product

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| 1 | Adding a wish shows eight inputs plus two buttons. "Picture link" and "Site icon link" are internal data. The submit button is two screens down. | `components/WishForm.tsx`; `w-11-addwish-light`, `beta2/03` and `04` | Paste a link, show a preview slip, press "Add a wish". Title, price and note sit under "Edit details". Remove site icon and shop name inputs. Pin the submit button and Close (issue #46). | M |
| 2 | The identity cannot be seen. The tear line is 1.37:1 on light cards and 1.34:1 on dark. Everything else is generic neutral. | `lib/theme.ts`; every list screenshot | Make the slip the visual system: visible tear line, theme colour on the whole list header, a title typeface with character. See directions in `SPEC.md`. | L |
| 3 | A wish without a picture is a large empty box inside a second box saying "No picture". A list of handwritten wishes looks broken. | `w-09`, `w-20`, `viewer-list` | Design a text slip: large title and price on a theme tint, no empty frame. | M |
| 4 | No app icon, splash art or favicon. Android's share sheet shows the default robot. | `app.json`; `pr26/s04-share-light` | Draw a wordmark and icon. Needs your decision (issue #32). | M |
| 5 | Icons are text characters and hand-built shapes. The birthday candle and plain "dot" read as placeholders. | `ThemeMark.tsx`; Home screenshots | One drawn SVG set (issue #32). | M |
| 6 | Sharing is the point of the app, yet "Share list" is a small outline button level with "List settings". | `OwnerView.tsx` header | Once a list has a wish, Share is the main button, with one line: "Friends see it without an account." | S |

### P1: clutter and ease of use

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| 7 | Owner screen carries a permanent warning sentence, a permanent edit-link block, and star, drag and Edit under every card. | `OwnerView.tsx`; `beta2/06` | Tap a card to edit. Star sits on the picture corner. Reorder is its own mode. Move edit link to List settings. Show the claims warning once, at first share. | M |
| 8 | "Add a wish" sits after the last card, so it drops off screen as the list grows. Pop-ups cover it (issue #89). | `w-09`, `w-10` | Pinned bottom bar: Add a wish and Share. Pop-ups sit above it. | S |
| 9 | Friends see a solid button on every card, so nothing stands out. Taken wishes look nearly the same as free ones. Starred wishes are unmarked (issue #41). A first-time visitor gets no explanation. | `viewer-list`, `w-22`; `ViewerView.tsx` | Quiet claim button. Taken cards fade the picture and tear the stub. Show "Most wanted". One intro line: "Pick a gift. Ami will not see who is getting what." Use the real rule for dated lists. | M |
| 10 | Home is a stack of headings, centred grey sentences, a boxed Settings button and a mid-page New list button. First launch gives no clear first step. | `home-empty`, `w-01` | List tiles with picture strip and days left. One first-run screen with one action. Settings becomes a header icon. Hide empty sections. | M |
| 11 | New list asks kind, occasion, title, date and theme. Occasion and theme nearly duplicate. It opens with Birthday selected but Plain theme. Android date is typed by hand (issue #39). | `new.tsx`; `new-list-375`, `pr27/s04` | Pick the occasion, which sets the theme and suggests a title. Theme moves to List settings. Use a native date picker (new dependency). | M |
| 12 | Settings mixes name, themes, two different paste fields, edit links and legal. "Edit link" is unexplained jargon. | `w-03`, `w-04`, `w-16` | One "Paste a link" field that handles both kinds. Group as You, Themes, Move to another device, About. | M |

### P2: polish

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| 13 | Little motion. Sheets appear instantly (`animationType="none"`), pop-ups have no entrance, loading is a spinner. Only press dip and a 2px claim shift exist. | `ui.tsx`, `WishCard.tsx` | Sheet slide 220ms, a real claim tear, slip-shaped loading placeholders. All off under reduced motion. No haptics (decided 2026-11-29). | M |
| 14 | Nearly every button is a full-width outline, the same weight as inputs. | Settings, List settings | Three levels: filled, tinted, text. Inputs look different from buttons. | S |
| 15 | Pop-ups are outlined boxes with "Dismiss" that resemble inputs. | `w-22`, `pr31/s02` | Solid dark bar, auto-hide for success, stays for errors. | S |
| 16 | Sheet and page content run under the Android three-button bar; "Delete list" and inputs show behind it. | `w-11`, `b-sheet-dark` | Solid inset behind the bar. | S |
| 17 | Birthday gold in light mode turns muddy with dark text. Dark mode is flat slate. Themes change little beyond buttons. | `viewer-birthday`, `w-20` | Retune with the new palette; check contrast. | S |
| 18 | Much explanation is 13px grey text. | Settings, owner screen | Delete most of it. Keep help beside the action that needs it. | S |
| 19 | Wide web is the phone layout stretched, with buttons about 690px wide. | `*-1100-*` | Cap button width; put list actions beside the title. | S |
| 20 | Drag reorder keeps library shadow, zoom and fade (issue #37). | Code, from audit 002 | Set restrained values. | S |

## Also seen, not a design item

One test screenshot shows a price as `�10` (`after-light-2col`). This may be bad test data typed through the shell. It is not confirmed as an app bug.
