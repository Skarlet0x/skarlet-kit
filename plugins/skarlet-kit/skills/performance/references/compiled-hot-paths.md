# Compiled hot paths: leaving the slow path of each language

When profiling names a CPU-bound hot path and a better algorithm is already in place (`complexity-traps.md`), this file says which native or compiled route to take per language and what breaks on the way. Running work on several cores or processes is in `concurrency` → `references/per-language.md`; C++ ownership and style in `native-code-standards`. Versions were checked in December 2026.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Decide before leaving the language
1. **Measure the build that ships.** A Rust dev build is commonly 10-100x slower than release (Rust Performance Book); a debuggable Android build carries its own overhead; CMake with an empty build type on Ninja or Make adds no optimisation flags. A hot path found in such a build may not exist.
2. **Upgrade the runtime before micro-tuning.** CPython 3.11 and later specialise hot bytecode, so tricks from older books, such as binding globals to locals, rarely pay any more; measure on the version you ship *(derived)*.
3. **Take the steps in order:** algorithm and data structure, then a vectorised or native library that already exists, then compiling this one function, then a separate extension. Each step adds build and packaging work for everyone after you.
4. **The boundary has a price.** Every call converts arguments, and strings and object lists are copied. Native code wins with few calls on large numeric or byte buffers, and loses with many small calls or string-heavy work. Move the loop across the boundary, never just its body.
5. **Keep the plain version** as the reference. A test compares both on normal, empty, boundary and non-finite input, and stays in the suite. Compare floats with a tolerance, because reordering and fused operations change the last digits *(derived)*.
6. **Count the delivery cost:** one build per OS, architecture and runtime version, a CI job that runs the tests on each, and a fallback or a clear error where no binary exists.
7. **Validate sizes and indices at the boundary.** Bounds checks are often off inside, so input the code does not control becomes memory corruption instead of an exception (`security-gate`).

## Python

| Route | Fits | Cost |
|---|---|---|
| NumPy, Polars, existing native library | array and column work | temporaries (`memory-and-gc.md`) |
| Numba | numeric loops over NumPy arrays, no packaging wanted | compile on first call; a subset of Python; LLVM dependency |
| Cython | typed loops, wrapping C, a shipped library | build step, wheels |
| mypyc | existing fully annotated pure Python (docs claim 1.5-5x) | alpha status; wheels per Python version |
| pybind11 or nanobind | C++ exists or is the team's language | C++ toolchain, wheels |
| PyO3 with maturin | Rust exists, or memory safety matters | Rust toolchain, wheels |
| cffi, ctypes | calling an existing C library | no speed-up of your own code; signatures are unchecked |

- **CPython's JIT is not a plan yet:** off unless enabled with `PYTHON_JIT=1`, "not recommended for production" in 3.14, and 3.15 reports a 7-12% mean gain over its interpreter.
- **CH-PY-02** **Cython:**
  - Find the work with `cython -a`: yellow lines in the loop still talk to Python. Type the loop variables and use typed memoryviews (`double[::1]` for contiguous data; it rejects strided slices).
  - `boundscheck(False)` and `wraparound(False)` gained about a quarter in the official tutorial and turn a bad index into a crash or corrupted data. Keep the checks on in test builds and switch them off per proven kernel.
  - Since 3.0, `cdef` functions propagate exceptions by default. A `nogil` function without `noexcept` or an explicit error return re-acquires the GIL after every call, which removes the gain.
  - `cdivision(True)` gives C semantics: no `ZeroDivisionError`, and `%` follows the sign of the dividend *(derived)*.
- **Numba:**
  - `@jit` compiles without Python objects by default since 0.59 and raises on unsupported code. The first call for each argument type compiles, so warm it up before measuring or serving.
  - `cache=True` is not invalidated by edits to imported helpers, and globals are frozen at compile time. Pass changing values as arguments.
  - Integers wrap and array bounds are unchecked. Run the tests once with `NUMBA_BOUNDSCHECK=1` and once with `NUMBA_DISABLE_JIT=1`.
  - `fastmath=True` may remove NaN and infinity handling; select single flags (`{'reassoc', 'nsz'}`) instead.
  - In `prange`, writing the same element or slice from two iterations is an undetected race. Use a supported reduction or a buffer per thread.
- **Bindings:**
  - PyO3 renamed the GIL calls in 0.26: `Python::detach` (was `allow_threads`) and `Python::attach` (was `with_gil`). Release the GIL around long native work that touches no Python objects.
  - `ctypes` assumes every function returns a C `int`. Declare `restype` and `argtypes`, or 64-bit pointers are cut off.
  - A module not marked as safe for free-threaded Python switches the GIL back on when imported. Mark it only after reviewing its shared state (`concurrency`).
- **Shipping:** publish wheels for every supported platform and Python version (example: cibuildwheel); where none matches, pip tries to build from source and needs a compiler. `abi3` wheels serve several Python versions but do not load on free-threaded builds, which need their own wheels (`cp314t`); `abi3t` covers both from 3.15.

