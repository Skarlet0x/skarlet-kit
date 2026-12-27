# Release and cloud rollout strategies

Decide two things separately: **deploy** (bits on servers) and **release** (users exposed). Flags and traffic routing decouple them. Pick the strategy by (a) blast radius if wrong, (b) rollback cost, (c) state coupling (DB, clients, queues), (d) traffic volume available as signal.

## Choosing: comparison

| Strategy | Best for | Cost | Main risk | Upgrade trigger |
|---|---|---|---|---|
| Recreate (stop/start) | internal tools, batch, single instance, tolerable downtime | none | downtime; no instant rollback | users notice downtime |
| Rolling | stateless fleet, default for orchestrators | low (surge capacity) | old+new coexist; slow rollback (re-roll) | need instant rollback or traffic-weighted exposure |
| Blue-green | need atomic switch and instant rollback; risky infra/runtime change | 2x capacity during switch | DB/state shared, in-flight work, warm-up cold caches | want gradual exposure |
| Canary | detect regressions with real traffic before full exposure | routing + per-version metrics | too little traffic for signal; contaminated control | want automated promotion |
| Progressive delivery | canary steps automated by SLO gates | analysis tooling | bad gates = false promote/abort | n/a |
| Ring deployment | known audience tiers (self, staff, beta, all); desktop/mobile/B2B | cohort mgmt | rings too similar to catch anything | n/a |
| Feature flag | decouple release from deploy; per-user control; kill switch | flag debt, 2^n states | stale flags, untested off-path | flag count cap hit |
| Dark launch / shadow | validate backend/perf/model with zero user impact | duplicate load, side-effect isolation | shadow writes real side effects | n/a |

Solo-dev default (derived): rolling or platform-managed atomic swap + feature flags for risky paths + staged rollout for anything installed on devices. Add canary only when traffic gives signal (see Verify under Canary).

## Rolling
**Use when:** stateless, backward-compatible with prior version for the overlap window. **Avoid when:** breaking API/schema change; long-lived connections that pin old version.
**How:** max-surge/max-unavailable set explicitly; readiness probe must test what this instance itself needs to serve, such as its warm-up and its own pool (not just "process up"; a shared store in the check takes every instance out at once); minReady/soak seconds so a crash-looping pod doesn't count as ready; drain connections with grace period > longest request.
**Pitfalls:** both versions serve at once, so every shared interface (DB, queue messages, cache keys, API) must be N-1/N+1 compatible; readiness passes then fails 60s later (memory/warm-up); autoscaler fights surge.
**Verify:** per-version error/latency split during the roll (tag telemetry with `release`); halt on divergence. **Rollback:** roll forward to prior artifact (minutes, not instant); keep prior image pinned and available.

## Blue-green
**Use when:** the unit is a whole environment; switch is a router/alias/DNS-weight change. **Avoid when:** DB changes are not expand-compatible; cost of 2x is prohibitive; sticky sessions/websockets can't tolerate cut.
**How:** deploy to idle, run smoke + synthetic journeys against idle via private route, warm caches/connection pools, switch, keep old environment idle for a rollback window (hours-days), then recycle.
**Pitfalls:** DB is the shared part, so blue-green does not roll back data; writes made in green after switch are invisible to blue on rollback; DNS TTL makes the switch non-atomic (prefer load balancer/alias swap); background workers/cron run in both and double-process; in-flight requests and jobs dropped at switch.
**Verify:** identical smoke results idle vs live before switch; workers singleton-guarded. **Rollback:** flip router; if schema changed, only valid if the schema was expand-only (see schema-and-data-rollout.md).
Sources: Fowler BlueGreenDeployment (martinfowler.com/bliki/BlueGreenDeployment.html); SRE book release engineering.

## Canary
**Use when:** traffic is enough to detect the regression you fear within the soak. **Avoid when:** low traffic (a solo app with 50 req/h cannot detect a 1% error rise) — use synthetic probes + flag + staff ring instead.
**How:** (1) deploy canary beside control, same config, same load shape; (2) route small slice (1-5%), by random request or sticky per-user/tenant/region; (3) compare canary vs **concurrent control**, never vs pre-deploy history (time of day confounds); (4) ~a dozen metrics max, user-facing SLIs (error rate, latency percentiles, key business event rate), not CPU; (5) metric window <= canary duration; (6) widen in steps (e.g. 1 → 5 → 25 → 50 → 100) with a soak per step covering at least one full work unit/peak; (7) one canary at a time.
**Pitfalls:** aggregate fleet metrics hide a bad canary; shared cache/backend contaminates control; sticky users see flip-flop between versions if not pinned; thresholds too tight → false aborts → team bypasses; too loose → misses; batch/queue consumers need a full job cycle; the canary only sees code paths users hit (rare paths: use flags + synthetic).
**Verify:** canary vs control tables per release; an alert on divergence; test the abort path by deploying a deliberately failing build once. **Rollback:** route weight to 0 (seconds), then remove.
Sources: SRE workbook ch "Canarying Releases" (sre.google/workbook/canarying-releases); Fowler CanaryRelease; Majors ch4/11.

