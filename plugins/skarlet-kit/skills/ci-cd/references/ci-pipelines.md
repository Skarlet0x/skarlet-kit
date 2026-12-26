# CI pipeline design

This file: decisions, thresholds, failure signatures; the must-have rules are in the `ci-cd` SKILL.md Gates. Governing test for every check: would you revert a merged commit because of it? If no, it must not block.

## Formatting and lint: red CI must mean something
A pipeline that fails on markdown lint, prose style, line length or an unformatted file trains people to read red as noise; the run that catches a real bug is then dismissed the same way. Formatting is a transformation, not a gate.
| Concern | Where it belongs |
|---|---|
| Formatting (prettier, ruff format, clang-format, markdown) | Auto-fix on commit; never fails CI |
| Prose and docs linting | Not in CI, or advisory and non-blocking |
| Lint rules that catch bugs (unused variable, floating promise, missing await) | Blocks the merge |
| Lint rules that express taste (quote style, import order) | Auto-fix, never blocks |
| Typecheck, tests, build | Blocks the merge |
Moves, in order of payoff: (1) delete the markdown linter from CI; (2) split the lint job into `lint:fix` (runs and commits) and `lint:check` (error-level bug-catching rules only; cosmetic rules at `warn`, `--max-warnings=0` only on rules you would revert a merge for); (3) auto-fix before checking, via a pre-commit hook or a commit-back step on your own branches, so a check cannot fail on what a machine could have fixed.

## What this project needs
Answer these from the repository before writing a workflow: what ships and where it runs; which tests exist or are being added now; whether anything is deployed; what the runner minutes cost. A job without an answer is not created. Say in one line which usual parts were left out and why.

| Project | On the pull request | On the merge to `main` | Before a release | Leave out |
|---|---|---|---|---|
| Android or iOS app, no web version | lint, unit tests, build; screens on the JVM where possible | the device suite on one emulator or simulator | signed build, upgrade from the last released version, a second OS version | nightly runs, browser tests, previews, a staging site, smoke tests against a URL |
| Web app or site | unit, build, the affected journeys | all journeys, deploy to staging, smoke test | promotion of the same build | device matrix |
| Service or API | unit, real database, contract tests | full integration, deploy, smoke test | load test when the change can affect it | browser and device tests |
| Library or CLI | unit tests on the oldest and newest supported runtime | the full version matrix | install the built package in a clean environment | deploy, staging, journeys through a UI |
| Desktop app | unit, build on the main platform | build and start on each supported platform | installer, update from the last version, signing | browser tests, staging site |
| Data or ML pipeline | unit, a run on a small fixed sample | the full sample with its data checks | a backfill rehearsal | journeys through a UI |
| Documents, prompts, prototypes | nothing, or one quick local check | nothing | nothing | the rest |

