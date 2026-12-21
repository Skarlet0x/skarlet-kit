# Async, structured concurrency, cancellation and timeouts

How event-loop code goes wrong and how tasks start, stop and report failure. Runtime API details are in `per-language.md`; process-level shutdown and signals in `architecture-review` → `references/process-lifecycle.md`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## The event loop model
- One thread runs every callback and coroutine step in turn; a task gives the thread up only at an `await`/suspension point. Anything that runs long without reaching one delays every other task, timer and I/O completion by the same amount (Python docs, "Developing with asyncio": a 1 s blocking call delays everything by 1 s).
- **No data races between tasks on one loop, but races between `await`s:** state read before an `await` may be stale after it. Check-then-act across an `await` (cache fill, balance check, "if not connected then connect") needs a lock, a single-flight future, or a design without the gap (Gorelick ch8).
- **AC-01** **Hidden blockers** in async code: synchronous HTTP clients and DB drivers, `time.sleep`/`Thread.sleep`, sync file I/O, DNS resolution in some libraries, `subprocess.run`, CPU work (JSON parse of a large body, regex on user input, compression, hashing, image work), logging handlers that write to the network, and C extensions that hold the GIL.
- **Move blocking work off the loop:** CPU work to a process pool or worker; blocking I/O to a thread pool (`asyncio.to_thread`, `spawn_blocking`, `withContext(Dispatchers.IO)`, Node `worker_threads` for CPU). Under Python's GIL a CPU-bound function in `to_thread` still slows the loop; it only runs in parallel on the free-threaded build or when the function releases the GIL (Python docs, `asyncio.to_thread`).
- **Yield points as a last resort:** sprinkling `await asyncio.sleep(0)` into a CPU loop (Gorelick ch8) adds overhead and still steals loop time; offload instead. Keep it for short cooperative loops that cannot move.
- **Microtask starvation (JavaScript):** promise continuations and `queueMicrotask` run before the next timer or I/O callback; a loop that keeps resolving promises starves I/O just like a synchronous loop. In Node, `process.nextTick` callbacks run before promise microtasks.
- **AC-07** **Sync/async bridges:** do not start a new loop inside a running one (`asyncio.run` or `run_until_complete` inside a coroutine fails; tokio `block_on` inside a runtime panics; `runBlocking` on a UI thread freezes it). From another thread, hand work to the loop through its thread-safe entry (`run_coroutine_threadsafe`, `call_soon_threadsafe`, a tokio `Handle`, a channel).

## What asynchronous I/O does underneath
- **Two models.** Readiness (epoll, kqueue): the OS says a descriptor can be read or written now, and the program makes the non-blocking call itself. Completion (io_uring, Windows IOCP): the program submits an operation with its buffer, and the OS reports when it is done. Runtimes hide the difference; use these interfaces directly only when writing native I/O code.
- **Regular files have no readiness.** `epoll_ctl` rejects them with `EPERM`, and `O_NONBLOCK` has no effect on them. Runtimes therefore hand file work to threads: Node's async `fs` uses the libuv pool, `tokio::fs` uses `spawn_blocking` (io_uring only in `tokio_unstable` builds), and asyncio has no file API, so use `asyncio.to_thread`.
- **When async file I/O pays** *(derived)*: it keeps a loop or UI responsive, lets many slow reads overlap (network volumes, object stores), or overlaps reading chunk N+1 with processing chunk N. One local file in a script, data already in the page cache, or CPU-bound parsing gets slower, because each call adds a thread handoff.
- **Batch the handoffs:** one offloaded function that opens, reads and closes beats three awaited calls, and large chunks beat many small reads (tokio `fs` docs).
- **The pool is shared and small.** Node's default is 4 threads for async `fs`, `dns.lookup`, async crypto and zlib together, so slow disk reads delay DNS lookups. Raise `UV_THREADPOOL_SIZE` in the environment before start, from a measurement. Python's default executor has `min(32, CPUs + 4)` workers; give slow or long-blocking work its own executor.
- **Sequential reads are already prefetched** by the kernel. On Linux `posix_fadvise` adjusts it: `POSIX_FADV_SEQUENTIAL` doubles the read-ahead window, `POSIX_FADV_WILLNEED` starts loading a range without blocking. Measure before adding application read-ahead on top.
- **Writing against the OS interface:**
  - The buffer (and the `OVERLAPPED` structure on Windows) stays valid and untouched until the completion arrives, also after asking to cancel. In Rust, dropping the future does not stop the kernel, so the operation owns its buffer *(derived)*.
  - Completions arrive in any order: carry an id per operation. A Windows call on an overlapped handle can also finish synchronously, so handle both results.
  - Edge-triggered epoll uses non-blocking descriptors and drains until `EAGAIN`; stopping early leaves data that raises no new event.
  - Transfers can be short in either model (`systems-programming` → "Syscall discipline").
