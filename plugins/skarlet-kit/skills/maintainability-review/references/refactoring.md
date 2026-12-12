# Refactoring, migrations, debt

## When to refactor (decision)
| Situation | Do |
|---|---|
| Change you are making fights the current shape | refactor first, separate commit, then feature |
| Red flag in code you are not touching | note it; do not fix inside an unrelated diff |
| Second real caller arrives for duplicated logic | extract (only if non-trivial snippet, simple signature) |
| Cleaning "for length" or "for tidiness" | don't (Ousterhout ch9) |
| Legacy with no tests | characterize first (see below), then change |
| Risky structural change | build rollback switch first, verify it works (Reilly ch3) |
| Pre-release crunch | debt marker, not refactor |
- Rule of order: tests green -> refactor commit (behaviour-neutral) -> behaviour commit. Never mix; reviewer cannot verify neutrality otherwise.
- Strategic bar: after the change, area reads as if designed with it. Not "smallest patch" (ch16).
- Separate PRs for refactor and dependency upgrade when possible.

## Safe refactor loop
1. Pin behaviour: existing tests; if thin, **characterization tests** that record current outputs (include errors, empties, boundaries). For maximal I/O, one fixture with every field.
2. Small reversible steps, tests after each. Prefer mechanical moves (rename, extract, inline, move) done with tooling.
3. Keep public interface stable until the last step; migrate callers; then delete old.
4. Diff must show no behaviour change: same tests, no test edits except moves. If a test must change, that is a behaviour change: stop, split.
5. Re-run full gates; inspect final diff for churn.

## Technique picks
| Goal | Technique | Guard |
|---|---|---|
| Hide leaked decision | move both sides into one module | contract test across boundary |
| Remove pass-through layer | inline, expose lower | check dispatcher exclusion |
| Replace tuple/dict returns | introduce named type at producer, then consumers | keep adapter until all callers move |
| Remove pass-through variable | context object; migrate one signature at a time | immutable, narrow |
| Define error out | change semantics + update callers + delete handlers | test old failing case now succeeds |
| Break a God orchestrator | push each effect behind receiver's interface/event | keep ordering doc |
| Split junk-drawer | move by capability; leave re-export until callers migrated | no cycles |
| Rename concept | one-term-per-concept sweep | rename in comments, docs, DB, UI strings too |
| Replace inheritance for reuse | composition + interface | interface inheritance stays |

## Pattern migrations (half-migration is the worst state)
**Definition of done is written first**, countable:
- count(old pattern) == 0 in code, tests, config, docs, scheduled jobs, CI, secrets/keys, dashboards;
- old dependency removed from manifest and lockfile;
- a checker (lint rule, grep in CI) fails on reintroduction (Ousterhout ch17: no sign of the old way).

Procedure:
1. Inventory: `grep -rc` old pattern, list files. Record in the plan. Decide tool-assisted codemod vs manual.
2. Telegraph: announce where new work will look (README/CLAUDE.md/DECISIONS entry; header on old doc pointing to replacement) (Reilly ch6-7).
3. Make the new way the default: template, helper, lint. Add friction to old path (deprecation warning).
4. Migrate in batches by module; each batch ships green. Dual-run only when data/format compatibility needs it; then define the date old path is switched off.
5. Delete old path including config, keys, docs, jobs. Celebrate old thing off, not new thing launched.
6. Add the checker. Record in DECISIONS.md (status, superseded entry).
- If you cannot finish: revert, or write the remaining count and the owner in a debt marker. Half-done silently = defect.
- Data migrations: expand-contract (add, backfill, dual-write/read, switch, remove); each step backward-compatible within the deploy window.
- Counting trap: `old identifier count = 0` can hide the old path under a different name; check config, env, routes, jobs too.

## Technical debt
- Debt marker = `TODO(#issue):` with open issue; issue states removal condition and cost of leaving it. No marker, no debt, just a surprise.
- Triage: **interest** (touch frequency x pain) over **principal** (cost to fix). High-frequency hot-path debt first. Debt in a cold corner: leave and note.
- Expiry: markers older than a quarter with no activity: decide fix, accept (delete marker, write in DECISIONS), or delete the code.
- Do not track debt in comments only; do not keep a permanent backlog nobody reads (stale checklist = noise).
- Time budget: small continuous slice per change; no refactoring "sprint" that never ships.
- Orphan sweep periodically: edge functions, tables, routes, feature flags, env vars nothing references. Delete.

## Dead code removal
- Evidence needed per deletion: zero references (grep incl. dynamic names, config, strings, SQL, templates), zero runtime hits over a window if logs exist, not a public API.
- Public/exported item: deprecate with notice and date first.
- Delete in its own commit with the evidence in the message. Never comment out.
- Flags: fully shipped = delete flag and losing branch; abandoned = delete both and the feature code.

## Rewrite vs refactor (decision)
- Default refactor. Rewrite only if: interface unfit across the board, no characterization possible, and rewrite scope is a bounded module, not the product. State the exit test before starting; timebox.
- Strangler: new module behind the old interface, route by flag, retire old (same done definition as migration).

## Pitfalls
- Refactor + behaviour fix in one commit: reviewer cannot tell which line changed behaviour.
- Extracting a "shared" helper from two near-duplicates that diverge legitimately: coupling without sharing.
- Renaming in code but not in DB/UI/docs: concept now has two names.
- New "cleaner" convention added beside the old one: now N+1 ways. Convert all or do not start.
- Deleting an unused-looking export that a script, edge function or mobile app calls: grep outside the repo's main tree and consult the contract list.
- Refactoring without the test that failed before: bug fixes need the regression test first.
- Swallowing all errors while "simplifying" error handling.

## Detect
| Symptom | Check | Cause -> fix |
|---|---|---|
| Two libs/patterns for one job | `grep -c` each; manifest has both | half-migration -> finish or revert; add checker |
| Old config/keys remain after migration | grep env names, secrets store, CI vars, cron | incomplete removal -> delete with the old path |
| Deprecated marker with no date/owner | grep `deprecated` | unowned -> add issue, date |
| Refactor diff includes test edits | `git diff --stat` on tests | behaviour changed -> split |
| Marker age | `git blame` on `TODO(#n)`; issue state | stale debt -> decide |
| Flag with 100%/0% rollout | flag config + usage grep | shipped/abandoned -> delete |
| Orphans | list functions/routes/tables; grep callers | dead -> delete |
| Utility duplicated with divergence | diff the two bodies | pick owner; test locks behaviour |
| Migration "done" claim | run inventory grep from step 1 | count > 0 -> not done |

## Further depth
Ousterhout ch3, ch9, ch16, ch17. Reilly ch6 (finishing, decommission), ch7 (maintenance cost). Richards & Ford ch6 (fitness functions to guard layers, cycles, orphans).
