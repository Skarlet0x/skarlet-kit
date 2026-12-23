---
name: performance
description: 'Finding, measuring and fixing what is slow. Use when asked to make code faster or why it is slow, or whether a measured difference is real; for large inputs, data structures, latency, memory leaks, GC, profiling and caching.'
---

# Performance and measurement

Measure first, change one thing, measure again. Intuition about where time goes is wrong often enough that acting on it adds complexity to code that was never the problem. Layer-specific material also lives in `web-standards` (Core Web Vitals), `database-design` (queries, indexes), `frontend-data-layer` (caching), `native-code-standards` (native and Python profiling), `build-performance` (compile speed), `monitoring-alerting` (SLIs, alerts).

## Where to read
| Working on | Read |
|---|---|
| Which number to report, sample size, percentiles, is a difference real, A/B tests | `references/comparing-numbers.md` |
| Where the time goes, bound classification, benchmark design, load tests, CI regression gates, local LLM benchmarks | `references/profiling-methodology.md` |
| Which fix by layer and when it pays; caching, prefetching and warm-up; counterfeit fixes | `references/performance-techniques.md` |
| Memory and garbage collection in C, Python, JavaScript/TypeScript, Rust; heap limits in containers; leak sources per runtime | `references/memory-and-gc.md` |
| Compiled and native code for a hot path: Cython, Numba, PyO3, WebAssembly, Node addons, Rust and C/C++ build settings, SIMD, NDK; shipping it | `references/compiled-hot-paths.md` |
| Threads, processes, async, locks, races, deadlocks, blocked event loops, backpressure, parallelising a batch job | `concurrency` skill |
| Bytes per item for each structure; arrays, columns, sorted arrays, tries, sparse matrices, Bloom filters and HyperLogLog when memory matters | `references/compact-data.md` |
| Accidental quadratic patterns per language, structure choice by access pattern, sort/search correctness traps | `references/complexity-traps.md` |
| Step-by-step: slow page, benchmark, load test, budgets, A/B, compare versions, profile Python, local LLM | `references/playbooks.md` |

## The method
Make it work, make it right, make it fast (Gorelick ch1). Writing code is cheap for an agent, so the first two are one step: the first version comes with its tests and efficient defaults *(derived)*. Speed stays a step of its own, because the hot path is only known once something runs and can be profiled, and those tests are what prove the faster version still correct. A hot path without tests gets them before it is optimised.
1. Reproduce the slowness with a specific, repeatable action and a number: "6 s to first render with 400 ledger rows", not "the dashboard is slow".
2. Profile; do not skip to a theory (browser performance panel, flame graph, `EXPLAIN ANALYZE`, `cProfile`).
3. Take the biggest contributor. Optimising a 5% cost to zero is invisible; a 60% cost halved is the win.
4. Fix one thing and measure again. If the number did not move, revert it: kept complexity makes the next measurement harder to read.
5. Stop at a target set in advance, or optimisation has no exit condition.

## Intake
1. What exactly is slow, for whom, on which device and network, and what is the number now?
2. What is the target, and who set it (budget, SLO, complaint)?
3. Latency, throughput, tail (p99), memory growth, or start-up/cold behaviour?
4. Waiting (network, disk, locks, queues) or working (CPU, memory bandwidth)? Unknown until profiled.
5. Is the comparison paired and repeatable (same input and machine, interleaved), and how noisy is the metric run to run (A/A spread)?
6. What must not get worse (correctness, memory, quality, security, battery)?

## Order of magnitude (reason at the right scale)
| | Rough cost |
|---|---|
| Function call, arithmetic | nanoseconds |
| Main-memory access | ~100 ns |
| Reading 1 MB from memory | ~10 µs |
| SSD random read | ~100 µs |
| Same-datacenter round trip | ~0.5 ms |
| Cross-continent round trip | ~150 ms |

Micro-optimising a loop inside a request that waits 800 ms on a network call is wasted effort. Fewer round trips beats faster round trips: one request fetching everything beats twenty fetching a little. Compute the floor first: decode tokens/s is at most memory bandwidth divided by model bytes; a 100 Gbit/s link is at best 12.5 GB/s *(Fregly ch4, ch8; derived)*.

