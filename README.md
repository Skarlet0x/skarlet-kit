# skarlet-kit

Personal engineering standards as Claude Code skills. One install per machine, and every project gets the same decision knowledge and the same gates.

Architecture and design decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DECISIONS.md](docs/DECISIONS.md).

## Install

```
/plugin marketplace add Skarlet0x/skarlet-kit
/plugin install skarlet-kit@skarlet-kit
```

Then restart Claude Code. Updates come through git — re-run `/plugin` to pull them.

## Why skills instead of markdown

Everything in a `CLAUDE.md` is in context on **every turn**. A 500-line standards document there buries the signal and degrades accuracy on every trivial question.

Skills load only when their `description` matches what you are doing. That is the whole architecture:

| Layer | Loads | Holds |
|---|---|---|
| `CLAUDE.md` | always | at most 100 lines (aim for 50): stack, commands, hard rules |
| Skill | when triggered | the standard itself |
| `references/` | when the skill reads it | the long tail |

So a skill's description is the most important line in it. It is the trigger.

## What a skill holds

Each skill is a decision map for its domain, written for Claude rather than for a human reader: it assumes Claude's pre-trained knowledge and adds what Claude would get wrong or not know to prioritise.

- `SKILL.md` (about 120 lines): intake questions, decision points with defaults, gates, pitfalls, and the review output format.
- `references/`: the domain knowledge distilled from the sources, each file ending in a **Detect** section (symptom, check, cause, fix) so a review can find problems, not only describe good practice.
- Playbooks: step-by-step runs for common tasks (an ML preprocessing pipeline, an LLM threat model, a schema migration).

"Checkable" applies to gates and Detect rows; the rest is decision support.

## Four mechanisms, chosen by what enforces them

A standard written as prose only works if the model reads it and follows through. Some of these standards are too important for that, and a few don't need a model at all — so the kit uses four things, and the choice between them is the design decision:

| | Enforced by | Costs | Use for |
|---|---|---|---|
| **Skill** | the model noticing it applies | nothing until it fires | judgment — most of this kit |
| **Agent** | you, when you dispatch it | a separate context | a review pass over a body of work |
| **Hook** | the harness, on prompts and Claude's tool calls | ~nothing, it's a script | a rule about Claude's actions with a mechanical verdict, or a nudge to load a matching skill |
| **Repo check** | the project's CI, on every PR | one CI job per project | a rule about the repository that every contributor must meet, such as the doc-location check in `repo-structure` |

The dividing line for a hook is narrow and worth stating: **if you cannot write the pass/fail condition as code, it is not a hook.** Commit-time secret scanning qualifies. Contrast checking does not — a ratio needs a *pair*, and no stylesheet scan knows which foreground renders on which background, which is why `a11y-contrast` is still a skill and always will be.

## From request to merge

The kit is set up so that an agent carries a change all the way and the developer decides what to build and when to merge:

1. **Agree on the result.** Product questions come with a recommendation; engineering choices are made, applied and recorded in the project's decision log.
2. **Build and prove it.** Tests come with the code, and the affected journeys run on a local stack before pushing.
3. **One independent review.** Where the merge gate is installed, it happens there; elsewhere a review agent with fresh context reads the diff before the first push. Its findings are resolved either way.
4. **Gate.** The pull request runs tests, journeys, security checks, a check that tests were not weakened, a proof that the tests notice faults in the change, and a review by two models, joined by an attacker for risky code, whose findings another pass tries to refute. A red round gets an automatic fix, up to three times. One required check, `ci-ok`, covers them all.
5. **Fix loop.** The session reads what failed, fixes the cause, and pushes again until everything is green or three rounds have passed.
6. **Merge and watch.** Merging with a red, running or missing check is blocked. The release is verified after deploy.

The gate files are in `plugins/skarlet-kit/skills/ci-cd/templates/`, and `ci-cd` → `references/pr-loop.md` says how to install them. Ask "set up the merge gate for this repo". Three steps are yours: creating the review token (`claude setup-token`, `gh secret set CLAUDE_CODE_OAUTH_TOKEN`), creating the deploy key for the automatic fixes, and approving the repository settings that `setup-repo.mjs` shows first. GitHub protects branches of private repositories only on a paid plan; without it, only the kit's own merge check stands in the way.

