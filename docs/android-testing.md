# Android emulator testing

Status: release build installs and runs the flow: add a wish, create an occasion list, settings, dark mode, label check (section 6b). The return-to-home reported in issue #95 was a false reading from the old foreground check; the app was on screen. One Title-tap return is still unexplained (see Verified flow).

Paths below use the Windows layout this was verified on. Git Bash syntax unless noted.

Never create folders or build copies directly under `C:\`. Build copies live under the Desktop: `$USERPROFILE/Desktop/wishslip-build/<name>` (one folder per device or branch).

## 1. Environment

```bash
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
export JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$JAVA_HOME/bin:$PATH"
export MSYS_NO_PATHCONV=1   # Git Bash: stops /sdcard from being rewritten to C:/Program Files/Git/...
```

Verified: `adb version` → `Android Debug Bridge version 1.0.41`. `emulator -list-avds` lists five devices: `Pixel_7a_1` to `Pixel_7a_5`.

## 2. Start emulators

Up to five run at once, so checks of different PRs can run in parallel. Device N gets console port `5552 + 2N` (Pixel_7a_1 is `emulator-5554`, Pixel_7a_5 is `emulator-5562`). Pass `-s <serial>` to every `adb` command and `--device <serial>` to `expo run:android` when more than one is running.

```bash
N=1; PORT=$((5552 + 2*N)); SERIAL=emulator-$PORT
emulator -avd Pixel_7a_$N -port $PORT -no-snapshot-save -no-boot-anim > "$TEMP/emu-$N.log" 2>&1 &
adb -s $SERIAL wait-for-device
until [ "$(adb -s $SERIAL shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
```

Verified on the earlier single device: `sys.boot_completed` → `1`, ABI `x86_64`, Android 17. One API (section 3) serves every emulator.

## 3. Start the API

```bash
cd api
npm install
[ -f .dev.vars ] || cp .dev.vars.example .dev.vars
npm run db:migrate:local
nohup npx wrangler dev --port 8787 --ip 0.0.0.0 > "$TEMP/wrangler.log" 2>&1 &
```

Verified: migrations `0001_init.sql` and `0002_edit_token_index.sql` applied. `wrangler.log` reports `Ready on http://0.0.0.0:8787`. From the host:

```bash
curl -s http://127.0.0.1:8787/api/lists/nope
# {"error":{"code":"not_found","message":"List not found"}}
```

From the emulator, `10.0.2.2:8787` accepts TCP connections (`adb shell toybox nc -w 3 10.0.2.2 8787`, exit 0).

`.dev.vars` is git-ignored. Its `IP_HASH_SECRET` is a local-only value.

## 4. App tests and typecheck

```bash
cd app
npm install
npm test          # Verified: 6 suites, 120 tests passed
npx tsc --noEmit  # Verified: exit 0
```

## 5. Build and install (release, works)

Verified 2026-11-28: release APK builds (JS bundled, no Metro needed), installs on `emulator-5554`, and the app loads data from the API.

1. **Copy, not subst.** Gradle resolves `subst` drives to the real spaced path and CMake breaks. Copy `app/` (excluding generated `android/`) to a path without spaces under the Desktop, e.g. `$USERPROFILE/Desktop/wishslip-build/pr26/app`. Never under `C:\` directly. With CMake 3.31.6 and ninja 1.12.1 (next step) the extra path length is fine.
2. **CMake 3.31.6 + ninja 1.12.1 in the SDK.** The bundled CMake 3.22.1 (ninja 1.10.2) fails on paths over 260 characters; ninja 1.12.1 is long-path aware. Install to `%LOCALAPPDATA%\Android\Sdk\cmake\3.31.6`: the Kitware CMake 3.31.6 Windows zip, with `ninja.exe` 1.12.1 from ninja-build copied into its `bin`. Leave `cmake\3.22.1` alone.
3. **Pin CMake for AGP.** `~/.gradle/init.d/wishslip-cmake.gradle` sets `externalNativeBuild.cmake.version = '3.31.6'` on every project with `android`. Delete it to revert.
4. **API URL, from `.env.local`.** Get the host LAN IP, don't hard-code it:

   ```bash
   LAN_IP=$(powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi').IPAddress" | tr -d '\r')
   BUILD="$USERPROFILE/Desktop/wishslip-build/pr26"
   printf 'EXPO_PUBLIC_API_URL=http://%s:8787\n' "$LAN_IP" > "$BUILD/app/.env.local"
   ```

   Metro/Expo bakes this at bundle time. A process env var beats `.env.local`, so do not set `EXPO_PUBLIC_API_URL` in the build shell. `.env*.local` is git-ignored.
5. **Cleartext override (copy only, never committed).** Release builds block cleartext HTTP to the LAN IP. `android/` is git-ignored and generated. In the copy's `android/app/src/main/AndroidManifest.xml`, add `android:usesCleartextTraffic="true"` to `<application>`. Without it, the app shows "Could not reach Wishslip". Re-apply after any prebuild.
6. **Build and install** (run from the copy; Expo starts Metro afterward, stop it):

   ```bash
   cd "$BUILD/app"
   CI=1 npx expo run:android --device "$SERIAL" --variant release
   ```

   Release signs with the debug keystore (template default). Measured: first release build 6m 22s, rebuild after manifest edit 59s.
7. Launch: `adb shell am start -n app.wishslip/.MainActivity`. Check the foreground activity with `adb shell dumpsys activity activities | grep topResumedActivity`; if it shows `NexusLauncherActivity`, the app is in the background and taps go to the launcher.

Known, unresolved (release, verified):

- After "Theme: Birthday" on New list, one run was reported at home. Issue #95 (the same kind of report, after Create list) was a false reading from the old check; the app was on screen.
- Debug builds re-download the bundle in a loop (dev client, Metro watching the build copy). Use release for verification to avoid it.

Product findings (baseline flow):

- Paste `https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html` into Link, then "Fill in details": Title and Site icon fill. Price stays empty: books.toscrape has no price meta or JSON-LD, which the unfurl contract reads (expected, not a bug). Picture stays "No picture": the page has no `og:image`.
- "Most wanted" is a No / Yes, star it toggle in the form; the Add button is at the bottom of the sheet, so scroll down.


## Verified flow (release build, 2026-11-28)

Screenshots are in the scratchpad (not the repo): home `l-01-home.png`, list `l-02-list.png`, add-wish sheet `l-03-addwish.png`, new list `l-04-newlist.png`, settings `l-05-settings.png`, dark mode `d-01-settings-night.png`, `d-02-home-night.png`, `d-03-list-night.png`.

- Occasion list: New list → Kind "Occasion list" → Occasion "Birthday" → Theme "Birthday" (Create list turns gold) → Title input → type → hide keyboard (`KEYCODE_BACK`) → Create list. Result: list created, `POST /api/lists 201`. Tapping Create list while the keyboard is open hits the keyboard; hide it first.
- One run returned from the form to home after tapping the Title label at (540,1070) following the Theme tap. Reproduced once; a second run with the same steps stayed on the form. Not diagnosed.
- Settings (Home, 3-line button, Settings): first name, themes (Hanukkah, Eid, Diwali toggles), edit links per list, Privacy Policy, Terms of Service. Back is off screen after scrolling; use Android back or scroll up.
- Dark mode: `adb shell cmd uimode night yes` changes home, list and settings; `adb shell cmd uimode night no` restores light.
- Label check (uiautomator dump, clickable="true" with no text and no content-desc): 0 unlabeled nodes on home, list, add-wish sheet, new list, settings. One node reads `content-desc=" icon"` on the add-wish sheet; it has a label but it is a blank-named icon.

Check command (after `adb shell uiautomator dump /sdcard/ui.xml` and pull):

```bash
grep -o '<node[^>]*clickable="true"[^>]*>' ui.xml | grep -v 'content-desc="[^"]\+"' | grep -v 'text="[^"]\+"'
```


## 6. Drive the app with adb

Blocked until the build succeeds. Intended commands:

```bash
adb shell uiautomator dump /sdcard/ui.xml && adb pull /sdcard/ui.xml "$TEMP/ui.xml"   # Verified on the launcher
adb shell input tap X Y          # X Y from bounds="[x1,y1][x2,y2]" centre; not yet run on the app
adb shell input text 'text'     # spaces must be %s; not yet run on the app
adb shell input keyevent KEYCODE_BACK
adb exec-out screencap -p > "$TEMP/step.png"   # Verified: writes a PNG
```

## 7. Label check

Parse the dump for clickable nodes with neither `content-desc` nor `text`. Verified command on the launcher dump: 10 clickable nodes, 5 unlabeled. Launcher nodes are not the app; the check still has to run on the app screens.

```bash
grep -o '<node[^>]*clickable="true"[^>]*>' "$TEMP/ui.xml" | grep -v 'content-desc="[^"]\+"' | grep -v 'text="[^"]\+"'
```

## 8. Dark mode

```bash
adb shell cmd uimode night yes
adb shell cmd uimode night no
```

## 9. Cleanup

```bash
adb -s "$SERIAL" emu kill   # stops that emulator (skip to leave it running)
rm -rf "$USERPROFILE/Desktop/wishslip-build/<name>"   # build copies are disposable
# stop wrangler: kill the node process for `wrangler dev` on port 8787
```

Remove `app/android/` only if you want a clean prebuild; it is generated.
