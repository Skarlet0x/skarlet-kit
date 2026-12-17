# Concurrency playbooks
Goal and Done-when are the contract; steps are the default route: reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) stay in sequence.

Model and rules: `concurrency-models.md`; async control flow: `async-and-cancellation.md`; runtime tools: `per-language.md`. The general debugging discipline (reproduce, one change at a time, cause before fix) is `debugging`.

## 1. Diagnose a deadlock or hang
**Goal:** name the wait cycle or the missing wake-up, fix it, and prevent the class.
**Inputs:** the hung process (or a reproduction), runtime and version, recent changes to locking, tasks or timeouts.
1. (order matters) Capture state before restarting: thread stacks (`py-spy dump`, `jstack`, `gdb thread apply all bt`, `kill -QUIT` for the JVM), task trees (`python -m asyncio pstree PID` on 3.14+, tokio-console, coroutine debug dump), CPU usage. A restart destroys the evidence.
2. Classify by CPU: near zero means waiting (deadlock, lost wake-up, wait without timeout, exhausted pool); high means spinning (livelock, busy loop, a CPU task blocking the loop; go to playbook 3).
3. For each blocked thread or task, write what it holds and what it waits for. A cycle is a deadlock; a waiter whose waker is gone (cancelled, crashed, never spawned) is a lost wake-up; all workers waiting on work queued behind them is pool exhaustion (a task that awaits a sub-task on the same bounded pool).
4. Look for the usual causes: two lock orders; a lock held across an `await`, I/O or callback; re-locking a non-reentrant lock; a sync call into an async API from the loop thread; a bounded queue with the consumer waiting on the producer; an external call with no timeout.
5. Fix the cause: one lock order, a shorter critical section, no lock across waits, a separate pool for nested work, a deadline on the wait. A timeout alone turns a deadlock into an error; keep it as the backstop, not the fix.
6. Reproduce in a test: a barrier or injected delay that forces the bad interleaving, or a stress loop, with a test-level timeout so a regression fails instead of hanging CI.
**Common mistakes:** restarting first; adding a timeout and calling it fixed; switching a std mutex to an async mutex instead of shortening the critical section.
**Done when:** the cycle or missing wake-up is named with `file:line`, the fix removes it, a test with a timeout fails on the old code and passes on the new, and every wait on the path has a deadline.

## 2. Diagnose a race or lost update
**Goal:** find the interleaving that breaks the invariant, fix it at the right layer, prove it.
**Inputs:** the wrong result (count, duplicate, stale value), how often, concurrency level, code paths that write the value.
1. State the invariant that broke ("balance never negative", "one row per order", "counter equals events").
2. List every writer of the state and the thread, task, process or machine each runs on. If writers are on different machines, the fix belongs in the data store: `database-design` → `references/transactions-and-concurrency.md`.
3. Find the gap: check-then-act, read-modify-write, lazy init, publish before fully built, an `await` between read and write, two locks taken separately.
4. (order matters) Reproduce before fixing: many concurrent workers on the same key, or an injected delay inside the gap; native code under TSan; Rust under `loom` or Miri. Raise iterations until the old code fails reliably.
5. Fix by climbing the cost ladder only as far as needed: remove sharing (partition, per-worker partial results), atomic operation, one lock over the whole read-modify-write, single-flight for lazy init, or a database constraint or conditional update.
6. Search the codebase for the same pattern and fix those sites too.
**Common mistakes:** a sleep or retry that makes the window smaller; locking the read and the write separately; trusting a GIL or single-threaded runtime to remove races across `await`.
**Done when:** the invariant is written next to the guard, the reproduction fails on the old code and passes many runs on the new, the same pattern elsewhere is fixed or listed, and the sanitizer or debug mode is on in CI for that code.

## 3. Unblock a blocked or starved event loop
**Goal:** keep every loop step short so latency stays flat under load.
**Inputs:** latency graphs (all requests slow together is the signature), runtime, the loop's lag metric if any.
1. Turn on the runtime's detector: asyncio debug mode (slow callbacks over 100 ms are logged), Node `perf_hooks.monitorEventLoopDelay`, tokio-console, Android StrictMode or ANR traces.
2. Profile the loop thread with a sampling profiler during the slow period; the frames on the loop thread that are not awaiting are the blockers.
3. Classify each: blocking I/O call (sync client or driver, file I/O, DNS, `sleep`), CPU work (parse, regex, compression, crypto, serialisation of a big payload), a GIL-holding extension, or microtask churn.
4. Move each: blocking I/O to the async equivalent or a thread pool; CPU work to a process pool or worker; big payloads to streaming; regex on untrusted input to a bounded engine or size limit. A cooperative yield in a loop is the last resort.
5. Add a guard: lint for blocking calls in async functions, a test that fails on slow callbacks, an alert on loop lag.
**Common mistakes:** `to_thread` for CPU work on a GIL build (still contends with the loop); raising the worker count instead of removing the blocker; moving the work to a thread pool without a bound.
**Done when:** loop lag p99 under load is below the target (for example under 50 ms), the profile shows no blocking frames on the loop thread, and a lint or test guards the fixed sites.

