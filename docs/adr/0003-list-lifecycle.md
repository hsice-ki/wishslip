# 3. List lifecycle: occasion lists end, main wishlist stays

Status: accepted, 2026-11-28

## Decision

- One permanent main wishlist per owner key. Deleted only after 2 years without activity; opening the app counts.
- Occasion lists end after their date. The owner moves unclaimed wishes to the main wishlist, keeps the list (date clears), or deletes it.
- No choice by date + 30 days: unclaimed wishes move to the main wishlist and the occasion list is deleted. Nothing is lost silently.
- After the date, the owner sees which wishes were claimed.
- The app shows a banner before any automatic action. There is no email, because there are no accounts.
