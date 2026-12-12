# Design principles: decisions behind module and code design

Symptoms and detection recipes per flag: `red-flags.md`. Applies at function, file, package, service scale. Marker *(derived)* = my inference.

## Complexity
- Three symptoms, by danger: change amplification < cognitive load < **unknown unknowns** (reader cannot tell what to touch). Only tests, exhaustiveness checks and single-source-of-truth cure the third (Ousterhout ch2).
- Two causes: dependencies, obscurity. Fix whichever the diff adds.
- Weight by touch frequency: hot-path wart > hidden corner nobody edits.
- Fewer lines != simpler. Reject a "shorter" diff that adds hidden knowledge per line.
- Zero tolerance per increment; no "clean later" batch.
- Essential vs accidental: only accidental is removable. Generated code tends to brute force, so accidental complexity; check cyclomatic complexity on it (R&F ch6).
- "Needs extensive docs" is itself a flag: redesign before documenting.

## Strategic vs tactical
- Default strategic: each change leaves the area looking designed-with-this-change. Reject "smallest patch" when it adds a special case beside old ones (Ousterhout ch3, ch16).
- Tactical allowed only for: throwaway spike, one-shot script, timeboxed experiment with stated exit.
- Deliberate shortcut = debt marker: open issue link + removal condition. Unlabelled shortcut = hidden defect.
- Increments should be abstractions, not features (ch19). Investment: small, continuous, never a deferred rewrite.
- Solo dev: the tactical tornado is you in three months.

## Deep modules
- Interface = formal (signature) + informal (meaning, ordering, side effects, units, empty/null behaviour, ownership). Informal part is larger and only comments carry it; unwritten = no abstraction (ch4, ch12).
- Procedure: write caller code first (3 real usages). Common case must be 1 call, few lines. Rare case opts in. Defaults for everything.
- Measure depth: interface-doc lines vs body lines. Deep = short doc, long body.
- Wrapper whose doc exceeds its body: inline it.
- Classitis: class per noun, trivial each. Rules like "split functions over N lines" manufacture shallow pieces. Never extract for length alone.
- Don't over-deepen: expose a decision when callers genuinely vary it, narrowly.
- Make the common case trivial; do not make callers opt out of the rare case (the three-object file-open example, ch4).

## Information hiding
- One module owns each design decision (format, protocol, layout, algorithm). Same decision in two modules = leakage.
- **Back-door leakage** (two modules share format knowledge with no interface; two apps read one table) is worse than interface leakage: nothing links them (ch5). Shared Postgres table => owner module + views/RPCs as the contract + contract test; each view documents units, null meaning, meaning of a missing row.
- **Temporal decomposition** (read -> parse -> validate -> write as separate modules) smears one format decision. Re-cut by knowledge: one module reads and writes the format.
- Fix order for leakage: merge readers/writers -> extract a shared module with narrow interface -> if separate deployables, explicit contract (view/RPC/schema + test).
- **Overexposure:** common case forces rare options; getter returns the backing mutable collection. Return copies/read-only views.
- Verify: change the hidden decision on a branch; if >1 module changes, hiding failed.

## General-purpose, somewhat
- Interface general (range, sink, callback-free data), implementation sized to today's need (ch6).
- Calibrate with three questions: simplest interface covering all current needs? how many situations use it? easy for today's caller? (Too many glue helpers at call sites = too general.)
- Reconciles with "no speculative abstraction": ban speculative *capability*, not general *shape*. Test: does the general form have fewer parameters and special cases? Then keep.
- Smell: UI/caller vocabulary in a low layer (`deleteSelectedText`) -> `delete(range)`.
- Push special-purpose code up to the caller side; keep the general mechanism clean (ch9: undo history vs UI actions).

## Layering and pass-through
- Each layer must offer a different abstraction. Same-signature forwarding layer = remove, expose lower layer, or redistribute responsibility (ch7).
- Exclusions: dispatchers, framework-mandated signatures, adapters across a real boundary, decorators only after asking whether it belongs in the base.
- Pass-through variable (same param in 3+ signatures, intermediates only forward):

