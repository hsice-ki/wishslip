# Wishslip redesign spec

Status: goal confirmed on 2026-12-02. Phase 1 is built and in review. Logo: keep workshopping drafts 2, 4 and 5 in phase 2.

## Goal

Redesign Wishslip so that a person can add, share and claim a wish without instructions, in an app that is recognisably its own.

## Users and platforms

- List owners and their friends and family, mostly on phones.
- Web (share links open here) and Android. iPhone beta testers use the web version (issue #83).
- Native iPhone: out of scope until a test device is available, before public release.

## Must have (v1 of the redesign)

Numbers in brackets point to `docs/ui-critique-2026-11-29.md`.

1. Add a wish from a pasted link with one preview and one button [1].
2. A visual system built on the slip: visible tear line, theme colour on list headers [2, 17].
3. A designed card for wishes without pictures [3].
4. App icon, splash, favicon and one icon set [4, 5].
5. Share as the main list action [6].
6. Uncluttered owner screen with a pinned action bar [7, 8].
7. Friend view that explains itself and shows taken and most wanted at a glance [9].
8. Simpler Home, New list and Settings [10, 11, 12].
9. Polish: motion, button levels, pop-ups, Android insets, web width [13 to 16, 18 to 20].

Ship order:

1. Ease of use: items 1, 5, 6, 7.
2. Identity: items 2, 3, 4.
3. The rest: items 8, 9.

## Design direction: A, "Wrapped"

"Wrapped": each list is wrapped in its theme colour. The header is a solid block of that colour, and wishes are white slips on a lightly tinted ground, each with a clear tear line. Claiming tears the stub. The tear is the one bold moment; everything else stays quiet.

Plain theme tokens. Other themes need their own values and checks.

| Token | Light | Dark | Measured contrast |
|---|---|---|---|
| ink | `#17232B` | `#EDF3F4` | on slip 16.0 light, 13.1 dark |
| slip | `#FFFFFF` | `#1C2A31` | |
| ground | `#E8EEF0` | `#101A1F` | ink on ground 13.7 light |
| wrap | `#1D5C66` | `#7FC4CB` | white on wrap 7.6; dark ground on wrap 9.0 |
| tear | `#7A8B92` | `#6C8088` | on slip 3.5 light, 3.6 dark |

Type: Bricolage Grotesque for list titles and the wordmark, Hanken Grotesk for everything else.

Layout, left aligned:

```
Owner                          Friend
┌──────────────────────────┐   ┌──────────────────────────┐
│▓ Back                  ⚙▓│   │▓ Ami's birthday         ▓│
│▓ Sam's birthday         ▓│   │▓ Pick a gift. Ami will  ▓│
│▓ 106 days left          ▓│   │▓ not see who is getting ▓│
├──────────────────────────┤   │▓ it until the date.     ▓│
│ ┌─────────┐ ┌─────────┐  │   ├──────────────────────────┤
│ │ photo  ★│ │ Wool    │  │   │ ┌─────────┐ ┌─────────┐  │
│ ◗- - - - -◖ ◗- - - - -◖  │   │ │ photo   │ │ faded   │  │
│ │Title    │ │ $18     │  │   │ ◗- - - - -◖ ◗- - - - -◖  │
│ └─────────┘ └─────────┘  │   │ │Title    │    Taken      │
├──────────────────────────┤   │ │[Get this]│   (torn off)  │
│ [Share list] [Add a wish]│   │ └─────────┘              │
└──────────────────────────┘   └──────────────────────────┘
```

The friend button label "Get this" is shown for space. The current label "I'm getting this" stays unless changed on purpose.

This replaces the colour, type and layout sections of `DESIGN.md`.

## Non-goals (v1)

- Accounts, photo uploads, notifications, affiliate links, ideas feed, price tracking (issue #98).
- Contact email for the legal pages (issue #99).
- Cloudflare sign-up and deploy (issue #100), and checks on a deployed server (issue #101).
- Native iPhone build.
- Haptics.
- No change to the API, data model or claim privacy rules.

## Name and branding

- Name: Wishslip. Trademark search still pending (`docs/roadmap.md`).
- Logo and app icon: not final. Workshop drafts 2 (Torn W), 4 (Wrapped parcel) and 5 (Gift tag) from `docs/design/logos/` in phase 2.

## Stack and hosting

Stack unchanged: Expo (React Native and web), Cloudflare Worker and D1, no accounts. For this redesign everything runs locally with `wrangler dev`; nothing is signed up for or deployed.

Approved new dependencies, including the matching `package.json` and lockfile changes:

- `react-native-svg` (phase 2).
- Bricolage Grotesque font package (phase 2).
- A native date picker (phase 3).

Not approved: `expo-haptics`.

## Settings

Unchanged: first name and extra themes. Edit links stay available. Appearance follows the device.

## Definition of done

- Adding a wish from a working shop link takes: paste, check preview, one press.
- Add a wish form shows at most one input before the preview appears.
- Share and Add a wish are visible without scrolling on a list with 20 wishes at 375x667.
- Text meets 4.5:1 and the tear line and control edges meet 3:1, all themes, both modes.
- Motion is off under reduced motion; tap targets are at least 44px.
- Existing tests and typecheck pass; changed behaviour has updated tests.
- Live check on the Android emulator and web at 375px and 1100px, light and dark, with real shop pictures and with no pictures: create, add by link, share, claim, undo, save, edit link.
- The owner gets feedback from people in real life before the redesign is called done.

## How to run

Local only. From the repo root:

```
cd api && npm run local
```
