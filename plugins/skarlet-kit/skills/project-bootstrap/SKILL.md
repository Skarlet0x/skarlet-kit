---
name: project-bootstrap
description: 'Setting up a repo with the kit''s conventions. Use when starting a project, onboarding a codebase, writing CLAUDE.md or .mcp.json, or deciding between a skill, rule, hook and agent.'
---

# Project Bootstrap

Wire a repo into the kit: a thin always-loaded layer, with deep material that loads only when relevant.

## Where each thing goes

`CLAUDE.md` is at most 100 lines, aiming for 50, because adherence drops as it grows. Anything needed only sometimes goes in a skill or doc. Point to docs with backticked paths, not `@imports`, which load with the file.

Add the rest of `.claude/` only for a case that exists; an empty directory signals a convention nobody follows.

| Path | For | Loads |
|---|---|---|
| `.claude/settings.json` | shared permissions, model, hooks, MCP allow/deny | at launch |
| `.claude/settings.local.json` | personal overrides, gitignored | at launch |
| `.mcp.json` | MCP servers the team shares | first run, with approval |
| `.claude/rules/*.md` | conventions, scoped with `paths:` frontmatter | always, or when a matching file is touched |
| `.claude/skills/*/SKILL.md` | workflows and conventions of this codebase only; replaces `.claude/commands/` | when the description matches |
| `.claude/agents/*.md` | one bounded job needing its own tools, model or fresh context | when invoked |
| hook scripts, registered in `settings.json` | deterministic enforcement | on the event |
| subdirectory `CLAUDE.md` | one part of a monorepo | when a file there is read |

- **Skill** for judgment, **rule** for what is true on every turn (or scoped by path), **hook** for what must hold when the model ignores the instruction.
- A checklist item that keeps being missed needs a hook, not stronger wording. If the pass/fail condition cannot be written as code, it is not a hook.

## Steps

1. **Detect the stack** from the manifest and infer the project type.
2. **Write `CLAUDE.md`** from `templates/CLAUDE.md` with real values. Run each command before writing it down.
3. **Create the required docs**: every R doc in the project type's column of `repo-structure` → `references/docs-matrix.md`, from `templates/docs/` (`ARCHITECTURE.md`, `DECISIONS.md`, `OPERATIONS.md`, `SECURITY.md`, `THREAT_MODEL.md`, `DATA_INVENTORY.md`, `EVALS.md`, `CHANGELOG.md`, `DESIGN.md`). Mark unknowns as open questions rather than inventing content. Offer r docs, do not create them. `AGENTS.md` only if another agent is in use, imported with `@AGENTS.md`.
4. **Check the basics**, and report rather than silently fixing:
   - `.env`, credentials, `.claude/settings.local.json` and `CLAUDE.local.md` are gitignored and not already tracked (an ignore entry does nothing for a committed file): `git ls-files | grep -Ei 'env|\.pem$|key|keystore'`.
   - `.env.example` lists every required variable without real values; the lockfile is committed.
   - Needed operating system packages are in a Dockerfile or dev container when it deploys as a service or needs such packages, none otherwise (`ci-cd` → `references/containers.md`).
   - The `README` says what the project is and how to run it.
   - No `.md` outside the location rule's allow-list, no `.github/` copy shadowing a `docs/` health file, `docs/` not the Pages source.
5. **Install the merge gate** when the repo holds code that ships and has no equivalent: `ci-cd` → `references/pr-loop.md`. Say which two steps need the user.
6. **Name the relevant skills** in `CLAUDE.md` without restating them.
7. **For an existing codebase**, offer (do not run unasked) `ship-gate` at phase `internal` and `maintainability-review` on recent work.

## What goes in CLAUDE.md

- One line on what the project is; stack and versions; dev, build, test, lint and deploy commands.
- **Hard rules** with their reason, including "never push directly to `main`; every change lands through a PR".
- `Comments: ai | human | both` (default: match surrounding code); see `maintainability-review` → `references/comments.md`.
- Doc pointers, and what is surprising: generated files, odd layout, a service that must run locally.

Leave out anything a skill covers or the code shows, history, and process nobody follows. When the stack changes, re-read it and delete what is no longer true.