## Progressive delivery (automated canary)
**Use when:** releases are frequent and a human watching dashboards is the bottleneck. **How:** steps + analysis gate per step (SLO burn, error ratio, p95 vs control); auto-abort on breach; auto-promote only on pass AND minimum sample size reached. **Pitfalls:** promote on "no data" (zero traffic = pass) — require min requests; gate on a metric the change cannot move; abort fires but old version also broken (use absolute SLO as second gate); automation without a manual halt control.
**Verify:** chaos drill — inject failing build, confirm abort, confirm alert. Derive gates from existing SLIs (see `monitoring-alerting`).

## Ring deployment
**What (non-standard framing):** fixed audience tiers promoted by time + health. Typical rings: dev/self → staff/dogfood → opt-in beta → 5% → all. **Use when:** installed clients (mobile/desktop), B2B tenants, or no routable traffic split. **How:** ring membership is data (tenant/user attribute), not a branch; each ring has an exit criterion (crash-free rate, error rate, support tickets, minimum soak and minimum active users); the early ring must differ from the last ring in the dimension that breaks (devices, OS versions, data size, locale). **Pitfalls:** ring 0 = developer's own fast machine; promoting by calendar not by health; tenants with largest data last but never tested with large data.

## Dark launch and shadow traffic
**Dark launch:** new code path executes in prod, result discarded or hidden. **Shadow (traffic mirroring):** copy real requests to the new version, drop its responses. **Use when:** new data store/index, rewritten service, new model, perf validation. **How:** mirror async (never in the request's critical path or latency budget); strip/neutralise side effects (writes to sandbox store, payment/email stubs, idempotency keys namespaced); compare outputs (diff rate, latency) offline; scrub PII in mirror store. **Pitfalls:** shadow doubles load on shared dependencies; shadow writes hit real DB/send real emails; non-deterministic outputs make diffs noisy (compare normalised/semantic); gives **no user-feedback signal** for the challenger — measures correctness/perf only. For LLM/prompt changes: replay logged inputs through challenger offline and score on the eval *(derived; Aryan ch9)*. **Verify:** diff-rate dashboard; proof (test) that shadow cannot emit side effects.

## A/B experiment (distinct from canary)
Canary = regression detection in minutes-hours; A/B = hypothesis test taking days to significance. Never read an experiment off a canary and don't ride an experiment on top of a rollout (confounds). **How:** hypothesis + primary metric + guardrail metric + sample size/duration fixed **before** launch; sticky stable assignment by user id hash with experiment-specific salt; A/A first on new infra; stop only at the planned sample (no peeking). **Pitfalls:** unit of randomisation ≠ unit of analysis (users vs sessions); novelty effect; sample ratio mismatch (check actual split vs configured; mismatch = bug, discard); too many metrics → false positives. Low-traffic solo apps: usually underpowered, prefer qualitative + before/after with caveat. See `performance` → `references/comparing-numbers.md`. Sources: Fowler CanaryRelease; Aryan ch9; Majors ch4.

## Feature flags: types and lifecycle
Four kinds with different lifespans — treat differently:

| Type | Lives | Decision | Owner | Removal |
|---|---|---|---|---|
| Release (hide unfinished work on trunk) | days-weeks | static per deploy/% | feature dev | delete code path right after 100% + soak |
| Experiment | weeks | per-user sticky | product | delete after decision |
| Ops / kill switch | long-lived | global/segment, instant | on-call (you) | permanent; documented and tested |
| Permission/entitlement | years | per-request user attr | product | is really a feature of the product, not a flag |

**Lifecycle (release flag):** create with owner + expiry date + removal ticket in same PR → off in prod, tested on and off → enable ring by ring/percentage → 100% soak (one full release cycle or a week) → **remove flag and dead branch** → delete from store. A flag at 100% for >2 release cycles is debt.
**Rules:** one decision point per flag, resolved at the edge/composition root and injected, not scattered `if`s; default value = the safe (old) behaviour when the flag service is unreachable; evaluate once per request and pass down (no mid-request flip); flag read must not add network latency per call (cache with short TTL, or bootstrap at start); never nest flags that depend on each other without documenting; cap concurrent flags (e.g. ≤10 live release flags solo) *(derived)*; test the configuration that ships plus the all-off fallback, not 2^n combos.
**Pitfalls:** flag guarding a **schema migration** (flags toggle code, not schema — use expand/contract); flag value baked into cached HTML/CDN/response so users get stale variant; client-side flag exposed = users can flip it (never gate security/entitlement client-side only); flag not logged → can't correlate incidents (log flag state in the wide event); turning flag off after data already written in new format → old path can't read it; targeting by unstable id → flip-flop.
**Verify:** flag inventory report (name, owner, created, age, % rollout); CI fails when expiry date passed; test for the off path exists.
Sources: Fowler Feature Toggles (martinfowler.com/articles/feature-toggles.html); Majors ch4; Reilly ch3 ("build the rollback switch before the risky refactor").

## Kill switches
Ops flag that disables a feature/dependency without deploy. **Requirements:** changeable by you in under a minute from a phone; independent of the thing it kills (not stored in the same DB that is down); defined degraded behaviour (hide, cached, fallback) designed, not "error 500"; **off state tested in CI and exercised in a game day**; auto-trigger on budget (spend) or error thresholds optional. Mandatory for LLM features (behavioural off-switch separate from cost cap; Aryan ch8) and for any third-party integration. Pitfall: kill switch exists but client caches it for hours; or it kills the feature yet the background job still runs.

## Rollback vs roll-forward
Rollback early when blast radius is real and cause unknown; roll forward when cause is understood, fix is small and rollback is itself risky (schema contracted, data migrated). **A flag that can switch the path off beats both** if the flag exists (Majors ch3/11 *derived* for solo). Prerequisites for fast rollback: immutable versioned artifacts retained, config separate from build (12-factor build/release/run: release = build + config, each release id'd and immutable), migrations expand-only, rollback command rehearsed. Rolling back code does not roll back data, messages already enqueued, or emails sent. Rollback of a mobile binary is not possible → flag or forward fix (see mobile-and-desktop-release.md).

## Detect (review signatures)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Deploy "succeeds" but old code serving | compare `release`/build hash in response/health vs built artifact | cache/CDN/old workers → add version endpoint; purge; drain workers |
| Rollback never rehearsed | grep runbook/CI for rollback command; ask for last execution date | untested path → run it in staging, record time |
| Rolling deploy breaks mid-roll | grep for migrations dropping/renaming columns in same PR as code using them | contract in same release → split expand/contract |
| Canary passes with no traffic | check analysis config: min sample, "no data" handling | zero-data = pass → require min requests, else hold |
| Canary compared to yesterday | inspect comparison baseline in config | before/after → compare to concurrent control |
| Flags with no owner/expiry | `grep -rE "flag|toggle|isEnabled"` + flag store export, age > 90d at 100% | debt → remove branch; add expiry check in CI |
| Flag default `true`/new behaviour on error | inspect default arg of flag-client calls | unsafe default → default to old path |
| Security gated by client flag | grep client bundles for entitlement flags w/o server check | UI-only gate → enforce server-side |
| Shadow traffic with side effects | inspect shadow target config: writes, email/payment clients | mirrored writes → stub or isolated store |
| Experiment sample split off configured (SRM) | compare assignment counts with chi-square | assignment bug/bot/redirect loss → discard and fix |
| Kill switch untestable | grep tests for the flag off path | none → add test; add degraded-mode behaviour |
| Blue/green with cron/workers in both | inspect scheduler registration per env | double execution → leader/lock or only-active-env flag |
| Alerts routed to nobody post-deploy | check who is notified for 30-60 min after merge | no watch window → alert author after deploy (Majors ch11) |

## Pitfalls (stories, distilled)
- Contracted a column in release N+1 while a cached old client still wrote it → silent data loss. Expand/contract with oldest-client window.
- Canary looked fine because it received only health-check and bot traffic; real users on a rare path broke. Route by real user sample + synthetic journey.
- Auto-promote shipped a bad build at 3am because an empty metric query returned "no errors".
- Feature flag service outage took the app down because the SDK blocked startup. Default safe, never block on flag fetch.
- Mid-request flag flip: header from old path, body from new → corrupted response. Evaluate once per request.

## Further depth
Majors ch4 (flags/canaries need per-event data), ch11 (post-deploy questions, watch window); Aryan ch9 (shadow vs A/B), ch8 (disablement); Reilly ch3, ch6 (rollback switch, finishing/decommission); SRE workbook canarying; Fowler articles above. Gates: `ship-gate`, `post-deploy-verify`.
