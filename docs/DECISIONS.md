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
