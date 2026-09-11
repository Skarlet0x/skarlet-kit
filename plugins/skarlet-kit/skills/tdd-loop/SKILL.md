---
name: tdd-loop
description: Test-driven development discipline and judgment about what deserves a test. Use when writing tests, adding a feature that should be tested, fixing a bug, setting up or reviewing a test suite, or when the user mentions TDD, test coverage, red-green-refactor, flaky tests, or asks what to test.
---

# TDD Loop

## The loop

**Red → Green → Refactor**, and the order carries the value.

1. **Red.** Write the failing test first, then run it and *watch it fail*. A test never observed failing may be asserting nothing — this step exists to catch that, and skipping it is the most common way a suite becomes decorative.
2. **Green.** Write the least code that passes. Resist the general case; the next test will ask for it if it is genuinely needed.
3. **Refactor.** Clean up with the test holding behavior still. This is where the design payoff is, and it is the step people skip.

For a bug fix the order matters more, not less: reproduce it as a failing test *first*. A bug fixed without a test is a bug scheduled to return.

## What deserves a test

Test behavior at a boundary something depends on:

- Business rules and calculations — anywhere being wrong is expensive and silent.
- Every bug you have fixed, once.
- Edge cases you actually reasoned about: empty, one, many, boundary values, null/undefined.
- Error paths, where untested code concentrates.
- Contracts between modules — the shape one part promises another.

## What does not

Coverage as a target produces tests that assert nothing and break constantly. These are worse than no test:

- Framework or library behavior. `useState` works.
- Getters, setters, pass-through wrappers with no logic.
- Implementation detail — a test that knows which private method was called breaks on every refactor while proving nothing about behavior.
- Exact markup or copy. Assert on role and accessible name, not class names and DOM structure.
- Mock-heavy tests that mostly assert your mocks were configured the way you configured them.

The useful filter: **if this test fails, have I learned that something is broken, or only that something changed?** Keep the first kind.

## Shape of a good test

- Named for the behavior: `rejects a booking that overlaps an existing one`, not `test booking 3`.
- Arrange / act / assert, visibly separated.
- One reason to fail — multiple unrelated assertions make a failure ambiguous.
- No shared mutable state, no dependence on execution order.
- Deterministic: fixed clock, seeded randomness, no real network. A flaky test trains you to ignore failures, which costs more than the test was ever worth. Delete or fix a flaky test the day you notice it.
- Fast enough that you run it without thinking. A slow suite stops being run.

## Verify the suite actually runs

Green CI means "nothing failed," not "something was verified." A configured E2E framework with an empty test directory passes forever — this has happened in a real repo with a full Playwright config, a `webServer` block, and zero test files.

- Check the **executed test count**, not the presence of a config.
- Assert the count in CI where you can, so a suite that silently stops collecting tests fails loudly.
- A test skipped for more than one release is a broken test. List them at review time.

## Coverage

A diagnostic, never a goal. Low coverage on a payment path is a real finding; 100% on a config file is noise. Read *which* lines are uncovered rather than the percentage, and treat an uncovered error branch as the signal it is.
