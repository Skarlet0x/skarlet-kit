# Decomposition and boundaries: split, merge, share

Splitting converts calls into network calls with partial failure, versioning and coordinated deploys. Default is no split. Pre-check: if the pain is a slow test suite or slow pipeline, fix that first (Ford ch3).

## Split or merge test
Split needs a named **disintegrator**, measured, and must survive the **integrator** check (Ford ch7; R&F ch7, 18).

Disintegrators (any one, measured not predicted):
- Scope/function: parts have different cohesive purposes (naming test below).
- Code volatility: one part changes far more often (git churn per module).
- Scalability/throughput: measured request rates differ per function.
- Fault tolerance: one part must survive another's failure.
- Security: sensitive data needs separate entry points (access paths, not just storage).
- Extensibility: weak; wait until a growth pattern is confirmed (last responsible moment).

Integrators (any one => keep together):
- Atomic transaction spans both parts.
- Workflow chatter: chatty sync calls between them (transitive fault-tolerance loss).
- Shared domain code that is large (~40% of code in the book's example) or changes often. Shared infra code (logging, auth) is NOT an integrator.
- Data relationships: FK/join/view across them, or both need each other's tables.

Steps:
1. State the pain and the measurement (churn, rates, latency, incident).
2. Build function->table map: owner = writes, accessor = reads. Mutual dependency between two parts => one part. Include cron jobs, backfills, edge functions as writers.
3. List integrators; if any hold, merge or fix the boundary instead of splitting.
4. **Leftover test:** after the split, the remainder needs a cohesive name. If not, the cut is wrong.
5. State measured p50/p95/p99 round-trip before approving a new deployable.
6. Record disintegrator, integrators considered, and revisit trigger in DECISIONS.
7. Build the rollback switch before cutting over.

Merge signals: two components always deploy together; a change routinely touches both sides; entities needing one transaction sit in different services; services chat constantly (R&F ch18). Cohesion test: if splitting forces the pieces to call each other to do one job, they belong together (Constantine, R&F ch3).

## Components (R&F ch8)
- Logical components = directories/namespaces. Design logical before physical.
- Find components by workflow or actor/action. Entity trap: `CustomerManager`, `OrderHandler` = dumping ground. Pure CRUD needs a framework, not architecture.
- Responsibility = one sentence, no "and/also"/comma chains. Failing sentence => split.
- Name by role; suffix Manager/Supervisor/Controller/Handler/Engine/Processor is a smell.
- A characteristic can split a component (bidders vs auctioneer need different availability).
- Temporal coupling (must run before) is invisible to tools: document orderings in ARCHITECTURE workflows.
- Handler that triggers 3+ downstream effects => push the knowledge into the receiving components or an explicit orchestrator.
- Cyclic dependencies are design bugs. Dependencies point toward stable things; domain code does not import framework/ORM.

## Deep modules (Ousterhout ch4-9, 11)
- Good module: small interface, much behaviour behind it. Shallow module (interface ~ implementation) adds cost without hiding.
- **Better together:** combine when they share knowledge, are used together bidirectionally, overlap conceptually, or one is hard to understand without the other. Combine to simplify the interface or eliminate duplication (only if the duplicated snippet is long and the signature simple).
- **Better apart:** separate general-purpose from special-purpose; push special-case code up. A mixed general-special module is a red flag.
- Splitting methods/classes by length alone is rarely right: split only if the child is readable without the parent and vice versa.
- **Design it twice:** for each new interface or schema sketch two radically different designs; compare ease for callers first, then simplicity, generality, efficiency (Ousterhout ch11). Cap at ~1-2 hours per module.
- Pull complexity downward: the module absorbs it so callers don't. Information hiding leaks (the same decision encoded in two modules) are the main boundary smell.

## Reuse: share what? (Ford ch8; R&F ch17, 27)
| Mechanism | Use when | Cost |
|---|---|---|
| Copy | tiny static snippet only | drift |
| Versioned library | same stack, low/moderate change | consumers must upgrade; pin versions, never `latest` |
| Shared service/function | runtime sharing needed | change risk, latency, scaling and fault coupling |
| Sidecar/mesh | operational concerns only | n/a solo |
- Reuse = abstraction x low volatility. Share plumbing (clients, config, logging, auth); duplicate domain models across bounded contexts. A canonical shared `Customer` forces every consumer to carry every field.
- Check git churn on the candidate before extracting. High churn => keep local.
- Libraries small and functionally partitioned; no `SharedStuff`. Deprecation policy per library.
- "Single source of truth" is scoped to one bounded context. Data: one writer. Domain code/model across contexts: duplicate.
- Each app holds only the fields of a shared entity it needs, joined by id (e.g. per-app profile table keyed by the shared user id).

## Sizing and granularity facts
- Split in order: modules inside one deployable, then partition data (schema per module), only then deployables.
- Service-based end state is legitimate (3-12 coarse services, shared partitioned store).
- Extract a database partition before extracting code when the aim is isolation of data; in a modular monolith partition tables by module from day one (R&F ch19).

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Commit routinely edits both sides of a boundary | `git log --name-only`, count co-changes between two dirs | boundary in wrong place -> merge/move |
| Core/shared dir touched by >half of recent commits | churn per top dir | junk drawer/volatile core -> redistribute by owner |
| Two modules each query the other's tables | grep table names across module dirs | mutual dependency -> merge or move writes to owner |
| `utils`, `common`, `shared`, `helpers` growing with domain terms | `ls`, grep domain nouns in them | domain code shared -> move back to owning context |
| Shared package at `latest`/unpinned or edited weekly | manifest + `git log` on package | reuse of volatile code -> pin, or duplicate |
| Component described only with "and" | read table row | too many responsibilities -> split |
| Proposed new service but no latency/churn numbers | read the design doc | split unjustified -> require measurements |
| After split, the remainder is "everything else" | try naming it | wrong cut -> redraw |
| Tests need the whole system to test one module | dependency fan-out of the module | leaky interface -> narrow it |
| Design adds a layer/wrapper that forwards only | read signatures | shallow module -> remove |
| Several features each need edits in many layers | trace one feature's diff | technical partitioning smears domain -> partition by domain |

## Pitfalls
- Splitting by noun: services can't answer a question without three calls.
- Extensibility as a split reason with no growth evidence.
- Merging to "reduce duplication" across bounded contexts: creates coupling worse than the copy.
- Splitting shared *domain* code into a library to dodge duplication, then changing it weekly.
- Forgetting writers that are not code paths a user triggers (cron, reconcilers).

## Further depth
Ford ch3 (modularity, split drivers), ch7 (granularity), ch8 (reuse); R&F ch3, ch8, ch17-18, ch27; Ousterhout ch4-9, ch11.
