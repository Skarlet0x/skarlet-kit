---
name: ci-cd
description: 'CI/CD and release design. Use for pipelines, GitHub Actions, branch protection, Dockerfiles, feature flags, canary or staged rollouts, zero-downtime deploys, rollback, app updates and signing, or slow, flaky or missing CI checks.'
---

# CI/CD

CI stops broken code before `main`; delivery shows it to users in a way you can undo. Red always means something, so a check that could not stop an outage does not block. Deploying and releasing are separate decisions. Roll back early, because schema and data do not roll back with the code.

## Reference table
| Working on | Read |
|---|---|
| The automatic loop: writer, proof of the tests, independent reviewers, fixer, protected merge; installing it; which tests a change needs | `references/pr-loop.md`, files in `templates/` |
| Which jobs this project needs and when they run; speed, flaky tests, secrets, supply chain, environments, repo checks | `references/ci-pipelines.md` |
| Rolling, blue-green, canary, ring, shadow, A/B; flags and kill switches | `references/release-strategies.md` |
| Schema, API or queue-format change; backfills; client version skew | `references/schema-and-data-rollout.md` |
| Store rollout, forced update, desktop updater, signing | `references/mobile-and-desktop-release.md` |
| Steps: CI setup, canary, flag, migration, mobile, desktop, rollback, prompt release, hotfix | `references/playbooks.md` |
| Whether a container is needed; Dockerfile, compose, agent sandbox | `references/containers.md` |
| After the release | `post-deploy-verify` |

## Setting up a repository
An agent-run repository gets the whole loop from `templates/`, in this order, and each gate is seen to fail on a planted defect before it counts:
1. `test`: types, bug-catching lint, unit tests, build; fails when nothing ran.
2. `e2e`: the journeys on a local stack.
3. `security`: secrets, vulnerable packages, known insecure patterns in the change.
4. `integrity`: tests, suppressions and gate files cannot be weakened without a stated reason.
5. `proof`: the old code must fail the new tests, and planted faults that nobody noticed go to the reviewers.
6. `review`: two models, a third as attacker when the change comes near access, money or an entry point, then a check of every blocker.
7. `ci-ok`: the one required check over all of them, in a ruleset on `main`.
8. `pr-fix.yml`: writes, tests and pushes the fix of a red round without anybody present, at most three times.
9. After the merge: staging from the same artifact, production behind an approval, a rollback command that has been run.

Read what ships before choosing jobs, delete what has no use there, and record why. Check whether the plan can protect `main` at all.

## Defaults
- Servers: rolling or atomic swap, plus flags; canary only with enough traffic for a signal; with little traffic a staff ring, synthetic journeys and a flag.
- Installed apps: 1-5% first, 24 h per step, halt criteria written beforehand, minimum-version gate shipped early.
- Schema: expand, migrate, contract in separate releases; contract waits for the oldest client.
- Backfill: idempotent, keyset batches, throttled, checkpointed, dry run first.
- When it goes wrong: flag off, roll back, fix forward only with a known cause.

## Gates
- **A PR pipeline takes under 10 minutes:** independent jobs in parallel, superseded runs cancelled (never deploys), caches keyed on the lockfile, large matrices on the merge.
- **On changes, not on a timer:** the full suite runs on the merge. Only what can change without a commit gets a schedule.
- **Formatting repairs itself** and never blocks.
- **A check that never ran is not green.** Confirm on a test PR that the trigger fires and reports; pushes with `GITHUB_TOKEN` start nothing.
- **`main` changes through a PR only** and is always deployable. Required human reviews concern other people: ask the owner.
- **A fixer never holds a credential and runs PR code in the same job,** works on same-repository branches only, cannot weaken a check, and a person merges.
- **Build once, promote by digest;** configuration comes from the environment; staging shares no data or secret with production.
- **Migrations are a step of their own,** compatible with the running version.
- **Rollback is one command that has been run,** with the data it does not cover named.
- **Telemetry carries release, client version and flag state;** a canary is compared with a control running at the same time, and one without traffic has not passed.
- **Flags** have an owner, an expiry and a safe-off default, and never enforce permissions in the client alone.
- **Flaky tests** are quarantined the same day; no blanket retry.
- **Secrets:** OIDC over stored keys; production secrets only in the production job; none for forks; `pull_request_target` never checks out PR code; actions pinned to SHAs; read-only token by default; frozen lockfile.
- **Mobile and desktop:** a halted rollout does not revert installed users, so have a server-side switch; sign last; test the upgrade from the previous release.
- **Prompt, model or tool change** is a release with a paired eval and an off switch (`llmops-eval`).

## Pitfalls
1. A breaking schema or API change in one release.
2. Green with no test executed, or a skipped job counted as passed.
3. A standard pipeline on a project it does not fit: browser tests for an app without a web version.
4. The artifact that was tested is not the one that ships.
5. A rollback nobody has rehearsed.

## Review output
Wall-clock time, what blocks a merge and what each block has been seen to catch, what could still reach production, the last rehearsed rollback, references applied.
