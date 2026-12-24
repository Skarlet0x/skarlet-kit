# Error handling: models, boundaries, classification

Which error mechanism to use per language, where to catch, what context to add, and the failure-hiding moves agent-written code makes. The decision ladder (define out, mask, aggregate, crash, surface) is in `design-principles.md` → "Define errors out of existence"; symptom rows for masked and untested errors are in `red-flags.md` C; Python idioms (`raise ... from`, narrow `except`) in `native-code-standards` → `python-idioms.md`; retries, timeouts and idempotency across services in `architecture-review` → `contracts-and-integration.md`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Decide per failure, before writing the handler
- **Classify by what the caller does next**, not by where the error came from: retry later (transient), fix the input (caller error), fix the code (bug, broken invariant), give up on this request (permanent dependency failure), crash the process (unrecoverable state). A new error type or code exists only if some caller branches on it (Contieri 22.2).
- **Expected outcomes are values, defects are exceptions or panics.** "User not found" on a lookup is part of the interface (return `None`/`Option`/a result variant); a null where the type says non-null is a bug and should fail loudly (Contieri 22.3; Anaya ch3).
- **Substitution (default, fallback) trades correctness for availability.** Acceptable for optional config and cosmetic data; wrong for data a decision rests on, because it turns an outage into plausible wrong output (Anaya ch3; Contieri 6.14). An error must stay distinguishable from a valid zero, empty list or `false`.
- **Retryable vs permanent** *(derived)*: retry only when the failure is transient (timeout, 429, 503, connection reset, lock or serialization conflict) and the operation is idempotent or carries an idempotency key; a timeout means unknown outcome. Never retry 4xx validation errors, auth failures, or bugs. Classify at the adapter that knows the transport, and carry the class (`retryable: bool`, `Retry-After`) upward instead of making callers parse messages.
- **Narrow the `try`** to the call that can fail; a wide block attributes an unexpected failure to the expected one (Contieri 22.8).

## Where to catch and translate
- **Catch where someone can act**: the adapter that can retry or reconnect, the request handler that can return a status, the UI that can show a message. Everywhere else, let it propagate (Anaya ch3 "right level of abstraction").
- **Translate at boundaries**: an adapter converts library errors (`psycopg.OperationalError`, `ECONNRESET`, `reqwest::Error`) into the module's own error types, so callers do not import the transport and the transport can change. Keep the original as the cause.
- **Wrap with context, not with a new story**: add what the code was doing and with which identifiers ("loading invoice 42 from ledger"), keep the cause chain, do not repeat the cause's text. Omit secrets and personal data from messages, which reach logs and traces.
- **One top-level handler per process or request**: logs the full chain with a correlation id, returns a generic message or a machine-readable error shape to the user, never a stack trace or SQL text (Contieri 22.7; Anaya ch3). Error shape for APIs: `architecture-review` → contracts.
- **Log once**, where it is handled. Log-and-rethrow at every layer produces N copies of one failure and hides the count.
- **Cleanup must not replace the primary error** (Contieri 22.4). Python chains a cleanup exception onto the original; JS `finally` that throws discards the original; C cleanup paths should record the first error and keep it.

## Per language

### Python
- Exceptions; custom hierarchy with one base per package. `raise New(...) from e` keeps `__cause__` (Anaya ch3); `raise ... from None` only when the cause would mislead.
- `e.add_note()` (3.11+) adds context without changing the type. `ExceptionGroup` and `except*` (3.11+) arrive from `asyncio.TaskGroup` and concurrent work: a plain `except ValueError` does not catch a group containing one.
- 3.14: `except A, B:` without parentheses is allowed when there is no `as` (PEP 758); `return`/`break`/`continue` exiting a `finally` now emits `SyntaxWarning` (PEP 765) because it silently discards the in-flight exception. Treat that warning as an error.
- `assert` is stripped by `-O`; never use it for input or permission checks (Anaya ch3).
- `contextlib.suppress(SpecificError)` states an intentional ignore; `__exit__` returning truthy swallows the exception (Anaya ch2).

### JavaScript and TypeScript
- Anything can be thrown; throw `Error` subclasses only (`@typescript-eslint/only-throw-error`). Under `strict`, `catch (e)` is `unknown` (`useUnknownInCatchVariables`): narrow with `instanceof` before reading fields.
- `new Error(msg, { cause })` (ES2022) carries the chain; log `err.cause` recursively or the root disappears.
- **Unhandled rejections crash Node** (default `--unhandled-rejections=throw` since Node 15). A floating promise is either a crash or, with a global handler that only logs, a silent failure. Gate: `@typescript-eslint/no-floating-promises` and `no-misused-promises`.
- `process.on('uncaughtException')` is for logging and exiting; state after an uncaught exception is undefined, so continuing serves from a half-updated process.
- `Promise.all` rejects on the first failure and leaves the rest running; `Promise.allSettled` when each result needs its own handling. `AggregateError` from `Promise.any`.
- Result-style unions (`{ ok: true, value } | { ok: false, error }`) suit expected outcomes at module boundaries; keep exceptions for defects. Do not mix both styles in one layer.

### Rust
- `Result<T, E>` for recoverable errors, `?` to propagate (converts through `From`). `panic!`, `unwrap`, `expect` for broken invariants only; `expect("why this cannot fail")` documents the invariant.
- Typed error enums for libraries (example: `thiserror`), so callers can match; an opaque error with context for applications (example: `anyhow` with `.context("loading config")`). A library returning an opaque error forces callers to parse strings.
- `#[must_use]` on `Result` warns when ignored; `let _ = fallible();` silences it and is the Rust form of an empty catch. Clippy gates: `unwrap_used`, `expect_used` (app code outside tests), `let_underscore_must_use`.
- A panic in a spawned thread or async task surfaces only through its `JoinHandle`; a dropped handle loses it *(derived)*. `catch_unwind` is not error handling.
- `fn main() -> Result<(), E>` exits 1 and prints `Debug`; a panic exits 101; `std::process::exit` skips destructors (see `architecture-review` → `process-lifecycle.md`).