| Option | Use when | Risk |
|---|---|---|
| Move use to the layer that has it | one real consumer | interface change |
| Context object, created once, immutable, narrow | cross-cutting (request id, clock, tenant, config) | grab-bag drift |
| Object already passed everywhere | reaches both ends | coupling |
| Global/singleton | almost never | blocks two instances in tests; hidden dependency |

## Pull complexity down
- Config-parameter test: does the caller know something the module cannot? No -> compute it. Option every caller sets the same = delete (ch8).
- Each new env var/flag needs a one-line justification of what only the caller knows.
- Guard: do not hide policy callers need (deadlines, user-chosen units).

## Together or apart
- Combine when: shared knowledge; always used together; merged interface simpler; non-trivial duplicated snippet with simple signature (1-2 duplicate lines: leave); cannot read one without the other (ch9).
- Separate when: general vs special-purpose; independent use; different layers.
- Extract from long function only if child readable without parent and parent readable without opening child. Else conjoined methods = failed split.
- Cohesion test: if splitting forces the halves to call each other for one job, keep together (Constantine via R&F ch3) *(derived paraphrase)*.
- Component responsibility statement: one sentence, no "and/also"; commas and conjunctions = too much (R&F ch8).
- Names ending Manager/Handler/Processor/Engine/Controller/Supervisor, or Entity+Manager = dumping ground (entity trap).

## Define errors out of existence
Decision ladder at each error, stop at first yes:
1. Change semantics so it cannot occur: delete = ensure absent (idempotent); slice clamps; return empty collection not None; selection always exists, maybe empty.
2. Mask low where the caller cannot do better (transport retry, reopen).
3. Aggregate: many same-base failures propagate to one top-level handler per request ("abort this request" exception distinct from fatal-to-system). Handler placement: where it catches the most, narrow in type, high in position. This qualifies "catch near the failure".
4. Crash with clear diagnostic via one wrapper: OOM, broken internal invariant, cannot bind the only port. Good for desktop tools; wrong for replicated/stateful services.
5. Else surface as part of the interface, documented.
- Guard: never mask what the caller needs to act on (swallowed network layer turned an outage into "no data").
- Test rule: every error branch executed by a test or deleted ("code that never ran is likely wrong", ch10).
- Catch broader than intended / catch-and-continue-as-success: see `red-flags.md`.

## Design it twice
- Interface, schema, event format, agent tool signature: sketch 2 radically different decompositions (split vs merge, push vs pull, sync vs batch). Compare by caller code first, then simplicity, generality, efficiency (ch11).
- Strawman second design = not done. Record rejected option in DECISIONS.md if durable.
- Skip for private one-shape helpers. Budget 1-2 h per class-size interface.

## Numbers worth having (R&F ch3, ch6)
- Cyclomatic complexity: flag 10, target <5 new/generated code. Prompt to look, not a verdict (cannot split essential/accidental).
- Instability I = Ce/(Ce+Ca). Stable (low I) modules should be abstract; concrete code lives at high I. Distance from main sequence flags zones of pain (stable and concrete) and uselessness.
- Package cycles: 0. Cohesion ladder best->worst: functional, sequential, communicational, procedural, temporal, logical, coincidental. `utils`/`helpers` = logical/coincidental.
- Metrics gamed: coverage without assertions, splitting a function to lower CC. Counter with fitness functions (layer rule, no cycles, every test asserts, orphan finder).
- Fitness functions guard important-but-not-urgent properties; run in CI.

## Connascence: weaken and localise
Rule: convert strong -> weak; strong forms only within one module; weaker as distance grows (R&F ch3).

| Smell in code | Form | Weaken to |
|---|---|---|
| magic number/string status | meaning | enum/constant |
| positional args, tuple returns | position | keyword args, named record |
| encoder and decoder in different modules | algorithm | one owner + round-trip test |
| init-before-use, call ordering | execution | builder/explicit state |
| min/max pair changing together | value | value object |
| shared mutable instance | identity | pass values |
- Stamp coupling: callee returns 45 fields, caller needs 2 -> return needed fields only (view/selector).
- Temporal coupling invisible to tools: write it in the workflow doc.
- Demeter: orchestrator triggering 3+ downstream effects knows too much -> push into receivers or emit an event. Redistributes coupling, does not delete it.
- Static forms visible in code; dynamic (timing, identity) are the cross-service killers.

