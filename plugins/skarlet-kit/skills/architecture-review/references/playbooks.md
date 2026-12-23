# Playbooks (architecture)

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Each: Goal, Inputs, Steps (default in bold), Checks, Mistakes, Done when. For non-trivial design work, inspect and present a short plan before writing. Companions: `styles.md`, `decomposition-and-boundaries.md`, `data-ownership.md`, `contracts-and-integration.md`, `decisions-and-docs.md`, `fitness-functions.md`, `side-effects-and-derived-data.md`.

## 1. Architect a new app
Goal: structure + written decisions before code. Inputs: problem statement (no solution), users, constraints, expected load/burst, offline/mobile needs, team/ops capacity, existing stack.
1. Write goals without implementation. Name non-goals.
2. Decompose requirements into measurable characteristics; keep <=3 drivers; name the least important. Availability in minutes/year.
3. List scenarios (change, add, fail). Rate risks: impact x likelihood, unknown tech = 9.
4. Choose style: **modular monolith**, store per app (`styles.md`, playbook 2). Boring stack: reuse the owner's; >2 new technologies => flag.
5. Identify modules by workflow/actor, role names, one-sentence responsibilities; list allowed edges.
6. Name system of record per datum and writer per table; partition tables by module.
7. Define contracts for external clients (versioning need: can they redeploy?). Sync by default; list async hops with failure path.
8. For each external dependency record SLA/rate cap/degraded behaviour.
9. Design it twice for the main interface and schema; write DECISIONS entries for store, style, auth, each new technology, each async hop.
10. Write ARCHITECTURE.md (context, components, data flow, runtime diagram; labelled edges), definition of done (deployed, monitored, docs, how tested), rollback plan.
11. Add fitness functions for the rules written (cycles, edges, dir==table); project-level checks in CI.
Checks: every box traces to a requirement; reviewer pitfalls (Reilly list) passed; product behaviour, limits and running cost confirmed with the owner before scaffolding; engineering choices recorded in DECISIONS.
Mistakes: starting with microservices/queues (fix: playbook 2); goals naming tools; no rollback path.
Done when: ARCHITECTURE + DECISIONS exist, CI runs the checks, walking skeleton deployed end-to-end including monitoring.

## 2. Choose an architecture style
Goal: one style with the trade-off recorded. Inputs: characteristics ranked, domain shape, data topology, ops maturity.
1. Does one characteristic set suffice? If yes => single deployable (modular monolith; pipeline/microkernel if domain shape matches).
2. If parts differ: which characteristic, measured? Candidate: service-based on a shared partitioned store. Microservices only with team + automation.
3. Where does data live, who writes? (`data-ownership.md`)
4. Sync vs async per hop; default sync.
5. Build a weighted comparison table: rows by top-3 characteristics; include do-nothing and the "simpler than you think" option; each option lists downsides.
6. Run the isomorphism and ops-maturity checks (`styles.md`).
7. Record decision with revisit trigger and Compliance; add fitness functions.
Checks: option table not an unweighted tally; no option relies on capacity (ops, team) that does not exist.
Mistakes: choosing by domain label ("it is e-commerce, so microservices"); ignoring the least-important characteristic cull.
Done when: DECISIONS entry accepted, topology diagram labelled, checks in CI.

## 3. Decide whether to split or merge components
Goal: evidence-based boundary change. Inputs: the pain, git history, request/latency data, table access map.
1. Pre-check: is the real pain test/pipeline speed? Fix first.
2. Name a disintegrator and its measurement (churn, rates, incident). No measurement => stop.
3. Build function->table map incl. cron and functions; list integrators (transaction, FK/join, shared domain code, workflow chatter).
4. If integrator present: merge or move the boundary; stop.
5. Leftover test: name what remains.
6. Measure round-trip p50/p95/p99 for the new hop; state failure behaviour (sync dependency removes fault isolation).
7. (order matters) Partition data first (schema/namespace), modules next, deployables last.
8. Build rollback switch; record DECISIONS entry with revisit trigger.
For merge: confirm co-change history, shared transactions, chatter; merge modules, keep schema partitions if cheap.
Mistakes: extensibility as the driver; splitting by noun; sharing a canonical domain model.
Done when: map and measurements in the entry; boundary checks in CI; old path removed (playbook 8).

## 4. Decide whether apps share a data store
Goal: share or separate, with triggers. Inputs: list of apps, entities, users, cross-app joins, atomic-write needs, cost constraint.
1. Default: separate store per app.
2. Integrator test: shared users/entities, cross-app references/joins, atomic write across apps. None => separate; stop.
3. If cost alone => record as reason, then apply shared structure.
4. Shared structure: namespace + credential + limits per app; owner table incl. jobs; contract for cross-app reads; identity table single owner; per-namespace generated types; derived stores in owner namespace; migration source per namespace; app id on telemetry.
5. Compute connection budget; set quotas.
6. Write split triggers (measured) in DECISIONS; list shared items in ARCHITECTURE.
7. Add checks: grants vs owner table, cross-namespace FK query, grep for foreign namespace use.
Mistakes: one service credential for all apps; shared types file; forgetting cron writers.
Done when: owner table complete, checks green, entry accepted.

