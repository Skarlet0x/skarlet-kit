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
| D17 | 2026-12-23 | Accepted | Testing | Tests that can fail: required journeys, planted faults, wider inputs, six more test patterns | Extends D14 |
| D18 | 2026-12-23 | Accepted | CI | Pipelines fitted to the project and run on changes; no nightly runs by default | Amends D13, D16 |
| D19 | 2026-12-23 | Accepted | Delivery, evidence | Whole-app benchmark; build the least that does all of it; a written specification is already agreed | Extends D15; amends D16 |
| D20 | 2026-12-23 | Accepted | Delivery, review | A repeated mistake becomes a check; boundaries shown in paths; excuse comments are findings | Extends D14, D19 |
| D21 | 2026-12-24 | Accepted | Delivery, review, evidence | A lighter path: one reviewer, must-fix or can-wait, no wait on a written specification | Amends D16, D19 |
| D22 | 2026-12-25 | Accepted | Skill content, testing | The kit keeps lists, low-level rules and proof; ways of working are left to the model | Amends D4, D15 |
| D23 | 2026-12-25 | Accepted | CI, review | Tests are proven, risky changes attacked, red rounds fixed automatically; one review per change | Amends D16, D21 |
| D24 | 2026-12-25 | Accepted | Security | Security rules cited while code is written | Extends D14 |
| D25 | 2026-12-26 | Accepted | Delivery, review | A to-do list for each kind of work, shown when it starts and checked in review | Extends D16, D22 |
| D26 | 2026-12-27 | Accepted | Skill content, triggering | A checklist and a problem-to-solution table for each type of app | Extends D25 |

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

## D17. Tests that can fail

- **Context:** the testing skill said which layers to use and how to keep them stable. It said less about whether a green test means anything. A post-mortem of a finished web product showed well-tested code with bugs that no test was able to notice, and published studies show the same pattern.
- **Options:** raise coverage targets; require mutation testing everywhere; ask for evidence that the important tests fail when the product is broken (chosen).
- **Outcome:**
  1. `testing/references/journeys.md`: a list of required journeys that CI compares with the report, what a journey that writes must check, a table from typical bugs to the test that catches them, and five faults to plant in the local stack.
  2. Unit tests: widen the inputs before adding assertions, where expected values come from when the spec is thin, status tables with every refused cell tested, failing dependencies, and which technique fits which problem.
  3. A generated test that fails is a finding. It is decided against the spec and reported, never dropped.
  4. Six new `code-guide` patterns: `TS-08`, `TS-09`, `JT-01` to `JT-04`.
  5. Corrections: one time zone for the whole stack hides conversion bugs, so one journey uses three; claims about studies now carry their scope.
- **Checked:** the patterns were run over 625 test files with about 14,700 assertions from other projects. They reported 8 lines, all of them checks that accept any error or any call. The Playwright patterns had no match there, so only the unit tests cover them. A seventh pattern, the same call on both sides of an assertion, was dropped because it hit legitimate tests of repeatability.
- **Not measured:** whether the new rules lead to fewer defects.
- **Consequences:** a new journey takes longer to finish, since it has to be seen failing. The list of journeys is one more file to keep current; CI reports when it is out of date.
- **Rejected:** a coverage threshold, because a line can run without being checked; mutation testing for all code, because of its running time and equivalent mutants.

## D18. Pipelines fitted to the project, run on changes

- **Context:** the kit gave one pipeline for every project, with the full end-to-end suite nightly. Applied to an Android app without a web version, it proposed a nightly run nobody needed.
- **Options:** keep nightly as the default with exceptions; run the full suite on every pull request; run it on the merge to `main` (chosen).
- **Outcome:** `ci-pipelines.md` starts with a table per project type: what runs on the pull request, on the merge and before a release, and what to leave out. A timer is allowed only when a result can change without a commit and somebody acts on it, and the owner is asked first. The nightly wording is gone from `ci-cd` and `testing`.
- **Checked (2026-12-23):** asked to plan CI for a small Android app without a web version, Sonnet proposed a nightly run in 2 of 2 tries with the old text and in 0 of 2 with the new one.
- **Consequences:** a full-suite failure shows after the merge and is tied to one change, so it is fixed or reverted before the next one. Tests that fail only now and then are seen less often than with a daily run.
- **Rejected:** the full suite on every pull request, because emulators and large browser suites break the ten-minute budget.

## D19. Whole services as the test, and building less

