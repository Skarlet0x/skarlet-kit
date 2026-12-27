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
  Session -->|runs git commands in a shell| Hook[git-guard hook]
  Hook -->|allow or block| Session
  Session -->|edits files| Guide[code-guide hook]
  Guide -->|cites rule IDs in references| Session
  Session -->|requests and edits| Todo[todo hook]
  Todo -->|to-do list for the kind of work| Session
  Session -->|edits and test runs| Ledger[work-ledger hook]
  Ledger -->|untested code| TestGate[test-gate hook]
  Ledger -->|untested or unreviewed code| Hook
  Agreement[working-agreement hook] -->|adds rules at session start| Session
  TestGate -->|stop once and test| Session
  Skills -->|templates and checks copied into| Repo[Project repository]
  Repo -->|runs| CI[Project CI and merge gate]
  CI -->|check results| Hook
  CI -->|failures and findings| Session
```

Arrows read "subject does this to object". The kit never runs inside the project's CI; it supplies the checks a project adopts.

## Components

The kit enforces standards through four tiers, chosen by what can enforce each rule.

| Component | Responsibility | Loads or runs | Inputs and outputs | Enforced by tests |
|---|---|---|---|---|
| Skills (`plugins/skarlet-kit/skills/*`) | Decision maps: intake questions, decision points, defaults, gates, pitfalls, review output; `references/` hold domain knowledge with a Detect section (symptom, check, cause, fix) and playbooks | When the description matches the task | Task context in, guidance and gate verdicts out | Link and frontmatter checks (run by hand, see Workflows) |
| Agents (`plugins/skarlet-kit/agents/*`) | Read-only review of a branch, design or subsystem in a fresh context, wrapping one skill each; `code-reviewer` also applies `security-gate` to sensitive or public code | When dispatched | Scope in, severity-ranked report out | None |
| Working agreement (`hooks/working-agreement.mjs`, text in `hooks/working-agreement.md`) | States who decides what in autonomous work, when to raise production topics, and what done means | `SessionStart` | Event in, context out; never blocks | `hooks/test/test-controls.test.mjs` |
| Router hook (`plugins/skarlet-kit/hooks/skill-router.mjs`) | Names at most two skills whose keyword patterns match the words the user typed, best match first; ignores pasted text, code blocks, notifications and interruptions; a short reply with no topic of its own ("yes, build it") is matched on the question it answers, read from the end of the transcript; a request that only points at a project document is matched on that document; silent otherwise, never blocks | Every prompt (`UserPromptSubmit`) | Prompt in, short context reminder out | `hooks/test/skill-router.test.mjs` (fails when a skill has no route) |
| Guard hook (`plugins/skarlet-kit/hooks/git-guard.mjs`) | Blocks commits carrying credentials, force-pushes to `main`/`master`, direct pushes to `main`/`master` (except the first push to an empty remote), pushes while code this session changed is untested or unreviewed, and merges while a check is not green (`hooks/lib/merge-check.mjs`). `hooks/lib/shell-commands.mjs` finds the commands in a shell line and the directory each runs in | Every `Bash` or `PowerShell` tool call; exits at once unless it is a git commit, a push or a `gh` merge | Tool call JSON in, exit code and block message out | `hooks/test/git-guard.test.mjs`, `hooks/test/test-controls.test.mjs` |
| Code guide hook (`hooks/code-guide.mjs`, patterns in `hooks/code-signals.mjs`, parsing in `hooks/lib/scope.mjs`) | Reads the changed lines of an edit and cites up to three rule IDs, with the reference path, for patterns such as membership tests on lists in loops, blocking calls in async code, uncapped fan-out and weak assertions; adds ruff or oxlint findings when the project has them | `PostToolUse` on Edit, Write, MultiEdit, and on a shell `git commit`, where it reads the lines the commit added | Edit or command JSON in, advisory context out; never blocks | `hooks/test/code-guide.test.mjs` (a matching and a quiet case per signal; every ID present once in its reference) |
| To-do lists (`hooks/todo.mjs`, lists in `skills/ci-cd/templates/scripts/todo-lists.mjs`; types of app in `hooks/lib/app-types.mjs`) | Recognise the kind of work in a request or in new code and show what it needs besides the feature, once per session and agent, at most three lists at a time; on a request that starts an app, name the file for its type in `skills/app-types/references/`; `code-reviewer` and `pr-review.mjs` check a change against the same lists | `UserPromptSubmit`; `PostToolUse` on file edits; in a review by script | Hook JSON in, context out; never blocks | `hooks/test/todo.test.mjs` |
| Test controls (`hooks/work-ledger.mjs`, `hooks/test-gate.mjs`, `hooks/test-guard.mjs`, `hooks/lib/ledger.mjs`, `hooks/lib/shell-edits.mjs`, `hooks/lib/state.mjs`) | Record edits and test runs per session; stop the agent once when code changed and no passing run has covered it since; record finished review agents; stop an edit that removes a check once, and note an edit that changes or loosens one | `PostToolUse`, `PostToolUseFailure` and `SubagentStop`; `Stop` and `SubagentStop`; `PreToolUse` and `PostToolUse` on test files; `SessionStart` | Hook JSON in; session files under the plugin data directory; block, note or nothing out | `hooks/test/test-controls.test.mjs` |
| Merge gate (`skills/ci-cd/templates/`) | Workflow and scripts a project installs: `pr-integrity.mjs` (weakened tests), `test-proof.mjs` (the old code and planted faults against the tests), `pr-review.mjs` (two reviewers, a third as attacker near access, money or an entry point, and a refuting pass), `pr-fix.mjs` with `pr-fix.yml` (writes, tests and pushes a fix for a red round), `ci-ok.mjs` (one required check), `setup-repo.mjs` (branch ruleset, dry run by default) | In the project's CI, from the base branch; `setup-repo.mjs` by hand | Pull request in; report comment and check result out | `hooks/test/pr-gate.test.mjs`; `bench/gate.mjs` for the review's judgement |
| Trigger evals (`plugins/skarlet-kit/evals/*`) | Realistic prompts, each graded on whether the expected skill loads | `claude plugin eval`, run by hand; each run costs credits | Prompt in, score per case out | None |
| Outcome benchmark (`bench/run.mjs`, `bench/review.mjs`, `bench/gate.mjs`, `bench/apps/`) | Small coding tasks, a review task with planted bugs, and three whole services to repair or build, scored by checks the agent never sees and a blind review, with and without the kit | By hand; each run is a `claude -p` session and uses plan credits | Task in, pass counts, cost and time per arm out | `node bench/run.mjs --selfcheck` (every check passes on a good solution; every quality check fails on a naive one) |
| Repo checks (defined in skills, run in each project's CI) | Mechanical rules that must hold for every contributor, not only Claude sessions, such as the doc-location check | On the project's pull requests | Repository tree in, pass or fail out | In the project |

Dependency direction: agents depend on skills; skills reference each other by name; the router depends on the skill names; the code guide depends on rule IDs in the references; `git-guard` and `test-gate` read the ledger that `work-ledger` writes.

## Critical workflow: blocking a push to main

- **Trigger:** Claude runs `git push` through the Bash or PowerShell tool.
- **Preconditions:** the plugin is installed and `hooks.json` registers `git-guard` on `PreToolUse` for `Bash` and `PowerShell`.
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
- **Preconditions:** the session changed at least one code or test file, through a file tool or, in a git repository, through the shell.
- **Steps:**
  1. `work-ledger` appends each edit and each recognised test command to the session ledger; a run counts as passing unless its output reports failures, it was interrupted, or the command exited non-zero. A run that names test files covers only edits those files are named after or mention; a run that names none covers everything.
  2. On `Stop` or `SubagentStop`, `test-gate` reads the ledger (a subagent's own edits only), adds files `git` shows as changed since the session started (main agent only) and, when a change has no passing run covering it since, blocks once with the files and any failing run; the reason asks for the tests, or for a stated reason none apply. It records the block, so the next attempt to stop passes; `stop_hook_active` also lets it pass.
  3. On `git push`, `git-guard` denies the push in the same state, except for tag-only and delete pushes.
- **State writes and external calls:** append-only JSON Lines files per session under `CLAUDE_PLUGIN_DATA`, at most 512 KB each, pruned after seven days.
- **Failure handling:** every error ends the hook with exit 0 and no output, so the agent stops or the command runs as if the hook were absent.
- **Recovery:** run the tests; the user can set `SKARLET_KIT_ALLOW_UNTESTED_PUSH=1` or turn off the `test_gate` or `push_gate` option.
- **Observability:** the block reason is what Claude and the user see; the ledger files can be read directly.

## Critical workflow: a pull request through the merge gate

- **Trigger:** a pull request is opened or pushed to in a project that installed the templates.
- **Preconditions:** `CLAUDE_CODE_OAUTH_TOKEN` is set as a repository secret; a ruleset requires `ci-ok` (public repository or paid plan).
- **Steps:**
  1. `test`, `e2e`, `security`, `integrity` and `proof` run in parallel; `review` starts when they pass, to spend nothing on a broken change. `proof` hands the faults that no test noticed to the reviewers.
  2. Two models review the diff against the description, separately; when a changed file is about access, money, uploads or an entry point, a third looks only for a way to attack it. A third pass tries to refute each blocker; what it cannot refute stays, and a finding it did not judge stays too.
  3. The report is posted as one comment that later rounds replace. `ci-ok` passes only if every job succeeded.
  4. The session that wrote the change reads the failure, fixes it and pushes, for at most three rounds.
  5. Where `pr-fix.yml` is installed, a red round first gets an automatic fix, three times at most: one job writes a patch without running anything, one runs the project's checks on it without a secret, one pushes it with a deploy key without running it. The author session takes over when that stops.
  6. The developer merges. `git-guard` refuses a merge from Claude Code while anything is not green.
- **State writes and external calls:** one pull request comment; `claude -p` sessions on the owner's subscription.
- **Failure handling:** no token, a timeout or an oversized diff gives "no verdict", which fails the gate. `git-guard` also refuses when it cannot read the checks.
- **Recovery:** re-run the job; split the change; a reason line in the description (`Test changes:`, `Gate changes:`) for a deliberate exception.
- **Observability:** the comment lists what blocks, what was refuted and why, and the commit reviewed.

## Trust boundaries

- Everything in a pull request is untrusted: the gate scripts and house rules come from the base branch, and the reviewer has read-only tools and loads no settings, hooks or memory from the checkout. The workflow file itself comes from the pull request, so anyone with push access can read the repository's secrets or fake the check: the gate stops mistakes, not a hostile author (`pr-loop.md`, Limits of the gate).
- Skills and agents are instructions, not enforcement: agents are read-only by instruction, since their tool set includes Bash.
- In the fixer, no job both holds a credential and runs code of the pull request, and a patch that weakens a check, touches the gate or adds a link is refused twice, before testing and before the push.
- `git-guard`, `test-gate` and `test-guard` can refuse an action, so they hold only rules with a mechanical verdict and favour precision over recall. `code-guide` only advises, because its patterns know syntax, not types.
- `git-guard` reads the command line only: aliases, scripts and values set outside the line are not followed. It catches mistakes and is not a security boundary.
- Shell edits are found by file time and git state, so a file the user edits during the session counts as well; outside a git repository, shell edits are not seen.
- Skill text is written for Claude and cites its sources (book and chapter, paper, docs page) so a rule can be checked against where it came from.

## Related documents

- [DECISIONS.md](DECISIONS.md): why the kit is shaped this way.
- [SOURCES.md](SOURCES.md): the books, standards and research the skills cite.
- [README.md](../README.md): install, the skill list, the contrast script.
