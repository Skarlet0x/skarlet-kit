---
name: performance
description: 'Finding, measuring and fixing what is slow. Use when asked to make code faster or why it is slow, or whether a measured difference is real; for large inputs, data structures, latency, memory leaks, GC, profiling and caching.'
---

# Performance and measurement

Layer-specific material also lives in `web-standards` (Core Web Vitals), `database-design` (queries, indexes), `frontend-data-layer` (caching), `native-code-standards`, `build-performance` (compile speed), `monitoring-alerting` (SLIs, alerts).

## Where to read
| Working on | Read |
|---|---|
| Which number to report, sample size, is a difference real, A/B tests | `references/comparing-numbers.md` |
| Where the time goes, benchmark design, load tests, CI regression gates, local LLM benchmarks | `references/profiling-methodology.md` |
| Which fix by layer; caching, prefetching, warm-up; counterfeit fixes | `references/performance-techniques.md` |
| Memory and GC in C, Python, JavaScript/TypeScript, Rust; container heap limits; leak sources | `references/memory-and-gc.md` |
| Compiled hot paths: Cython, Numba, PyO3, WebAssembly, build settings, SIMD, NDK | `references/compiled-hot-paths.md` |
| Threads, processes, async, parallelising a batch job | `concurrency` skill |
| Bytes per item; arrays, columns, tries, sparse matrices, sketches | `references/compact-data.md` |
| Accidental quadratic patterns, structure choice, sort/search traps | `references/complexity-traps.md` |
| Steps: slow page, benchmark, load test, budgets, A/B, profile Python, local LLM | `references/playbooks.md` |

## The method
The first version comes with its tests and efficient defaults; speed is a separate step, because the hot path is only known once something runs, and those tests prove the faster version still correct. A hot path without tests gets them before it is optimised.
1. Reproduce with a repeatable action and a number: "6 s to first render with 400 ledger rows". Set the target.
2. Profile before theorising (sampling profiler, browser panel, `EXPLAIN ANALYZE`): waiting or working?
3. Take the biggest contributor.
4. Fix one thing and measure again. If the number did not move, revert it.
5. Stop at the target.

Time usually goes, in descending frequency, to: sequential awaits, N+1 calls, unbounded fetching, work in the wrong place (client sorting what an index could), payload size, main-thread blocking, re-rendering from new object identities, and only then the algorithm. Fix in order: parallelise, batch, bound, cache. Compute the floor first: decode tokens/s is at most memory bandwidth divided by model bytes.

| What it costs | About | | What it costs | About |
|---|---|---|---|---|
| main-memory access | 100 ns | | number in a typed array | 4-8 bytes |
| 1 MB read from memory | 10 µs | | integer in a Python list / set | 40 / 66 bytes |
| SSD random read | 100 µs | | integer in a JavaScript `Set` / `Map` | 21 / 29 bytes |
| round trip in one data centre | 0.5 ms | | three-field Python record: slots / class / dict | 64 / 105 / 192 bytes |
| round trip across continents | 150 ms | | three-field JavaScript object / typed columns | 56 / 12 bytes |

One round trip outweighs thousands of function calls, so count trips before tuning loops; estimate items × bytes × copies before choosing a structure.

Structure by access pattern first, then by bytes per item once a collection can reach about 100,000 items: numbers in typed arrays, records in slotted classes or columns, static lookups in sorted arrays, approximate counts in sketches.

## Gates
- **Measured change:** report baseline, result, n, spread and memory; the change ships with a reference-equivalence test. Faster with memory tripled is a regression.
- **Honest numbers:** median plus spread (IQR or bootstrap interval); the mean only for totals and capacity. Tail targets for waits; never average percentiles. *(derived)* p95 needs 100+ samples and p99 1,000+; below that, report max and count.
- **Comparisons** use interleaved, paired runs: 10+, warm-up discarded, A/A noise floor stated, production-sized inputs. No winner after peeking, or as the best of many metrics or variants.
- **Budgets exist before building:** page LCP under 2.5 s, INP under 200 ms, CLS under 0.1 on a mid-range phone with a throttled network, not the developer machine; API p95 per endpoint; a bundle ceiling per route. CI enforces hot paths with a threshold taken from measured noise; raising a budget needs a recorded reason.
- **Caches** need a maximum size with eviction, an invalidation story and a measured hit rate. An expiry time alone is not a bound: an entry nobody asks for again is never removed. Memoise measured hot paths only.
- **Complexity findings state n:** a quadratic pattern counts only when the collection is unbounded in production; confirm at n, 2n, 4n. Change language only once it is the slow part.
- **Silent slow paths** to rule out: CPU fallback, uncached or debug build, power-saver mode, thermal throttling, a library copying data.
- **Local-model benchmarks** report prompt-eval and generation tokens/s separately, cold vs warm, sustained rather than burst, with context length, quantisation and offload.
- **Tuned constants** carry the measured reason next to them (`Reason:` with the number). Re-measure after an upgrade; keep the last-known-good number.
- **Memory leaks** show as growth over a long session: compare heap snapshots at intervals. A runtime's heap limit sits below the container's memory limit with headroom.

## Review output
Baseline (n and spread), percent per component, the fix, the measured result and memory.
