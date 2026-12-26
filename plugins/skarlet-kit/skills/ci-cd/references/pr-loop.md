# The push, review, fix loop

How a change gets from a branch to `main` through gates alone: every property a senior reviewer would check is held by one, and the agent that wrote the change works until all of them are green. The person decides what to build, sets the secrets and settings once, and merges. Files to install are in `templates/`; general pipeline design is in `ci-pipelines.md`.

## Roles
| Role | Who | May not |
|---|---|---|
| Author | the session that wrote the change; it has the context | merge, weaken a gate, argue a finding away without evidence in code |
| Proof | `test-proof.mjs`: puts the old code back and plants small faults, to see whether the tests notice | pass a change whose tests are green with the old code |
| Reviewers | `pr-review.mjs` in CI: two different models, a third as attacker when the change comes near access, money, uploads or an entry point, then a pass that tries to refute every blocker. They get the to-do lists for the kinds of work in the change (`todo-lists.mjs`) | edit, see the author's session, run code or settings from the PR |
| Fixer | `pr-fix.yml`: writes a patch for a red round, has the project's checks run on it, pushes it; three rounds at most | change a line of an existing test, or touch settings, dependencies or workflows; run anything; push what did not pass |
| Gate | `ci-ok`, one required check over every job | pass on a skipped, cancelled or missing job |
| Owner | the person | needs only the product summary and the merge button |

