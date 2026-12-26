---
name: testing
description: 'Unit tests, end-to-end tests and verifying that a change works. Use when writing, reviewing or fixing tests, fixing a bug, setting up E2E, or dealing with flaky tests, mocks, snapshots, coverage, or a test changed to pass.'
---

# Testing

The aim is that a bug has nowhere to pass: each promise has a test, each test is known to fail when the promise is broken, and something fails when a new part has no test at all. Unit tests pin the rules and run on every push; journeys drive the real product on a local stack before the push; deep checks go where a mistake costs money, access or data. More tests of the same kind do not help: tests written mid-task to watch the code barely changed the outcome (arXiv 2602.07900), and tests that take their expected values from the code confirm its bugs (arXiv 2410.21136).

## Where to read
| Working on | Read |
|---|---|
| Inventories that fail on anything untested, attack tests, random operations against a model, failures planted in dependencies, growth and memory tests, old against new | `references/deep-checks.md` |
| Failure lists, techniques, property tests, fuzzing, mutation, concurrency tests, fakes and mocks, per language | `references/isolated-tests.md` |
| Which journeys, what each must check, proving that one can fail | `references/journeys.md` |
| Driver and artifact per surface: web, mobile, desktop, API, CLI, pipelines, contracts, visual | `references/e2e-surfaces.md` |
| Local stack: auth, seeds, reset, clock, blocked network, recordings | `references/hermetic-stack.md` |
| How an agent verifies its own work; protected test surfaces | `references/agent-verification.md` |
| Test smells and the "make it green" moves | `references/test-smells.md` |
| Steps: verify a change, first journey, bug fix, recording a third party, goldens, flaky test, gates in CI | `references/playbooks.md` |
| Which tests a kind of change needs, and when they run | `ci-cd` → `references/pr-loop.md` |

## The order of work
1. **Before editing,** run the tests that cover the code and note the result.
2. **List what can go wrong** before writing the code, one line each: input or state, then the wrong outcome. Take them from the request, then from the list below. A line only the owner can decide goes to them; the rest do not wait.
3. **Write the tests from the list,** with expected values from the request, a hand calculation or an independent source. See each fail for the stated reason.
4. **Drive the changed flow** as its user does, on the local stack, with a refusal and a failure in it, and read the console, network and server log.
5. **Prove it.** Commit, then run the proof script: `node <this skill>/../ci-cd/templates/scripts/test-proof.mjs --base main --run "<unit test command>"`. It puts the old code back, which must turn the tests red, and plants small faults in the changed lines. Each one that nobody noticed gets a test, or a reason why it does not matter.
6. **Attack it** for a few minutes with what the list does not name. What finds something becomes a test.

## What each part needs
| The change has | Tests |
|---|---|
| a rule, limit or calculation | just below, at and just above each limit; empty, one, many; the refusal and its message |
| a setting | each value, the default, and an invalid one |
| sign-in, permissions, other people's data | every role × action × owner against the real database rules, with the refusals; the state read back after each |
| a status that moves | every actor × status × next status, the forbidden ones included |
| money, credit, stock | totals conserved over random operations; the same request twice; many at once |
| a write | failure halfway leaves nothing or everything; a retry does not double it; what was there before is unchanged |
| a call to something else | error, timeout, empty and half an answer: what the caller sees and what is stored |
| a list, loop or query that can grow | n, 2n and 4n with a budget; more rows than one page |
| a cache, listener, timer or long-running process | the action repeated a thousand times: size and handles return to where they were |
| time | summer and winter, midnight, another zone, the exact moment of expiry |
| a parser, import or upload | empty, cut off, huge, wrong encoding, hostile; round trip loses nothing |
| stored data | migration from empty and from the last release; old code on the new schema |
| start and stop | missing setting, port taken, stop while work is running |

## Gates
- **Seen failing.** A test nobody saw fail may check nothing. A bug fix has a test that fails on the old code; look for the same mistake elsewhere.
- **Nothing new goes untested unnoticed.** Routes, roles, settings, statuses and migrations are listed by code, and a new one without a row fails (`references/deep-checks.md`).
- **Real parts first,** then a fake that is tested against the real one; a mock only at an edge you cannot run, made from the real signature. What the database decides is tested on the real engine.
- **Tests stay honest.** Skipping, deleting, loosening or regenerating a test, snapshot, seed or test setting is named in the PR with the requirement that changed. A failing generated test is a finding.
- **They ran.** CI fails on zero tests and on a drop below the recorded number; a listed journey that did not run is a failure.
- **Repeatable:** any order, in parallel, without network, with the clock and randomness under control. A flaky test is quarantined the same day with an owner, never retried until green.
- **Fast enough to be run:** unit tests in seconds to a few minutes; before a push only the affected journeys; the full journey suite on the merge, not nightly.
- **No leftovers:** probes stay in scratch. Coverage shows what was never run and is no target.
- **Evidence:** "works" names the flow, the command, the number of tests run and what was not checked.

## Pitfalls
1. A check that a heading or a success message appears, on a product that saved nothing.
2. An absence check that passes because the page is broken.
3. Permission tests against a mocked store.
4. Only the allowed paths tested; the refusals never tried.
5. A `catch`, a conditional assertion or "any error" that lets every outcome pass.
6. Two parts tested alone, each green, that disagree where they meet: one journey through both.

## Review output
Per change: what can go wrong and the test for it, the proof result (planted faults noticed and missed), the flow driven, changes to existing tests with reasons, and what was not verified.
