---
name: concurrency
description: 'Concurrency and parallelism: threads, processes, async/await, asynchronous I/O, event loops, locks, atomics, race conditions, deadlocks, cancellation, timeouts and backpressure. Use when writing or reviewing code that runs work at the same time; choosing threads, processes or async; debugging a hang, deadlock, race, lost update or blocked event loop; the GIL or free-threaded Python, asyncio, promises, worker threads, tokio or coroutines; or making a slow batch job parallel.'
---

# Concurrency

Concurrency is a correctness problem first and a speed problem second. The cost of a concurrent design is the state it shares: every shared mutable value needs a rule for who may touch it and when, and each such rule is a place for a race or a deadlock. Prefer designs that share nothing, then designs that pass ownership through bounded queues, and only then locks. Every task has an owner that awaits or cancels it, a deadline, and a bound on how much work it may queue. Neighbours: database locking and isolation in `database-design` → `references/transactions-and-concurrency.md`; durable queues, outbox and idempotent consumers in `architecture-review` → `references/side-effects-and-derived-data.md`; process shutdown and signals in `architecture-review` → `references/process-lifecycle.md`; task and listener leaks in `performance` → `references/memory-and-gc.md`; Qt worker threads in `desktop-app` → `references/qt-patterns.md`; client fetch races in `frontend-data-layer`; real-time threads and lock-free rings in `systems-programming`.

## Where to read
| Working on | Read |
|---|---|
| Threads vs processes vs async vs data parallelism; pool sizing; shared-state cost ladder; locks; backpressure and bounded queues | `references/concurrency-models.md` |
| Event loops, blocking the loop, asynchronous I/O underneath (epoll, io_uring, IOCP, async file reads), structured concurrency, cancellation, timeouts and deadlines, holding task references, errors in background tasks | `references/async-and-cancellation.md` |
| C and C++, Python (GIL, free-threaded build, multiprocessing, asyncio), JavaScript/TypeScript, Rust (Send/Sync, tokio), Kotlin coroutines | `references/per-language.md` |
| Step-by-step: deadlock or hang, race or lost update, blocked event loop, queue collapse, parallelising a batch job | `references/playbooks.md` |

## Intake
1. What is the work bound by: waiting (network, disk, locks, a remote service) or computing? Measured or assumed?
2. Which runtime and version: Python version and build (GIL or free-threaded), Node version, tokio or another runtime, Kotlin dispatcher, C/C++ standard?
3. What state is shared between the concurrent parts, who writes it, and could each part own its own slice instead?
4. What bounds the work: max in-flight tasks, queue length, downstream rate limit, memory per worker?
5. How does it stop: who cancels each task, what deadline applies, what happens to half-done work on cancel or shutdown?
6. What happens on partial failure: one task fails, the others continue, are cancelled, or the whole batch retries?
7. How will a race be tested: sanitizer, stress loop, deterministic scheduler, or only reasoning?

## Decision points and defaults
| Decision | Default | Switch when |
|---|---|---|
| Mechanism for I/O wait | the runtime's event loop (asyncio, Node, tokio, coroutines) | the codebase is synchronous and the fan-out is small: a bounded thread pool |
| Mechanism for CPU work | data parallelism in native code (vectorised library, rayon, worker pool) or processes | free-threaded Python with thread-safe dependencies, or a native extension that releases the GIL: threads |
| Sharing state | none: partition the input so each worker owns its slice | results must merge: send them back over a channel or return values; a lock only for state that is truly shared |
| Lock kind | the plain blocking mutex, held for a few lines, never across an await or I/O | the lock must be held across an await: the runtime's async mutex, or restructure |
| Several locks | one global acquisition order, written down | the order cannot be fixed: acquire all at once (`std::scoped_lock`) or try-lock with back-off |
| Spawning tasks | inside a scope that awaits them (TaskGroup, coroutineScope, JoinSet, `thread::scope`) | the task outlives the request: register it with an owner that cancels it at shutdown |
| Fan-out of N items | a concurrency cap (semaphore or fixed worker count) sized by the downstream limit | items are few and fixed: launch all |
| Queue between stages | bounded, producer waits when full | latency matters more than completeness: shed or drop with a counter |
| Waiting on anything external | a deadline passed down from the caller | none: a wait without a deadline is a hang waiting to happen |
| Failure of one task in a group | cancel the siblings and raise | results are independent and partial success is useful: collect each outcome (`allSettled`, `return_exceptions`, `supervisorScope`) |
| Pool size, CPU work | physical cores available to the process (affinity and container quota), not logical CPUs | measured scaling says otherwise |
| Pool size, I/O work | the remote side's concurrency limit, tuned by measurement | none |

## Gates
- **Shared mutable state is named.** Each value written by more than one thread or task has a stated guard (lock, owner thread, atomic, single writer) in a comment or type. Without the rule nobody can review the change that breaks it.
- **No unowned tasks.** Every spawned task, thread or promise is awaited, joined or held by an owner that cancels it. A fire-and-forget task loses its errors, can be garbage collected mid-run in Python, and keeps running after its caller gave up.
- **Every queue and fan-out is bounded.** An unbounded queue turns overload into memory growth and then an OOM kill far from the cause (Gorelick ch10).
- **Every external wait has a deadline,** and deadlines propagate from the caller instead of restarting per hop, so a cancelled request stops its downstream work.
- **Cancellation is not swallowed.** Code that catches the runtime's cancellation signal re-raises it after cleanup; structured scopes and timeouts depend on it.
- **Nothing blocks the event loop.** CPU work and blocking calls run in an executor, worker or process; the loop's slow-callback warning is a finding, not noise.
- **Races are tested, not argued.** Native code runs ThreadSanitizer in CI; async code runs with the runtime's debug mode in tests; a fixed race gets a regression test that fails reliably on the old code (stress loop, injected delay or deterministic scheduler).
- **Parallel speed-ups are measured** against the serial version with the same input, with memory per worker, as `performance` requires. Parallel code is harder to maintain, so it has to earn its place (Gorelick ch9).

## Top pitfalls
1. Check-then-act across an `await` or between two locked calls: the state changed in between (lazy init, "if not cached then fetch", balance checks).
2. Read-modify-write on a shared counter without a lock or atomic: lost updates with no error (Gorelick ch9).
3. A blocking call inside async code: sync HTTP client, `time.sleep`, sync file or DB driver, a CPU-heavy parse.
4. A coroutine or promise created and never awaited or held: the work never runs, or its error disappears.
5. A lock held across an `await`, I/O or a callback into unknown code: deadlock or a stalled loop.
6. Two locks taken in different orders on two paths.
7. `Promise.all` / `gather` over thousands of items with no cap: the downstream service or the process falls over.
8. A timeout that abandons the wait but not the work: the operation still runs, or still commits, after the caller reported failure.
9. Catch-all exception handlers that also catch cancellation (`except BaseException`, Kotlin `catch (e: Exception)`, `runCatching`).
10. Relying on `fork` semantics (inherited globals) in Python: `spawn` is the default on macOS and Windows and `forkserver` on Linux from 3.14.
11. Sizing a pool by `cpu_count()` inside a container limited to two CPUs.
12. Agent-written code that assumes single-threaded execution because the prompt did not say otherwise (Osmani ch5): ask which thread or task each new piece of state is touched from.

## Review output
For each concurrent component: the mechanism and why it fits the bound; the shared state and its guard; task ownership and cancellation path; deadlines; bounds on queues and fan-out; how races are tested. Then findings, wrong-now first, each with `file:line`, the interleaving or input that breaks it, and the fix.
