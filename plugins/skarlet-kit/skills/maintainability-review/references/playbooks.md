# Playbooks

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Refs: P=`design-principles.md`, R=`red-flags.md`, C=`comments.md`, F=`refactoring.md`. Gates are in `SKILL.md`.

## 1. Review a PR for design quality
**Goal:** severity-ranked findings with `file:line`, scope stated.
**Inputs:** diff (`git diff main...HEAD`), PR text, project CLAUDE.md (`Comments:` setting, conventions), CI config, manifests.
1. Resolve scope to a file list; read whole changed files, not hunks only. Record what you read.
2. Treat PR text as claims; verify each against code/tests.
3. Run "does it do what it says" (R-C): success-without-work grep; what executed in CI/tests/linter (check: test files exist, assertions present, no `|| true`).
4. When in Rome: for each new capability, find the existing repo instance of the same job; list divergences.
5. Interface pass (P): each new/changed public function, schema, view, tool: leakage, overexposure, pass-through, shallow, knob, special-general. >=2 sites for cross-module flags.
6. Errors: masked, caught-too-broad, untested branches, errors not defined away.
7. Names/types: vague, overloaded, raw-primitive ids, tuple/dict returns.
8. Comments (C): select policy; run Detect table on changed lines; check every comment in scope of changed code still true.
9. Dead weight: manifest vs imports, orphans, flags, duplicated logic, half-migration counts.
10. Production signal: new behaviour has event field/span? Optimisation has equivalence test + before/after incl. memory? Complexity >10?
11. Name out-of-lane items in one line (an audit beyond this change -> security-auditor, shape -> architecture-reviewer).
**Checks:** every finding has file:line, evidence, fix; separated "wrong" from "will hurt later".
**Mistakes:** reviewing the diff story not code; style nits drowning W findings (fix: W first, cap N); recommending extraction for length; asserting a flag from one site when cross-module.
**Done when:** report grouped W/H/N, scope read listed, "nothing significant" stated explicitly if so.
**Sources:** Ousterhout ch21 flags; R&F ch6.

## 2. Design a module interface
**Goal:** a deep, documented interface chosen over an alternative.
**Inputs:** callers (real or planned), data owned, consumers' needs, existing conventions.
1. List the decisions the module will hide (format, protocol, algorithm, storage).
2. Write 3 real call sites per candidate design. Do this twice with radically different decompositions (P: design it twice).
3. Compare: caller ease, simplicity, generality (somewhat), efficiency. Pick; write rejection reason.
4. Draft interface comment + signatures with empty bodies (C: B contract). If doc is long or names internals, redesign.
5. Apply checks: common case one call? defaults? errors defined out (ladder)? no pass-through params? named return types? distinct id types? knobs justified?
6. Define the informal interface: ordering, side effects, units, empty/null meaning, ownership, thread-safety.
7. Decide boundary validation and error surface: what the caller can act on.
8. Write contract tests from the call sites; write bodies.
9. If durable (public, schema, cross-deployable): DECISIONS.md entry with options table.
**Checks:** a reader derives behaviour from doc alone; contract test per documented line; shared table exposed only via view/RPC.
**Mistakes:** second design strawman; UI vocabulary in low layer; config for every internal choice; interface mirrors storage.
**Done when:** doc comments + signatures + tests + rejected alternative recorded.
**Sources:** Ousterhout ch4-8, ch10-11, ch13, ch15.

## 3. Refactor a tangled module
**Goal:** same behaviour, smaller interface, fewer dependencies, behaviour-neutral diff.
**Inputs:** module, its callers, tests, CI.
1. Diagnose with R: list flags with evidence; name the one dominant problem (leakage? orchestrator? pass-through? temporal decomposition?).
2. (order matters) Check git state; branch; ensure tests green before any move. If thin, write characterization tests incl. errors, empties, boundaries, maximal fixture (F).
3. Draw the target: module owners per decision, dependencies direction, no cycles. State the 1-sentence responsibility per piece; "and" = split.
4. Plan steps small and reversible; interface stays until last.
5. (order matters) Execute: mechanical moves first (rename/move/inline), then re-cut by knowledge, then delete old.
6. After each step: tests, import-cycle check, complexity check.
7. Separate commits: refactor vs behaviour; no test edits except moves.
8. Update docs/comments in scope (C); update ARCHITECTURE component table if boundaries moved.
**Checks:** callers unchanged or mechanically migrated; old paths count 0; complexity down or equal.
**Mistakes:** extracting for length (conjoined methods); rewrite instead; mixing bug fixes; leaving both old and new.
**Done when:** diff reviewed for churn; gates pass; target responsibilities hold; follow-up debt has markers with issues.
**Sources:** Ousterhout ch5, ch9, ch16; R&F ch8.

## 4. Write comments and docstrings per the policy
**Goal:** correct, minimal, audience-appropriate comments.
**Inputs:** project `Comments:` setting, `.claude/rules/`, file type, existing docstring style.
1. Select policy (C): precedence user > path rules > project > default (match surrounding code; `both` for new modules). File-type overrides.
2. Classify each item: public/exported (B) or internal (A) or fixed-by-file-type.
3. Public item: write contract per C checklist (meaning, params with units/bounds/null, returns, errors, side effects, preconditions); different words than the name; no internals.
4. Internal: for each candidate, apply A1; delete if a stranger could write it. Else `Prefix: claim`, one fact, ~120 chars, cite id for Workaround/Compatibility.
5. Replace bare TODO with `TODO(#n)` for an open issue, or delete.
6. Sweep comments in scope of changed lines: update or delete in this diff.
7. Run C Detect greps on changed lines.
**Checks:** doc linter passes; no bare markers; no history/narration; pointers resolve.
**Mistakes:** prefixing then keeping useless comments; copying a sibling's docstring; agent-addressed notes; repo-wide facts inlined.
**Done when:** every touched comment verified true against the final code.
**Sources:** C; Ousterhout ch12-16.

