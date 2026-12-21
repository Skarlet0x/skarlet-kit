---
name: architecture-review
description: 'Designing, choosing, brainstorming or reviewing software architecture: style (modular monolith, layered, pipeline, microkernel, service-based, event-driven, microservices, serverless), split vs merge, boundaries, shared data stores and ownership, API contracts and versioning, sync vs async, orchestration, sagas, ADRs and ARCHITECTURE.md, risk, fitness functions, migration and decommissioning. Use for system design, RFC or design-doc review, "how should I structure this", adding a service or queue.'
---

# Architecture review

Most architecture damage is done early, cheaply, by a decision nobody wrote down. Two questions carry most of the value: what does this couple to, and what happens when it fails. Resist architecture first: a function, then a module, only then a deployable. For an independent pass over a design doc, RFC or a whole repo's shape, the `architecture-reviewer` agent is available; it reads the repo next to the document, where intent and reality tend to disagree.

## Where to read
| Working on | Read |
|---|---|
| Choosing a style, stack-fit, pipeline/microkernel/event-driven | `references/styles.md` |
| Split or merge, reuse, module shape, integrators and disintegrators | `references/decomposition-and-boundaries.md` |
| Shared store, table owners, reading others' data, connection budget | `references/data-ownership.md` |
| API shape, versioning, sync vs async, orchestration, event payloads, dependency failure | `references/contracts-and-integration.md` |
| Outbox, dual writes, idempotency, jobs, derived data, reconciliation | `references/side-effects-and-derived-data.md` |
| ADRs, ARCHITECTURE.md, diagrams, weighted trade-offs, risk | `references/decisions-and-docs.md` (doc locations: `repo-structure` → `references/docs-matrix.md`) |
| Structural CI checks and ratchets | `references/fitness-functions.md` |
| Config, stateless processes, bulkheads, SLOs, health checks | `references/config-and-operability.md` |
| Startup validation, startup/liveness/readiness probes, graceful shutdown and signals, PID 1, exit codes, CLI conventions, pool sizing and closing | `references/process-lifecycle.md` |
| Task recipes (new app, style, split, share store, API, ADR, review, migration, decommission, fitness) | `references/playbooks.md` |

Lifecycle work (definition of done, migration-done, deprecation signposting, decommission checklist) is playbooks 8 and 9.

## Intake (answer before recommending)
1. Which three or fewer characteristics are measurable drivers, and which is least important?
2. Who consumes each contract, and can they redeploy with you (installed apps, desktop builds)?
3. Which data is the system of record, and who writes each table (jobs included)?
4. Does more than one app touch the same data store?
5. Which hops are async, and what does the user see when they later fail?
6. What ops capacity exists (alerts, on-call, tested restore)?
7. What is hard to reverse here? Design effort goes there.
8. What measurement justifies any new deployable (churn, rates, round-trip latency)?

## Defaults
- Modular monolith; one store per app; modules per capability; tables partitioned per module.
- Sync by default; async only with a failure path, a dead-letter destination and a stuck-work query.
- Boring stack; more than two new technologies per project is a flag.
- A flow with external side effects is a state machine with a transition table; one orchestrator owns workflow state.
- Share plumbing, duplicate domain models across contexts; share only slow-changing code (check git churn).
- Version contracts only where a consumer cannot redeploy with you; expand, then contract.
- Design it twice for significant interfaces and schemas; a decision entry for each costly or hard-to-reverse choice, with revisit trigger and compliance check.

