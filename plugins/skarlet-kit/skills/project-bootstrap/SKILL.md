---
name: project-bootstrap
description: Set up a new or existing repo with the kit's conventions — a thin CLAUDE.md (100 lines at most), the required docs for the project type, sensible gitignore, the right skills wired in, and the rest of the .claude/ layout (settings, rules, agents, hooks, .mcp.json) added only where it earns its place. Use when starting a new project, initializing a repo, onboarding an existing codebase to these standards, deciding whether something belongs in a skill vs. a rule vs. a hook vs. an agent, or when the user asks to set up CLAUDE.md, .mcp.json, or apply their standards to a project.
---

# Project Bootstrap

Wire a repo into the kit. The goal is a **thin** always-loaded layer and deep material that loads only when relevant.

## The architecture, and why it matters

Everything in `CLAUDE.md` is in context on every turn of every session. A 500-line standards document there means every trivial question drags the whole thing along, burying the signal and degrading accuracy. That is the failure this structure exists to prevent.

| Layer | Loads | Holds |
|---|---|---|
| `CLAUDE.md` | always | at most 100 lines (aim for 50): stack, commands, hard rules, pointers |
| Skills | when the description matches | the deep material |
| `references/` in a skill | when that skill reads it | the long tail |

**Keep `CLAUDE.md` at 100 lines or fewer, aiming for 50.** The cap is hard because instruction adherence drops as the always-loaded file grows. If something is only relevant sometimes, it belongs in a skill, not here. Point to docs with backticked paths rather than `@imports`, because imports load alongside the file and save no context.

## The full `.claude/` layout

`CLAUDE.md` and skills are the two pieces almost every project needs. The rest of `.claude/` exists for cases those two don't cover — add each one only when that specific case actually shows up, not as a default scaffold.

| Path | For | Loads |
|---|---|---|
| `CLAUDE.md` | thin always-on context: stack, commands, hard rules | always, every session |
| `.claude/settings.json` | permissions, model, hooks, MCP allow/deny — checked in, shared | at launch |
| `.claude/settings.local.json` | the same keys, personal overrides | at launch; **gitignore this** |
| `.mcp.json` | project-scoped MCP servers everyone on the repo shares (a team GitHub/Jira/DB connection) — checked in | on first run, with an approval prompt |
| `.claude/rules/*.md` | project conventions, optionally scoped to a path with `paths:` frontmatter | always, or when a matching file is touched |
| `.claude/skills/*/SKILL.md` | this repo's own version of what the kit ships as a plugin — conventions specific to *this* codebase, not portable | only when the `description` matches |
| `.claude/agents/*.md` | a subagent with its own tool list or model for one recurring job (a code reviewer, a security auditor) | only when invoked |
| `.claude/hooks/*.sh`, registered in `settings.json`'s `hooks` key | deterministic enforcement — a script runs, not Claude's judgment | on the matching event (`PreToolUse`, `PostToolUse`, `Stop`, …) |
| subdirectory `CLAUDE.md` | conventions local to one part of a monorepo | only when Claude reads a file in that subdirectory |

Skip `.claude/commands/`. It still works, but a `.claude/skills/<name>/SKILL.md` does the same job for a slash command and is *also* picked up automatically by its description — write new repeatable workflows as skills, not commands.

### Skill vs. rule vs. hook — pick by what actually enforces it

All three look like "put a markdown file somewhere so Claude behaves a certain way," but they differ in what happens when the model doesn't cooperate:

- **A skill** is *discovered*. It fires when its description matches the situation — right for anything that needs judgment (what a good migration looks like, how to structure this kind of PR).
- **A rule** (`.claude/rules/`) is *ambient*, like CLAUDE.md. Unscoped, it costs context every turn — use it only for the handful of things genuinely true on every turn that don't fit CLAUDE.md's length budget, or scope it to a path with `paths:` so it only loads for that corner of the repo.
- **A hook** is *enforced*. It runs whether or not Claude remembers to check — the only one of the three that still works when the model ignores the instruction. Reach for it when a checklist item has already been skipped once: blocking a commit with a secret in it, refusing `rm -rf`, running lint before `Stop`.

If a `ship-gate` or `security-gate` item keeps getting missed, the fix usually isn't stronger wording in the skill — it's a hook.

