# Test smells, and the "make it green" moves agents make

Tests that cannot fail, fail for the wrong reason, or were bent to pass. The first half is the classic catalogue (Contieri ch20, Anaya ch8); the second is what agent-written changes add. Review-side red flags for infrastructure that verifies nothing are in `maintainability-review` → `references/red-flags.md` (E, "Tests/infra that verify nothing").

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## The filter
If this test fails, has something broken, or has something only changed? Keep the first kind. A test that breaks on every refactor while proving nothing about behaviour costs more than it guards.

## What does not need a test
Framework or library behaviour; getters, setters and pass-through wrappers with no logic; private methods (test through the public interface, or extract a unit with its own contract, Contieri 20.1, 20.9); exact markup or copy (assert role and accessible name); configuration values restated in a test; behaviour already guarded by an E2E flow at no extra cost.

## Classic smells
- **TS-01** **Assertions that cannot fail** (Contieri 20.3, 20.5): `assertTrue(a == b)`, `toBeTruthy()`, `is not None`, `len(r) > 0`, `!= 0`. Assert the exact expected value so the failure shows a diff. pytest rewrites a bare `assert a == b`, so that form is fine; unittest's `assertTrue(a == b)` is not.
- **Missing reason on a non-obvious assertion** (20.2): the assertion message carries the business reason (`assert_eq!(a, b, "refund capped at captured amount")`).
- **Mocking business objects or the unit under test** (20.4): the test checks the mock. Real domain objects; doubles only for I/O you do not own.
- **Flaky by construction** (20.6): iteration order of hashed collections (Python `set` of strings varies with hash randomisation, Rust `HashMap` is randomised; JS `Set` and `Map` keep insertion order), real time, network, shared state, test order. Surface with shuffled order (`pytest -p randomly`, Jest `--randomize`, `cargo test -- -Z unstable-options --shuffle` on nightly) and 20 repeats.
- **TS-04** **Float equality** (20.7): compare with a tolerance chosen from the domain (`pytest.approx`, `toBeCloseTo`, the `approx` crate); a tolerance widened until green is a hidden bug. Money is not a float (`maintainability-review` → `references/language-traps.md`).
- **TS-05** **Time bombs** (20.12): a fixed calendar date or "today" in an assertion goes red on a date nobody chose. Inject the clock; pin `TZ`.
- **Bloated fixtures** (20.10): only the fields the assertion needs; builders for the rest. Realistic shapes, never real personal data (20.8).
- **Coverage chasing** (20.11): diff coverage on changed lines, not a total; coverage says a line ran, mutation testing says a test noticed (Anaya ch8: one parametrised row reaches 100% of `"even" if n % 2 == 0 else "odd"`).
- **TS-06** **Environment branches in product code** (21.1): `if ENV == "test"` or `if TESTING` means the production path is never tested. Inject the behaviour; the environment name appears only in the composition root.
- **Permissive doubles** (Anaya ch8, ch9): bare `Mock()` accepts misspelled methods and wrong signatures; four or more patches in one test mean hidden dependencies.
- **TS-07** **Conditional logic in tests**: an `if` in a test hides which branch ran; one test per case, or parametrise.
- **One test, many reasons to fail**: unrelated assertions in one test make the failure ambiguous; one behaviour per test, named for it (`rejects a booking that overlaps an existing one`).

- **TS-08** **A call check without arguments**: `toHaveBeenCalled()` and `assert_called()` pass when the call carried the wrong customer or amount. Name the arguments, or better, assert the result.
- **TS-09** **Any error accepted**: `toThrow()` or `pytest.raises(Exception)` also passes on a typo inside the function. Name the error or its message.
- **The same call on both sides**: `expect(total(c)).toBe(total(c))` compares the code with itself. It shows that a result is repeatable and nothing about whether it is right.

