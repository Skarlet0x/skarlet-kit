---
name: testing
description: Testing and verification: driving the real product end to end, isolated tests where E2E cannot reach, and keeping agent-written tests honest. Use when writing, reviewing or fixing tests; verifying a change works; fixing a bug; setting up E2E for web, mobile, desktop, API, CLI or data pipelines; flaky tests; snapshot, golden or approval files; mocks and fakes; property-based, fuzz or mutation testing; coverage; or a test changed to turn CI green.
---

# Testing

Verify a change by driving the real product along the flow its user or caller takes: real auth, real local data stores, real HTTP, through a browser, simulator or the actual binary, on a hermetic local stack. Every run leaves an artifact a person can inspect or diff. Isolated tests are for the failures E2E cannot reach reliably, and they are written before the code from a list of the ways it can fail. The reason is evidence from agent work: unit tests and curl passed while features were broken end to end until the agent drove a browser like a user (Anthropic, "Effective harnesses for long-running agents"), and the volume of tests an agent writes mid-task barely moves outcomes while costing up to half the input tokens (arXiv 2602.07900). Neighbours: pipeline tiers, flaky-test quarantine and the dead-code, duplication and strict-type gates in `ci-cd` → `references/ci-pipelines.md`; races in `concurrency`; LLM feature evals in `llmops-eval`; production smoke and synthetic checks in `post-deploy-verify` and `monitoring-alerting`; Qt specifics in `desktop-app`.

## Where to read
| Working on | Read |
|---|---|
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
4. Where do the acceptance criteria come from: a spec, an issue, a failure list the owner approved? If nowhere, ask before writing assertions.
5. Is any part one of the isolated-test cases: authorization or tenant boundary, money or unit maths, concurrency, a parser or decoder, an incident regression?
6. What artifact will prove the run, and where does CI keep it?

## Decision points and defaults
| Decision | Default | Switch when |
|---|---|---|
| Layer for a behaviour change | E2E flow through the real product on the local stack | the failure is one of the isolated cases below, or E2E cannot make it happen on demand |
| Isolated test | only for authorization and tenant boundaries, money and unit maths, concurrency, parsers and decoders, incident regressions | E2E reaches the failure reliably and fast: then one E2E check is enough |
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
- **Criteria from outside the code:** assertions trace to a spec line or a failure-list line written before the code. Model-written oracles tend to encode current behaviour, bugs included (arXiv 2410.21136).
- **Seen failing:** a new test is run against the old code, or with the fix reverted, and fails for the stated reason. A test never seen failing may assert nothing.
- **Bug fix:** every fix carries a regression test that fails on the old code. A bug fixed without one is scheduled to return.
- **Test surfaces are protected:** a change that edits, skips, deletes, loosens or regenerates tests, snapshots, goldens, test config, auth setup or reset scripts says so in the PR with the reason. Agents edit tests to pass when tests and spec conflict (ImpossibleBench, arXiv 2510.20270).
- **No throwaway tests in the suite:** probes stay in scratch and the transcript. Committed tests guard a requirement.
- **The suite actually runs:** CI asserts the executed count above a floor and fails on zero; green with nothing executed is the commonest false pass.
- **Artifact every run:** report and goldens on pass, trace and logs on failure, uploaded from CI and secret-free.
- **Hermetic:** the suite passes with outbound network blocked, in shuffled order and with N workers.
- **Mutation on the diff:** surviving mutants in changed auth, money or parser code are killed or explained; coverage percentage is a diagnostic, never a target.
- **Budget:** the PR-lane E2E set stays inside the `ci-cd` time budget by sharding and tagging, not by dropping E2E from the PR path.

## Limits of the stance
The stance stays; these say when another tool is better.
- Google's "Just say no to more end-to-end tests" (2015) argues E2E feedback is slow and hard to localise, and Google's data shows flakiness rising with test size, with browser and emulator tests among the worst (Listfield, "Where do our flaky tests come from?", 2017). E2E by default holds only with the hermetic rules, auto-waiting and same-day quarantine; when a failure needs many states (date maths, parsers, permissions matrices), a fast isolated test explores more cases per second than any browser.
- Bug-reproduction tests and running the existing relevant tests raised issue-resolution rates in agent studies (arXiv 2510.18270; TDAD, arXiv 2603.17973). What does not help is volume of fresh unit tests written to watch the code.

## Top pitfalls
1. Asserting what was built instead of what was specified; expected values pasted from a run.
2. An E2E test that checks a heading exists and passes on a broken page.
3. CSS or XPath locators and fixed sleeps, the two main sources of agent-written E2E flake.
4. Mocks where a fake, local emulator or real store exists; mocking the unit under test.
5. Bulk-accepted snapshot or golden updates in a behaviour commit.
6. A healer or agent skipping, deleting or loosening a failing test to finish the task.
7. Live third-party calls, real clocks and shared rows: the suite fails offline, near midnight or in parallel.
8. Logging in through the UI in every test.
9. Tests committed only to observe behaviour, full of prints and not-null checks.
10. Two modules generated separately, each green, disagreeing on a convention at the handoff (Osmani ch8).

## Review output
For each change: the flow driven, on which stack, the command and executed count, the artifact path. Then each isolated test with the failure-list line it covers and whether it was seen failing. Then test-surface changes (edits, skips, snapshot updates) with their reasons, gate results with output, and what was not verified.
