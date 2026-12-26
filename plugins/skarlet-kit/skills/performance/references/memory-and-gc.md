# Memory management and garbage collection: C, Python, JavaScript/TypeScript, Rust

How each runtime frees memory, what leaks look like in it, and the defaults that bite in production. C++ ownership rules live in `native-code-standards`; the general leak-hunting method (repeat, snapshot, diff) is in `performance-techniques.md` → Memory.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Across languages
- **Leak = unintended reachability or ownership, not "the GC failed".** Every runtime here frees what nothing owns or reaches; the bug is the reference, owner or allocation nobody releases.
- **Heap vs RSS.** Measure both. Heap flat and RSS climbing means native memory, allocator fragmentation or buffers outside the managed heap, not a leaked object. Heap climbing per repeated action is a leak.
- **Freed is not returned.** Allocators (pymalloc, glibc malloc, V8 pages) keep freed memory for reuse, so RSS often stays high after a spike. A plateau after a spike is normal; growth across identical cycles is not.
- **Containers:** the runtime's own limit must sit below the container limit, with headroom for native memory, thread stacks and I/O buffers. If it doesn't, the kernel OOM-kills the process (exit 137, `OOMKilled`) before the runtime's own memory pressure handling reacts, and no heap error is logged.
- **Bounded by construction:** every cache, map keyed by id, queue and buffer has a size limit and eviction; every subscription, listener, timer and task has an owner that ends it.
- **Recycling workers** (Gunicorn `--max-requests` with jitter, `ProcessPoolExecutor(max_tasks_per_child=…)`, PM2 memory restarts) is a mitigation that buys time; open an issue for the leak beside it.

## C
Manual `malloc`/`free`, no destructors, no runtime checks. Every allocation has exactly one owner, and the code must say who.
- **Ownership in the contract:** each function that returns or takes a pointer states who frees it ("caller frees with `foo_free`"). Pair constructors and destructors per type (`foo_new`/`foo_free`); free with the allocator that allocated, since on Windows each CRT/DLL can have its own heap.
- **One cleanup path:** acquire in order, release in reverse at a single `cleanup:` label reached by `goto` on every error. Early `return` between allocations is where leaks live.
- **Check every allocation**, including `realloc`: `p = realloc(p, n)` loses the original block on failure; assign to a temporary first.
- **Size arithmetic overflows:** use `calloc(n, size)` or a checked multiply; never `malloc(n * size)` with untrusted `n` (CERT MEM35-C).
- **After `free`:** never touch the pointer again (MEM30-C); null it when the variable outlives the call; never free memory you did not allocate dynamically (MEM34-C).
- **Many objects with one lifetime** (a parse, a request, a frame): an arena or pool freed in one call removes per-object bookkeeping and leak risk.
- **Fragmentation in threaded servers:** glibc creates extra malloc arenas for contending threads, with a default limit that scales with the CPU count, so RSS can grow far past live data. Cap with `MALLOC_ARENA_MAX` or `GLIBC_TUNABLES=glibc.malloc.arena_max=N`, or switch to jemalloc/mimalloc; measure both.
- **Tools:** AddressSanitizer in tests and CI (use-after-free, double free, overflows); LeakSanitizer runs with it by default on Linux and needs `ASAN_OPTIONS=detect_leaks=1` on macOS. Valgrind memcheck where ASan is unavailable; massif or heaptrack for growth over time.

