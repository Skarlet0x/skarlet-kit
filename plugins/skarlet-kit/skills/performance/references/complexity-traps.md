# Complexity traps: accidental quadratic work and structure choice

In-memory algorithmic cost per language: the patterns that pass a test with 100 items and time out at 100,000. What each structure costs in memory is in `compact-data.md`. Query-level N+1, indexes and unbounded results are in `database-design` → `references/indexing-and-queries.md`; the measurement method (scaling runs, profiling) is in `profiling-methodology.md`; memory growth in `memory-and-gc.md`. Regex backtracking on untrusted input is a security finding: `security-gate`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Decision rule
- **Judge by the largest n the input can reach in production**, including growth over the product's life, not by the test fixture. n bounded by a constant (config keys, menu items, enum members, a page of 50) means the quadratic form is a note at most; n from user data, a table, an API response list, a directory or a file means treat it as unbounded *(derived)*.
- **A quadratic pattern is a finding only when n is unbounded.** State the assumed n in the finding ("`orders` is per-customer, unbounded; at 10^5 this is 10^10 comparisons"), so the reviewer can disagree with the number instead of the principle.
- **Confirm with a scaling run, not a reading**: time at n, 2n, 4n; time ×4 per doubling is quadratic (`profiling-methodology.md`). Agents generate the simplest loop that passes the sample, so "fine on 100 items, timeout at 10,000" is the expected failure (Osmani ch5, ch8).
- **Small n favours simple code**: replacing a scan over a handful of items is not worth a change, and in compiled languages a scan over a few dozen contiguous values often beats a hash lookup *(derived)*. Not so in Python: a set answered a miss faster than a list from about 4 to 8 integers on 3.14 (measured), so use one whenever the items are hashable and reused.
- **Use the library's sort, search, heap and graph routines**; a hand-written one is slower and more often wrong.

## Choosing a structure by access pattern
| Access pattern | Structure | Avoid |
|---|---|---|
| Membership, dedup, "seen" | hash set (`set`, `Set`, `HashSet`, `HashSet`/`mutableSetOf`) | `in`/`includes`/`contains` on a list in a loop |
| Lookup by key, join two collections | hash map built once on the join key | nested scans: O(n·m) → O(n+m) |
| FIFO queue, BFS frontier | deque / ring buffer (`collections.deque`, `VecDeque`, `ArrayDeque`) | removing from the front of an array |
| Repeated min/max, top-k, scheduling | binary heap (`heapq`, `BinaryHeap`, `PriorityQueue`) | sorting inside the loop |
| Ordered iteration and range queries with inserts | balanced tree / sorted container (`BTreeMap`, `TreeMap`, a sorted-containers library) | `insort`/splice into an array per insert |
| Static data, nearest or range lookup | sort once, then binary search (`bisect`, `binary_search`, `bsearch`) | rebuilding a dict per query (Gorelick ch3) |
| Positional access | array / `Vec` / list | linked list traversed by index |
| Building a large string or sequence | collect parts, join or concat once | copy-per-step accumulation (Gorelick ch3, ch6) |
| Count distinct at huge scale, approximate OK | HyperLogLog; Bloom filter for "probably seen" (Gorelick ch11); prefer the database's or Redis's implementation; neither can list its members, and a plain Bloom filter cannot delete *(derived)* | a set holding billions of keys |
| Large input transformed step by step | generator pipeline (`itertools.islice`, `chain.from_iterable`, `takewhile`); `deque(maxlen=n)` for a sliding window (Gorelick ch5) | a list materialised between every step |

Hash structures depend on the key: equal values must hash equally, and the hash must be well spread. A custom hash returning few distinct values turns O(1) into O(n) probing; objects with default identity hashing do not dedup equal values (Gorelick ch4).

## Per-language patterns
Rows below are *(derived)* unless cited; they are widely known traps, not book claims.

