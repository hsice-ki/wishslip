# 2. Expo for iOS, Android and web; Hono on Cloudflare Workers + D1

Status: accepted, 2026-11-28

## Context

The app must ship on iOS, Android, and the web (friends open share links in a browser). Development happens on Windows, which cannot run Xcode.

## Decision

- One Expo (React Native) + Expo Router codebase in `app/`. iOS builds go through EAS cloud builds, so no Mac is needed.
- One Cloudflare Worker in `api/` running Hono, with D1 for storage. It serves the API, the Expo web build as static assets, and share-link preview tags.
- Rejected: Capacitor (iOS build needs a Mac, iOS share extension is hand-written), Flutter (heavy web output for link openers), xtool (Swift only, means two codebases).

## Consequences

- TypeScript end to end, free tiers at family scale.
- Share-from-another-app uses `expo-share-intent`, which needs a development build, not Expo Go.
