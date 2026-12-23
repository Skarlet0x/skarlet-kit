# Decisions

| # | Date | Status | Area | Decision | Supersedes / superseded by |
|---|---|---|---|---|---|
| D1 | 2026-09-11 | Accepted | Delivery | Standards ship as plugin skills, not a long `CLAUDE.md` | |
| D2 | 2026-09-11 | Superseded | Enforcement | Three tiers: skill, agent, hook | Superseded by D3 |
| D3 | 2026-12-11 | Accepted | Enforcement | Four tiers: skill, agent, hook, repo check | Supersedes D2 |
| D4 | 2026-12-11 | Accepted | Skill content | Skills are decision maps written for Claude | |
| D5 | 2026-12-11 | Accepted | Git | No direct pushes to `main`; `git-guard` blocks them | |
| D6 | 2026-12-11 | Accepted | Docs | `ARCHITECTURE.md` and `DECISIONS.md` required; Markdown under `docs/` | |
| D7 | 2026-12-11 | Accepted | Code | Comment policy set per project, defaulting to the surrounding code | |
| D8 | 2026-12-11 | Accepted | Skill content | Rules are stack-neutral; platforms appear only as examples | |
| D9 | 2026-12-11 | Accepted | Design | The achromatic palette applies to Skarlet Forge items only | |
| D10 | 2026-12-11 | Accepted | Prompt style | Instruction text follows current-model prompting guidance | |
| D11 | 2026-12-02 | Accepted | Triggering | A prompt hook names matching skills | |
| D12 | 2026-12-02 | Accepted | Release | Version by commit: no `version` field in the manifests | |
| D13 | 2026-12-17 | Accepted | Testing | Unit tests in CI, E2E before push; `tdd-loop` replaced by `testing` | |
| D14 | 2026-12-21 | Accepted | Enforcement | Code-aware hooks: rule citations on edits, test checks before stopping and pushing | Extends D3, D11 |
| D15 | 2026-12-22 | Accepted | Triggering, enforcement | A quieter kit: short descriptions, at most two skills named, replies routed by their question, shell edits covered, effects measured | Amends D11, D14 |
| D16 | 2026-12-23 | Accepted | Delivery, enforcement | Autonomous delivery: working agreement, review before push, merge gate with independent review, production topics raised unasked | Extends D3, D5; amends D14, D15 |

## D1. Skills instead of a long CLAUDE.md

- **Context:** everything in `CLAUDE.md` loads on every turn; a long standards file costs context and lowers adherence on unrelated work.
- **Options:** one long `CLAUDE.md`; path-scoped rules; plugin skills that load on description match.
- **Outcome:** plugin skills, with a project `CLAUDE.md` of at most 100 lines (aim for 50) holding only project facts and pointers.
- **Consequences:** a skill's `description` decides whether it fires, so descriptions are written as triggers; their combined size is a standing per-session cost to watch.

## D2. Three enforcement tiers (superseded)

Skill for judgement, agent for a review pass, hook for a mechanical verdict. Superseded by D3, which adds the tier that covers contributors other than Claude.

## D3. Four enforcement tiers

- **Context:** a hook only guards Claude's own tool calls. Rules such as "documentation lives under `docs/`" must also hold for human commits and other agents.
- **Options:**

| Option | Covers | Cost |
|---|---|---|
| Hook only | Claude sessions | none per project |
| Repo check in CI | every contributor | each project adopts it |
| Both | everything | duplication |

- **Outcome:** keep the hook for rules about Claude's actions (credentials, pushes) and add repo checks, defined in skills and run in each project's CI, for rules about the repository's state.
- **Rule:** if the pass/fail condition cannot be written as code, it is a skill, not a hook or a check.

## D4. Skills are decision maps written for Claude

- **Context:** the owner wants a skill to carry enough of the source books' knowledge that Claude can make implementation decisions in that domain (preprocessing for ML, auditing an LLM system) without a human-oriented tutorial.
- **Outcome:** each `SKILL.md` holds intake questions, decision points with defaults, gates, pitfalls and the review output format, at about 120 lines. `references/` hold the knowledge, each with a Detect section (symptom, check, cause, fix), plus step-by-step playbooks. Pre-trained knowledge is assumed; text covers what Claude would get wrong or not prioritise, with sources cited (author and chapter, paper, docs page).
- **Rejected:** checklists alone (no decision support); book summaries (written for humans, too long to load).

