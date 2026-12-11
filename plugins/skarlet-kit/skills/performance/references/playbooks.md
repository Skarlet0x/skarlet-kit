# Performance playbooks
Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Statistics details: `comparing-numbers.md`; method: `profiling-methodology.md`; fixes: `performance-techniques.md`. Every playbook ends with a before/after table (metric, n, spread, memory).

## 1. Investigate a slow page or endpoint
**Goal:** locate where time goes, fix the largest contributor, prove it.
**Inputs:** URL/route/endpoint, device and network profile, current number, target, recent deploys.
1. Reproduce with a script: fixed input, data volume, throttled network and mid-range CPU for pages. Record baseline (>= 10 runs, median + spread). Check: variance low enough to see a 10% change; else fix the environment first.
2. Split the time: pages -> TTFB vs render vs long tasks (waterfall, performance panel); endpoints -> trace spans per tier (handler, queries, outbound calls, serialisation). Check: percentages sum to ~100%.
3. Take the largest bucket and classify the bound. Network staircase -> parallelise/batch. Many queries -> N+1. One slow query -> plan with actual rows. Big transfers -> payload. Long tasks -> main-thread. Default order if several: waterfalls, N+1, unbounded fetch, wrong-place work, payload, main thread, re-render, algorithm.
4. Check for silent slow paths: dev build, source maps, disabled cache headers, cold function, far region, debug logging.
5. (order matters) Make one change. Re-measure with the same script. Keep only if the number moved beyond the noise floor; else revert.
6. Repeat until target met. Add a guard: query-count assertion, bundle budget, perf test, alert on p95.
**Common mistakes:** profiling on a fast dev machine; fixing the 5% item; measuring with warm cache only; changing three things at once (fix: revert and bisect).
**Done when:** target met on the throttled profile, before/after table with percentages, guard added, tuned constants carry `Reason:`.
**Sources:** Fregly ch5/13/16; Kleppmann ch2; kit previous skill.

## 2. Benchmark a change properly
**Goal:** a trustworthy "A vs B" number.
**Inputs:** two builds (same flags), representative workload, machine.
1. State the question and metric. Build both as release; record commit, flags, versions.
2. Choose workload from production shapes (sizes, mix); include a small and a production-size input.
3. (order matters) Pin environment and measure the noise floor before the A/B run: power plan, no background work, same machine, fixed seeds. Run A/A (A vs A interleaved, >= 10 runs); record spread = noise floor. Check: A/A difference near 0.
4. Warm up (discard until stable); report cold separately if it matters.
5. Run A/B interleaved (ABAB...), >= 10 pairs, same inputs per pair; record time, memory, load time.
6. Analyse: paired differences, bootstrap interval on median ratio; compare to noise floor; per-size breakdown.
7. Verify correctness: B output equals A on edge cases.
8. Report: n, median, interval, memory, environment. Decide: ship only if the interval excludes 0 and exceeds the minimum worthwhile gain, and memory/complexity cost is acceptable.
**Common mistakes:** one run; sequential blocks; dead-code elimination; debug build; tiny input; ignoring memory.
**Done when:** result file stored with environment; claim stated as "x% (interval) on this input, hardware".
**Sources:** PS ch2-3; Fregly ch13, appendix.

## 3. Run a load test
**Goal:** find capacity, knee and failure behaviour.
**Inputs:** target environment (production-shaped), SLO, traffic model, permission, stop condition.
1. Define SLO (e.g. p95 under X ms, error rate under Y) and the workload mix from real logs; seed realistic data volume and warm state per scenario.
2. Verify the load generator is not the limit (its CPU/network) and measures client-side, open-loop for capacity.
3. Smoke at low rate; confirm correctness and metrics wiring (latency histograms, saturation: CPU, pool, queue, memory).
4. Step ramp; hold each step to steady state; record latency percentiles vs load; stop at SLO breach, error onset, or the stop condition.
5. Identify the knee and the saturated resource; capacity = ~85-90% of knee throughput (Fregly ch16).
6. Overload test: exceed capacity briefly; confirm shedding/backpressure, no retry storm, recovery after load drops.
7. Soak (long hold) for leaks and drift.
8. Fix top bottleneck, rerun the same script, compare.
**Common mistakes:** closed-loop only; cache too warm; tiny dataset; testing production unannounced; reading averages.
**Done when:** curve of latency percentiles vs load, knee, limiting resource, capacity number with headroom, overload behaviour recorded, script stored.
**Sources:** Kleppmann ch2; Fregly ch16/17.

