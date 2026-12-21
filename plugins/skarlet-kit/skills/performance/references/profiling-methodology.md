# Profiling and benchmarking methodology
The gates are in `SKILL.md`; alert design is in `monitoring-alerting`. Sources: Fregly ch1, 5, 6-8, 13, 16, 17, 19, 20, appendix; Kleppmann ch2; Huyen ch9; PS for statistics.

## Loop
1. Reproduce with a number. 2. Profile whole system, then zoom. 3. Classify the bound. 4. Hypothesis -> one change -> remeasure. 5. Keep or revert on the number. 6. Stop at target. Budget optimisation time; if the workload is small or one-off, chase only big wins. Prefer the least intrusive change that meets the target (Fregly appendix).
- Rank by share of total (e.g. 45% interpreter, 20% matmul, 10% data load) and map each share to a named mitigation. Fix the largest share first: with 40/50/10 split, fix the 50 (or the 40 if cheaper), not the 10.
- Expect the bottleneck to move after each fix; re-profile every time (Fregly ch8 regimes).
- Theory-driven tweaks regress: one documented case traded compute for memory when the job was not memory-bound and got slower. Revert if the number does not move.
- Two metrics always: the diagnostic metric (cache miss, queue depth, bytes) and the end-to-end time. Proxy utilisation can be 100% while work is wasted; track goodput (useful work per time, cost per completed task) not busy-ness.
- Know a metric's provenance: formula-estimated counts are not hardware counters.

## Bottleneck classes (classify before fixing)
| Class | Signature | First checks | Fix family |
|---|---|---|---|
| CPU-bound compute | cores pegged, throughput scales with cores, flame graph flat on own code | sampling profiler, hot function share | algorithm, vectorise, native lib, parallelise |
| Memory-bandwidth bound | CPU "busy" but IPC low, scaling stops before cores, cost tracks bytes touched | bytes moved / time vs peak | fewer bytes: layout, compress, quantise, fuse passes |
| Latency-bound (serial waits) | low CPU, time = sum of round trips | trace spans, network waterfall | parallelise, batch, colocate, cache |
| I/O-bound (disk, network) | iowait, queue depth, achieved vs theoretical link speed (100 Gbit/s = 12.5 GB/s) | bytes/s vs ceiling, per-file overhead | larger sequential reads, fewer files, prefetch, compress |
| Lock/queue contention | throughput flat while CPU idle, p99 grows with concurrency | wait events, lock profile, queue length | shrink critical section, shard, bound concurrency |
| Memory pressure | growing RSS, GC pauses, swap, page faults | heap snapshots over time | free/bound caches, streaming, pooling |
| Underutilised (starved) | device idle in gaps | timeline gaps correlate with data fetch or periodic job | overlap/prefetch, remove stall |
- Four-regime order for accelerators: underutilised -> latency-bound -> memory-bound -> compute-bound; fixing one exposes the next (Fregly ch8).
- Attribute stalls into stages before tuning: time each stage alone (fetch only, copy only, compute only) and compare to the total idle (Fregly ch5).

## Roofline-style floors (compute the ceiling before optimising)
- Attainable = min(peak compute, bandwidth x arithmetic intensity). Ridge point = peak compute / peak bandwidth. Below it you are memory-bound; more FLOPs help nothing.
- Floors worth computing: network (bytes / link rate + RTT x round trips); disk (bytes / sequential rate); LLM decode tokens/s <= memory bandwidth / bytes read per token (about the model size); one DB round trip >= RTT. If measured is within ~2x of the floor, stop tuning this layer and cut work instead.
- LLM prefill is compute-bound (parallel); decode is bandwidth-bound and sequential (Fregly ch8, ch17). Quantisation speeds decode mostly because fewer bytes are read.
- Speed-of-light check beats guesswork: compare achieved to theoretical, name the gap.