The kit applies this to itself, and the split is the useful part to copy: commit-time secret scanning and force-push-to-main became the `git-guard` hook because a script can decide them; contrast checking stayed a skill because a ratio needs a *pair* and no scan knows which colors render together. **If you cannot write the pass/fail condition as code, it is not a hook — no matter how much you want it enforced.**

### Agent vs. skill

An agent is a different *actor*: its own tool list, sometimes its own model, invoked for one bounded job (review this diff, audit this dependency) with a fresh context. A skill changes how the *same* Claude approaches the current task, in the current conversation. Reach for an agent when you want isolation — a restricted toolset or a context that shouldn't inherit the parent conversation — not just a different set of instructions.

## Steps

1. **Detect the stack.** Read the manifest (`package.json`, `pyproject.toml`, `CMakeLists.txt`, `build.gradle`) and infer the domain: web, service, data, llmops, desktop-native, desktop-electron, android.

2. **Write `CLAUDE.md`** from `templates/CLAUDE.md`, filling every placeholder with real values. Verify the commands actually run before writing them down — a README describing a setup that does not work costs someone an hour before they stop believing it.

3. **Create the required docs.** Map the repo to a column of the docs matrix in `repo-structure` → `references/docs-matrix.md`. Create every R doc for that type from `templates/docs/` (`ARCHITECTURE.md`, `DECISIONS.md`, `OPERATIONS.md`, `SECURITY.md`, `THREAT_MODEL.md`, `DATA_INVENTORY.md`, `EVALS.md`, `CHANGELOG.md`, `DESIGN.md`), filling what is known and marking the rest as open questions rather than inventing content. List r docs as offers, not created. Create `AGENTS.md` only if another agent is in use, and import it from `CLAUDE.md` with `@AGENTS.md`.

4. **Check the basics**, and report rather than silently fixing:
   - `.env` and credentials gitignored **and not already tracked**: `git ls-files | grep -Ei 'env|\.pem$|key|keystore'`. A gitignore entry does nothing for an already-committed file.
   - `.env.example` documents every required variable without real values.
   - Lockfile committed.
   - Operating system packages the project needs are written down where a machine can use them: a Dockerfile or dev container when it deploys as a service or needs such packages, none otherwise (`ci-cd` → `references/containers.md`).
   - A `README` that says what the project is and how to run it.
   - If `.claude/settings.local.json` exists, it's gitignored — same reasoning as `.env`, and same check for whether it's already tracked.
   - `CLAUDE.local.md` gitignored; no `.md` outside the location rule's allow-list; no `.github/` copy shadowing a `docs/` health file; `docs/` not the Pages source.

5. **Name the relevant skills** in `CLAUDE.md` so they are discoverable, but do not restate their content.

6. **Decide if this repo needs more than `CLAUDE.md` + skills.** Most don't. Add a rule, hook, agent, or `.mcp.json` only for a concrete case from the table above — never as an "in case we need it later" scaffold. An empty `.claude/rules/` or `.claude/hooks/` directory is worse than no directory: it signals a convention nobody followed through on.

7. **For an existing codebase**, offer a baseline pass rather than running it unasked: `ship-gate` at phase `internal` to see where it stands, and `maintainability-review` on recent work.

## What goes in CLAUDE.md

Only what is true on every turn:

- What the project is, in one line.
- Stack and versions.
- The commands: dev, build, test, lint, deploy.
- **Hard rules**: invariants stated as rules, each with its reason when not obvious, including "never push directly to `main`; every change lands through a PR".
- `Comments: ai | human | both` (default: match surrounding code); see `maintainability-review` → `references/comments.md`.
- Pointers to the project's docs as backticked paths.
- Anything genuinely surprising about the repo: a non-obvious directory layout, a generated file that must not be hand-edited, a service that must be running locally.

## What does not

- Best practices covered by a skill.
- Anything a competent reader infers from the code.
- Aspirational process nobody follows. A rule that is routinely broken teaches that the file can be ignored.
- History and changelogs. Git has those.

## Keeping it honest

`CLAUDE.md` decays faster than code because nothing breaks when it goes stale — it just starts confidently misdirecting every session. Re-read it whenever the stack changes, and delete anything that is no longer true rather than leaving it "mostly right".
