---
name: testing
description: 'Unit tests, end-to-end tests and verifying that a change works. Use when writing, reviewing or fixing tests, fixing a bug, setting up E2E, or dealing with flaky tests, mocks, snapshots, coverage, or a test changed to pass.'
---

# Testing

Two layers, each used where it is strong. **Unit tests**, written from the spec against a module's public seam, pin the logic (rules, calculations, state transitions, parsing, boundaries) and run in CI on every push. **E2E flows** drive the real product along the path its user or caller takes (real auth, real local data stores, real HTTP, through a browser, simulator or the actual binary, on a hermetic local stack), run locally before every push, and leave an artifact a person can inspect or diff. Where failures are dangerous (authorization, money, concurrency, parsers, incident regressions) the unit layer goes deeper: a failure list written before the code, then property, fuzz or concurrency tests. The reason is evidence from agent work: unit tests and curl passed while features were broken end to end until the agent drove a browser like a user (Anthropic, "Effective harnesses for long-running agents"), so unit tests alone never prove a change works; and the tests an agent writes mid-task to watch the code barely move outcomes, and discouraging them saved a third to a half of the input tokens on two models (arXiv 2602.07900), so committed tests encode requirements, never observations. Neighbours: pipeline tiers, flaky-test quarantine and the dead-code, duplication and strict-type gates in `ci-cd` → `references/ci-pipelines.md`; races in `concurrency`; LLM feature evals in `llmops-eval`; production smoke and synthetic checks in `post-deploy-verify` and `monitoring-alerting`; Qt specifics in `desktop-app`.

## Where to read
| Working on | Read |
|---|---|
| Which journeys to test, what each must check, proving that a journey can fail, checks that always pass, repairing a journey | `references/journeys.md` |
| Which driver and artifact per surface: web, Android/Kotlin, iOS, Capacitor, Qt/PySide, Electron, Tauri, API, CLI, golden/approval, visual, data pipelines, third-party edges, contracts | `references/e2e-surfaces.md` |
| Making E2E deterministic and fast: local auth, seeded stores and reset, clock, network blocking, record/replay, parallel-safe data, time budget | `references/hermetic-stack.md` |
| How an agent verifies its own work: probe and transcript, evidence in the handoff, explore once and replay, healer and evaluator review, protected test surfaces | `references/agent-verification.md` |
| Failure lists, property-based, fuzzing, mutation testing, concurrency tests, fakes vs mocks, incident regressions, per language | `references/isolated-tests.md` |
| Test smells and the "make it green" moves agents make | `references/test-smells.md` |
| Step-by-step: verify a UI change, first E2E flow, fix a bug, failure-list tests, record a third party, goldens, flaky E2E, testing gates, suite budget | `references/playbooks.md` |

## Intake
1. Which surface does the change reach (web, mobile, desktop, API, CLI, pipeline, LLM feature), and which user or caller flow passes through it?
2. Does a hermetic stack exist: local auth, seeded stores with reset, controlled clock, third parties blocked or replayed? One command to start it?
3. Which existing tests cover the touched code, and do they pass before the change?
4. Where do the acceptance criteria come from: a spec, an issue, a failure list the owner approved? If nowhere, derive a behaviour list from the request and raise only the items that are product choices.
5. Is any part one of the isolated-test cases: authorization or tenant boundary, money or unit maths, concurrency, a parser or decoder, an incident regression?
6. What artifact will prove the run, and where does CI keep it?

## Decision points and defaults
| Decision | Default | Switch when |
|---|---|---|
| Layer for a behaviour change | both: unit tests for its logic (CI, every push) and the affected E2E flow on the local stack (before push) | pure wiring with no logic of its own: E2E only; logic with no user-visible flow (a library, a parser): unit only |
| Depth of unit testing | example tests from the spec for every module with logic; a failure list plus property, fuzz or concurrency tests for authorization and tenant boundaries, money and unit maths, concurrency, parsers and decoders, incident regressions | glue, framework configuration, one-line delegation: no unit test, the E2E flow covers it |
| Bug fix | regression test at the cheapest layer that reproduces the reported failure, seen failing first | only E2E reproduces it: the regression is an E2E test |
| Expected values | from the spec, a hand calculation or an independent reference | never from running the code under test |
| Third-party service | local emulator, or recorded replay with recording off in CI | the provider has no sandbox and no emulator: contract test plus a scheduled live check |
| Several deployables | E2E inside one deployable, consumer-driven contract tests between them | a single flow crosses teams and no contract exists yet: one cross-service smoke test until it does |
| Collaborator in an isolated test | the real object, then a fake honouring the contract | a boundary you do not own and cannot run locally: a spec-checked mock |
| Visual check | aria or DOM-structure snapshot | layout itself is the requirement: pixel diff in a pinned container |
| Artifact | report plus committed goldens or transcripts every run; trace, video, screenshots on failure | the user asks for the full trace, or a flake is being chased |
| Mid-task observation | scratch probe (REPL, scratch script, curl, browser) with its transcript | the probe found a bug or pins a requirement: then it becomes a real test |