**When something may run on a timer.** Only when the answer can change while the code stands still, and somebody acts on it: new vulnerability advisories (the host's own alerts usually cover this), a third-party API or model that changes without notice, a certificate or a backup restore on a live product, a base image that gets security fixes. Name the reader and the reason in the workflow file. Otherwise a schedule spends minutes, produces red mail nobody reads, and on some hosts is switched off silently after a quiet period. Ask the owner before adding one.

**Slow suites run on the merge.** The affected flows run locally before the push, the whole suite runs once for each merge to `main`, and superseded runs are cancelled. A failure there is fixed or reverted before the next merge. Mutation tests, long fuzzing and soak tests start when the code they cover has changed, on the merge or before a release.

## Pipeline shape
Stages, cheapest/fastest first, fail-fast: install (locked) → static (types, bug-class lint, generated-file drift) → unit → build → integration (real DB/service containers) → e2e/critical journeys → security scans → package → deploy staging → smoke → promote prod.
- **Tiering:** before push, locally = the E2E flows the change touches, through a pre-push hook (`testing`); per-push in CI = static+unit+build (<10 min); PR/merge-queue = integration and contract tests on affected areas; merge to `main` = the full E2E suite as the backstop and the full matrix; mutation tests, long fuzzing and long LLM evals when the code they cover changed; on a timer only what the section above allows. Don't put slow work on the PR path.
- **Merge gate = one aggregate required check** ("ci-ok" job depending on all others, `if: always()` with explicit result check). Path-filtered or skipped jobs never leave a required check pending; skipped ≠ passed, so the aggregate must verify required jobs ran when their paths changed.
- **Execution proof:** each test stage prints executed count; fail if `executed == 0` or `skipped+errored > 0` for suites that must run (the eval gate below). Green with zero tests is the commonest false pass.
- **Build once:** CI produces the artifact tagged by commit SHA; staging and prod deploy that digest; env config injected at release (12-factor build/release/run; releases immutable, uniquely id'd, rollback = repoint). Google SRE: hermetic, reproducible builds, versioned toolchain, cherry-pick fixes onto release branch not merge back (sre.google/sre-book/release-engineering).
- **Reproducibility:** pin toolchain versions (runtime, package manager, CI base image), lockfile with frozen install (`--frozen-lockfile`/`--locked`; fail if lock would change), same commands local and CI via one script entrypoint (`make ci`/`task`), not logic embedded in workflow YAML.
- **Deploy jobs:** concurrency group per environment, never cancel-in-progress for deploys (cancel only test runs), idempotent, with manual approval or protection rule for prod, post-deploy smoke that checks the **deployed version string**, auto-rollback or halt on failed smoke.

## Gates: what is worth blocking
| Block | Advisory | Never in CI |
|---|---|---|
| typecheck, bug-class lint (floating promise, unused result, SQL string concat), unit, integration, build, migration replay, secret scan on diff, known-vulnerable *reachable* deps (high/critical, fixable) | coverage trend, bundle-size budget (block on large regressions only), perf benchmark trends, license report, dependency freshness, mutation score | prose/markdown lint, formatting failures (auto-fix instead), taste lint |
Rules: coverage threshold as a hard gate encourages junk tests; use diff coverage on changed lines *(derived)*. Performance budgets: compare with noise-aware threshold on repeated runs (p50 of N). Security scanners: baseline existing findings, fail only on new ones, triage with expiry on suppressions.
Per-domain gates to add when the repo has the trait: eval suite (LLM) when `prompts/`, tool schemas, `evals/`, model pin change, with case cap; architecture fitness (import cycles, layer direction); doc-location and decisions-integrity checks (see Repo CI checks below); generated-code drift (`generate && git diff --exit-code`); migration replay + upgrade-from-previous-schema test; OpenAPI/schema breaking-change diff against main.

## Speed techniques (ranked by payoff)
1. Cancel superseded runs on same ref (not deploys). 2. Cache dependency store keyed on lockfile hash + toolchain version (restore keys fall back to older); never cache build outputs that skip correctness unless keyed by content hash; cold-cache run must still pass (periodically run with cache off). 3. Parallelise independent jobs; shard long test suites by timing data, not file count. 4. Affected-only testing in monorepos via dependency graph, with full run on main. 5. Reuse built artifact between jobs (upload/download) rather than rebuilding. 6. Container/service startup in parallel with install. 7. Remote build cache for large builds. Beyond ~10 min people batch changes — then measure p50/p95 of PR time-to-green and treat as product metric.
**Cache poisoning risk:** caches written by untrusted (fork PR) runs must not be restored by privileged runs; scope cache write to default branch or same-trust runs.

## Flaky tests
**Detect:** rerun-pass without code change; test fails only in suite order or only parallel; fails at certain time/time zone/midnight; fails under CPU load.
**Policy:** quarantine same day (move to non-blocking lane with owner + ticket + deadline, keep running to collect data); no blanket auto-retry on blocking path. If retry is used for infrastructure flake only, retry **at most once**, record every retry as an event, and report retry rate; a test that needed retry counts as failed for stats.
**Causes → fixes:** shared mutable state/DB rows between tests → per-test transaction/rollback or unique namespace; real clock → inject/freeze time; real network → fake server/recorded fixture; random without seed → log and fix seed; async waits via sleep → wait on condition with timeout; port collisions → ephemeral ports; ordering → randomise order in CI to surface dependence; leaked processes/handles → teardown assertions; resource limits on runner → tune parallelism.
**Measure:** flake rate per test from CI history; top-10 flaky list reviewed weekly; time-to-quarantine.

## Test layers for pipelines (cost vs signal)
Unit tests (smartly written against the spec, `testing`) run in CI on every push; integration with the real database (catches migration, query and authorization bugs unit tests cannot) and contract tests between deployables run on the PR; the E2E flows a change touches run locally on the hermetic stack before push, and the full E2E suite runs on the merge to `main`; smoke runs in staging and prod, where the project has them. For LLM features: deterministic checks + canary prompts (trivial known-answer) at deploy; full eval on prompt/model change (see `llmops-eval`). Never mock the database for authorization tests — verify against real engine/policies.

## Secrets and identity in CI
- **OIDC federation** to cloud/registry; no long-lived cloud keys; trust policy scoped to repo + branch/environment claim; short-lived tokens.
- Secrets by environment; prod secrets only in the prod deploy job behind environment protection; PR jobs from forks get none. `pull_request_target`/equivalent running untrusted code with secrets = RCE: never check out PR head in a privileged context.
- Default token read-only; grant per-job `permissions`; no write token in test jobs.
- Mask but don't trust masking: derived/transformed secrets (base64, split) bypass log masking; never echo, never pass in command args visible in process list; avoid `set -x` around secrets.
- Third-party actions/plugins pinned to commit SHA (or lockfile); review diffs on bump; allowlist org-level. Pin container base images by digest.
- Self-hosted runners: ephemeral, never for public/fork PRs.
- Rotate on exposure: any secret printed in logs or pasted in chat is compromised.

## Supply chain
Lockfile integrity hashes verified; install with scripts disabled where feasible for CI of untrusted dependencies (`--ignore-scripts` then rebuild explicit allowlist); dependency-review on PR for new deps (maintainer count, age, install scripts, typosquat distance); automated update PRs grouped, never auto-merged for majors; SBOM generated at build and stored with the artifact; artifact provenance/attestation signed in CI (build identity ↔ commit) and verified at deploy; reproducible build check optional. Registry namespace squatting: reserve internal package names; configure resolver to prefer private registry for scoped names (dependency-confusion). Vulnerability policy: severity + reachability + fix available; time-boxed exceptions with expiry. Generated and vendored files immutable — change generator, CI checks drift.

## Environments
Local → preview (per PR, ephemeral, seeded synthetic data, auto-teardown, noindex, no prod secrets) → staging (prod-shaped: same engine, runtime, migration path, same flags defaults, auth provider config) → prod. Staging data: synthetic or anonymised; never prod DB/secrets/keys; third-party integrations in sandbox mode; staging not indexable. Parity checklist: DB engine+extensions, runtime, env var **names** (diff keys between envs in CI), CORS/redirect URLs, cron/queue wiring, edge functions' deploy state, CDN rules, storage buckets and policies. Config drift check: compare env var key sets and feature-flag defaults between environments; fail when prod lacks a key staging has. Ephemeral DB branches: rebase migrations on prod history before merge.

## Branching and merge flow
Short-lived branches off `main`, merged within a day or two (older branches are conflicts accruing interest; flags let unfinished work merge). `main` is always deployable and takes changes only through PRs. Squash-merge by default, delete the branch on merge. Gitflow only fits versioned software that customers install; for anything continuously deployed it is overhead.
Rulesets over classic branch protection (they apply to admins, support per-actor bypass, underpin merge queues): require a passing status check, linear history, branch deletion on merge; require review when someone else exists, since self-approval on a solo repo is theatre but the status check is not. A required check is one you would never bypass; a check you routinely click through should not be required.
Trunk-based; merge queue when ≥2 contributors or many PRs (tests the merged result, avoids "green alone, red together"); solo: require status check, skip self-approval. Release from tag on main; hotfix = commit to main then cherry-pick to release branch if one exists (Google: forward only). Protect the release workflow: tags protected, deploy only from protected refs.

## Checks that never run
"No checks reported" is an untested PR, and with required checks one that can never merge.
- Confirm the trigger fires: open a test PR and watch the run appear. Some repos never start `pull_request` workflows (org settings, app installation, causes visible only to admins); add a `push` trigger as a fallback so results attach to the commit either way.
- A `workflow_dispatch` run can pass on the commit and still leave the PR showing no checks.
- A push made with the workflow's `GITHUB_TOKEN` starts no new runs (loop prevention). A PR run caused by `github-actions[bot]` can wait at "approval required" until a person approves it. A GitHub App token behaves like a person's. If automation pushes commits that need CI, accept the approval click or push with an App token, which is an org-level decision.
- Dependabot-triggered runs see only Dependabot secrets and a read-only token unless the workflow raises `permissions:`; a secret set only under Actions is empty there.

## Automated CI fixes
Installed from `templates/workflows/pr-fix.yml` with `pr-fix.mjs` (`pr-loop.md`); without it, the session that wrote the change fixes it. These rules explain the template and hold for any other unattended fixer.
An agent that repairs red CI hides problems if it may make the failure go away by any means.
- Scope: only after a failed run on a same-repository PR branch, never forks or `main`; skip if the branch moved since the failure; cap attempts per PR (three).
- Roles, each in its own job: one edits with file tools only and hands over a patch; one runs the project's checks on the patch without any secret; one checks the patch again and pushes it, running nothing. No job both runs code of the PR and holds a credential. A person merges.
- Root cause: trace the failure to the change that introduced it, fix the same mistake elsewhere, add a cheap guard (regression test, schema constraint). Not fixes: `eslint-disable`, renaming an unused variable to `_x`, skipped or deleted tests, looser schema or lint rules, pinning a dependency back.
- Report: *Symptom / Root cause / Fix / Prevention* in the commit message and a PR comment.
- Prove it on a throwaway PR with a deliberate failure (an unused variable), then close it.
- Pin the agent's action to a SHA; its credentials go into secrets, set by the person who owns them, never pasted through a chat.

## Repo CI checks the kit recommends
Mechanical checks that live in CI rather than in Claude hooks; each applies only when the repo has the trait.
| Check | Mechanical condition | Applies when |
|---|---|---|
| Doc location | No `.md` file outside the per-repo allow-list of documentation paths | always |
| Decisions integrity | Every DECISIONS entry has Status, Context, Decision, Consequences, Compliance; status in the closed set; each "Superseded by N" has a matching "Supersedes M" | always |
| Doc pointers resolve | Every `docs/...md#anchor` in source comments and every path in ARCHITECTURE.md names an existing file and heading | always |
| Architecture fitness | No import cycles; declared layer direction; directories match the component table; fan-in/fan-out ratchet | at least 3 modules |
| Eval gate | Runner exits non-zero if `errored + skipped > 0`, any metric is below the baseline file, or any golden input appears in `prompts/**` | repos with an eval suite |
| Shared-store boundaries | The store's catalog shows no reference across non-allowlisted namespaces | a declared shared data store |
| Dead code | Unused files, exports and dependencies fail the build: knip (JS/TS; `--production --strict` for shipped code), vulture (Python; gate at confidence 60 with a whitelist from `--make-whitelist` whose entries carry reasons, since unused functions and classes score 60 and a higher threshold reports only imports, arguments and unreachable code), `cargo-machete`/`cargo udeps` (Rust), `-Wunused` at error level (C). A false positive goes into the tool's per-package ignore list with a reason, never a rule disable | always; agent-written code leaves scaffolding behind |
| Duplication | jscpd (or an equivalent clone detector) per scanned area with a threshold set just above today's level (start near 5%), ratcheted down; set the exit code explicitly, since jscpd exits 0 on findings unless told otherwise; over the threshold, extract the shared code, never raise the threshold. Areas duplicated by design (generated or templated code) get their own documented threshold | always |
| Strict types | TypeScript `strict` plus `noUncheckedIndexedAccess`; mypy `--strict` or pyright `strict` on new modules; no new `any`/`# type: ignore` without a reason (counted, ratcheted) | typed languages |
| Memory lint | Ruff `B019` (cache on a method); ESLint `react-hooks/exhaustive-deps`; Clippy `mem_forget`; each at error level | Python / React / Rust code |
| Sanitized tests | Test suite built and run under AddressSanitizer with leak detection (`ASAN_OPTIONS=detect_leaks=1`); any report fails | C or C++ code, or Rust with `unsafe`/FFI |
| Memory soak | Repeat a representative action N then 2N times in one process; fail if heap or RSS grows by more than a measured noise threshold between the two | long-lived services, workers, desktop apps |
Pair the pipeline with a plain-push block on `main` (the `git-guard` hook, escape `SKARLET_KIT_ALLOW_MAIN_PUSH=1` for a first push) and server-side branch protection requiring a PR with zero approvals on solo repos; the hook only guards Claude's sessions.

## Observability of the pipeline itself
Track: PR time-to-green p50/p95, queue wait, flake rate, deploy frequency, lead time, **change failure rate** (share of releases needing rollback/hotfix; DORA; Huyen ch10 for prompt/model releases), time to restore. Alert on: scheduled workflow, if there is one, failing/not running (silent cron disable after repo inactivity), runner cost spikes, cache hit rate drop. Keep failure artifacts (logs, screenshots, traces) secret-free.

## Detect (review signatures)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Green CI but nothing tested | CI log executed-test count; `grep -rn "skip\|xfail\|only("` ; empty test dir | zero-test pass → fail on zero executed |
| Required check stuck "pending" on docs PR | ruleset requires job with path filter | skipped required job → aggregate job `always()` |
| PR pipeline > 10 min | job timing breakdown | serial jobs/no cache/e2e on every push → parallel, cache, tier |
| `pull_request_target` + checkout of head ref | grep workflows | RCE with secrets → split workflow, no checkout of untrusted code |
| Actions referenced by tag (`@v3`, `@main`) | `grep -rnE "uses: .*@(v[0-9]|main|master)" .github/workflows` | mutable ref → pin SHA |
| Broad default token/permissions absent | grep `permissions:` per workflow | write-all default → `permissions: contents: read` |
| Long-lived cloud key in secrets | list secrets named *KEY*/*SECRET* for cloud deploy | static credential → OIDC |
| Prod secrets available to PR jobs | check env/secret scoping | repo-level secrets → environment-scoped |
| `retry`/`continue-on-error: true` on test steps | grep workflows | masks flake/failure → quarantine, remove |
| Markdown/prose lint as required check | list required checks | noise gate → remove (see Formatting and lint) |
| Deploy rebuilds per environment | grep for build step in deploy jobs | untested bits → promote digest |
| `latest` base image / unpinned install | grep Dockerfile/CI | drift → pin digest and versions |
| `npm install`/`pip install` w/o lock enforcement | grep install commands | lock drift → frozen install |
| Deploy cancels mid-run | concurrency config on deploy jobs | `cancel-in-progress` on deploy → serialize |
| Scheduled workflow silently stopped | last run date of cron workflows | repo inactivity/disabled → alert on absence |
| Secret echoed or `set -x` with secrets | grep scripts | leak → remove, rotate |
| Staging shares prod DB/keys | compare env values/hosts | cross-contamination → separate project |
| Env var in prod missing vs staging | diff key sets | forgotten config → drift check in CI |
| Cache restored from fork PR into main | cache scope config | poisoning → scope by trust |
| Coverage gate gamed | tests without assertions | metric chasing → diff coverage + review |

## Pitfalls (stories, distilled)
- Eval/e2e framework configured, test dir empty; green for months.
- Blanket retry x3 hid a race that became a data-corruption bug in prod.
- Tag-pinned third-party action repointed; secrets exfiltrated in logs.
- Staging passed on tiny DB; prod migration took table lock for 20 minutes.
- Required check renamed in workflow; ruleset still waited for the old name; merges blocked (or worse, silently unprotected when the rule was removed to unblock). Treat check names as an API.

## Further depth
Majors ch11 (PR rule, post-merge watch window), ch4; Aryan ch7/9 (CI for model deploys); Huyen ch10 (change failure rate); Reilly ch8 (presubmits, linters, blast-radius caps); SRE book ch release-engineering; 12-factor build/release/run.
