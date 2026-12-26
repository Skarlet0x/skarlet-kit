# Comments and doc comments

Two rule sets (A for AI-facing breadcrumbs, B for human-facing interface contracts), a selection policy, then evidence, examples, edge cases and detection. Sources: Ousterhout ch12-16; the studies cited under Evidence.

## Rule set A: AI-facing (implementation code)
- A1. Comment only where a missing comment would cause a wrong change.
- A2. Format `Prefix: claim` with `Invariant:`, `Reason:`, `Risk:`, `Boundary:`, `Compatibility:`, `Workaround:`, `Units:` or `TODO(#issue):`.
- A3. One fact per comment, about 120 characters.
- A4. Repo-wide or directory-wide facts live in `CLAUDE.md` or `.claude/rules/`, not repeated inline.
- A5. `Workaround:` and `Compatibility:` cite an issue, spec or vendor bug id.
- A6. Only `TODO(#issue):` with an open issue; no bare TODO/FIXME/XXX/HACK.
- A7. No narration, history, author/date, review talk, commented-out code, agent-addressed notes (`AI:`, `AIDEV-*`), shouting or "may be outdated" hedges.
- A8. Update or delete every comment in the scope of changed code, in the same diff.

## Rule set B: human-facing (interfaces and explanations)
- B1. Every public or exported item has a native doc comment (docstring, JSDoc/TSDoc, rustdoc, Doxygen).
- B2. The summary is one sentence: what, not how.
- B3. Contract sections where they apply: parameters (meaning, units, range, inclusive/exclusive bounds, what null or empty means), returns with ownership, errors, side effects, thread-safety, preconditions and dependencies between arguments, surprising complexity. Describe what a value represents, not who sets it.
- B4. Do not restate the signature; undocumented trivial accessors are fine.
- B5. A 1-3 sentence module header when the name does not state the purpose.
- B6. Implementation "why" comments run to about 3 lines; longer goes to ARCHITECTURE/DECISIONS or an issue, linked.
- B7. Published library APIs get a runnable example (doctest where possible).
- B8. A5-A8 apply here too.

Self-test for both sets (Ousterhout ch13): delete a comment that someone who has never seen the code could write from the adjacent code. A comment that has to be long, or has to describe the implementation, signals a design problem.

## Evidence that sets priorities
- Harm = wrong comments, not long ones. Comments taken from passing solutions raised pass@1 by 17.2%; comments written for a different problem cut it by 20.8% (arXiv 2609.09242). Wrong docs hurt, missing ones barely matter. Misleading cues cost about 23%.
- Commented-out defective code raised defects in Copilot/Cursor output by up to 58% (FSE 2026). Agent sessions chasing `TODO/FIXME(bug)` references used 77% more tokens and 105% more wait time, and 41% of those detours chased closed bugs (Google, Nov 2026). Agents follow stale docs even after noticing the contradiction, and comments persist and steer later agents.
- Interface contracts help both audiences: units, errors, side effects and invariants are what style guides require (Google Python, PEP 257, Rust API guidelines) and what helps automated bug fixing (ICPC 2026). No study measures comment length, so the one-sentence cap is policy, not evidence *(derived)*; the "only non-obvious" filter has support.
- Consequence: priority order = correctness of existing comments > no bad markers > contracts on public interfaces > breadcrumbs > anything else.

## Kinds of comment and which rule set owns them (Ousterhout ch13)
| Kind | Rule | Set |
|---|---|---|
| Interface (class, function, module) | every public one; behaviour as caller sees it; no internals | B |
| Data member (field, column, config key) | units, bounds, null meaning, invariants, what missing entry means | B |
| Implementation, inside body | rare; why/risk, not how | A (B6 up to ~3 lines) |
| Cross-module | one discoverable home; one-line pointer at each dependent site | A pointer |
| Local variable | only if live across a large span | rare |
- Place next to the body, not in a header or commit log (ch16). Narrowest scope; farther from code = more abstract.
- One home per decision, pointers elsewhere: stale pointer fails visibly (target missing), stale copy fails silently (ch16).
- Never restate a callee's behaviour at the call site; link external docs, do not copy.

