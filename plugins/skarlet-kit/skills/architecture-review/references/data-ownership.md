# Data ownership and shared data stores

Stack-neutral. "Store" = the platform's unit of isolation (instance, cluster, project, account). Companion: `side-effects-and-derived-data.md` (outbox, system of record, reconciliation, derived stores).

## Core facts
- **Owner = the writer.** Readers do not own. List every writer per table, including scheduled jobs, reconcilers, backfills, edge/server functions (Ford ch9).
- A store shared by several apps puts them in **one change and failure unit** (one quantum, R&F ch7; Ford ch2). They share: schema changes, connection and throughput capacity, load, outages/maintenance windows, backup/restore points, and any admin credential that bypasses per-row/tenant access control.
- A shared schema is an API for every reader. Replicated or exported columns become a public API too (Kleppmann ch1, 12).
- Separate stores give resource isolation, permission isolation (an access-control bug cannot cross apps), per-app backup/restore, trivial per-app delete/export (Kleppmann ch1, 7).
- Point-in-time restore rolls back every app sharing the store.

## The rule
1. **Default: one store per application.** Unrelated apps never share.
2. **Share only for an integrator:** apps genuinely share users/entities; need references or joins across each other's data; need an atomic write spanning both. Convenience is not an integrator. If cost alone forces sharing, record that as the reason in DECISIONS (Ford ch6-7).
3. **If shared, fixed structure:**
   - Own namespace per app (schema/database/keyspace); own credential scoped to it; own connection and query-time limits.
   - Every table/collection has one named writing owner; jobs and backfills count.
   - Cross-app reads via a published contract (view, stored procedure, API) returning only fields needed. No cross-namespace references except to one shared identity table with one owner.
   - Types/clients generated per namespace, never one global file.
   - Derived stores (vectors, caches, LLM logs) live in the owning app's namespace.
   - One migration source per namespace. App identifier on every telemetry event.
4. **Split when any trigger is measured, not predicted:** a change in one app needed changes/testing in another or broke it; connection waits/timeouts; one app's load degrades another's p95; one app must stay up while the other is restored/migrated; one needs a separate security zone; ~5-6 consuming apps.
5. Record choice + split triggers in DECISIONS; ARCHITECTURE lists what is shared.
*On Supabase:* one project per app; if shared, a Postgres schema + role per app, RPCs/views as the contract.

## Resolving ownership (Ford ch9)
Classify each table: **single** (one writer; resolve first), **common** (all write, e.g. audit table), **joint** (a few write).
| Resolution for joint tables | Fits | Cost |
|---|---|---|
| Table split (by writer) | columns cleanly partition by writer | sync between pieces, no cross-table ACID |
| Delegate to one owner; others call/queue | domain has a clear primary owner (prefer domain-priority over operational-priority) | coupling, no atomicity across caller and owner |
| Consolidate owners (merge) | writers need ACID together | coarser scale/fault isolation |
| Shared data domain | integrity/perf demand direct joins | broader bounded context, coordinated schema change, write governance; then ask why the services are separate at all |
Order of preference: split -> delegate -> merge -> shared domain (deliberate, ADR). Common tables: one owner; others submit through a persisted queue or RPC, never direct writes. Background sync jobs that write another owner's table duplicate that owner's rules (e.g. soft-delete retention): they are writers; route through the owner.
After resolving, validate against the transactions workflows need. A transaction spanning two owners means the boundary is wrong: move it, don't saga it (R&F ch18).

## Reading data you don't own (Ford ch10)
| Way | Best for | Cost |
|---|---|---|
| Ask owner via contract (view/RPC/API) | default | latency, owner availability coupling |
| Replicated column/materialised copy | high volume, availability, reporting | sync lag; copy must be read-only with one write path |
| In-memory read replica of owner data | small, slow-changing | startup dependency, size limits |
| Shared data domain (direct join) | highest performance and FK integrity | reader sees everything; schema = contract; needs ADR |
Views/RPC are default, not prohibition. Contracts return only needed columns (stamp coupling: unrelated field changes then break no one).

## Splitting a store (Ford ch6 five steps)
1. Define data domains (tables + their FKs/views/triggers). 2. Assign tables to schemas; remove or declare cross-domain FKs/joins. 3. Separate connections/credentials so each app touches only its schema (hardest). 4. Move schema to its own store (backup/restore with downtime, or replicate). 5. Switch over. Steps 1-3 are the cheap middle state; schema-per-app leaves only step 4.
Disintegrators: change control, connection management, scalability, fault tolerance, quantum divergence, store-type fit. Integrators: data relationships (FKs, triggers, views), transactions.

## Connection budget
sum(pool size x instances x apps, incl. functions/jobs) <= store limit minus admin headroom. Give each app a quota in config; start even; adjust from measured waits. Per-request instances multiply pools. First symptom: timeouts that look like bugs (Ford ch6).

## Reporting and analytics
Heavy reports read a view, materialised view, replica or export, never the transactional hot path. Reports consume a published contract, not the operational schema. Aggregates: ingest a full period or none; gap-check (Ford ch14).

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Two apps' env/config point at one store, no DECISIONS entry | grep connection strings/project ids across repos | accidental sharing -> record integrator or split |
| Table written by >1 app/role | grants query (e.g. `role_table_grants`), grep INSERT/UPDATE/upsert by table | joint ownership -> resolution table above |
| App code references another app's schema/table names | grep other schema names outside allowlist | contract bypass -> view/RPC |
| FK across schemas (non-identity) | catalog query on constraints crossing schemas | hidden integrator -> remove or declare one domain |
| One generated types file for all tables | `ls` types; check generator flags | shared entity lib -> per-schema generation |
| Cron/edge job writes tables with no row in owner table | grep scheduled jobs' writes | undeclared writer -> add or route via owner |
| Connection waits/timeouts, pool errors at deploy or load | logs; compute budget | exhausted pool -> quotas, pooler |
| One app's slow query raises another's p95 | per-app telemetry (app id label) | shared load -> limits, replica, split |
| Migration in app A breaks app B tests | CI history | change-control trigger fired -> split or contract |
| Service/admin credential used by every app | grep key usage | bypasses per-row security -> per-app credential |
| >5 consumer apps listed in ARCHITECTURE | read doc | cap reached -> split decision |
| Derived store (vectors/cache) shared across apps | inspect namespaces | cross-app leak -> move to owner namespace |

## Pitfalls
- "It is cheaper": counts cost, not the shared blast radius; record it as the reason with triggers.
- Shared identity table with several writers.
- Replicated column writable by non-owner.
- Assuming per-row security makes sharing safe: one policy mistake or admin credential crosses all apps.

## Further depth
Ford ch2, ch6-10, ch13; R&F ch7, ch14, ch18; Kleppmann ch1, ch7, ch12.
