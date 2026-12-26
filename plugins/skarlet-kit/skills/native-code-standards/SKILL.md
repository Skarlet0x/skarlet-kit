---
name: native-code-standards
description: 'Writing and reviewing C++ and Python. Use for ownership, RAII, undefined behavior, segfaults, sanitizers, type hints, mypy, packaging, or making C++ or Python code safer and more idiomatic.'
---

# Native Code Standards

Defect-preventing rules for C++ and Python. For "make this cleaner" (API shape, constructs, error strategy, naming, over-engineering) read `references/python-idioms.md` or `references/cpp-idioms.md`.

Elsewhere: deployment checks `ship-gate` (`references/domains/desktop-native.md`); compile speed `build-performance`; hardware and syscalls `systems-programming`; memory and GC beyond C++ ownership `performance` → `references/memory-and-gc.md`; build settings for speed, SIMD, Cython, Numba and bindings `performance` → `references/compiled-hot-paths.md`; threads, async and the GIL `concurrency` → `references/per-language.md`.

# C++

Make ownership visible in the type, and let the compiler and sanitizers find what review cannot.

## Ownership and memory safety
- RAII for every resource: memory, file, socket, lock, GPU buffer. Raw `new`/`delete` in application code is a finding; a raw pointer means "observes, does not own".
- Rule of zero; if you must write one of the five, write all five, because a destructor with default copy is a double free.
- `unique_ptr` by default; `shared_ptr` only for genuinely shared ownership (it costs atomics, and a cycle leaks).
- Bounds-check every buffer fed by a file, network response or user input: `std::span`, `.at()`, range-for or a standard algorithm over pointer arithmetic. No `strcpy`, `sprintf`, `gets` or unchecked `memcpy`.
- `push_back` invalidates iterators and references into the container; never return a reference to a local.
- Signed overflow is undefined behavior and the optimizer assumes it never happens, which is how a bounds check silently disappears.

## Build and verification
On for every build, with the test suite run under the sanitizers in CI, not just locally:

```bash
-Wall -Wextra -Wpedantic -Werror
-fsanitize=address,undefined
clang-tidy / cppcheck             # triage new findings
```

ThreadSanitizer runs in a separate CI job, because it cannot share a build with ASan. Clang `-Wthread-safety` with `GUARDED_BY` checks lock discipline at compile time.

## Concurrency
- A data race is undefined behavior, not a rare wrong answer: `std::atomic` or a mutex held by `lock_guard`/`scoped_lock`, with a documented lock order. Prefer a task queue over shared memory.

# Python

## Types and contracts
- Type hints on every public function, checked by `mypy` or `pyright` in CI; unchecked hints drift into fiction.
- `from __future__ import annotations` for forward references on 3.13 and older only; 3.14 evaluates annotations lazily (PEP 649).
- Dataclasses or Pydantic models over dicts passed between functions. Validate at the boundary with a schema; trust the types inside.

## The traps
- Mutable default arguments share one object across every call; use `None` and create inside.
- Closures in loops bind late; capture with a default argument or `functools.partial`.
- Bare `except:` catches `KeyboardInterrupt` and `SystemExit`. Catch the specific exception; `except Exception` at worst.
- `pickle` executes code by design; never load untrusted data with it.
- `subprocess` with an argument list, never `shell=True` with interpolated input.
- Mutating a list while iterating it skips elements silently.
- `is` only for `None`, `True`, `False`.

## Structure and tooling
- Context managers for every resource; generators for large sequences; `pathlib.Path`; `logging`, not `print`, outside a CLI.
- One `pyproject.toml` for dependencies, build, `ruff`, `mypy` and `pytest`; Ruff pinned so CI and local agree; lockfile committed (`uv.lock`, `poetry.lock` or hashed requirements).
- `src/` layout, which has a correctness consequence (`repo-structure`).

## Performance, when it matters
- Profile first. Vectorize with NumPy: a Python-level loop over a large array is typically two orders of magnitude slower. `__slots__` for objects created in large numbers.
- On the default (GIL) build, threads help I/O and native code that releases the GIL, not pure-Python CPU work. Check `sys._is_gil_enabled()` before choosing threads for CPU work; otherwise processes or a native extension.

## Review output
By severity: C++ leads with memory safety and undefined behavior (security findings, not style), Python with silent wrongness (mutable defaults, bare except, unvalidated boundaries). Separate "this is a defect" from "this is not idiomatic".
