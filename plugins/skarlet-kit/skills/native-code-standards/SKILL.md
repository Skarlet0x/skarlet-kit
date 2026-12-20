---
name: native-code-standards
description: Writing and reviewing C++ and Python — correctness, resource safety, and clean idiomatic design. Use when writing or reviewing C++ or Python code, designing an API or class, refactoring for readability, dealing with memory management, ownership, RAII, undefined behavior, type hints or packaging, and when the user mentions CMake, pointers, segfaults, sanitizers, mypy, or asks how to make Python or C++ cleaner, more idiomatic, or better structured.
---

# Native Code Standards

For deployment checks see `ship-gate` (`references/domains/desktop-native.md`); compile speed is `build-performance`; hardware and syscalls are `systems-programming`. This is about the code.

Below are the rules that prevent defects. For **design and readability** — API shape, choosing the right construct, error strategy, naming, and the over-engineering that dominates both languages — read the matching reference:

- `references/python-idioms.md`
- `references/cpp-idioms.md`

Memory and garbage collection beyond C++ ownership (C, Python's collector, leaks, allocator fragmentation): `performance` → `references/memory-and-gc.md`. Build settings for speed, SIMD, Cython, Numba and bindings: `performance` → `references/compiled-hot-paths.md`.

Read one of those whenever the task is "make this cleaner" rather than "make this correct".

---

# C++

Follows the C++ Core Guidelines. The whole discipline reduces to: **make ownership visible in the type, and let the compiler and sanitizers find what review cannot.**

## Ownership and resources

- **RAII for everything.** Every resource — memory, file handle, socket, lock, GPU buffer — is owned by an object that releases it in its destructor. A manual cleanup path is a leak on the next early return or exception.
- Raw `new`/`delete` in application code is a finding. `std::make_unique` and `std::make_shared` express ownership; a raw pointer means "I observe this, I do not own it."
- **Rule of zero**: write no destructor, copy, or move operations. If you must write one, write all five — a class with a destructor and default copy is a double-free waiting for its first copy.
- `unique_ptr` by default. `shared_ptr` only when ownership is genuinely shared, because it costs atomics and hides lifetimes. A `shared_ptr` cycle is a leak.
- Pass by `const&` for large read-only parameters, by value for cheap ones, by `&` when mutating. A parameter that is a raw owning pointer is unclear by construction.

## Memory safety

This is where C++ bugs become security bugs:

- Bounds-check every buffer fed by a file, a network response, or user input. Prefer `std::span`, `.at()`, or range-for over pointer arithmetic.
- No `strcpy`, `sprintf`, `gets`, or unchecked `memcpy`. Sized alternatives, or a `std::string`.
- Never return a reference or pointer to a local. Watch for dangling references into a container that reallocates — `push_back` invalidates iterators and references.
- Signed/unsigned comparison and integer overflow are undefined behavior, and the optimizer is allowed to assume they never happen. That is how a bounds check silently disappears.
- Prefer standard algorithms over hand-written loops. `std::find`, `std::sort`, `std::transform` are correct; your loop index is where off-by-one lives.

## Build and verification

On for every build, because they find what review cannot:

```bash
-Wall -Wextra -Wpedantic -Werror
-fsanitize=address,undefined      # run the test suite under these
clang-tidy / cppcheck             # triage new findings
```

- `const` correctness throughout. `constexpr` where the value is compile-time.
- Enable the newest standard you can target, and prefer library facilities over hand-rolled ones.
- Run the suite under ASan and UBSan in CI, not just locally. A leak that never surfaces in testing surfaces on a user's machine.

## Concurrency

- Shared mutable state is guarded by a mutex, held via `std::lock_guard` or `scoped_lock` — never locked and unlocked by hand.
- A data race is undefined behavior, not a rare wrong answer. Use `std::atomic` for genuinely atomic values.
- Establish a lock ordering and document it. Deadlocks are an ordering bug.
- Prefer message passing or a task queue over shared memory where the design allows.
- Run the suite under ThreadSanitizer in a CI job separate from ASan (the two cannot share a build); Clang `-Wthread-safety` with `GUARDED_BY` checks lock discipline at compile time. Threads, async, the GIL and free-threaded Python in depth: `concurrency` skill.

---

# Python

## Types and contracts

- Type hints on every public function. Run `mypy` or `pyright` in CI — untested hints drift into fiction.
- `from __future__ import annotations` for forward references on Python 3.13 and older; 3.14 evaluates annotations lazily (PEP 649), so it is unnecessary there.
- Dataclasses or Pydantic models over dicts passed between functions. A dict is an undocumented, unvalidated, untyped record.
- Validate at the boundary with a schema; trust the types inside.

## The traps

- **Mutable default arguments.** `def f(items=[])` shares one list across every call, forever. Use `None` and create inside.
- Late binding in closures inside loops — capture with a default argument or `functools.partial`.
- Bare `except:` catches `KeyboardInterrupt` and `SystemExit`. Catch the specific exception; `except Exception` at worst.
- **`pickle` executes code by design.** Never load untrusted data with it. JSON or a validated schema instead.
- `subprocess` with an argument list, never `shell=True` with interpolated input.
- Mutating a list while iterating it skips elements silently.
- `is` compares identity, not equality — correct only for `None`, `True`, `False`.

## Structure and tooling

- `pathlib.Path` over `os.path` string surgery.
- Context managers for every resource. An unclosed file in a long-running process is a real leak.
- Generators for large sequences rather than materializing a list.
- `logging`, never `print`, in anything that is not a CLI.
- One `pyproject.toml`: dependencies, build config, `ruff`, `mypy`, `pytest` settings in one place.
- Ruff for lint and format. Pin the version so CI and local agree.
- Locked dependencies committed (`uv.lock`, `poetry.lock`, or hashed requirements).
- `src/` layout — see `repo-structure` for why this one has a correctness consequence.

## Performance, when it matters

- Profile before optimizing. `cProfile` and a flame graph; the bottleneck is rarely where it feels like it is.
- Vectorize with NumPy rather than looping over rows; a Python-level loop over a large array is typically two orders of magnitude slower.
- On the default (GIL) build, threads help I/O-bound work and native code that releases the GIL, not pure-Python CPU work. Check the build (`sys._is_gil_enabled()`) before choosing threads for CPU work; otherwise use processes or a native extension (`concurrency` → `references/per-language.md`).
- `__slots__` or dataclasses for objects created in large numbers.

---

## Review output

Group by severity. For C++, lead with memory safety and undefined behavior — those are security findings, not style. For Python, lead with the silent-wrongness traps (mutable defaults, bare except, unvalidated boundaries). Separate **"this is a defect"** from **"this is not idiomatic"**; conflating them gets the real findings dismissed.
