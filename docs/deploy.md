# Deploy

The Worker serves the API, the share-link pages, and the Expo web build from one origin. `npm run deploy` in `api/` builds the web app fresh, applies remote D1 migrations, then deploys the Worker. It stops at the first failure.

Run every command from `api/` unless a step says otherwise. The checklist and redeploy commands work in cmd and PowerShell. The Android section is cmd only.

## First deploy checklist

1. Log in to Cloudflare (opens a browser):
   ```
   npx wrangler login
   ```
2. Create the D1 database:
   ```
   npx wrangler d1 create wishslip
   ```
   It prints a `database_id`. Replace the zero id in `api/wrangler.jsonc` (`"database_id"`) with it. The deploy refuses to run while the zero id is still there.
3. Generate the IP hash secret and store it. Copy the printed value, then paste it at the prompt:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   npx wrangler secret put IP_HASH_SECRET
   ```
4. Replace `[CONTACT EMAIL]` in `app/src/app/legal/privacy.tsx` and `app/src/app/legal/terms.tsx`. Both pages go public with the first web deploy.
5. Deploy:
   ```
   npm run deploy
   ```
   This builds `app/dist`, applies remote migrations, and runs `wrangler deploy`. Note the `https://...workers.dev` URL it prints. It is the value for `EXPO_PUBLIC_API_URL` below.
6. Check the API answers:
   ```
   curl https://<your-worker-url>/api/lists/nope
   ```
   Expect `{"error":{"code":"not_found",...}}`. A `500` means migrations or the secret are missing.
7. Once a custom domain is set up, disable the `workers.dev` address in the Cloudflare dashboard. The domain you choose becomes the host of every share link, so pick it before beta testers get links.

## Redeploy

After any change to `api/` or `app/`, run `npm run deploy` from `api/`. Migrations already applied are skipped.

## Android beta APK

The APK points at the deployed `https` URL. Use a fresh copy under the Desktop, never directly under `C:\`. This section is cmd only: it uses `%USERPROFILE%`, `set`, and `echo`. PowerShell `set CI=1` does not set an environment variable.

1. Set up the build tools once, as in `docs/android-testing.md` sections 1, 2 (CMake and ninja), and the Gradle pin.
2. Copy the app to a short path under the Desktop and install its dependencies:
   ```
   robocopy "<repo>\app" "%USERPROFILE%\Desktop\wishslip-build\beta\app" /E /XD android node_modules dist .expo
   cd "%USERPROFILE%\Desktop\wishslip-build\beta\app"
   npm ci
   ```
3. Point the build at the deployed Worker. Use the origin only, no trailing slash and no `/api`:
   ```
   echo EXPO_PUBLIC_API_URL=https://<your-worker-url>>.env.local
   ```
   Do not set `EXPO_PUBLIC_API_URL` in the shell. Env vars override `.env.local`, which can leave a wrong URL in the build.
4. Build the APK. No cleartext override is needed for `https`. Release builds sign with the debug keystore, so testers sideload the APK.
   - With a device connected, build and install in one step:
     ```
     set CI=1
     npx expo run:android --variant release
     ```
   - Without a device, build the file only (not run). Use the same CMake pin as step 1:
     ```
     npx expo prebuild -p android
     cd android
     .\gradlew.bat assembleRelease
     ```
     The APK is `android\app\build\outputs\apk\release\app-release.apk` under the copy.
5. Share that APK with testers. Delete the build copy when done.

## Steps not run

Nothing in this document was run against Cloudflare while it was written. Steps 1 to 6 of the checklist, `npm run deploy`, the device build, and the no-device `prebuild` plus `gradlew assembleRelease` build are untested. `wrangler deploy --dry-run` and the refusal path were run locally.
