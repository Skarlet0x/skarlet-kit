# Mobile app (native, cross-platform, or a web view shell)

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Staged release and minimum version: `ci-cd` → `mobile-and-desktop-release.md`.

## Checklist

### Before building

- Decide what the app does that the website does not. Apple rejects a repackaged website under 4.2, and a web view shell needs real app functions, not only push. [1]
- Choose the lowest OS version and SDK from store rules: uploads need Xcode 26 and an iOS 26 SDK (since 2026-04-28) and a deployment target of iOS 13 or later (since 2026-09-09). Google Play needs target API 36 for new apps and updates (since 2026-08-31; the extension ended 2026-11-01). [2][3]
- An existing Android app below target API 35 is hidden from new users on newer Android versions (since 2026-08-31), so an untouched app needs a yearly maintenance slot. [3]
- New personal Play account (created after 2023-11-13): 12 testers opted in for 14 days in a row before production access can be requested, then about 7 days of review. Put about a month in the plan. [4]
- Digital goods: decide on store billing before the price model. Rules on links to outside payment differ per storefront (the US is exempt from Apple's ban; elsewhere an entitlement or programme is needed). Random items must show their odds before purchase. [1][5]
- A third-party or social login as the main login needs an equal option that asks only for name and e-mail, can hide the e-mail, and collects no app use for advertising without consent (4.8). Not needed with own accounts only, nor for school, company and government logins. [1]

### While building

- Account deletion starts inside the app and really deletes; deactivation is not enough. Apple (since 2022-06-30): also guest accounts and shared content, tokens of Sign in with Apple revoked, and a notice that subscriptions keep billing. Play (enforced after 2024-05-31): also a web link that works without the app. [6][7]
- Web view shell: treat `localStorage` and IndexedDB as a cache the system may empty. Keep login, drafts and settings in native preferences or SQLite. [8]
- Test process death separately from rotation: a ViewModel survives rotation only. Save a small id in saved state, the data on disk. [9]
- Target API 36 removes three escapes: edge-to-edge can no longer be switched off, `onBackPressed` is not called, and portrait lock is ignored on screens of 600dp and wider (games excepted; the opt-out ends with target API 37). [10]
- Use the system pickers before asking for permission. Play allows photo/video, all-files, background location and exact alarm access only for core functions and with a declaration. From 2027-01-27 broad contacts access is limited too, and apps targeting API 37 must use the location button for one-time location. [11]
- Native libraries, also those inside SDKs: 16 KB page alignment. From 2027-02-01 Play blocks updates of apps targeting API 35+ without it. Check with `zipalign -c -P 16 -v 4` and run once on a 16 KB emulator. [12]
- iOS privacy manifest with approved reasons for listed APIs (since 2024-05-01). Capacitor, Cordova, Flutter, UnityFramework and Hermes are on the SDK list that must bring a manifest, and a signature when binary. [2][13]
- Personal data sent to an outside AI service is named and agreed to beforehand (Apple 5.1.2(i)). [1]

### Before launch

- Fill in Apple's privacy answers and Play's Data safety form from the network traffic, not from memory: SDKs and web views the app controls count as your collection. Play wants the form and a privacy policy even when nothing is collected. [2][14]
- Give the reviewer a working demo account, a live backend and notes on what is new; no placeholder text, and screenshots that show the app in use. [1]
- Release build tested, not the debug build: R8 breaks reflection and serialization. Keep the mapping file per release. From 2027-02-15 Play may lower visibility of apps with 10 MB or more of DEX (games 50 MB) that are under 25% shrunk, optimized or obfuscated. [15][16]
- Age laws: check whether Texas (accounts created from 2026-05-28 on Play, 2026-06-04 on Apple) and California (2027-01-01) apply, and what Brazil (January 2027) and further US states require; both stores offer an age signal, and the duty stays with the developer, also for 18+ apps. [17][18]
- Apps outside Play: developer verification applies since 2026-09-30 to installs from the listed participating stores in Brazil, Indonesia, Singapore and Thailand; direct APK installs and other stores follow with the worldwide rollout in 2027. [19]
- EU: trader status declared, or Apple removes the app from EU stores (since 2025-02-17). [2]

### Once it runs

- Alerts below Play's limits, over 28 days: user-perceived crashes 1.09% and ANRs 0.47% (each 8% on a single phone model), wake locks of 2 hours a day in 5% of sessions. Crossing them lowers visibility. [16][20]
- Memory at daily p90 over 7 days per RAM tier; from 2027-02-15 it counts for visibility (4 GB phone, apps; games may use more: 2 GB in the foreground, 1 GB in the background; bitmaps 200 MB in the background). [16]
- A calendar entry each spring for the new target API level and Xcode version, and each quarter for store policy pages.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Slow cold start (Play calls 5 s cold, 2 s warm, 1.5 s hot excessive) | Time to first frame against time to usable content; a trace of app start | Start SDKs lazily → show the first screen from local data → R8 full mode → startup and baseline profiles | A longer splash screen hides nothing: the metric runs to the first frame. Profiles must be regenerated when the flow changes | [20][21][15] |
| iOS app killed at launch or on resume, code `0x8badf00d` | CPU time in the report: low means waiting (network), high means computing | Remove synchronous network and DNS calls from the main thread → move migrations and big JSON off it → smaller first screen | The main-thread stack can show an innocent line; the time was spent earlier. Test with a bad network | [22] |
| ANR rate rises, few reproductions | Grouping by stack and phone model; lock wait, disk or binder call | Move disk and database off the main thread → shorten broadcast work → split long work | A longer timeout does not exist; hiding work behind a spinner on the same thread changes nothing | [20] |
| Push or sync arrives hours late on Android | Hold it back with `dumpsys deviceidle force-idle`: does it arrive after `unforce`? Then it is Doze | User-visible push with the payload inside → WorkManager for what can wait for the next maintenance window → idle-safe alarm (once per 9 min at most) | Asking for a battery exemption is against Play policy for most apps, chat included unless it technically cannot use Google's push | [23] |
| Silent push on iOS works in tests, not for users | Count per hour; was the app force-quit? | `content-available` only, priority 5, type background → at most 2 to 3 an hour → fetch on open as the truth | Never the only way data arrives: delivery is not guaranteed, only the newest is kept, 30 s to finish | [24] |
| Long upload or sync dies after hours | `onTimeout` or "Time limit already exhausted" in the log | User-started transfer or WorkManager → resumable chunks → `stopSelf` in `onTimeout` | `dataSync` services get 6 h per 24 h in total (target API 35+); a second service shares the same budget; it starts anew when the user opens the app | [25] |
| Users logged out or drafts gone, web view shell | Device low on storage? Data in `localStorage`? | Move to native preferences / SQLite with a one-time migration → sync drafts to the server | `navigator.storage.persist()` is a request, not a guarantee; tokens belong in the keychain or keystore | [8] |
| Form empty after switching apps | Turn on "Don't keep activities", or kill the process in the background | Save id and input in saved state → draft on disk → restore the route | Big objects in saved state make the main thread stutter; it is for small values | [9] |
| Content under the status bar, back button dead after a target update | Target API 36 on an Android 16 device | Handle insets → move to the back callback → temporary opt-out for back only | The edge-to-edge opt-out has no effect on Android 16; do not plan with it | [10] |
| Crash only on some new phones, in a `.so` file | `getconf PAGE_SIZE` returns 16384 | Update the SDK → AGP 8.5.1+ and NDK r28+ → remove hard-coded 4096 | Alignment alone is not enough when code assumes the page size; compressed libraries take more disk space | [12] |
| Out-of-memory kills, no crash in the reports | Low-memory kills in vitals; bitmap size against view size | Decode at display size → bound the image cache → release bitmaps in the background | `largeHeap` hides it and makes background kills likelier | [16] |
| Works in debug, crashes in the store build | Class or field name missing in the retraced stack | Narrow keep rule for that model class → code generation instead of reflection | A keep rule for the whole package switches the gain off, and may drop below Play's 25% | [15][16] |
| Rejected: "minimum functionality" | Is there anything a browser tab cannot do? | Offline use, native navigation, share, camera, widgets → or publish as an installable web app | Adding push alone rarely convinces; repeated identical resubmissions lengthen review | [1] |
| Critical bug in production, review pending | Is the fault in a feature that can be switched off from the server? | Server flag → halt the staged release → new build; at Apple use the bug-fix route, which is not held up by non-legal guideline issues | Stores do not roll back installed versions; a remote code update may not add or change features (2.5.2) | [1] |
| Old versions break after an API change | Requests per app version | Keep the old contract → additive fields → minimum version with a clear screen | Forced updates shut out devices that cannot install the new OS version |  |

## Sources

1. App Review Guidelines, https://developer.apple.com/app-store/review/guidelines/
2. Apple Upcoming Requirements, https://developer.apple.com/news/upcoming-requirements/
3. Target API level, https://developer.android.com/google/play/requirements/target-sdk and https://support.google.com/googleplay/android-developer/answer/11926878
4. Testing for new personal accounts, https://support.google.com/googleplay/android-developer/answer/14151465
5. Play Payments policy, https://support.google.com/googleplay/android-developer/answer/9858738
6. Offering account deletion, https://developer.apple.com/support/offering-account-deletion-in-your-app/
7. Play account deletion, https://support.google.com/googleplay/android-developer/answer/13327111
8. Capacitor storage guide, https://capacitorjs.com/docs/guides/storage
9. Saving UI states, https://developer.android.com/topic/libraries/architecture/saving-states
10. Android 16 behaviour changes, https://developer.android.com/about/versions/16/behavior-changes-16
11. Permissions and sensitive APIs, https://support.google.com/googleplay/android-developer/answer/16558241
12. 16 KB page sizes, https://developer.android.com/guide/practices/page-sizes
13. Third-party SDK requirements, https://developer.apple.com/support/third-party-SDK-requirements/
14. Data safety form, https://support.google.com/googleplay/android-developer/answer/10787469
15. App optimization with R8, https://developer.android.com/topic/performance/app-optimization/enable-app-optimization
16. Android vitals, https://developer.android.com/topic/performance/vitals and https://support.google.com/googleplay/android-developer/answer/18852573 : thresholds, memory tiers, DEX. The two pages differ on the Android version from which memory is measured (13 or 16)
17. Apple age assurance, https://developer.apple.com/support/age-assurance/
18. Play age signals, https://support.google.com/googleplay/android-developer/answer/16569691 ; the Play date for Texas comes from a search summary of https://developer.android.com/google/play/age-signals (unconfirmed)
19. Android developer verification, https://developer.android.com/developer-verification
20. Vitals pages:, https://developer.android.com/google/play/vitals/launch-time , /anr , /excessive-wakelock
21. App startup time, https://developer.android.com/topic/performance/vitals/launch-time
22. Addressing watchdog terminations, https://developer.apple.com/documentation/xcode/addressing-watchdog-terminations
23. Doze and App Standby, https://developer.android.com/training/monitoring-device-state/doze-standby
24. Pushing background updates, https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app
25. Foreground service timeouts, https://developer.android.com/develop/background-work/services/fgs/timeout
