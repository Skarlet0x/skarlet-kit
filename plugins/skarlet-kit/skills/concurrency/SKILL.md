---
name: concurrency
description: 'Threads, processes, async I/O and shared state. Use when a server or UI stalls, for blocking calls in async code, event loops, parallel requests, locks, races, deadlocks, cancellation, timeouts, backpressure or the GIL.'
---

# Concurrency

Prefer sharing nothing, then passing ownership through bounded queues, and only then locks.

Neighbours: database locking in `database-design` → `references/transactions-and-concurrency.md`; durable queues and outbox in `architecture-review` → `references/side-effects-and-derived-data.md`; shutdown and signals in `architecture-review` → `references/process-lifecycle.md`; leaks in `performance` → `references/memory-and-gc.md`; Qt worker threads in `desktop-app` → `references/qt-patterns.md`; client fetch races in `frontend-data-layer`; real-time threads in `systems-programming`.

## Where to read
| Working on | Read |
|---|---|
| Choosing a mechanism; pool sizing; shared state; locks; backpressure | `references/concurrency-models.md` |
| Event loops, async I/O (epoll, io_uring, IOCP, files), structured concurrency, cancellation, deadlines, background errors | `references/async-and-cancellation.md` |
| C/C++, Python, JavaScript/TypeScript, Rust, Kotlin specifics | `references/per-language.md` |
| Steps: hang, race, blocked event loop, queue collapse, parallelising a batch job | `references/playbooks.md` |

Establish first: is the work waiting or computing (measured), which runtime version and build, and what limits the downstream side.

## Defaults
| Decision | Default | Switch when |
|---|---|---|
| I/O wait | the runtime's event loop | synchronous codebase and small fan-out: a bounded thread pool |
| CPU work | native data parallelism (vectorised library, rayon, worker pool) or processes | free-threaded Python with thread-safe dependencies, or an extension that releases the GIL: threads |
| Sharing state | none: each worker owns its slice, results return by value or channel | state is truly shared: a lock |
| Lock kind | plain blocking mutex, held for a few lines | it must be held across an await: async mutex, or restructure |
| Several locks | one global acquisition order, written down | order cannot be fixed: `std::scoped_lock` or try-lock with back-off |
| Spawning tasks | inside a scope that awaits them (TaskGroup, coroutineScope, JoinSet) | the task outlives the request: an owner that cancels it at shutdown |
| Fan-out of N items | a concurrency cap sized by the downstream limit | few and fixed: launch all |
| Queue between stages | bounded, producer waits when full | latency beats completeness: drop with a counter |
| One task in a group fails | cancel the siblings and raise | partial success is useful: collect each outcome (`allSettled`, `return_exceptions`, `supervisorScope`) |
| Pool size, CPU work | physical cores available to the process (affinity and container quota), not `cpu_count()` | measured scaling says otherwise |
| Pool size, I/O work | the remote side's concurrency limit | measurement says otherwise |

## Gates
- **Shared mutable state is named.** Each value written by more than one thread or task has its guard (lock, owner thread, atomic, single writer) stated in a comment or type. Generated code tends to assume a single thread, so ask.
- **No check-then-act across an `await`** or between two locked calls (lazy init, cache fill, balance check): the state changed in between. No lock is held across an `await`, I/O or a callback into unknown code.
- **No unowned tasks.** Every task, thread or promise is awaited, joined or held by an owner that cancels it. Otherwise it loses its errors and, in Python, can be garbage collected mid-run.
- **Every queue and fan-out is bounded,** including `Promise.all` / `gather` over a long list, or overload becomes an OOM kill.
- **Every external wait has a deadline** passed down from the caller, not restarted per hop. A timeout stops the work, not only the wait; otherwise it can still commit after failure was reported.
- **Cancellation is not swallowed.** Cleanup re-raises it; `except BaseException`, Kotlin `catch (e: Exception)` and `runCatching` all catch it.
- **Nothing blocks the event loop.** Sync HTTP, file or DB calls, `time.sleep` and heavy parsing run in an executor, worker or process; a slow-callback warning is a finding.
- **Races are tested, not argued.** Native code runs ThreadSanitizer in CI; async tests run in the runtime's debug mode; a fixed race gets a regression test that fails reliably on the old code (stress loop, injected delay or deterministic scheduler).
- **Parallel speed-ups are measured** against the serial version on the same input, with memory per worker (`performance`).
- **Python does not rely on `fork`** (inherited globals): `spawn` is the default on macOS and Windows, `forkserver` on Linux from 3.14.

## Review output
Wrong-now first: `file:line`, the interleaving or input that breaks it, the fix.
