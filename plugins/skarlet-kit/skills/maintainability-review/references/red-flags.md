# Red flags: detection recipes and fixes

A flag is a prompt to try another design, not a verdict (Ousterhout ch1). Columns: Detect (executable) | Exclude | Sev | Fix. Severity: **W** = wrong now, **H** = will hurt later, **N** = note.
Evidence rule: cross-module flags (leakage, repetition, pass-through, special-general, orchestrator) need >=2 evidence sites with `file:line`. Local flags (shallow, vague name, comment repeats code, impl-in-interface-doc, hard to name/describe) stand on one site.

## A. Structure and interface

### Shallow module / classitis
- Detect: class/function whose interface doc or signature is as long as its body; body is a single forwarded call; class with 1 method and 0 state; N wrapper classes 1:1 with N tables/endpoints. `grep -c` lines in body vs doc.
- Exclude: deliberate adapter at an external boundary; type-safety wrappers (ids).
- Sev: H. Fix: inline, merge with its only caller, or deepen (absorb the special cases the callers handle).

### Pass-through method
- Detect: method body = one call to a same-named method with the same args (`return self.inner.f(a, b)`).
- Exclude: dispatcher choosing among targets; interface implementation; framework-mandated signature.
- Sev: H. Fix: expose the inner object, or move the responsibility so layers differ.

### Pass-through variable
- Detect: one parameter name in 3+ nested signatures where intermediates only forward it. `grep -n "\bparam\b"` over `def|function` lines, follow the call chain.
- Exclude: dispatcher; framework-required param.
- Sev: H. Fix: immutable narrow context object created once; never a module global.

### Information leakage (same knowledge in two places)
- Detect: the same literal, format, regex, column list, status value, or magic number in 2+ modules; reader and writer of one format in different files; `grep` the literal across `src/`. For schema: same enum in DB check, type, mapper, label map.
- Exclude: public wire-format constants imported from one definition.
- Sev: W if the copies already differ, else H. Fix: one owner module/constant; exhaustiveness test; for cross-deployable, contract + test.

### Back-door leakage across deployables
- Detect: two apps/services query the same table directly; or both parse the same file/queue payload without a shared schema.
- Sev: H. Fix: views/RPCs as contract; owner table; contract test; each interface comment states units, null meaning, missing-row meaning.

### Temporal decomposition
- Detect: module/function names that are steps (`read_`, `parse_`, `validate_`, `write_`) and share a format or schema knowledge; the same decision appears in several steps.
- Sev: H. Fix: re-cut by knowledge: one module owns reading and writing the format.

### Overexposure
- Detect: getter returns the backing mutable list/dict (`get_all()` returning internal store); common feature needs a rare option; common case needs more than one call.
- Sev: H. Fix: return copy/read-only view; defaults; one call for the common case.

### Special-general mixture
- Detect: a generic mechanism (history, cache, parser, widget) with a caller-specific branch (`if is_invoice:`) or UI vocabulary in a data layer.
- Sev: H. Fix: move the special code to the caller; keep the mechanism general.

### Conjoined methods
- Detect: a method that cannot be understood without opening its sibling; helpers sharing state via instance fields; extracted piece with `part1/part2` naming.
- Sev: H. Fix: merge back, or re-split on a general/special line.

### Constant parameter / knob
- Detect: option set to the same value at every call site; new env var/flag with no stated caller-only knowledge. `grep` call sites.
- Sev: N-H. Fix: delete, compute inside.

### Over-coupled orchestrator
- Detect: one handler/route/function triggers 3+ downstream effects (email, inventory, billing, audit) and imports each module's internals.
- Exclude: a thin top-level workflow that only sequences interface calls.
- Sev: H. Fix: push knowledge into receivers or emit an event; state temporal order in the workflow doc.

### Tactical patch
- Detect: diff adds an `if` special case beside existing special cases; a flag param threaded in to avoid touching the design; `# temporary`, `hack`.
- Sev: H. Fix: restructure so the case is not special; else attach a debt marker (issue link + removal condition).

