# SLOs and alerting

Gates: see the `monitoring-alerting` SKILL.md Gates (SLO block). This file = parameters, math, alternatives, failure signatures.

## Alert admission test
Page only if BOTH: (a) reliably indicates degraded user experience; (b) response is a systematic judgement path, not rote-automatable. Auto-recoverable failures = business-hours work, not a page. Else: ticket, dashboard, or delete. Every page links to (1) a query pre-filtered on the alerting dimension, (2) a one-page runbook. (Majors ch12, ch14)
Alert fatigue is normalisation of deviance: one dismissed false alarm lowers the bar for the next. Delete or fix flapping alerts the day seen.

## Decision: alert strategy
| Option | Precision | Recall | Detect time | Reset | Verdict |
|---|---|---|---|---|---|
| Static cause threshold (CPU, queue length) | low | low | fast | fast | dashboard only; migrate away |
| Error-rate over short window | poor (fires on negligible budget use) | good | fast | fast | noisy |
| Longer window | better | good | slow | long after incident ends | costly, stale |
| `for:` duration clause | better | poor (intermittent never fires) | scales badly | - | avoid for SLOs |
| Single burn rate | good | weak at moderate burn | ok | long | upgrade |
| Multi-burn-rate, multi-window (default) | good | good | good | fast via short window | use |
| Remaining-budget threshold ("30% left") | - | - | - | - | crude, moves the goalpost, forces freeze; do not use (Majors ch13) |
Source: https://sre.google/workbook/alerting-on-slos/ ; Majors ch13.

## Burn-rate technique (default)
**SLI:** event-based. good = success AND within latency bound (a slow 200 is bad); valid = all user-initiated requests of the journey; exclude synthetic and bot. Time-bucket SLIs ("bad minute") burn a whole minute for a small brownout; 5-minute p95 buckets are too coarse. (Majors ch12-13)
**Window:** rolling 30 days. 7/14-day windows forget; 90 days lets one day burn 90%.
**Burn rate** = observed bad fraction ÷ allowed bad fraction (1 − SLO). Burn 1 = budget exactly spent at window end.
**Parameters (for a 30-day SLO, from the SRE workbook):**
| Severity | Long | Short | Burn | Budget used when it fires |
|---|---|---|---|---|
| Page | 1 h | 5 min | 14.4 | 2% |
| Page | 6 h | 30 min | 6 | 5% |
| Ticket | 3 d | 6 h | 1 | 10% |
Fire only when long AND short both exceed. Short window = fast reset. Alternative from Majors ch13: lookahead windows with baseline ≈ 1/4 of lookahead (1 h look-back drives a 4 h alarm; 6 h drives 24 h); extrapolating more than ~4x flaps without seasonality. Both families agree on shape: short pages, long tickets, act on whichever fires.
**Proportional extrapolation / low traffic:** burn = bad events ÷ budget events expected in the window at typical traffic for that time of day; not the raw failure % of a quiet window. One 3 a.m. error is not a 50% burn. Add a minimum-event gate (e.g. do not evaluate until valid events ≥ ~1/budget_fraction for the window) so n=2 cannot page.
**Low-traffic options (SRE workbook):** synthetic traffic (adds signal, misses real-user faults), group related services into one SLI, make single failures cheap (client retry with backoff, fallback), lower SLO/lengthen window (product decision). For a solo app: lengthen window + minimum-event gate + ticket-only below a traffic floor.
**Target choice:** every extra nine costs engineering. 99.9% ≈ 43 min/month, 99.95% ≈ 22 min, 99.99% ≈ 4 min. Early-warning burn alerts only help up to ≈99.95%; beyond that they merely report. Cap solo targets at 99.9-99.95; ceiling by dependency chain (you cannot exceed the product of your hard dependencies; derived). 1% brownout against 99.99% ≈ full outage against 99%.
**Per-tenant/cohort breakdown:** compute the SLI per tenant, shard, platform, release; one shard at 100% failure hides in a 99.9% aggregate. Alert on global; review worst-N cohorts on a dashboard; page when any high-value cohort burns fast (derived). (Majors ch3)
**Repeat rule:** SLO alert twice in a day = incident, not a blip. The brownout case: a 1.5% error rate for 20 min never tripped consecutive-failure probes yet burned most of the month; the engineer dismissed the first alert. (Majors ch12)
**Budget policy:** budget intact → ship; burning → reliability work first; write the policy before the first burn or it will not be honoured.
**Adoption path:** run SLO alerts low-priority beside old cause-based alerts; when one catches something the old ones missed, delete the old ones. Do not convert in one go. (Majors ch12)

## Synthetic checks: backing, not replacing
- Consecutive-failure probes only detect total outage. They back up the event SLI (also cover "event pipeline dead").
- Probe the real journey (login → core action), tag `is_synthetic`, exclude from SLI denominators and analytics, emit from more than one location.
- Heartbeat: a scheduled job emits `is_synthetic` event at fixed rate; absence alert when none seen for N intervals. Detects dead telemetry that otherwise looks healthy. (Majors ch18, ch22)

