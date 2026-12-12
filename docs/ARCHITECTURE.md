# Architecture

## Purpose and scope

skarlet-kit is a Claude Code plugin that carries one person's engineering standards into every project on every machine. It gives Claude the decision knowledge for a domain (what to ask, which option to pick and why, what goes wrong and how to spot it) and enforces the few rules a script can decide.

- **Users:** the owner, through Claude Code sessions in any repository.
- **In scope:** skills (decision maps, references, playbooks, gates), review agents, two hooks, and the doc templates projects copy.
- **Non-goals:** project-specific facts (those live in each repo's `CLAUDE.md` and `docs/`), tool catalogues, and teaching material for human readers. Skills assume Claude's pre-trained knowledge and add what it would get wrong or not know to prioritise.
- **Quality goals:** a skill fires when its topic comes up and stays silent otherwise; every gate item is checkable; every rule names no specific platform except as an example; the hook never blocks a legitimate command.
- **Constraints:** skill descriptions load into every session, so their total size is a standing cost; a `SKILL.md` stays at about 120 lines, with depth in `references/`.

## System context

```mermaid
flowchart LR
  Owner[Owner] -->|works in| Session[Claude Code session]
  Session -->|loads on description match or router hint| Skills[skarlet-kit skills]
  Router[skill-router hook] -->|names matching skills on each prompt| Session
  Session -->|dispatches| Agents[Review agents]
  Session -->|runs Bash git commands| Hook[git-guard hook]
  Hook -->|allow or block| Session
  Skills -->|templates and checks copied into| Repo[Project repository]
  Repo -->|runs| CI[Project CI checks]
```

Arrows read "subject does this to object". The kit never runs inside the project's CI; it supplies the checks a project adopts.

## Components

The kit enforces standards through four tiers, chosen by what can enforce each rule.

| Component | Responsibility | Loads or runs | Inputs and outputs | Enforced by tests |
|---|---|---|---|---|
| Skills (`plugins/skarlet-kit/skills/*`) | Decision maps: intake questions, decision points, defaults, gates, pitfalls, review output; `references/` hold domain knowledge with a Detect section (symptom, check, cause, fix) and playbooks | When the description matches the task | Task context in, guidance and gate verdicts out | Link and frontmatter checks (run by hand, see Workflows) |
| Agents (`plugins/skarlet-kit/agents/*`) | Read-only review of a branch, design or subsystem in a fresh context, wrapping one skill each | When dispatched | Scope in, severity-ranked report out | None |
| Router hook (`plugins/skarlet-kit/hooks/skill-router.mjs`) | Names up to four skills whose keyword pattern matches the prompt, so the model loads them before planning; silent otherwise, never blocks | Every prompt (`UserPromptSubmit`) | Prompt in, short context reminder out | `hooks/test/skill-router.test.mjs` (fails when a skill has no route) |
| Guard hook (`plugins/skarlet-kit/hooks/git-guard.mjs`) | Blocks commits carrying credentials, force-pushes to `main`/`master`, and direct pushes to `main`/`master` | Every `Bash` tool call; exits at once unless it is a git commit or push | Tool call JSON in, exit code and block message out | `hooks/test/git-guard.test.mjs` |
| Repo checks (defined in skills, run in each project's CI) | Mechanical rules that must hold for every contributor, not only Claude sessions, such as the doc-location check | On the project's pull requests | Repository tree in, pass or fail out | In the project |

Dependency direction: agents depend on skills; skills reference each other by name; the router depends on the skill names; the guard depends on nothing in the kit.

## Critical workflow: blocking a push to main

- **Trigger:** Claude runs `git push` through the Bash tool.
- **Preconditions:** the plugin is installed and `hooks.json` registers `git-guard` on `PreToolUse` for `Bash`.
- **Steps:**
  1. The hook reads the tool call and exits unless the command is a git commit or push.
  2. For a push, it resolves the target branch from the refspec, `HEAD` or the current branch, ignoring tag-only and delete-only pushes.
  3. A force-push (not `--force-with-lease`) to a protected branch is blocked, even with `SKARLET_KIT_ALLOW_MAIN_PUSH` set.
  4. Any other push to a protected branch is blocked unless `SKARLET_KIT_ALLOW_MAIN_PUSH=1`.
- **State writes and external calls:** none; the hook reads `git` state only.
- **Failure handling:** if git state cannot be read, the hook allows the command, because a guard that blocks on its own errors gets switched off.
- **Recovery:** the block message tells Claude to push a branch and open a PR; the escape variables are the user's to set. `SKARLET_KIT_SKIP_GIT_GUARD=1` bypasses every check.
- **Observability:** the block message is the tool result Claude and the user see.

## Trust boundaries

- Skills and agents are instructions, not enforcement: agents are read-only by instruction, since their tool set includes Bash.
- The guard hook is the only component that can refuse an action, so it holds only rules with a mechanical verdict and favours precision over recall.
- Skill text is written for Claude and cites its sources (book and chapter, paper, docs page) so a rule can be checked against where it came from.

## Related documents

- [DECISIONS.md](DECISIONS.md): why the kit is shaped this way.
- [SOURCES.md](SOURCES.md): the books, standards and research the skills cite.
- [README.md](../README.md): install, the skill list, the contrast script.
