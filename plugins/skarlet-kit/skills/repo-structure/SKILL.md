---
name: repo-structure
description: 'Folder layouts and required docs per project type. Use when scaffolding or reorganizing a repo, deciding where a file or document belongs, or choosing which docs a project needs.'
---

# Repo Structure

| Working on | Read |
|---|---|
| Directory layout for a stack (Python, C++, web, backend, data, ML, LLM, Capacitor, plugin repo) | `references/layouts.md` |
| Which docs a project needs, where they live, the doc-location rule and its CI check | `references/docs-matrix.md` |
| Proving boundaries hold (import direction, cycles, fan-in/out) | `architecture-review` → `references/fitness-functions.md` |
| Creating the docs from templates, CLAUDE.md | `project-bootstrap` |

Settle first: the project type (a docs-matrix column), whether it is published as a package or plugin, and whether it ships prompts, eval sets or generated files (clause 6 of the location rule).

## Gates

- **Group by feature**, not file type. Features import each other only through their public `index`.
- **Dependencies point inward**: business logic never imports the framework, ORM or HTTP layer. Enforce it with an import-boundary check, not by inspection.
- **Code that may only run in one place says so in its path** (`server/`, `worker/`, `hot/`), backed by an import rule, where crossing the line has a cost.
- **No `utils`, `helpers`, `common`, `misc` or `shared` directories.** Name by what it is (`formatting/`, `auth/`) or keep the code beside its only caller.
- Python uses `src/` layout; C++ follows Pitchfork, and anything in `include/` is a stability promise.
- Tests live outside shipped packages, colocated or mirroring the tree exactly.
- **Documentation Markdown lives under `docs/`**, except the six clauses in `references/docs-matrix.md`; enforce with the CI check there. Health files go in `docs/` only, because a `.github/` copy shadows them. Do not publish `docs/` as a website: it holds the threat model and data inventory.
- **`ARCHITECTURE.md` and `DECISIONS.md` exist in every repo**, plus the other R docs for the type. Decisions split into `docs/decisions/NNNN-*.md` past ~15 entries, never `docs/adr/`.
- **Raw data is immutable**, derived data regenerable. Training and serving import the same `features/` code.
- **Prompts live in the repo** with the model id they were tuned against; nothing under `prompts/` reads `evals/`.
- Native mobile projects are committed; ignoring them loses plugin and permission changes.
- **Reorganizing is a move-only commit** (`git mv`, no edits), then fixed imports and links in the next, never mixed with refactoring, so `git log --follow` keeps the thread.

Reviews name the file, the rule it breaks and the smallest move that fixes it, plus the matrix column assumed and the R docs missing.
