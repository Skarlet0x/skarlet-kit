---
name: ci-cd
description: CI pipeline design, branching, merging and release promotion. Use when setting up or fixing CI/CD, writing GitHub Actions workflows, configuring branch protection or rulesets, deciding a branching or staging strategy, dealing with slow or flaky pipelines, or when the user says CI keeps failing, is too slow, or blocks on things that do not matter.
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
