# 1. No accounts in v1: share link plus secret edit link

Status: accepted, 2026-11-28

## Context

The promise is "no account needed". Sharing still needs a server, and owners need a way back in on a new device.

## Decision

Each list has a public share link (`/l/<id>`) and a secret edit link (`/e/<id>#<editToken>`). The device stores edit tokens and a random owner key. The server stores only hashes of secrets.

## Consequences

- Losing the device and the edit link loses edit rights. The UI pushes the owner to save the edit link.
- Spoiler protection is best-effort; see CONTEXT.md.
- Optional Apple and Google sign-in arrives in a later PR and attaches lists by owner key. Accounts stay optional.