## Gates
- **Resist the split.** A new deployable needs a named, measured disintegrator (churn, scaling, fault isolation) that survives the integrator check (shared transaction, joins, shared domain code, workflow chatter). Splitting turns a call into a network call with partial failure, versioning and coordinated deploys, a permanent cost for a speculative benefit. "It's cleaner" is not a driver.
- **Style:** name the characteristics that need structure, then take the simplest style that covers them. More than two new technologies in a project is flagged; each new technology or framework-level dependency gets a DECISIONS entry, because inherited unrecorded choices get relitigated.
- **Boundaries:** couple to contracts, never to another component's tables, because their schema silently becomes your API. Depend inward toward stable things; no import cycles; components that always deploy together are one component.
- **Shared stores:** default one store per application. Share only for an integrator (shared users or entities, cross-app joins, an atomic write across apps); cost alone is recorded as the reason. If shared: a namespace and scoped credential per app, one named writing owner per table (cron jobs and backfills count), cross-app reads through a published contract, no cross-namespace references except one shared identity table, and measured split triggers in a DECISIONS entry. A shared store is one change, failure and restore unit, so an access-control mistake or runaway query can cross apps.
- **State:** one system of record per datum, with derived data rebuildable and reconciled on a schedule. A database write plus an external effect goes through an outbox (event row in the same transaction), because dual writes diverge permanently with no error even when every write succeeds. Anything retryable is idempotent, with the dedup record in the same transaction as the effect.
- **Contracts:** version only where a consumer cannot redeploy with you; changes are expand, migrate, contract, because rolling deploys run both versions at once. Pagination on every list, one machine-readable error shape, and removing a field, narrowing a type or making an optional field required counts as breaking.
- **Failure:** every network call has a timeout; retry only transient errors with backoff and jitter; breakers where a pool can be exhausted or a dependency has a rate cap; each external dependency records its SLA (or "none") and its degraded behaviour. Build and test the rollback switch before a risky refactor. A synchronous dependency removes fault isolation; say so in ARCHITECTURE.md.
- **Lifecycle:** liveness checks only the process itself; readiness turns false on SIGTERM before listeners close; shutdown drains within the grace period, closes pools and flushes telemetry; the entrypoint uses exec form or an init as PID 1. Without these, every deploy drops requests and the spans explaining a crash are lost (`references/process-lifecycle.md`).
- **Decisions and docs:** each entry states context, options with downsides (including do-nothing), weighted comparison, consequences, revisit trigger and a compliance line. Supersede and cross-link instead of editing history; search DECISIONS and git history before removing an odd legacy structure. Update ARCHITECTURE.md and DECISIONS.md in the change that alters the behaviour.
- **Fitness functions (repo CI, the tier above hooks):** every structural rule has a check or is labelled `manual: <cadence>`, because a rule nobody runs is not a rule. From three modules up: no import cycles, declared layer direction, directories match the component table, and a fan-in/fan-out ratchet. Always: decisions integrity (required fields, closed status set, supersede links in both directions) and doc pointers that resolve. With a declared shared store: a catalog check for cross-namespace references outside an allowlist. Local and CI run the same versioned script.
- **Migrations:** "done" is written at kickoff and means the old path including its config, keys, docs and jobs is gone; the rollback switch exists first. A half-migration is the worst state (playbook 8). Decommissioning follows playbook 9.

## Top pitfalls
1. Splitting for cleanliness with no measured disintegrator.
2. Apps sharing a store out of convenience, becoming one change and failure unit.
3. Two writers per table; cron and backfill writers unlisted.
4. An async hop with no user-visible failure path or stuck-work query.
5. A DB write plus an external call without an outbox.
6. Entity-named components (`XManager`) and shared domain libraries that change weekly.
7. Decisions with no alternatives, downsides, weights or revisit trigger; "best practice" as rationale.
8. Half-finished migrations; old config, keys and jobs left running.
9. Structural rules written in docs with no check.
10. Goals that name a tool, a smuggled decision; design effort not proportional to irreversibility.

## Review output
State the decision being made, the constraint that actually drives it, and what it costs. Label each finding blocking, optional or preference, approach-level issues before details. For each: what breaks, under what load or failure, and the smallest change that addresses it. Separate "this will not work" from "this will be expensive to change later". Where the right answer is "do the simpler thing", say it first.
