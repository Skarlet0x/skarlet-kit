# Type-driven design: making wrong states hard to write

Use the type system to carry rules that would otherwise live in scattered checks and comments. The payoff is in review and refactoring: a rule the compiler or checker enforces cannot drift, while a rule repeated in five `if` statements will differ in the sixth. The `red-flags.md` B rows ("Raw primitives", "Generic return / tuple soup") detect the symptoms; this file is the design side.

## Decisions
- **Make illegal states unrepresentable.** A record with `status`, `paid_at: optional`, `refund_id: optional` allows "refunded but never paid". A tagged union with one variant per state, each carrying only its own fields, removes that state instead of checking for it. Default for any entity with a lifecycle: one variant per state, transitions as functions from one variant to the next *(derived)*.
- **Parse, don't validate, at the boundary.** Turn untrusted input (HTTP body, file, env, queue message, LLM output) into a domain type once, at the edge, with a function that returns the type or an error. Inside, functions take the parsed type and do not re-check. A `validate(x) -> bool` followed by using `x` as before throws the proof away *(derived; matches the global "validate at boundaries" rule)*.
- **Construction yields a valid object** (Contieri 3.7): required fields in the constructor, no empty-object-then-setters for essential state (Contieri 3.3); validation in the constructor or a factory, never in each caller.
- **Wrap primitives that carry rules or identity** (Contieri 4.1, 4.2, 4.7): ids of different entities, money, email, port, percentage, units. Two `string` parameters of different meaning can be swapped silently; two distinct types cannot. Hidden units are the same bug (Contieri 17.1): `timeout_ms` is the floor, a quantity or duration type is better.
- **Sum types instead of flag combinations and type-checking branches**: n booleans give 2^n states, most invalid (Contieri 10.2); `isinstance`/`typeof`/`instanceof` chains on domain objects mean a discriminated union is missing (Contieri 24.1).
- **Exhaustive matching is the gate that makes sum types pay**: adding a variant must break the build at every place that handles the type. A `default`/`else`/`_` branch that does something plausible defeats it (Contieri 13.4); keep a default only when it raises, and prefer no default on your own enums.
- **Absence is its own type** (Contieri 15.0, 15.5): `Option`/`T | None`/`T | undefined` for "may be absent", an error for "failed", a domain value for "not applicable". Sentinels of the same type (`-1`, `0`, `""`, epoch date, `NaN`, `0,0` coordinates) are nulls the checker cannot see.
- **Immutability by default for values**: frozen dataclass, `readonly`, Rust non-`mut`. TS `readonly`, `as const` and `Object.freeze` are compile-time or shallow (Contieri 5.4, 5.6; `performance` → `memory-and-gc.md`).
- **Do not over-type**: a newtype per `int` in a 40-line script, or phantom-type machinery for one call site, adds ceremony without catching anything. Type the values that cross module boundaries or that have been confused before *(derived)*.

## Per language

### TypeScript
- Discriminated unions with a literal `kind`; exhaustiveness via `switch` plus a `never` assignment in the default (`const _x: never = v`) or `satisfies never`, and the lint rule `@typescript-eslint/switch-exhaustiveness-check`.
- Branded types for ids and validated strings: `type UserId = string & { readonly __brand: "UserId" }`, created only by a parse function. Brands are erased at runtime, so the parse function is the only enforcement.
- Boundary parsing with a schema library (examples: zod, valibot) that infers the static type from the schema, so the type and the runtime check cannot diverge. `JSON.parse(x) as Foo` is an unchecked cast, not parsing.
- Escape hatches to flag in review: `as` casts on external data, `any`, the non-null `!`, `@ts-ignore`/`@ts-expect-error` without a reason, `?.` on values the types call non-null (the type or the data is wrong; Contieri 15.2).
- `??` for defaults, not `||`, which overwrites valid `0`, `""` and `false` (Contieri 24.2).

### Python
- `@dataclass(frozen=True, slots=True)` with `__post_init__` validation for value objects; `typing.NewType` for zero-cost distinct ids (checker-only); `enum.Enum` or `Literal[...]` for closed sets.
- Sum types: a union of frozen dataclasses, matched with `match`/`case` on the class; close the match with `case _: assert_never(x)` (`typing.assert_never`, 3.11+) so the checker reports a missed variant. Narrowing helpers: `TypeIs` (3.13+) over `TypeGuard` when narrowing both branches.
- 3.12+ `type Alias = ...` (PEP 695) for aliases and generics; 3.14 evaluates annotations lazily (PEP 649), so quoted forward references are unnecessary there.
- Boundary parsing with a schema library (example: pydantic) for I/O; plain dataclasses inside. A `dict[str, Any]` passed between functions is an unvalidated record (Contieri 4.3).
- `if not x` conflates `None`, `0`, `""` and `[]`; test `is None` when absence is the question (Contieri 24.2). Annotation width matters: `Iterable[str]` also accepts a bare `str` (Anaya ch1).