## 4. Stop a queue collapse cascade
**Goal:** contain the overload now, then make every queue bounded, observed and drained on purpose.
**Inputs:** queue depths and oldest-item ages per stage, consumer health, memory per host, input rate.
1. (order matters) Contain: stop or throttle the producer at the source, or shed low-priority input; do not restart crashed consumers into a full queue without capacity to drain it. Coordinate as an incident (`incident-response`).
2. Find the first stalled stage: the queue whose consumer stopped or slowed first, from oldest-item age, not depth.
3. Fix that consumer (crash loop, poison message, downstream limit, lock), then drain at a rate downstream can take; estimate catch-up time from drain rate minus input rate (Gorelick ch10).
4. For each queue, set a maximum and a full behaviour (block, reject, drop with counter, spill to disk), a dead-letter state for poison messages, and alerts on consumer liveness and oldest-item age (`architecture-review` → `references/side-effects-and-derived-data.md`).
5. Make consumers idempotent, since redelivery after the incident is at-least-once.
6. Run an overload test: input above capacity for a while; confirm the bound holds, memory stays flat and recovery happens without manual steps.
**Common mistakes:** raising queue limits or host memory (delays the next collapse); alerting on depth only; replaying the backlog faster than downstream allows.
**Done when:** every queue in the path has a bound, full behaviour, dead-letter handling and lag and liveness alerts; the overload test passes; catch-up time is documented.

## 5. Add parallelism to a slow batch job
**Goal:** a measured speed-up that keeps results identical and memory within limits.
**Inputs:** the serial job, a production-size input, the time target, the machine or container limits (CPU quota, memory).
1. (order matters) Measure the serial baseline with the method in `performance` (n runs, spread, peak memory), and split wall time into waiting and computing.
2. Check the cheaper wins first: algorithm, vectorisation, batching I/O, removing N+1 calls (`performance`).
3. Choose the mechanism by bound: waiting → async or a bounded thread pool with a concurrency cap at the remote limit; computing → processes, native data parallelism, or threads on a runtime without a global lock.
4. Partition so workers share nothing: each gets a slice and returns a result; shuffle or use smaller chunks if item cost varies with position; send indices or shared-memory handles rather than large objects (Gorelick ch9).
5. Size the pool by usable cores (affinity and quota, physical not logical for CPU work) and by memory per worker; bound the input buffer (`buffersize`, bounded queue).
6. Handle failure and stop: per-item errors are collected or abort the batch, decided up front; a cancelled run leaves no partial output (write to a temp location and rename, or idempotent writes); per-worker RNG streams.
7. Compare with the baseline: same output (reference-equivalence test), time and peak memory with spread; try a few worker counts and keep the knee, not the maximum.
**Common mistakes:** pool size equal to the host's logical CPUs in a container; pickling the whole dataset per task; shared counters for progress; no equivalence test.
**Done when:** output equals the serial version on the production-size input, the before/after table shows time and peak memory with n and spread, the worker count has a `Reason:` with the measured number, and failure and cancellation behaviour is tested.

## Detect (reviewing a concurrency change)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| PR adds threads, tasks or a pool with no numbers | PR description | unmeasured parallelism → playbook 5 table |
| New shared field written from a callback, task or thread | grep writers; guard comment | unguarded shared state → name the guard or remove the sharing |
| Fix for a race is a `sleep` or retry | diff | window narrowed, not closed → playbook 2 |
| Deadlock "fixed" by adding a timeout | diff | symptom handled → playbook 1, timeout stays as backstop |
| New queue or channel with no size | constructor arguments | unbounded → bound and full behaviour |
| Hang test with no test-level timeout | test config | CI hangs on regression → per-test timeout |

## Sources
Gorelick ch8, ch9, ch10; Kleppmann ch9. Tools and flags as listed in `per-language.md`. Step orders are *(derived)* from the debugging and performance methods in this kit.
