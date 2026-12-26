---
name: architecture-review
description: 'Designing or reviewing software architecture. Use for system design, cloud hosting, load balancing, scaling, RFCs, "how should I structure this", splitting or merging services, module boundaries, data ownership, API contracts, queues, events, or an ADR.'
---

# Architecture review

Two questions carry most of the value: what does this couple to, and what happens when it fails. Resist architecture first: a function, then a module, only then a deployable. For an independent pass over a design doc or repo, use the `architecture-reviewer` agent.

## Where to read
| Working on | Read |
|---|---|
| Choosing a style, stack fit | `references/styles.md` |
| Split or merge, reuse, module shape | `references/decomposition-and-boundaries.md` |
| Shared store, table owners, connection budget | `references/data-ownership.md` |
| API shape, versioning, sync vs async, sagas, events | `references/contracts-and-integration.md` |
| Outbox, idempotency, jobs, derived data, reconciliation | `references/side-effects-and-derived-data.md` |
| ADRs, ARCHITECTURE.md, diagrams, trade-offs, risk | `references/decisions-and-docs.md` (doc locations: `repo-structure` → `references/docs-matrix.md`) |
| Structural CI checks, turning a repeated mistake into a check | `references/fitness-functions.md` |
| Config, stateless processes, operability | `references/config-and-operability.md` |
| Hosting, scaling, rate limits, caching, backups, spending caps, rollout choice, and when to raise each unasked | `references/production-setup.md` |
| Startup, probes, shutdown, PID 1, exit codes, CLI conventions, pools | `references/process-lifecycle.md` |
| Task recipes | `references/playbooks.md` |

## Intake
1. Which three or fewer measurable characteristics drive this, and which matters least?
2. Who consumes each contract, and can they redeploy with you (installed apps cannot)?
3. Which store is the system of record, and who writes each table, jobs included? Does another app touch it?
4. Which hops are async, and what does the user see when they later fail?
5. What ops capacity exists, and what is hard to reverse? Design effort goes there.

## Gates
- **Style:** modular monolith by default (modules per capability, tables partitioned per module), otherwise the simplest style that covers the drivers. More than two new technologies in a project is a flag.
- **Split:** a new deployable needs a measured reason (churn, scaling, fault isolation) that outweighs shared transactions, joins, shared domain code and chatter.
- **Boundaries:** couple to contracts, not to another component's tables, because their schema becomes your API. No import cycles. Share plumbing and slow-changing code (check git churn); duplicate domain models across contexts.
- **Shared stores:** one store per application. Share only for shared entities, cross-app joins or an atomic write across apps. Then: a namespace and scoped credential per app, one writing owner per table (cron and backfills count), cross-app reads through a published contract, and measured split triggers in DECISIONS.
- **State:** one system of record per datum; derived data is rebuildable and reconciled on a schedule. A database write plus an external effect goes through an outbox, because dual writes diverge without an error. Anything retryable is idempotent, with the dedup record in the same transaction as the effect. A flow with external side effects is a state machine with one orchestrator owning its state.
- **Contracts:** version only where a consumer cannot redeploy with you; change by expand, migrate, contract, because rolling deploys run both versions. Paginate every list.
- **Failure:** sync by default; async needs a user-visible failure path, a dead-letter destination and a stuck-work query. Every network call has a timeout; retry only transient errors with backoff and jitter. Record each dependency's degraded behaviour.
- **Lifecycle:** liveness checks only the process itself; readiness turns false on SIGTERM before listeners close; shutdown drains and flushes telemetry.
- **Decisions:** design significant interfaces and schemas twice. Each costly choice, and each new technology or framework-level dependency, gets a DECISIONS entry with weighted options (do-nothing included), downsides, revisit trigger and compliance line. Search DECISIONS and git history before removing an odd legacy structure.
- **Fitness functions:** every structural rule has a check or is labelled `manual: <cadence>`. From three modules up: no cycles, layer direction, directories match the component table.
- **Migrations:** the rollback switch exists and is tested first; done means the old path is gone with its config, keys, docs and jobs (playbooks 8 and 9).

## Review output
State the decision, the constraint that drives it and its cost. Label findings blocking, optional or preference, each with what breaks and the smallest fix.
