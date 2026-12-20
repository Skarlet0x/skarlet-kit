# Ship gate — Android

## Signing and release
- Release build signed with the upload key, and that keystore is backed up somewhere you could recover from a lost laptop. A lost upload key is recoverable through Play support; a lost signing key without Play App Signing is not.
- Keystore and passwords are not in the repo. Check `git log --all --full-history -- '*.keystore' '*.jks'`.
- `versionCode` incremented. Play rejects a duplicate, usually after the slow upload.
- `minifyEnabled` and `shrinkResources` on for release, and the app actually tested in that build — ProGuard/R8 breaks reflection-based code, and only in release.
- R8 optimises: no `proguard-android.txt` (it turns optimisation off) and no leftover full-mode opt-out. A Baseline Profile ships with the release when cold start or scrolling matters (`performance` → `references/compiled-hot-paths.md`).
- Mapping file retained for this version, or crash reports arrive unreadable.

## Permissions and privacy
- Every permission in the manifest is one you can justify in the store listing. Remove what a library pulled in transitively and you do not use.
- Data safety form matches what the app actually transmits.
- No PII in logcat on release builds.

## Runtime
- Tested on the lowest API level you claim to support, not only the newest emulator.
- Survives configuration change and process death — rotate the screen, then enable "Don't keep activities" and walk the main flow.
- Behaves offline and on a slow connection.
- Back navigation is predictable from every screen.
- Battery and background work respect Doze; a foreground service needs a justified type.

## Store
- Screenshots current for this version.
- Native libraries, including those inside plugins and SDKs, support 16 KB memory pages (`zipalign -c -P 16 -v 4`). Play blocks updates to apps targeting API 35 or higher without it from 1 February 2027 (details: `performance` → `references/compiled-hot-paths.md`).
- Target API level meets the current Play requirement — this deadline moves annually and blocks updates when missed.