### Python
| Pattern | Cost | Fix |
|---|---|---|
| **CT-PY-01** `x in lst`, `lst.index`, `lst.count`, `lst.remove(x)` inside a loop; `if x not in uniques: uniques.append(x)` | O(n·m); set version 252× faster in Gorelick's dedup case (Gorelick ch4) | `set`/`dict` built once; `dict.fromkeys(items)` to dedup in order |
| **CT-PY-02** `lst.pop(0)`, `lst.insert(0, x)`, `del lst[0]` as a queue | O(n) per op | `collections.deque` (Gorelick ch3) |
| **CT-PY-03** `bisect.insort` in a loop on a large list | O(n) shift per insert | batch then sort once, `heapq`, or a sorted container (Gorelick ch3) |
| **CT-PY-04** `acc = acc + [x]`, `sum(list_of_lists, [])`, tuple `+=`, `pd.concat` per row | copies the accumulator each step, O(n²) | `append`/`extend`, `itertools.chain.from_iterable`, collect then concat once (Gorelick ch3, ch6) |
| **CT-PY-05** `s += piece` building a large string | CPython's in-place trick is an implementation detail | `"".join(parts)` or `io.StringIO` |
| Recursion on slices `f(lst[1:])` | a copy per call, O(n²) | pass indices |
| `sorted(x)[0]`, `sorted(x)[:k]` | O(n log n) | `min`/`max`, `heapq.nsmallest`/`nlargest` (3.14 adds `heapify_max` and friends) |
| **CT-PY-08** `df.iterrows()`, `apply(axis=1)`, `df.iloc[i]` in a loop on large frames | per-row interpreter cost; Gorelick's timings rank `iloc` slowest, then `iterrows`, `apply`, `apply(raw=True)` (ch6) | vectorised column operations first; if a row function is unavoidable, `apply(raw=True)` passes NumPy arrays and is much faster, and `itertuples` beats `iterrows`, which also loses dtypes (pandas docs); build the frame once |
| **CT-PY-13** `np.vectorize(f)`, or `for i in range(len(arr))` over a NumPy array | `np.vectorize` "is essentially a for loop" (NumPy docs); each element access boxes a Python object | array expressions and ufuncs; compile the loop (`compiled-hot-paths.md`) when no array form exists |
| Custom `__hash__` on few fields or low entropy; `__eq__` without `__hash__` | O(n) probing; unhashable or no dedup | hash exactly the fields `__eq__` compares; `@dataclass(frozen=True)` (Gorelick ch4) |
| `set(lst)`/`dict(...)` rebuilt inside a function called per item | O(n) per call | build once outside, pass it in (Gorelick ch4 Detect) |
| Recursive DFS over data-sized input | `RecursionError` near depth 1000 | explicit stack |

### JavaScript / TypeScript
| Pattern | Cost | Fix |
|---|---|---|
| **CT-JS-01** `arr.includes`/`indexOf`/`find` inside `map`/`filter`/`forEach` | O(n·m) | `new Set(arr)` or `new Map(arr.map(o => [o.id, o]))` once |
| **CT-JS-02** `reduce((acc, x) => ({ ...acc, [x.id]: x }), {})`, `[...acc, x]` | copies the accumulator each step, O(n²) | mutate a local accumulator, `Object.fromEntries`, `Map.groupBy`/`Object.groupBy` (ES2024) |
| `shift()`/`unshift()`/`splice(0, 1)` as a queue on large arrays | O(n) re-index | head index, ring buffer |
| Object as a dynamic map with user keys; `delete` in hot paths | prototype keys, dictionary-mode slowdown | `Map`/`Set`; `Object.create(null)` if an object is required |
| `JSON.parse(JSON.stringify(x))` or `structuredClone` per event | O(size) per call | update the changed path only |
| Lookup with `find` per row on every render | O(n·m) per render | derive a `Map` once (memoised on its inputs) |
| **CT-JS-07** `await` inside a loop over independent items | n serial round trips | bounded concurrency (`concurrency` skill); keep the loop when order matters, a rate limit applies, or each call depends on the last |
| **CT-JS-09** `new RegExp(...)` inside a loop | compiled per iteration | build it once outside the loop |
| String `+=` in a loop | fine in modern engines; the "use join" advice is stale | leave it unless a profile disagrees |