## Python (CPython)
Reference counting frees most objects the moment the last reference goes; a cyclic garbage collector finds unreachable reference cycles. The collector is generational (three generations). 3.14.0 to 3.14.4 shipped an incremental collector with two generations, and 3.14.5 reverted it, so code must not depend on `gc.get_threshold()` semantics or tuning across versions.
- **MG-PY-01** **`lru_cache` or `cache` on a method** keeps every instance alive until it ages out of the cache (Python FAQ). Cache a module-level function keyed on the values that matter, or store the result on the instance.
- **MG-PY-02** **`@cache` and `lru_cache(maxsize=None)` grow without bound** (the default `maxsize` is 128). Set a size, check the hit rate with `cache_info()`, and remember that arguments are hashed on every call and that each worker process builds its own cache.
- **MG-CACHE-01** **A hand-written cache with no maximum size** (`cache = new Map()`, `_cache = {}`) in a long-lived module, object or closure grows with every new key. An expiry checked on read does not help, because a key that is never read again is never removed. Cap the entry count and evict the oldest (a JavaScript `Map` keeps insertion order: `map.delete(map.keys().next().value)`), or use an LRU library. Do not search the whole map for expired entries on every miss: with 10,000 live entries that made one lookup take about 1 ms instead of 0.01 ms in a benchmark run. A map that counts attempts for a limiter is not a cache: dropping its oldest entry resets somebody's limit (`security-gate` → `references/code-traps.md`, ST-11).
- **MG-TIMER-01** **A `setInterval` whose handle is dropped** runs, and keeps everything its callback names, until the process ends; a second start of the owner doubles it. Keep the handle, clear it where the owner stops, and `unref()` it in Node when it should not hold the process open.
- **Python leaks are references someone keeps:** module- or class-level dicts and lists used as caches; `functools.lru_cache`/`cache` on methods (the cache holds `self`, and `maxsize=None` never evicts); registered callbacks, signal handlers and logging handlers; stored exceptions or tracebacks (they keep every frame's locals alive); threads and executors never shut down.
- **Lifetime-keyed caches:** `weakref.WeakValueDictionary`/`WeakKeyDictionary`; callbacks on bound methods via `weakref.WeakMethod`; cleanup via context managers or `weakref.finalize`, not `__del__` (it runs late or not at all for objects in cycles at shutdown).
- **pandas memory:** load less (`usecols`, `dtype=` at read time; `engine="pyarrow"` for large CSVs, which does not support `chunksize`); `category` for low-cardinality strings, whose memory grows with the number of categories, so near-unique values gain nothing; `pd.to_numeric(downcast=...)`; nullable `Int64` keeps integers integral when values are missing (pandas docs, "Scaling to large datasets"). pandas 3.0 (January 2026) stores strings as `str`, backed by PyArrow when installed, and makes copy-on-write the default, so chained assignment never writes: use `df.loc[mask, "col"] = v`.
- **NumPy in place:** reuse work arrays and write into them with `out=` (`np.add(a, b, out=a)` makes no copy); since NumPy 2.0 the default integer is 64-bit on 64-bit Windows too, which doubles the size of integer arrays that used to be 32-bit there.
- **Millions of small objects** (bytes per item and alternatives in `compact-data.md`): `__slots__` or `@dataclass(slots=True)` (3.10) drop the per-instance dict; `sys.intern` for repeated string keys; `array.array` or NumPy for numbers. Measure on the target version, since instance dicts got cheaper in 3.11 *(derived)*.
- **Big data lives outside the object heap:** NumPy arrays and pandas frames allocate natively. Chained pandas operations copy; process in chunks (`chunksize=`, Arrow/Parquet row groups) or with columns selected at read time. `del` plus `gc.collect()` rarely lowers RSS, because pymalloc returns an arena to the OS only when it is completely empty.
- **Pre-fork servers:** call `gc.freeze()` after imports and before forking, so collections in workers do not touch, and copy, the parent's shared pages.
- **`sys.getsizeof` is shallow** and misses containers' contents and native buffers.
- **Peak, not steady state, kills the process:** a NumPy expression like `a * b + c` on large arrays allocates a full-size temporary per operation, so the peak is several times the inputs. In-place operators (`a *= b`, `out=`) or NumExpr remove the temporaries (Gorelick ch6). `np.zeros`/`np.empty` pages count against RSS only once touched, so memory appears to grow later than the allocation.
- **Boxed numbers:** a list of 100M ints holds 100M separate objects; `array.array` or a NumPy array stores them unboxed at 8 bytes each (Gorelick ch11).
- **Generators save memory only if consumed once:** `itertools.tee` copies consumed one after the other buffer the whole stream; materialise once, or compute the aggregates in one pass *(derived)*.
- **Descriptors and per-instance state:** a descriptor or class attribute that keeps per-instance data in a class-level dict keeps every instance alive; store it in `instance.__dict__` or a `WeakKeyDictionary` (Anaya ch6).
- **Tools:** `tracemalloc` snapshots over repeated actions with `snapshot.compare_to(old, "lineno")`; `gc.get_referrers` or objgraph to find who keeps an object; memray for native and C-extension allocations.

## JavaScript and TypeScript (V8: Node, Chrome, Electron; similar in other engines)
A generational tracing collector: a fast young-generation scavenge plus mark-compact for the old generation. Cycles are collected; anything reachable from a root stays.
- **Leak sources:** listeners added without removal (pass an `AbortController` signal to `addEventListener` and abort on teardown); `setInterval` never cleared; store, RxJS and WebSocket subscriptions without unsubscribe; React effects without a cleanup function; module-level `Map`s keyed by request, user or id; memoization without a bound; detached DOM nodes still referenced from JS; closures. In V8, closures created in the same scope share one context, so a small long-lived callback can keep a large sibling variable alive.
- **Node specifics:** `MaxListenersExceededWarning` (default 10 per event) is usually a listener leak, not a reason to raise the limit. `Buffer` and `ArrayBuffer` memory sits outside the V8 heap (`process.memoryUsage().external`/`arrayBuffers`), so count it toward the container limit. Promises that never settle keep their closures alive.
- **Heap limit:** Node sizes the old-space limit from the memory the system reports. Read `v8.getHeapStatistics().heap_size_limit` inside the real container rather than assuming. Set `--max-old-space-size` (MiB) below the container limit, leaving room for native memory, or use `--max-old-space-size-percentage` on Node versions that have it. "JavaScript heap out of memory" is V8's limit; exit 137 is the container's.
- **Weak references:** `WeakMap`/`WeakSet` for metadata attached to objects you do not own. `WeakRef` and `FinalizationRegistry` are non-deterministic: never use them to release files, sockets or locks, or for anything correctness depends on.
- **Tools:** DevTools heap snapshots with the three-snapshot technique (baseline, after N actions, after N more; look at objects allocated between 2 and 3 that are still alive) and the allocation timeline; in Node, `--inspect`, `v8.writeHeapSnapshot()`, and `--heapsnapshot-near-heap-limit=N` to capture the state that crashed.
- **TypeScript:**
  - Types are erased at compile time and change nothing at runtime: `readonly` and `as const` do not freeze objects, and `private` members are still reachable and retained.
  - `using`/`await using` (TypeScript 5.2+, `lib` including `esnext.disposable`, and a `Symbol.dispose` polyfill where the runtime lacks it) give deterministic disposal of listeners, handles and locks through `[Symbol.dispose]()` and `DisposableStack`. Runtime support is not yet Baseline in browsers, so check the target before shipping it untranspiled.

## Rust
Ownership plus `Drop` frees memory deterministically at the end of scope, with no collector. Leaking is memory-safe, though, so the compiler does not prevent it.
- **Leak sources:** `Rc`/`Arc` cycles (a parent and child pointing at each other); `mem::forget` and `Box::leak` outside deliberate `'static` setup; collections that only grow; channels whose receiver stops draining; spawned tasks that hold an `Arc` and never finish.
- **Cycles:** back-pointers and parent links are `Weak`. For graphs, prefer an arena with indices (`Vec` plus ids, `slotmap`) over `Rc<RefCell<…>>` webs: there is nothing to leak and nothing to borrow-panic.
- **Capacity is not length:** `clear()` keeps the allocation; `shrink_to_fit()` after a one-off spike in a long-lived collection.
- **Async:** values held across `.await` live inside the future and make every task that size; drop large buffers before awaiting, and box very large futures.
- **Allocator:** the default is the system allocator, so the glibc arena fragmentation under C applies; `#[global_allocator]` with jemalloc or mimalloc for many-threaded servers, measured.
- **FFI and `unsafe`:** memory allocated in Rust is freed in Rust (`CString::into_raw` pairs with `from_raw`; `Box::into_raw` with `from_raw`); run `cargo miri test` on `unsafe` code.
- **Tools:** heaptrack or dhat (`dhat-rs`) for allocation profiles; Valgrind and ASan (nightly `-Zsanitizer=address`) for FFI-heavy code.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| RSS grows per identical request/action | heap snapshots or `tracemalloc` after N and 2N repetitions, diff by type or allocation site | retained references: unbounded cache/map, listener, subscription → bound it, tie it to an owner |
| Heap flat, RSS grows (C, Rust, Python, Node) | allocator stats; thread count; `external`/`arrayBuffers` in Node | allocator fragmentation or native buffers → cap arenas, alternative allocator, stream data |
| Exit 137 / `OOMKilled`, no heap error | runtime heap limit vs container limit | runtime limit above or too close to the container's → set it below with headroom |
| "JavaScript heap out of memory" | `heap_size_limit` inside the container; snapshot near the limit | real leak or a limit too low for the workload → find retainers first, then size |
| `MaxListenersExceededWarning` | listener count per emitter over time | listener added per request or render → remove on teardown, don't raise the limit |
| Python memory not released after `del` | `tracemalloc` shows the objects gone | pymalloc arena fragmentation → chunk the work, or isolate it in a worker process |
| Method-level `lru_cache` in a long-lived service | `cache_info().currsize` over time | caches `self` and grows → module-level function with an explicit key and `maxsize` |
| Rust process grows with stable request mix | dhat/heaptrack by allocation site; `Rc::strong_count` on suspect nodes | `Rc`/`Arc` cycle or never-ending task → `Weak` back-links, arena ids, task cancellation |
| C crash far from the bug, or corrupted data | ASan build of the test suite | use-after-free, double free, overflow → fix ownership and the cleanup path |
| `realloc` failure path leaks | grep `x = realloc(x,` | original block lost → temporary pointer |
| Python/NumPy peak far above input size | `tracemalloc` peak or memray around the expression | full-size temporaries per operation → in-place operators, `out=`, chunking |

## Sources
Python: `gc` module docs and What's New in Python 3.14 (docs.python.org). Node.js: CLI docs (`--max-old-space-size`, `--max-old-space-size-percentage`, `--max-semi-space-size`) and "Understanding and tuning memory" (nodejs.org). MDN, `using` statement; TypeScript 5.2 release notes. glibc manual, Memory Allocation Tunables; Clang AddressSanitizer docs (leak detection). SEI CERT C Coding Standard, MEM rules. The Rust Programming Language ch15 (smart pointers, reference cycles); `std::mem::forget` docs. Points not stated in those sources are *(derived)* from runtime behaviour.
