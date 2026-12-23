# Delivery playbooks

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Each: Goal · Inputs · Steps (default in bold) · Checks · Mistakes→fix · Done when. Gates and checklists: `ship-gate`, `post-deploy-verify`, the `ci-cd` SKILL.md; option space in sibling files.

## 1. Set up CI for a new repo
Use the files in `templates/` and the install steps in `pr-loop.md`; the steps below explain what they contain and cover other hosts.
**Goal:** merge-blocking pipeline that stops broken code, <10 min.
**Inputs:** language/runtime + versions, package manager + lockfile, test/typecheck/build commands, deploy target, existing hooks.
1. Read manifests, lockfile, existing scripts, and pick the row of `ci-pipelines.md` → What this project needs; skip the steps below that do not fit it. Create one script entrypoint (`ci` target) that runs install-frozen, typecheck, bug-class lint, unit, build. CI calls only that.
2. Pin runtime/tool versions in a version file read by both local and CI.
3. Workflow: trigger PR + push to main; `permissions: contents: read`; concurrency cancel-in-progress for non-deploy; cache keyed on lockfile hash; actions pinned to SHA.
4. Print executed-test count; fail on zero executed.
5. Add aggregate `ci-ok` job; this is the only required check.
6. Formatting: pre-commit auto-fix; no format failure in CI. Remove prose/markdown lint.
7. Ruleset on main: require `ci-ok`, linear history, no force push, delete on merge; no self-approval gate if solo.
8. Add integration job with real DB service if repo has DB; add secret scan on diff.
9. Where something is deployed: staging deploy on merge (artifact by SHA), prod behind approval, same artifact.
10. Add `.env.example`, document commands in CLAUDE.md/README.
**Checks:** open a PR with a deliberately failing test → blocks; docs-only PR → merges (no stuck pending); cold-cache run passes; time-to-green measured.
**Mistakes:** unpinned actions → pin; tests configured but none run → count check; required check name drift → keep aggregate stable.
**Done when:** failing PR blocked, passing merged, p95 <10 min, command parity local/CI, ruleset active, written in CLAUDE.md.
Sources: `ci-cd` SKILL.md; SRE release engineering; 12-factor build/release/run.

## 2. Release a web app with a canary
**Goal:** expose new version to a slice, verify, widen, with instant abort.
**Inputs:** current version id, SLIs (error rate, p95, key-journey success), traffic level, routing capability, migrations in this release.
1. Run ship-gate for phase. Confirm migrations are expand-only (playbook 4); apply and verify them **before** code.
2. Confirm telemetry tags every event with `release`; capture baseline from concurrent control, not history.
3. Decide viability: if traffic cannot show a 2x error-rate change in the soak, replace canary with staff ring + flag + synthetic journeys (release-strategies.md).
4. Deploy canary beside stable, same config; run smoke and synthetic journey against it via private route.
5. Route **1-5%** (sticky per user); soak ≥ one peak cycle or minimum request count; compare per-release: error rate, p95/p99, key-journey completion, new error signatures, cost/token spend, queue lag.
6. Step 5 → 25 → 50 → 100 with soak at each; one canary at a time; keep migration contract out of this release.
7. Post-deploy watch (30-60 min after 100%): four questions — does it do what was expected, vs previous release, are people using it, anything abnormal (Majors ch11). Run post-deploy-verify.
**Abort:** weight to 0 on divergence, absolute SLO breach, any rollback trigger in post-deploy-verify.
**Mistakes:** comparing to yesterday → concurrent control; "no data" = pass → min sample; aggregate hides canary → split by release; rare paths unexercised → synthetic + flag.
**Done when:** 100% on new version, old artifact retained, canary-vs-control record written (changelog), rollback command timed.

