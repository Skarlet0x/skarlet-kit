# Architecture

## Purpose and scope

skarlet-kit is a Claude Code plugin that carries one person's engineering standards into every project on every machine. It gives Claude the decision knowledge for a domain (what to ask, which option to pick and why, what goes wrong and how to spot it) and enforces the few rules a script can decide.

- **Users:** the owner, through Claude Code sessions in any repository.
- **In scope:** skills (decision maps, references, playbooks, gates), review agents, hooks that route prompts, cite rules on edits and check tests and git operations, trigger evals, and the doc templates projects copy.
- **Non-goals:** project-specific facts (those live in each repo's `CLAUDE.md` and `docs/`), tool catalogues, and teaching material for human readers. Skills assume Claude's pre-trained knowledge and add what it would get wrong or not know to prioritise.
- **Quality goals:** a skill fires when its topic comes up and stays silent otherwise; every gate item is checkable; every rule names no specific platform except as an example; a hook never blocks a legitimate command, and an advisory hook note is right often enough to stay read.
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
  Session -->|edits files| Guide[code-guide hook]
  Guide -->|cites rule IDs in references| Session
  Session -->|edits and test runs| Ledger[work-ledger hook]
  Ledger -->|untested code| TestGate[test-gate hook]
  Ledger -->|untested code| Hook
  TestGate -->|stop once and test| Session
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
| Guard hook (`plugins/skarlet-kit/hooks/git-guard.mjs`) | Blocks commits carrying credentials, force-pushes to `main`/`master`, direct pushes to `main`/`master`, and pushes while code this session changed is untested | Every `Bash` tool call; exits at once unless it is a git commit or push | Tool call JSON in, exit code and block message out | `hooks/test/git-guard.test.mjs`, `hooks/test/test-controls.test.mjs` |
| Code guide hook (`hooks/code-guide.mjs`, patterns in `hooks/code-signals.mjs`, parsing in `hooks/lib/scope.mjs`) | Reads the changed lines of an edit and cites up to three rule IDs, with the reference path, for patterns such as membership tests on lists in loops, blocking calls in async code, uncapped fan-out and weak assertions; adds ruff or oxlint findings when the project has them | `PostToolUse` on Edit, Write, MultiEdit | Edit JSON in, advisory context out; never blocks | `hooks/test/code-guide.test.mjs` (a matching and a quiet case per signal; every ID present once in its reference) |
| Test controls (`hooks/work-ledger.mjs`, `hooks/test-gate.mjs`, `hooks/test-guard.mjs`, `hooks/lib/ledger.mjs`, `hooks/lib/state.mjs`) | Record edits and test runs per session; stop the agent once when code changed after the last passing run; ask before an edit weakens a test | `PostToolUse` and `PostToolUseFailure`; `Stop` and `SubagentStop`; `PreToolUse` on test files | Hook JSON in; session files under the plugin data directory; block, ask or nothing out | `hooks/test/test-controls.test.mjs` |
| Trigger evals (`plugins/skarlet-kit/evals/*`) | Realistic prompts, each graded on whether the expected skill loads | `claude plugin eval`, run by hand; each run costs credits | Prompt in, score per case out | None |
| Repo checks (defined in skills, run in each project's CI) | Mechanical rules that must hold for every contributor, not only Claude sessions, such as the doc-location check | On the project's pull requests | Repository tree in, pass or fail out | In the project |

Dependency direction: agents depend on skills; skills reference each other by name; the router depends on the skill names; the code guide depends on rule IDs in the references; `git-guard` and `test-gate` read the ledger that `work-ledger` writes.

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

## Critical workflow: untested code at stop and push

- **Trigger:** the agent ends its turn, a subagent finishes, or Claude runs `git push`.
- **Preconditions:** `work-ledger` recorded at least one code or test-file edit in the session, through the Edit, Write or MultiEdit tool.
- **Steps:**
  1. `work-ledger` appends each edit and each recognised test command to the session ledger; a run counts as passing unless its output reports failures, it was interrupted, or the command exited non-zero.
  2. On `Stop` or `SubagentStop`, `test-gate` reads the ledger (a subagent's own edits only) and, when an edit follows the last passing run, blocks once with the files and any failing run; the reason asks for the tests, or for a stated reason none apply. It records the block, so the next attempt to stop passes; `stop_hook_active` also lets it pass.
  3. On `git push`, `git-guard` denies the push in the same state, except for tag-only and delete pushes.
- **State writes and external calls:** append-only JSON Lines files per session under `CLAUDE_PLUGIN_DATA`, at most 512 KB each, pruned after seven days.
- **Failure handling:** every error ends the hook with exit 0 and no output, so the agent stops or the command runs as if the hook were absent.
- **Recovery:** run the tests; the user can set `SKARLET_KIT_ALLOW_UNTESTED_PUSH=1` or turn off the `test_gate` or `push_gate` option.
- **Observability:** the block reason is what Claude and the user see; the ledger files can be read directly.

## Trust boundaries

- Skills and agents are instructions, not enforcement: agents are read-only by instruction, since their tool set includes Bash.
- `git-guard` and `test-gate` can refuse an action and `test-guard` can turn one into a question, so they hold only rules with a mechanical verdict and favour precision over recall. `code-guide` only advises, because its patterns know syntax, not types.
- The ledger records only what the file tools did; edits made through shell commands are outside it.
- Skill text is written for Claude and cites its sources (book and chapter, paper, docs page) so a rule can be checked against where it came from.

## Related documents

- [DECISIONS.md](DECISIONS.md): why the kit is shaped this way.
- [SOURCES.md](SOURCES.md): the books, standards and research the skills cite.
- [README.md](../README.md): install, the skill list, the contrast script.
