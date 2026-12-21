# Concurrency models: choosing the mechanism, sharing state, bounding work

Which mechanism fits which work, what sharing costs, and how to keep producers from outrunning consumers. Runtime specifics are in `per-language.md`; async control flow in `async-and-cancellation.md`; database isolation and row locks in `database-design` → `references/transactions-and-concurrency.md`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Vocabulary that decides the fix
- **Concurrency** is structure (several things in progress); **parallelism** is execution (several things on cores at once). An event loop is concurrent and not parallel.
- **Data race:** two threads access one memory location, at least one writes, without synchronisation. Undefined behaviour in C, C++ and unsafe Rust; impossible in safe Rust (Rustonomicon, Races).
- **Race condition:** the result depends on interleaving. Safe Rust, Python with the GIL, single-threaded JavaScript and coroutines all still have them; a GIL or a borrow checker does not make check-then-act safe (Rustonomicon, Races; Gorelick ch8).
- **Deadlock:** a cycle of waits. **Livelock:** everyone backs off and retries in step. **Starvation:** one party never gets the resource (unfair lock, a hot loop that never yields).

## Classify the work first
- Measure the split between waiting and computing before choosing. Wall time much larger than CPU time means waiting. Once CPU time dominates, making I/O concurrent changes little (Gorelick ch8, the shared CPU/I/O workload).
- **I/O-bound** (network, disk, remote services): event loop or a bounded thread pool. The limit is the remote side, not your cores.
- **CPU-bound:** spread over cores with native data parallelism, processes, or threads in a runtime without a global lock.
- **Memory-bound** (streaming over large arrays): more threads add contention for the same bandwidth; reduce bytes moved first (`performance` → `references/memory-and-gc.md`).
- **Mixed:** a pool of processes or CPU workers, each fed by, or feeding, an event loop for the I/O (Gorelick ch8, ch9).

### Python: asyncio, threads or processes
1. Measure wall time against CPU time first. Gorelick's serial crawler spent most of its time waiting, which is the case async helps (ch8).
2. Hundreds or thousands of concurrent waits with async-capable libraries: asyncio, one shared client per application (`httpx.AsyncClient`, `aiohttp.ClientSession`), a `Semaphore` or the client's connection limit as the cap, and `as_completed` (an async iterator since 3.13) to handle results as they arrive.
3. Tens of concurrent waits through blocking libraries (a sync DB driver, an SDK without async): a bounded `ThreadPoolExecutor`; rewriting to async buys little at that scale *(derived)*.
4. CPU time comparable to wait time: processes, or native code that releases the GIL; the event loop stays for I/O (point 2) and hands CPU work to the pool.
5. A fixed batch: `pool.map` with a chunk size. A queue of workers pays only when tasks arrive over time or take a sizeable fraction of a second each (Gorelick ch9).

## Mechanisms
| Mechanism | Gives | Costs | Fits |
|---|---|---|---|
| Event loop with async/await (asyncio, Node, tokio, coroutines) | thousands of concurrent waits on one thread, cheap tasks | one blocking call stalls everything; colour split between sync and async code | network fan-out, servers, UI responsiveness |
| OS threads | parallel CPU where the runtime allows it; works with blocking libraries | shared memory by default, so every shared value needs a guard; ~MB stacks; context switches | blocking I/O in sync codebases, CPU work in C/C++/Rust/Kotlin/free-threaded Python |
| Processes | isolation: a crash or leak stays in one worker; parallel CPU under a GIL | start-up time, RAM per worker (10-20 MB bare Python, hundreds with libraries and data), serialisation on every message (Gorelick ch9) | CPU-bound Python, untrusted or crash-prone work |
| Data parallelism (vectorised libraries, rayon, OpenMP, GPU) | parallel loops with no hand-written synchronisation | only for regular, independent per-element work | numeric and per-record transforms |
| Worker threads / isolates (Node `worker_threads`, Python sub-interpreters) | parallel CPU with separate heaps, cheaper than processes | message passing only, start-up cost, library support | CPU work in Node; Python experiments (`concurrent.interpreters`, 3.14) |
| External job queue (durable) | survives restarts, retries, many machines | at-least-once delivery, so consumers are idempotent | work that must not be lost; see `architecture-review` |

- In-process queues lose work on restart and are hard to debug; once work must survive a crash, move to a durable queue (Gorelick ch9, ch10).
- Keep parallelism as simple as the speed target allows: tuned parallel code is the hardest code in the repository to maintain (Gorelick ch9).