### Rust
| Pattern | Cost | Fix |
|---|---|---|
| **CT-RS-01** `v.contains(&x)`, `iter().position(..)` inside a loop | O(n·m) | `HashSet`/`HashMap`; `BTreeSet` for order or ranges |
| **CT-RS-02** `v.remove(0)`, `v.insert(0, x)` as a FIFO | O(n) shift | `VecDeque`; `swap_remove` when order does not matter |
| **CT-RS-03** `s.chars().nth(i)` or `.chars().count()` per iteration | O(n) each | iterate once with `char_indices`; collect to `Vec<char>` for random access |
| `.clone()`, `to_string()`, `format!` in the hot loop | allocation per iteration | borrow; reuse a buffer (`clear()` then `push_str`); `with_capacity` |
| `collect::<Vec<_>>()` between iterator stages | extra allocation and pass | keep the chain lazy, collect once |
| `remove` in a loop instead of `retain` | O(n²) | `retain`/`retain_mut` |
| **CT-RS-07** `LinkedList` for "O(1) insert" | cache-hostile, slower than `Vec` almost always | `Vec`/`VecDeque`; arena with indices for graphs (`memory-and-gc.md`) |
| **CT-RS-09** `Regex::new` inside a loop or per call | compiles the automaton each time | compile once (a `static` with `LazyLock`, or pass it in) |
| Default `HashMap` hasher on small integer keys in a measured hot path | SipHash constants (deliberate, HashDoS resistance) | faster hasher only when keys are not attacker-controlled and a profile shows hashing |

### Kotlin
| Pattern | Cost | Fix |
|---|---|---|
| **CT-KT-01** `list.contains(x)` / `indexOf` / `any { }` inside a loop | O(n·m) | `toHashSet()` / `associateBy { it.id }` once |
| **CT-KT-02** `list = list + item` or `+=` on a read-only `List` var in a loop | copies each step, O(n²) | `buildList { }` or a `MutableList` |
| **CT-KT-03** `removeAt(0)` on `ArrayList` as a queue | O(n) shift | `ArrayDeque` |
| Long `map`/`filter` chains on large collections | an intermediate list per stage | `asSequence()` for large or short-circuiting chains |

### C
| Pattern | Cost | Fix |
|---|---|---|
| **CT-C-01** `for (i = 0; i < strlen(s); i++)` | rescans per iteration, O(n²) unless the compiler proves `s` unchanged | hoist the length, or test `s[i] != '\0'` |
| **CT-C-02** Repeated `strcat` onto one buffer | rescans from the start each time; overflow risk | keep an end pointer and tracked length |
| **CT-C-03** `realloc(p, len + 1)` per appended element | O(n) copy per element | geometric capacity growth |
| Linear scan of a struct array by key inside another loop | O(n·m) | sort once and `bsearch`, or a hash table |
| `memmove` to insert at the front per item | O(n) per insert | grow from the back, ring buffer, or batch |

### C++
| Pattern | Cost | Fix |
|---|---|---|
| **CT-CPP-01** `std::endl` in a loop | flushes the stream every line; "may significantly degrade output performance" (cppreference) | `'\n'`, flush once at the end |
| **CT-CPP-02** `std::regex` constructed in a loop or per call | compiles the pattern each time | construct once and reuse |
| `push_back` in a loop with a known final size and no `reserve` | repeated reallocation and copying | `reserve(n)` once before the loop; not before every `push_back`, which makes growth linear (cppreference) |
| Large type passed by value to a function that only reads it | a copy per call | `const T&` for types larger than about two pointers (C++ Core Guidelines F.16) |
| `std::unordered_map` filled with a known number of keys | rehashing as it grows | `reserve(count)` first |

