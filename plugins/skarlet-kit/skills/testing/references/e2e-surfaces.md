# E2E by surface: driver, artifact, traps

Which tool drives each kind of product, what each run leaves behind, and where each one flakes. Which flows to test and what each must check is in `journeys.md`; stack setup (auth, data, clock, network) in `hermetic-stack.md`; agent use of these drivers is in `agent-verification.md`. Tools are examples (D8); the rules hold for any driver.

## Across surfaces
- **Drive what the user drives.** The test enters through the same door as the user or caller (rendered UI, public HTTP route, installed binary) and asserts the outcome the spec names: state shown, row stored and read back, file written, message sent. Asserting that a heading exists passes on a broken page.
- **Find elements the way a user or screen reader does:** role and accessible name, then label or visible text, then a test id. Never CSS classes, DOM paths, `nth-child` or XPath: they couple the test to markup and are the most common agent locator. Role locators double as an accessibility check *(derived)*.
- **Wait on conditions, never on time.** Auto-waiting assertions (web), idling resources or framework sync (mobile), signal waits (Qt). A fixed sleep is a guess that fails on a slow runner and wastes time on a fast one.
- **Fail on side failures:** unexpected console errors, unhandled rejections, 4xx/5xx the flow does not expect, and crash logs fail the test even when the asserted element appears *(derived; Osmani ch8 for uncaught errors in logs)*.
- **Artifact per run:** the cheap artifact (report, JUnit XML, committed goldens or transcripts) always; the heavy one (trace, video, screenshots, device logs) on failure or on request.

## Surface table
| Surface | Default driver | Alternatives | Artifact | Main trap |
|---|---|---|---|---|
| Web app | Playwright Test | Cypress, WebdriverIO | HTML/JSON report, aria snapshots; trace.zip on failure | trace `on` for every test is slow; use `retain-on-failure` or `on-first-retry` |
| Android (Kotlin) | Compose UI test / Espresso | Maestro (black box), UI Automator for system UI | JUnit XML, screenshots, Maestro video | idling resources missing; animations on; emulator boot time |
| iOS | XCUITest | Maestro, Appium | `.xcresult` bundle | macOS runners only; simulator state between runs |
| React Native | Detox (gray box) | Maestro | Detox screenshots, video, logs | Detox is React Native only |
| Capacitor | web build in Playwright, plus a few device flows in Appium + WebdriverIO with the `WEBVIEW_*` context | Maestro | report, screenshots, Appium logs | Playwright WebKit is not WKWebView and has no native bridge |
| Qt / PySide | pytest-qt (`qtbot`) | Squish (commercial) | report, `widget.grab()` PNGs, logs | offscreen platform changes focus and timing |
| Electron | Playwright `_electron` | WebdriverIO Electron service | Playwright report, trace on failure | Playwright labels Electron support experimental |
| Tauri | WebdriverIO with `@wdio/tauri-service` | `tauri-driver` (Windows and Linux only) | WDIO report, screenshots | macOS needs the service's embedded WebDriver provider |
| HTTP API journey | test runner with a real HTTP client against the local stack | Hurl files | request/response transcript | asserting status only, not the stored state |
| CLI | trycmd / snapbox (Rust), cram (any language) | pytest + subprocess with goldens | `.toml`/`.md`/`.t` transcripts in git | paths, times, colours, locale in output |
| Golden / approval | insta, syrupy, ApprovalTests, Jest/Vitest snapshots | | `.snap` / `.approved` files in git | bulk-accepting updates |
| Visual | `toHaveScreenshot` inside a pinned container | Argos, Chromatic; Roborazzi or Paparazzi on Android | baseline and diff PNGs | fonts, OS, GPU, animations |
| Data pipeline | seeded inputs → full run → golden tables | dbt unit tests for transforms | canonical CSV/Parquet goldens, row diff | ordering, float precision, timestamps |
| Third-party edge | recorded replay (HAR, VCR cassettes) | WireMock, Polly.js, msw, vendor emulator | committed recording | secrets in recordings; drift at the vendor |
| Between deployables | consumer-driven contracts (Pact) | schema diff in CI | pact files, verification matrix | provider verification not yet published at deploy time |
| LLM feature | product flow with the model call recorded at the edge | `llmops-eval` for quality | run transcript (JSONL with tool calls) | live model in CI makes the flow nondeterministic |
| Production | `post-deploy-verify` smoke and `monitoring-alerting` synthetic checks reuse E2E specs | | per-run trace and alert | needs production-safe test data |