### Rust
- Enums with data are the default sum type; `match` is exhaustive by construction. Avoid `_ =>` on your own enums; on foreign `#[non_exhaustive]` enums a wildcard is required, so keep it raising or logging. Clippy: `wildcard_enum_match_arm`, `match_wildcard_for_single_variants`.
- Newtypes as tuple structs with a private field and a fallible constructor (`TryFrom`, `FromStr`); typestate (a generic marker per state) for builders and protocols where calling methods in the wrong order must not compile.
- `Option` and `Result` replace null and sentinels; `.unwrap_or_default()` on data that must exist is a masked error (`error-handling.md`).
- `f32`/`f64` are neither `Eq` nor `Ord` nor `Hash`; wrap them (e.g. an ordered-float type) or use `total_cmp` when sorting or keying (Contieri 13.6).

### Kotlin
- `sealed interface` hierarchies with `when` as an expression are exhaustive; adding a subtype breaks compilation where `when` has no `else`. Avoid `else ->` on sealed types.
- `@JvmInline value class UserId(val raw: String)` for zero-cost ids, with validation in `init`.
- Platform types from Java APIs (`String!`) bypass null safety; annotate or check at the Java boundary.

### C
- Distinct one-field structs, not `typedef int user_id` (a typedef is an alias, not a type); opaque structs behind a header for invariants; constructor functions returning a status.
- Tagged unions with an `enum` tag and `switch` without `default`, compiled with `-Wswitch-enum` (plain `-Wswitch` stays quiet when a `default` exists) (Contieri 13.4 *(derived flag detail)*).

## Strictness flags are a gate
Types catch nothing a checker does not run. Set them in the repo config, run them in CI with the same version as locally, and treat a loosened setting as a weakened test.
- **TypeScript:** `"strict": true` plus `noUncheckedIndexedAccess` (indexing an array or record yields `T | undefined`; not included in `strict`), `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`. typescript-eslint type-aware rules for `no-floating-promises`, `switch-exhaustiveness-check`, `no-unsafe-*`.
- **Python:** mypy `strict = true` (also enable `warn_unreachable`, which `strict` does not include, and `enable_error_code = ["ignore-without-code", "truthy-bool", "possibly-undefined"]`), or pyright `typeCheckingMode = "strict"`. Per-module overrides for untyped third-party packages, never a global `ignore_missing_imports` (Anaya ch1 *(derived correction)*). `# type: ignore[code]` with `warn_unused_ignores`.
- **Rust:** `cargo clippy -- -D warnings` in CI (not `#![deny(warnings)]` in library source, which breaks on new compiler lints).
- **Kotlin:** `allWarningsAsErrors` in CI; `-Xjsr305=strict` where Java nullability annotations exist.
- **C:** `-Wall -Wextra -Wconversion -Wswitch-enum -Werror` in CI (`native-code-standards` for C++).
- **Agent-written code** reaches for the escape hatch when a type error blocks a run: `any`, `as`, `!`, `# type: ignore`, `cast(...)`, `unwrap()`. Each new one in a diff needs a stated reason, or it is a suppression and not a fix *(derived; global "suppressions are not fixes" rule)*.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Same regex, length or range check in 2+ modules | grep the literal | missing domain type → one parse function and a type (Contieri 4.7) |
| Two ids swapped at a call site; unit mix-up | functions with 2+ parameters of one primitive type | raw primitives → newtype/branded/value class, unit in the type |
| Record with several optional fields whose combinations matter | fields like `paid_at`, `refund_id`, `error` all optional, plus `status` | product type for a sum → one variant per state |
| New variant silently handled by a default branch | `default:`/`else ->`/`_ =>`/`case _:` on own types | non-exhaustive match → remove default, `never`/`assert_never` |
| `== -1`, `== 0`, `""`, `1970-01-01` used as "missing" | grep sentinel comparisons | sentinel null → `Option`/union with explicit absence |
| `JSON.parse(...) as T`, `cast(T, data)`, `serde_json::from_value` without a schema type | grep casts on external data | validation skipped → parse at the boundary into the type |
| Type errors fixed by `any`/`as`/`!`/`type: ignore` in the diff | diff grep for escape hatches | suppressed check → fix the type or the data |
| Array index result used without a check passes the checker | `noUncheckedIndexedAccess` off | indexing typed as always present → enable the flag |
| `if not count:` treats 0 as missing | grep truthiness on numeric or optional values | truthiness conflation → `is None`, `=== undefined`, `??` |
| `strict` off, or global ignore for missing imports | read `tsconfig.json`, `pyproject.toml` | weakened gate → restore, per-module overrides |

## Sources
Contieri 3.3, 3.7, 4.1-4.9, 5.4, 5.6, 10.2, 13.4, 13.6, 15.0-15.5, 17.1, 24.1, 24.2; Anaya ch1, ch2. Docs: TypeScript handbook (narrowing, discriminated unions) and TSConfig reference (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`); typescript-eslint rule pages; Python `typing` docs (`assert_never`, `NewType`, `TypeIs`), PEP 634, 649, 695, 742; mypy configuration docs; The Rust Book ch6, ch19; Kotlin docs (sealed classes, inline value classes). "Parse, don't validate" and the state-variant default are *(derived)*.