## Choosing the instrument (least intrusive first)
| Question | Instrument |
|---|---|
| Is it slow at all, for whom | field data (RUM), p50/p95 by device and cohort |
| Which tier | distributed trace, request waterfall |
| Which function | sampling profiler (production-safe); flame graph |
| Exact call counts/ordering | deterministic or tracing profiler, only after sampling points at a hotspot |
| Which query | query plan with actual rows and timings; slow-query stats aggregated by total time |
| Memory growth | heap snapshots at intervals, diff retained objects |
| Native stalls, syscalls | OS-level profiler/tracer |
- Python specifics: confirm the profiled path is the one the tests exercise; narrow with a sampling profiler, then `line_profiler` on that one function only, since deterministic profilers inflate the cost of small calls and can reorder the ranking (Gorelick ch2); memory with `tracemalloc` or memray; `python -X perf` (3.12+) shows Python frames in Linux `perf`.
- Heavy profilers do not run continuously in production; sampling plus light metrics do (Fregly ch16).
- Overlay request rate on latency to explain spikes. Periodic dips line up with scheduled work (checkpoint, cron, GC) (Fregly appendix).
- Memory climbing per iteration is a leak; near-OOM causes silent swap slowdowns.
- Count events with application counters (retries, fallbacks, cache miss, batch size), not log grepping.

## Benchmarking protocol
1. Define the question and the metric before running. State the workload (inputs, sizes, mix) and why it is representative; tiny inputs lie.
2. Pin environment: hardware, power plan, background load, build type (release, no debug, no sanitizer), runtime/dependency versions, seeds. Record them with the result.
3. Warm up: discard first N iterations until steady (JIT, caches, connection pools, autotune). Report cold start separately.
4. Run interleaved A/B, 5-10+ repetitions, order randomised if drift is suspected. Statistics: `comparing-numbers.md`.
5. Defeat the optimiser: consume results, vary inputs, prevent hoisting and dead-code removal.
6. Measure memory and load time beside speed: 20% faster at 3x memory is a net loss (Fregly ch13).
7. Check correctness: optimised output equals reference on edge cases and extremes, tight tolerance (Fregly ch13, ch20). Required for every optimised path, especially agent-written.
8. Store results (JSON) with environment and commit; keep last-known-good.
- Compare end-to-end system numbers, not component numbers across different setups (Fregly ch1). Compare models by cost per task, not per-token price or tokens/s (tokenizers differ) (Huyen ch9).
- Sustained vs burst: sustained full load can throttle (thermal, power) and a ~90%-load run can finish faster than 100%. Record clocks/thermals; run long enough to reach steady state (Fregly ch16).
- Throughput vs latency: sweep concurrency/batch, plot latency percentiles vs load, find the knee, operate ~10-15% below peak throughput (Fregly ch16). Batching adds delay at low load.
- Overhead check: compare real vs synthetic input to measure pipeline overhead; target under ~10% (Fregly appendix).

## Load testing
- Open-loop (fixed arrival rate) for capacity and tail; closed-loop (N users with think time) for user modelling. Closed-loop alone hides queueing.
- Ramp in steps, hold each long enough for steady state; stop at SLO breach or error onset. Record saturation signals (CPU, pool, queue, lag).
- Representative data volume and cache state: a tiny table or hot cache gives wrong plans and wrong hit rates. Include realistic request mix and payload sizes.
- Test in an environment shaped like production; load generator must not be the bottleneck (check its own CPU and network).
- Rate-limit and overload behaviour are part of the test: shedding, backoff with jitter, circuit breaking, recovery after load drops (Kleppmann ch2: retry storms keep a system down).
- Do not load-test third-party or production systems without permission and a stop condition.
- Cap concurrency on your own outbound LLM/API calls; fail fast over unbounded queuing (Fregly ch16, ch17 admission control).

## Regression detection
- Perf test beside functional tests: short benchmark on consistent hardware vs stored baseline; fail when median of N runs exceeds baseline by more than the measured A/A spread; require persistence over 3 runs (Fregly ch13). Shared cloud runners vary: use same runner class or compare to a control benchmark in the same job.
- Microbenchmarks of deterministic CPU-bound code (`timeit`, criterion, Benchmark.js): the minimum of repeats estimates the cost without scheduler noise (Gorelick ch2); anything with I/O, allocation or contention gets the median and spread as above. Confirm the benchmarked path is covered by tests first, so the faster version is also the correct one (Gorelick ch2).
- Re-baseline on hardware change; recalibrate alerts. Re-run after every dependency, runtime, driver or model upgrade ("bit rot"); compare to last-known-good (Fregly ch5, ch13).
- Canary/staged rollout of optimisations with real-traffic comparison; tag requests by version and fallback path (Fregly ch16).
- Budgets: set from user-visible goals (see the Budgets gate in `SKILL.md`), check in CI per route/endpoint, fail the build over budget. A gate with no owner or a bypass habit is a drifting gate.
- Write the measured reason beside every tuned constant: `Reason: batch 64 gave +10% throughput at 2 GB (2026-xx bench-id)`. Unrecorded tuning gets "cleaned up".

