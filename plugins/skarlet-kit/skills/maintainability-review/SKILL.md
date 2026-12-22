---
name: maintainability-review
description: Review, design, refactor and comment code for maintainability. Use when designing or reviewing a PR, module, interface or API; brainstorming or choosing between designs; refactoring, cleaning up, removing dead code or half-migrations, auditing tech debt; naming; error-handling placement; complexity, coupling, cohesion, deep modules, information hiding, pass-through, "does this look right"; writing or reviewing comments and docstrings.
---

# Maintainability review

Quality of design and code, plus comments: code that will be wrong later, or is already lying about what it does. Not security (`security-gate`), not system shape (`architecture-review`). For an independent pass over a whole PR or branch, the `code-reviewer` agent is available; it works in a context that has not already talked itself into the design.

## Where to read
| Working on | Read |
|---|---|
| Is this design good: depth, hiding, layering, coupling vocabulary, error ladder, naming | `references/design-principles.md` |
| What to flag, how to detect it, severity, fix (each section ends in Detect rows) | `references/red-flags.md` |
| Error models per language, where to catch and translate, retryable vs permanent, failure-hiding in agent-written code | `references/error-handling.md` |
| Illegal states, parsing at boundaries, newtypes and branded ids, sum types with exhaustive matching, strictness flags as a gate | `references/type-driven-design.md` |
| Numbers and money, overflow, encodings, atomic writes, paths, case sensitivity, line endings, time pointers | `references/language-traps.md` |
| Races, unowned tasks, locks, blocked event loops in a diff | `concurrency` skill |
| Which comment, which format, which audience, selection policy | `references/comments.md` |
| When and how to refactor, migrate patterns, track debt, delete dead code | `references/refactoring.md` |
| Step-by-step: PR review, interface design, refactor, comments, simplify, dead code, naming, errors | `references/playbooks.md` |

## Intake
1. Task type: review, design a module or interface, refactor, comments, naming, error handling, cleanup?
2. Project `CLAUDE.md` `Comments:` value (`ai | human | both`) and any path rules?
3. Existing convention for this job in the repo? Find one instance first.
4. Public or exported surface, internal, or a cross-deployable contract (table, RPC, API)?
5. Tests that pin behaviour, and gates available (lint, types, CI)?
6. Anything half-migrated or flagged as debt nearby? Can the change be undone cheaply?

## Defaults
- Review order: does it do what it says, then claims against code, interface, errors, names, comments, dead weight, production signal.
- Leave the area better; refactor commits stay separate from behaviour commits.
- Design significant interfaces twice and write the interface comment first. The common case is one call; options exist only for caller-owned decisions.
- Error ladder: define out, then mask, aggregate, crash, surface.
- Match the existing pattern; a migration converts every use and deletes the old.
- Names carry a precise role, one term per concept, distinct types for distinct ids.
- Severity: W (wrong now), H (will hurt later), N (note). Cross-module flags need two evidence sites with `file:line`; local flags stand on one.

## Gates
- **Does it do what it says.** Run this first, because it finds defects that pass every test and read correctly in review. Success handlers with no work behind them were once shipped to production: a submit handler told users their request was confirmed and notified while making zero network requests. Check:
  ```bash
  grep -rn "toast.success\|setSubmitted(true)\|setConfirmed(true)" src/ -A6 -B12 | grep -L "await\|fetch\|mutate\|rpc"
  ```
  Same suspicion for a `catch` that shows success or continues silently, an optimistic update with no rollback, a validated value that is never sent, and a flag checked in the UI but not on the server.
- **Check what actually executed**, not what is configured: a test framework with no test files, a linter with every rule off, a CI step that exits 0 on failure.
- **Dead dependencies:** for each manifest entry, grep for an import and flag zero hits. This finds abandoned migrations as well as bloat; an unused theme library once shipped dead tokens worse than the live ones while looking like a finished feature. Anything with a `postinstall` script, or replaceable by twenty lines, must justify itself.
- **Verify claims against code**, not the PR story: a described test is the test file, a described migration is a grep count of old patterns.
- **Extraction:** extract for a reason other than length, because length-driven splits create conjoined methods. Extract only where the child reads without the parent and the parent without the child.
- **Half-migrations are findings.** New pattern beside old is the worst state; "done" means the old path, config, keys, docs and jobs are gone. Debt markers carry an issue link and a removal condition.
- **When in Rome:** before adding code for a job the repo already does, find an existing instance and match it, because agents default to generic idioms and leave two ways of doing one thing.
- **Error branches** are executed by a test or deleted. Masked errors need a stated reason the caller cannot act on them.
- **Production signal:** new behaviour adds an event field or span, so the question "how will I know this works in production" has an answer.
- **Memory by construction:** every new cache, map keyed by id, queue and buffer has a bound and eviction; every new listener, subscription, timer and task has a matching removal, cancel or join; input whose size the code does not control is streamed. These pass tests and fail days later, so review checks them explicitly (`references/red-flags.md` → Memory).
- **Strict types and exhaustive matches:** TypeScript `strict` plus `noUncheckedIndexedAccess`, mypy or pyright strict, `clippy -D warnings`; no plausible `default`/`else`/`_` branch on the project's own enums or sealed types. An escape hatch added in a diff (`any`, `as`, `!`, `type: ignore`, `unwrap`) needs a stated reason, because agents reach for one when a type error blocks a run (`references/type-driven-design.md`).
- **Optimisations** ship with a reference-equivalence test and a before/after benchmark including memory (see `performance`).
- **Complexity:** cyclomatic complexity flagged at 10, target under 5 for new and generated code.
- **Comments** follow `references/comments.md`. Project `Comments:` sets the style; when unset, match the surrounding code's comment density, naming and idiom, and apply `both` to new modules (native doc comments with contracts on public interfaces and module headers, one-line `Prefix: claim` breadcrumbs elsewhere). Precedence: user instruction, path-scoped rules, project setting, default. Never leave commented-out code or bare TODOs; update or delete every comment in the scope of changed code in the same diff, because wrong comments are the measured harm.
- **Every entry point executes in a test.** A script that needs local data gets at least an import and `--help` run, or a fixture run, because a signature change otherwise breaks it while tests and lint stay green.
- **Docs are checked by script, not by reading:** every file path named in the docs exists, every documented command runs, and no tracked script lives under an ignored folder. For a repo that publishes numbers (analysis, eval, benchmark), copy `git ls-files` to a temp folder and run the tests there; that is the repo a reviewer actually gets.
- **Docs decay too:** a README describing a setup that no longer works, or a checklist unticked for two quarters, costs more than none. Tier long lists.

## Top pitfalls
1. Recommending extraction for length; conjoined methods result.
2. Reviewing the PR story instead of the code: a success handler with no call, a catch showing success.
3. Wrong or stale comments, bare TODOs, commented-out code.
4. Half-migrations: "count = 0" with the old path hidden under another name.
5. Masking an error the caller needed; untested error branches.
6. Back-door leakage: two apps reading one table with no contract.
7. Pass-through variables and wrappers that add a layer without a new abstraction.
8. Knobs nobody asked for; hidden policy callers need.
9. Vague or doubled names; one primitive type for distinct ids.
10. Mixing refactor with behaviour change; no pinning tests.

## Review output
Group by severity, most consequential first, with `file:line` and the specific fix. Separate "this is wrong" from "this will hurt later", because conflating them makes the real findings easy to dismiss. State the scope read; if nothing significant turned up, say so and name what was reviewed.
