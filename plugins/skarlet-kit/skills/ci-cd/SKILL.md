---
name: ci-cd
description: 'CI/CD and release design. Use for pipelines, GitHub Actions, branch protection, Dockerfiles, feature flags, canary or staged rollouts, zero-downtime deploys, rollback, app updates and signing, or slow, flaky or missing CI checks.'
---

# CI/CD

CI exists to stop broken code reaching production, and delivery exists to expose it to users in a way you can undo. Every check that cannot stop an outage costs trust in the ones that can, so red must always mean something. Deploy (bits on servers) and release (users exposed) are separate decisions; flags and traffic routing decouple them. Roll back early, because schema and data do not roll back with the code.

## Reference table
| Working on | Read |
|---|---|
| Which jobs this kind of project needs and when they run, pipeline stages, merge gate, formatting/lint policy, speed, flaky tests, secrets, supply chain, environments, branching, repo CI checks | `references/ci-pipelines.md` |
| Autonomous loop: gate workflow, independent AI review, which tests a change needs, fixing rounds, protected merge, installing it | `references/pr-loop.md`, files in `templates/` |
| Choosing rolling / blue-green / canary / ring / shadow / A/B; feature flags and kill switches | `references/release-strategies.md` |
| Any schema, API or queue-format change; backfills; irreversible steps; client version skew | `references/schema-and-data-rollout.md` |
| Store rollout, forced update, desktop updater, signing | `references/mobile-and-desktop-release.md` |
| Step-by-step recipes (CI setup, canary, flag, migration, mobile, desktop, rollback, prompt/model release, hotfix) | `references/playbooks.md` |
| Whether a project needs a container; Dockerfile, compose for local databases, Windows hosts, agent sandbox | `references/containers.md` |
| Post-release verification | `post-deploy-verify` |

## Intake
1. What ships: server fleet, serverless, static/PWA, installed mobile, desktop, model or prompt?
2. Oldest client or version still live, and how long old binaries persist?
3. Does the change touch schema, data or queue formats, and is it reversible?
4. Is there enough traffic to detect a regression during a soak?
5. Is there a flag or switch that disables the change without a deploy?
6. When was rollback last rehearsed, how long does it take, and what data does it not restore?
7. Who is exposed (internal, beta, public) and what does a bad release cost?
8. What does the pipeline run today, how long, and what blocks merge?

## Decision points and defaults
- Servers: rolling or platform atomic swap plus flags; canary only when traffic yields a signal; solo low-traffic means staff ring plus synthetic journeys plus a flag (`references/release-strategies.md`).
- Installed apps: staged 1-5% start, soak at least 24h per step, halt criteria written beforehand, min-version gate shipped early.
- Schema: expand, migrate, contract in separate releases; contract waits for the oldest-client window.
- Backfill: idempotent, keyset-batched, throttled, checkpointed, capped, dry-run first.
- Mitigation order: flag off, rollback, fix forward (only when the cause is known and rollback is risky).
- Cloud rollout detail (surge, readiness, canary analysis, traffic mirroring) is in `references/release-strategies.md`.