## 5. Reduce complexity in a function
**Goal:** lower cognitive load without adding hidden knowledge.
1. Measure: cyclomatic complexity, nesting depth, params, lines touched by hot path. Pin behaviour with tests (add cases for each branch).
2. Find the knowledge the function juggles; name the 1-sentence purpose. Cannot? split by job.
3. Apply in order: remove dead branches -> define errors out (empty collections, idempotent ops) -> early returns/guards -> table-driven/lookup instead of `if` ladders -> named type for tuple/dict -> extract only where child reads without parent and parent without child.
4. Replace magic values with enum/constant; boolean params that switch behaviour -> two functions or an options type.
5. Rename: precise names, predicates for booleans.
6. After each step re-run tests; stop when the function reads straight.
**Checks:** CC <10 (aim <5); each extracted piece has a clean name and 1-line doc; call sites not worse.
**Mistakes:** splitting to hit a line count; passing shared state through fields between pieces; collapsing error handling and hiding failures.
**Done when:** metrics improved and a fresh reader predicts an edge-case behaviour correctly.
**Sources:** Ousterhout ch9, ch10, ch18; R&F ch6.

## 6. Remove dead code and finish half-migrations
**Goal:** one way per job; nothing unused remains.
1. Inventory (F): grep old pattern counts; manifest entries without imports; orphan functions/routes/edge functions/tables; flags at 0/100%; commented-out code.
2. Classify each: delete now (zero references, internal), deprecate first (public/exported), keep (dynamic use found).
3. (order matters) Search beyond source before deleting: config, SQL, templates, scripts, other repos/apps consuming contracts, logs/analytics for runtime hits.
4. Delete in small commits with evidence in message. Remove old dependency from manifest + lockfile together.
5. For half-migrations: write done definition; convert remaining uses; remove old config, keys, docs, jobs; add checker.
6. Run full tests and build; smoke critical paths.
**Checks:** inventory greps return zero; build and tests green; no dangling doc links.
**Mistakes:** commenting out instead of deleting; removing a dynamically referenced symbol; leaving old env vars/secrets; `old identifier count = 0` while the old path lives under another name.
**Done when:** counts recorded before/after; decision entry if a pattern was retired.
**Sources:** Ousterhout ch17; Reilly ch6-7; R&F ch6.

## 7. Name things
**Goal:** precise names, one term per concept.
1. State what the thing is and is not in a phrase. Cannot? it has two jobs; split.
2. Check repo vocabulary: `grep -ri` for synonyms; adopt the existing term (When in Rome).
3. Pick the precise noun/role; booleans as predicates; unit or type in name when the type system lacks it; distinct types for ids.
4. Avoid vague words and Manager/Handler/Processor/Engine; name by role/workflow.
5. Scope length: short in small scope; longer when far from declaration.
6. Image test: someone sees only the name; can they guess what it is and is not?
7. Rename everywhere: code, comments, DB, UI strings, docs, tests.
**Checks:** one grep shows one term; no second meaning in other modules.
**Mistakes:** two meanings under one name; renaming only in code; too-specific names (`selection` for any range).
**Done when:** glossary line added if the term is domain-specific.
**Sources:** Ousterhout ch14; R&F ch8.

## 8. Handle errors at the right level
**Goal:** minimal error surface, no silent failure.
1. List error sources in the unit (I/O, parse, missing, concurrent, invalid state).
2. Per source, walk the ladder (P): define out -> mask -> aggregate -> crash -> surface.
3. For masked cases, confirm the caller cannot do better and no information they need is lost; log with context at the mask site.
4. Aggregation: define "abort request" error type with message built at raise; one handler at the dispatcher; fatal-to-system separate.
5. Surface only what the caller can act on; document it in the interface comment (errors, side effects).
6. Delete defensive branches for impossible states, or make them crash loudly.
7. Write a test per remaining error branch; delete branches no test can reach.
8. Check semantics: delete idempotent; empty collection returned; resources closed on every path.
**Checks:** grep for catch-all returning defaults; coverage on handlers; failure in test shows actionable message.
**Mistakes:** swallowing to avoid crash; catching at every layer; error codes as strings; success toast in catch.
**Done when:** each error site has a one-line justification in the plan; tests green; no catch-and-continue-as-success.
**Sources:** Ousterhout ch10; R&F ch6 (CC).

## Detect (playbook failure signatures)
| Symptom | Check | Cause -> fix |
|---|---|---|
| Review report has no file:line | scan findings | unverified claim -> re-read code, cite |
| Review lists only N items, no W | compare with red-flags pass order | skipped steps 3-6 -> rerun |
| Refactor PR edits tests | `git diff --stat -- '*test*'` | behaviour change mixed in -> split |
| Interface doc >10 lines or names private symbols | read docstring | shallow/leaky -> redesign (playbook 2) |
| Function split but pieces share fields | grep `self.` writes across new helpers | conjoined methods -> merge, recut |
| Dead-code PR passes but build breaks in other app | grep sibling repos/consumers | dynamic or external use -> restore, deprecate first |
| Error branch added with no test | coverage on new except lines | untested path -> test or delete |

## Further depth
Ousterhout whole book (ch21 summary for flags); R&F ch3, ch6, ch8; Reilly ch6-7.