## Local LLM benchmarks (Ollama, llama.cpp, similar)
- Report separately: prompt-eval (prefill) tokens/s, generation (decode) tokens/s, time to first token, total latency. Never a single "tokens/s".
- Cold vs warm: first request after load or idle-unload includes model load and cache fill; measure both; warm up before sampling.
- Sustained, not burst: run minutes, log thermal/clock state and power plan (laptops throttle).
- Record: model digest, quantisation, context length, batch/threads, GPU layers offloaded, backend/device, prompt length, output cap, KV cache type, concurrency.
- Assert the fast path: log backend and offloaded layer count at startup. Partial offload or CPU fallback "works" at a fraction of the speed (Fregly ch4 silent slow fallback; *derived* for local runtimes).
- Context length multiplies KV memory; long context can push layers out of VRAM and collapse speed. Prefill time grows with prompt length (about quadratic attention part).
- Decode ceiling check: tokens/s <= memory bandwidth / model bytes; far below it means CPU fallback, offload, thread misconfig, or throttling.
- Quantisation: gains are workload-dependent; measure speed on your hardware and context, and quality on your eval (format adherence, refusals included). Step 8-bit before 4-bit; vendor "<1% loss" claims are method- and model-specific (Fregly ch16, ch19).
- Structured output: measure with your exact schema; constrained decoding can cost double-digit percent; consider free decode + validate (Fregly ch15).
- Prefix cache: pays only with shared prefixes; low hits -> first check for byte-identical prefix (tokenizer, whitespace, template) (Fregly ch16).
- Same model weights from different providers/quantisations differ in quality; re-run the eval (Huyen ch9).
- Streaming improves perceived latency, not throughput; cancel generation on client disconnect; time to first *visible* token matters when hidden reasoning/tool steps run.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Local model far below bandwidth/size ceiling | startup log for backend, layers offloaded; `ps`/GPU monitor during run | CPU fallback, partial offload, context too large -> reduce context/quant, fix drivers, assert in startup |
| First request slow, rest fast, benchmark averages both | per-request series | cold start in sample -> warm up, report separately |
| Tokens/s decays over a long run | clock/temperature logs, power plan | thermal throttle -> report sustained, cool or cap load |
| Benchmark result implausibly fast | does output equal reference; is result consumed | dead-code removal, cached result -> verify, vary input |
| Debug/sanitizer/asserts build timed | build flags in bench log | wrong build type -> release build |
| Gain disappears in prod | input size, data volume, cache state differ | unrepresentative bench -> production-shaped data |
| Speedup, but RSS or startup grew | memory column missing from report | trade not measured -> add memory/load time, compare |
| Latency fine at idle, explodes at load | latency-vs-load curve missing | queueing/contention, no knee found -> sweep, set concurrency cap, backpressure |
| Loadgen reports good p99 but users complain | is generator closed-loop, measured server-side | coordinated omission -> open-loop, client-side timing |
| Tuned constants with no comment, or "cleanup" removed them | grep for numeric config in hot paths lacking `Reason:` | knowledge loss -> add measured reason |
| Perf changed after upgrade, nobody noticed | no stored baseline or last-known-good | add perf test and baseline per upgrade |
| Profile shows time in profiler/logging itself | log volume, instrumentation overhead | observer effect -> sampling, lower verbosity |
| Optimisation added, no equivalence test | tests near changed file | missing verifier -> add reference comparison on edge cases |
| Library warns about fallback/copy/"slow path" | grep logs for fallback, deprecated, "falling back" | silent slow path -> treat warning as a finding, fix config |

## Further depth
Fregly ch5 (continuous profiling workflow, 6923-7060), ch8 (roofline, regimes), ch13 (CI regression, correctness tests), ch16 (inference profiling, quantisation, streaming, cascading), ch17 (TTFT/ITL, admission control), ch19 (warm-up), ch20 (verifier in the loop), appendix checklist. Kleppmann ch2 (response time, retry storms). Huyen ch9 (latency metrics, goodput, batch APIs).