## Agents

Each one is a thin wrapper over the skill of the same subject — same checklist, but in an isolated read-only context that hasn't already agreed with the design. Dispatch them for a body of work; ask the skill for a line of code.

| Agent | Wraps | Dispatch when |
|---|---|---|
| `security-auditor` | `security-gate` | "audit this branch", pre-release sweep, a large change to sign-in, permissions, payments, personal data or uploads |
| `code-reviewer` | `maintainability-review`, plus `security-gate` for sensitive or public code | "review this PR", the review before a push |
| `architecture-reviewer` | `architecture-review` | a design doc or RFC, auditing a codebase's shape |

All three are read-only by instruction (their tool set includes Bash, so this is not enforced) and report scope alongside findings — a clean report that doesn't say what it covered is worthless. They use `model: inherit`; pin one in the agent file if you want a specific model for review.

## Hooks

Seven hooks. All are on by default. These parts turn off with a plugin option (`/config`, or the dialog when the plugin is enabled): `working_agreement`, `code_guide`, `test_gate`, `test_guard`, and in `git-guard` `push_gate` (untested push), `review_gate` (unreviewed push) and `merge_gate` (merge without green checks).

`working-agreement`, at session start, adds a page of rules for autonomous work: check in once before work that shapes the project, with a researched and challenged proposal that only needs a "go", settle everything smaller, raise product questions with a recommendation, look ahead to what production needs, verify before saying done, have the change reviewed, report the outcome first.

`skill-router`, on `UserPromptSubmit`, closes the gap between *installed* and *used*. A skill's description alone often doesn't make the model load it: it answers from memory instead. The router matches the prompt against one keyword pattern per skill and adds a short note naming at most two matching skills and asking for the one that fits to be loaded before code is written. Only words the user typed count: pasted text, code blocks, task notifications and interruptions are ignored. A short reply such as "yes, build it" is matched on the question it answers. It says nothing when nothing matches, and never blocks a prompt. A test fails if a skill has no route, so a new skill can't be forgotten.

`git-guard`, on `PreToolUse` for `Bash` and `PowerShell`. It bails out immediately on anything that isn't a git commit, a push or a merge through `gh`, so the cost on every other command is a process spawn.

- **Blocks a commit** whose diff carries an AWS key, a private key block, a GitHub/Slack/Stripe/Google/Anthropic/OpenAI/Hugging Face token, a service-role JWT, or a staged `.env`. `.env.example` and friends pass. `git commit -am` is scanned too, since `-a` otherwise sweeps past a staged-only check.
- **Blocks a push to `main`/`master`.** Every change lands through a branch and a PR, so CI runs before `main` moves. The first push to a remote that has no branch yet passes. For any other one-off the user wants, set `SKARLET_KIT_ALLOW_MAIN_PUSH=1`.
- **Blocks a force-push to `main`/`master`** even with that variable set. `--force-with-lease` and force-pushing any other branch are allowed.
- **Blocks a push while code is untested:** when this session changed code, through a file tool or the shell, that no passing test run has covered since. Only files of the repository being pushed count. Tag-only and delete pushes pass. The user can set `SKARLET_KIT_ALLOW_UNTESTED_PUSH=1` or turn off `push_gate`.
- **Blocks a push of unreviewed code:** when code files changed since the last push and no review agent has looked at them, unless the protected branch on the server already has the review job, which then does it. Fixing the findings needs no second review.
- **Blocks a merge that is not green:** `gh pr merge` while a check is red, running or missing, `--admin`, and merging through `gh api`. A repository without workflows passes.