## Selection policy (decide first)
1. Read project `CLAUDE.md` `Comments: ai | human | both`. When no value is set, match the surrounding code's comment density, naming and idiom; `both` then applies to new modules (B on public interfaces and module headers, A elsewhere). When a value is set, apply it.
2. Check path-scoped `.claude/rules/` and the user's instruction. Precedence: user instruction > path-scoped rules > project setting > default.
3. Existing documented docstring style in the file wins on format.
4. File-type overrides: generated/vendored = never edit; tests = name carries intent, `Reason:` only for non-obvious fixtures; migrations = `Reason:` + `Compatibility:`; config = A.
5. Apply:
   - `both`: B on public/exported interfaces + module headers; A elsewhere.
   - `ai`: A everywhere; B1-B4 on published library APIs.
   - `human`: B everywhere; prefixes optional.
- Open point *(derived)*: Ousterhout also wants an abstract intent comment before each major block of a long function and per-iteration comments on complex loops. Default here: prefer extracting and naming; allow block-intent comments only in `human` mode.
- Exported vs public: exported across a package/module boundary or called from another deployable. Internal-only helpers get A only.

## Rule set B in practice (interface contracts)
Checklist for every public function/class/schema column. Write only those that apply; use words different from the name.
- Meaning to a caller (1 sentence, what not how).
- Params: units, range, inclusive/exclusive bounds, what null/empty/zero means, inter-argument constraints.
- Returns: meaning, units, ownership (who frees/closes), what "none" means, ordering guarantee.
- Errors/exceptions raised and when; declared limitations (not idempotent, not thread-safe, single-threaded).
- Side effects: I/O, mutation, global state, background work left running.
- Preconditions (must call X first), invariants ("never empty"), complexity only if surprising.
- Maps: what keys and values are; what a missing key means.
- Describe what a value represents (noun), not who toggles it.

Example, weak -> strong:
```python
def window(start, end):
    """Returns the window."""        # weak: restates name
def window(start, end):
    """Rows in [start, end) by event time (UTC seconds). Empty if end <= start; never raises on a gap.
    Returned list is a copy; caller owns it."""   # strong
```
Column comment (Postgres): `comment on column t.amount is 'Cents, integer, >=0; null = not yet priced'`.
- Module header (B5): 1-3 sentences only when the file name does not state its purpose.
- B7 runnable example for published APIs with non-obvious usage; doctest where possible.
- Interface docs DO say "what" at an abstract level. The "rename instead of comment" and "why not what" advice applies only to implementation comments (Ousterhout ch12).

## Rule set A in practice (breadcrumbs)
Format `Prefix: claim`, one fact, ~120 chars, on the line it governs.

