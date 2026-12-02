---
name: ci-cd
description: CI pipeline design, branching, merging and release promotion. Use when setting up or fixing CI/CD, writing GitHub Actions workflows, configuring branch protection or rulesets, deciding a branching or staging strategy, dealing with slow or flaky pipelines, setting up an agent that fixes failed CI automatically, when a pull request shows no checks, or when the user says CI keeps failing, is too slow, or blocks on things that do not matter.
---

# CI/CD

One rule generates most of the others: **CI exists to stop broken code reaching production.** Every check that cannot do that is costing you trust in the ones that can.

## The failure this fixes first: red CI that means nothing

A pipeline that fails on markdown lint, a prose style rule, a line-length warning or an unformatted file is **actively harmful**. Not merely annoying — harmful, because it trains you to see red and assume it is noise. Once that habit forms, the run that catches a real bug gets dismissed with the same shrug, and CI has become a tax you pay instead of a safety net you rely on.

**Formatting is not a gate. It is a transformation.**

| Concern | Where it belongs |
|---|---|
| Formatting (prettier, ruff format, clang-format, markdown) | Auto-fix on commit; never fails CI |
| Prose and docs linting | Not in CI at all, or advisory-only and non-blocking |
| Lint rules that catch bugs (unused variable, floating promise, missing await) | **Blocks the merge** |
| Lint rules that express taste (quote style, import order) | Auto-fix, never blocks |
| Typecheck, tests, build | **Blocks the merge** |

Three concrete moves, in order of payoff:

1. **Delete the markdown linter from CI.** It has never prevented an outage. If you want consistent docs, format them on save.
2. **Split the lint job.** `lint:fix` runs and commits; `lint:check` runs only the error-level, bug-catching rules. Set everything cosmetic to `warn`, and run with `--max-warnings=0` only on the rules you would actually revert a merge for.
3. **Auto-fix before you check.** A pre-commit hook (or a formatting step in CI that commits back on your own branches) means the check can never fail on something a machine could have fixed.

The test for any check: **would you revert a merged commit because of it?** If not, it must not block a merge.

## Pipeline speed

Keep the pull-request pipeline **under 10 minutes**. Past that, people stop waiting, start batching changes, and the feedback loop that justifies CI disappears.

- **Cancel superseded runs.** A `concurrency` group keyed on the branch, with `cancel-in-progress`, stops five pushes queueing five full runs.
- **Cache dependencies** keyed on the lockfile hash.
- **Parallelize** independent jobs — typecheck, unit tests, build — instead of chaining them.
- **Path filters** so a docs-only change does not run the full matrix. Beware: a required check that is skipped can block a merge queue forever unless you handle the skipped-but-required case.
- **Tier by cost.** Fast checks on every push; the expensive matrix, E2E and cross-platform builds on the PR or on merge. Not everything needs to run on every commit.
- Run the slowest job first so it is not the tail.

## Branching

**Short-lived branches off `main`, merged within a day or two.** A branch older than that is a merge conflict accruing interest, and long-lived branches are the thing continuous integration was invented to avoid. Feature flags let you merge unfinished work safely — that is what they are for.

- `main` is always deployable. That is the contract the rest depends on.
- Never commit directly to `main`. Branch, PR, merge.
- Squash-merge by default: one commit per change, and a clean bisectable history.
- Delete the branch on merge.
- Gitflow (`develop`, `release/*`, long-lived branches) solves a problem you do not have unless you ship versioned software to customers who install it. For anything continuously deployed it is pure overhead.

## Branch protection

Use **repository rulesets** rather than classic branch protection — they apply to admins by default, support per-actor bypass, and are the foundation merge queues build on.

Require: a passing status check, a linear history, and branch deletion on merge. Require review when someone else is around to give one — as a solo developer, requiring your own approval is theatre, but the status check is not.

**A required check must be one you would never bypass.** Every check you routinely click through should not have been required.

**Don't add a required review on your own judgment.** Required reviewers bring other people into someone's workflow; ask the owner first. On a repo with one author, a required approval means nothing can merge without pulling in a colleague.

## A check that never ran is not green

"No checks reported" looks like a quiet pull request. It is actually a pull request that nobody tested, and with required checks it is also one that can never merge.