## JavaScript and TypeScript
- **Plain JS first:** typed arrays for numeric data, objects created with the same fields in the same order, and no holes in arrays. Profile with `node --cpu-prof` or the browser's performance panel.
- **WebAssembly:**
  - Pays for existing C, C++ or Rust libraries and for compute over large buffers. Loses when called per element or fed strings, which are encoded and copied each time.
  - A call that grows memory detaches every existing view (`byteLength` becomes 0). Recreate views after any call that can allocate, and reuse buffers sized for the peak.
  - `instantiateStreaming` needs the `application/wasm` content type. A Content Security Policy needs `'wasm-unsafe-eval'`, not the broader `'unsafe-eval'`.
  - SIMD and threads ship in all major browsers; 64-bit memory, relaxed SIMD and JS string builtins do not yet reach every target. Threads also need cross-origin isolation, so ship a single-threaded build and feature-detect.
  - The rustwasm organisation was archived in 2025, and its notice named no successor for wasm-pack; `wasm-bindgen` continues under its own organisation, so use its CLI for new work.
- **Node addons:**
  - Use Node-API (`node-addon-api`, or napi-rs for Rust). It is stable across Node versions; `node.h` and `v8.h` are not.
  - Ship prebuilt binaries as platform packages in `optionalDependencies`. npm 12 does not run dependency install scripts unless they are approved, so an addon that compiles on install stays unbuilt with only a warning *(derived)*.
  - Long native work runs off the main thread and touches no JS values there. The default pool has 4 threads shared with `fs`, DNS lookup, crypto and zlib (`concurrency` → `references/async-and-cancellation.md`).
  - `node:ffi` and `bun:ffi` are experimental.
- **Electron:** rebuild native modules for Electron's ABI after each upgrade (`@electron/rebuild`) and unpack `.node` files from the asar. External array buffers crash under V8's memory cage, so native code copies its result into a buffer V8 allocated.
- **Tauri:** Rust commands are the native path. A command without `async` runs on the main thread and freezes the window. Results travel as JSON; return `tauri::ipc::Response` or use a channel for large binary data.

## Rust
- **CH-RS-01** **Profile settings, one at a time and measured:** `lto = "thin"` or `"fat"` (the release default optimises only within a crate), `codegen-units = 1`, then another allocator. `panic = "abort"` disables `catch_unwind`, so it does not fit a server that survives a panicking request. Keep `debug = "line-tables-only"` for profiling.
- **`target-cpu=native` is for the machine that builds.** For shipped binaries choose a baseline the fleet has, or detect at run time: `is_x86_feature_detected!` guarding a `#[target_feature]` function (safe to declare since 1.86) that contains the whole loop, since it cannot inline into a caller without the feature.
- **SIMD:** let the compiler vectorise first. Iterators and `chunks_exact` avoid the bounds checks that block it *(derived)*. `std::simd` is nightly-only; stable code uses `std::arch`.
- **PGO:** `cargo-pgo` with a representative workload; gains of 10% or more are typical in the Performance Book. Retrain after code changes, since a mismatched profile can make the binary slower.
- **FFI:** a panic leaving an `extern "C"` function aborts the process since 1.81. Catch it at the boundary, or use `"C-unwind"` when unwinding must cross.
- **Benchmarks:** pass inputs and results through `std::hint::black_box`, or the work is optimised away.

## C and C++
- **CH-C-01** **Flags:** set `CMAKE_BUILD_TYPE` (`RelWithDebInfo` to profile). GCC 12 and later vectorise at `-O2` with a cautious cost model, so measure `-O3` rather than assume it. MSVC `/O2` targets SSE2 until `/arch:AVX2` is set.
- **`-march=native` has the same limit as in Rust.** Use a named baseline (`x86-64-v3` only when every target has it) or function multiversioning (`target_clones`; GNU toolchains on ELF platforms).
- **Ask the compiler why a loop is not vectorised:** GCC `-fopt-info-vec-missed`, Clang `-Rpass-missed=loop-vectorize` and `-Rpass-analysis=loop-vectorize`. Usual reasons: possible aliasing (`restrict`), floating-point sums that may not be reordered, calls and branches in the body.
- **Avoid `-ffast-math` and `-Ofast`.** They let the compiler drop NaN checks, and linking an executable with them flushes very small numbers to zero in the whole process, libraries included. Allow reordering only where needed, for example with `#pragma omp simd reduction`.
- **PGO:** the same rules as in Rust. In threaded programs GCC needs `-fprofile-update=atomic` for valid counters.
- **Layout often beats instructions** *(derived)*: contiguous arrays, separate arrays for fields that are read alone, and no allocation inside the loop.

## Kotlin: Android and JVM
- **CH-KT-01** **Before native code:**
  - Measure a release build with Macrobenchmark; it refuses debuggable targets. R8 full mode is the default since AGP 8: remove an old opt-out and use `proguard-android-optimize.txt`.
  - Ship a Baseline Profile. The Android docs state about 30% faster code execution from first launch; prove it by comparing `CompilationMode.None` with `Partial`.
  - Avoid boxing: `IntArray` or `androidx.collection` (`IntList`, `IntIntMap`) instead of `List<Int>`. Value classes box when they are nullable, generic or used through an interface.
