---
name: build-performance
description: Making compilation and builds fast — C++, Rust, TypeScript and native toolchains. Use when a build or compile is slow, when setting up or tuning CMake/Ninja/cargo/tsc, when incremental builds rebuild too much, when link times dominate, or when the user asks how to speed up compiling, builds, or CI build times.
---

# Build Performance

Compile time is the length of your feedback loop, and the feedback loop determines how you work. Past roughly ten seconds you stop rebuilding to check things; past a minute you start batching changes and debugging by inference instead of by observation. **Build speed is a correctness tool, not a comfort.**

As with runtime performance: **measure before changing anything.** Build-time intuition is worse than runtime intuition, because the cost is spread across hundreds of translation units and is almost never where it feels.

## Measure first

- **C++/Clang: `-ftime-trace`** emits a per-file JSON trace you can open in a flame-graph viewer. It shows which headers and which template instantiations actually cost — usually a surprise.
- GCC: `-ftime-report`. MSVC: `/Bt+ /d2cgsummary`, and `/d1reportTime` for template costs.
- **Ninja: `.ninja_log`** holds the duration of every edge. Sort it; the top twenty targets are the whole problem.
- Time a **clean** build and an **incremental** build after touching one `.cpp`, then after touching one common header. Those three numbers diagnose different diseases: clean-build time is total work, one-file incremental is per-TU cost, common-header incremental is your dependency graph.
- Rust: `cargo build --timings` produces an HTML report of per-crate time and parallelism.
- TypeScript: `tsc --extendedDiagnostics` and `--generateTrace`.

## C++ — where the time actually goes

Usually in this order:

### 1. Headers you did not need
Every `#include` in a header is paid by every translation unit that includes it, transitively. One heavy header included widely can dominate a whole build.

- **Forward declare in headers; include in sources.** A pointer or reference needs only a declaration.
- Do not include `<iostream>`, `<regex>`, `<format>` or similar in a widely-used header — some of these cost hundreds of milliseconds each, per TU.
- Use include-what-you-use to find both the unnecessary includes and the ones you rely on transitively.
- The **pimpl idiom** for a class whose private members drag in heavy types: the header stops depending on them entirely, at the cost of one indirection.
- Prefer `<iosfwd>`-style forward-declaration headers where a library provides them.

### 2. Templates
- Templates are re-instantiated in every TU that uses them. `extern template` declares the instantiation once and defines it in a single source file.
- Deeply recursive metaprogramming is quadratic in ways that do not show up until the codebase is large. `-ftime-trace` names the offenders.
- Constrain generic code with concepts rather than SFINAE — it is faster to compile and vastly better to read.

### 3. Linking
Often the single largest serial step, and the one people forget:

- **Use a fast linker: `mold` (Linux), `lld` (cross-platform).** Often several times faster than `ld` for one flag.
- **Split debug info** (`-gsplit-dwarf`, `-Wl,--gdb-index`) so the linker is not copying gigabytes of DWARF.
- Debug builds: `-g1` or `-gline-tables-only` is usually enough for a stack trace and much cheaper than `-g3`.
- Prefer dynamic linking during development; static-link for release.
- LTO is a release-build feature. Never enable it for local iteration.

### 4. Not caching
- **`ccache` / `sccache`.** A cache hit is close to free, and it turns branch switching and clean rebuilds from minutes into seconds. Share it in CI, keyed properly.
- `sccache` also caches Rust.

### 5. The build system itself
- **Ninja over Make.** Faster dependency checking and better parallelism; CMake generates it with `-G Ninja`.
- Keep `-j` at core count; oversubscribing thrashes memory, and a linker step can need gigabytes.
- **Unity builds** (batching several `.cpp` into one TU) can cut clean builds dramatically — but they make incremental builds worse and hide missing includes. Good for CI, usually wrong for local iteration.
- **Precompiled headers** for a stable set of big system headers. Worthless if the PCH contents change often.
- Check for accidental dependency edges: a generated header everything depends on serializes the build.
- C++20 modules genuinely help when your toolchain and dependencies support them — check that before committing to a migration.

## Rust

- `cargo build --timings` first.
- **Split a large crate into a workspace.** The crate is the unit of parallelism *and* of recompilation; one enormous crate rebuilds entirely for a one-line change.
- Keep `debug = false` or `debug = 1` in the dev profile; full debug info is a large share of dev build time.
- `codegen-units` higher in dev for parallelism, `1` in release for speed of the output.
- The Cranelift backend for dev builds where it is available.
- Audit heavy proc-macro dependencies — they compile and then run at build time.
- `cargo check` while iterating; it skips codegen entirely.

## TypeScript and JavaScript

- **Project references** with `composite: true` so `tsc` rebuilds only what changed, plus `--incremental`.
- **Separate typechecking from transpiling.** Bundle with `esbuild`/`swc` (very fast, no typecheck) and run `tsc --noEmit` in parallel. This is usually the single biggest win available.
- `isolatedModules` keeps files independently transpilable.
- `skipLibCheck: true` — checking every `.d.ts` in `node_modules` is rarely worth its cost.
- Watch for a handful of pathological types: deep conditional and recursive types can dominate check time. `--generateTrace` finds them.

## CI

- **Cache the compiler cache**, not just dependencies — keyed on toolchain plus a hash of the lockfile.
- Cache `~/.cargo`, `node_modules`, and the build directory where the tool supports reuse.
- Cancel superseded runs (`concurrency` with `cancel-in-progress`); five pushes should not run five full builds.
- Split independent targets into parallel jobs; run the longest first.
- Build once and pass the artifact between jobs rather than rebuilding per job.
- A warm cache is the difference between a 2-minute and a 20-minute pipeline — see `ci-cd` on keeping PR runs under ten minutes.

## Keeping it fast

Build times regress the way performance does: gradually, through changes each of which is individually fine.

- Track clean and incremental build time over releases, and treat a regression as a real finding.
- When adding a dependency, consider its build cost, not only its runtime cost — a header-only library that pulls in half of Boost is a permanent tax on every build (see `dependency-management`).
- Fix the dependency graph before reaching for unity builds or precompiled headers. Those mask the problem; include discipline removes it.

## Review output

Report: clean-build time, one-file incremental time, common-header incremental time, the top targets by duration, and the dominant cost (parsing, instantiation, codegen, or linking). Then the fix and the measured result — a build change without before-and-after numbers is a guess.