- **Confirm the trigger fires.** Open a test pull request and see the run appear. Some repositories never start `pull_request` workflows (org settings, app installation, or causes you can't see without admin access). Add a `push` trigger as a fallback: the results attach to the commit either way.
- **Check that it counts for the pull request, not just the commit.** A run started by `workflow_dispatch` can pass on the commit and still leave the pull request showing no checks.
- **Bots don't trigger workflows the way people do:**
  - a push made with the workflow's `GITHUB_TOKEN` starts no new workflow runs, to prevent loops;
  - a pull-request run caused by `github-actions[bot]` can be held at "approval required" until a person clicks *Approve workflows to run*;
  - a GitHub App's token behaves like a person's.

  If automation pushes commits that need CI, either accept the approval click, or push with an App token, which is an org-level decision.
- **Dependabot runs only see Dependabot secrets**, and get a read-only token unless the workflow raises `permissions:`. A secret set only under *Actions* is empty in a Dependabot-triggered run.

## Automated fixes for failed CI

An agent that repairs red CI is useful. It's also a fast way to hide problems if it is allowed to make the failure go away by any means. The guardrails:

- **Scope:** run only after a failed run on a same-repository pull-request branch: never forks, never `main`. Skip it if the branch moved on since the failure, and cap the attempts per pull request (two is plenty) so it can't loop.
- **Split the roles:** the agent only edits files, with a narrow tool list (read, edit, the project's lint, test and build commands, read-only git). The workflow then re-runs every gate itself and commits and pushes only if they pass. The agent never commits, pushes or merges, and a person merges.
- **Root cause, not symptom:** instruct the agent to trace the failure to the change that introduced it and fix that. The same goes for the same mistake elsewhere in the repo, and it should add a small guard (a regression test, a schema constraint) when one is cheap. Silencing is not a fix: no `eslint-disable`, no renaming an unused variable to `_x`, no skipped or deleted tests, no looser schema or lint rules, no pinning a dependency back.
- **Report:** the agent writes *Symptom / Root cause / Fix / Prevention*. That report goes into the commit message and a pull-request comment, so the reviewer sees why it broke, and gets prevention ideas that are too big to automate.
- **Prove it works:** open a throwaway pull request with a deliberate failure (an unused variable) and watch it go all the way through. Close it afterwards.
- **Pin the agent's action to a SHA**, and keep its credentials in secrets, created and set by the person who owns them: never pasted through a chat. A subscription token can replace a separate API key where the agent supports it.

## Environments and promotion

- **Build once, promote the artifact.** The binary or image tested in staging is bit-for-bit the one that reaches production. Rebuilding per environment means you deployed something you never tested.
- Configuration comes from the environment, not from a rebuild.
- Staging matches production in the ways that matter — same database engine, same runtime version, same migration path. Parity gaps are where the bugs that only appear in production come from.
- Staging is **not indexable**, and never shares production's database or secrets.
- Gate production on a manual approval or an environment protection rule until you trust the pipeline enough not to.

## Deploy and rollback

- Migrations run as an explicit step, and are backward compatible with the currently running version — during a rolling deploy both versions run at once. Expand first, contract in a later release.
- Deploy is idempotent and re-runnable.
- **Rollback is one command and you have run it.** An untested rollback path is a hope.
- Tag the release and record what shipped.
- The pipeline surfaces the deployed version so `post-deploy-verify` can confirm the new build is actually serving.

## Flaky tests

A flaky test is an outage in your safety net. The moment a test fails and passes on re-run without a code change, it is broken.

- Quarantine it the same day: mark it, stop it blocking, open a ticket.
- Never add a blanket retry to hide flakiness — that converts a visible problem into an invisible one.
- Fix the cause: real time, real network, shared state, or order dependence.

## Secrets in CI

- **Prefer OIDC federation over long-lived credentials** for cloud deploys. No stored key is the only key that cannot leak.
- Scope secrets to the environment that needs them; production secrets never reach a PR workflow.
- **Pull-request workflows from forks must not receive secrets.** `pull_request_target` with a checkout of untrusted code is remote code execution with your credentials.
- Pin third-party actions to a commit SHA, not a moving tag. A tag can be repointed at malicious code.
- Restrict the default token to read-only and grant per-job permissions explicitly.

## Minimum viable pipeline

In order — each step earns the next:

1. On PR: install, typecheck, unit tests, build. Under 10 minutes.
2. Formatting auto-fixed, never failing.
3. Ruleset requiring those checks on `main`.
4. On merge: deploy to staging automatically.
5. Production deploy behind a manual approval, from the same artifact.
6. A rollback command you have actually run.

Everything else — matrices, E2E, security scanning, preview environments — gets added when something goes wrong that it would have caught.

## Review output

For an existing pipeline, report: total wall-clock time, which checks block a merge, **which blocking checks could never prevent an outage**, and what could reach production without being caught. That third item is usually where the fix is.
