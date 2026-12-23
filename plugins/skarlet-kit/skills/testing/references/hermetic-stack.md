# Hermetic stack: making E2E deterministic and fast enough to be the default

E2E by default works only when the stack it runs on is local, reset between tests, and cut off from everything the repository does not control. Google's flake data shows flakiness rising with test size (Micco 2016; Listfield 2017), so these rules carry the default. Flaky-test quarantine and pipeline tiers are in `ci-cd` → `references/ci-pipelines.md`; this file covers the stack itself.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Real dependencies, local
- Run the real stores (database, cache, queue, object storage) in containers or the vendor's local stack, from a versioned compose file or Testcontainers, started by one command that a fresh clone can run. Compose readiness, port binding and volumes: `ci-cd` → `references/containers.md`.
- Start them once per suite, not per test; reset state between tests. Restarting containers per test is the usual reason a hermetic suite is too slow to keep.
- **Reset options, fastest first** *(derived; measure on the project)*: a per-test transaction rolled back at the end (only when the app under test uses the same connection, which E2E through a server usually does not); a per-worker database cloned from a migrated, seeded template (`CREATE DATABASE … TEMPLATE …` in Postgres-style stores); `TRUNCATE … RESTART IDENTITY CASCADE` of the touched tables; a cache `FLUSHDB` per worker database index.
- Migrations run on the stack the same way they run in deployment, so the E2E run also proves the migration path.
- Authorization rules are tested against the real engine and its policies (row-level policies, grants), never a mocked store (`ci-cd` → `references/ci-pipelines.md`, test layers).

## Real auth, locally
- Run the real auth code path against a local identity provider: the platform's local stack (a hosted auth product's CLI stack, Firebase Auth emulator) or a mock OIDC server (navikt `mock-oauth2-server`, `oidc-provider-mock` for pytest).
- A mock IdP lets anyone sign in as anyone: bind it to `127.0.0.1`, never deploy it, and keep its config out of production images.
- The issuer string must match byte for byte between what the browser sees and what the backend validates; `localhost` vs a container service name is the usual mismatch. Use one hostname reachable from both.
- Log in once per role in a setup project and reuse the saved session (`storageState` in Playwright); keep one test that drives the login UI itself, including a failed login (Playwright, "Authentication"). Session files hold live tokens: keep them out of Git and artifacts.

## Data that tests own
- Each test creates its own tenant, user and records with unique ids (worker index plus a counter or a UUID), so tests run in parallel and in any order. Shared seed data is read-only reference data.
- Builders or factories fill required fields; the test names only the fields its assertion depends on (Contieri 20.10).
- Realistic shapes (names with accents, long strings, zero and negative amounts, day above 12) catch conversion bugs; never real personal data.
- Run the suite shuffled and with 1 and N workers in CI from time to time: order and worker-count dependence is hidden coupling.

## Time
- **HS-01** No fixed sleeps in tests: wait for the condition the test needs, or move the clock.
- Server side: inject a clock (a `now` parameter or a clock interface) and set it from the test through a test-only endpoint or configuration on the local stack; never sleep to wait for an expiry *(derived)*. Fake-timer libraries (time-machine, Jest/Vitest fake timers, `tokio::time::pause`, `kotlinx-coroutines-test` virtual time) suit isolated tests.
- Browser side: `page.clock.setFixedTime` pins `Date.now()` while timers still run; `page.clock.install` plus `pauseAt`, `fastForward` and `runFor` drive timer-based UI. Install before navigation (Playwright, "Clock").
- Set the time zone and locale of every process explicitly (`TZ`, `LANG`, emulator settings), and give browser, server and database *different* zones in at least one journey that saves a time. One zone everywhere makes runs repeatable and hides every conversion bug (`journeys.md`).

## Network
- **HS-02** Block every origin the repository does not run. A test that reaches the internet is not hermetic: it fails when the vendor is down and passes while the vendor's sandbox hides a change (Playwright, "Best practices": only test what you control).
- Enforce it: a route handler that aborts unknown hosts and fails the test; `pytest-socket` or an autouse fixture that patches the HTTP client so no isolated test opens a socket (Anaya ch8); a container network with no default route *(derived)*.
- Third parties: local emulator first, recorded replay second (`e2e-surfaces.md` → Third parties). Recording mode never runs in CI.

## Environment
- Pin the browser and driver versions with the test framework version; run in the framework's official container image so fonts and rendering match between local and CI.
- Fix screen size, device scale factor, locale, time zone and reduced motion for UI suites; disable animations on emulators.
- Use ephemeral ports and per-worker resources so parallel workers do not collide.

## Time budget
- Two budgets. Pre-push: the E2E flows a change touches finish in a few minutes on a developer machine, or people and agents learn to skip them; a pre-push hook (examples: lefthook, husky, pre-commit's `pre-push` stage) selects them by tag or changed path. CI per push: unit tests, static checks and build under the `ci-cd` budget of 10 minutes. The full E2E suite runs on the merge to `main` as the backstop.
- Shard by historical duration where the runner can. Playwright's `--shard` balances by test count (`fullyParallel`) or by file, so split slow files or move them to their own lane. Move slow outliers to their own lane rather than raising the timeout.
- Past a size cap, adding an E2E test retires or merges one, so the suite stays fast *(practitioner advice; set the cap from the budget)*.
- A quarantined E2E test keeps running in its non-blocking lane and keeps uploading its trace, so the flake can be diagnosed from artifacts *(derived)*.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Suite fails offline or when a vendor is down | run with outbound network blocked; network log in the trace | live third-party call → emulator, route, HAR or VCR replay |
| Failures depend on order or worker count | run shuffled, and with 1 vs N workers | shared rows or users → per-test tenant with unique ids |
| Fails near midnight, month end or DST | grep `Date.now`, `datetime.now`, `Instant::now`, `time(NULL)` in code under test | unpinned clock → injected clock server side, `page.clock` in the browser, pinned `TZ` |
| Login steps in every spec, suite slow | grep login helpers | UI login per test → setup project plus saved session; one login-UI test |
| OIDC callback fails only in containers | compare the token's `iss` with the backend config | issuer mismatch (host vs service name) → one hostname for both |
| Recorded HAR or cassette contains tokens | grep `Authorization`, `cookie`, `api_key`, `Bearer` | recording unscrubbed → filter at record time, rotate the token |
| Containers restarted per test, suite slow | fixture scope | reset by restart → start once, template clone or truncate |
| Authorization test green, policy broken in staging | is the store mocked? | mocked store → run against the real engine and policies |
| Screenshot or layout tests differ local vs CI | image and font versions | host environment → official pinned container for both |
| Port already in use in parallel runs | fixed ports in config | static ports → ephemeral ports per worker |
| Mock IdP reachable from outside the machine | bind address | `0.0.0.0` → `127.0.0.1`, never in a deployed image |

## Sources
Playwright docs: "Best practices", "Authentication", "Clock", "Mock APIs", "Test sharding". Testcontainers "Getting started"; Firebase Auth emulator docs; navikt `mock-oauth2-server`. Google Testing Blog: Micco, "Flaky tests at Google and how we mitigate them" (2016); Listfield, "Where do our flaky tests come from?" (2017). Contieri recipes 20.10, 20.12; Anaya ch8 (no-network fixture, clock injection). Points not stated there are *(derived)*.
