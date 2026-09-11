---
name: performance
description: Finding and fixing what is actually slow, at any layer. Use when something feels slow, before optimizing anything, when setting performance budgets, profiling, reducing bundle size or memory use, or when the user asks why an app or page is slow, or wants to make something faster.
---

# Performance

One rule above all others: **measure first.** Intuition about what is slow is wrong often enough that acting on it wastes the effort and usually adds complexity to code that was never the problem. Layer-specific material lives in `web-standards` (Core Web Vitals), `database-design` (queries and indexes), `frontend-data-layer` (caching), and `native-code-standards` (profiling C++ and Python).

## The method

1. **Reproduce the slowness** with a specific, repeatable action and a number attached. "The dashboard is slow" is not actionable; "the dashboard takes 6s to first render with 400 ledger rows" is.
2. **Profile.** Find where the time actually goes — browser performance panel, flame graph, `EXPLAIN ANALYZE`, `cProfile`. Do not skip to a theory.
3. **Find the biggest contributor.** Optimizing a 5% cost to zero is invisible. A 60% cost halved is the whole win.
4. **Fix one thing, measure again.** If the number did not move, revert it — you have added complexity for nothing, and keeping it makes the next measurement harder to read.
5. **Stop when it is fast enough.** Set the target in advance, or optimization has no exit condition.

**Always ask where the time goes before asking how to make it faster.** Most "slow app" reports resolve to one waterfall, one unbounded query, or one oversized image — not to code that needed rewriting.

## Know the order of magnitude

Reasoning about the wrong scale is how people spend a day micro-optimizing a loop inside a request that is waiting 800ms on a network call:

| | Rough cost |
|---|---|
| Function call, arithmetic | nanoseconds |
| Main-memory access | ~100 ns |
| Reading 1 MB from memory | ~10 µs |
| SSD random read | ~100 µs |
| **Same-datacenter round trip** | **~0.5 ms** |
| **Cross-continent round trip** | **~150 ms** |

**Almost always, the fix is doing fewer round trips — not making each one faster.** One request that fetches everything beats twenty that each fetch a little, even if each of the twenty is individually quick.

## Where the time usually is

In descending order of how often it turns out to be the cause:

1. **Waterfalls** — sequential awaits that could run in parallel, or a request that cannot start until another finishes. Look at the network panel for a staircase.
2. **N+1** — a query, RPC, or function call per row. See `database-design`.
3. **Unbounded fetching** — pulling thousands of rows to display twenty, or `select("*")` with no filter.
4. **Doing work in the wrong place** — sorting, filtering, or aggregating in the client over data the database could have handled with an index.
5. **Payload size** — uncompressed images, an unsplit bundle, a font nobody needed.
6. **Blocking the main thread** — a synchronous loop, a large JSON parse, PDF or canvas work in the UI thread.
7. **Re-rendering** — a component tree re-rendering on every keystroke because a new object identity is created each render.
8. Only then: the algorithm.

## Budgets

A target that does not exist cannot be missed. Set them before building:

- Page: LCP under 2.5s, INP under 200ms, CLS under 0.1, on a mid-range phone on a throttled connection — not on your machine.
- API: p95 per endpoint. Track the tail, never the average; the average hides exactly the users who are suffering.
- Bundle: a size ceiling per route, checked in CI so a regression fails rather than accumulating.
- Enforce the budget automatically or it will quietly drift.

## Cheap wins, usually in this order

- **Parallelize independent awaits.** `Promise.all` over three sequential calls is often the single largest improvement available and costs one line.
- **Cache what does not change.** Set `staleTime` deliberately; add HTTP cache headers; memoize expensive pure computation.
- **Bound and paginate** every list.
- **Compress and size images properly**, in a modern format, with dimensions set so nothing shifts.
- **Code-split by route** so the first load ships one screen, not the whole app.
- **Move heavy work off the main thread** — a worker, or the server.
- **Index the columns you filter and sort on.**

## Avoid the counterfeit fixes

- **Do not memoize everything.** `useMemo` and `useCallback` have their own cost, and wrapping cheap computations adds noise while hiding the one place memoization would matter. Memoize measured hot paths.
- Do not add a cache without an invalidation story. A stale cache is a correctness bug traded for a performance win.
- Do not micro-optimize inside a request dominated by I/O.
- Do not rewrite in a faster language before confirming the slow part is the language.

## Memory

- Leaks show as growth over a long session, not as a single measurement. Take heap snapshots at intervals and compare.
- Usual causes: listeners never removed, subscriptions never unsubscribed, timers never cleared, an ever-growing cache with no eviction, closures retaining large objects.
- On mobile and desktop apps this matters more than on a page users reload — a leak in a long-lived process ends as a crash.

## Review output

Report: the measured baseline, where the time goes (with percentages), the single biggest contributor, the fix, and the measured result after. **A performance change reported without before-and-after numbers is not a performance change** — it is a guess that also added complexity.