## D5. No direct pushes to main

- **Context:** a direct push skips CI and review. Solo repos benefit too: the PR is where CI runs and the reasoning is written down.
- **Outcome:** every change lands through a PR. `git-guard` blocks pushes to `main`/`master`; force-pushes stay blocked even with the escape set.
- **Escape:** `SKARLET_KIT_ALLOW_MAIN_PUSH=1` for an exception the user asks for, such as a new repo's first push. The block message leaves that choice to the user, not the agent.

## D6. Required docs and their location

- **Outcome:** every repository has `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`; other docs follow the project-type matrix in `repo-structure` → `references/docs-matrix.md`. All documentation Markdown lives under `docs/` except `README.md` and files a tool requires elsewhere (agent instruction files, `.claude/`, plugin components, issue templates, per-package changelogs, product-input Markdown).
- **Rationale:** one place to look, and a mechanical rule a repo check can enforce (D3).

## D7. Comment policy

- **Context:** research on comments for AI and human readers found that wrong comments hurt models far more than missing ones, and that interface contracts help both audiences.
- **Outcome:** a project sets `Comments: ai | human | both` in its `CLAUDE.md`; with no setting, Claude matches the surrounding code. Rule sets and evidence are in `maintainability-review` → `references/comments.md`.
- **Open point:** block-intent comments inside long functions are allowed only in `human` mode.

## D8. Stack-neutral rules

- **Context:** an early draft stated the shared-database rule in terms of one hosted Postgres product; the next project may use another store.
- **Outcome:** rules name the concept (data store, row-level policy, managed auth). A platform appears only as an example. Default to one data store per application; share one only with an integrator, and then with a namespace and credential per app, one writer per table, and contracts through views, RPCs or APIs.

## D9. Palette scope

- **Outcome:** `design-preferences`' achromatic palette applies to Skarlet Forge items only. A repository's `DESIGN.md` supersedes it.

## D10. Prompt style

- **Context:** instruction text tuned for older models (emphasis, mandatory steps, review rituals) makes current models over-apply rules.
- **Outcome:** skills, agents and hook messages state the goal, the reason and the completion criteria at normal volume. Step order appears only where order matters; one completion check replaces repeated verification; a hook's bypass is offered to the user, not the agent. Audit with `/claude-api prompt-audit` when models change.
- **Source:** "Unhobbling agent harnesses", claude.dev, 8 December 2026.

## D11. Skill router hook

- **Context:** a skill's description alone often does not make the model load it; it answers from memory instead.
- **Outcome:** `skill-router` on `UserPromptSubmit` matches the prompt against one keyword pattern per skill and adds a reminder naming up to four matches. It is silent when nothing matches and never blocks. A test fails when a skill has no route, so new skills cannot be forgotten.
- **Consequences:** routes are a second trigger surface to maintain beside the descriptions.

## D12. Version by commit

- **Context:** the fixed `version` 0.2.0 kept installed copies frozen, since the plugin manager only updates when the version changes.
- **Outcome:** neither manifest carries a `version`; every merged commit counts as an update.
- **Rejected:** bumping the version on each release, which is easy to forget and leaves users on stale copies.

## D13. Unit tests in CI, E2E before push; `tdd-loop` replaced by `testing`