### C
- Return codes plus `errno`, or an out-parameter and a status. Check every return, including `close`, `fclose`, `write` (short writes) and allocation; read `errno` immediately after the failing call, since the next call may overwrite it, and only when the call reported failure.
- One `goto cleanup` path releasing in reverse order; it is the standard idiom, not a smell (Contieri 18.3 is wrong for C). Ownership rules: `performance` → `memory-and-gc.md`.
- Mark fallible functions `[[nodiscard]]` (C23) or `__attribute__((warn_unused_result))` so ignored returns become warnings.
- C++ (pointer only): exceptions or `std::expected` (C++23); RAII instead of goto; `native-code-standards` → `cpp-idioms.md`.

### Kotlin (Android)
- No checked exceptions; the compiler will not remind anyone. Sealed result types for expected outcomes at module boundaries.
- **`runCatching` catches `Throwable`, including `CancellationException`**, so in a coroutine it swallows cancellation and the coroutine keeps running after its scope was cancelled. Same for `catch (e: Exception)` (it is an `IllegalStateException` subclass on the JVM). Rethrow `CancellationException` first, or use a suspend-aware helper that does *(derived from kotlinx.coroutines cancellation docs)*.
- Uncaught exceptions in `launch` go to the `CoroutineExceptionHandler` and cancel the parent unless under `supervisorScope`; in `async` they surface at `await()`.

## Errors in agent-written code
Agents optimise for a run that completes, so failure-hiding is the characteristic error smell (Osmani ch3 "demo-quality trap"; Contieri section 8 framing *(derived)*):
- **EH-01** Catch-all around a block that "made the error go away": `except Exception: pass/return None/continue`, empty `catch {}`, `.catch(() => {})`, `let _ =`, `runCatching { }.getOrNull()`.
- **EH-02** One bad item and a dead service treated alike in a loop: every error goes on the list of failed rows, so a run with the database down finishes "successfully" with nothing saved. Check the item before the call and skip only what the item itself caused; an error from the shared service (store, API, disk) stops the run, or stops it after a few in a row, and the caller sees a failure.
- Fallback values that mask bugs: `?? 0`, `or []`, `.unwrap_or_default()`, `getOrElse { emptyList() }` on data that must exist; a default `else`/`_ =>` branch doing something plausible for unseen cases (Contieri 13.4).
- Success reported after a failure: error logged, then a success toast or `200` (`red-flags.md` C "Success reported without work").
- Retry loops copied from examples: fixed count, no backoff or jitter, retrying non-transient errors, re-raising only the last error (Anaya ch5 teaching example).
- Error messages without the offending value or the expected range ("invalid input"); messages that include secrets.
- Untested error branches: the failing-path test is missing from the diff (Osmani ch3, ch8).

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Outage shows up as empty data or zero totals | grep catch bodies returning `[]`, `0`, `None`, `false`, `{}`; Ruff `BLE001`, `S110`, `SIM105` | fallback masks failure → propagate, or return an explicit failure variant |
| Only the wrapper error in logs, root cause missing | `raise X(...)` in `except` without `from`; `new Error(msg)` without `{ cause }`; `map_err` dropping the source | lost chain → wrap with cause/context |
| Same failure logged 3+ times per request | count log lines per correlation id | log-and-rethrow at each layer → log once at the handler |
| Node process exits on a rare path, or a task silently never finishes | `no-floating-promises`; grep `.then(` without `.catch`, un-awaited async calls | floating promise → await, or attach a handler that reports |
| Retries amplify an incident; duplicates after retry | read retry predicate and idempotency | retrying permanent errors or non-idempotent calls → classify at the adapter; idempotency key |
| Android coroutine keeps running after the screen closed | grep `runCatching` and `catch (e: Exception)` in `suspend` code | cancellation swallowed → rethrow `CancellationException` |
| Rust worker died, nothing logged | grep `spawn(` whose handle is dropped | panic lost in `JoinHandle` → join and report, or supervise |
| C function fails silently on full disk | grep unchecked `write`/`fclose`/`close` returns | short write or deferred error ignored → check and propagate |
| Test suite green, error path never run | coverage on `except`/`catch`/`Err` arms | untested branch → test that forces it, or delete it |
| New enum value handled as the default case | `switch-exhaustiveness-check`, `assert_never`, clippy `wildcard_enum_match_arm`, `-Wswitch-enum` | speculative default → exhaustive match (`type-driven-design.md`) |
| Python 3.14 `SyntaxWarning` about `finally` | warnings in build or test output | control flow exits `finally` and discards the exception → move the `return` out |

## Sources
Anaya ch2, ch3, ch5; Contieri 6.14, 13.4, 18.3, 22.1-22.8; Ousterhout ch10 (via `design-principles.md`); Osmani ch3, ch5, ch8. Docs: What's New in Python 3.11 and 3.14 (PEP 654, 678, 758, 765); MDN `Error.cause`; Node.js CLI docs `--unhandled-rejections`; TypeScript `useUnknownInCatchVariables`; The Rust Book ch9 and `std::result`; kotlinx.coroutines "Cancellation and timeouts" and "Coroutine exceptions handling"; C23 `[[nodiscard]]`. Classification and agent-code framing are *(derived)*.