## Gates
- **Formatting is a transformation, not a gate.** Formatting and prose lint auto-fix and never fail CI; bug-catching lint, typecheck, tests and build block. The test for any check: would you revert a merged commit because of it? If not, it must not block.
- **PR pipeline under 10 minutes**, with superseded runs cancelled (never deploys), caches keyed on the lockfile hash, independent jobs in parallel, and expensive matrices moved to the merge, because past 10 minutes people batch changes and lose the feedback loop.
- **Fit the pipeline to the project, and run it on changes.** Read what ships before choosing jobs; a default that does not fit is left out, with the reason in DECISIONS. The full suite runs on the merge to `main`, not on a timer: a nightly run over unchanged code repeats the last result. Something gets a schedule only when its result can change without a commit (`references/ci-pipelines.md` → What this project needs).
- **One aggregate required check.** Path-filtered or skipped jobs must not leave a required check pending or pass vacuously, and each test stage prints its executed count and fails on zero, since green with no tests run is the commonest false pass.
- **Short-lived branches off `main`; `main` is always deployable; changes land through a PR, never a direct push** (the `git-guard` hook blocks plain pushes to `main`; server-side protection is the authoritative gate). Squash-merge, delete on merge. Use rulesets, not classic protection; on a solo repo skip self-approval but keep the status check. Adding a required review brings other people into the owner's workflow, so ask the owner first.
- **The gate stands in for a reviewer.** In an agent-run repository `ci-ok` covers tests, journeys, security, weakened tests and an independent review that blocks on a concrete wrong result, and each has been seen to fail on a planted defect. Install it from `templates/` with `references/pr-loop.md`; check whether the plan can protect `main` at all.
- **A check that never ran is not green.** "No checks reported" means nobody tested the PR, and with required checks it can never merge. Confirm the trigger fires on a test PR and attaches to the PR, not only the commit; know the bot-token rules (`references/ci-pipelines.md` → Checks that never run).
- **Agents that fix failed CI** run only on same-repository PR branches (never forks or `main`), with capped attempts; the agent only edits, the workflow re-runs every gate and pushes, and a person merges. Root cause, not symptom: silencing a check is not a fix (`references/ci-pipelines.md` → Automated CI fixes).
- **Build once, promote the artifact** by digest; configuration comes from the environment; staging matches production in engine, runtime and migration path, is not indexable, and shares no database or secrets with production. Production deploys sit behind approval or an environment protection rule.
- **Migrations are an explicit pipeline step**, backward compatible with the running version (both versions are live during a rolling deploy), and never in the same release as a breaking shape change: expand first, contract later and only after the oldest-client window.
- **Rollback is one command that you have run**, with the artifact retained and the data it does not cover named. The pipeline surfaces the deployed version so `post-deploy-verify` can confirm the new build is serving.
- **Tag all telemetry with `release`, client version and flag state**, and compare a canary with a concurrent control rather than history, because time of day confounds history. A canary with no traffic or an empty metric is not a pass.
- **Flags have an owner, an expiry and a safe-off default**; security and entitlement are never enforced client-side only; a flag never guards a schema change.
- **Flaky tests are quarantined the same day** with owner and ticket; no blanket retry on the blocking path, because it turns a visible problem into an invisible one.
- **Secrets:** OIDC federation over long-lived keys; production secrets only in the production deploy job; fork PR workflows get none, and `pull_request_target` never checks out untrusted code with credentials; third-party actions pinned to a commit SHA; default token read-only with per-job grants; frozen lockfile.
- **Mobile and desktop:** a halted staged rollout does not revert installed users, so a server-side mitigation must exist beforehand; ship the force-update mechanism long before it is needed; sign last; test upgrade from the previous release.
- **LLM features:** a prompt, model id or tool-schema change is a release with a paired eval, a pinned model, canary prompts and a tested off switch (`llmops-eval`).
- **Minimum viable pipeline, in order:** (1) on PR: install, typecheck, unit tests, build, under 10 minutes; (2) formatting auto-fixed; (3) ruleset requiring those checks on `main`; (4) staging deploy on merge; (5) production behind approval from the same artifact; (6) a rollback command you have run. Matrices, E2E, scans and previews come when something goes wrong that they would have caught.

## Top pitfalls
1. Breaking schema or API change in one release; contract before old clients are gone.
2. Rollback never rehearsed, artifact pruned, or data not covered.
3. Canary compared to history, or passing on no traffic.
4. Green CI with zero tests executed; markdown or style lint blocking merges.
5. Flags without owner or expiry; unsafe default when the flag store is down.
6. Assuming a halted mobile rollout reverts users; no force-update path shipped.
7. Backfill as one giant UPDATE, or DDL without a lock timeout.
8. Mutable action tags, privileged workflows running untrusted code, long-lived cloud keys.
9. Tested artifact differs from the shipped artifact (rebuilt per environment).
10. A standard pipeline copied onto a project it does not fit: a nightly suite, browser tests or a staging site for an app that has no web version.
11. A PR with no checks read as quiet rather than untested; automation pushing with `GITHUB_TOKEN` and expecting CI to run.

## Review output
For an existing pipeline, report wall-clock time, which checks block a merge, which blocking checks could never prevent an outage, what could reach production uncaught, and the last rehearsed rollback. Name the references applied.
