# Testing playbooks
Goal and Done-when are the contract; steps are the default route. Reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) stay in sequence.

Drivers per surface: `e2e-surfaces.md`; stack rules: `hermetic-stack.md`; agent loop: `agent-verification.md`; failure lists and tools: `isolated-tests.md`; smells: `test-smells.md`.

## 1. Verify a change works
**Goal:** evidence that the changed flow works for its user or caller, with an artifact.
**Inputs:** the change, the flow it touches, the spec or issue, the hermetic stack.
1. (order matters) Run the existing tests that cover the touched code before editing; record the result as the baseline.
2. Start the hermetic stack with its one command; confirm outbound network is blocked.
3. Drive the flow as the user would: UI through the browser or simulator, API over HTTP with a stored-state readback, CLI through the binary. Include one failure path the spec names (invalid input, non-owner, expired session).
4. Watch side channels: console errors, failed requests, server error logs, crash logs. Any unexpected one fails the run.
5. Capture the cheap artifact (report, aria snapshot, CLI transcript, golden diff) and, on failure, the trace or screenshots.
6. If the flow has no committed E2E check yet and the spec names it, add one; delete scratch probes.
**Common mistakes:** stopping at unit tests or `curl`; asserting a heading exists; reading only the asserted element while the console shows errors.
**Done when:** the handoff names the flow, the command, the executed test count, the artifact path and a clean console and network log, and lists what was not verified.

## 2. Add the first E2E flow to a repository
**Goal:** a fresh clone runs one critical journey with one command, locally and in CI.
**Inputs:** the product's most important user journey, its stores, its auth provider, its third parties.
1. Write the stack definition: containers or the vendor's local stack for every store, a local IdP or auth emulator, migrations applied as in deployment.
2. Write the seed and reset scripts: reference data once, per-test tenants with unique ids, reset by template clone or truncate.
3. Pin the clock and locale, and set each process's time zone (`hermetic-stack.md`); block third-party origins and add emulators or recordings for the ones the journey needs.
4. Add an auth setup step that logs in once per role and saves the session; keep one test of the login UI.
5. Write the journey with role locators and condition waits, asserting the outcome the spec names, including a stored-state readback.
6. Prove that it can fail: break the save, the list and the permission check one at a time (`journeys.md`), and list the journey in `e2e/journeys.md`.
7. Configure artifacts: report every run, trace and screenshots on failure, uploaded by CI.
8. Add the CI job with the executed-count floor (playbook 8) and the time budget.
**Common mistakes:** pointing E2E at a shared staging environment; UI login per test; recording mode left on; no artifact upload.
**Done when:** `git clone` plus one command runs the journey green, CI shows the executed count and keeps the report, and a deliberately broken journey fails with a readable trace.

## 3. Fix a bug
**Goal:** the bug is fixed and cannot return unnoticed.
**Inputs:** the report or incident, the reproduction steps, logs.
1. Reproduce by hand or with a scratch probe; write down input, state and the observed wrong outcome.
2. (order matters) Write the regression test at the cheapest layer that reproduces it (E2E if only E2E shows it), run it against the unfixed code, and see it fail for the reported reason, not a setup error.
3. Fix the cause. Check the same mistake elsewhere (grep the pattern) and fix those too.
4. Run the test and the existing covering tests; link the issue or incident from the test.
**Common mistakes:** writing the test after the fix and never seeing it fail; a test that fails for a different reason; fixing the symptom at the call site the report named.
**Done when:** the test failed before the fix and passes after, in CI, and sibling occurrences are fixed or listed.

## 4. Write isolated tests from a failure list
**Goal:** a boundary, money, concurrency or parser change guarded by tests derived from its failure modes.
**Inputs:** the spec, the category, the interfaces involved.
1. (order matters) List the failure modes before code: one line each, input or state → wrong observable outcome. Use the category prompts in `isolated-tests.md`.
2. Where the spec is silent, get a decision from the owner and record it on the line.
3. Write one test per line with expected values from the spec or a hand calculation; add properties where an invariant, round trip or oracle exists.
4. See each test fail against a stub or the old code, then write the code.
5. Run mutation testing on the diff; kill survivors in the listed code with new lines or explain them as equivalent.
**Common mistakes:** generating the list from the implementation; expected values from a run; mocks of the store in authorization tests.
**Done when:** every list line maps to a test, each was seen failing, and no unexplained mutant survives in the changed code.

## 5. Record a third-party edge
**Goal:** CI exercises the integration without the network and notices when the vendor changes.
**Inputs:** the vendor's sandbox credentials (set by their owner), the calls the flow makes.
1. Check for a vendor emulator first; use it if it covers the calls.
2. Record once against the sandbox (`routeFromHAR` with `update: true`, vcrpy `record_mode="once"`, Polly.js record).
3. (order matters) Scrub secrets at record time (headers, cookies, query keys, bodies); grep the recording before committing.
4. Commit the recording; set replay with recording off in CI, so an unrecorded request fails.
5. When the vendor can change without notice and somebody will read the result, add a scheduled job that re-records against the sandbox and diffs against the committed copy, opening an issue on change.
**Common mistakes:** retries in record mode overwriting the HAR; tokens committed; replay that silently falls through to the network.
**Done when:** CI passes with the network blocked, the recording contains no secrets, and the re-record job, if there is one, has run once.

