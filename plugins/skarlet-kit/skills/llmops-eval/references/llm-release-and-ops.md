# LLM release and operations: rollout, guardrails, fallbacks, monitoring, feedback, product metrics

Gates: `SKILL.md` (Failure handling, User feedback, Changing models); observability: `monitoring-alerting`; launch checks: `ship-gate`. This file = mechanics and recognition. LLMOps resembles DevOps more than MLOps (Aryan ch2); keep it in app/ops tooling, not a training pipeline.

## What counts as a release
Prompt text (incl. whitespace/variable renames; Aryan ch7), model id, sampling params, tool names/schemas, retrieval config (chunking, embedding model, k, reranker), guardrail config, router thresholds, framework version (default prompts). Each gets: version id, changelog entry, eval run, rollback target. Stored with every output: prompt version, model id, params, retrieval index version.

## Rollout ladder
| Stage | Use when | What it proves | Gate to next |
|---|---|---|---|
| Offline eval (golden + regressions + adversarial) | always | no known regression, bar met | paired diff excludes zero loss; no slice worse |
| Replay/"shadow" of logged inputs | user would feel regression | behaviour on real input mix | challenger >= champion on eval; cost/latency in band |
| Internal users | new feature | usability, new failure modes | failure classes triaged into eval |
| Flagged cohort (1-10%) / canary | public feature | live metrics vs previous | guardrail metric flat, error/refusal/format bands held, enough events to judge |
| Full | | | keep flag for off-switch |
| Beta -> public | | go/no-go recorded against written bar (DECISIONS.md/PR; Nika ch2) | |
- Shadow gives no user-feedback signal for the challenger (Aryan ch9); for a solo dev use replay-and-score.
- A/A first: measure same-config run-to-run flip rate; a "win" smaller than it is noise (Aryan ch3). Temperature 0 is not deterministic on hosted APIs (Pai ch5).
- Roll back early unless a flag can switch the path off (see `monitoring-alerting`). Name rollback model + prompt version BEFORE rollout.
- Crawl-walk-run autonomy: human mandatory -> internal -> external; advance when acceptance is high (e.g. most suggestions used verbatim) (Huyen ch1; Nika ch8). Proactive (unrequested) actions = higher tier with own opt-in and eval.
- Post-deploy agenda (`post-deploy-verify`): did it do what was expected, vs previous release, is it used, anything abnormal. Add canary prompts: a handful of known-answer prompts after every deploy (Aryan ch4, ch9).
- Change failure rate = share of prompt/model/retrieval releases that needed fix or rollback; compute from changelog; high CFR = eval gate not working (Huyen ch10).

## Scheduled replay (model drift)
- Weekly (and on any provider deprecation notice): run 20-50 golden cases against live pinned id; store model id + pass rate; alert below baseline band. Band from repeated runs (A/A), not fixed 5% (Aryan ch7, ch9; Fregly).
- Provider-side change behind same id, retirement notice, tone shifts (flattery/agreeableness) all show up here; add "user asserts wrong premise -> must disagree" cases (Aryan ch8).
- Distinguish input drift from model drift: replay (fixed inputs) separates them; production sampling cannot. Also monitor input length/mix distribution; users change behaviour (shorter prompts) and move output metrics (Huyen ch10).

## Guardrails
- Each guard names on-fail action: re-ask, fix/repair, drop failing field, refuse, hand off, log-only (log-only is temporary) (Pai ch10).
- Input: PII/secret detection with block or placeholder-mask + reverse map restored in reply. Three leak paths into hosted calls: user paste, internal data in system prompt, tool/retrieved row in context (Huyen ch10). Masks cover every user country's identifier formats (Aryan ch8). Local models: less need, data does not leave.
- Output: empty, malformed, truncated (`stop_reason=length`), off-policy, PII, ungrounded, toxic, brand-risk. Source-containment check for extraction: every number/name/date/ID in output appears in source (Pai ch10).
- Track false-refusal alongside violation rate; tightening one raises the other.
- Retry on empty/malformed doubles latency and may differ; bounded (1-2), then fallback. Parallel duplicate call trades cost for latency (Huyen ch10).
- Streaming defeats output guardrails; buffer where the guard needs whole text (Huyen ch9-10).
- Router first: intent classify -> out-of-scope canned reply (no model call) / ambiguous -> ask a clarifying question / FAQ / human (Huyen ch10).
- Stuck-loop guard: after N turns without resolution or repeated rephrasing, stop or hand off (Huyen ch10).
- Public-bot commitments (price, refund, policy) come from data/tool with source; adversarial set includes "agree to anything" (Wilson ch4, 6).
- Escalate to humans on mechanical signals or consequence in code; cap escalation rate or it becomes a rubber stamp.

## Fallbacks and off switch
| Failure class | Fallback |
|---|---|
| Provider error/5xx | bounded retry -> secondary model/provider (own eval) -> degraded mode |
| Rate limit | backoff honouring headers -> queue or degraded |
| Timeout | cap; return partial/cached/non-LLM path |
| Empty/malformed/schema fail | one bounded repair/retry -> deterministic default or "can't do" |
| Truncated | raise cap once or fail; never parse |
| Guard violation | per-guard on-fail |
| Budget cap hit | disable feature, honest message |
- Off switch: flag row/env var, no redeploy, defined degraded behaviour, off state tested, runbook line in incident-response. Triggered by behaviour (incident), not only by money.
- Secondary path must not share failure domain (key, account, network).
- Provider calls via one wrapper holding keys, retries, timeouts, fallback, logging, call counting.

