# Layouts by stack

Canonical directory layouts. Documentation files follow `references/docs-matrix.md`; the `docs/` entries below are shorthand for that.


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
  docs/                    # per references/docs-matrix.md
  scripts/                 # one-off dev scripts, never imported by the package
```

- One `pyproject.toml` rather than scattered `setup.cfg`, `.flake8`, `pytest.ini`.
- `tests/` outside the package, so tests are not shipped to users.
- No file named `test.py` beside a module, because it shadows and confuses collection.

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
  docs/                    # per references/docs-matrix.md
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
  domain/                  # entities, business rules. no framework imports
  application/             # use cases orchestrating domain objects
  infrastructure/          # db repositories, http clients, queues
  interfaces/              # http handlers, cli, workers — thin adapters
  config/
migrations/                # numbered, forward-only, committed
tests/
  unit/                    # domain + application, no I/O
  integration/             # real database
```

Check the direction with an import-boundary rule: `domain/` imports nothing from the other three directories, or the business logic is married to the framework. Fitness functions for this: `architecture-review` → `references/fitness-functions.md`.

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

- `staging → intermediate → marts` is the layering that keeps transformations debuggable. Marts read staging and intermediate models, never a raw source, because raw-schema changes would then break consumers directly.
- One staging model per source table, doing only renames and casts. Business logic there leaks into everything downstream.
- Name models for their grain: `orders_daily`, not `orders_2`. Most "the numbers don't match" incidents are two models at different grains being joined.

## ML project

```
data/
  raw/                     # immutable: derived data is regenerated from it, never edited in place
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
  prompts/                 # versioned in the repo; Markdown here is product input, not docs
    system/
    templates/
  retrieval/
evals/
  datasets/                # real cases, including the boring ones
  cases/
  judges/                  # judge prompts and their labelled calibration sets
  splits.json              # dev / test split, fixed, committed
  baseline.json
  run_evals.py
docs/
  EVALS.md
  models.md                # model inventory: id, version pin, licence, terms, owner
traces/                    # gitignored; local run output
configs/                   # model ids, temperatures, limits, not hardcoded
```

- Prompts are code: in the repo, diffed in PRs, versioned with the model id they were tuned against, because a prompt edited in a provider dashboard is an unreviewable production change.
- `evals/` sits beside the code it tests, so a prompt change and its eval move together in one commit.
- Nothing under `prompts/` reads `evals/`: golden inputs copied into a prompt make the eval measure memorisation. A CI check fails when a golden input appears in `prompts/**`.
- `evals/splits.json` is committed and the test split is never used for prompt tuning.
- Tool schema lives with the tool implementation, because separating them guarantees they drift.

## Capacitor / hybrid mobile app

```
src/                       # web app, laid out per the web-app section
android/                   # native project, committed
ios/                       # native project, committed
capacitor.config.ts
resources/                 # icon and splash sources
fastlane/
  metadata/                # store text as .txt per locale (not .md)
docs/
  STORE_LISTING.md         # privacy-label answers derived from DATA_INVENTORY.md
  DATA_INVENTORY.md
  TESTING.md               # device matrix and smoke steps
```

- Native projects are committed and treated as source, because plugin and permission changes land there and a regenerated project loses them. Build output (`android/app/build`, `ios/App/Pods`) is gitignored.
- Web layer stays free of native imports except behind one `platform/` adapter, so the app still runs in a browser and in tests.
- Signing keys and keystores live outside the repo; only their references are committed.

## Claude Code plugin repo

```
.claude-plugin/
  marketplace.json         # only if the repo is a marketplace
plugins/<plugin>/
  .claude-plugin/plugin.json
  skills/<skill>/
    SKILL.md
    references/            # loaded on demand by the skill
    templates/
  agents/                  # one .md per subagent
  hooks/                   # scripts plus hooks.json
  commands/                # legacy; prefer skills
docs/
  ARCHITECTURE.md
  DECISIONS.md
README.md
```

- Component files sit at loader-required paths and are exempt from the doc-location rule; skill `references/` and `templates/` stay inside the skill, never at repo root.
- A root `CLAUDE.md` inside a plugin directory is not loaded, so project-wide rules for the plugin's own repo go in the repo-root `CLAUDE.md`.
- Hook scripts have their own tests; the pass/fail condition must be writable as code, otherwise it is a skill.

## Files every repo has

```
.github/workflows/         # CI
.gitignore
.env.example               # every required var, no real values
README.md                  # what it is, how to run it, verified to work
CLAUDE.md                  # thin; see project-bootstrap
.claude/                   # settings, skills, rules, agents, hooks; see project-bootstrap
.mcp.json                  # project-scoped MCP servers, if any
docs/                      # ARCHITECTURE.md, DECISIONS.md and the rest per references/docs-matrix.md
LICENSE
```
