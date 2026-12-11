# Documentation matrix and location rule

Which documents a repo needs by project type, where they live, and how to enforce it. Column assignments are derived from the cited sources, not from a standard; adjust when a project differs.

Key: **R** required, r recommended (offer, do not create unprompted), w when applicable, – not relevant.

| Doc (path) | Web/PWA | Capacitor | PySide6 tool | LLM/agent | Service | Data | ML | C++ lib | Plugin |
|---|---|---|---|---|---|---|---|---|---|
| `README.md` | R | R | R | R | R | R | R | R | R |
| `CLAUDE.md` (at most 100 lines) | R | R | R | R | R | R | R | R | R |
| `docs/ARCHITECTURE.md` (arc42-style overview, C4 context and container diagrams) | R | R | R | R | R | R | R | R | R |
| `docs/DECISIONS.md` (index plus ADRs, superseded never rewritten) | R | R | R | R | R | R | R | R | R |
| `docs/OPERATIONS.md` (deploy, rollback, restore last tested, alert playbooks) | R | R | R | R | R | R | r | r | r |
| `docs/SECURITY.md` (how to report, supported versions) | R | R | r | R | R | r | w | r | r |
| `docs/THREAT_MODEL.md` (DFD, trust boundaries, STRIDE, responses) | R | R | w | R | R | w | w | w | w |
| `docs/DATA_INVENTORY.md` (data, purpose, processors, retention, deletion) | R | R | w | R | R | r | w | – | – |
| `docs/CHANGELOG.md` (Keep a Changelog) | r | R | R | r | r | w | r | R | R |
| `docs/DESIGN.md` (tokens, components; supersedes the house palette) | r | r | r | w | – | – | – | – | – |
| `docs/EVALS.md` (criteria, datasets, judges, baselines, versions) | – | – | – | R | – | – | r | – | w |
| `docs/DATA_DICTIONARY.md` (grain, fields, units, owner) | w | w | – | w | w | R | r | – | – |
| `docs/models.md` (model inventory) | – | – | – | R | – | – | R | – | – |
| `docs/MODEL_CARD.md`, `docs/DATASHEET.md` | – | – | – | w | – | w | R | – | – |
| `docs/STORE_LISTING.md` (listing copy; privacy-label answers derived from DATA_INVENTORY) | – | R | w | – | – | – | – | – | – |
| `docs/TESTING.md` (device or frozen-build matrix, smoke steps) | r | r | r | w | w | w | w | w | w |
| `docs/DEVELOPMENT.md` (setup that outgrows the README) | w | w | w | w | w | w | w | w | w |
| `docs/CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md` | w | w | w | w | w | w | w | w | w |
| `docs/api/openapi.yaml` + `docs/API.md` | w | w | – | w | R | w | w | r | – |
| `LICENSE` (root, no extension) | w | w | w | w | w | w | w | R | R |
| SBOM (CycloneDX or SPDX, generated in CI as a release asset, never hand-written) | – | w | r | – | w | – | – | r | – |
| `AGENTS.md` (root; only if non-Claude agents are used, imported from CLAUDE.md) | w | w | w | w | w | w | w | w | w |
| `CITATION.cff` (root) | – | – | – | – | – | w | w | w | – |

Notes:
- `docs/DECISIONS.md` splits into `docs/decisions/NNNN-title.md` past roughly 15 entries; the index stays in `DECISIONS.md`.
- Diataxis subfolders (`docs/tutorials`, `how-to`, `reference`, `explanation`) only when there are real end-user docs.
- `llms.txt` belongs at the root of a published docs site, not the repo.
- Store privacy-label and data-safety answers are derived from `DATA_INVENTORY.md`, never written separately.
- The skeleton headings for each required doc are in `project-bootstrap` → `templates/docs/`.

## Documentation-location rule

All documentation Markdown lives under `docs/`. The only `.md` files allowed elsewhere:

1. `README.md` at the repo root and at the root of each separately published package (npm and PyPI read it from the package directory).
2. Agent instructions where their tool loads them: `CLAUDE.md` (root, or a subdirectory for scoped instructions), gitignored `CLAUDE.local.md`, `AGENTS.md`, and `.claude/**`.
3. Plugin components at loader-required paths: `skills/<name>/SKILL.md` and its sibling files, `agents/`, `commands/`, `output-styles/`.
4. `.github/ISSUE_TEMPLATE/*.md`.
5. Per-package changelogs and changeset files written by a release tool (e.g. Changesets).
6. Markdown that is product input rather than documentation (prompts, templates, fixtures, content), kept beside the code that reads it.

Also:
- `LICENSE` (no extension, so the rule does not catch it) and `CITATION.cff` stay at the root.
- Community health files (CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, SUPPORT) go in `docs/`, where GitHub reads them. A copy in `.github/` shadows the `docs/` one (precedence `.github` > root > `docs`), so never keep both.
- Never add `.github/README.md`; it would hijack the repo page.
- Issue templates must be in `.github/ISSUE_TEMPLATE`; `CODEOWNERS` in `.github/CODEOWNERS`.
- Do not publish `docs/` as a Pages site: it holds the threat model and data inventory. Publish a separate `site/`.
- Do not `@import` docs into `CLAUDE.md`; imports load alongside the importer and do not reduce context cost. List them as backticked paths.
- Claude Code loads subdirectory `CLAUDE.md` only when a file there is touched, and a plugin's root `CLAUDE.md` is not loaded, so neither can carry always-on rules.

## Doc-location CI check

Mechanical, so enforce it in CI or pre-commit rather than review:

```
git ls-files '*.md' | grep -v -E '^(docs/|README\.md$|CLAUDE\.md$|AGENTS\.md$|\.claude/|\.github/ISSUE_TEMPLATE/)' | grep -v -E -f .doc-allowlist
```

- Fail when any path is printed. `.doc-allowlist` is a per-repo file of regexes for clause 6 (e.g. `^src/prompts/`) and clause 3/5 paths (e.g. `/SKILL\.md$`, `/references/`, `/CHANGELOG\.md$` for per-package changelogs).
- Allow `README.md` and `CLAUDE.md` in package or subdirectory roots through the same file.
- Add a second check that fails when `.github/` holds a copy of a `docs/` health file, and one that fails when `CLAUDE.local.md` is tracked.

## Reorganizing

Move existing root `.md` files with `git mv` in a move-only commit, then fix links in a second commit so `git log --follow` keeps the history.
