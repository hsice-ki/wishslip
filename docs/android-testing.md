# Android emulator testing

Status: API, emulator, unit tests and typecheck verified. The debug build does **not** yet complete on Windows (see [Known blocker](#known-blocker)), so the app cannot be installed or driven yet.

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

Target command:

```bash
cd app
EXPO_PUBLIC_API_URL=http://10.0.2.2:8787 npx expo run:android --device emulator-5554 --variant debug
```

Notes:

- `expo run:android` rewrites `app/package.json` scripts (`android` → `expo run:android`, `ios` → `expo run:ios`) and creates `app/android/`. Revert the scripts with `git checkout -- app/package.json` before committing. `app/android/` is git-ignored.
- Cleartext HTTP to `10.0.2.2` was not reached, so no manifest change was needed or made. The debug build type normally allows cleartext; confirm once the install works.
- The first build downloads Gradle 9.4.1 and the NDK 27.1.12297006. On this machine it took about 13 min before failing.

## Known blocker

`expo run:android` fails at `:app:buildCMakeDebug[x86_64]` (ninja, CMake 3.22.1 from the SDK):

```
ninja: error: Stat(...RNGestureHandlerDetectorShadowNode.cpp.o): Filename longer than 260 characters
```

Two Windows problems stack up:

1. The repo lives under `...\birthday christmas list app\...`. Spaces break the CMake object paths (`mkdir(...birthday_christmas_list_app...)`). Building from a `subst` drive does not help, because Gradle resolves the real path.
2. Building from a copy at `C:\wb\app` (no spaces) gets past that, but the ninja object path is still 307 characters. Windows `MAX_PATH` (260) applies to this ninja build, and `LongPathsEnabled=1` in the registry does not change it for ninja.

Not yet tried: a newer CMake/ninja in the SDK (`sdkmanager "cmake;3.31.6"`) plus pointing the native modules at it; building on WSL or a Linux/macOS machine.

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
