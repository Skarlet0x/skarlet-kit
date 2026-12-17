# Performance techniques by layer
Apply only after profiling names the layer. Order within each layer = payoff order. Related: `database-design`, `frontend-data-layer`, `web-standards`. Sources: Kleppmann ch1-2; Fregly ch5, 13, 16; Huyen ch9/10; kit's previous skill.

## Cross-layer ordering
Do less work > do it fewer times (batch, cache) > do it in parallel > do it closer > do it faster. Fewer round trips beats faster round trips. Work moves to where data lives (filter/sort/aggregate in the database, not the client).

## Network round trips
- **Parallelise independent awaits** (gather-all). Pays when calls are independent and each costs RTT; often the biggest single win. Cap concurrency; respect rate limits. Pitfall: parallelising dependent calls changes semantics; partial failure handling needs per-call error paths.
- **Batch / one request fetches everything needed** (aggregate endpoint, `IN (...)`, bulk write, GraphQL-style field selection). Pays at high RTT (mobile, cross-region). Avoid when payload then exceeds need; cap batch size.
- **Remove sequential dependency**: preload on intent (hover, route prediction), start fetch before render, embed data needed at first paint in the HTML.
- **Reuse connections**: keep-alive, connection pool, HTTP/2 multiplexing; create clients/sessions/handles once, not per call (Fregly ch4: per-call setup cost 100x steady state). Cold TLS+DNS cost matters on serverless; pre-warm or pool.
- **Colocate** compute and data (same region); an edge function calling a far database pays RTT per query. Cross-continent RTT ~150 ms x N queries is the page time.
- **Compression** (text content types), efficient encodings, delta responses, conditional requests (ETag/304).
- **Fan-out control**: a request waiting on N backends is as slow as the slowest; reduce N, hedge slowest only at measured benefit, set timeouts and degrade gracefully (Kleppmann ch2).
- Polling: cost = clients x rate x per-poll cost; prefer push/subscription or long intervals with backoff.
- Verify: waterfall has no staircase; request count and total time before/after; p95 on a throttled network.

## Queries and data access
- Look at the actual plan with real row counts. Fix in order: N+1 -> missing/unusable index (function on column, type mismatch, leading wildcard) -> unbounded results -> selecting unneeded columns -> over-fetched joins -> locking.
- **Pagination**: keyset over offset past a few thousand rows; stable order key; total counts are a separate (maybe approximate) query.
- **Batch writes** (multi-row insert, upsert) over per-row; keep transactions short; avoid hot-row contention.
- **Materialised/derived data**: trade write work and staleness for cheap reads; decide which derived writes may be dropped or sampled vs must deliver (Kleppmann ch2 timelines case). Pays when read:write ratio is high and staleness tolerable.
- Indexes: each costs writes, storage and planner choice; add only for observed filter/sort/join; verify the plan uses it and the p95 improves; drop unused.
- Pool sizing: connections are a scarce resource; many serverless instances x pool size can exhaust the database; use a pooler.
- Verify: rows scanned vs returned, buffer hits vs reads, calls per request (a test asserting the query count per page), p95.