## 6. Golden or approval test for CLI or pipeline output
**Goal:** output changes show up as a readable diff in review.
**Inputs:** the command or pipeline, representative inputs, the unstable fields.
1. Choose inputs that cover the documented cases, including empty and error output.
2. Canonicalise: sort rows, round floats to the domain precision, UTC timestamps, redact temp paths, ids and durations, `NO_COLOR=1`, fixed locale.
3. Commit the goldens with the test (transcripts, snapshots, expected tables).
4. Make updating explicit (`cargo insta review`, `--snapshot-update`, approve step) and keep CI from writing new goldens.
**Common mistakes:** goldens generated on one OS and compared on another; unredacted timestamps; bulk updates in a behaviour commit.
**Done when:** an intentional change produces a small readable diff and an unintentional one fails CI.

## 7. Bring a flaky E2E test back
**Goal:** the test is deterministic again and the cause class is fixed.
**Inputs:** the quarantine lane's traces and history, the test.
1. Pull traces from recent failures; classify the cause: wait, data, clock, network, animation, environment, real race in the product.
2. Fix the class, not the instance: condition waits, per-test data, pinned clock, blocked network, disabled animations, pinned image. A real race goes to `concurrency`.
3. Grep the suite for the same pattern and fix siblings.
4. Run the test 50 times in a row, in parallel with the suite, in CI.
**Common mistakes:** adding a retry or a longer timeout; deleting the test; fixing only the failing line.
**Done when:** 50 consecutive CI runs pass, the cause is recorded in the quarantine issue, and the test is back in the blocking lane.

## 8. Add the testing gates to CI
**Goal:** CI fails when tests stop running, are silenced, or stop detecting faults. Dead code, duplication and strict types are separate gates in `ci-cd` → `references/ci-pipelines.md` ("Dead code", "Duplication", "Strict types").
**Inputs:** the test commands, the report formats, the PR template.
1. Executed-count floor: parse JUnit XML or the runner's JSON totals; fail on zero executed and on a drop below the recorded floor. Know each runner's zero case: pytest exits 5 when nothing is collected; Jest and Playwright fail on no tests unless `passWithNoTests` is set; `cargo test` exits 0 with no tests; CTest needs `--no-tests=error`.
2. Test-surface check *(derived)*: a script lists, for the PR diff, deleted test functions, new skip markers, changed assertion lines, snapshot and golden changes, and edits to test config, seeds or auth setup; it fails unless the PR body has a "Test changes" section.
3. Mutation on the diff in the PR lane for the code it applies to (`cargo mutants --in-diff`, StrykerJS incremental, mutmut on changed modules); full mutation runs belong before a release.
4. Artifact upload: reports on every run, traces on failure, with a retention period.
5. Lint the specs (`eslint-plugin-playwright` rules, `no-floating-promises`).
**Common mistakes:** a global mutation-score threshold; counting tests collected instead of executed; a test-surface check that blocks without a way to state a reason.
**Done when:** a planted skip, a planted empty test directory and a planted assertion change without a note each fail CI on a throwaway PR.

## 9. Keep both layers inside their time budgets
**Goal:** the pre-push E2E run stays short enough that nobody skips it, and the CI unit suite stays inside the `ci-cd` per-push budget.
**Inputs:** per-test durations (local runs and CI history), the budget from `ci-cd`.
1. Read per-test durations for both layers; find outliers.
2. Pre-push: tag E2E flows by area and let the pre-push hook run the areas the diff touches; start the stack once and keep it warm between runs.
3. Speed up the stack before cutting tests: saved sessions, template-clone resets, no container restarts.
4. CI: run unit tests in parallel shards by duration; move a slow unit test that needs real I/O to the integration lane.
5. Run the full E2E suite on the merge to `main`; a failure is fixed or reverted before the next merge.
6. Past the size cap, retire or merge one E2E test to add one.
**Common mistakes:** a pre-push hook that runs the whole E2E suite; unit tests that start containers; raising timeouts; letting the run on `main` stay red.
**Done when:** the pre-push run for a typical change takes a few minutes, the CI unit lane sits inside its budget, and the full run on `main` is green or owned.

## 10. Review an agent-written test change
**Goal:** tests in the PR check the spec, not the implementation.
**Inputs:** the PR diff, the spec or failure list.
1. Diff the test surfaces first (playbook 8 step 2 list); read every skip, loosened assertion, regenerated snapshot and config edit against its stated reason.
2. For each new assertion, find the spec line it checks; flag values that could only have come from running the code.
3. Check doubles: no mocks of the unit under test or of stores in authorization tests; mocks created from the real signature.
4. Break the code under test (or revert the fix) and confirm the new tests fail.
5. Check the handoff evidence: flow driven, executed count, artifact path.
**Common mistakes:** reading only the product code; trusting green CI; accepting snapshot churn as noise.
**Done when:** every new assertion traces to the spec, every test-surface change has a reason, and the new tests fail on broken code.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Playbook 1 handoff has no artifact path | read the handoff | step 5 skipped → capture and attach |
| First E2E flow passes only on the author's machine | fresh clone run | undeclared stack piece → add it to the one command |
| Regression test passes on the unfixed code | revert the fix, rerun | wrong reproduction → rewrite until it fails for the reported reason |
| Flaky test "fixed" by retry | diff of the fix | symptom hidden → playbook 7 cause classes |
| Testing gates never fail | throwaway PR with a planted skip | gate not wired or not required → playbook 8 step 1-2, aggregate required check |

## Sources
Playbooks distilled from the research behind this skill (`../SKILL.md` cites studies); pytest exit codes and CTest `--no-tests` docs; Playwright, Jest and cargo test docs; mutants.rs "in-diff". Points not stated there are *(derived)*.
