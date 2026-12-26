---
name: maintainability-review
description: 'Reviewing, designing and refactoring code. Use when asked to review code or a PR before merging, and for module or API design, error and exception handling, naming, cleanup, dead code, comments and docstrings.'
---

# Maintainability review

Not security (`security-gate`), not system shape (`architecture-review`). The `code-reviewer` agent gives an independent pass over a PR or branch.

## Where to read
| Working on | Read |
|---|---|
| Depth, hiding, layering, coupling, error ladder, naming | `references/design-principles.md` |
| What to flag, how to detect it, severity, fix | `references/red-flags.md` |
| Error models per language, where to catch, hidden failures | `references/error-handling.md` |
| Illegal states, boundary parsing, branded ids, strictness flags | `references/type-driven-design.md` |
| Numbers and money, encodings, atomic writes, paths, line endings, time | `references/language-traps.md` |
| Races, unowned tasks, locks in a diff | `concurrency` skill |
| Which comment, which format, which audience | `references/comments.md` |
| Refactoring, pattern migrations, debt, deleting dead code | `references/refactoring.md` |
| Steps: PR review, interface design, refactor, comments, dead code, naming, errors | `references/playbooks.md` |

## Defaults
- Review order: does it do what it says, then claims against code, interface, errors, names, comments, dead weight, production signal.
- Refactor commits stay separate from behaviour commits; pin behaviour with tests first.
- Design significant interfaces twice and write the interface comment first. Options exist only for caller-owned decisions.
- Error ladder: define out, then mask, aggregate, crash, surface. Masking needs a stated reason.
- One term per concept, distinct types for distinct ids.

## Gates
- **Does it do what it says.** Run this first: it finds defects that pass every test (a shipped submit handler once confirmed requests while making no network call).
  ```bash
  grep -rn "toast.success\|setSubmitted(true)\|setConfirmed(true)" src/ -A6 -B12 | grep -L "await\|fetch\|mutate\|rpc"
  ```
  Same suspicion for a `catch` that shows success or continues silently, an optimistic update with no rollback, a validated value never sent, and a flag checked in the UI but not on the server.
- **Check what actually executed,** and verify claims against code, not the PR story: a test framework with no test files, a linter with no rules, a CI step that exits 0 on failure.
- **Dead dependencies:** grep each manifest entry for an import and flag zero hits. Anything with a `postinstall` script, or replaceable by twenty lines, needs a reason.
- **Extraction:** never for length alone. Extract only where the child reads without the parent and the parent without the child.
- **Half-migrations are findings.** A migration converts every use; "done" means the old path, config, keys, docs and jobs are gone. Debt markers carry an issue link and a removal condition.
- **When in Rome:** before adding code for a job the repo already does, find an existing instance and match it.
- **Shared tables:** two apps reading one with no contract is a finding.
- **Error branches** are executed by a test or deleted.
- **Production signal:** new behaviour adds an event field or span.
- **Memory by construction:** every new cache, map keyed by id, queue and buffer has a bound and eviction; every new listener, subscription, timer and task has a matching removal, cancel or join; input of uncontrolled size is streamed (`references/red-flags.md` → Memory).
- **Strict types and exhaustive matches:** TypeScript `strict` plus `noUncheckedIndexedAccess`, mypy or pyright strict, `clippy -D warnings`; no plausible `default`/`else`/`_` branch on the project's own enums. An escape hatch added in a diff (`any`, `as`, `!`, `type: ignore`, `unwrap`) needs a stated reason.
- **Optimisations** ship with an equivalence test and a before/after benchmark (`performance`).
- **Complexity:** cyclomatic complexity flagged at 10, target under 5 for new and generated code.
- **Comments:** precedence is user instruction, path-scoped rules, the project's `Comments: ai | human | both`, then default: match the surrounding code, and `both` for new modules. Update or delete every comment in the scope of changed code: wrong ones do the harm. No commented-out code or bare TODOs.
- **Every entry point executes in a test.** A script that needs local data gets at least an import and `--help` run, or a fixture run.
- **Docs are checked by script:** every path named in the docs exists, every documented command runs, no tracked script lives under an ignored folder. For a repo that publishes numbers, copy `git ls-files` to a temp folder and run the tests there.

## Review output
Severity W (wrong now), H (will hurt later), N (note), worst first, with `file:line` and the fix; cross-module flags need two evidence sites. State the scope read.
