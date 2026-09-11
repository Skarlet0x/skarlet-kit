---
name: project-bootstrap
description: Set up a new or existing repo with the kit's conventions — a thin CLAUDE.md, sensible gitignore, and the right skills wired in. Use when starting a new project, initializing a repo, onboarding an existing codebase to these standards, or when the user asks to set up CLAUDE.md or apply their standards to a project.
---

# Project Bootstrap

Wire a repo into the kit. The goal is a **thin** always-loaded layer and deep material that loads only when relevant.

## The architecture, and why it matters

Everything in `CLAUDE.md` is in context on every turn of every session. A 500-line standards document there means every trivial question drags the whole thing along, burying the signal and degrading accuracy. That is the failure this structure exists to prevent.

| Layer | Loads | Holds |
|---|---|---|
| `CLAUDE.md` | always | ~40 lines: stack, commands, hard rules, pointers |
| Skills | when the description matches | the deep material |
| `references/` in a skill | when that skill reads it | the long tail |

**Keep `CLAUDE.md` under about 50 lines.** If something is only relevant sometimes, it belongs in a skill, not here.

## Steps

1. **Detect the stack.** Read the manifest (`package.json`, `pyproject.toml`, `CMakeLists.txt`, `build.gradle`) and infer the domain: web, service, data, llmops, desktop-native, desktop-electron, android.

2. **Write `CLAUDE.md`** from `templates/CLAUDE.md`, filling every placeholder with real values. Verify the commands actually run before writing them down — a README describing a setup that does not work costs someone an hour before they stop believing it.

3. **Check the basics**, and report rather than silently fixing:
   - `.env` and credentials gitignored **and not already tracked**: `git ls-files | grep -Ei 'env|\.pem$|key|keystore'`. A gitignore entry does nothing for an already-committed file.
   - `.env.example` documents every required variable without real values.
   - Lockfile committed.
   - A `README` that says what the project is and how to run it.

4. **Name the relevant skills** in `CLAUDE.md` so they are discoverable, but do not restate their content.

5. **For an existing codebase**, offer a baseline pass rather than running it unasked: `ship-gate` at phase `internal` to see where it stands, and `maintainability-review` on recent work.

## What goes in CLAUDE.md

Only what is true on every turn:

- What the project is, in one line.
- Stack and versions.
- The commands: dev, build, test, lint, deploy.
- **Hard rules** — the things that must never be violated, stated as rules rather than suggestions.
- Anything genuinely surprising about the repo: a non-obvious directory layout, a generated file that must not be hand-edited, a service that must be running locally.

## What does not

- Best practices covered by a skill.
- Anything a competent reader infers from the code.
- Aspirational process nobody follows. A rule that is routinely broken teaches that the file can be ignored.
- History and changelogs. Git has those.

## Keeping it honest

`CLAUDE.md` decays faster than code because nothing breaks when it goes stale — it just starts confidently misdirecting every session. Re-read it whenever the stack changes, and delete anything that is no longer true rather than leaving it "mostly right".
