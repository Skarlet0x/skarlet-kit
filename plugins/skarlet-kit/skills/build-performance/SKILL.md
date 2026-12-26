---
name: build-performance
description: 'Making compilation and builds fast (C++, Rust, TypeScript). Use when a build, compile or link is slow, incremental builds rebuild too much, or when tuning CMake, Ninja, cargo or tsc.'
---

# Build Performance

Past about ten seconds you stop rebuilding to check things, so build speed is a correctness tool. Measure before changing anything; the cost is rarely where it feels.

## Measure first

Time three builds: **clean** (total work), **incremental after one source file** (per-file cost), **incremental after one common header** (the dependency graph). Each points to a different fix.

- Clang: `-ftime-trace` (names the headers and template instantiations that cost). GCC: `-ftime-report`. MSVC: `/Bt+ /d2cgsummary`, `/d1reportTime`.
- Ninja: sort `.ninja_log` by duration; the top twenty targets are the problem.
- Rust: `cargo build --timings`. TypeScript: `tsc --extendedDiagnostics`, `--generateTrace`.

## C++, in the usual order of cost

1. **Headers.** Forward declare in headers, include in sources. Keep `<iostream>`, `<regex>`, `<format>` out of widely used headers (each can cost hundreds of milliseconds per TU). Use include-what-you-use; pimpl where private members drag in heavy types.
2. **Templates.** `extern template` for common instantiations; concepts rather than SFINAE.
3. **Linking**, often the largest serial step.
   - Fast linker: `mold` (Linux) or `lld`.
   - Split debug info (`-gsplit-dwarf`, `-Wl,--gdb-index`); `-g1` or `-gline-tables-only` is usually enough in debug builds.
   - Link dynamically in development. LTO is for release builds only.
4. **Caching.** `ccache` or `sccache` (also caches Rust), shared with CI.
5. **Build system.**
   - Ninja over Make (`-G Ninja`). Keep `-j` at core count; link steps can need gigabytes each.
   - Look for a generated header everything depends on; it serializes the build.
   - Unity builds speed up clean builds but slow incremental ones and hide missing includes: CI at most. Precompiled headers only for a stable set of system headers. Fix includes before either, since both mask the problem.
   - C++20 modules only after checking toolchain and dependency support.

## Rust

- Split a large crate into a workspace: the crate is the unit of parallelism and of recompilation.
- Dev profile: `debug = false` or `1`, higher `codegen-units` (`1` in release), Cranelift backend where available.
- Audit heavy proc-macro dependencies; they compile, then run at build time.
- `cargo check` while iterating.

## TypeScript and JavaScript

- Separate typechecking from transpiling: bundle with `esbuild` or `swc` (`isolatedModules` on) and run `tsc --noEmit` in parallel. Usually the largest win.
- Project references with `composite: true`, plus `--incremental`; `skipLibCheck: true`.
- A few deep conditional or recursive types can dominate check time; `--generateTrace` finds them.

## CI

- Cache the compiler cache as well as dependencies, keyed on toolchain plus lockfile hash.
- Cancel superseded runs (`concurrency` with `cancel-in-progress`).
- Run independent targets in parallel, longest first; build once and pass the artifact on. PR runs stay under ten minutes (`ci-cd`).

## Keeping it fast

- Track clean and incremental times across releases and treat a regression as a finding.
- Weigh a dependency's build cost before adding it; a heavy header-only library taxes every build (`dependency-management`).
- Report the three build times, the top targets and the dominant cost (parsing, instantiation, codegen, linking), before and after the fix.