- **JNI and the NDK:**
  - Pays for existing C or C++ code and long compute per call. Marshalling is the cost: pass one region (`Get/SetByteArrayRegion`) or a direct `ByteBuffer` per call.
  - `@CriticalNative` and `@FastNative` (public since Android 14) suit tiny, bounded methods; they block garbage collection while they run.
  - Delete local references in loops, check for a pending exception after each call into Java, detach attached threads, and cache classes in `JNI_OnLoad`, because `FindClass` on a native thread cannot see app classes. Keep names that native code looks up in the R8 rules.
  - **16 KB memory pages:** apps targeting API 35 or higher need native libraries that support them, and Google Play blocks updates without it from 1 February 2027. Use AGP 8.5.1+ and NDK r28+, and check third-party `.so` files with `zipalign -c -P 16 -v 4`.
- **Superseded:** RenderScript (use Vulkan or GLES compute, or plain C++) and NNAPI (use LiteRT).
- **Capacitor:** work on data already in JavaScript goes to a web worker or single-threaded WebAssembly; long jobs and bulk files go to a native plugin that receives a file path, since the bridge carries only JSON and base64. All plugin calls share one background thread (read from the Capacitor source, December 2026), so move long work to your own executor and resolve later.
- **JVM servers:** benchmark with JMH. The Vector API is still incubating. Use the Foreign Function and Memory API (final in JDK 22) for new native calls.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Compiled or WASM version no faster, or slower | count calls across the boundary per operation; profile both at production size | chatty boundary or string copies → move the loop across, batch into one buffer |
| Rust or C++ far slower than expected | build profile; `CMAKE_BUILD_TYPE` in `CMakeCache.txt` | unoptimised build → release build, then measure again |
| "Illegal instruction" on another machine | grep `march=native`, `target-cpu=native` | host-specific build → baseline level or runtime detection |
| Cython loop stays slow | `cython -a`, yellow lines inside the loop | untyped variables, or the GIL re-acquired after each call → types, memoryviews, `noexcept` |
| Wrong values or a crash after adding native code | rerun with bounds checks on (`boundscheck=True`, `NUMBA_BOUNDSCHECK=1`, ASan) | unchecked index or integer wrap → fix the index, validate at the boundary |
| First request or first call slow with Numba | time the first call against the second | compilation on first use → `cache=True`, warm-up at start |
| Numba result ignores an edited helper or global | delete the cache files and rerun | stale cache, frozen globals → clear the cache, pass values as arguments |
| Results change or NaN checks stop working after a flag change | grep `-Ofast`, `ffast-math`, `fastmath=True` | relaxed float rules → remove them, allow single flags |
| Install fails or compiles for some users | list published wheels or platform packages against the targets | missing binary → extend the build matrix |
| Native addon missing after `npm install` | `npm install-scripts ls` (npm 12) | install script not run → approve it, or ship prebuilt packages |
| WASM view empty after a call | `view.byteLength === 0` | memory grew → recreate the view |
| Electron crashes when native code returns a buffer | external ArrayBuffer in the addon | V8 memory cage → copy into a V8-allocated buffer |
| Tauri window freezes during a command | command declared without `async` | runs on the main thread → make it `async` |
| Play warns about 16 KB or rejects the upload | APK Analyzer alignment column; `zipalign -c -P 16 -v 4` | old NDK or plugin library → rebuild or update it |
| Every Capacitor plugin call waits behind one | thread dump, `CapacitorPlugins` thread | long work on the shared thread → own executor, resolve later |
| PGO build not faster | profile workload against production; profile age | unrepresentative or stale profile → retrain |

## Sources
Gorelick ch6, ch7 (decision order only; its tool details are out of date). Python: Cython docs (Cython 3 migration, NumPy tutorial, free threading), Numba docs (0.59 notes, caching, Python semantics, parallel), mypyc docs, What's New in Python 3.14 and 3.15, PyO3 migration guide, `ctypes` docs, PEP 803, cibuildwheel docs. JavaScript: MDN WebAssembly pages, WebAssembly feature table, Inside Rust blog (rustwasm sunset), Node-API and addons docs, npm 12 `install-scripts`, Electron native-module, asar and V8 memory cage pages, Tauri "Calling Rust". Rust: Cargo profiles, rustc PGO chapter, The Rust Performance Book, Rust Reference (`target_feature`), release notes 1.81 and 1.86. C and C++: GCC optimisation, x86, function multiversioning and GCC 12/13 release notes, LLVM "Auto-Vectorization", MSVC `/O` and `/arch`, CMake `CMAKE_BUILD_TYPE`. Android and JVM: JNI tips, 16 KB page sizes, Baseline Profiles, Macrobenchmark, R8, Kotlin arrays and inline classes, Capacitor `Bridge.java`. Points not stated there are *(derived)*.