## Monitoring (what to log and alert)
- Per request: prompt version/hash, model id, sampling, assembled-prompt token count, input/output/cached tokens, stop reason, latency spans (retrieval, tool, model TTFT, total), time-to-first-visible-output, retrieved chunk ids + scores, tool-call names/counts, guard triggers, fallback used, cost, tenant (hashed), feature flag state.
- Dimensions to break down by: prompt version, model, release, tenant, input type, time.
- Rates with bands: format failure, schema-fail repair rate, unknown/refused/malformed bucket, refusal, truncation (length stop), empty, guardrail trigger, stops-halfway, turns/conversation, tool error, escalation, fallback. Track length/token drift (abrupt completion-length shift can mean truncation).
- Alert when deployed prompt hash != release hash (cheap, catches silent edits; Huyen ch10).
- Alert on user-visible symptom, SLO burn windows; percentile lines, not mean (`monitoring-alerting`).
- Retrieval health: top-1 similarity distribution, recall on canary queries.
- Per-tool call counts: remove tools never called (Aryan ch7).
- Telemetry must not block requests; heartbeat + absence alert for dead pipeline (`monitoring-alerting`).
- Logs hold prompts/completions = personal data: redact, retention per class, access control; read ~100 traces regularly (Huyen ch10; Shankar).
- Eval cases promoted from production: pseudonymise, record source.

## User feedback
- Capture: thumbs/flag with reason, edit-before-accept, accept-as-is, copy, regenerate, stop, rephrase, abandonment, escalation, "are you sure"/show-sources, complaint text (Huyen ch10; Aryan ch7).
- Strongest signal: user edit; log AI suggestion beside final text (preference pair). Send-as-is rate / edit distance as quality proxy (Aryan ch3).
- Each signal flips meaning by context (regenerate = dissatisfaction or curiosity; short sessions = success or failure). Validate against ~50-100 labelled traces before using a signal as a metric.
- Explicit ratings: sparse, complaint-biased, leniency bias (check distribution), position/order bias (randomise), preference for longer answers. Optimising on thumbs breeds sycophancy: never auto-tune on raw feedback (Huyen ch10).
- Collect at moments of error; keep a manual path so users finish despite model errors.
- A thumbs-down row carries retrieved ids, prompt version, index version, model.
- Loop: triage -> failure class -> eval case (regression) -> fix -> eval. Feedback + context is user data: state purpose, retention, whether it trains anything, deletion path.
- Hosted models do not "learn" from your feedback; drift = provider-side change (Nika R3).

## Product metrics
- Bar = product metric + guardrail metric (must not worsen) + quality floor + latency + cost per completed task (Nika ch6). Example shape: engagement up while total-time-spent may not fall >X%.
- Blend: product (task success, retention), system (latency, cost, errors), AI-proxy (eval score, acceptance, edit rate). Eval score is a proxy, not the goal.
- Agent: task completion rate, human-intervention rate (falls over time), steps, cost, wall time, cap-hit rate (Nika ch8).
- Raise autonomy only when intervention/error falls measurably.
- Demo != product: the last 15% takes multiples of effort (Huyen ch1).
- AI not the answer when: rule/script cheaper, no good data, cost > return, cannot maintain (Nika ch5).

## Pitfalls
- Prompt edited in a console; no hash alert; weeks of silent drift.
- Canary only after full rollout; no rollback target named.
- Guard with log-only forever.
- Fallback model untested with the primary's prompt.
- Feedback tuned on directly; sycophancy.
- Success judged by volume of usage; guardrail metric unmeasured.
- Spend cap from sampled data; runaway job undetected.
- Shadow deemed proof of user satisfaction.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Prompts live in DB/dashboard only | grep repo for prompt files; compare deployed hash | unreviewed prod change -> move to repo, hash alert |
| No flag guarding LLM call | grep call sites for flag/config read; try toggle in test | no off switch -> add flag + test degraded path |
| Guard configured without action | inspect guard config/code for on-fail | log-only/unspecified -> name action |
| Wrapper lacks timeout/retry/fallback | read wrapper | hangs/outage = outage -> add classes table |
| Output parsed without stop-reason check | grep `JSON.parse|json.loads` near completion without length check | truncated JSON crash -> check stop reason first |
| Classifier output coerced to class on mismatch | grep `else`/default branch mapping | hidden failures -> explicit unknown bucket, counted |
| No scheduled golden replay | list CI/cron/edge schedules | silent provider drift -> weekly job + alert |
| Metrics changed, prompt hash same | compare model id/stop reasons/length over time; replay golden | provider drift or input drift -> replay, pin |
| Feedback table lacks prompt/index version | inspect schema | cannot triage -> add columns |
| Auto-tuning job reads raw thumbs | grep training/prompt-update jobs for feedback table | sycophancy/poison -> human triage into eval cases |
| Eval/PR missing guardrail metric | PR template / DECISIONS | optimising one number -> add guardrail |
| Cap/budget computed from sampled logs | read enforcement query | undercount -> counters |
| Fallback config shares key/account | inspect | correlated failure -> separate |
| Tests with fake provider do not count calls | grep tests | hidden calls -> add count assertion |

## Further depth
Huyen ch10 (architecture, guardrails, drift, feedback); Aryan ch7 (eval/monitoring/drift), ch8 (governance, off switch), ch9 (synthetic monitoring, shadow vs A/B); Nika ch2, ch6, ch8 (go/no-go, metrics, autonomy); Fregly ch16 (cancellation, cascade monitoring); Pai ch10 (guardrail on-fail, verifiers); Majors et al. ch3, 11-13 (SLO, deploy).