## 3. Put a risky change behind a feature flag and retire the flag
**Goal:** ship dark, expose gradually, then delete flag and dead code.
1. Define flag: name, type (release/ops), owner, created, **expiry date**, removal ticket, default = old behaviour. Add to inventory.
2. One decision point at the composition edge; inject result; evaluate once per request; log flag state in wide event.
3. Safe default if flag store unreachable; never block startup on flag fetch.
4. Tests: new path on, old path (all-off) — both in CI. No schema change controlled by the flag (expand first).
5. Merge flag off; deploy; verify nothing changed with flag off.
6. Enable: self → staff → 5% → 25% → 100%, health compare flagged vs unflagged cohort at each step.
7. Kill-switch drill: turn off at 25%, confirm degraded behaviour, data written by new path still readable by old path.
8. 100% soak one release cycle; then delete the flag-guarded old branch + flag + tests for old path; remove from store; update inventory.
**Mistakes:** flag at 100% forever → CI expiry check; cached response keeps variant → vary cache by flag or evaluate client-side-safe; security enforced client-side only → server check; scattered `if`s → one point.
**Done when:** flag deleted from code and store, old path gone, ticket closed.
Sources: Fowler Feature Toggles; Reilly ch3/ch6.

## 4. Zero-downtime database migration
**Goal:** change shape with no outage and a rollback story.
**Inputs:** table sizes, traffic, oldest client window, engine lock behaviour, pre-image/backup state.
1. Classify: additive / transform / destructive. Destructive → pre-image + restore test first.
2. (order matters) **Expand** release: add nullable column/table/index (concurrent), `lock_timeout` short, retry. Code still ignores it.
3. (order matters) Deploy code that **dual-writes** (old+new) and tolerates both shapes; deploy functions/workers too.
4. (order matters) **Backfill** as idempotent keyset-batched throttled job with checkpoint, dry-run counts, max-row cap, auto-pause on lag/p95.
5. Verify parity: unmigrated count 0, sampled row diff, shadow-read diff rate ~0.
6. Flip reads behind flag; soak; stop writing old.
7. Wait oldest-client window + one release cycle; check zero reads of old shape (grep + usage stats + `client_version` distribution).
8. (order matters) **Contract** in its own release: rename-to-deprecated first, drop after another cycle; keep export.
**Checks:** rehearse entire sequence on prod-sized snapshot; measure lock times; run migration replay + upgrade test in CI.
**Mistakes:** rename in place; single UPDATE; not-null direct; migrate-on-boot race; contract with old clients live → see schema-and-data-rollout.md Detect.
**Done when:** old shape removed, no errors by client version, restore tested, decision recorded in DECISIONS.md if shape is durable.

## 5. Staged mobile rollout and halt
**Goal:** reach 100% only if each cohort is healthy.
**Inputs:** store track config, crash/ANR telemetry by version, remote config/flags, min-version mechanism, halt thresholds.
1. Pre-checks: release-signed build tested; symbols uploaded; server tolerates new and old client; flags for risky features default off.
2. Internal → closed beta ring; soak 24h+.
3. (order matters) Production staged at **1-5%** (or enable automatic phased schedule); write halt criteria first: crash-free delta vs previous version, ANR, startup, key-journey rate, support reports, any data loss.
4. Daily review at each step with minimum sample; step up manually (manual-percentage stores) or monitor schedule (automatic).
5. Breach → **halt**, set kill switches/flags, notify; remember halted users stay on new version. Fix → new build → restart at 1-5%.
6. 100% when healthy; then raise min-version only after availability everywhere.
**Mistakes:** expecting rollback; judging on tiny samples; releasing to all in a hurry; server change coupled to binary day → decouple.
**Done when:** 100% adoption path monitored, old-version share tracked, notes in changelog.
Sources: Apple phased release help; Google Play staged rollout help.

## 6. Desktop app auto-update release
**Goal:** signed update reaching users safely, reversible.
1. (order matters) Version bump, changelog; clean-env build of frozen artifact; **sign last**, timestamp; notarize where required.
2. Smoke the artifact on clean VM; test upgrade from previous release with real user data; kill mid-download and mid-install → old version still runs.
3. Upload immutable artifacts + checksums + signature; never overwrite versions.
4. Publish to beta feed; soak 24-48h; then stable feed with rollout % 5 → 25 → 100 (deterministic install-id bucket).
5. Watch: update success rate, launch success, post-update crash-free rate, support.
6. Rollback: repoint feed (short cache TTL) to prior or ship higher version containing the old code; confirm clients actually take it (test beforehand).
**Mistakes:** updater unsigned/HTTP; swap while running; restart over unsaved work; certificate expiry unnoticed; downgrade refused by updater.
**Done when:** adoption curve healthy, feed rollback proven once, cert expiry on calendar.
See kit `desktop-app/references/distribution.md`.

