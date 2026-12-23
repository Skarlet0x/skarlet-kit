# Compact data: choosing a structure when memory matters

`complexity-traps.md` picks a structure by how it is accessed; this file adds what it costs to keep. Read it when a collection can reach about 100,000 items, lives as long as the process, is copied per worker, or runs on a phone. Below that, pick by access pattern and readability. Leaks and collectors are in `memory-and-gc.md`.

## Decide in this order
1. **Does it need to be in memory?** Filter and aggregate in the database, stream with a generator, read a file in chunks, or memory-map it. The cheapest item is the one never loaded.
2. **Which questions will be asked of it?** Membership, lookup by key, order, prefix, count, sum. Keep only what answers them: ids instead of whole records, a running total instead of the list.
3. **Estimate:** items × bytes per item (table below) × copies (workers, instances, old plus new during a refresh). Write the estimate next to the choice.
4. **Built once and then only read?** A sorted array with binary search, or a static compressed structure, replaces a hash table at a fraction of the size. Changing all the time: stay with the hash table.
5. **May the answer be slightly wrong?** Then a sketch of a few kilobytes replaces gigabytes.
6. **Measure** the real data before and after, peak included.

## What an item costs
Measured for this file with one million items on 64-bit CPython 3.14 (`tracemalloc`) and Node 24 (heap after a forced collection). Hash table figures move by up to about 2× with the fill level, because tables grow in steps.

| Python | Bytes per item | | JavaScript | Bytes per item |
|---|---|---|---|---|
| `bytearray`, NumPy `bool` flag | 1 | | `Uint8Array` flag | 1 |
| `array.array('q')`, NumPy `int64` | 8 | | `Int32Array` | 4 |
| `list` of distinct ints | 40 | | `Float64Array`; plain array of numbers | 8 |
| `set` of distinct ints, ints included | 66 | | `Set` of small integers | 21 |
| `dict`, table only, without keys and values | 42 | | `Map` integer to integer | 29 |
| three-field record: `@dataclass(slots=True)` | 64 | | object with three number fields | 56 |
| the same as a tuple / `namedtuple` | 80 / 88 | | three `Int32Array` columns | 12 |
| the same as a plain class instance | 105 | | `Map` keyed by short string | 53 |
| the same as a `dict` | 192 | | plain object keyed by short string | 74 |

Records include the slot in the list holding them; field values are shared and not counted. Compiled languages store the fields inline: `Vec<T>` or a struct array costs the size of the struct, so order fields from large to small to avoid padding.

## Pick the structure
| Need | Default | When memory matters |
|---|---|---|
| Many numbers | list | typed or NumPy array, in the smallest type that holds the range (check the maximum; overflow is silent) |
| Yes/no per dense integer id | set | `bytearray` or bit set indexed by id |
| Membership, data fixed after loading | set | sorted array with binary search: about 8 bytes instead of 66 for integers. One lookup cost several times more in the measurement (2.4 µs against 0.2 µs), so look up in batches (`np.searchsorted`) |
| Many records of one shape | small class | `slots=True`; from about a million, columns (NumPy, Arrow, Polars, one typed array per field) |
| Few distinct strings repeated often | strings | one shared copy (`sys.intern`), or integer codes plus a lookup list (pandas `category`, Arrow dictionary) |
| Millions of distinct strings, read-only, or prefix search | set | static trie (example: `marisa-trie`): the book's 11 million words took 1.2 GB as a set and 30 MB as a loaded trie. Build it once, save it, load the file: building needs far more memory than using it |
| Matrix that is mostly zero | dense array | sparse: COO to build, CSR or CSC to compute. Saves memory below about a third filled, saves time only when much emptier |
| Table larger than memory | load it | memory-mapped file, Parquet by column and row group, or a query in DuckDB or the database |
| Count distinct | set | HyperLogLog: about 1.6 % error in 2.5 KB; counts and merges only |
| "Seen before?" on a huge stream | set | Bloom filter |
| Text features for a model | vocabulary | feature hashing: no vocabulary to keep, but no way back from column to word |