- **Context:** the small coding tasks in `bench/` could not show whether the kit helps with a complete service, or what kind of mistakes remain.
- **Options:** more small tasks; judge real repositories by hand; complete services with hidden checks and a blind review (chosen).
- **Outcome:** `bench/apps/` lets an agent repair a service with planted defects or build it from its description. Hidden checks score behaviour. A reviewer that does not know the arm lists bugs and design problems, and a second pass refutes what it can. `studio` is used to improve the kit. `teamnotes` was held out until its findings were seen on 2026-12-24; `halden` replaced it, and the tools print only counts for it.
- **Measured (2026-12-23, Sonnet 5.5, builds only, two per service and arm):**

| Arm | Bugs and design problems | High severity | Program lines | Cost | Minutes |
|---|---|---|---|---|---|
| No kit | 13 | 5 | 494 | $0.49 | 5 |
| Kit before this change | 8 | 1 | 652 | $2.10 | 16 |
| Second version | 7 | 2 | 726 | $2.94 | 19 |
| Third version | 10 | 1 | 815 | $2.75 | 21 |
| Fourth version | 11 | 2 | 646 | $1.65 | 9 |
| Fifth version | 8 | 2 | 612 | $1.59 | 9 |

  With repairs included (eight runs per arm), no kit left 28 problems, 13 of them high; the kit before this change 17 and 3. Nearly all runs passed the hidden checks in every arm, so those no longer separate the arms. One build of the earlier kit did not start, because the agent had made a setting mandatory that the specification does not name.
- **What it changed in the kit:**
  - The router reads a project document the request points at, because "build what this document describes" named no topic and no skill was loaded before the code was written.
  - A written specification counts as agreed: no added restriction, no changed answer, and new settings have safe defaults.
  - Build the least that does all of it. In the runs on `studio`, about two thirds of the bugs left with the kit were in parts nobody had asked for, such as limiter tables, lock files and backup schedules. Production topics are now raised instead of built unasked.
  - The author tries to break the code before asking for a review, a bug finding names the failing input, and the second look covers risky fixes only.
- **Checked on small tasks (Sonnet, `bench/run.mjs --outcome`):** building less costs nothing there: 33/33 basic and 36/42 deeper checks both before and after (18 runs per arm), at the same price. Both missed the same two checks in 6 of 6 runs, which led to two more patterns in `code-guide`. EH-02 (a dead service recorded like one bad item) moved its check from 0 of 6 to 5 of 5. CT-PY-01 and CT-JS-01 now also see a list held in a field: 2 of 5, and in the other three runs the hint fired and was not followed. On 1,709 files of other projects the new patterns fired three times.
- **Judge repeatability:** the same four services reviewed twice gave 8 and 9 problems, at most one apart per service.
- **Limits:** four builds per arm cannot tell the kit versions apart by problem count; only the gap to no kit and the drop in time and cost are large. The judge is a model. The proxy-address sentence in `security-gate` was added after the last run and is unmeasured. Opus results are in D21.
- **Rejected:** a second full review after every fix (more cost, no measured gain); adopting large skill collections, because more instructions cost more without a measured benefit.

## D20. A repeated mistake becomes a check

- **Context:** in the small-task runs (D19) the hint about a slow duplicate check reached three agents that kept their code. An instruction can be set aside. Lauren Tan describes the same experience at about 3,000 pull requests a month: each failure mode she sees becomes a lint rule or a safer API.
- **Decision:**
  - The second time a mistake turns up in a project, the agent makes it impossible: by design if it can, else with a lint rule or test whose message says what to do instead.
  - Code that may only run in one place, or must not do something, says so in its path, and a rule enforces it.
  - A comment admitting that the proper fix was skipped is a review finding about the code.
- **Why no hook for excuse comments:** the pattern matched nothing in 2,404 files of other projects, so a check on every edit would cost attention without a return.
- **Rejected:** allowing only comments that carry a link (short reasons prevent wrong changes); formal verification by default (costly, and too rigid while a product is still changing); running checks only on the author's machine (the merge gate relies on CI).
- **Limits:** the source is one engineer's experience. The effect of these rules has not been measured.

## D21. A lighter path through review

