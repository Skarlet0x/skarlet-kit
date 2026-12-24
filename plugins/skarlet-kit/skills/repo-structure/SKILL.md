---
name: repo-structure
description: 'Folder layouts and required docs per project type. Use when scaffolding or reorganizing a repo, deciding where a file or document belongs, or choosing which docs a project needs.'
---

# Repo Structure

Layout is a cheap decision that gets expensive to change. Three rules hold across every stack: group by feature rather than file type, point dependencies inward, and keep junk-drawer directories from forming. The detail lives in two references.

| Working on | Read |
|---|---|
| Directory layout for a stack (Python, C++, web, backend, data, ML, LLM, Capacitor, plugin repo) | `references/layouts.md` |
| Which docs a project needs, where they live, the doc-location rule and its CI check | `references/docs-matrix.md` |
| Proving boundaries hold (import direction, cycles, fan-in/out) | `architecture-review` → `references/fitness-functions.md` |
| Creating the docs from templates, CLAUDE.md | `project-bootstrap` |

## Intake

- Which project type (match a column of the docs matrix)? Greenfield or reorganizing?
- Published as a package or plugin (affects README location and per-package changelogs)?
- Does it ship prompts, eval sets or generated files (clause 6 of the location rule)?
- Monorepo or single deliverable?

## Decisions and defaults

- Group by feature; a directory names the domain, not the language construct.
- Python uses `src/` layout; C++ follows Pitchfork (`include/<project>/`, `src/`, `apps/`, `tests/`).
- Tests live outside shipped packages, colocated or mirroring the tree exactly.
- Decisions go in `docs/DECISIONS.md` (split into `docs/decisions/NNNN-*.md` past ~15 entries), never a separate `docs/adr/`.
- Required docs come from the docs matrix column for the project type, created from `project-bootstrap` templates.

## Gates

- **Dependencies point inward.** Business logic never imports the framework, ORM or HTTP layer, because it must stay readable and testable without them. Enforce with an import-boundary check from `architecture-review` → `references/fitness-functions.md`, not by inspection.
- **Code that may only run in one place says so in its path** (`server/`, `worker/`, `hot/`), backed by an import or syntax rule, because neither a reader nor a linter can see it at the import site. Only where crossing the line has a cost; see fitness-functions, "Boundaries a path can show".
- **No `utils`, `helpers`, `common`, `misc` or `shared` directories.** Each becomes a junk drawer; name by what it is (`formatting/`, `auth/`) or leave the code beside its only caller.
- **Features import each other only through their public `index`.** Reaching into another feature's internals is the coupling the layout exists to prevent.
- **All documentation Markdown lives under `docs/`**, except the six clauses in `references/docs-matrix.md` (README, agent instructions, plugin components, issue templates, per-package changelogs, product-input Markdown). Enforce with the doc-location CI check there, because the rule is mechanical.
- **Community health files go in `docs/`, never also in `.github/`**, because a `.github/` copy shadows the `docs/` one. Do not publish `docs/` as a website: it holds the threat model and data inventory.
- **`ARCHITECTURE.md` and `DECISIONS.md` exist in every repo**, plus the other R docs for the type.
- **Raw data is immutable; derived data is regenerable from it**, because an edited raw file ends reproducibility with no record of when.
- **Training and serving import the same `features/` code**, because two implementations of one transformation diverge (see `ml-systems`).
- **Prompts live in the repo, not a provider console**, with the model id they were tuned against; nothing under `prompts/` reads `evals/`, so evals cannot be memorised.
- **Reorganizing is a move-only commit** (`git mv`, no edits), fixed imports and links in the next commit, never mixed with refactoring, because a rename mixed with a change is unreviewable and `git log --follow` loses the thread.
- **Public headers declare, private headers stay in `src/`**: anything in `include/` is a stability promise.

## Pitfalls

- A half-mirrored test tree, worse than colocated or fully mirrored.
- Layering pursued before there are twenty files; a small service can use `routes/ services/ repositories/` under the same import-direction rule.
- Docs scattered at the root (`NOTES.md`, `DESIGN.md`) that fail the location rule.
- `.github/README.md`, which hijacks the repo page.
- Native mobile projects ignored in Git, losing plugin and permission changes.
- Mart models reading raw sources, or models named `orders_2` rather than by grain.

## Review output

List each layout or doc-location violation with the file, the rule it breaks, and the smallest move that fixes it. Separate moves (safe, mechanical) from refactors (need their own PR). State which docs-matrix column was assumed and which R docs are missing.