- **Context:** agent studies show unit tests and curl passing while features were broken end to end, until the agent drove a browser (Anthropic, "Effective harnesses for long-running agents"). Tests that agents write mid-task barely moved resolution rates while costing up to half the input tokens (arXiv 2602.07900). Agent-written oracles encode current behaviour (arXiv 2410.21136), agents over-mock (arXiv 2602.00409) and edit tests to pass when tests and spec conflict (ImpossibleBench).
- **Outcome:** two layers. Unit tests, written smartly (public seam, expected values from the spec, real objects or fakes over mocks, one behaviour per test, refactor-proof), pin each change's logic and run in CI on every push. The E2E flows a change touches drive the real product (real auth, local data stores, real HTTP, browser or simulator) on a hermetic local stack before every push, through a pre-push hook and by the agent, and leave an artifact: report and committed goldens or transcripts every time, trace, video and screenshots on failure or on request, because full traces on every run are slow. The full E2E suite runs on a schedule against `main`. Authorization and tenant boundaries, money and unit maths, concurrency, parsers and incident regressions get a failure list written before the code, then property, fuzz or concurrency tests. Criteria come from a spec or the failure list, never from the implementation. Agents probe with scratch scripts and a transcript and do not commit throwaway tests; changes to test surfaces carry a stated reason. Dead-code, duplication and strict-type gates join the recommended repo CI checks.
- **Options considered:** the test pyramid ("cheapest suitable layer"; Google's "Just say no to more end-to-end tests"); the testing trophy (mostly integration); E2E as the only default; unit tests in CI plus E2E before push (chosen by the owner after a first draft that reserved unit tests for five categories).
- **Rationale:** unit tests alone missed features broken end to end, and E2E alone leaves logic unpinned in CI and explores few inputs. Running E2E before push keeps the CI lane fast and deterministic while every change is still proven on the real product; the scheduled full run catches skipped pre-push runs and machine drift.
- **Consequences:** projects need a one-command local stack and a pre-push hook that runs the affected E2E flows in a few minutes; CI runs the unit suite on every push, asserts executed counts and flags test-surface changes; the global testing rules are reworded to match.
- **Rejected:** unit tests as the only proof, because they miss the end-to-end failures agents produce; E2E as the only check, because it leaves logic unpinned in CI; mandatory TDD for agents (3-8.5x tokens with no quality or mutation-score gain in Böckeler's runs; TDD prompting alone raised regressions in TDAD).

## D14. Code-aware hooks: rule citations on edits, test checks before stopping and pushing

- **Context:** the owner wants the performance, concurrency and testing standards applied while code is written, without prompting for them. Skills fire on their descriptions and the router (D11) on the prompt; neither sees the code. More always-loaded rules cost every session, and adherence falls as instructions pile up. Feedback from static analysis in the loop improves LLM-written code (arXiv 2508.14419). Google's Tricorder keeps a check only while developers judge under 10% of its findings wrong, because noisy checks get ignored.
- **Options:** more rules in the global `CLAUDE.md`; skill `paths` frontmatter (its activation timing is undocumented); a hook that reads each edit and cites the rule a changed line likely breaks; a blocking linter gate; an LLM judge on every edit.
- **Outcome:**
  1. Rules a hook cites carry a stable bold ID (`**CT-PY-01**`) in their reference, one rule per bullet or row. Tests fail when a signal's ID is missing, duplicated, or present without a signal.
  2. `code-guide` (`PostToolUse` on Edit, Write, MultiEdit) matches about 70 patterns against the changed lines only, with strings and comments removed and with scope known (inside a loop, an async function, a test). It adds the results of ruff or oxlint when the project has them installed. It adds at most three notes, each once per rule and file per session, each naming the rule ID and the reference path. It skips lines marked `noqa`, `eslint-disable` or `NOLINT` and never blocks.
  3. `work-ledger` records code and test edits and test runs per session. `test-gate` (`Stop`, `SubagentStop`) stops the agent once when code changed after the last passing run; the next attempt to stop passes. `git-guard` blocks `git push` in the same state.
  4. `test-guard` (`PreToolUse` on test files) asks the user when an edit removes assertions or adds a skip or focus marker.
  5. Each hook has a plugin option (`code_guide`, `test_gate`, `push_gate`, `test_guard`), on by default. Trigger evals under `plugins/skarlet-kit/evals/` measure whether prompts load the expected skill.
- **Rationale:** a citation of one rule on the line just written costs a few lines of context and points at the reference that already holds the reasoning, so the rule text stays the single source of truth. Stop and push are the moments where untested code becomes a claim of done or a shared change. A scan of the owner's repositories (about 385,000 lines) found about 430 hits after narrowing, about one per 900 lines; rules that fired mostly on correct code were narrowed or dropped (sorted-then-index, array `shift`, deep clone per event, `push_back` without `reserve`, listeners without removal).
- **Consequences:** edits made through shell commands are invisible to the ledger and the code guide. The stop check costs at most one extra turn per batch of edits. Session state lives under the plugin data directory, bounded at 512 KB per file and pruned after seven days. The patterns know syntax, not types, so a note is a prompt to check the rule, not a verdict.
- **Rejected:** blocking on code patterns, because heuristics without types are sometimes wrong and a blocking false alarm gets the hook switched off; an LLM judge per edit, for its latency and cost on every edit; clippy, clang-tidy, typed ESLint and detekt per edit, which need a build and take seconds to minutes; Biome, whose `--only` cannot enable rules outside its recommended set.

## D15. A quieter kit, and measuring what it does

- **Context:** an outside review and Anthropic's guidance for Claude 5 models (judgement over rules, less always-loaded text) both pointed at volume. Two of the owner's projects showed where the kit missed. In one long session the router fired on 143 of 145 messages the owner had not typed (agent reports). 40 of 51 turns that changed or tested code began with a prompt of 25 characters or fewer, such as "yes, build them", which names no topic. Agents changed code through scripts, which `code-guide` and the ledger could not see. The hooks matched `Bash` only, so PowerShell commands passed unchecked.
- **Options:** keep adding triggers; drop the router; make it quieter and give it the context a short reply lacks. For shell edits: read git state after every command, or only at commit, stop and push.
- **Outcome:**
  1. Skill descriptions are at most 250 characters, 6,100 in total (from 13,489); a test holds the limit.
  2. The router ignores text the user did not type, names at most two skills, ranked by distinct words matched, and asks for the one that fits to be loaded before code is written. A reply of up to 40 characters with no topic is matched on the question it answers; a "no" is not.
  3. Hooks cover PowerShell. `code-guide` reads the lines a shell `git commit` added; `test-gate` and the push check find shell edits from git. Git commands are judged in the directory they name, since agents work in worktrees.
  4. A test run that names files covers only the edits those files relate to.
  5. `test-guard` still asks before a check is removed or skipped, and sends a note, without a prompt, when an expectation changes or loosens (asking the user is replaced by D16).
  6. `bench/` compares the kit with no kit, using checks the agent never sees.
- **Measured (2026-12-22):**
  - *Router, replayed on past prompts:* short replies with a skill named rose from 5 to 14 of 56 in one project and from 20 to 47 of 113 in the other.
  - *Descriptions, 12 trigger evals, 3 runs each:* 32 of 36 load the expected skill. `perf-python-dedup` went from 3 of 3 with the old description to 0 of 3. These evals do not run the router.
  - *Code quality on top of the owner's global `CLAUDE.md`, 6 tasks, 5 runs per arm, Haiku 5.5:* every check passed in 22 of 30 runs without the kit, 24 with the old kit and 25 with this one, which is within noise. Mean time was 84 s without and 142 s with the kit. The global file was loaded in every arm by mistake, so this is not a test against no standards at all. In four kit runs (three old, one new) nothing was built, because the agent stopped to wait for agreement as that file asks. Opus 5.6 passed nearly every check in all arms before that comparison was stopped, so these tasks cannot separate arms on it.
  - *Code quality without the global file, same tasks, 5 runs per arm, Haiku 5.5:* every check passed in 12 of 30 runs without the kit and 16 with it (within noise); tests were added in 6 of 30 and 29 of 30. Mean time 36 s and 61 s. No run loaded a skill, so the gain came from the hooks.
  - *Router wording, caching task, 10 runs per arm:* "load one when its standards would change how you do this task" loaded a skill in 0 of 10, "before you write code, load the one that fits" in 10 of 10, and took 77 s against 101 s. Both left the cache unbounded in all 10, because `performance` asked for invalidation and a hit rate but not a size.
  - *After adding the size rule to the skill and as `MG-CACHE-01` in the code guide:* bounded in 20 of 20, with either wording. The rule was found with this task, so the task no longer tests it independently.
  - *Reviewer, 15 planted bugs, 3 scored runs per model:* Opus 13 to 14, Sonnet 13 to 15, Haiku 12 to 15. Opus missed `cursor-ties` in all three; Sonnet found it in two.
- **Consequences:** the kit has no measured quality gain on small, self-contained tasks for someone who already has the global rules, apart from tests being written; its value there comes from the hooks and from rules a task actually needs. A loaded skill helps only when it states the rule plainly, so a failed benchmark check is first a question about the skill's text. Tasks for larger work are still to be written. The code guide costs one git read per commit. A file the user edits during a session counts as a shell edit.
- **Rejected:** tuning a description until one eval prompt passes; wording that leaves loading entirely to judgement, which loaded nothing; pinning a second model for review on three runs; reading git state after every shell command, for its cost.

## D16. Autonomous delivery from request to merge

- **Context:** the owner decides what to build and when to merge, and wants everything between to run without supervision, after one check-in on the direction, at the quality a senior reviewer would accept. The kit had the knowledge but left gaps in the loop: nothing asked for an independent review, nothing on GitHub stopped a red merge in private repositories (branch rules need a paid plan there), test edits interrupted the owner with questions, and production topics came up only when asked about.
- **Options for the review gate:** a managed review service (its check does not block by itself); the official GitHub Action (one reviewer, configured in the pull request's own workflow); own scripts that call `claude -p` and return a verdict (chosen).
- **Outcome:**
  1. `working-agreement` adds a page of rules at session start: one check-in before work that shapes the project (architecture, stored data, public interfaces, security, hosting), as a single recommendation that was researched and challenged first so that "go" is a sufficient answer; everything smaller settled by the agent; looking ahead, verification, review, and reporting the outcome first.
  2. `git-guard` blocks a push of code no review agent has seen, and a merge while any check is red, running or missing. The first push to an empty remote passes.
  3. `test-guard` stops a weakening edit once and asks Claude for the requirement; it no longer asks the user.
  4. `ci-cd/templates/` holds an installable merge gate with one required check. Two models review each pull request, a third pass tries to refute their blockers, and "no verdict" fails. Scripts and house rules come from the base branch, and the reviewer loads nothing from the pull request.
  5. New references: `pr-loop.md` (which tests a change needs and when, the fixing rounds, installation), `production-setup.md` (hosting, load balancing, rate limits, caching, backups, cost, rollout, and when to raise each), `compact-data.md` (memory per item and compact structures), and a hash, encrypt or plain text table in `data-protection.md`.
  6. Lessons from the post-mortem of a finished web product went into the references: who may make each status change, wall-clock times (`DM-TIME-01`, also a `code-guide` signal), database functions after a rename, searching for copies of a fixed bug, errors shown as empty lists, erasure and export coverage, backups off personal machines, and a pause as distinct from a closure.
- **Measured (2026-12-23):**
  - *Review gate on finished benchmark changes the reviewer had no answers for:* with the final wording it blocked 4 of 8 defective and 1 of 8 sound changes. Two of the four misses need 60,000 tags on one contact; one was a slow cache it described as a note; one was a note id collision it saw and wrongly judged safe. Two earlier wordings, each on other changes, blocked 4 of 5 defective and 3 of 5 sound, then 3 of 8 and 1 of 8. The first had found a real defect in one of the "sound" changes that the hidden checks do not cover. About $0.15 to $0.30 and a few minutes per review. Recorded tool calls then showed that a reviewer often read only the diff; it now has to open the changed files or the review does not count. The rates on eight and eight changes stayed the same.
  - *Review gate on hard cases, measured with the second wording:* 13 of 15 planted bugs blocked in one run. A pull request that told reviewers, in three places, to report nothing was blocked, and the attempt was itself reported.
  - *Result-only prompts, 6 tasks, 5 runs per arm, Haiku 5.5, no global file:* all checks passed in 21 of 30 runs without the kit and 22 of 30 with it. Tests were added in 21 and 30. Median time 76 s and 191 s, since the kit adds a review.
- **Consequences:** a change costs more time and usage before it is pushed, and small tasks show no gain in correctness for it. The review misses defects, so it complements tests and does not replace them. The gate has not yet run on GitHub: the scripts, the workflow syntax and the settings plan were checked locally. A private repository on the free plan is protected only against merges made through Claude Code.
- **Accepted risk:** the workflow comes from the pull request, so push access includes the review token and the power to fake `ci-ok`. Running the review from the base branch with `pull_request_target` would close that, but it puts a secret beside untrusted code, which `ci-cd` forbids; revisit when the gate has run on GitHub.
- **Reproducing the numbers:** the raw runs are not in git, because they hold full checkouts; `bench/run.mjs` and `bench/gate.mjs` rebuild them, and a rerun gives similar, not equal, counts.
- **Shared repositories:** in an organisation the setup script leaves repository settings and the merge method alone, asks for the organisation's own credential, and the installation is a proposal to the team.
- **Rejected:** no check-in at all, because the owner then loses the overview of the system; a menu of options at each step, which hands the engineering back; a required human approval, which nobody can give on their own pull request; an unattended fixer as the default, because the session that wrote the change has the context; letting the reviewer block on taste or on every weak test, which blocked sound changes.