## Speed-up limits and pool sizing
- The serial fraction and the shared state cap the gain: in practice n cores give well under n times, and all-to-all communication can make the parallel version slower (Gorelick ch1, ch9).
- **Hyperthreads are not cores:** size CPU pools to physical cores available to the process; extra logical CPUs gave little for interpreter-bound work in the book's runs (Gorelick ch9).
- **Count what the process may use,** not what the machine has: Python `os.process_cpu_count()` (3.13) follows affinity, and `PYTHON_CPU_COUNT`/`-X cpu_count` (3.13) override it; Rust `available_parallelism()` reads affinity and cgroup quotas where it can; for other runtimes read the container CPU quota *(derived: container quotas are not reflected by `os.cpu_count()`)*.
- **Size by memory too:** workers times per-worker RSS must fit under the container limit with headroom, or swap and OOM kills erase the speed-up (Gorelick ch9).
- **I/O concurrency is tuned, not computed:** the book's crawler peaked near 100 in-flight requests for ~50 ms replies and got slower at 400 from loop overhead; the remote service's own limit is the ceiling (Gorelick ch8).
- **Uneven items defeat static partitions:** when cost correlates with position in the input, shuffle or use smaller chunks; tiny chunks drown in IPC, huge chunks leave cores idle at the end (Gorelick ch9, `chunksize`).
- **Redundant work can beat communication:** recomputing a little in each worker often costs less than exchanging it (Gorelick ch9).

## Shared-state cost ladder
Climb only as far as the problem needs; each rung adds coordination cost and failure modes.
1. **Nothing shared.** Partition the input; each worker owns its slice and returns its result. The fastest variant in the book's prime search had no shared flag at all (Gorelick ch9).
2. **Immutable shared data.** Built once before the workers start, read-only after (`Arc<T>`, frozen objects, read-only shared memory). Needs no lock if nothing writes after publication.
3. **Ownership transfer / message passing.** Channels and queues move a value from one owner to the next; the sender no longer touches it (Rust moves, transferred `ArrayBuffer`s, Go-style channels).
4. **One-way flag or single atomic.** A "stop" or "found" flag that only moves false→true needs no lock if a late reader loses nothing; poll it every N iterations, not every iteration (Gorelick ch9). Counters use atomic increments.
5. **One lock around a small critical section.** Any read-modify-write of more than one word, or any invariant spanning two fields.
6. **Several locks.** Requires a global acquisition order.
7. **Lock-free structures beyond counters and flags.** Specialist work; use a vetted library (the SPSC ring buffer in `systems-programming` is the common legitimate case).

Across processes the measured cost order, slowest first, was: external server (Redis), manager proxy object, raw shared value, memory-mapped bytes; the fast end gives no locking at all (Gorelick ch9). Each message between processes also pays serialisation, so pass indices or shared-memory handles, not large objects.

## Locks: rules that prevent the usual bugs
- **Lock scope = the invariant.** Hold the lock across the whole read-modify-write; locking the read and the write separately still loses updates (Gorelick ch9, "Locking a Value").
- **Short and closed critical sections:** no I/O, no `await`, no logging to the network, no callbacks into caller code, no user-supplied comparators while holding a lock. Each of those can block indefinitely or re-enter.
- **Scoped acquisition** (`with lock`, `lock_guard`/`scoped_lock`, Rust guards, Kotlin `withLock`) so the error path releases it.
- **Lock order:** document one order (by id, by address, by layer) and follow it on every path; deadlocks are ordering bugs.
- **Condition waits** loop on a predicate; wake-ups can be spurious or stolen.
- **Thread-safe containers do not make compound operations atomic:** `if key not in d: d[key] = make()` on a concurrent map is still a race; use the container's atomic method (`setdefault`, `computeIfAbsent`, `entry`) or a lock.
- **Lazy initialisation is check-then-act:** use the language's once-primitive (`OnceLock`/`LazyLock`, `std::call_once`, a stored single-flight promise) rather than `if x is None: x = …` (Contieri recipe 5.5).
- **Readers-writer locks** pay off only for long read sections with rare writes; measure, since they are slower than a mutex for short sections *(derived)*.
- **File and cross-process locks** guard the whole read-modify-write of the file; advisory locks bind only cooperating processes (Gorelick ch9). Writes that replace a file go through write-to-temp and rename.
- **Distributed locks and leases expire;** a paused holder keeps writing, so the protected write carries a fencing token or version check (Kleppmann ch9; `database-design`).