| Prefix | Use for | Example |
|---|---|---|
| Invariant | always-true condition others rely on | `# Invariant: queue is sorted by due_at ascending.` |
| Reason | why non-obvious code exists | `# Reason: provider rejects empty arrays, send omitted key.` |
| Risk | what breaks if changed | `# Risk: changing the order breaks idempotency keys.` |
| Boundary | trust/validation edge | `# Boundary: input is untrusted until parse() returns.` |
| Compatibility | supports older data/clients | `# Compatibility: v1 clients send ids as strings (#412).` |
| Workaround | external bug | `# Workaround: vendor bug 8812, remove after 3.2.` |
| Units | numeric meaning | `# Units: milliseconds since epoch.` |
| TODO(#n) | tracked debt, issue open | `# TODO(#98): replace after migration 14 ships.` |

- Test for inclusion (A1): if this line were absent, would a competent editor plausibly make a wrong change? No -> delete.
- Repo-wide facts (naming rule, banned API) go in `CLAUDE.md`/`.claude/rules/` once (A4); inline only a pointer.
- Cross-module pointer: `# See ARCHITECTURE.md#billing-flow` (checkable; a CI check resolves `(ARCHITECTURE|DECISIONS)\.md#[\w-]+` to file and heading, see `architecture-review` → `references/fitness-functions.md`) *(derived)*.
- Where several files must change together (status enum + tables + labels), prefer an exhaustiveness test over an "also update" comment; if a comment, put it at the one place the editor must touch.
- Never write: narration, history ("now", "fixed"), author/date, review talk, commented-out code, `AI:`/`AIDEV-*` unless repo opted in, shouting, "may be outdated".
- Hard constraints belong in hooks or tests, not "do not touch" comments.

## Writing procedure
1. Design first: interface comment + signature, judge it (long, or must mention internals = redesign) (ch15).
2. Write bodies; add A breadcrumbs only for items passing A1.
3. Before finishing, list every comment in scope of changed lines; update or delete (A8, ch16.5).
4. Run self-test on each comment: could someone who never saw the code write it from the adjacent code? Yes -> delete.
5. Bug-fix site: `Reason:` + issue id; do not tell the story (ch13.6).

## Language mapping (formats only)
Python docstring Args/Returns/Raises (Google or PEP 257 imperative summary); TS/JS TSDoc `@param/@returns/@throws`; Rust `# Errors`, `# Panics`, `# Safety`; C/C++ Doxygen; SQL column/table `COMMENT`. Linters: pydocstyle/ruff `D`, eslint-plugin-jsdoc, `missing_docs`.

## Pitfalls
- Hedging comments ("probably", "might be outdated") feed agents ambiguity and persist.
- A5 skipped: a `Workaround:` with no issue id cannot be retired.
- Instruction-style comments to the agent get followed or become an injection vector; put policy in CLAUDE.md.
- Over-documenting trivial accessors; B4 allows none.
- Docstring copied from a sibling function: wrong-problem comments hurt most, so rewrite each one.
- Converting every `#` to a prefix mechanically: A1 says delete first, prefix second.
- Migration files get `Reason:` + `Compatibility:` even though tests don't.

## Comments that excuse a shortcut
A comment admitting that the real fix is a different one ("the proper fix would be", "quick workaround", "to keep the change small") is a finding about the code, not the comment. Later sessions read it as an accepted design and copy it.
- Make the real fix when it is within the request. Otherwise open an issue with the consequence, keep one `TODO(#n):`, and name the shortcut in the handoff.
- Deleting the comment and keeping the shortcut is worse: the only trace of the problem is gone.
- A workaround for someone else's bug is fine and carries its link (A5).

## Detect
| Symptom | Check | Cause -> fix |
|---|---|---|
| Bare markers | `grep -rnE "(TODO\|FIXME\|XXX\|HACK)" -- ':!*.md' \| grep -vE "TODO\(#[0-9]+\)"` | no issue -> open issue or delete |
| TODO references closed issue | extract ids, `gh issue view N --json state` | stale -> delete comment |
| Comment excusing a shortcut | `grep -rnEi "(proper\|real\|right\|better\|cleaner) (fix\|solution) (would\|is to)\|(quick\|temporary) (fix\|hack\|workaround)"` | known problem left in -> fix it, or issue plus `TODO(#n)` |
| Commented-out code | grep comment lines ending `;`/`)` or starting with keywords (`return`, `if`, `def`) | dead code -> delete |
| Agent-addressed notes | `grep -rnE "AI:\|LLM:\|AIDEV-"` | policy leak -> move to CLAUDE.md or delete |
| History/author/date | `grep -rnEi "added by\|fixed\|// now \|20[0-9]{2}-[0-9]{2}"` in comments | changelog in code -> delete |
| Public item without doc | doc linter (`ruff D1xx`, jsdoc require, `missing_docs`) | add B contract |
| Doc restates signature | docstring words subset of name+param names | delete or add units/null/errors |
| Doc names internals | docstring mentions private symbols, algorithm names | impl leak -> move to body or redesign |
| Doc and code disagree | diff touches function but not its docstring; compare defaults/units/raises with code | stale -> update same diff |
| Comment far over ~120 chars or 2+ sentences in A mode | line-length + sentence count | split fact or move to ARCHITECTURE/DECISIONS |
| Same note in several files | `grep -rF "<phrase>"` multiple hits | A4 -> move to CLAUDE.md/rules, leave pointer |
| Pointer rot | extract `*.md#anchor`, check file and heading exist | CI check |
| Workaround without id | `grep -rn "Workaround:\|Compatibility:" \| grep -vE "#[0-9]+\|http\|bug"` | A5 -> add id |
| Edit in generated/vendored file | diff path vs generator list | change the generator |

## Further depth
Ousterhout ch12 (why), ch13 (what), ch15 (comments first), ch16 (maintaining).