## Naming
- Image test: reader sees the name alone, can guess what it is and is not (ch14).
- Ban vague: data, info, result, status, count, item, temp, flag, handle, manager, util. Name the role.
- Booleans are predicates. Units in name or type (`timeoutMs`, `priceCents`).
- One concept = one name repo-wide; one name never two concepts (the `block` bug cost six months).
- Name length scales with declaration-to-use distance; `i` in 3 lines fine.
- Cannot pick a short precise name => two jobs; split first.
- Distinct types for distinct ids (user_id/profile_id/org_id all uuid): `NewType`/branded/newtype *(derived)*.

## Consistency and "when in Rome"
- Before adding code for a job the repo does (fetch, validate, errors, logging): find one existing instance, match it. Agents default to generic idioms *(derived)*.
- New convention only with new information and converting every old use; no trace of the old (ch17). Otherwise it is a half-migration.
- Enforce with a checker in commit/CI, not reviewer memory.
- Don't force dissimilar things into one pattern.

## Obvious code
- Obvious = first guess right, judged by a reader who did not write it. Reviewer says not obvious => it is not (ch18).
- Hurts: handler/callback/effect with no doc of when and on which thread it fires; tuple or `Dict[str, Any]` returns; behaviour violating expectation (returns while a task keeps running); declared type != actual type.
- Compensate with a named type or one-line `Reason:`/contract comment.

## Comments as design tool
Write interface comment + signatures first, judge, then body (ch15). Long or implementation-describing doc = redesign. Rules: `comments.md`.

## Archetypes
| Task | Default | First upgrade |
|---|---|---|
| Small change in existing module | match local pattern; smallest deep interface | extract at 2nd real caller |
| New public API/edge function | design twice; doc comment first; contract test | versioned contract |
| Module reading+writing a format | one owner, both directions | round-trip test with maximal fixture |
| Table shared by apps | owner + views/RPCs | per-view contract test |
| Config sprawl | compute defaults; caller-owned options only | one validated config object at boundary |
| Request pipeline errors | aggregate at one handler | typed error codes |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| One feature edit touches 4+ files | `git log --name-only` co-change counts; grep for the enum/status literal across layers | duplicated knowledge -> single source + exhaustiveness test |
| Function name repeated in wrapper with same params | grep body: single call forwarding all args | pass-through -> inline or re-cut |
| Same param in 3+ nested signatures | grep param name across `def`/`function` lines | context object / move use down |
| Two modules import same file format constant or parse same layout | grep format literal (`split(','`, column names, regex) in >1 module | back-door leakage -> merge or contract |
| Option set to identical value at all call sites | grep call sites of the option | knob -> delete, compute |
| `utils`/`helpers`/`common` growing | file count and unrelated imports in it | coincidental cohesion -> move by capability |
| Cyclomatic >10 | complexity linter | brute-force/accidental -> flatten, table-drive, split by knowledge |
| Package cycles | import-graph tool or test | wrong layering -> invert dependency or extract interface |
| Public fn returns tuple/dict with ad-hoc keys | grep return annotations `Tuple`, `Dict[str, Any]`, `any` | named type |
| `except`/`catch` returning default | grep catch bodies that return empty/true | masked info -> narrow or propagate |
| Error branch never run | coverage on except/else-error lines | untested path -> test or delete |
| Two ways to do one job | grep both patterns, count | half-migration -> convert all, delete old |

## Further depth
Ousterhout ch2, ch4-ch11, ch14, ch17, ch18. Richards & Ford ch3 (coupling, connascence), ch6 (fitness functions), ch8 (component naming, Demeter). Reilly ch6-7 (maintenance cost, finishing).