- **Context:** built with Opus 5.6, version eight of the kit cost four to five times as much as no kit and took four to six times as long, without fewer problems overall. Most of that came after the first review started: two reviewers, second looks, and fixes for findings that could have waited.
- **Options:** keep the full path; drop the review; one review with a clear limit on what follows (chosen).
- **Outcome:**
  - `code-reviewer` runs once on the finished change and covers security. `security-auditor` joins only for a sensitive change too large for one reader, or when an audit is asked for.
  - The report has two groups, "Must be fixed" and "Can wait". The author fixes the first with the smallest change and a test that failed before it, and names the second.
  - With a written specification the agent gives a short overview and carries on. It waits only for an answer to an open choice that is costly to reverse.
  - The test check ignores scratch scripts outside any repository.
  - The login-limit advice in `security-gate` was itself a cause of findings: counts per account now live with the account, and an IPv6 visitor is counted by the first 64 bits.
- **Measured (2026-12-24, builds only, blind review by Opus 5.5).** Problems are bugs and design problems, serious ones in brackets. "New" is version nine on `studio`, and version ten, which adds the login-limit correction, on `halden`.

| Service, model | No kit | Version eight | New |
|---|---|---|---|
| `studio`, Opus 5.6 | 2 builds: 4 (0), $0.98, 4 min | 2 builds: 1 (0), $5.12, 18 min | 4 builds: 7 (1), $3.23, 16 min |
| `teamnotes`, Opus 5.6 | 2 builds: 3 (0), $1.63, 7 min | 2 builds: 8 (0), $7.36, 42 min | not run |
| `halden`, Opus 5.6, first review | 3 builds: 0 (0), $1.27, 6 min | 2 builds: 2 (0), $5.51, 25 min | 3 builds: 1 (1), $3.10, 18 min |
| `halden`, Opus 5.6, second review | 0 (0) | 0 (0) | 1 (1) |
| `studio`, Sonnet 5.5 | 1 build: 4 (1), $0.44, 3 min | 3 builds: 5 (0), $1.85, 12 min | 3 builds: 4 (1), $1.19, 10 min |
| `teamnotes`, Sonnet 5.5 | 1 build: 4 (2), $0.49, 3 min | 3 builds: 10 (2), $1.58, 10 min | not run |
| `halden`, Sonnet 5.5 | 3 builds: 8 (1), $0.70, 5 min | 2 builds: 1 (0), $1.77, 9 min | 3 builds: 2 (0), $1.20, 7 min |

  Cost and minutes are averages per build. All builds passed every hidden check except on `teamnotes`: Opus 47 of 48 without the kit and 46 of 48 with version eight, Sonnet 70 of 72 with version eight.
- **What this shows:**
  - The new path costs 32 to 44% less than version eight. No loss of quality is visible, but the samples are too small to rule one out.
  - With Sonnet 5.5, builds with the kit had fewer problems per build. Seven of the eight problems without it on `halden` came from a single build.
  - With Opus 5.6, the kit showed no quality gain on services of this size, at about two and a half to three and a half times the price of no kit.
- **Limits:**
  - One to four builds per cell.
  - The eight Opus builds of `halden` were reviewed twice by accident, because two runs shared a results file. The two serious problems were each reported by one review and missed by the other, so a difference of one or two problems means nothing. The runner now gives each run its own file, and the judge refuses repeated builds.
  - The benchmark is a new, small, fully specified service. It does not cover changes to a large existing codebase, an unclear request, or a release.
- **Rejected:** dropping the review, because its value on larger work is unmeasured; tuning further on `studio`, because the differences left are smaller than the noise.

## D22. Lists, low-level rules and proof

- **Context:** a study with parts of the kit removed (`studio`, four builds per variant for each of Sonnet 5.6 and Opus 5.6) showed what the parts are worth. Average cost per build, all problems and serious problems over eight builds, and planted faults the tests missed:

| Variant | Cost | Problems | Serious | Missed by tests |
|---|---|---|---|---|
| no kit | $0.82 | 12 | 3 | 17 |
| kit without the review agent | $1.38 | 9 | 1 | 14 |
| lean text | $1.89 | 10 | 0 | 7 |
| full kit | $2.17 | 14 | 3 | 12 |

  More text did not give better software. Current models design and write well without instruction; they forget protections nobody asked for, and they do not check whether their tests would notice a bug.