## 4. Set and enforce performance budgets
**Goal:** budgets that fail builds before users notice.
**Inputs:** user-journey list, current field data, device/network target.
1. Pick user-visible metrics per journey: page LCP < 2.5 s, INP < 200 ms, CLS < 0.1 (mid-range phone, throttled network); API p95 per endpoint; bundle size ceiling per route; query count per page; memory ceiling for long-lived apps.
2. (order matters) Measure current values with noise (A/A) before setting the number; set budget slightly better than current if healthy, or current + noise as a ratchet if not.
3. Automate: lab test in CI (consistent runner class), bundle-size check, query-count test; field monitoring with alert on p95 breach (duration-gated, min events).
4. Gate rule: fail when median of N runs exceeds budget/baseline by more than noise, persistent over 3 runs. Store baseline file in repo.
5. Ownership and bypass: failures need a fix or a recorded, dated budget change (DECISIONS), never silent bumps.
6. Revisit on hardware/runtime/dependency change; keep last-known-good.
**Common mistakes:** budgets on dev machine; fixed 5% gate flaky; averaging; budgets nobody owns.
**Done when:** CI fails on a deliberate regression (proved with a test commit), dashboards show field vs budget.
**Sources:** Fregly ch13; kit previous skill; Kleppmann ch2.

## 5. Run an A/B test
**Goal:** a decision supported by data with controlled error rates.
**Inputs:** hypothesis, primary metric, baseline rate and variance, traffic, minimum meaningful effect.
1. (order matters) Write the plan before collecting data: one primary metric, guardrails (latency, errors, cost), unit of randomisation, minimum effect, alpha 0.05, power 0.80, n per arm, duration in whole weeks, stopping rule.
2. Compute n from rare-event count (conversions, not visits); if infeasible, increase effect size, pick a more frequent metric, or accept a different decision method.
3. Check consent/privacy requirements.
4. Implement sticky random assignment; log arm per unit. A/A or dry run to check logging and SRM.
5. (order matters) Run to the planned end; do not peek for decisions (monitor guardrails only).
6. (order matters) Check sample-ratio mismatch and data quality before analysing; then analyse primary metric with interval on the difference; effect size; strata (device, new vs returning) for Simpson-type reversals.
7. Secondary and subgroup results are hypotheses; correct for multiplicity.
8. Decide by interval vs minimum effect: ship, drop, or extend (only if pre-planned). Re-test surprising winners.
**Common mistakes:** stopping at first significance; many metrics; trusting p alone; non-random assignment; novelty effect.
**Done when:** plan, data, interval, decision and guardrail results recorded in DECISIONS or the PR.
**Sources:** PS ch3.

## 6. Compare two versions' latency
**Goal:** say whether v2's latency differs from v1's, with interval.
1. Choose environment: benchmark rig (paired, playbook 2) or live canary (concurrent, split traffic).
2. Live: route a small slice to v2, same time window, same traffic mix; tag requests by version.
3. Collect client-side latencies, successful requests separate from failed; keep raw samples or fixed-bucket histograms.
4. Require enough samples: p95 >= 100, p99 >= 1,000 per arm; else report medians and max.
5. Stratify by endpoint/payload size/region; compare within strata.
6. Bootstrap difference of medians and of the target percentile (resample by time block or session); compare to A/A.
7. Report median, p95, p99 with intervals, n, plus error rate and memory/CPU.
**Common mistakes:** before/after on different days; averaging percentiles; ignoring mix change; fast errors dragging v2 down.
**Done when:** table with intervals and a one-line verdict ("p95 -8% [-14, -2]").
**Sources:** PS ch2-3; Kleppmann ch2.