## 5. Design an API and its versioning
Goal: stable contract. Inputs: consumers and their deploy ability, data shape, write semantics, expected volume.
1. List consumers; can each redeploy with the provider? If not: loose, additive, tolerant-reader contract + version signal.
2. Define resources and need-to-know response fields per consumer; record fields consumers use.
3. One error shape with code; status mapping.
4. Pagination (cursor) on every list; filters; sort stability.
5. Writes: idempotency key stored in same transaction; precondition (ETag/version) for updates; patch vs replace explicit.
6. Timeouts, retry guidance, rate limits documented.
7. Ids as strings if 64-bit; preserve unknown fields on round trip.
8. Versioning policy: expand/contract; live versions with removal dates; deprecation signposts.
9. Write schema (e.g. OpenAPI), generate clients, add consumer-driven contract tests in provider CI.
10. Max-payload contract test (every field populated; round trip loses nothing).
Checks: removing a field fails the contract test; old client fixture still passes.
Mistakes: `select *` payloads; error text parsing; versioning for internal same-deploy callers.
Done when: schema, tests, deprecation policy and DECISIONS entry exist.

## 6. Write a decision record
Goal: reasoning that survives. Steps:
1. Confirm significance (costly to change or real trade-offs).
2. Search DECISIONS/git for prior or superseded entries.
3. Context: scenarios + business question. Driving characteristics (<=3, measurable).
4. Options incl. do-nothing; each with downside; weighted table.
5. Decision in affirmative voice; technical and business rationale.
6. Consequences, reversibility, revisit-when, Compliance (check or `manual: cadence`).
7. If supersedes: link both ways; index row updated.
8. (order matters) Status stays proposed until the owner accepts.
Mistakes: written post-hoc, no alternatives, no revisit trigger. Done when: all fields, index updated, links valid.

## 7. Review a design doc
Goal: findings ranked by impact. Inputs: doc, repo, ARCHITECTURE/DECISIONS.
1. Read decisions first; list doc-to-code drift.
2. Goals free of implementation? Problem stated without solution?
3. Alternatives present with downsides? Do-nothing considered?
4. Run `Detect` tables in all reference files against the design (boundaries, ownership, contracts, async hops).
5. Reilly pitfalls; failure behaviour per dependency; operations section.
6. Label findings blocking / optional / preference; approach-level first. For each: what breaks, under what load/failure, smallest fix; distinguish "will not work" from "expensive to change".
Mistakes: nitpicking details on a wrong approach; answering "best practice". Done when: report with labelled findings and explicit decision questions.

## 8. Plan and finish a migration
Goal: end with the old path gone. Inputs: old/new description, consumers, data volume.
1. Define "done" at kickoff: new path deployed, monitored, documented; old path removed including config, keys, docs, jobs, dashboards; how verified.
2. (order matters) Rollback switch built and tested first (flag/route/revert).
3. Inventory consumers by grep + logs; grep-able marker for old identifier.
4. Expand: add new alongside; dual-read or shadow; backfill in batches (nullable column, backfill, then constraints); recoverable export, dry run with counts.
5. (order matters) Move consumers one by one; measure old-path traffic to zero before contracting.
6. Signpost deprecation: header on old docs, warnings, new path default, friction on old.
7. (order matters) Contract, only after traffic is zero: remove old code, config, keys, docs, jobs; reconcile counts.
8. Record in DECISIONS; remove temporary flags.
Checks: reconciliation counts match; old-path traffic zero for a full cycle.
Mistakes: half-migration (worst state); celebrating the launch not the shutdown; removing without searching history. Done when: old identifier count zero and config/keys/jobs/docs gone.

## 9. Decommission a system
1. Confirm inbound dependencies from logs and grep for a full cycle.
2. Announce and signpost; set read-only if feasible.
3. (order matters) Export/archive data and code and test restoring the archive before anything is stopped or deleted.
4. Stop processes and scheduled jobs; revoke keys, tokens, webhooks, DNS, OAuth apps; remove from billing.
   - **A pause is not a closure.** Set an end date, and check what keeps running out meanwhile: backup expiry rules, the provider's restore window for paused projects, domains, certificates, credentials. Take one export that nothing deletes automatically, and restore it once.
   - Personal data stays subject to its deletion periods and to what the terms promise users, also while the service is paused and its retention job is off.
5. Remove links, docs, dashboards, alerts; add redirect/tombstone note.
6. Record why, date, archive location in DECISIONS.
7. After a quiet period, delete (permanent deletion needs owner confirmation).
Done when: no running process, no valid credential, no inbound traffic, archive verified, record written.

## 10. Set up fitness functions
1. Take ARCHITECTURE rules and decisions' Compliance lines; list unenforced ones.
2. Pick from the menu (`fitness-functions.md`), start with cycles, allowed edges, dir==table, decisions structure, write ownership if shared.
3. Choose fail/flag/ratchet; record baselines.
4. Implement as one versioned script run locally and in CI.
5. Prove each fails on an injected violation.
6. Link each to its decision; label leftovers `manual: <when>`.
Mistakes: noisy checks, allowlists edited with violations. Done when: CI red on injected violations, green on main.

## Detect (playbook execution)
| Symptom | Check | Cause -> fix |
|---|---|---|
| Work paused for approval of an engineering choice | read transcript | needless stop -> decide, record it, raise only its product effect |
| ARCHITECTURE created without alternatives in DECISIONS | read both | cosmetic docs -> add options and downsides |
| Migration "done" yet old config/keys exist | grep old identifiers, env, jobs | half-migration -> finish playbook 8 step 7 |
| Decommissioned repo still has live tokens | list credentials | revoke |

## Further depth
R&F ch19-22, 27; Ford ch6-7, 9-13; Reilly ch3, 5-7; Ousterhout ch11.