- **Options:** keep the full text; reduce the kit to hooks; keep what a model does not supply by itself (chosen).
- **Outcome:**
  - Skills and the working agreement hold lists of what must be covered, traps with their reasons, numbers for latency and memory, and ways to prove a result. Method, intake questions and repeated pitfalls are gone; the depth stays in `references/`. All `SKILL.md` files together went from 250 KB to about 146 KB.
  - `testing` starts from inventories: routes, roles, settings, statuses and migrations are listed by code, and a new one without a test fails. `deep-checks.md` covers attack tests, random operations against a model, failures planted in dependencies, growth, memory and old against new.
  - The working agreement asks for the protections every public service needs, such as slowing down repeated wrong passwords. Sonnet left that limit out in 5 of 12 builds with earlier versions, and in 0 of 12 with the clearer rule. The rule was only tried on `studio`.
  - The test check compares content: code put back to what a passing run has seen counts as tested, so an agent that breaks its code on purpose is not stopped for repairing it. When it does stop the agent, it asks for the complete report again, because the last message is what the person reads.
- **Rejected:** adopting other public skill collections: none improved results in a trial. A rule to read the file's history before a fix: no gain in 48 reviews.
- **Check afterwards:** whole-app builds with the kit before and after this change, three per app and model (Sonnet 5.6 and Opus 5.6), read by a reviewer that did not know the version:

| App | Kit | Builds | Cost | Hidden checks failed | Bugs | Design | Missing tests | Serious |
|---|---|---|---|---|---|---|---|---|
| `studio`, `teamnotes` | before | 12 | $2.42 | 8 | 7 | 9 | 22 | 1 |
| `studio`, `teamnotes` | shortened | 12 | $2.63 | 2 | 12 | 3 | 27 | 4 |
| `halden` (holdout) | before | 6 | $2.26 | 0 | 0 | 3 | 8 | 0 |
| `halden` (holdout) | final | 6 | $2.51 | 0 | 3 | 0 | 11 | 0 |

  The shorter text lost nothing the hidden checks can see, but it made builds neither cheaper nor clearly better, and it had more bugs in both rows. The numbers are too small to settle that. One serious bug followed the kit's own advice for a full limiter table (one counter shared by all new visitors), which let an attacker lock everybody out. The final version replaces that advice with a fixed array of counters and adds a rule on shared caps; the holdout ran with it. The findings on `teamnotes` led to these rules, so it is a tuning app from now on. The checks in the pipeline (D23) are not part of these numbers.
- **Limits:** on ten past fixes from a large private desktop application, Opus 5.6 solved five with the kit and five without, at $2.30 and $1.65. The kit's value on such work is not shown.

## D23. Proof, an attacker and an automatic fixer

- **Context:** the gate relied on the author to fix findings, on reviewers to guess whether tests mean anything, and the same change was reviewed before the push and again in the pull request.
- **Outcome:**
  - `test-proof.mjs` puts the old code back, which must turn the tests red, then plants small faults in the changed lines. Unnoticed faults go to the reviewers and do not block by themselves, because some change nothing that matters.
  - A third reviewer plays the attacker when a changed file is about access, money, uploads or an entry point. It looks at whole files: a missing check leaves no word in the diff.
  - `pr-fix.yml` answers a red round with a patch, at most three times. Writing, testing and pushing are separate jobs, so none holds a credential and runs code of the pull request. The patch may add to tests but not change a line of an existing one, and may touch source, tests, styles, SQL and documentation only: `package.json`, hooks and settings are for a person, because a machine acts on them by itself. An audit of the first version got three such changes past it, which is why the rule names what is allowed instead of what is not.
  - One review per change: `git-guard` asks for one before a push only where the protected branch has no review job.
  - The security job also scans the change for known insecure patterns.
- **Consequences:** one more secret, a deploy key, because a push with the workflow's own token starts no checks. Three rounds cost up to three reviews and three fixes. A person still merges.
- **Rejected:** a personal access token (reaches every repository of its owner); blocking on every unnoticed fault (equivalent faults would block sound changes); a fixer that runs the tests itself (it would run code of the pull request beside a token).
- **Checked:** the scripts have unit tests, and on a local repository with a planted missing owner check the reviewers found it, the attacker joined, and the fixer closed it with tests that pass. On GitHub, the `test` and `security` jobs ran and passed in a private trial repository (2026-12-26); the first run showed the scanner refusing `test-proof.mjs` itself, whose shell call is now marked as reviewed. **Not checked:** `integrity`, `proof`, `review` and the fixer on GitHub, and the push with a deploy key starting a new round. The install steps in `pr-loop.md` prove them on throwaway pull requests.

## D24. Security rules while writing