### Hard to describe / hard to name
- Detect: you cannot write the interface comment in 1-2 plain sentences; any short precise name fails; name has "and", "or", "Manager".
- Sev: H. Fix: it does two jobs; split, then name each.

## B. Names and types

### Vague or overloaded name
- Detect: `data`, `info`, `result` (in void methods), `status`, `flag`, `tmp`, `item`, `handle`; one identifier meaning two things (logical vs physical `block`); `grep -w` each core noun for diverging uses; booleans that are nouns.
- Exclude: loop `i` in short scope.
- Sev: H (W if the two meanings already collide). Fix: precise role name; one term per concept.

### Raw primitives for distinct ids and units
- Detect: functions with 2+ `uuid`/`string`/`number` params of different meaning; money as float; durations without unit in name.
- Sev: H. Fix: NewType/branded type; cents integer or decimal; `Ms` suffix.

### Escape hatch to silence a type error
- Detect: diff adds `any`, `as` on external data, `!`, `@ts-ignore`, `# type: ignore` without a code, `cast(...)`, `unwrap()`; config loosens `strict` or adds a global ignore.
- Sev: H. Fix: fix the type, or parse at the boundary (`type-driven-design.md`).

### Generic return / tuple soup
- Detect: return annotations `Tuple[...]`, `Dict[str, Any]`, `any`, `object`, `(a, b, c)` destructured by position at callers.
- Sev: N-H. Fix: dataclass/record/interface with named fields.

## C. Errors and behaviour

### Errors not defined away
- Detect: callers wrap the same call in try/except to handle "missing/empty/already exists"; `None` returned where `[]` would do; `delete` raising on absent.
- Sev: H. Fix: change semantics (ensure absent, empty collection, clamp).

### Masked error the caller needed
- Detect: `except Exception: return []/None/True`; `catch {}`; error logged then success toast; retry loop swallowing the last error.
- Sev: W. Fix: narrow type, propagate, or return an explicit failure; keep masking only where the caller cannot act.

### Floating promise or swallowed cancellation
- Detect: un-awaited async call or `.then` without `.catch` (`@typescript-eslint/no-floating-promises`); `runCatching`/`catch (e: Exception)` inside Kotlin `suspend` code; Rust `spawn` whose `JoinHandle` is dropped.
- Sev: W. Fix: await, or attach a handler that reports; rethrow `CancellationException`; join or supervise tasks (`error-handling.md`).

### Success reported without work
- Detect (run it):
```bash
grep -rn "toast.success\|setSubmitted(true)\|setConfirmed(true)" src/ -A6 -B12 | grep -L "await\|fetch\|mutate\|rpc"
```
Also: handler with no awaited call; optimistic update with no rollback; validated value never sent; flag checked in UI but not on server.
- Sev: W. Fix: wire the real call; assert in test that the network/mutation fired.

### Untested error path
- Detect: coverage report on `except`/`catch`/fallback lines; branches named `fallback`, `recover`.
- Sev: H. Fix: test that forces it, or delete the branch.

### Nonobvious code
- Detect: callback, listener, effect, signal handler, realtime subscription with no note of when/where/which thread it fires; function that returns while a task/thread/timer keeps running; declared type != allocated type.
- Sev: H. Fix: one-line contract comment at the handler; named types; `Reason:` where behaviour violates expectation.

## D. Comments (full rules `comments.md`)

### Comment repeats code
- Detect: comment whose content words are all in the adjacent identifiers; narration (`# increment i`). Self-test: could a stranger write it from the adjacent code?
- Exclude: prefixed breadcrumbs (`Invariant:`, `Reason:`...), pointers.
- Sev: N. Fix: delete or rewrite with different words that add meaning.

### Implementation detail in an interface doc
- Detect: public docstring names private helpers, RPC names, algorithm, internal config.
- Sev: H. Fix: move to body; if the doc cannot avoid it, the interface is shallow.

### Comment contradicts code / not updated
- Detect: diff changes code in a comment's scope but not the comment; units or defaults in doc differ from code; `git blame` comment older than body by a large margin.
- Sev: W. Fix: update or delete in the same diff.

