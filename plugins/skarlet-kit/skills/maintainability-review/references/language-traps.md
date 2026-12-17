# Language traps: numbers, text, files, time

Defects that pass tests on small, friendly inputs and fail on real ones: a large id, a cent amount, a non-ASCII name, a crash mid-save, a Windows checkout. Unicode detail lives in `i18n` → `references/text-handling.md`; time zones and calendars in `i18n` and `data-quality` → `pipelines.md`; Python-specific traps (mutable defaults, late binding) in `native-code-standards`.

## Numbers

### Floats
- Binary floats cannot represent most decimals: `0.1 + 0.2 != 0.3` everywhere. Compare with a tolerance chosen from the domain (`math.isclose`, `pytest.approx`, Jest `toBeCloseTo`, Rust `approx`, C `fabs(a-b) <= eps * max(|a|,|b|)`); never widen a tolerance until a test passes (Contieri 20.7). C: `-Wfloat-equal`.
- `NaN != NaN`, so it breaks equality, `sort`, dedup and dict keys; `-0.0 == 0.0` but prints differently. Rust sorts floats with `total_cmp`; Rust 1.81+ sort may panic on a comparator that is not a total order *(Rust 1.81 release notes)*.
- Summing many floats accumulates error; Python 3.12+ `sum()` uses compensated summation, `math.fsum` is exact-rounded; other runtimes do not, so totals differ by language.
- Floats are fine for measurements; they are wrong for money, counts and identifiers.

### Money
- Integer minor units plus a currency code, or a decimal type: Python `decimal.Decimal` (constructed from strings, never from floats), JS has no built-in decimal (library, or integer minor units in `number` below 2^53 or `bigint`), Rust `rust_decimal` or `i64` minor units, C `int64_t` minor units, Kotlin `BigDecimal` (from strings). The database column is `numeric`/integer, never `float`/`real` (Contieri 24.3; `red-flags.md` F).
- A decimal type does not remove rounding (1/3, tax, FX, splits). Pick the rounding mode explicitly and allocate remainders so parts sum to the whole *(derived)*.
- Rounding defaults differ: Python `round()` and `Decimal` default to half-even (`round(2.5) == 2`); JS `Math.round` rounds half toward +infinity (`Math.round(-2.5) == -2`); Rust `f64::round` rounds half away from zero (`round_ties_even` exists); `toFixed` and `round(x, 2)` act on the binary value (`(1.005).toFixed(2) == "1.00"`). State the rule the business uses and test the .5 cases.

### Integer range and overflow
- **JavaScript:** `number` is exact only to 2^53 − 1 (`Number.MAX_SAFE_INTEGER`). 64-bit ids from databases, Twitter-style snowflakes or other services lose digits in `JSON.parse` silently. Keep them as strings end to end, or `bigint` where arithmetic is needed (`bigint` does not serialise to JSON by default). Many Postgres drivers return `int8`/`numeric` as strings for this reason; do not "fix" that with `Number(...)`.
- **Python:** `int` is unbounded, but `int(str)` and `str(int)` refuse more than 4300 digits by default (3.11+ DoS guard). NumPy and pandas integer arrays are fixed width and **wrap silently** on overflow (`np.int32` sums, `uint8` image maths); NumPy 2 raises when a Python int does not fit the array dtype, but array-array arithmetic still wraps. Choose `int64` or check ranges before reduction.
- **Rust:** overflow panics in debug builds and wraps in release (unless `overflow-checks = true`), so tests pass and production computes garbage. Use `checked_*`, `saturating_*` or `wrapping_*` to state intent; `as` casts truncate silently (`u64 as u32`), `TryFrom` does not.
- **C:** signed overflow is undefined behaviour, and the optimiser may delete a bounds check that relies on it; unsigned wraps. Use `ckd_add`/`ckd_mul` (C23 `<stdckdint.h>`) or `__builtin_*_overflow`; run tests under `-fsanitize=undefined`. Mixed signed/unsigned comparison: `-Wsign-compare`. Size arithmetic: `memory-and-gc.md` (CERT MEM35-C).
- **Kotlin/JVM:** `Int` and `Long` wrap silently; `Math.addExact` and friends throw.