## Agent "make it green" moves
Each row is a way to turn red to green without making the code right. The kit rule: fix the cause; if a test surface must change, say so with the reason (`agent-verification.md` → Protected test surfaces).
| Move | What it looks like in the diff | Do instead |
|---|---|---|
| Rewrite the expectation | expected value replaced by what the code now returns | check against the spec; fix the code or ask |
| Tautological oracle | expected value computed by calling the function under test or a copy of its logic | value from the spec or an independent reference |
| **TS-02** Skip or delete | `skip`, `xfail`, `.only`, `#[ignore]`, `@Ignore`, `fixme`, removed test functions | fix, or quarantine with owner and issue |
| Keep only what passes | a generated test failed and was dropped, or never mentioned | decide from the spec: product bug, wrong test, or unclear; report the first and the last. Generators that kept only passing tests ended with suites that confirm the bug in up to 68% of buggy programs (arXiv 2412.14137) |
| Loosen | exact match → `toContain`, `toBeTruthy`, `> 0`; tolerance widened; status range instead of status | restore the exact assertion |
| Regenerate snapshots | `-u`, `--snapshot-update`, `cargo insta accept` in a behaviour commit | review each diff; state why the new output is right |
| Mock the problem away | new mock of the unit under test, of the store, or of the failing collaborator | real object or fake; mock only unowned boundaries |
| **TS-03** Swallow in the test | `try/except: pass` or `catch {}` around the call | assert the documented error |
| Raise limits | longer timeout, more retries, higher pixel tolerance | find the wait, race or rendering cause |
| Shrink collection | narrower include glob, `passWithNoTests`, test file renamed out of the pattern | revert; keep the executed-count floor |
| Bend the environment | seed data, auth setup, reset script or fixture changed to suit the code | justify in the PR or revert |
| Special-case the test | product code checks for test input, test env or a magic value | remove; the behaviour must hold for real input |
| Print instead of assert | committed test with prints, logs, no assertion or only not-null | delete the probe, or write the spec-derived assertion |
| Default it away | new fallback value or broad `catch` in product code that makes the failing path return something valid | handle or propagate the error (`maintainability-review` → `references/error-handling.md`) |

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| `toBeTruthy()`, `is not None`, `len(x) > 0`, `assertTrue(a == b)` | grep per framework; mutation run | assertion cannot fail for the bug → exact expected value |
| Year literal or `now()` in an assertion | grep `20[2-3][0-9]` and `now(` in tests | time bomb → injected clock |
| `Mock(` or `jest.mock` of a domain type or the module under test | grep doubles against the file under test | test checks the mock → real object, fake only I/O |
| Test fails only in some orders or runs | shuffled run, 20 repeats | shared state, hash order, time → isolate data, sort, pin clock |
| `==` on floats in tests | grep; `-Wfloat-equal`; Ruff/ESLint rules | exact float compare → domain tolerance |
| `if TESTING`, `ENV == "test"` in product code | grep | special-cased environment → inject the behaviour |
| `if`/`for` with assertions inside a test | `no-conditional-in-test` lint; read | hidden branch → parametrise |
| New test passed on its first run, never seen failing | revert the fix or break the code, rerun | asserts nothing or mirrors the code → write from the spec, see it fail |
| Diff mixes product code and test-surface edits, no "Test changes" note | diff stat by path | make-it-green move → table above |
| Snapshot files changed by hundreds of lines in one commit | diff stat on snapshot paths | bulk regeneration → review each, split the commit |
| Coverage high, mutants survive | mutation run on the diff | executed but unchecked → stronger assertions from the failure list |
| Private method imported by a test | grep `_private` imports or `@VisibleForTesting` | test coupled to internals → test the public contract or extract |

## Sources
Contieri, *Clean Code Cookbook*, recipes 20.1-20.12 and 21.1; Anaya, *Clean Code in Python* (2nd ed.) ch8 (coverage example, patching, case design) and ch9 (`Mock(spec=)`). ImpossibleBench (arXiv 2510.20270) and Playwright "Test agents" for the agent moves; Beck, "Canon TDD" (pasting computed output into expected values, deleting assertions). `eslint-plugin-playwright` (`no-conditional-in-test`). Points not stated there are *(derived)*.