### Bad markers
- Detect: `grep -rnE "TODO|FIXME|XXX|HACK"` without `(#NNN)`; referenced issue closed; commented-out code; `AI:`/`AIDEV` notes; author/date/history.
- Sev: H (agents chase closed-bug TODOs). Fix: open issue or delete; delete dead code.

## E. Dead weight and decay

### Dead code, unreachable branches, shipped/abandoned flags
- Detect: functions with zero references (`grep -rw name`); flag names whose rollout is 100% or 0% for a quarter; routes/edge functions/tables nothing calls (orphan sweep).
- Sev: H. Fix: delete; version control remembers.

### Unused dependency / half-migrated library
- Detect: for each manifest entry, `grep` an import; zero hits = flag. Also two libraries for one job (two HTTP clients, two date libs, two state managers).
- Sev: H. Fix: remove; finish or revert the migration.

### Half-migration
- Detect: old and new pattern coexist: `grep -c` both patterns; count of old > 0 while new in use; old config/keys/docs/scheduled jobs still present; new docs lack mention of retired path.
- Sev: H (worst state). Fix: convert all old uses, remove old path with its config, keys, docs, jobs; `refactoring.md`.

### Duplicated logic that diverged
- Detect: near-duplicate functions (similarity tool or `diff` of two candidates); same bug fix present in one copy only.
- Sev: W if diverged. Fix: single owner after reading both; test locks the chosen behaviour.

### Junk drawer
- Detect: `utils`/`helpers`/`common` files with unrelated imports; `*Manager/*Handler/*Processor` modules with >1 "and" in their purpose.
- Sev: N-H. Fix: relocate by capability; name by role.

### Prop/param bloat
- Detect: component/function >~7 params or props; drilling >3 levels (= pass-through variable).
- Sev: N. Fix: bundle cohesive params into a type; context object; split responsibilities.

### Inconsistent patterns
- Detect: count ways the repo performs one job (fetching, validation, error shape, logging). >1 with no migration plan.
- Sev: H. Fix: when in Rome; consolidate; add a checker.

### Tests/infra that verify nothing
- Detect: test framework with no test files; tests with no assertions (lint rule: expect/assert required); linter config with all rules off; CI step with `|| true` or ignored exit code; coverage gate excluding the changed files.
- Sev: W. Fix: make it execute and fail; check what actually ran.

### Stale docs and checklists
- Detect: README setup steps that no longer run; checklist items unticked for two quarters; long flat lists with no tiers.
- Detect (mechanical): extract code-span paths from all Markdown and test each exists; run each documented command or its `--help`; compare documented commands with the ones run manifests recorded; `git ls-files -ci --exclude-standard` and a search of ignored folders for scripts the docs cite.
- Sev: H (a wrong README costs an hour before it is distrusted). Fix: run the steps and correct them; do the item or delete it; tier long lists (blocking / important / nice-to-have).

### Code only the author can run
- Detect: input paths or run folders hard-coded in report scripts; a published number with no committed script behind it; scripts in a git-ignored data folder; tests that pass only with the author's local data and fail rather than skip without it; report scripts never executed by any test.
- Sev: H (W once someone needs to rerun). Fix: paths become arguments with the published run as default, named once; scripts move under the source tree with a smoke test; data tests skip with a reason; check from a copy of `git ls-files`.

### Generated-code smell (agent output)
- Detect: new generic helper next to an existing equivalent; defensive branches never reachable; high cyclomatic complexity; verbose comments restating code.
- Sev: H. Fix: when in Rome; delete; flatten.