`code-guide`, after each Edit, Write or MultiEdit, and after a `git commit` for code that scripts or `sed` wrote, reads the changed lines and cites the rule a line likely breaks, by ID and reference path: a membership test on a list inside a loop, `pop(0)` on a list, `iterrows`, a blocking call inside an async function, an `await` per item, uncapped `Promise.all` or `asyncio.gather` fan-out, a fire-and-forget task, a query or request per item, a swallowed exception, a weak or float-exact assertion, a fixed sleep or a real host in a test, and about sixty more across Python, JavaScript/TypeScript, Rust, Kotlin, C and C++. When the project has ruff or oxlint installed, their matching rules are added. At most three notes per edit, each once per rule and file per session; lines marked `noqa`, `eslint-disable` or `NOLINT` are skipped. It never blocks: the note asks Claude to read the rule and apply it where the input can grow.

`todo`, on a request to build something (or the document it names) and after each edit, recognises the kind of work that starts (a server, a route, sign-in, stored data, a screen, an upload, a payment, a job and ten more) and shows its to-do list once: server-side validation, limits, logging, error tracking, monitoring and alerts, audits, latency, memory and the tests they need. The reviewers get the same lists and check the change against them. Read them with `node plugins/skarlet-kit/skills/ci-cd/templates/scripts/todo-lists.mjs <kind>`; option `todo_lists`. A request that starts an app also names the file for that type of app from the `app-types` skill: its checklist and its cheat sheet from problem to solution.

`work-ledger` records each code and test edit and each test run. `test-gate`, when Claude or a subagent finishes, stops it once if code changed that no passing run has covered since, and asks for the tests or a stated reason none apply; the second attempt to stop passes.

`test-guard`, before an edit to a test file, stops the edit once when it removes assertions or adds a skip or focus marker (`it.skip`, `.only`, `@pytest.mark.xfail`, `#[ignore]`, `@Disabled`) and asks Claude for the requirement behind it; the same edit repeated passes. After an edit that changes an expected value, swaps an exact check for a vague one, changes a tolerance or swallows a failure, it tells Claude what changed and asks for the requirement behind it, without interrupting the user.

All are deliberately high-precision: a guard that cries wolf gets bypassed permanently, which is worse than no guard. `SKARLET_KIT_SKIP_GIT_GUARD=1` bypasses every check for the genuine exception, such as a fixture holding a deliberately fake key. The block messages leave both escapes to the user rather than inviting the agent to set them. Tests: `node --test plugins/skarlet-kit/hooks/test/git-guard.test.mjs plugins/skarlet-kit/hooks/test/skill-router.test.mjs plugins/skarlet-kit/hooks/test/code-guide.test.mjs plugins/skarlet-kit/hooks/test/test-controls.test.mjs plugins/skarlet-kit/hooks/test/pr-gate.test.mjs plugins/skarlet-kit/hooks/test/todo.test.mjs` (name the files; passing the directory fails on Windows). Trigger evals: `claude plugin eval plugins/skarlet-kit --runs 1 --ablation none --no-publish`; each run costs credits.

The service-role JWT check decodes the payload rather than matching the literal claim, so the patterns in the script never match the script itself — the guard can be committed by the repo it guards.

## Skills

### Shipping
| Skill | Fires when |
|---|---|
| `ship-gate` | deploying, releasing, "is this ready to ship" |
| `post-deploy-verify` | just deployed, "did that work", "should I roll back" |

`ship-gate` is phase-aware — `internal`, `beta`, `public` — because a flat 90-item list gets skimmed and a tiered one gets used. It loads one domain file per platform: `web`, `android`, `desktop-electron`, `desktop-native` (Python/C++), `service`, `data`, `llmops`.

### Correctness & safety
| Skill | Fires when |
|---|---|
| `security-gate` | auth, input handling, migrations, endpoints, "is this safe" |
| `maintainability-review` | PR review, refactoring, "does this look right" |
| `testing` | writing or reviewing tests, verifying a change works, fixing a bug, E2E setup, flaky tests, snapshots and goldens, mocks, property/fuzz/mutation testing |
| `debugging` | something is broken, intermittent, or "still broken" |
| `incident-response` | production is down, writing a postmortem |