### Coercion and parsing
- JS: `==`, `Number("")` is `0`, `parseInt("12px")` is `12`, `parseInt` without radix, `new Date(2020, 1, 31)` rolls into March (Contieri 6.15). Use `===`, `Number.isFinite`, a strict parse that rejects trailing garbage.
- Python: `bool("False")` is `True`; `float("nan")` and `float("inf")` parse successfully, so validate with `math.isfinite` (Anaya ch2 `Coordinate` example rejects floats only by accident).
- Locale-dependent number parsing ("1,5"): `i18n` → `text-handling.md`.

## Text and encoding
- **Bytes are not text.** Decode at the input boundary with an explicit encoding, work in `str`/`String`, encode at the output boundary. Mixing them is a crash in Python 3 and silent corruption in C.
- **Explicit encoding on every file open.** Python before 3.15 used the locale encoding by default (cp1252 on most Windows installs), so code that works on Linux breaks for a Windows user; 3.15 makes UTF-8 the default (PEP 686), but code supporting older versions passes `encoding="utf-8"`. Turn on `EncodingWarning` (`-X warn_default_encoding`) in tests. Node `fs.readFile` without an encoding returns a `Buffer`; Rust `String::from_utf8` errors on invalid input where `from_utf8_lossy` silently replaces it.
- **Length, slicing, case and comparison are Unicode problems**: `len()`/`.length`/`[:n]` count code points or UTF-16 units, not what the user sees; `lower()` is not case folding; equal-looking strings differ without normalisation. Rules and fixtures: `i18n` → `text-handling.md` and `text-fixtures.md`.
- **BOM** at the start of UTF-8 files from Windows tools breaks header matching in CSV and JSON; read with `utf-8-sig` (Python) or strip U+FEFF explicitly.
- **Rust:** strings are UTF-8 and not indexable by position; byte slicing at a non-boundary panics (`&s[0..n]`). Use `char_indices` or grapheme segmentation.
- **C:** `char` signedness is implementation-defined; `strlen` counts bytes; `toupper`/`isalpha` on a negative `char` is undefined (cast to `unsigned char`).