## F. Correctness traps (pass tests, wrong later)
- Async races: state set after unmount, listeners registered twice, double-submit on payment or booking forms. Detect: effect without cleanup, submit handler without an in-flight guard or server-side dedupe. Sev: W.
- Dependency lists in reactive code (e.g. React `useEffect`) missing or over-broad: one gives stale reads, the other loops. Detect: lint rule for exhaustive deps. Sev: W.
- Catch blocks that catch a broader class than intended or rethrow nothing useful. Sev: H.
- Off-by-one at boundaries: pagination, date ranges, batch windows. Detect: test the first, last and empty page or window. Sev: W.
- Floating-point money; use a decimal type or integer cents (see raw primitives, section B). Sev: W.
- Concurrency: shared state written from more than one thread or task with no named guard; check-then-act across an `await` or between two locked calls; a lock held across `await` or I/O; a spawned task, thread or promise with no owner (dropped `create_task` result, floating promise, `GlobalScope.launch`, dropped `JoinHandle`); an unbounded queue or uncapped `gather`/`Promise.all` fan-out; a catch-all that swallows cancellation. Detect: grep the diff for `create_task`, `launch`, `spawn`, `new Thread`, `Promise.all`, `gather` and new module-level mutable state; check each has an owner, a bound and a guard. Sev: W. Depth: `concurrency`.
- Integer ids or amounts above 2^53 passed through `JSON.parse`/`Number()`; Rust arithmetic that wraps in release builds; NumPy fixed-width sums. Detect: id and amount types across the boundary. Sev: W (`language-traps.md`).
- File saved by overwriting in place. Detect: `open(path, "w")`/`writeFile(path)` on user documents or state files. Sev: W. Fix: temp file, fsync, `os.replace`/rename (`language-traps.md`).
- Timezone handling that works only in the author's zone. Detect: tests run under a non-local `TZ`; naive datetimes in stored data. Sev: W.

### Memory: growth nobody bounds, lifetimes nobody ends
Leaks pass every test and surface days later as a crash or an OOM kill. Per-runtime detail: `performance` → `references/memory-and-gc.md`.
- Unbounded growth: a cache, memo, `Map`/dict keyed by id, user or request, queue or buffer with no size limit and no eviction. Detect: new module- or class-level collection written in a request, event or loop path. Sev: W in long-lived processes (servers, workers, desktop apps), H elsewhere.
- Lifetime with no owner: `addEventListener`, `.on(`, `subscribe(`, `setInterval`, a spawned task or thread with no matching removal, unsubscribe, clear, cancel or join; a React effect that subscribes without returning a cleanup. Detect: grep the diff for the add call and its pair. Sev: W.
- Python: `@lru_cache`/`@cache` on a method (holds `self`, Ruff `B019`); exceptions or tracebacks stored in long-lived structures; `maxsize=None` on a cache keyed by user input. Sev: W.
- Rust: `Rc`/`Arc` parent-child links in both directions without `Weak`; `mem::forget`/`Box::leak` outside one-time setup. Sev: W.
- C: an early `return` between allocations instead of the cleanup path; `x = realloc(x, n)`; `malloc(n * size)` with unchecked `n`; no stated owner for a returned pointer. Sev: W.
- Whole-input loading where streaming would do: `read()` / `readFileSync` / `pd.read_csv` / `fetch().json()` on input whose size the code does not control. Sev: H, W when the input is user-supplied or unbounded.
- Fix: a bound with eviction, an owner that ends the lifetime (cleanup, `AbortController`, context manager, `Drop`, `using`), or a stream.

## G. Review process checks
- "How will I know this works in production?": new behaviour adds an event field or span. Missing = H.
- Optimisation without reference-equivalence test and before/after benchmark (incl. memory) = H.
- Cyclomatic >10 on new code = H; >5 = N.

## Detect: pass order for a review agent
1. Success-without-work grep and "what actually executed" check (CI, tests, linter).
2. Diff scope: files touched vs files that co-change historically.
3. New patterns vs existing patterns (when in Rome); two-ways count.
4. Manifest vs imports; orphan symbols; flag rollout.
5. Interface changes: leakage, overexposure, pass-through, doc contract.
6. Error handling: masked, untested, caught-too-broad.
6a. Memory: every new collection has a bound, every new listener, subscription, timer and task has its pair, large inputs stream (section F).
6b. Concurrency: every new task has an owner, every shared write a guard, every fan-out a cap, every external wait a deadline (section F; `concurrency`).
7. Names/types for new identifiers.
8. Comments: markers, repeats, stale, interface docs.
9. Output: group W then H then N, `file:line`, fix; state scope read.

## Further depth
Ousterhout ch1 red-flag summary and each chapter's "taking it too far"; Richards & Ford ch3, ch6, ch8; Reilly ch6 (half-migrations).
