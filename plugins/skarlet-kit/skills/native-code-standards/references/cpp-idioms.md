# Clean C++

Design and readability, as distinct from the safety rules in the main skill. The governing idea: **make the type system carry the invariants**, so wrong code fails to compile rather than failing at a customer.

## Interface design

An interface is a promise. Design it so the wrong call is impossible, not merely documented.

- **Strong types over primitives.** `Millimetres`, `SheetId`, `Celsius` — a function taking `(double, double, double)` will eventually be called with the arguments transposed, and nothing will notice. A one-line wrapper struct removes that class of bug permanently.
- **Make invalid states unrepresentable.** A `std::variant` beats a struct with four optional members and a comment explaining which combinations are legal.
- Take parameters that say what you need: `std::span<const T>` rather than pointer-plus-length, `std::string_view` for a non-owning string.
- **Return values, not output parameters.** Return a struct or a tuple; structured bindings make it read well at the call site. An output parameter is invisible at the call site — the reader cannot tell it is modified.
- `[[nodiscard]]` on anything whose result must not be ignored, especially error types and factory functions.
- `explicit` on single-argument constructors, so no implicit conversion happens behind your back.

## Const correctness

- `const` by default on locals, parameters, and member functions. It documents intent and enables optimization, and the compiler enforces it for free.
- A member function that does not modify state is `const`. Anything else is a lie the reader has to verify by hand.
- `constexpr` where the value can be computed at compile time.
- Prefer `const&` for large read-only parameters, by value for cheap ones (and for sink parameters you will move from).

## Value semantics first

- **Rule of zero.** Write no destructor, copy, or move operations. Compose from types that manage themselves, and the compiler generates everything correctly.
- Prefer values to pointers. A `std::vector<Shape>` beats `std::vector<Shape*>` — no lifetime question, better locality, no null.
- Use a pointer only to express optional-and-non-owning, or genuine polymorphism.
- `std::optional` for "might not have a value". It is self-documenting where a null pointer or a sentinel `-1` is not.

## Errors

Pick one strategy per layer and stay consistent — mixed conventions are where errors get dropped.

- **Exceptions** for genuinely exceptional conditions, where most callers cannot handle it and want it to propagate.
- **`std::expected` / an error-code return** for expected failures: parsing, I/O, validation. Mark it `[[nodiscard]]` so it cannot be silently ignored — an ignored error code is strictly worse than an exception.
- Throw by value, catch by `const&`.
- Never let an exception escape a destructor.
- Error types carry the context needed to act: what failed, which input, what was expected.
- Do not use exceptions for ordinary control flow; they are slow on the throw path and obscure the logic.

## Composition over inheritance

- Inherit to express substitutability, not to reuse code. Reuse by containing a member or calling a free function.
- A base class with data members and non-virtual functions is usually a member waiting to be extracted.
- If a class has virtual functions, its destructor is `virtual` (or the class is `final`).
- `override` on every override; `final` where further derivation would be wrong.
- Prefer a template or `std::function` parameter to a one-implementation abstract base. An interface with a single implementor is indirection with no benefit.

## Functions and algorithms

- **Standard algorithms over hand-written loops.** `std::find`, `std::any_of`, `std::transform`, and the ranges versions say what you mean; your loop index is where off-by-one lives.
- **Free functions over member functions** where they do not need private access — it narrows the class's surface and improves encapsulation.
- Prefer short functions with a clear name, but do not extract a two-line function called once purely to reduce line count. Extraction that forces the reader to jump elsewhere makes things worse.
- No output-parameter-plus-bool. Return `std::optional` or `std::expected`.

## Headers

Header hygiene is simultaneously readability and build speed (see `build-performance`):

- Public headers declare; implementation lives in sources. A header is a promise to keep something stable.
- **Forward declare in headers, include in sources.**
- Never `using namespace` at namespace scope in a header — it leaks into every consumer.
- Include what you use; do not rely on a transitive include.
- Include guards or `#pragma once`, consistently.
- Namespace your library, and nest the public include directory to match, so `#include <project/widget.hpp>` cannot collide.

## `auto` and readability

- `auto` when the type is obvious from the right-hand side, or unutterable (lambdas, iterators): `auto it = map.find(k)`.
- Spell the type when it carries information the reader needs: `Millimetres width = compute();`.
- `auto&` and `const auto&` in range-for to avoid silent copies — `for (auto x : big_things)` copies every element.
- Structured bindings for pairs and small structs: `for (const auto& [name, value] : settings)`.

## Naming

- Consistent convention, applied everywhere; which one matters far less than consistency.
- Types are nouns, functions are verbs, predicates read as questions: `is_valid`, `has_section`.
- Avoid abbreviations except the universal ones. `idx` is fine; `mgr_cfg_tmp` is not.
- Do not encode types in names — no Hungarian notation; the type is right there.
- Members distinguishable from locals by a consistent convention (`m_`, trailing `_`, or `this->`).

## Things to avoid

- **Macros**, except include guards and genuinely unavoidable conditional compilation. They ignore scope and type, and they break every tool.
- **Singletons.** Global mutable state with extra steps; pass the dependency.
- **Getters and setters for every member.** If every field has both, the class has no behaviour — make it a struct and be honest.
- **`new`/`delete` in application code.** See the main skill.
- **Premature templates.** Write the concrete version; generalize when a second real case arrives. Templates cost compile time, error-message quality, and readability.
- `#ifdef` scattered through application logic — isolate platform differences behind one thin layer.

## Comments and documentation

- Comment policy (what to comment, `Prefix: claim` format, when to update or delete) is in `maintainability-review` → `references/comments.md`.
- C++ formats: Doxygen (`///` or `/** */`) on public headers, stating preconditions, ownership, lifetime, thread-safety, units and error behaviour, which cannot be read off the signature.
- For implementation comments, rename instead of commenting and explain why, not what; interface docs do say what the function does.
- `assert` for internal invariants; validate genuine input at the boundary and return an error.

## Formatting and tooling

- `clang-format` with a committed config, applied automatically. Never a review topic — see `ci-cd` on formatting as a transformation rather than a gate.
- `clang-tidy` with the readability, modernize and bugprone checks; triage new findings rather than accumulating them.
- Warnings on and treated seriously (`-Wall -Wextra`); a new warning in a diff is a finding.