## Web
- User-facing locators (`getByRole`, `getByLabel`, `getByText`, `getByTestId` last) and web-first assertions (`await expect(locator).toBeVisible()`), never `expect(await locator.isVisible())`, which checks once and does not wait (Playwright, "Best practices").
- Lint the specs: `eslint-plugin-playwright` rules `no-wait-for-timeout`, `prefer-web-first-assertions`, `no-raw-locators`, `no-skipped-test`, `no-focused-test`, `missing-playwright-await`, `no-networkidle`, `no-conditional-in-test`, `no-conditional-expect`, `no-force-option`, `expect-expect`, `require-to-pass-timeout`, plus `@typescript-eslint/no-floating-promises` and `tsc --noEmit`. Agents emit CSS locators and sleeps until a rule stops them.
- `toMatchAriaSnapshot` compares the accessibility tree as YAML: a cheap structural golden that also checks roles and names, and diffs readably in review (Playwright, "Aria snapshots").
- Trace modes: `on-first-retry` (docs' CI recommendation; records nothing when retries are 0), `retain-on-failure` (without retries), `retain-on-failure-and-retries` (compares the failed and the passed attempt), `on` ("performance heavy", per the docs). Keep the HTML report on every run.
- `page.route()` for third parties: test only what you control. Log in once in a setup project and reuse `storageState` (`hermetic-stack.md`).
- Playwright Test Agents (planner, generator, healer) explore and generate specs; the healer may mark a test skipped if it judges the feature broken, so review every skip it adds (`agent-verification.md`).

## Android (Kotlin) and iOS
- **When it runs:** the affected flows on a local emulator before the push, the device suite in CI on the merge to `main`. No nightly run, and no browser tests for an app without a web version.
- **Compose:** `createAndroidComposeRule`, semantics matchers (`onNodeWithText`, `onNodeWithContentDescription`, test tags last); Compose test rules wait for idle on their own, but custom async work (coroutines on other dispatchers, network) needs an `IdlingResource` or an injected test dispatcher.
- **Espresso:** idling resources suit small UI tests; in larger flows wait for the condition itself (`waitUntil…`), because tracking every background task gets out of hand (Android docs, "Test stability"). `Thread.sleep` in instrumented tests is the usual flake.
- **Emulators in CI:** disable animations (`adb shell settings put global window_animation_scale 0`, same for `transition_animation_scale` and `animator_duration_scale`), fix locale and time zone, use Gradle Managed Devices or a cached system image so boot time does not dominate *(derived)*.
- **Maestro** drives the UI hierarchy from YAML flows with no app instrumentation; good for black-box journeys across native and WebView screens. Vendor flake-rate comparisons (Maestro vs Detox) are not independent.
- **Visual on Android:** Roborazzi (Robolectric) or Paparazzi (layoutlib) render screens on the JVM without a device; fast enough for the PR lane.
- **iOS:** XCUITest with accessibility identifiers; `xcrun xcresulttool` extracts screenshots and logs from the `.xcresult` bundle for upload; reset the simulator (`xcrun simctl erase`) between suites.

## Capacitor
- Run the web build in Playwright for the bulk of flows (fast, same locators), and keep a small device set in Appium + WebdriverIO that switches to the `WEBVIEW_*` context for plugins, deep links, permissions and the native bridge (Ionic, "E2E testing"). Detox does not drive Capacitor WebViews.
- Playwright WebKit approximates Safari, not WKWebView inside the app; anything touching the bridge or native plugins needs a device or simulator run.

## Desktop
- **Qt / PySide:** `qtbot.addWidget`, `qtbot.waitSignal`, `qtbot.waitUntil`; `QT_QPA_PLATFORM=offscreen` on headless CI changes focus and window activation, so tests that depend on focus use `waitUntil` rather than assuming it; fix `QT_SCALE_FACTOR=1` and bundle the fonts for screenshot stability (pytest-qt, "Troubleshooting"; `desktop-app` → `references/qt-patterns.md`). Artifacts: `widget.grab().save(path)` at key states.
- **Electron:** `_electron.launch()` gives a Playwright `Page` per window and access to the main process via `electronApp.evaluate`. Playwright's docs call Electron support experimental; WebdriverIO's Electron service is the alternative the Electron docs list (Playwright, "Electron"; Electron, "Automated testing").
- **Tauri:** WebdriverIO with `@wdio/tauri-service`; plain `tauri-driver` supports only Windows and Linux because macOS has no WKWebView driver, and the service's embedded WebDriver provider covers macOS (Tauri v2, "WebDriver").

## API and CLI
- **API journeys:** start the real server on the local stack, call it over HTTP with a real client, then read the stored state back through the API or the store; assert status, body and side effects. For each authorization rule, call as the owner and as a non-owner; agents omit authorization unless it is named (Osmani ch8). Schema-driven property testing (Schemathesis) fuzzes an OpenAPI surface for 5xx and schema violations.
- **CLI:** transcript tests record command, stdout, stderr and exit code in a file under version control; trycmd runs many case files, snapbox handles one-off and filesystem output, cram `.t` files work for any language (docs.rs trycmd, snapbox; cram docs). Normalise before comparing: temp paths, timestamps, durations, colours (`NO_COLOR=1`), locale, line endings.

## Golden, approval and visual
- A golden is a reviewed expectation, so an update is a behaviour change: review each diff and say in the commit why the new output is right. Böckeler's "approved scenarios" (frozen, human-approved expectations that need re-approval to change) are this pattern applied to agent work.
- Keep the update step explicit: `cargo insta review` (insta does not write pending snapshots when it detects CI), `pytest --snapshot-update` (syrupy), received/approved files (ApprovalTests); Jest `--ci` fails on a missing snapshot instead of writing it.
- Redact unstable fields at write time (insta redactions, custom serialisers): ids, timestamps, absolute paths.
- **Visual:** generate and compare baselines in the same pinned container image (Playwright names baselines per platform); wait for `document.fonts.ready`, disable animations, mask dynamic regions. Raising the pixel tolerance hides noise without fixing it.

## Data pipelines
- Unit-test transforms with fixed input rows and expected output rows (dbt 1.8+ `unit_tests` with `given`/`expect`); test the chain by running the whole pipeline on a seeded input set and comparing to golden output tables.
- Canonicalise goldens: sort rows by a key, fix float precision, UTC timestamps, stable column order *(derived)*.
- Refactor equivalence: compare old and new outputs value by value (`EXCEPT` in both directions plus row counts per key) *(derived)*. Datafold's open-source `data-diff` was archived on 17 May 2024; do not adopt it new. Validation rules and reconciliation are in `data-quality`.

## Third parties and other services
- Replay recorded traffic in CI with recording off, so an unrecorded request fails instead of reaching the network: Playwright `routeFromHAR` (record with `update: true`; set `serviceWorkers: 'block'`; retries in record mode overwrite the HAR), vcrpy `record_mode="none"`, Polly.js, msw handlers (Playwright, "Mock APIs"; vcrpy docs). Scrub `Authorization`, cookies and keys at record time, and re-record on a schedule so vendor drift shows up as a diff *(derived)*.
- Prefer the vendor's local emulator where one exists (auth, storage, queues); recordings cannot cover stateful sequences well.
- Between deployables, consumer-driven contracts replace cross-service E2E: the consumer test generates the contract, the provider verifies it in its CI, and `can-i-deploy` gates release, with `--retry-while-unknown` for verification still in flight (Pact docs). Max-payload round-trip contracts are in `architecture-review` → `references/playbooks.md`. E2E stays inside one deployable *(derived)*.
- Modules generated separately can each pass while disagreeing on a convention at the handoff (date format, units, timezone, null vs empty); one E2E or integration pass over the real handoff with an asymmetric sample (day above 12, non-ASCII, negative, zero) finds it (Osmani ch8).

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Test passes on a visibly broken page | read the assertions | existence-only check → assert the outcome the spec names (state, stored row read back) |
| `waitForTimeout`, `sleep`, `Thread.sleep` in tests | grep; `no-wait-for-timeout` lint | timing guess → web-first assertion, idling resource, `qtbot.waitUntil` |
| Locators with `.class`, `nth-child`, XPath | grep; `no-raw-locators` lint | markup-coupled → role and accessible name |
| `expect(await x.isVisible())` | grep | one-shot check → `await expect(x).toBeVisible()` |
| Flow green while console shows errors or 5xx | trace console and network tabs | side failures unasserted → fail on unexpected console errors and responses |
| CI keeps no trace for a failed E2E | Playwright `trace` setting, upload step | trace off or not uploaded → `retain-on-failure` plus artifact upload on failure |
| Capacitor tested only in Playwright | test config | WebKit is not WKWebView → add device flows via Appium or Maestro |
| Tauri E2E skipped on macOS | CI matrix | `tauri-driver` lacks macOS → `@wdio/tauri-service` embedded provider |
| Qt test flaky only in CI | `QT_QPA_PLATFORM`, waits | offscreen focus and timing → `waitUntil`/`waitSignal` |
| Android instrumented test flaky | animation settings, `Thread.sleep`, idling resources | animations on or untracked async → disable animations, register idling resources |
| Visual diffs differ per machine | where baselines were generated | host-rendered baselines → generate and compare in one pinned container |
| CLI golden fails on another machine | diff the transcript | unnormalised paths, times, colours → normalise before compare |
| Cross-service E2E fails weekly for unrelated reasons | which service failed | E2E across deployables → contract tests, E2E inside one deployable |
| Two modules green alone, wrong together | E2E over the handoff with an asymmetric sample | convention mismatch → shared type or contract test |

## Sources
Playwright docs: "Best practices", "Trace viewer", "Aria snapshots", "Mock APIs", "Authentication", "Test agents", "Electron" (experimental). `eslint-plugin-playwright` README. Electron, "Automated testing"; Tauri v2, "WebDriver"; pytest-qt, "Troubleshooting"; Ionic, "E2E testing"; Maestro, "Detox vs Maestro" (vendor). docs.rs trycmd and snapbox; cram docs; insta, syrupy, ApprovalTests docs; dbt "Unit tests"; vcrpy usage; Pact "Pact Nirvana" step 6; `datafold/data-diff` repository (archived 2024-05-17). Böckeler, "TDD in the agent loop" (martinfowler.com). Osmani ch8 (handoff mismatch, non-owner paths, uncaught errors). Points not stated there are *(derived)*.
