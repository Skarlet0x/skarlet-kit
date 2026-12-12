# Architecture styles: selection and failure signatures

Characteristics, not domain, separate styles. Pick the simplest style covering the <=3 characteristics that need *structure*; name the least important one (cull test); name what you gave up. Default: **modular monolith**. (R&F ch4-5, 11, 19)

## Selection facts that are easy to get wrong
- Characteristic = non-domain quality that is critical and needs special structure. Hygiene-level qualities (most security) are not characteristics.
- Shared data store or sync call => same quantum => shared deploy, availability, scale. Characteristics are set per quantum. Several apps on one DB = one quantum (R&F ch7; Ford ch2).
- Split only if parts need *different* characteristic sets; otherwise monolith (R&F ch7).
- Partition by where change lands: mostly feature changes -> domain modules on top; mostly tech swaps (UI/DB) -> layers on top (R&F ch11).
- Semantic coupling is imposed by the domain; implementation can only worsen it. Cut along domain grain (Ford ch11).
- Sync by default; each async hop needs a stated user-visible failure path (R&F ch19, 15).
- Team/ops maturity is an input: no automated deploy/test/monitoring/on-call => no fleet (R&F ch19, 26).
- Isomorphism check: name the domain feature that suggests the style (customisation -> plug-ins; tightly coupled multi-step -> coupled style, not microservices).
- Output of style choice = topology + decision records for costly parts + fitness functions (`fitness-functions.md`).

## Comparison (relative tendencies; derived from R&F ch10-18, Ford ch2-4)
| Style | Best for | Deployables | Simplicity | Elasticity / fault isolation | Upgrade trigger |
|---|---|---|---|---|---|
| Layered | thin CRUD, undecided domain | 1 | high | low | most requests pass through layers |
| Modular monolith | default; real domain logic | 1 | high | low | measured different characteristic set in one module |
| Pipeline | fixed ordered one-way steps | 1 | high | low | steps need loops/branching |
| Microkernel | N variants, one contract | 1 | mid-high | low | plug-ins need own deploy |
| Service-based | few coarse domains, shared data | 3-12 | mid | mid | domain needs own data/scale/security zone |
| Event-driven | async, bursty, many reactions | many | low | high | already end of line |
| Microservices | many teams, divergent characteristics | many | low | highest | already end of line |
| Space-based | extreme variable concurrency | many | low | highest elasticity | n/a for this owner |
| Serverless/BaaS (derived) | spiky, tiny team, managed primitives | managed | high initially | mid | long-running, latency-critical, cost crossover |

## Entries

### Modular monolith
Use: default for one person/small team, domain logic matters, future shape unknown. Avoid: parts need different availability/scale/security zones.
- Modules named by capability (`billing`), never `XManager/Handler/Processor`.
- Every top-level dir = one module in `ARCHITECTURE.md`; table and tree must match.
- Write allowed module->module edges; all else forbidden, checked in CI.
- Narrow public interface per module; no reaching into another module's tables.
- Partition tables per module (schema/namespace) now; future split becomes a move.
- Too much cross-module chatter => boundary wrong, redraw (R&F ch11).
- Risks: peer-to-peer calls everywhere; over-reuse of domain code; "core" module touched by >half of recent commits; slow startup/test at size.
- Verify: no cycles, no forbidden edges, one writer per table, churn clusters within a module.

### Layered
Use: tiny/simple/undecided. Avoid: feature-oriented change, need for fault isolation.
- Document which layers are open and why; undocumented open/closed = brittle.
- Sinkhole: if most requests only forward through a layer, delete it (~80% pass-through = wrong style; some is normal) (R&F ch10).
- "Just start coding" = accidental layered.
- Verify: trace 10 real use cases, count real work per layer; CI layer rule (persistence reachable only from layer above).

### Pipeline
Use: deterministic ordered one-way steps; import/transform tools; fixed LLM chains (extract->validate->transform->save). Avoid: a step calls back or next step chosen non-deterministically (-> agent loop/event flow).
- Filters stateless, one job; typed contract per pipe, strict contract tests (contracts are the weak point).
- Decide fatal vs skippable errors BEFORE building; quarantine skippable items.
- Idempotent steps, checkpoint per stage; resume after crash == uninterrupted result.
- Tag filter roles so a check can enforce "transformer never writes output".
- First back-edge => not a pipeline.

### Microkernel
Use: N interchangeable variants keyed by name (importers, providers, tools, devices, per-client). Replaces `if/elif` ladders.
- Contract first (input/output/errors/behaviour); adapter for third-party code.
- Registry key -> plug-in; unknown key fails loudly.
- Plug-ins never import each other, never touch the central store; core passes data in.
- Core imports no plug-in package (CI check).
- Core churn from VCS: core touched by most commits = boundary upside down.
- Risks: contract with many optional methods (variants not interchangeable); transitive dependency conflicts; remote plug-ins keep core as SPOF.

### Service-based (also: several apps on one shared store)
Pragmatic end state, not a stepping stone (Ford ch4). ACID inside a domain; services share data via the store rather than call each other.
- Logical partition per domain (schema each), one owning service per partition.
- Generated types/clients per partition. One shared entity library for all tables = antipattern (every table change redeploys everyone) (R&F ch14).
- Common partition: one owner, change gate; every table change lists consumers.
- Consumer cap per schema ~5-6; 12 services per DB is outer limit.
- Split trigger: different security zone/availability, measured. Detail: `data-ownership.md`.