## Where time usually goes (descending frequency)
1. Waterfalls: sequential awaits that could run in parallel (a staircase in the network panel).
2. N+1: a query, RPC or call per row.
3. Unbounded fetching: thousands of rows to show twenty, `select *` with no filter.
4. Work in the wrong place: the client sorts what an index could.
5. Payload size: unsplit bundle, oversized images, unneeded fonts.
6. Main-thread blocking: synchronous loops, large JSON parse, PDF or canvas work.
7. Re-rendering from new object identities each render.
8. Only then the algorithm.

## Defaults
- Report median and a spread (IQR or bootstrap interval) with n; the mean only for totals and capacity.
- Tail targets (p95, p99) for waits; never average percentiles; aggregate histograms or raw samples.
- Compare versions with interleaved, paired runs; 10+ runs, discard warm-up, state the A/A noise floor.
- Start with a sampling profiler, the browser panel or the query plan; add tracing where the sample points.
- Fix in order: parallelise, batch, bound, cache.
- Structure by access pattern first, then by bytes per item once a collection can reach about 100,000 items: numbers in typed arrays, records in slotted classes or columns, static lookups in sorted arrays, approximate counts in sketches (`references/compact-data.md`).
- Cheap wins, usually in this order: parallelise independent awaits, cache what does not change (set `staleTime` deliberately), bound and paginate lists, size and compress images, code-split by route, move heavy work off the main thread, index filtered and sorted columns.

## Gates
- **Measured change:** a performance change is reported with baseline, result, n, spread and memory. Without before/after numbers it is a guess that added complexity, and some such "fixes" made things slower.
- **Budgets exist before building:** page LCP under 2.5 s, INP under 200 ms, CLS under 0.1 on a mid-range phone with a throttled network, not the developer machine; API p95 per endpoint, never the average, which hides the users who suffer; a bundle ceiling per route. Enforce in CI for hot paths with the threshold taken from measured noise, or the budget drifts. Bumping a budget needs a recorded reason.
- **Optimisations** ship with a reference-equivalence test and a before/after benchmark including memory; faster with memory tripled is a regression.
- **Caches** need a maximum size with eviction, an invalidation story and a measured hit rate before they ship. An expiry time alone is not a bound: an entry nobody asks for again is never removed, so a map keyed by id grows until the process runs out of memory. Hit rate and invalidation matter because a stale cache trades a correctness bug for a speed win. Memoise measured hot paths only; blanket `useMemo`/`useCallback` adds noise and hides the one place it matters.
- **Complexity findings state n:** a quadratic pattern is a finding only when the collection is unbounded in production; name the assumed n and confirm with a scaling run at n, 2n, 4n (`references/complexity-traps.md`).
- **Do not rewrite in a faster language** before confirming the slow part is the language.
- **Percentile sample sizes** *(derived)*: p95 needs 100+ samples and p99 1,000+; with fewer, report the max and the count.
- **Local-model benchmarks** report prompt-eval and generation tokens/s separately, cold vs warm, sustained rather than burst, with context length, quantisation and offload recorded.
- **Tuned constants** carry the measured reason next to them (`Reason:` with the number). Re-measure after a dependency, runtime or model upgrade and keep the last-known-good number.
- **Memory leaks** show as growth over a long session, not one measurement: heap snapshots at intervals, then compare. In long-lived apps a leak ends as a crash. A runtime's heap limit sits below the container's memory limit with headroom (`references/memory-and-gc.md`).

## Top pitfalls
1. Optimising by theory; a fix with no before/after number.
2. Comparing today's run with last week's, or the mean of 3 runs with no spread.
3. Averages and averaged percentiles; p99 quoted from 50 samples.
4. Benchmarking the cold or burst case and reporting it as steady state; ignoring thermal throttling.
5. Silent slow paths: fallback to CPU, uncached build, debug build, power-saver mode, a library copying data.
6. Memoising everything, caching without invalidation.
7. Declaring a winner after peeking, across 20 metrics, or on the best of many variants.
8. Tiny or synthetic inputs extrapolated to production sizes.
9. An optimised path with no equivalence test.
10. Measuring on the developer machine instead of a mid-range phone on a throttled network.

## Review output
Report the measured baseline (n and spread), where the time goes (percent per component), the biggest contributor, the fix, the measured result after, and memory.