Full traces on every passing run are slow; Playwright's docs call trace mode `on` "performance heavy" and recommend `on-first-retry` or `retain-on-failure`. A cheap artifact every run still says what was checked.

## Gates
- **Evidence in the handoff:** a "works" or "tests pass" claim names the flow driven, the command run, the executed test count and the artifact path. Without it Claude has only "looks done".
- **Criteria from outside the code:** assertions trace to a spec line or a failure-list line written before the code. Model-written oracles tend to encode current behaviour, bugs included (arXiv 2410.21136): read the code for context, and take expected values from elsewhere. A generated test that fails is a finding, never dropped.
- **Seen failing:** a new test is run against the old code, or with the fix reverted, and fails for the stated reason. A test never seen failing may assert nothing.
- **Journeys can fail:** each required journey has gone red with the save, the list and the permission check broken one at a time, and CI fails when a listed journey did not run (`references/journeys.md`).
- **Bug fix:** every fix carries a regression test that fails on the old code. A bug fixed without one is scheduled to return.
- **Test surfaces are protected:** a change that edits, skips, deletes, loosens or regenerates tests, snapshots, goldens, test config, auth setup or reset scripts says so in the PR with the reason. Agents edit tests to pass when tests and spec conflict (ImpossibleBench, arXiv 2510.20270).
- **No throwaway tests in the suite:** probes stay in scratch and the transcript. Committed tests guard a requirement.
- **The suite actually runs:** CI asserts the executed count above a floor and fails on zero; green with nothing executed is the commonest false pass.
- **Artifact every run:** report and goldens on pass, trace and logs on failure, uploaded from CI and secret-free.
- **Hermetic:** the suite passes with outbound network blocked, in shuffled order and with N workers.
- **Mutation on the diff:** surviving mutants in changed auth, money or parser code are killed or explained; coverage percentage is a diagnostic, never a target.
- **Unit tests in CI on every push:** each change's logic gets unit tests at its public seam, and CI runs the whole unit suite on every push. Smart means: behaviour rather than implementation, expected values from the spec, real objects or fakes over mocks, one behaviour per test, fast and deterministic, and still green after a refactor that keeps behaviour (`references/isolated-tests.md`).
- **E2E before push:** the E2E flows a change touches run locally on the hermetic stack before `git push`, through a pre-push hook and by the agent itself, and the PR names the run and its artifact. Keep that set to the affected flows and a few minutes, so nobody learns to skip it; the full E2E suite runs on the merge to `main` as the backstop for skipped runs, never nightly by default (`ci-cd` → `references/ci-pipelines.md`, What this project needs). `--no-verify` is the user's call, never the agent's.

## Limits of the stance
The stance stays; these say when another tool is better.
- Google's "Just say no to more end-to-end tests" (2015) argues E2E feedback is slow and hard to localise, and Google's data shows flakiness rising with test size, with browser and emulator tests among the worst (Listfield, "Where do our flaky tests come from?", 2017). E2E as the pre-push check holds only with the hermetic rules, auto-waiting and same-day quarantine; when a failure needs many states (date maths, parsers, permissions matrices), a fast isolated test explores more cases per second than any browser.
- Bug-reproduction tests and running the existing relevant tests raised issue-resolution rates in agent studies (arXiv 2510.18270; TDAD, arXiv 2603.17973). What does not help is volume of fresh unit tests written to watch the code.

## Top pitfalls
1. Asserting what was built instead of what was specified; expected values pasted from a run.
2. An E2E test that checks a heading exists and passes on a broken page.
3. CSS or XPath locators and fixed sleeps in E2E tests.
4. Mocks where a fake, local emulator or real store exists; mocking the unit under test.
5. Bulk-accepted snapshot or golden updates in a behaviour commit.
6. A healer or agent skipping, deleting or loosening a failing test to finish the task.
7. Live third-party calls, real clocks and shared rows: the suite fails offline, near midnight or in parallel.
8. Logging in through the UI in every test.
9. Tests committed only to observe behaviour, full of prints and not-null checks.
10. Two modules generated separately, each green, disagreeing on a convention at the handoff (Osmani ch8).

## Review output
For each change: the flow driven, on which stack, the command and executed count, the artifact path. Then the unit tests added, each with the spec or failure-list line it covers and whether it was seen failing. Then test-surface changes (edits, skips, snapshot updates) with their reasons, gate results with output, and what was not verified.