### Building
| Skill | Fires when |
|---|---|
| `database-design` | schema, queries, indexes, N+1, pagination |
| `frontend-data-layer` | fetching, caching, mutations, loading states |
| `forms-validation` | any form, validation, submit handling |
| `performance` | something is slow, profiling, budgets, accidental quadratic code |
| `concurrency` | threads, async/await, event loops, races, deadlocks, cancellation, backpressure |
| `dependency-management` | adding, upgrading or auditing a package, Dependabot/Renovate PRs |
| `i18n` | translations, locale, multilingual UI |

### Compliance & UI
| Skill | Fires when |
|---|---|
| `privacy-consent` | policies, cookie banners, GDPR, sensitive data |
| `a11y-contrast` | accessibility, WCAG, contrast, keyboard nav |
| `design-preferences` | building or restyling any UI |
| `web-standards` | SEO, metadata, Core Web Vitals, SPA routing |

### Design & architecture
| Skill | Fires when |
|---|---|
| `app-types` | starting or checking an app of one of 14 types; slow reads, write spikes, traffic peaks |
| `architecture-review` | system design, service boundaries, API contracts, scaling |
| `repo-structure` | new repo, "where does this file go", reorganizing |

### Domains
| Skill | Fires when |
|---|---|
| `data-quality` | pipelines, ETL, schemas, "why don't the numbers match" |
| `ml-systems` | training/serving models, drift, feature pipelines |
| `llmops-eval` | agents, prompts, evals, RAG, token cost |
| `native-code-standards` | C++ and Python — ownership, UB, type safety |
| `desktop-app` | GUI architecture, document lifecycle, frozen builds |
| `systems-programming` | devices, serial/USB, syscalls, DMA, real-time |
| `build-performance` | slow compiles, incremental builds, link time |

### Operations
| Skill | Fires when |
|---|---|
| `git-workflow` | committing, branching, merging, tagging, undoing |
| `ci-cd` | pipelines, branching, staging, "CI keeps failing", automated CI fixers, "no checks", Dockerfiles and compose |
| `monitoring-alerting` | metrics, traces, SLOs, alert design, drift |

### Setup
| Skill | Fires when |
|---|---|
| `project-bootstrap` | new repo, setting up CLAUDE.md or the rest of `.claude/` |

## Sources

The skills draw on 30 books read for the kit, on LLMs, agents, evals, ML, statistics, NLP, data systems, architecture, code design and observability, plus the standards and research they cite. [docs/SOURCES.md](docs/SOURCES.md) lists each one with its citation key and the skills that use it.

Curated "awesome-*" lists were deliberately not used. They index tools, and a tool list does not convert into a rule you can check.

## The contrast script

`skills/a11y-contrast/scripts/contrast.mjs` computes WCAG ratios and **self-validates before reporting** — white on black must return exactly 21:1, `#767676` on white 4.54:1. If those fail, every other number would be wrong too, so it refuses to run.

```bash
node contrast.mjs --selftest
node contrast.mjs "0 0% 50%" "0 0% 3%"              # hex, rgb, oklch, hsl, shadcn triplets
node contrast.mjs "0 0% 50%" "0 0% 3%" --alpha 0.6  # the opacity case
node contrast.mjs --file src/index.css
```

The `--alpha` flag exists because opacity modifiers like `text-muted-foreground/60` never appear in your CSS variables, so no token-level audit can see them — and they land around 2.5:1 against a 4.5:1 requirement.

## Where this came from

The checklists began as a separate notes repo and were folded in here, then generalized past web-only and stripped of anything project-specific. Items marked 🔎 exist because that exact failure was found in production code, not because they sound sensible. Those are the ones worth not skipping.

## Maintaining it

- After a deploy breaks something a gate did not catch, **add the item.** That is the most valuable line the list will ever get.
- An item unticked for two quarters is noise — do it or delete it.
- A skill nobody triggers is dead weight. Fix the description or remove the skill.
- **A hook that false-positives once gets bypassed forever.** Tighten the pattern or delete the check — a guard everyone routes around is worse than no guard, because it reads as coverage.
- Keep it small enough to actually revise. A few maintained skills beat twenty stale ones.

## License

Personal use. No warranty — these are opinions that have been expensive to learn.