## Install (agent does it; three steps belong to the person)
1. Read the manifests and existing workflows. Extend a sound pipeline; do not add a second one beside it.
2. Copy `templates/scripts/*.mjs` to `.github/scripts/` and `templates/workflows/*.yml` to `.github/workflows/`. Fill in every `ADAPT` line for the stack. Start from what the project ships (`ci-pipelines.md` → What this project needs): delete jobs it has no use for, also from `needs`, and record why in DECISIONS.
3. Give the project one `ci` command that runs types, bug-catching lint, unit tests and the build, exits non-zero when no test ran, and is the same command locally.
4. **Person:** run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste the token at its prompt, never into a chat. Reviews then use their subscription. An API key works too (`ANTHROPIC_API_KEY`; change the workflow's `env`).
5. **Person, for the automatic fixer:** `ssh-keygen -t ed25519 -f pr-fix-key` with an empty passphrase, `gh repo deploy-key add pr-fix-key.pub --allow-write --title pr-fix`, `gh secret set PR_FIX_KEY` with the content of `pr-fix-key`, then delete both files. A push made with the workflow's own token would start no checks. Without the key, leave `pr-fix.yml` out; the author session then does the fixing. In a company, a GitHub App owned by the organisation replaces the key.
6. Merge the pipeline itself through a PR that a person reads: `integrity`, `proof`, `review` and `ci-ok` run the scripts of `main`, which has none yet, so they are red on this one PR. The person merges it on GitHub, before step 7.
7. Run `node .github/scripts/setup-repo.mjs`, show the plan, and run it with `--apply` once the person agrees: it changes repository settings. **Exit 3 means the plan cannot protect branches** (private repository on GitHub Free). Say so plainly and offer the choices: GitHub Pro (recommended when the repository deploys anything), a public repository, or the `git-guard` merge check, which only covers merges made through Claude Code.
8. Prove it on throwaway PRs, then close them: a failing test, a deleted assertion, a change without a test for it, a planted logic bug with green tests, a route that lacks its owner check, and a docs-only change. The first five must be blocked by `test`, `integrity`, `proof`, `review` and the attacker; the last must pass. Then leave the planted bug open and watch the fixer: its push has to start a new round. A gate nobody has seen fail is not known to work.

### In a company repository
The rules, settings and secrets are shared, so the install is a proposal to the team, never a solo change:
- Open the pipeline as a PR and agree the ruleset with whoever administers the repository. The script leaves repository settings alone there and prints what would affect others.
- Keep the required human approvals, code owners and compliance checks that exist; `ci-ok` is added beside them and replaces none. Running the script again only tightens the ruleset; what the team added to it stays.
- Run the script with `--code-owners` once `.github/CODEOWNERS` names an owner for `.github/`: a change to the gate then needs that person.
- Use the organisation's Claude credential with a spending limit, not a personal subscription token: everyone who can push a branch can read it (see Limits of the gate). Also confirm that source code may be sent to the reviewer under company policy.
- Reviewer comments, labels and assignments notify people: agree on that as well.
- Paid plans add what the free one lacks for private repositories: rulesets, required reviewers for environments, a merge queue (organisations; add a `merge_group` trigger first, or `ci-ok` never reports there). Check the plan before promising one.

## What a human reviewer checks, and what holds it here
| Question | Held by |
|---|---|
| Does it build, type-check and pass? | `test`, with a count of executed tests |
| Does it work for a user? | `e2e` on a local stack with a real database |
| Does it do what was asked? | `review`: every promise in the description needs code and a test |
| Is the logic right in odd cases, races, failures? | `review`, plus property or concurrency tests for the risky classes below |
| Did they weaken the tests? | `integrity`: fewer assertions, skips, suppressions, and edits to the gate, the house rules or test settings need a stated reason, which `review` then judges |
| Would the tests notice if it broke? | `proof`; what it could not break goes to the reviewers |
| Is it safe? | `security` (secrets, vulnerable packages, insecure patterns in the change), and the reviewer who plays the attacker |
| Will the migration or old client survive? | migration replay from empty and from the last release; schema diff against `main` |
| Is it fast enough? | a scaling test for the changed path when input can grow |
| Will we know if it breaks? | release tag, error alert and post-deploy check (`post-deploy-verify`) |

## Which tests a change needs, and when they run
Decide from the diff, take every row that matches, and write the choice into the PR.

| The change touches | Needs | Runs |
|---|---|---|
| Any logic | unit tests from the requirement, including the empty, failing and repeated case | each push |
| A bug | a test seen failing on the old code | each push |
| UI or a user journey | the journey in a real browser or simulator, a look at the screen, keyboard and contrast check | before push, then in the PR |
| API, webhook, queue message | contract test against the published shape, wrong and repeated input | each push |
| Sign-in, permissions, tenant data | a matrix of role by action by owner, against the real database rules, with the denied cases | each push |
| Money, credits, quotas, stock | property tests for "nothing created or lost", the same request twice, many at once | each push |
| Schema or stored data | migration from empty and from the last release, old code against the new schema, row counts | in the PR |
| Parsers, imports, uploads | malformed, huge and hostile files; fuzzing | PR; long fuzzing on the merge |
| Loops, queries, lists that can grow | the path at n, 2n and 4n with a budget | in the PR |
| Threads, async, locks | forced interleavings, cancellation, timeouts | PR; soak before the release |
| Prompt, model, tool definition | paired eval against the current version | in the PR |
| Dependency or runtime upgrade | full suite, journeys, changelog for breaking changes | in the PR |
| Pipeline, infrastructure, config | plan or dry run, then a rehearsal on staging | PR, then staging |
| Docs only | links and commands resolve | in the PR |

On the merge to `main`: the full journey suite, and mutation tests when money, permission or parser code changed. After a deploy, where there is one: smoke test, version check and the error rate during a watch window. No nightly run by default, and only the rows that fit what the project ships (`ci-pipelines.md` → What this project needs).

## Run the loop
1. **Before pushing:** `ci` and the affected journeys pass locally, and `test-proof.mjs` found no gap you cannot explain. The review happens once, in the PR; a repository without this gate gets it from the review agent before the push. A CI round is the slow place to learn what a local run shows.
2. **Open the PR** with: what changes for the user; the requirements as a list; how each was tested; risk and rollback; and a reason line where one applies (`No tests:`, `Same behaviour:`, `Test changes:`, `Suppressions:`, `Gate changes:`).
3. **With the fixer installed,** it takes a red round first. Do not push at the same time: its push is refused when the branch moved. Step in when its comment says it stopped, with the rest of this list.
4. **Wait for the result:** `gh pr checks --watch` as a background task, or the host application's pull request monitor. "No checks reported" is a broken trigger, not a pass.
5. **Read the cause, not the colour:** `gh run view <id> --log-failed` for a red job; the comment starting `## Review` for findings. Classify it first:

| Kind | Do |
|---|---|
| Real defect | reproduce it with a failing test, fix the cause, look for the same mistake elsewhere |
| `proof` is red | the tests pass with the old code: write the one that does not. Only a real refactoring gets `Same behaviour:` |
| Missing test or unproven promise | add the test, or take the promise out of the description |
| Note that does not block | fix it when it is cheap and belongs to the change; otherwise open an issue with the scenario. A note nobody acts on is a finding lost |
| Finding you can disprove | show it with a test or a code reference, under `Review notes:` in the description |
| Wrong expectation in a test | name the requirement that changed under `Test changes:` |
| Flaky | prove it by re-running the same commit, quarantine it with an issue; never re-run until green |
| Runner, network, quota | re-run once; if it repeats it is a defect of the pipeline |

6. **Fix everything from the round in one push**, after the local gates pass again. Every push starts a new review, which also checks that the earlier findings are gone.
7. **Stop after three rounds,** or when the same finding comes back twice. That is a design problem or a product question: tell the person what is unresolved, what it would mean for users, and what you recommend.
8. **Merge:** report "ready", with the product summary. The person merges, or asks for auto-merge (`gh pr merge --auto --squash`), which is safe only where the ruleset is active.
9. **After the merge** watch the deploy and run `post-deploy-verify`. A bad release is rolled back first and fixed second.

A defect that reaches `main` is a hole in a gate: besides the fix, add the check that would have caught it.

## Keep the gate trustworthy
- The gate scripts run from the base branch and the reviewer loads no settings, hooks or memory from the PR.
- The gate runs only for PRs into the protected branch. A PR moved there from another branch has no checks until the next push, or until it is closed and reopened.
- "No verdict" (timeout, no token, quota) fails the check. A review that could not run is not a pass.
- The reviewer blocks only on a concrete wrong result. If it blocks sound changes, fix its instructions; do not make it optional.
- Its judgement drifts with models: before changing the models or the prompt, run it over known good and known bad changes and compare both rates.
- Keep PRs small. The script refuses a diff over 400 KB, and review quality falls long before that.
- Fork and Dependabot PRs get no secrets. Dependabot may skip `review` and still needs every other job, and `integrity` checks that it wrote every commit; a fork PR waits for a person.
- With several people, ask for one human approval on the paths where a mistake cannot be undone.

### Limits of the gate
Say these when installing it. It catches mistakes and careless changes by people and agents who are trusted to push; it does not stop somebody who means harm and has write access.
- **The workflow file comes from the PR.** Anyone who can push a branch can edit it, and it then runs at once: it can read every repository secret, the review token included, or report a `ci-ok` that checked nothing. `integrity` flags the edit only while the workflow still runs `integrity`. So give push access to people who may see the token, set a spending limit, and before merging a PR that touches `.github/`, tell the person that this change checks itself and have them read it. On a plan with organisation rulesets, a required workflow kept in another repository closes this hole.
- **The fixer writes code that nobody has read.** It goes through every gate again and a person merges, but on a repository with auto-merge nobody would look at it: keep auto-merge off, or leave the fixer out, where a mistake cannot be undone.
- **Workflows are not scanned by the gate.** A repository with workflows of its own gets `zizmor --offline` over `.github/workflows` once, and again when they change.
- **A stated reason is required, not proven.** `review` compares it with the diff.
- **Prompt injection is reduced, not excluded.** The report is visible to everyone who can read the repository.
- **`git-guard` is a seat belt.** Scripts, aliases and direct API calls get around it.

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| PR shows no checks | `gh api repos/{owner}/{repo}/actions/permissions`; workflow state in `gh workflow list --all` | Actions off, workflow disabled, or minutes used up → enable, or tell the owner |
| Red PR could still be merged | `setup-repo.mjs` without `--apply`; the ruleset list | no ruleset, or a plan without them → apply, or upgrade |
| `ci-ok` green while a job was skipped | `MAY_SKIP`, and jobs missing from `needs` | job not listed → add it |
| Review passes everything | a planted-bug PR | token missing, wrong diff range, weak model → fix and prove again |
| Review raises something new every round | blockers without a scenario; PR size | taste or an oversized PR → tighten the instructions, split |
| No checks on a PR that was opened against another branch | the base branch history of the PR | the gate runs only for the protected branch → push, or close and reopen |
| Same failure fixed three times | the commits of the loop | symptom fixes → `debugging` |
| Push from automation starts no run | who pushed | `GITHUB_TOKEN` pushes start nothing → deploy key, App, or the user |
| The fixer never starts | is `pr-fix.yml` on `main`; the name in `workflows:`; a draft | it runs only from the default branch and for the exact name → merge it, correct the name |
| `proof` takes too long | time of one unit run × faults | slow unit suite → make it faster, or lower `--mutants`; never drop the old-code check |
