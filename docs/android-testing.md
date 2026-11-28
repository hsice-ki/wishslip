# Android emulator testing

Status: emulator, API, unit tests and typecheck verified. Debug build installs (see section 5). The app does not load data yet: "Could not reach Wishslip" (open issue in section 5), so screenshots of the real flow are not done.

Paths below use the Windows layout this was verified on. Git Bash syntax unless noted.

## 1. Environment

```bash
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
export JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$JAVA_HOME/bin:$PATH"
export MSYS_NO_PATHCONV=1   # Git Bash: stops /sdcard from being rewritten to C:/Program Files/Git/...
```

Verified: `adb version` → `Android Debug Bridge version 1.0.41`; `emulator -list-avds` → `Pixel_7a_-_Orca`.

## 2. Start the emulator

```bash
emulator -avd Pixel_7a_-_Orca -no-snapshot-save -no-boot-anim > "$TEMP/emu.log" 2>&1 &
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 3; done
```

Verified: `adb devices` → `emulator-5554 device`; `sys.boot_completed` → `1`. The emulator ABI is `x86_64`, Android 17.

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

## 5. Build and install (debug)

Works (verified 2026-11-28): debug APK builds and installs on `emulator-5554`; warm build `BUILD SUCCESSFUL in 1m 3s`; package `app.wishslip` installed.

Required setup on this Windows machine:

1. **Copy, not subst.** Gradle resolves `subst` drives to the real spaced path and CMake breaks. Copy `app/` (excluding generated `android/`) to a short path, e.g. `C:\wb\app`. The `W:` subst attempt failed with "different roots".
2. **CMake 3.31.6 + ninja 1.12.1 in the SDK.** The bundled CMake 3.22.1 (ninja 1.10.2) fails on paths over 260 characters; ninja 1.12.1 is long-path aware. Install to `%LOCALAPPDATA%\Android\Sdk\cmake\3.31.6`: the Kitware CMake 3.31.6 Windows zip, with `ninja.exe` 1.12.1 from ninja-build copied into its `bin`. Leave `cmake\3.22.1` alone.
3. **Pin CMake for AGP.** `~/.gradle/init.d/wishslip-cmake.gradle` sets `externalNativeBuild.cmake.version = '3.31.6'` on every project with `android`. Delete it to revert.
4. Build from the copy:

```bash
cd /c/wb/app
EXPO_PUBLIC_API_URL=http://10.0.2.2:8787 CI=1 npx expo run:android --device emulator-5554 --variant debug
```

`CI=1` stops Metro's file watcher. Keep the Metro that Expo starts running; the device loads the JS bundle from it.

Known, unresolved:

- The app shows "Could not reach Wishslip" (`network` ApiError). The emulator reaches `10.0.2.2:8787` with raw HTTP (`toybox nc`), but wrangler logs no request from the app. Restarting Metro with `EXPO_PUBLIC_API_URL=http://localhost:8787` plus `adb reverse tcp:8787 tcp:8787` did not fix it. Not diagnosed yet.
- `expo run:android` rewrites `app/package.json` (`android` script → `expo run:android`). Build from the copy, or run `git checkout -- app/package.json` afterward.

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
adb emu kill           # stops the emulator (skip to leave it running)
# stop wrangler: kill the node process for `wrangler dev` on port 8787
```

Remove `app/android/` only if you want a clean prebuild; it is generated.