## 7. Profile Python
**Goal:** find hot spots in a Python tool (script, service, PySide app).
1. Reproduce with a deterministic input; time wall-clock end to end (10 runs).
2. Sampling profiler first (attach to running process, flame graph); deterministic profiler (cProfile) for call counts only after. Include native frames if C extensions dominate.
3. Classify: own Python code (interpreter time), library/native, I/O wait, GIL contention, GC/allocation. Wall vs CPU time differ -> waiting.
4. Fixes by class: per-item Python loops -> vectorised/native library; repeated work -> hoist/cache; I/O -> concurrency (threads/async), batching; CPU parallel -> processes; import time -> lazy imports; allocations -> generators/chunks; GUI -> keep GUI thread free, worker with signals.
5. Memory: tracemalloc snapshots over repeated actions; compare top allocation sites.
6. Frozen builds: profile the frozen app too (start-up cost, bundled data, antivirus scanning), not just source runs.
7. One change at a time with equivalence tests; rerun.
**Common mistakes:** profiling with a debugger or trace on; optimising 3% items; threads for CPU work; timing the first (cold import) run.
**Done when:** top five contributors with percentages, fix, after number, correctness test.
**Sources:** Fregly ch5/13 (profile -> mitigation map).

## 8. Speed up a local LLM
**Goal:** more tokens/s or lower latency with acceptable quality.
**Inputs:** model, runtime, hardware, typical prompt/output lengths, quality eval.
1. Baseline protocol (profiling-methodology, local benchmarks): prefill tokens/s, decode tokens/s, TTFT, cold vs warm, sustained, with model digest, quantisation, context, offload, threads.
2. Assert the fast path: confirm device/backend and layers on GPU; compare decode tokens/s to bandwidth / model bytes. Far below -> fix placement first (all layers resident, drivers, correct backend, power plan).
3. Fit: model + KV cache (grows with context) must fit fast memory; reduce context length or KV precision before dropping layers to CPU.
4. Classify: slow TTFT -> prefill (long prompt; trim prompt, cache stable prefix, reuse session); slow decode -> bandwidth (smaller/quantised model, fewer bytes); concurrency -> batch/parallel slots with knee.
5. Prompt side: shorter system prompt, stable prefix first, keep session for prefix reuse, cap output tokens, compact structured-output schema.
6. Quantise in stages (8-bit then 4-bit); each stage: speed on your hardware, quality on your eval incl. format adherence and refusals. Keep previous if quality regresses.
7. Keep model loaded (keep-alive) to avoid cold loads; warm on start-up.
8. App side: stream, cancel on disconnect, cap concurrency, cascade easy tasks to a smaller model only with an eval.
9. Record each change with `Reason:` numbers; keep last-known-good after runtime/model upgrades.
**Common mistakes:** one tokens/s figure; burst results; ignoring thermal; changing quantisation without eval; long context silently offloading layers.
**Done when:** table (prefill, decode, TTFT, memory, quality score) before/after, startup assertion for backend and offload.
**Sources:** Fregly ch8/15/16/17/19; Huyen ch9.

## Detect (reviewing a performance claim or PR)
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| PR says "faster" with no numbers | PR description, bench output | require playbook 2 table |
| Perf fix without test, or tuned constant without `Reason:` | diff | add equivalence test, measured reason |
| Cache/memo added with no hit-rate measure | diff | measure or remove |
| Budget bumped silently | git log of budget file | require DECISIONS entry |
| Benchmark only on small input | bench params | add production-size input |

## Further depth
PS ch3 (A/B, power), Fregly ch5/13/16 and appendix checklist, Kleppmann ch2, Huyen ch9.
