# Wishslip: domain glossary

Wishslip is a year-round wish list app. People keep wishes, share them by link, and friends claim gifts without spoiling the surprise. No account is needed in v1.

Use these terms exactly in code, UI copy, and docs.

| Term | Meaning |
|---|---|
| **Wish** | One thing someone wants. Has a link, title, picture, price, note, and a "most wanted" star. In code: `Item`. In UI copy: "wish". |
| **List** | An ordered set of wishes with one owner. Either a main wishlist or an occasion list. |
| **Main wishlist** | The owner's permanent list (`kind: "main"`). One per owner key. Never ends while it is used; deleted after 2 years without activity. |
| **Occasion list** | A list for an event (`kind: "occasion"`): Birthday, Christmas, Valentine's, or Other, with an optional date. |
| **Occasion date** | `eventDate`. After it passes, the owner chooses what happens to the list (see Ending). |
| **Owner** | The person who made a list. Identified by holding the list's edit token. |
| **Owner key** | A random secret generated once per device. Groups an owner's lists so unclaimed wishes can move to their main wishlist, and later attaches lists to an account. |
| **Share link** | `/l/<listId>`. View-only. Anyone with it can see the list and claim wishes. |
| **Edit link** | `/e/<listId>#<editToken>`. Secret. Gives edit rights on a new device. The token sits in the URL fragment so it never reaches server logs. |
| **Claim** | A friend marking a wish "I'm getting this", with an optional first name. Hidden from the owner until the occasion date passes (main wishlist claims stay hidden). |
| **Claim token** | Secret returned when claiming, stored on the claimer's device, needed to undo that claim. |
| **Taken** | What viewers see on a claimed wish. |
| **Reveal** | After the occasion date, the owner can see which wishes were claimed. |
| **Ending** | After the occasion date the owner picks: move unclaimed wishes to the main wishlist, keep the list (date clears), or delete it. No choice by date + 30 days means unclaimed wishes move automatically and the list is deleted. |
| **Keep** | Turn an ended occasion list into an ongoing list with no date. |
| **Friends' lists** | Lists a viewer saved to their device with "Save list". The saver is a **joiner** (notifications for joiners come in a later PR). |
| **Theme** | Per-list look: accent colour plus one header mark. Picker shows Plain, Birthday, Christmas, Valentine's. Settings → Themes enables Hanukkah, Eid, Diwali. Layout never changes. |
| **Unfurl** | Server-side fetch of a shop page to fill in title, picture, price, and site icon from a pasted link. |

## Rules that cut across the code

- A wish's claim is never sent to a request authenticated as the owner, unless the list is an occasion list whose date has passed.
- Spoiler protection is best-effort: an owner who opens their own share link in a browser without their edit token stored could see "Taken". The web app hides claims when it holds the edit token for that list.
- Prices are shown exactly as the shop states them. No currency conversion.
- English only in v1.