- **Completed is not durable:** a finished buffered write has reached the page cache, not the disk, and `O_DIRECT` alone does not give `O_SYNC` guarantees. Sync explicitly where loss matters (`maintainability-review` → `references/language-traps.md`, atomic replace).
- **Portability:** asyncio's default loop on Windows (Proactor) does not support `add_reader`/`add_writer`, so libraries built on them fail there. Container security profiles may block io_uring: probe at start and fall back *(derived)*.

## Structured concurrency
- **Rule:** a task is started inside a scope, the scope does not exit until all its tasks finish, and a failure in one cancels its siblings and surfaces at the scope. Lifetimes then nest like function calls, errors cannot be lost and cancellation reaches every child.
- Scopes per runtime: Python `asyncio.TaskGroup` (3.11); Kotlin `coroutineScope` and lifecycle scopes; Rust `std::thread::scope` for threads and `tokio::task::JoinSet` for tasks (aborts its tasks when dropped); C++20 `std::jthread` joins on destruction; JavaScript has no built-in scope, so emulate it with one `AbortController` per operation, `Promise.all`, and `abort()` in `finally`.
- **Gather is not a scope:** with `asyncio.gather` (default `return_exceptions=False`) and `Promise.all`, the first failure is reported but the other tasks keep running; nothing cancels them unless you do. Prefer `TaskGroup`; in JavaScript abort the shared signal when `Promise.all` rejects.
- **Choosing the combinator** (JavaScript names; Python and Kotlin equivalents in `per-language.md`):

| Need | Use | Trap |
|---|---|---|
| all must succeed | `Promise.all` + shared abort on rejection | the losers keep running without the abort |
| each result independently, partial success is fine | `Promise.allSettled` | forgetting to inspect the rejected entries |
| first success wins | `Promise.any` | losers keep running; abort them |
| first to settle wins (timeouts, hedging) | `Promise.race` | the loser is not cancelled; its work and its timer keep running unless aborted or cleared |