### Event-driven
Gains responsiveness, not throughput. Cost: testability, knowing when a process is finished (R&F ch15).
- State what the user sees on later failure; none => stay sync.
- Payload: key-only (one source of truth, consumers re-query, load) vs data-carrying (fast, two copies, stamp coupling). Never anemic (key only AND consumer needs to know what changed): carry changed fields + prior values.
- One event per business outcome, not per column ("swarm of gnats").
- Persist before ack; consumer acks after effect commits; at-least-once + idempotent.
- Dead-letter destination someone watches + stuck-work query. Resubmitted errors arrive out of order: version or timestamp guard.
- Sync call between processors => it is not event-driven; entangles quanta.
- Detail: `contracts-and-integration.md`, `side-effects-and-derived-data.md`.

### Microservices
Use only with many teams + automated provisioning/test/deploy/monitoring + divergent characteristics.
- Boundary tests: purpose cohesion; entities needing one transaction stay together; services that chat constantly merge.
- No cross-service transactions: fix the boundary, don't saga it.
- Gateway = routing + cross-cutting only (R&F ch18). Duplicate domain models over sharing.
- "Micro" is a label, not a size target.

### Space-based
N/A to this owner. Transferable: consistent counters (stock, balances) never in replicated caches (concurrent decrements lose updates); measure queue depth and sync lag on any write-behind (R&F ch16).

### Orchestration-driven SOA / accidental SOA (recognise)
Reuse implemented as coupling; canonical Customer forces every division to carry all fields. Smell: one hub/router function that routes, validates, transforms and orchestrates everything.

### Serverless / BaaS (derived)
Architecturally a modular monolith or service-based system on rented runtime.
- Domain logic in portable modules; platform entry point is a thin adapter.
- Each deployed function authenticates/authorises itself (own attack surface).
- Record platform limits (time, memory, payload, connections) as constraints in ARCHITECTURE; record exit path in DECISIONS.
- Many short instances x pool size exhausts the DB: pooler or per-request connections; compute connection budget (`data-ownership.md`).
- Handlers idempotent: platforms retry and double-deliver.
- Avoid trigger -> function -> write -> trigger chains (loops).

### Patterns inside any style
- CQRS: only when read/write volume or security differ; cost = async sync. Replica/materialised view first.
- Hexagonal: schema is domain, not a swappable adapter; don't promise DB independence you won't test (R&F ch20).
- One broker = one failure unit; domain brokers limit blast radius.

## Archetypes
| Project | Default | First upgrades | N/A |
|---|---|---|---|
| Web/PWA/mobile + hosted DB + functions | Modular monolith, store per app, thin function adapters | job table + one orchestrator; schema per module | microservices, space-based |
| Several related apps, shared users | Service-based, shared store, schema per app | split store on measured trigger | shared-everything schema |
| Desktop tool, fixed steps | Pipeline | microkernel importers/exporters; persisted job state | event-driven |
| Desktop/CLI with variants | Microkernel | discovery, contract tests | service-based |
| LLM feature, fixed chain | Pipeline, typed step contracts | provider registry, sampled logging | agent framework |
| LLM feature, loops/approvals | Orchestrator + persisted workflow state | tool registry as microkernel | choreographed chain |
| Spiky webhooks/glue | Serverless handler + idempotency key | queue + dead-letter | long-lived services |
| Voice/on-device ML | Pipeline on device (capture, features, model, decision); modular app | model runner as plug-in | distributed anything |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Layer files that only forward (`return repo.get(x)`) | count functions whose body is one delegating call per layer; >~80% | sinkhole -> delete the layer |
| `import` cycle or forbidden edge between module dirs | import-graph tool or grep imports per top-level dir | boundary wrong -> merge or extract contract |
| Module dir with no row in ARCHITECTURE component table (or reverse) | diff `ls src/` against table | doc drift -> update or delete |
| Classes/files named `*Manager`, `*Handler`, `*Processor`, `*Util` holding many verbs | `git ls-files \| grep -Ei 'manager\|handler\|processor\|helper'` | entity trap -> split by workflow/role |
| One module touched in >50% of last N commits | `git log --name-only -n 100` count by top dir | volatile core / junk drawer -> move volatile code to plug-ins or its own module |
| Long `if/elif`/`switch` on a type key in core | grep chains on provider/format/device | missing registry -> microkernel |
| Plug-in imports another plug-in, or core imports a plug-in | grep imports in plug-in dirs | contract leak -> route via core |
| "Pipeline" step reads output of a later step or loops | read orchestration code for back-references | not a pipeline -> persisted state machine |
| Several deployables always released together; one schema shared | deploy history; shared migration folder | distributed monolith -> merge or fix data ownership |
| Async hop with no user-visible failure path | grep queue/job producers; look for status field + error surface | silent failure -> status row + notification, or go sync |
| Single handler/router function >300 lines routing everything | size + fan-out of the entry function | accidental SOA -> thin router, domain code in modules |
| Microservices-style repo with 1 maintainer, no alerts/CI deploys | inspect repo, CI, runbooks | style exceeds ops maturity -> collapse |
| Platform limit (timeout/payload/connections) hit in logs | grep logs for timeout/pool errors | serverless misfit -> queue/background worker or pooler |

## Pitfalls
- Style by fashion: microservices for one app buys network, deploy matrix, partial failure.
- Distributed monolith: services deploy together and share a schema.
- Frozen caveman: one past outage overweights a risk; rate real vs perceived separately.
- Workaround trades one characteristic for another (cache for speed) and nobody re-checks vs the driving characteristic (R&F ch26).
- Unweighted pros/cons tally picks the wrong option; weight rows by the top-3 characteristics (R&F ch27).

## Further depth
R&F ch9-19 (one chapter per style), ch26 (infra/data intersections); Ford ch2 (quantum), ch4, ch6.
