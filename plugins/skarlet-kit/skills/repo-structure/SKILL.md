---
name: repo-structure
description: Canonical folder and repository layouts per stack — web, backend, data, ML, LLM apps, Python packages, and C++ projects. Use when starting a new project, scaffolding a repo, deciding where a file belongs, reorganizing a codebase that has grown messy, or when the user asks how to structure a project, where to put something, or what the standard layout is.
---

# Repo Structure

Layout is a cheap decision that gets expensive to change. Three rules generalize across every stack below.

**1. Group by feature, not by file type.** `components/`, `hooks/`, `utils/`, `types/` works until about twenty files, then every change touches four directories and nothing tells you what the app does. Directories should name the domain, not the language construct.

**2. Dependencies point inward.** Business logic never imports the framework, the ORM, or the HTTP layer. You should be able to read the core of the app without knowing what web framework it uses.

**3. A directory named `utils`, `helpers`, `common`, `misc` or `shared` becomes a junk drawer.** Every one of them does, eventually. Name things by what they are (`formatting/`, `dates/`, `auth/`) or leave them next to their only caller.

---

## Python package or app

**Use the `src/` layout.** This is the one Python structural decision with a real correctness consequence: without `src/`, `import mypackage` from the repo root silently imports the *source directory* rather than the installed package, so your tests never exercise what you ship — missing package data and broken entry points pass locally and fail for users.

```
project/
  pyproject.toml           # single source of config: deps, build, ruff, mypy, pytest
  uv.lock                  # or poetry.lock / requirements.txt with hashes — committed
  README.md
  src/
    mypackage/
      __init__.py
      py.typed             # ship this if you publish type hints
      cli.py
      core/                # domain logic, no I/O
      adapters/            # db, http, filesystem — the replaceable edges
  tests/
    conftest.py
    unit/
    integration/
  docs/
  scripts/                 # one-off dev scripts, never imported by the package
```

- One `pyproject.toml` rather than scattered `setup.cfg`, `.flake8`, `pytest.ini`.
- `tests/` outside the package, so tests are not shipped to users.
- Never a file named `test.py` beside a module — it shadows and confuses collection.

## C++ project

Follow the Pitchfork layout — the de-facto convention, and the one most tooling assumes.

```
project/
  CMakeLists.txt
  include/project/         # PUBLIC headers only; the namespace dir prevents collisions
    widget.hpp
  src/                     # sources + private headers
    widget.cpp
    detail/
  apps/                    # executables; the library stays independently testable
    main.cpp
  tests/
  cmake/                   # helper modules, toolchain files
  external/                # vendored deps or submodules — never edited in place
  docs/
```

- `include/project/` nesting matters: consumers write `#include <project/widget.hpp>`, which avoids collisions with any other library's `widget.hpp`.
- Public headers declare; private headers live in `src/`. A header in `include/` is a promise you will keep it stable.
- Library separate from executable, so the logic is testable without spawning a process.
- Dependencies via a package manager (vcpkg, Conan) or submodules — never copied source you have edited.

## Web app (React / Vite / Next)

```
src/
  routes/                  # or app/ — one file per route, thin
  features/
    booking/               # everything for one feature, together
      components/
      hooks/
      api.ts
      types.ts
      index.ts             # the feature's public surface
    admin/
  components/ui/           # design-system primitives only
  lib/                     # cross-feature, genuinely generic
  hooks/                   # cross-feature only
  styles/
tests/  or  colocated *.test.ts
```

- **A feature imports from another feature only through its `index.ts`.** Reaching into `features/booking/hooks/useThing` from `features/admin` is the coupling you are trying to prevent.
- `components/ui/` holds primitives with no business logic. The moment a component knows about bookings, it belongs to the booking feature.
- Colocate tests with the code, or mirror the tree exactly. A half-mirrored test tree is worse than either.

## Backend service

```
src/
  domain/                  # entities, business rules. No framework imports. Ever.
  application/             # use cases orchestrating domain objects
  infrastructure/          # db repositories, http clients, queues
  interfaces/              # http handlers, cli, workers — thin adapters
  config/
migrations/                # numbered, forward-only, committed
tests/
  unit/                    # domain + application, no I/O
  integration/             # real database
```

The test for whether this is working: `domain/` has no imports from the other three directories. If it does, the dependency arrow is backwards and the business logic is now married to the framework.

For a small service, `routes/ services/ repositories/` is a perfectly good simplification — just keep the same rule about which direction imports flow.

## Data project (dbt / Airflow)

```
models/
  staging/                 # 1:1 with sources, renaming and casting only
  intermediate/            # joins and reshaping, not exposed to consumers
  marts/                   # what people actually query
    finance/
    marketing/
macros/
seeds/                     # small static reference data, version controlled
tests/
snapshots/
dags/                      # orchestration, thin — logic lives in models
```

- `staging → intermediate → marts` is the layering that keeps transformations debuggable. Never let a mart read a raw source directly.
- One staging model per source table, doing only renames and casts. Business logic there leaks into everything downstream.
- Name models for their grain: `orders_daily`, not `orders_2`. Most "the numbers don't match" incidents are two models at different grains being joined.

## ML project

```
data/
  raw/                     # IMMUTABLE. Never edited, never overwritten.
  interim/
  processed/               # model-ready, reproducible from raw
  external/
notebooks/                 # exploration only, numbered: 01-explore.ipynb
src/mypackage/
  data/                    # loading and validation
  features/                # transformations — SHARED with serving
  models/                  # train.py, predict.py
  evaluation/
models/                    # trained artifacts, versioned, gitignored if large
reports/figures/
configs/                   # hyperparameters as files, not CLI flags in a README
```

- **`data/raw` is immutable.** Every derived dataset is regenerable from it by code. The moment someone edits a raw CSV by hand, reproducibility is gone and nobody knows when.
- **`features/` is imported by both training and serving.** This is the structural defense against training-serving skew — see the `ml-systems` skill. Two implementations of the same transformation will diverge.
- Notebooks are for exploration. Anything that produces a number someone relies on moves into `src/` with a test.
- Large data and model artifacts via DVC, LFS, or object storage — never committed directly.

## LLM / agent app

```
src/
  agents/
  tools/                   # one file per tool; schema next to the implementation
  prompts/                 # VERSIONED IN THE REPO, never edited in a console
    system/
    templates/
  retrieval/
evals/
  datasets/                # real cases, including the boring ones
  cases/
  run_evals.py
traces/                    # gitignored; local run output
configs/                   # model ids, temperatures, limits — not hardcoded
```

- **Prompts are code**: in the repo, diffed in PRs, versioned with the model id they were tuned against. A prompt edited in a provider dashboard is an unreviewable production change.
- `evals/` beside the code it tests, so a prompt change and its eval move together in one commit.
- Tool schema lives with the tool implementation — separating them guarantees they drift.

---

## Universal files

```
.github/workflows/         # CI
.gitignore
.env.example               # every required var, no real values
README.md                  # what it is, how to run it, verified to actually work
CLAUDE.md                  # thin — see project-bootstrap
.claude/                   # settings, skills, rules, agents, hooks — see project-bootstrap
.mcp.json                  # project-scoped MCP servers, if any — see project-bootstrap
docs/adr/                  # numbered decision records, never rewritten
CHANGELOG.md               # if anyone consumes this
```

## Reorganizing an existing repo

- Move in one commit that **only** moves, with no edits. A rename mixed with a change is unreviewable, and `git log --follow` loses the thread.
- Fix imports mechanically, then verify the build and the full test suite before anything else.
- Do not reorganize and refactor in the same PR. One of them will hide a bug in the other.