## Alerting on absence
| Thing | Absence signal |
|---|---|
| Cron/job | `now - last_success > interval × tolerance` |
| Telemetry stream | heartbeat missing; per-function event-volume floor by time-of-day |
| Queue | oldest-message age, not depth alone |
| Pipeline | freshness vs SLA; row count vs previous run |
| Client crash reporter | crash-free rate per release, and report volume floor (zero reports = suspicious) |
Absence checks live outside the thing watched (separate scheduler/provider), or they die with it. Count `cancelled`, `skipped` and still-queued runs as "did not happen". A watchdog is finished when you have killed what it watches and seen it recover; an untested one tends to fail silently. After the second alert with the same cause, remove the dependency instead of repairing it again.

## Small counts and baselines (Bruce ch2-3)
- n small ⇒ rate estimates are noisy; the standard error of a proportion shrinks with √n. 0 errors in 20 requests ≠ "0%": upper bound of a 95% interval is about 3/n (rule of three).
- Event counts in a fixed interval are roughly Poisson: variance ≈ mean. A threshold at mean + 3·σ_normal is wrong for skewed, long-tailed latency or for counts near 0. Do not set normal-distribution thresholds on latency.
- Derive baselines per hour-of-day/day-of-week from history; use bootstrap resampling of past windows to get an empirical interval, not an assumed distribution. Baselines drift with every deploy; re-derive and compare within the same release stratum.
- Compare releases with stratification (same route, same cohort); a mix shift can fake a regression (Simpson-style; derived).
- Regression to the mean: an extreme window will look better next window without any fix; require a second sample before declaring a fix or a regression.
- Multiple dashboards × many panels ⇒ something will look anomalous by chance; predefine what you look for.
- Never average percentiles; for sampled events use rate-weighted expansion, not the naive median of kept events. (Majors ch16-17)
- Skip anomaly-detection/AIOps alerts: baselines move with every deploy and the "box" is the wrong size. (Majors ch8, ch12)

## Severity routing
Page = human acts now. Ticket = act this week. Else dashboard. Route to where a solo owner will actually see it (phone push/SMS, not email only); test delivery path. Quiet hours decision made explicitly: SLO page windows already encode urgency (2% of budget in 1 h).
Never alert on: CPU/memory raw thresholds on managed platforms, single-request failures, deploys, percent-of-percent. Do alert on: SLI burn, absence, a hard limit you control close to exhaustion (DB connections, function quota, certificate expiry, domain/renewal, spend ceiling read from an exact counter).
Spend ceiling: hard cap reads transactional counters, never sampled telemetry. (Majors ch20)

## Dashboards
Percentile lines on shared axes, threshold as reference line; log axis or ECDF for skewed latency/tokens/cost; never mean ± SD (Wilke ch8-9). One top "is the user fine" row (SLI, burn, synthetic), second row saturation, third per-dependency. Dashboard answers "is it bad"; the event query answers "why".

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Alert config on CPU/mem/queue length only | list alert rules; any rule keyed on user-visible SLI/synthetic? | cause-only alerting → add SLI burn, demote rules |
| Burn alert uses raw failure % over 5 min with no min events | read rule: denominator count guard | single error pages at night → proportional burn + min-event gate |
| Single window, `for:` clause on SLO alert | rule has one window / `for` | flaps or misses intermittent → multi-window multi-burn |
| 99.99% target on one-person app | SLO doc/target | unreachable → 99.9-99.95 |
| SLI counts 200s regardless of latency | SLI query: filter on duration | slow-200 blind → add latency bound to "good" |
| SLI includes synthetic/bot/health-check traffic | `is_synthetic` filter missing | inflated denominator → exclude |
| Page without runbook/link | alert annotations empty | add pre-filtered query + one-page runbook |
| Alert fired >1×/week and was closed "no action" | alert history | delete or fix; log in decisions |
| Cron with no absence alert | list jobs vs alerts | silent stoppage → last-success alert |
| Alert delivered only to email/Slack channel unwatched | routing config | untested path → deliver and test end-to-end quarterly |
| Never fired a test alert | no record of drill | assumption not evidence → fire deliberately, confirm receipt |
| p95 averaged across instances/days | grep `avg(` over quantiles | wrong math → histograms/events |
| Budget alert "30% left" | rule | goalpost → replace with burn alerts |
| Per-tenant SLI absent in multi-tenant app | query SLI grouped by tenant | hidden outage → add breakdown panel |
| Error tracker not verified | no deliberate test error on record | silent no-op DSN → throw test error in prod, confirm receipt |

## Pitfalls (distilled)
- Page for every error: team learns to ignore pages; the real one is dismissed (the brownout case).
- SLO with no budget policy: numbers without consequences.
- Alert thresholds tuned in a quiet week; redo after a release changes baseline.
- Paging on a dependency's status page; put it on dashboard and alert on your symptom.
- Alerts fire but the data to explain them is not on the event (add the dimension).

## Further depth
Majors ch12-13 (SLO, burn math, brownout case), ch8 (anomaly-detection skepticism), ch14 (alert deep links), ch18 (heartbeat). Google SRE workbook "Alerting on SLOs": https://sre.google/workbook/alerting-on-slos/ ; SRE book "Service Level Objectives": https://sre.google/sre-book/service-level-objectives/ . Bruce ch2-3 (sampling distributions, bootstrap, Poisson). Wilke ch8-9 (distributions on dashboards).
