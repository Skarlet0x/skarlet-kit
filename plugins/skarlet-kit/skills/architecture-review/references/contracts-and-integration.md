# Contracts and integration

Contract = any agreed format conveying dependencies: API, event payload, DB schema/view, library surface, file format (Ford ch13). Outbox, dual-write, reconciliation: `side-effects-and-derived-data.md`.

## Contract strictness
- Strict (typed RPC, required fields): build-time verification, tight coupling, version burden. Loose (resource, name-value, tolerant reader): decoupled, needs consumer-driven tests.
- Choose by rate of change and **consumer's ability to redeploy**. App-store-delivered clients, installed desktop tools, old PWA caches => loose, additive contracts (Ford ch13 mobile case).
- **Need-to-know:** return only fields consumers use. Whole-row "in case" payloads = stamp coupling: unrelated field change breaks consumers; bandwidth = payload x rate.
- Consumer-driven: each consumer records fields it depends on; provider CI runs them.
- Compatibility needs both directions: new server must accept old-client requests (backward); old clients must survive new responses (forward: ignore unknown fields, preserve them on round trip) (Kleppmann ch5).
- Breaking: remove field, narrow type, make optional required, change meaning, reuse a retired name/tag/enum value with a new meaning (never reuse).
- Ids above 2^53 travel as strings. Unknown fields round-trip untouched. Distinguish omitted/null/empty/zero/false.

## Versioning and deprecation
- Version when a consumer cannot redeploy with you. Same-team, same-deploy consumers: expand/contract without version numbers.
- Expand -> migrate consumers -> contract in a later release. Rolling deploys run both versions at once.
- Keep a list of live versions with removal dates; deprecation announced where new work looks (header on old docs, warning response header, lint rule); make the new path the default.
- Count consumers of the old version from logs before removing; "done" = old path, config, keys, docs, jobs gone (`playbooks.md`).
- Do not version by default for internal sync consumers deployed together.
- Breaking: removing a field, narrowing a type, or making an optional field required.

## API design defaults
- Resource names domain-based; one error shape with machine-readable code; clients branch on codes.
- Pagination on every list endpoint from the start; cursor over offset for changing data; full syncs fetch every page.
- Idempotency key on every retryable write; record the key in the same transaction as the effect.
- Timeouts everywhere; an RPC timeout means **unknown outcome**, so retry only idempotent calls.
- Partial update has explicit semantics (patch vs replace); never send partial projections to replace endpoints.
- Concurrency: ETag/version precondition on updates.
- Gateway/edge router: routing, auth, logging only; no business logic.

## Sync vs async
- Default sync (R&F ch19). Async buys responsiveness not throughput, and costs: failure path to user, ordering, observability, stuck work.
- Sync call between two systems entangles their quanta (availability, scale). Async detangles.
- Sync across components with different scale limits (e.g. a rate-capped API) fails under bursts: queue + backpressure or cache.
- Acceptable async hops: slow external side effects; fan-out; rate-capped dependencies; user does not wait.
- Each async hop states: what the user sees on later failure, retry policy, dead-letter, how stuck work is found.

## Orchestration vs choreography (Ford ch11; R&F ch15, 20)
| | Orchestration | Choreography |
|---|---|---|
| Strength | workflow state, error handling, retry/restart, queryable "where is it" | scale, decoupling, extensibility (add listeners) |
| Cost | bottleneck, orchestrator SPOF, coupling to participants | error paths force new links; no owner of state; testing |
| Pick when | >2 steps with failure/retry, human wait, approvals | high scale, rare failures, simple linear fan-out |
- One orchestrator per workflow, not a global bus. It owns workflow state (status row + step log) and resumes from last completed step.
- Choreographed front-controller that accumulates logic = hidden orchestrator: make it explicit.
- Workflow state in choreography: front controller, stateless query of all participants, or state in the message (stamp coupling).
- Avoid trigger chains (DB trigger -> function -> write -> trigger); loop-check them.

