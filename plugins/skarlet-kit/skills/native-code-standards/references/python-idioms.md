# Clean Python

Readability and design, as distinct from the correctness traps in the main skill. The governing idea: **Python rewards writing less machinery, not more.** Most unclean Python is over-engineered rather than under-engineered — classes that should be functions, hierarchies that should be a dict, abstractions built for a second case that never arrived.

## Designing a function

- **Keyword-only arguments for anything optional**: `def render(doc, *, compact=False, dpi=300)`. Callers then read as documentation, and you can reorder parameters without breaking anyone.
- **No boolean trap.** `export(path, True, False)` is unreadable at the call site. Force keywords, or take an enum.
- Return one kind of thing. A function returning a value *or* `None` *or* raising forces every caller to handle three cases; usually one of them is wrong.
- Prefer returning a value over mutating an argument. A function that quietly modifies the list you passed is a bug generator.
- **Never a mutable default.** `None` and create inside — this is in the main skill because it is a defect, not a style point.
- Three or four positional parameters is the practical ceiling. Past that, the parameters are a thing: give it a dataclass.

## Choosing the right construct

Reach for the simplest that fits, in this order:

| Need | Use |
|---|---|
| A named bundle of data | `@dataclass` (`frozen=True` by default) |
| A small immutable record | `NamedTuple` |
| A fixed set of values | `enum.Enum` — never bare strings |
| Behaviour over data | a class |
| A single operation | a function |
| An interface for typing | `Protocol` |

- **A class with one method and no state is a function.** `class Validator: def validate(self, x)` should be `def validate(x)`.
- **A class whose `__init__` only stores arguments is a dataclass.**
- Do not use inheritance for code reuse. Inherit to say "is substitutable for"; compose to say "uses".
- `Protocol` over `ABC` for interfaces — structural typing means implementers do not need to import you.

## Errors

- **Raise specific exceptions**, defined in your own module, with a base class per package so callers can catch broadly if they want.
- Catch narrowly and near the thing that failed. `except Exception` at a boundary to log and re-raise is fine; anywhere else it hides bugs.
- Do not use exceptions for control flow across module boundaries, because callers then depend on which exception happens to escape.
- Add context when re-raising: `raise ParseError(f"rule {n}") from exc`. The `from` preserves the chain — dropping it discards the actual cause.
- Exception messages say what failed *and the value that caused it*. `"invalid width"` is half a message; `f"invalid width {w!r}, expected > 0"` is a whole one. Qualification: omit or mask the value when it may be a secret, credential or personal data, since messages reach logs and traces.
- Every error-handling branch is executed by a test or deleted; an untested handler is unverified code that only runs during an incident.
- **EAFP over LBYL**: try the operation and handle the failure, rather than checking preconditions that can change between check and use.

## Comprehensions and iteration

- A comprehension replaces a loop that builds a list. If it has two `for` clauses and a condition, it has stopped being clearer than the loop — write the loop.
- Never use a comprehension for side effects. That is a `for` statement.
- **Generators for anything large or streamed** — `yield` keeps memory flat and lets callers stop early.
- `enumerate`, `zip`, `itertools` instead of index arithmetic.
- `any`/`all` instead of a loop with a flag.
- Unpack rather than index: `name, size = entry` beats `entry[0], entry[1]`.

## Context managers

The most underused clean-Python tool. Any acquire/release pair is a context manager: files, locks, database transactions, temporary directories, a busy cursor, a suppressed signal, a timing block.

```python
@contextmanager
def busy_cursor(widget):
    widget.setCursor(Qt.WaitCursor)
    try:
        yield
    finally:
        widget.unsetCursor()
```

`try/finally` repeated in five places is a context manager you have not written yet.

## Typing

- Annotate every public function. Internal helpers where it helps.
- **Narrow types beat `Any`.** `Any` disables checking silently and spreads.
- `Sequence`/`Iterable`/`Mapping` for parameters, concrete types for returns — accept broadly, return precisely. `Iterable[str]` also accepts a bare `str`, which iterates characters; use `Sequence[str]` plus a runtime check, or `list[str]`, where a lone string is a likely mistake (Anaya ch1).
- `X | None` rather than `Optional[X]` on modern Python, and only where `None` is genuinely meaningful.
- Type aliases for anything repeated: `Millimetres = float` documents intent that a bare `float` does not.
- Run the checker in CI. Unenforced annotations drift into fiction.

## Module organisation

- **No work at import time.** A module that opens a file, reads config or connects to something on import is untestable and makes startup order matter. Define; do not execute.
- `__all__` on a package's public surface, so `from x import *` and the reader both know what is intended.
- A leading underscore means private. Honour it.
- Circular imports are a design signal, not a puzzle to solve with a deferred import — the two modules want to be one, or a third thing wants extracting.
- Group related functions in a module rather than scattering them into `utils`. Every `utils.py` becomes a junk drawer.

## Naming

- `snake_case` for functions and variables, `PascalCase` for classes, `UPPER_SNAKE` for constants.
- Names say what a thing *is*, not how it is stored. `users`, not `user_list` — the type is in the annotation.
- Booleans read as predicates: `is_valid`, `has_children`, `should_retry`.
- Functions with side effects are verbs; pure computations can be nouns.
- Short names are fine in short scopes. `for i, row in enumerate(rows)` needs no explanation; a module-level `d` does.
- Never shadow a builtin: `list`, `dict`, `id`, `type`, `input`, `filter`.

## Formatting and comments

- **Ruff** for lint and format, version-pinned so CI and local agree. Never argue about formatting.
- Comment policy (what to comment, `Prefix: claim` format, when to update or delete) is in `maintainability-review` → `references/comments.md`.
- Python formats: docstrings follow the project's existing style (Google or NumPy); public functions document parameters with units and bounds, what `None` means, what is raised, and side effects. Do not restate the signature.
- For implementation comments, rename instead of commenting; interface docstrings do say what the function does, because callers cannot see the body.

## Over-engineering, the dominant failure

- No factory, registry or plugin system until the second real case exists.
- No configuration option nobody asked for. Every one is a branch you must test forever.
- No inheritance hierarchy for two implementations — a function taking a parameter is usually enough.
- **The simplest thing that could work, until it demonstrably cannot.** A dict is a fine object. A function is a fine class. A module is a fine package.