- **Context:** `code-guide` cited rules on speed, memory and concurrency, and none on security. In 5 of 32 benchmark builds a sign-in limiter could be reset by flooding it with other names, a flaw that follows from bounding its memory in the obvious way.
- **Outcome:** fourteen security rules in `security-gate` → `code-traps.md`, cited on the line that likely breaks them, plus one for HTTP calls without a timeout and one for timers nobody can stop. The memory rule on bounded caches now names the exception for limiters.
- **Checked:** each rule has a case that must match and one that must not. Over about 2,500 files of existing private projects the sixteen rules gave 12 hits, most of them harmless on reading; rules that misfired were narrowed.

## D25. A to-do list for each kind of work

- **Context:** what a server or a route needs besides its feature was spread over the skills and the release check. Validation on the server and rate limits came up while writing; logging, error tracking, monitoring and alerts only when somebody named them or at the release.
- **Options:** longer skills; a second stop before finishing; lists that appear when a kind of work starts (chosen).
- **Outcome:** eighteen lists of at most a dozen lines in one file. A hook shows the fitting ones on a request to build something, reading a document the request names, and when new code shows the kind, once per session and agent. The local reviewer and the pipeline's reviewers get the lists for the change and look for the code and the test behind each line. A gap blocks when the reviewer can say who suffers from it. What a project needs once, such as error tracking, is a note and never blocks.
- **Consequences:** whoever adds a kind adds one entry and two test cases. List lines count as asked for, unless they change an answer the specification promises. Accounts at outside services stay the owner's decision: the agent prepares its side and names what is not in place.
- **Rejected:** stopping the agent until each line is answered: it invites empty ticks, and the independent review sees the code.
- **Checked:** each kind has a case that must match and one that must not. A scan of about 2,050 product files of existing private projects showed wrong matches for routes, payments and models, which were narrowed. `studio` was then built three times per version by Sonnet 5.6, and a model that did not know the version compared code and final message with 33 lines of four lists:

| Kit | In the code | Partly | Named to the owner | Missing | Cost |
|---|---|---|---|---|---|
| without lists | 9.0 | 15.3 | 1.0 | 6.7 | $1.17 |
| lists, first version | 10.7 | 16.7 | 1.7 | 3.0 | $1.37 |
| lists, final version | 21.3 | 10.0 | 0 | 0.7 | $1.54 |

  Averages per build; one line did not apply. The first version came too late (the request only named a document), stood against the rule to build nothing unasked, and allowed silent gaps. All final builds passed every hidden check, and the blind review found one bug in three builds against two before. The code grew by about a third. **Limits:** one app and one model, measured with the same lists the agents were given; three builds do not show an effect on bugs. An independent review afterwards found five defects, each now a test: a carriage return in a pull request could hide code from the lists and from the printed diff, lockfiles counted as code, one slow pattern, lists repeated when state could not be written, and left-over lists answering an unrelated question. Lists also return after a compaction, which drops them from the context.

## D26. A checklist and a cheat sheet for each type of app

- **Context:** the lists of D25 follow the kind of work, such as a route or an upload. What belongs to a whole type of app (the withdrawal function of a shop, the store rules of a phone app, the 30-second life of an extension's worker) had no place, and neither had the way from a problem to its fix, such as slow reads or write spikes.
- **Options:** more lines in the lists of D25; a table inside `architecture-review`; one file per type of app in a skill of its own (chosen).
- **Outcome:** `app-types` holds 14 files, each with a checklist by stage and a table: problem, what to look at first, solutions from cheapest to dearest, and when the usual answer is wrong. Its index adds one table for load and speed that fits every server. The `todo` hook names the file when a request, or the document it points at, starts such an app; `skill-router` names the skill for problems such as write spikes.
- **Consequences:** laws, store rules, prices and versions in these files age. Each file states the day it was checked and links the page, and the reader is told to open it first. One more skill description loads in every session.
- **Rejected:** showing the checklists in the hook itself: a file is about 2,500 tokens, and the request often turns out smaller than its words. Naming the file on edits: code shows the kind of work, not the type of app.
- **Checked:** the sources were read for the kit on 2026-12-27, and two reviewers who had not written the files compared the riskiest claims with the original pages and judged the order of the solutions. They found more than 50 points, mostly missing conditions and advice that is unsafe when followed literally, and these were corrected. A third reviewer tried about 200 requests against the hook: the first version answered bug reports and work inside an app, and missed plain requests such as "I need a website for my bakery". It now needs a request to make something whose last word is the app; requests in other languages than English are mostly not recognized. Tests cover recognition with matching and quiet cases, the shape of each table and that each source number exists. **Not measured:** whether apps built with the files turn out better.