## Filesystem
- **Atomic replace**: write to a temporary file in the same directory, flush and fsync it, rename over the target, then fsync the directory on POSIX so the rename itself survives power loss. A plain open-and-overwrite leaves a truncated file after a crash (`desktop-app` SKILL "Save atomically"). Mechanics: Python `os.replace` (not `os.rename`, which fails on Windows when the target exists) after `f.flush(); os.fsync(f.fileno())`; Node `fs.rename` after `filehandle.sync()`; Rust `File::sync_all` then `fs::rename` (example crate: `tempfile`'s `persist`); C `fsync` then `rename`. On Windows, antivirus or an indexer holding the file makes the rename fail transiently, so retry briefly *(derived)*.
- **Rename across filesystems is a copy**, not atomic (temp dir on another volume, Docker volume boundaries): create the temp file next to the target.
- **Paths:** build with the path API (`pathlib`, `path.join`, `PathBuf::join`), never string concatenation with `/`; join with user input only after resolving and checking it stays under the intended root (path traversal: `security-gate`).
- **Case sensitivity:** Windows and default macOS volumes are case-insensitive, Linux is not. `import "./Utils"` works locally and fails in CI or a Linux container; two files differing only in case break a Windows checkout. Gate: a CI job on Linux, and a lint rule for import-path case (example: `eslint-plugin-import` `no-unresolved` with case sensitivity).
- **Line endings:** commit `.gitattributes` (`* text=auto eol=lf`, plus `*.bat eol=crlf` where needed) so checkouts do not depend on each developer's `core.autocrlf`. CRLF in a shell script gives `/bin/sh^M: bad interpreter`. Python's `csv` module requires `newline=""` on open, or rows gain blank lines on Windows.
- **Other portability traps:** Windows reserved names (`CON`, `NUL`, `AUX`), trailing dots and spaces, `MAX_PATH` 260 unless long paths are enabled; file locks that Windows enforces and POSIX only advises; `mtime` resolution differing by filesystem, which breaks "changed since" logic *(derived)*.
- **Directory listings are unordered** (`os.listdir`, `readdir`, `fs::read_dir`): sort before anything order-dependent, including test fixtures and hashes.
- **Large or untrusted files stream**: `memory-and-gc.md` and the global memory rule.

## Time (pointers)
- Store instants in UTC, convert at display; future wall-clock events as local time plus IANA zone: `i18n` → `text-handling.md` "Dates and times in text".
- Durations and timeouts use a monotonic clock (`time.monotonic`, `performance.now`, Rust `Instant`), never wall-clock subtraction, which jumps with NTP and DST (Contieri 4.5).
- Ordering by timestamp ties and skews; use a sequence or a time-ordered id (Contieri 4.5).
- Inject the clock instead of calling `now()` in logic (Contieri 18.5; Anaya ch8). Python `datetime.utcnow()` is deprecated since 3.12 and returns a naive value: `datetime.now(UTC)`.
- Windows of work are half-open `[start, end)` in UTC: `data-quality` → `pipelines.md`.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Totals off by a cent; tests pass with `toBeCloseTo` | grep `float`/`number`/`f64` on `price|amount|total|cost`; `parseFloat` on currency | float money → minor units or decimal, explicit rounding |
| Large ids end in `...000` or mismatch in the UI | ids above 2^53 parsed with `JSON.parse`/`Number()` | precision loss → string ids end to end, `bigint` for maths |
| Release build gives nonsense where debug panicked | Rust arithmetic on untrusted sizes; `as` narrowing casts | wrap in release → `checked_*`, `TryFrom` |
| C bounds check "disappears" at `-O2` | UBSan run; signed arithmetic in the check | signed overflow UB → `ckd_*`, unsigned or wider type |
| NumPy aggregate negative or tiny | array dtype (`int32`, `uint8`) before `sum`/`*` | silent wrap → widen dtype first |
| Works on Linux, `UnicodeDecodeError` on Windows | grep `open(` without `encoding=`; `EncodingWarning` | locale default encoding → `encoding="utf-8"` |
| CSV header `﻿id` not found | first bytes of the file | BOM → `utf-8-sig` or strip U+FEFF |
| Truncated or empty file after crash or power loss | read the save path | overwrite in place → temp file, fsync, rename |
| `os.rename` fails on Windows only | target exists | use `os.replace`; retry on sharing violation |
| Import works locally, fails in CI | path case vs file name | case-insensitive local FS → fix case, CI on Linux |
| Script fails with `^M` or `bad interpreter` | `file script.sh`; `.gitattributes` | CRLF checkout → `eol=lf` attribute |
| Flaky order-dependent output | `listdir`/`read_dir`/set iteration feeding output | unordered listing → sort |
| Timeout fires early or never after clock change | wall-clock subtraction for durations | non-monotonic clock → monotonic source |

## Sources
Contieri 4.5, 6.15, 13.6, 18.5, 20.7, 24.2, 24.3; Anaya ch2, ch8; Gorelick ch9 (arbitrary-precision int cost). Docs: Python `decimal`, `math.fsum`, What's New 3.11 (int/str digit limit), 3.12 (`sum`, `utcnow` deprecation), PEP 597 and PEP 686; NumPy 2 migration guide (NEP 50); MDN `Number.MAX_SAFE_INTEGER`, `BigInt`, `Math.round`; The Rust Reference (integer overflow), `f64::total_cmp`, Rust 1.81 release notes; C23 `<stdckdint.h>`; Python `os.replace`; Git `gitattributes`. Filesystem portability details and rounding-allocation advice are *(derived)*.