## Backpressure and bounded queues
- **Every queue has a maximum** and a decided behaviour when full: block the producer (default for in-process pipelines), reject fast with a retryable error (servers), drop oldest or newest with a counter (telemetry, UI updates), or spill to disk (durable pipelines).
- **CM-01** **Fan-out has a cap:** a semaphore around the I/O section, or a fixed number of worker tasks pulling from a bounded queue (Gorelick ch8). Launch-everything APIs hide the absence of a cap: `Promise.all(items.map(fetch))`, `asyncio.gather(*coros)`, `Executor.map` (which submits the whole input up front; Python 3.14 adds `buffersize`), unbounded tokio channels, Kotlin `Channel.UNLIMITED`.
- **Respect the transport's own signal:** Node `writable.write()` returning `false` means wait for `drain`, and `stream.pipeline` does this for you; reactive streams and Kotlin `Flow` suspend the producer when the buffer is full.
- **Queue collapse cascade:** a stalled consumer lets its queue fill, the host runs out of memory, upstream stages fail to hand off and crash, and the first queue fills with data that is later discarded (Gorelick ch10). Each queue needs a bound, an alert on consumer liveness and on the age of the oldest item (not only depth), and a written answer to "what happens when this is full".
- **Plan catch-up:** after an hour of backlog, how long until the system is current, and is there capacity for it? (Gorelick ch10.)
- **Batch towards the sink** when results are not needed immediately: flushing groups of results cut the book's run time several-fold; flush the remainder on exit in a `finally` or context manager or it is lost (Gorelick ch8).
- **Admission control beats queueing** for latency-sensitive services: reject when busy rather than queue requests that will time out anyway (`performance` → `references/performance-techniques.md`).

## Parallel randomness and determinism
- Workers forked from a parent that seeded one global generator produce the same random stream, and the result still looks plausible (Gorelick ch9). Give each worker its own stream (NumPy `SeedSequence.spawn`, a per-worker seeded RNG) and assert in a test that streams differ.
- Parallel reductions over floats change results with the grouping; fix the reduction order when results must be reproducible *(derived)*.

## Concurrency in agent-written code
- Agents write the majority solution for the prompt, which is single-threaded code with module-level state; if the code runs in a server, worker pool or UI with background tasks, state that in the task and review every new global, cache and lazy initialiser for which threads or tasks touch it (Osmani ch5; Contieri recipe 5.5).
- Agents add `asyncio.create_task`, unawaited promises and `GlobalScope.launch` to "not block"; each is an unowned task (see `async-and-cancellation.md`).
- Verify generated concurrent code with the tools, not by reading: TSan, the runtime's debug mode, stress loops and deterministic schedulers (`per-language.md`). Withholding the work from the agent is not the kit's position *(derived; Osmani ch1 suggests writing it by hand)*.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Counter or total ends slightly low under load, no errors | read-modify-write on shared state without a lock or atomic; run with more workers | lost update → atomic op, lock around the whole RMW, or per-worker partial sums merged at the end |
| Adding workers makes it slower | per-worker CPU vs time in serialisation, lock wait, GC; physical vs logical cores | communication or contention dominates → partition, pass less data, fewer workers |
| Workers idle at the end of a batch | per-worker finish times | uneven item cost with static partitions → shuffle, smaller chunks, work stealing |
| OOM kill after adding parallelism | workers × per-worker RSS vs container limit | pool sized by cores only → size by memory too, share read-only data |
| Memory grows steadily under load, then crash | queue depths and oldest-item age per stage | unbounded queue or fan-out → bound it, decide full behaviour, alert on lag |
| Downstream returns 429/503 or times out after a fan-out | in-flight count at the moment of failure | no concurrency cap → semaphore or worker pool sized to the downstream limit |
| Identical "random" results across workers | seed per worker | shared seeded generator → per-worker streams |
| Pool size equals host CPU count inside a container | `cpu_count()` vs container quota | logical host CPUs counted → process-usable CPU count or explicit config |
| Two code paths lock A then B and B then A | grep lock acquisitions per path; lock-order graph | inconsistent order → one documented order or acquire both at once |
| Lazy singleton built twice, or half-built object seen | concurrent first calls in a stress test | check-then-act init → once-primitive |

## Sources
Gorelick ch1, ch8, ch9, ch10; Contieri recipe 5.5; Osmani ch1, ch5; Kleppmann ch9. Docs: Python `multiprocessing` and `concurrent.futures` (What's New in Python 3.14: `Executor.map(buffersize=)`), Python `os.process_cpu_count`; Rust `std::thread::available_parallelism`; The Rustonomicon, "Data Races and Race Conditions"; Node.js `stream` docs. Points not stated in those sources are *(derived)*.