- **Supervision is a deliberate exception:** a scope whose children fail independently (Kotlin `supervisorScope`, a server's per-connection tasks) still owns its children and still cancels them on shutdown.

## Holding task references and owning lifetimes
- **AC-02** **Python:** the loop holds only weak references to tasks, so a task from `create_task` that nothing references can be garbage-collected before it finishes; keep it in a set with a done-callback that discards it, or use a `TaskGroup` (Python docs, `asyncio.create_task`). Un-awaited tasks that fail log "Task exception was never retrieved", only at collection time.
- **AC-03** **JavaScript:** a floating promise runs, but its rejection becomes an unhandled rejection, which terminates Node by default (`--unhandled-rejections=throw`, the default since v15). `array.forEach(async …)` neither waits nor collects errors; use `for … of` with `await`, or a capped `Promise.all`.
- **AC-04** **Rust/tokio:** dropping a `JoinHandle` detaches the task, it keeps running; a panic inside it is caught and reported only through the handle. Keep handles in a `JoinSet` or another owner.
- **AC-05** **Kotlin:** `GlobalScope.launch` and `launch(Job())` detach from the parent, so cancelling the request does not cancel them (kotlinx.coroutines guide, "Coroutine context and dispatchers").
- **Bound the owner's collection** too: a set of background tasks per connection or per request is a map keyed by id; remove on completion and cancel the rest at shutdown (`performance` → `references/memory-and-gc.md`).

## Cancellation
- **Cancellation is cooperative everywhere.** Python raises `CancelledError` at the next `await`; Kotlin throws `CancellationException` at the next suspension or `ensureActive()`; Rust drops the future at its current `.await`; JavaScript only stops what was handed an `AbortSignal` and checks it; threads stop only at checkpoints you write (a flag, `std::stop_token`, `CancellationToken`). There is no safe way to kill a thread (`desktop-app` → `references/qt-patterns.md`).
- **Propagate it:** every function that waits accepts the caller's cancellation (signal, context, token, scope) and passes it to the next wait. A signal accepted but not passed to `fetch` or the DB call cancels nothing.
- **AC-08** **Do not swallow it:** catching cancellation for cleanup and then continuing breaks timeouts and task groups, which rely on it (Python docs, Task cancellation). Python: `CancelledError` derives from `BaseException`, so `except Exception` is fine and `except BaseException`/bare `except` is the bug. Kotlin: `CancellationException` is an `IllegalStateException`, so `catch (e: Exception)` and `runCatching` swallow it; rethrow it first.
- **Cleanup in `finally`/`Drop`/`use`.** Cleanup that must itself await runs shielded and bounded: Kotlin `withContext(NonCancellable)`, Python a short `asyncio.shield`ed or separately timed step, so cancellation cannot leave a half-written state and the cleanup cannot hang shutdown.
- **Cancellation safety (Rust especially):** a future can be dropped at any `.await`; work done before that point is lost or half-applied. `tokio::select!` drops the losing branches every iteration, so in a loop use only cancel-safe operations there (channel `recv`, `accept`) and pin long operations outside the loop (tokio docs, `select!`).
- **Uncancellable work:** blocking threads (`spawn_blocking`, `to_thread`, a thread-pool job) keep running after their awaiting task is cancelled. Give them their own checkpoint or accept that the result is discarded, and make the effect idempotent.

## Timeouts and deadlines
- **Every external wait has one:** network, locks, queues, subprocesses, other tasks. The library default is often "forever".
- **Deadlines, not per-hop timeouts:** compute one deadline at the edge and pass the remaining budget down (a context deadline, `AbortSignal.any([callerSignal, AbortSignal.timeout(ms)])`, nested `asyncio.timeout`); a fresh 30 s timeout at every hop lets a request outlive its caller many times over.
- **Whole operation vs per attempt:** with retries, the per-attempt timeout times attempts plus backoff has to fit inside the caller's deadline; retry only transient failures of idempotent operations, with a cap and jitter (`architecture-review`, `database-design`).
- **A timeout is ambiguous:** the operation may have completed, may still complete, or may never have started (Kleppmann ch9). After a timeout on a write, reconcile with an idempotency key or a read-back rather than retrying blindly.
- **A timeout must stop the work, not only the wait.** `Promise.race` with a timer abandons the wait while the fetch runs on; pass the signal. Python `asyncio.wait_for` and `asyncio.timeout` cancel the inner task; a thread-pool job they wrap keeps running.
- **Clocks:** measure timeouts with a monotonic clock; `AbortSignal.timeout` counts active time and pauses in suspended workers and back-forward-cached pages (MDN).

## Errors from concurrent tasks
- A task's error belongs to whoever awaits it. Without an awaiter it is logged late (Python), crashes the process (Node), is silently held in a dropped handle (tokio), or cancels the parent (Kotlin `launch`); decide which of those you want rather than inherit it.
- Several children can fail at once: Python groups them in an `ExceptionGroup` (`except*`), JavaScript in `AggregateError` for `Promise.any`; handlers that expect one exception type miss them.
- Log a background task's failure with the operation's correlation id; a stack trace from a worker without context is rarely actionable (`monitoring-alerting`).

## Testing async and concurrent code
- Run tests with the runtime's debug checks on: Python `asyncio` debug mode (`-X dev`, `PYTHONASYNCIODEBUG=1`) reports never-awaited coroutines, wrong-thread calls and callbacks over 100 ms; Node with `--unhandled-rejections=strict`; lint for floating promises (`@typescript-eslint/no-floating-promises`, `no-misused-promises`) and for blocking calls in async functions (Ruff `ASYNC` rules).
- Control time instead of sleeping: injected clocks, fake timers, `tokio::time::pause`, `kotlinx-coroutines-test` virtual time. Sleep-based tests are both slow and flaky.
- Force the interleaving that matters: an injected delay or barrier between the check and the act, a deterministic scheduler (`loom` for Rust), or a stress loop with many workers, run until the old code fails reliably. Test design in general: `testing`.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Latency spikes for all requests at once; "Executing … took 0.3 seconds" warnings | asyncio debug mode, Node event-loop delay (`monitorEventLoopDelay`), a sampling profile of the loop thread | blocking call or CPU work on the loop → executor, worker, process |
| DNS lookups, hashing or compression stall in Node while files are read | libuv pool size and concurrent `fs` calls at the time of the stall | shared 4-thread pool exhausted → fewer, larger reads; raise `UV_THREADPOOL_SIZE`; cap concurrency |
| File code became slower after it was made async | count awaited file calls per file; compare with one synchronous read in a worker | a thread handoff per small call → one offloaded call per batch, larger chunks |
| Event-loop program works on Linux, `NotImplementedError` on Windows | grep `add_reader`, `add_writer` | unsupported on the Proactor loop → selector loop for that program, or a library that supports it |
| Edge-triggered connection hangs with unread data | read loop stops before `EAGAIN` | event consumed, data left → drain until `EAGAIN` |
| Corrupted data or crashes in native overlapped or io_uring code | buffer lifetime compared with the completion; ASan build | buffer freed or reused early → the operation owns it until completion |
| Background job silently never runs or stops halfway | grep `create_task(` whose result is not stored | task garbage-collected (Python weak refs) → TaskGroup or held set |
| "coroutine … was never awaited" | warning location in debug mode | missing `await` → await it or schedule and hold it |
| Node process exits on an unrelated request | unhandled rejection in logs | floating promise → await it, or attach a handler and own it |
| Request cancelled by the client but DB/LLM calls continue | trace spans after the cancel; grep for signals not passed on | cancellation not propagated → pass the signal/context/token to every wait |
| Timeout fires but the operation still completes later (double effect) | server logs after the client timeout | timeout stops the wait, not the work; retry without idempotency → pass cancellation, idempotency key, reconcile |
| Timeouts stop working after a refactor | grep `except BaseException`, bare `except`, `catch (e: Exception)`, `runCatching` around awaits | cancellation swallowed → rethrow it |
| Some siblings keep running after one fails | `gather`/`Promise.all` without abort | not a scope → TaskGroup, or abort the shared signal |
| Shutdown hangs | task dump (`python -m asyncio pstree PID` in 3.14+, tokio-console, coroutine debug dump) | unowned or uncancellable tasks, blocking threads → owner cancels, bounded cleanup |
| Intermittent test failures in async tests | sleeps and real timers in the test | timing-dependent test → fake time, explicit synchronisation |

## Sources
Gorelick ch8; Kleppmann ch9. Asynchronous I/O: Linux man-pages epoll(7), epoll_ctl(2), open(2), io_uring(7), posix_fadvise(2); Microsoft "I/O Completion Ports" and "Synchronous and Asynchronous I/O"; Node.js CLI docs (`UV_THREADPOOL_SIZE`); `tokio::fs`; Python "Event Loop", "Platform Support" and `concurrent.futures`. Other docs: Python "Coroutines and Tasks" (`create_task`, `TaskGroup`, `timeout`, `to_thread`, cancellation, `shield`) and "Developing with asyncio"; What's New in Python 3.14 (asyncio `ps`/`pstree`); Node.js CLI docs (`--unhandled-rejections`) and Globals (`AbortSignal.timeout`, `AbortSignal.any`); MDN `AbortSignal.timeout()`; tokio docs (`select!` cancellation safety, `spawn_blocking`, `JoinSet`); kotlinx.coroutines guide (context and dispatchers, cancellation and timeouts, exception handling). Points not stated in those sources are *(derived)*.
