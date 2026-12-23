# Unit and isolated tests

Unit tests run in CI on every push and pin the logic of each change; the E2E flow, run before push, proves the change works for its user (`../SKILL.md`). Where failures are dangerous (authorization and tenant boundaries, money and unit maths, concurrency, parsers and decoders, incident regressions) the unit layer goes deeper, because a fast test explores far more inputs than a browser can and a deterministic schedule finds races a real run hits once a month.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Unit tests that earn their place in CI
- **Test the public seam:** the function, class API or handler a caller uses, with its collaborators real or faked. Private helpers, call order and internal state are implementation; a test that breaks when they change while behaviour holds is a cost, not a guard.
- **Cover what the module decides:** rules and calculations, state transitions, validation and parsing, boundary values (empty, one, many, maximum, just past each limit), and the error outcomes the module promises. Skip glue, framework configuration, getters and one-line delegation: the E2E flow covers them.
- **Expected values come from outside the code:** the spec, an issue, a hand calculation or an independent reference, never a value copied from a run (arXiv 2410.21136).
- **Real objects first, then fakes:** an in-memory repository or a fake clock honouring the real contract; mocks only at I/O you do not own, created from the real signature (`test-smells.md`).
- **One behaviour per test, named for it** (`refund_over_captured_amount_is_rejected`), arrange-act-assert, no branching or loops in the test body.
- **Fast and deterministic:** the unit suite finishes in seconds to a few minutes, with no network, real clock, unseeded randomness or shared files, so CI can run all of it on every push.
- **Proven to bite:** each new test seen failing once; for authorization, money and parser code, mutation testing on the diff shows the tests kill the mutants (below).
- **Not committed:** probes written mid-task to watch the code (prints, not-null checks); they stay in scratch with their transcript (`agent-verification.md`).

## Failure list first
- Before writing the code, list the ways it can fail, one line each: the input or state that triggers it and the wrong observable outcome. Then write tests from the list, then the code. This is Beck's test list (behavioural variants, failure cases, behaviour that must hold) narrowed to failures (Beck, "Canon TDD"); Böckeler found up-front design beat test-by-test growth in agent runs.
- Example line: "refund larger than the captured amount → refund accepted and balance negative". The expected outcome comes from the spec, a hand calculation or an independent reference implementation, never from running the code (arXiv 2410.21136).
- Where the spec is silent, the line goes to the owner for a decision before it becomes an assertion.
- **Case design** (Anaya ch8): boundary values (a rule `> 0` needs 0, 1 and -1), one representative per equivalence class and no two rows from the same class, edge cases (empty, one, many, leap day, maximum length, non-ASCII, duplicate keys).
- **Widen the inputs before adding assertions.** Of the weak spots found in a sample of benchmark test suites, more than half were inputs that were too narrow, and about a sixth weak assertions (arXiv 2604.01518). For each changed branch: the values at its boundary, each configuration, the default path, and state that already exists.
- **When the spec is thin,** take the expected value from the next source that has one *(derived order)*: the spec or issue; a standard or an independent implementation; an invariant or round trip; a relation between two runs (a filter never adds rows); a difference from the parent commit, which is a question and not a verdict; the owner.
- **Per category, the lines that usually matter** *(derived)*:
  - Authorization and tenants: every operation as owner, as another tenant, as an anonymous caller, and with a forged or expired token; list and search endpoints leak other tenants' rows; run against the real policy engine. For a status that two parties share, one case per actor × current status × next status (`security-gate` → `references/authn-authz.md`). Hold that table as data in the test: every cell not listed as allowed is tried and must be refused, and the stored state is read back after each refusal. Tests of the legal paths alone never meet an illegal one.
  - Money and units: rounding mode and the place it is applied, currency minor units, splitting with remainders, negative and zero amounts, overflow at the maximum, mixed currencies or units refused; values are exact decimals or integers of minor units (`maintainability-review` → `references/language-traps.md`).
  - Dates and times: what a person typed comes back unchanged after save, reload and an unrelated edit, in summer and winter, with the process in another zone.
  - Parsers and decoders: empty, truncated, oversized, wrong encoding, nested past the limit, duplicate keys, round trip loses nothing.
  - Concurrency: two writers on one record, cancel in the middle, retry after a timeout that actually succeeded, shutdown with work queued.
  - Dependencies that fail: make each one fail once (error, timeout, empty answer, failure after half the work) and assert what the caller sees and what is stored. In five distributed systems, 92% of the catastrophic failures came from mishandled errors that the code had explicitly signalled (Yuan et al., OSDI 2014).
  - Incident regressions: the exact input and state from the incident, at the cheapest layer that reproduces it.

## Which technique
| Technique | Use when | Start with |
|---|---|---|
| Boundary values | an ordered limit | just below, at, just above |
| Decision table | several conditions act together | a row per rule, plus "none matches" |
| Pairwise | three or more independent options | all pairs; higher only where the risk asks for it |
| Transition table | a status with rules about who may move it | every cell, the refused ones included |
| Property | something always holds, or a round trip | the property on a few dozen inputs, more in CI |
| Stateful property | the order of operations matters | random operations, with the invariant checked after each |
| Contract | two parts are deployed separately | the consumer's expectation, run against the provider |