- **Bloom filter:** a "no" is certain, a "yes" may be wrong, so confirm every yes against the real store, or use it where a wrong yes is harmless (skipping an email someone should get is not). Size it in advance: about 10 bits per item for 1 % wrong yeses, 15 for 0.1 %. Beyond its planned count the error climbs without a sign, so alert on the count or use a scalable variant. Items cannot be removed (a cuckoo filter can). Merging two needs equal size and hashing, and adds up their fill.
- **Error figures are one standard deviation:** about one estimate in three is further off. Never use a sketch for money, permissions or anything a user checks.

## Traps
- **Deleting does not shrink a hash table.** In CPython a `dict` or `set` emptied from a million entries to ten still held 42 MB and 34 MB; copying it (`d = dict(d)`) took it to under 1 KB. Rebuild after a mass delete; in Rust `shrink_to_fit`, in Java and C++ a new map.
- **Growth peaks:** the old and the new table exist together while a table or array grows, so peak was about 1.5× the final size. Give the size when it is known (`Vec::with_capacity`, `reserve`, NumPy with a fixed shape).
- **Compact storage, boxed use:** looping over an `array` or NumPy array in Python creates an object per element, so the saving is lost and the loop is slower than over a list. Use whole-array operations.
- **One wide character** makes the whole Python string wider: 1,000 ASCII characters take about 1 KB, with one emoji 4 KB. Keep large text as UTF-8 `bytes` when it is only stored or passed on.
- **Hash keys:** a key object is kept alive by the table. Key by id, not by the record. A custom hash has to spread: one that returned a constant made lookups about 40 times slower in the book.
- **Slices and views:** a NumPy view, JavaScript substring or `Buffer` slice can keep the whole original alive. Copy the part you keep.
- **Whole-array expressions** create a temporary per step: the book's loss formula peaked at 4.5 GB beyond its inputs and at none with NumExpr, which works in small chunks and was seven times faster.
- **Per-process copies:** eight workers hold the table eight times. Share it through a memory-mapped file or shared memory, or keep it in one store.

## Measure it
- Python: `tracemalloc` for current and peak, or process memory before and after. `sys.getsizeof` counts the container only; `pympler.asizeof` follows references, slowly. Start a fresh process for each variant.
- Node: `process.memoryUsage()` after `gc()` with `--expose-gc`; count `arrayBuffers` as well as `heapUsed`.
- Use real data: key length, repetition and fill level decide the result. Report bytes per item, peak, build time and lookup time together, and keep the plain version as the test oracle.

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| Memory far above the size of the file loaded | items × bytes per item from the table | one object per value → columns, typed array, smaller types |
| List of dicts with the same keys | row count; who reads which fields | keys repeated in every row → slotted class or columns |
| Memory stays high after a purge | `sys.getsizeof` of the dict or set | table never shrinks → rebuild it |
| Memory multiplies with workers | per-process memory against shared | a copy each → memory map or one store |
| Killed during a refresh, fine in between | peak, not steady state | old and new together → stream, swap in parts |
| Set of millions built at start and never changed | writes after start-up | hash table for static data → sorted array or trie |
| `set` used only for its length | grep `len(seen)` | exact distinct count → database `COUNT(DISTINCT)`, or HyperLogLog if approximate is fine |
| Duplicate filter lets nothing through after months | items added against planned capacity | Bloom filter overfilled → scale or rotate it |

## Sources
Gorelick ch4 (hash tables, load, hashing) and ch11 (arrays, NumExpr, tries, sparse matrices, sketches); the book describes Python 3.7, so sizes were measured again as stated above. Bits per Bloom item follow from its formula, −ln(p) ÷ (ln 2)². The points on Rust, Java, C++, JavaScript views and worker copies are *(derived)*.