## Sagas and state machines (Ford ch12)
- Eight saga types = communication x consistency x coordination. Keep: sync/eventual/orchestrated (balanced, popular); async/eventual/choreographed (highest throughput, linear flows only); parallel async/eventual/orchestrated. Avoid async+atomic+choreographed (worst), sync+atomic+orchestrated (bottleneck).
- Compensation: visible side effects (others saw the intermediate state), can itself fail, user waits for undo. Use only where the apology is cheap.
- Preferred: **state machine.** Model flow as finite states with a transition table (from state, event/action, to state). On failure stay in state and retry; each state has exactly one retry/exit action. Explicit `pending` states (BASE soft state).
- Registry of which components take part in each multi-step flow, so a change knows its test scope.
- No distributed transaction (2PC) across a third-party call. Need a transaction across two owners => move the boundary.

## Event payload and delivery (R&F ch15; Kleppmann ch12-13)
- Payload: key + changed fields + prior values, one event per business outcome. Version/timestamp so consumers drop stale or out-of-order events.
- Persist before ack. Consumer acks after effect commits. At-least-once + idempotent consumers (dedup record in same transaction).
- Max-attempts and a `dead` status on job tables; alert on any dead row.
- Lease/lock with expiry needs a fencing check on the protected write.
- Push/realtime notifications carry the row version; client refetches until local version >= it (notification can beat data).

## Integration with externals
- Record each dependency's published SLA/SLO (or "none"), rate caps, degraded behaviour. Unknown tech or unknown likelihood rates high risk.
- Breaker where a pool can be exhausted or a dependency has a rate cap. Retry only transient errors, backoff + jitter, bounded.
- Abstract paid/volatile providers behind one internal interface (e.g. LLMs: validation + sampled logging so models swap and compare).
- Anti-corruption mapping at the boundary; do not leak vendor shapes into the domain.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Endpoint returns `select *`/whole entity | read handler/view definitions | stamp coupling -> field list per consumer |
| Field removed/renamed in one release, old clients error | diff schema vs deployed client versions; error logs by app version | no expand/contract -> add old field back, schedule removal |
| No `/v`, header or capability negotiation yet mobile/desktop clients are installed | grep client + API for version | uncontrollable consumers -> version or tolerant reader |
| List endpoint without limit/cursor | grep list handlers for `limit`/`next` | unbounded -> paginate |
| Client branches on error message text | grep `message.includes`/`.match(` on errors | no code field -> add codes |
| POST/job handler with retries but no idempotency key | grep retry config; look for dedup table | duplicate effects -> key + same-txn record |
| Webhook/consumer acks before commit | read handler order | lost work -> ack after commit |
| Trigger/webhook chain writes a table that fires the same trigger | trace trigger graph | poison loop -> guard column or orchestrator |
| Multi-step flow with no status column | read workflow code | untraceable, unrecoverable -> state machine table |
| Compensating code with no failure path | grep `rollback`/`undo`/`compensate` | compensation can fail -> state machine or manual queue |
| Queue/job table with no attempts/dead status | schema | poison message loops -> add attempts, dead, alert |
| Sync call from a request path to a rate-capped API without breaker/queue | grep outbound clients; timeouts | burst failure -> queue, breaker, cache |
| Outbound HTTP call without timeout | grep clients for timeout param | hang -> explicit timeout |
| Event with only an id and consumers re-derive "what changed" | read payload and consumers | anemic event -> add changed fields + old values |
| Consumer ignores unknown fields on read but drops them on write-back | round-trip test with extra field | lost-field hazard -> preserve extensions |

## Pitfalls
- Versioning everything (internal, same-deploy) adds permanent cost; versioning nothing breaks installed clients.
- Async everywhere "for scale" without a measured burst.
- Orchestrator implemented as a giant function with all business logic.
- Retrying non-idempotent calls after timeout.
- Treating a database schema as private when another app reads it.

## Further depth
Ford ch9-13 (ownership, access, workflows, sagas, contracts); R&F ch15, ch19-20; Kleppmann ch5, ch8, ch12-13.