Something the database decides (a constraint, a function, a policy, a type conversion, a transaction) is tested on the real engine, never on another one standing in. Pure rules stay plain unit tests.

## Property-based tests
- Properties worth writing: round trip (`decode(encode(x)) == x`), invariants (total preserved, sorted output is a permutation, balance never negative), oracle (fast implementation equals a slow obvious one), metamorphic (adding a filter never adds rows; scaling all prices scales the total), idempotence (applying twice equals once).
- An agent writing Hypothesis properties across 100+ packages produced bug reports with merged fixes; grounding properties in docs and type hints cut false positives, and a review pass caught a test that passed only because a `try/except` swallowed the failure (Anthropic, "Property-based testing with Claude"; arXiv 2510.09907).
- A property that wraps the call in a catch-all passes on every input; assert the documented error explicitly instead.
- Keep failing cases: commit the shrunk counterexample as an explicit example so it runs on every machine, rather than relying on a local example database.
- **Python:** Hypothesis; `@example(...)` for regressions; `@reproduce_failure` only while debugging; register a CI settings profile (deadline, example count) and keep `.hypothesis/` out of Git. Schemathesis applies the same idea to OpenAPI surfaces.
- **JavaScript/TypeScript:** fast-check; a failure prints `seed` and `path`, replay with them, then add the case to `examples`. `fc.scheduler()` reorders promise resolutions to find async races.
- **Rust:** proptest (failure seeds land in `proptest-regressions/`, which the docs say to commit) or quickcheck.
- **C and C++:** RapidCheck (C++), theft (C); or drive the function from a fuzz target with structured input.
- **Kotlin:** Kotest property testing; `jqwik` on the JVM.

## Fuzzing
For parsers, decoders and anything reading untrusted bytes. Fuzz in a lane of its own when that code changes, on the merge or before a release, with the corpus in Git; each crash becomes a committed regression input in the normal suite.
- **C and C++:** libFuzzer or AFL++ with AddressSanitizer and UndefinedBehaviorSanitizer; a fuzz target is `LLVMFuzzerTestOneInput`, free of global state and exit calls (LLVM, "libFuzzer").
- **Rust:** `cargo fuzz` (libFuzzer, nightly toolchain); `arbitrary` for structured input (Rust Fuzz Book).
- **Python:** Atheris (libFuzzer-based; the current source supports CPython 3.11-3.14, and PyPI lags the source, so check that the released wheel covers the interpreter in use). Hypothesis can also serve as a fuzzer for structured input.
- **JavaScript/TypeScript:** Jazzer.js (`@jazzer.js/core`) returned to open source with v4.0.0 in April 2026 after a 2023-2024 gap during which it was only in the commercial product; check activity before adopting. fast-check with large generated inputs covers most pure parsers.
- **Kotlin/JVM:** Jazzer (JVM), back under Apache 2.0.

## Mutation testing
The check on test quality: does any test fail when the code is wrong? Coverage only says a line ran. At Meta, about half of the tests that caught a mutant added no line coverage, so a coverage filter would have thrown them away (arXiv 2501.12862), and Böckeler used mutation score as the one objective measure of agent-written tests.
- Run it on the change, not the repository: `cargo mutants --in-diff <diff file>` tests only mutants overlapping the diff (`git diff` output); its docs warn it is "not a substitute for a full test run", because an edit can leave other code less tested, and a diff touching only tests runs no mutants (mutants.rs, "Testing code changed in a diff").
- **JavaScript/TypeScript:** StrykerJS with `--incremental` reuses results for unchanged code and tests.
- **Python:** mutmut (or cosmic-ray); scope with its path settings to the changed modules.
- **C and C++:** Mull (LLVM-based).
- **Kotlin/JVM:** Pitest; Kotlin's generated bytecode produces extra equivalent mutants, so expect triage noise *(derived)*.
- **What it cannot see:** code that is missing. A forgotten check has no line to mutate, so the failure list still comes first. StrykerJS's incremental mode ignores changed dependencies and environment, so run it in full before a release and after dependency updates.
- **Gate** *(derived)*: surviving mutants in changed auth, money or parser code are killed with a new failure-list case or explained as equivalent; no global score threshold, which invites gaming.