## Correctness traps among the speed traps
- **JS `arr.sort()` without a comparator sorts numbers as strings** (`[10, 9, 1].sort()` → `[1, 10, 9]`). Use `(a, b) => a - b`; `sort` is stable since ES2019 and mutates in place, `toSorted` (ES2023) copies.
- **Rust `binary_search` on unsorted data** returns an arbitrary answer without error; **`dedup` removes only adjacent duplicates**, so unsorted input keeps repeats. Sort first or use a set. Since Rust 1.81 `sort`/`sort_by` may panic when the comparator is not a total order (floats with NaN: use `total_cmp`).
- **C comparators written as `return a - b`** overflow for large or mixed-sign ints and break `qsort`; use `(a > b) - (a < b)`. Python `bisect` on unsorted data and C `bsearch` share the silent-wrong-answer failure.
- **Mutating a collection while iterating it**: Python lists skip elements silently, dicts and sets raise; JS `splice` in `forEach` skips; Kotlin throws `ConcurrentModificationException`; Rust rejects it at compile time. Build a new collection or use `retain`/`filter`/`removeIf` (Contieri 13.5).
- **`itertools.groupby` groups only adjacent equal keys**: unsorted input yields the same key several times. Sort by the key first (Python docs).
- **Hash iteration order**: Rust `HashMap` and Python sets of strings vary per run (hash randomisation); output, tests and cache keys built from them are nondeterministic. Sort, or use an ordered structure (Contieri 20.6).

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Time ×4 when input doubles | scaling run at n, 2n, 4n; profiler shows one loop's self time | nested scan → index one side with a set/map |
| Loop body calls `find`/`contains`/`index`/`remove`/`count` | is the searched collection as large as the loop? | hidden O(n) per iteration → build a set or map before the loop |
| `sort`/`max`/filter recomputed inside a loop on unchanged data | data invariant across iterations? | hoist, or keep a heap/sorted structure updated incrementally |
| Accumulator slows as it grows | grep spread in `reduce`, `acc + [x]`, `list + item`, `concat` per row | copy per step → mutate locally or collect then join once |
| Queue operations slow on long queues | grep `pop(0)`, `shift()`, `remove(0)`, `removeAt(0)` | array used as FIFO → deque or ring buffer |
| Recursive solution slow, repeated identical sub-calls | count calls per argument tuple | overlapping subproblems → memoise (bounded) or bottom-up |
| Stack overflow on large input only | recursion depth tied to data size | recursion on data → explicit stack |
| Set or dict lookups slow, or equal objects not deduped | inspect `__hash__`/`hashCode`/`Hash` impl | low-entropy or field-mismatched hash → hash the compared fields |
| Numbers sorted 1, 10, 9 | `sort()` without comparator in JS/TS | lexicographic default → numeric comparator |
| Lookup "missing" an item that exists; repeats survive `dedup` | input sortedness before `binary_search`/`dedup`/`bsearch` | unsorted input → sort first or use a set |
| Per-row database or API call inside the loop | calls per request | N+1 → batch (`database-design`) |

## Sources
Gorelick ch3, ch4, ch6, ch11 (Python list/tuple/dict/set costs, hashing, accumulators, probabilistic structures); Osmani ch5, ch8 (naive O(n²) in generated code); Contieri 13.5, 20.6. Docs: Python wiki "TimeComplexity", `collections.deque`, `heapq` (3.14 max-heap functions), `bisect`; MDN `Array.prototype.sort`, `toSorted`, `Map.groupBy`; Rust `std::collections` module docs (complexity table), `slice::binary_search`, `Vec::dedup`, Rust 1.81 release notes (sort panics); Kotlin collections and sequences docs; C `qsort`/`bsearch`. Ahmad's book was consulted for the topic list only and is not a source for any claim here; unattributed rows are *(derived)*.