## Caching
- Pays when: reads >> writes, expensive to compute, tolerant of staleness, key space bounded, hit rate high. Measure hit/miss for every cache (HTTP, app, DB, prefix, embedding) (Fregly ch16); low hit rate means shrink or drop it.
- Layers outermost first: browser/CDN (HTTP cache headers, immutable fingerprinted assets) > app/query cache with explicit stale time (stale-while-revalidate) > server memo > DB.
- Define before adding: key (includes user/tenant if output depends on them; leaks of one user's cached answer to another are a documented failure, Huyen ch10), TTL or invalidation trigger, max size and eviction, stampede protection (single-flight, jitter), cold-cache behaviour.
- Never cache outputs generated from per-user data under a shared key. Never cache errors without short TTL.
- LLM caches: provider prompt caching needs a byte-identical stable prefix (static content first, variable last); exact-match cache is safe; semantic cache needs measured hit and wrong-hit rates and a tuned threshold, else skip (Huyen ch9/10).
- Memoisation: only measured hot pure functions; hooks-style memo has its own cost.
- Verify: hit ratio, p95 hit vs miss, staleness incidents = 0, cold start acceptable.

## Payload and assets
- Images: right size per viewport (srcset), modern format, explicit dimensions (no layout shift), lazy-load below fold, never ship original camera files.
- JS/CSS: code-split by route, tree-shake, remove unused dependencies, defer non-critical; budget per route in CI; inspect bundle composition before optimising code.
- Fonts: subset, preload only what first paint needs, display swap.
- API: field selection, pagination, compress, avoid sending whole records for list views; cap response size.
- Verify: transferred bytes per route, LCP element, bundle analyser diff in CI.

## Main-thread and rendering
- Long task > 50 ms blocks input; INP budget 200 ms. Move heavy work (parsing big JSON, PDF, canvas, crypto, sorting 10k+) to a worker or server; chunk and yield otherwise.
- Re-render storms: new object/function identity every render, state too high in the tree, subscriptions to whole stores. Fix by narrowing state and subscriptions first; memoise only measured components (profiler shows render counts and time).
- Virtualise long lists; debounce input handlers; avoid layout thrash (batch reads then writes); animate compositor properties.
- Desktop UI (e.g. Qt/PySide): never block the GUI thread; use worker threads/processes with signals; batch model updates; avoid per-row widget creation.
- Verify: performance profile of the interaction, long-task count, INP, frame times.

## Memory
- Leak signature = monotonic growth across repeated identical actions, not one measurement. Heap snapshots at intervals, diff retained size by constructor.
- Common causes: listeners/subscriptions/timers never removed, unbounded caches or maps keyed by id, closures retaining large objects, detached DOM, queue without bound.
- Fix: bound every cache and queue (size + eviction), tie lifetime to owner (dispose/cleanup), stream instead of loading whole files, process in chunks, pool large buffers.
- Long-lived processes (apps, workers) crash on leaks; pages that reload hide them.
- GC pauses show as tail latency; reduce allocation in hot loops before tuning GC.
- Local models: weights resident; paging to CPU/NVMe costs transfer latency but beats failing; KV cache grows linearly with context and batch (Fregly ch16; Huyen ch9).
- Verify: RSS/heap plateau over a soak run, peak memory in the benchmark table.
- Per-runtime models, leak sources, heap limits and tools (C, Python, JavaScript/TypeScript, Rust): `memory-and-gc.md`.

## Concurrency and CPU work
Mechanism choice, shared state and backpressure in depth: `concurrency` → `references/concurrency-models.md`.
- Match mechanism to bound: I/O-bound -> async/threads; CPU-bound -> processes/native/vectorised (runtimes with a global lock do not speed up CPU threads); memory-bound -> reduce bytes, not threads.
- Vectorise/batch per-item loops (avoid per-element interpreter work in hot paths); use native libraries before hand-tuning; check what the compiler/library already does before custom code (Fregly ch10); custom kernels or tricks only for confirmed bottlenecks, since each is permanent maintenance and may break on upgrade.
- Bound concurrency and queue length; admission control (reject fast when busy) beats unbounded queueing (Fregly ch17). Retries: backoff with jitter, budget, circuit breaker; retry storms sustain overload (Kleppmann ch2).
- Pipeline and prefetch: overlap preparing item N+1 with processing N; verify overlap occurs on a timeline.
- Contention: shorten critical sections, shard locks/keys, avoid hot rows.
- Algorithmic: only after the above; confirm complexity class with scaling measurements (double n, observe time).

## LLM and API call cost/latency
- Latency = TTFT + per-token time x output tokens. Output length is the main lever (output tokens cost more and add serial time); cap max output; shorter schemas.
- Stream user-facing text; cancel upstream on disconnect/Stop; bound buffers; disable submit while in flight and dedupe server-side (double click = double bill) (Fregly ch16).
- Cheapest adequate model per step; route/cascade only at volume with an eval and request tagging for model used and fallback (Fregly ch16).
- Non-interactive bulk (re-embedding, nightly eval runs, migration reprocessing) via batch endpoints (Huyen ch9).
- Parallelise independent model/tool calls; count provider calls per request in a test (frameworks hide calls).
- Compression of context: verify compressed context still answers key questions (Fregly ch16).

## When a technique does not pay (common counterfeits)
Memoise everything; cache with no invalidation; micro-optimise inside an I/O-dominated request; rewrite in a faster language before locating the cost; add an index by guess; add a semantic cache or cascade without volume; custom kernel for a non-bottleneck; moving to a bigger instance when the bound is a serial round trip.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Network panel shows staircase of requests | HAR/trace, request start times | sequential awaits -> gather independent calls |
| `await` inside `for`/`map` loop over IDs | grep `await` within loops, ORM call in loop | N+1 or serial I/O -> batch query, `IN`, bulk endpoint |
| Query count per page grows with rows | log/count statements in a test | N+1 -> join/batch; add query-count assertion |
| `select *` or no `limit`/pagination on list endpoints | grep queries, review handlers | unbounded fetch -> columns + keyset page |
| Offset pagination with large offsets | grep `offset`, plan shows large discards | switch to keyset |
| Filter/sort in client over fetched arrays > ~1k | grep `.filter(`/`.sort(` on fetched data | move to query with index |
| Seq scan in plan on large table with selective filter | `EXPLAIN (ANALYZE, BUFFERS)` | missing/unusable index; function on column; type mismatch |
| Client/session created inside request handler or loop | grep constructors for HTTP/DB clients in hot path | per-call setup cost -> module-level/pool |
| Cache without TTL/size/invalidation | grep cache objects, maps used as caches | unbounded memory + staleness -> bounds, key, invalidation |
| Cache key lacks user/tenant for personalised output | review key construction | data leak risk -> include identity or do not cache |
| `useMemo`/`memo` blanket usage, no profiler evidence | grep count vs profiler traces | counterfeit fix -> remove, memo hot spots only |
| Large image or unsized `<img>` | grep img tags missing width/height/srcset; asset sizes | oversize/CLS -> resize, modern format, dimensions |
| One bundle for every route; large dependency for tiny use | bundle analyser output | missing splitting -> lazy routes, lighter dependency |
| Long synchronous task in UI thread | profiler long tasks; grep sync file/JSON/PDF work in handlers | main-thread block -> worker/chunk |
| Listener/timer/subscription added without removal | grep add/subscribe with no matching cleanup in effect/dispose | leak -> cleanup on unmount/dispose |
| Retry loop without backoff/jitter/limit | grep retry code | retry storm -> exponential backoff + jitter + cap + breaker |
| LLM call per list item or per loop turn without a cap | grep model calls in loops | cost and latency -> batch, parallel with cap, loop limit |
| Upstream model call continues after client left | check abort signal propagation | wasted tokens -> cancel on disconnect |
| Prefix-cache hit rate low | usage fields from provider; diff of two prompts' first N bytes | variable text before static prefix, template drift -> reorder, normalise |
| Edge function far from database region | deployment region config vs DB region | RTT per query -> colocate or batch |

## Further depth
Kleppmann ch2 (derived data, fan-out, tail), ch3-4 (storage/indexes). Fregly ch5 (pipelines, overlap), ch13 (profile -> mitigation map), ch16 (inference app-level). Huyen ch9 (caching, batching, latency), ch10 (caches, routers).
