# Wishslip design direction

Design read: a year-round gift wish list for families on phones, calm modern, products first.
Dial: ENERGY 1 / RHYTHM 1 / MOTION 2

## Identity motif: the slip

Every wish card is a product picture above a slip of details, separated by a fine perforated tear line (a dashed 1px rule with small half-circle notches cut into both card edges at the line). This is the one memorable thing. Everything else stays quiet.

- Cards dip slightly on press (scale 0.98, 120ms). Feedback for a person's action, not decoration.
- Claiming a wish: the slip shifts down 2px along the perforation and the card shows "Taken". One small moment, 250ms. Off under reduced motion.
- No textures, gradients, glows, or glass.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `ground` | `#F2F3F0` | `#15191B` | Screen background |
| `card` | `#FFFFFF` | `#1F2528` | Wish cards, sheets |
| `ink` | `#1E2629` | `#ECEFEE` | Primary text |
| `muted` | `#5A6468` | `#A3ADB1` | Secondary text (meets AA on card and ground) |
| `line` | `#D9DDDA` | `#323A3E` | Perforation, dividers |
| `control` | `#788286` | `#737E83` | Borders of buttons, inputs and unselected chips (at least 3:1 on `ground`, `card` and `hover`) |
| `hover` | `#E4E7E4` | `#2B3337` | Web hover and pressed background of buttons, links, rows and chips. The filled primary button underlines its label instead |
| `danger` | `#B3261E` | `#F2958C` | Text and 2px border of buttons that delete (AA on `ground`, `card` and `hover`) |

Theme accents (one per list, used on the primary button, star, header mark, focus ring). Light / dark values:

| Theme | Light | Dark |
|---|---|---|
| Plain | `#2C6E74` | `#6FB3B9` |
| Birthday | `#C98D10` (fills only; text on it is ink; focus ring and star outline use ink, since the fill is under 3:1 on ground) | `#E0A83A` |
| Christmas | `#1E6B47` | `#5FB48A` |
| Valentine's | `#B8344F` | `#E37D92` |
| Hanukkah (Settings) | `#2F5FB3` | `#7DA2E6` |
| Eid (Settings) | `#7A5B12` | `#D2B56A` |
| Diwali (Settings) | `#B24A12` | `#EE9661` |

Light/dark follows the device. Every text pair must pass WCAG AA; verify with a contrast check before delivery.

## Type

One family: **Hanken Grotesk** (open, friendly, not the Inter default). Load via `@expo-google-fonts/hanken-grotesk`.

| Role | Size / weight |
|---|---|
| List title | 28 / 600 |
| Section heading | 20 / 600 |
| Wish title | 16 / 500 |
| Body | 16 / 400, line-height 1.45 |
| Small (price, meta, disclosure) | 13 / 400 |

Sentence case everywhere. No all-caps labels, no eyebrow labels, no monospace.

## Layout

- 16px side gutter on phones, content max width 720px on web.
- Wish grid: 2 columns on phones, 3 at 600px+, 4 at 960px+.
- Radii: cards 14, buttons 10, inputs 10, small chips 8. Not pills.
- Shadow: only on the bottom sheet (elevation marker). Cards sit flat on `ground` with no shadow; contrast between `card` and `ground` separates them.
- Tap targets at least 44px.

```
┌──────────────────────────┐
│ Sam's birthday           │  title + theme mark
│ March 14 · 12 wishes     │
│ [List settings] [Reorder]│
├──────────────────────────┤
│ ┌──────────┐┌──────────┐ │
│ │ photo  ★ ││ photo  ☆ │ │  owner: card opens edit, star on the picture
│ │◖- - - - ◗││◖- - - - ◗│ │  perforation with notches
│ │Title  $40││Title  $18│ │
│ └──────────┘└──────────┘ │
├──────────────────────────┤
│ [Share list] [Add a wish]│  pinned bar; pop-ups sit above it
└──────────────────────────┘
```

## Copy

Plain verbs, sentence case, no em dashes, no buzzwords. Actions keep one name through a flow: "Add a wish" produces "Wish added". Empty states say what to do next ("Paste a link to add your first wish"). Errors say what failed and how to fix it.

Logo, on trial and not final: "W on the slip" (`docs/design/logos/round-2/2b-torn-w-letter.svg`): a white slip with a W and the tear line cut out, on `#1D5C66`. The app icon, splash and favicon in `app/assets/` come from it. In-app, the wordmark is still the text "Wishslip" in Hanken Grotesk 600.