## Concurrency tests
The decision of mechanism and the race catalogue are in `concurrency`; this is how to make a race show up in a test.
- **C, C++, Rust:** ThreadSanitizer in CI (`-fsanitize=thread`; Rust nightly `-Zsanitizer=thread`); TSan cannot run with ASan in one build, so use separate jobs.
- **Rust:** loom permutes interleavings of code written against its primitives under the C11 memory model; `LOOM_MAX_PREEMPTIONS` bounds the search, and a pass is not proof since it does not explore every execution (loom docs). shuttle runs randomized schedules for larger code (awslabs/shuttle).
- **Python:** under a free-threaded build (`python3.14t`), run the suite with `pytest-run-parallel` to expose shared global state, add targeted multithreaded tests for the library's own shared structures, and set `pytest-timeout` so a deadlock fails instead of hanging (py-free-threading, "Testing"). asyncio: run tests in debug mode (`PYTHONASYNCIODEBUG=1`) to surface slow callbacks and never-awaited coroutines.
- **JavaScript/TypeScript:** `fc.scheduler()` for promise interleavings; for worker threads, the same stress approach as below.
- **Kotlin:** `kotlinx-coroutines-test` `runTest` with a `StandardTestDispatcher` controls virtual time and ordering; Turbine for `Flow` assertions.
- **Any language:** a stress loop (1,000+ iterations, random small delays at the suspected window) turns a rare race into a reliable one for the regression test; the test fails reliably on the old code before the fix lands.

## Test doubles
- Order of preference: the real object; a fake (an in-memory implementation that honours the contract and is itself tested against the real one); a stub for a fixed answer; a mock only at a boundary the repository does not own and cannot run locally, and then preferably replaced by a recorded replay or the vendor's emulator.
- Never mock the unit under test or a pure domain object; that tests the mock (Contieri 20.4).
- Patch only at boundaries. Many patches in one test signal hidden dependencies: inject collaborators instead (Anaya ch8). Patching by string path rots on rename.
- **IT-01** **Python:** `create_autospec(..., spec_set=True)` or `Mock(spec_set=Cls)` so a call with the wrong signature or a misspelled attribute fails; bare `Mock()` accepts anything (Anaya ch9). An autouse fixture or `pytest-socket` blocks network in isolated tests.
- **JavaScript/TypeScript:** intercept at the network layer (msw) rather than mocking the fetch wrapper; typed fakes over `jest.fn()` chains; `vi.mock`/`jest.mock` of your own modules is a smell outside boundaries.
- **Rust:** traits at the boundary with a hand-written fake; `mockall` only for traits the crate does not implement itself.
- **C:** link-time or function-pointer seams at the I/O boundary.
- **Kotlin:** fakes over MockK for repositories and data sources; Android's guidance favours fakes for testability.

## Incident regressions
Reproduce the incident at the cheapest layer that shows it, see the test fail for the reported reason, then fix (Claude Code docs, "Best practices"). If only E2E reproduces it, the regression is an E2E test. When the bug existed in several copies of the code, run the same test over all of them, or merge them. Link the incident or issue from the test name or a `Reason:` comment.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Expected value computed by calling the code under test | read where the assertion's value comes from | tautology → value from spec, hand calculation or reference implementation |
| Mock verifies calls but no outcome | count `assert_called`/`toHaveBeenCalled` vs state assertions | interaction test of own code → fake plus outcome assertion |
| Test passes after the called method is renamed | bare `Mock()` / `MagicMock()` | permissive double → `create_autospec(spec_set=True)` |
| Four or more patches in one test | count `patch(` per test | hidden dependencies → inject collaborators, adapter at the boundary |
| Mutants survive in money, auth or parser code | mutation run on the diff | weak oracle → failure-list case that kills them |
| Property test wraps the call in `try/except` or `catch` | read the test | errors swallowed → assert the documented error explicitly |
| Property failure reproduces only on one machine | example database, seed handling | counterexample not committed → explicit `@example`/`examples`, commit `proptest-regressions/` |
| Concurrency test passes once, fails rarely in CI | loop it 1,000 times; TSan build | race → stress loop, loom/shuttle model, sanitizer job |
| Fuzz crash fixed, no test added | regression inputs in the suite | crash unguarded → commit the input as a normal test case |
| Bug fixed, no failing test in the PR | PR diff | regression unguarded → failing test at the cheapest reproducing layer |
| Unit tests that restate the implementation (mock call order, private fields, values copied from a run) | read test intent; rename an internal and rerun | implementation-coupled tests → rewrite against the public seam with spec values, or delete where the E2E flow covers it |
| Logic change with only an E2E test | diff touches rules or calculations; no unit test added | logic unpinned in CI → unit tests at the seam for its cases |
| Authorization tested only through mocks | store doubles in auth tests | mocked policies → real engine on the local stack |

## Sources
Beck, "Canon TDD"; Böckeler, "TDD inside the agent loop". arXiv 2410.21136, 2501.12862 (Meta ACH), 2604.01518 (weak benchmark suites); Yuan et al., "Simple Testing Can Prevent Most Critical Failures" (OSDI 2014); 2510.09907 and Anthropic, "Property-based testing with Claude". Anaya ch8 (case design, patching, doubles), ch9 (`Mock(spec=)`); Contieri recipe 20.4. Hypothesis, fast-check, proptest docs; LLVM "libFuzzer"; Rust Fuzz Book; `google/atheris` README (3.11-3.14); Jazzer.js v4.0.0 release notes (2026-04-15); mutants.rs "in-diff"; StrykerJS "Incremental"; mutmut docs; Clang ThreadSanitizer; loom and shuttle docs; py-free-threading "Testing". Claude Code docs, "Best practices". Points not stated there are *(derived)*.