## 7. Roll back a bad deploy
**Goal:** restore service fast; preserve data; learn.
1. Decide in ≤ few minutes: any rollback trigger true (signup/login broken, data written wrong, exposure, payments, error rate high with unknown cause)? Yes → roll back (or flag off if a flag covers the path — preferred).
2. (order matters) Freeze: stop further deploys/jobs; pause backfills and queue consumers if they write.
3. Check release contained a migration: expand-only → roll code back; contracted/destructive → fix forward or restore pre-image; never blind-revert schema.
4. Execute the rehearsed command: repoint to previous immutable artifact (or router flip / weight 0). Include workers, functions, cron.
5. Verify: version string, error rate back to baseline, primary journey, queues draining, data written during bad window audited (count/diff) and repaired.
6. Communicate status; capture timeline; add the missing check to ship-gate/CI (most valuable line).
**Mistakes:** rollback cannot run (artifact pruned) → retention; rolled app back but not workers; double-processing of messages enqueued by new version; investigating before mitigating.
**Done when:** baseline restored, bad-window data reconciled, postmortem entry, regression guard added.

## 8. Release a prompt or model change
**Goal:** change LLM behaviour without silent regressions.
1. Treat prompt/template (even whitespace or variable rename), model id/version, tool schema, retrieval config, decoding params as one release unit; version it; changelog.
2. Run paired eval old vs new on the golden set + adversarial cases; check guardrail metric, refusal/format-failure rates, token cost and latency percentiles; see `llmops-eval`.
3. Pin exact model version (no floating alias); record retirement date; name rollback target and confirm it is still available.
4. Shadow by replaying logged inputs through challenger offline and scoring (no user-feedback signal from shadow); then flag/cohort 5% → 25% → 100% with per-release telemetry (`prompt_version`, `model` on every event).
5. Run canary prompts (trivial known-answer) at deploy and on schedule.
6. Kill switch/behavioural off-switch tested; fallback model class defined.
7. Track change failure rate for these releases (Huyen ch10).
**Mistakes:** floating model alias changes under you; judging on average not paired difference; changing judge and subject simultaneously; no rollback artifact (prompt file overwritten).
**Done when:** eval report stored, rollout complete, rollback verified, metrics in dashboard.
Sources: Aryan ch7/9/8; Huyen ch10; Majors ch11.

## 9. Hotfix under pressure
**Goal:** smallest safe fix shipped fast without skipping safeguards that matter.
1. (order matters) Mitigate first: flag off, rollback (playbook 7), rate-limit, kill switch. Often removes the need for a hotfix.
2. Branch from the production tag; reproduce with a failing test; minimal fix; no refactors/upgrades.
3. Run the full automated gate (it is already fast); skip only manual steps whose risk you name. Do not bypass required checks by disabling them, since a disabled check protects nothing on the next merge.
4. Migration in fix? Expand-only or no-migration; otherwise reconsider.
5. Deploy through the normal path with accelerated canary (e.g. 10% → 100% in minutes-hours) unless actively losing data; installed apps: staged accelerated + min-version/flags.
6. Verify the symptom is gone via the original detection signal; watch 30-60 min.
7. Merge fix to main (forward only); tag; record what was skipped and why.
**Mistakes:** fix-forward on guess at 3am without reproduction; bundling other changes; Friday-evening deploys without mitigation plan; leaving the temporary hack in.
**Done when:** symptom resolved, regression test merged, skipped steps backfilled, incident note written.

## Further depth
Majors ch3/4/11; Aryan ch7-9; Kleppmann ch5; Reilly ch3/6/8; Google SRE release engineering and canarying (sre.google); Fowler BlueGreen, CanaryRelease, FeatureToggles, ParallelChange.

## Detect (playbook-level review signatures)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Release without written halt/abort criteria | grep release notes/runbook for thresholds | decided under stress → write before staging |
| Hotfix PR touches unrelated files | `git diff --stat` vs incident scope | bundled changes → split; minimal fix only |
| Rollback step references pruned artifact | check registry retention vs runbook | retention too short → keep last N releases |
| Flag-removal ticket absent at flag creation | flag inventory vs tracker | no owner/expiry → add, fail CI after expiry |
| Prompt/model change without eval report or version tag | check PR for eval output; telemetry for `prompt_version` | prompt treated as text → treat as release unit |
