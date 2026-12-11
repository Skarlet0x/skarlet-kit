# Playbooks: model choice, adaptation, local models, cost/latency, release, feedback

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Each: Goal / Inputs / Steps (default in bold) / Checks / Mistakes->fix / Done when. Detail files: model-choice.md, adaptation-and-local-models.md, inference-cost-latency.md, llm-release-and-ops.md. Eval mechanics: eval-method.md, metrics-and-judges.md.

## 1. Plan an AI feature (bar, metrics, guardrail)
**Goal:** a written bar and decision record before any prompt.
**Inputs:** user problem, 10-20 input/desired-output examples with edge cases, stakes of a wrong answer, volume estimate, data sensitivity.
1. One line: why code/rule/query is not enough. If a lookup/regex/template suffices, stop (Nika ch5).
2. Pick weakest mechanism that works: fixed answer -> template+data -> slot flow -> classifier -> one call -> chain -> agent.
3. Write the bar: product metric; **one guardrail metric that must not worsen**; quality floor (pass rate on golden set per slice); p95 latency (TTFT + total as user sees); max cost per completed task; out-of-scope definition.
4. Classify role: critical vs complementary, reactive vs proactive (proactive needs higher bar), human-in-loop level.
5. Turn the examples into the seed eval set (eval-method.md).
6. Set off switch, fallback class table, budget + hard ceiling.
7. Record in DECISIONS.md: bar, mechanism, model tier, rollout plan, go/no-go owner.
**Checks:** every bar item has a measurement source; guardrail named; cost/task estimated with real token counts.
**Mistakes:** bar says "good quality" -> make numeric on golden set. Only the north-star metric -> add guardrail. Estimating from price/token -> use tokens per task incl. retries/loops.
**Done when:** DECISIONS entry merged; seed eval runs; go/no-go criteria written.
**Sources:** Nika ch2, 5, 6; Huyen ch1; Vajjala ch5-6, 11.

## 2. Choose a model for a feature
**Inputs:** bar (playbook 1), constraints (privacy, offline, licence, languages, context), golden set (>=50 with slices).
1. List hard filters; drop candidates failing them (licence use-restrictions, residency, context, modality).
2. Shortlist 2-4 across tiers using benchmarks only for capability fit.
3. Freeze harness: production prompt, same n-shot, same sampling, same tool set, run each case >=3x on one config to get flip rate.
4. Run all candidates; per-slice pass rate, schema-valid rate, truncation rate, refusal/false-refusal, tokens per task, p50/p95 latency, cost/task.
5. Pair per case vs current best; read every disagreement by hand (judge calibrated to human labels if judge used).
6. **Choose cheapest tier clearing the bar on every slice**; if two tie, lower retirement risk and simpler licence.
7. Pin dated id; record retirement date, licence, rollback target; put calls behind the wrapper.
**Checks:** a slice the winner loses on is named and accepted or routed; no eval case in prompts.
**Mistakes:** leaderboard pick; bare-prompt eval; single run n small; judge from candidate's own family; price/token comparison.
**Done when:** DECISIONS entry with table of scores, cost/task, latency, licence row in inventory.
**Sources:** Pai ch5; Huyen ch3-4, 9; Alammar ch12; Aryan ch3, 7.

## 3. Decide whether to fine-tune
**Inputs:** eval failures from current best prompt/RAG setup; base-model retirement date; data availability.
1. Confirm prompt effort was systematic and versioned (>=3 prompt variants + examples scored on the eval). If not: stop, do that.
2. Classify each failure: information / behaviour / capability / overload / cost. **Fine-tune only behaviour, overload, or cost/latency distillation.**
3. If information -> RAG/tools; if capability -> bigger tier/decompose/verifier.
4. Check data: >=50-100 clean on-distribution examples (target hundreds-1k), licence/ToS of sources and of any synthetic generator, PII scrubbed, eval items excluded.
5. Pilot at 25/50/100% size; flat curve -> stop. Define regression suite from base capabilities.
6. Cost it: data work + training + serving + retrain on each base update, vs prompt tokens saved (with caching). State payback horizon vs base-model retirement.
7. Decide; log in DECISIONS (alternatives rejected: prompt, RAG, bigger model).
**Checks:** go only if pilot beats best prompt on target slice by margin above noise AND regression suite flat.
**Mistakes:** tuning for facts; tuning before eval; train/serve template mismatch; evaluating only the target task; ignoring that adapter dies with base.
**Done when:** decision recorded with the failure table, payback horizon, and rollback path (base + prompt).
**Sources:** Huyen ch7-8; Pai ch6-8; Aryan ch5; Sanseviero ch6.

## 4. Run and validate a local model
**Inputs:** hardware (RAM/VRAM, accelerator), task + golden set, licence constraint.
1. Size check: weights x1.2 + KV at target context fits in fast memory; avoid MoE on small machines.
2. Pick runtime (Ollama/llama.cpp/OpenVINO-style) for the hardware; keep runtime config in repo.
3. Pin: weights digest, quantization, template, context length, instruct variant, runtime version, sampling params; licence row.
4. Template test: render one known conversation via the runtime; diff against stored golden prompt string; check first reply non-empty/sane.
5. Set context length and max new tokens explicitly; assert prompt tokens < window with target tokenizer.
6. Startup log + health check: device, offloaded layers, quantization, digest; fail if accelerator absent.
7. Structured output: grammar/schema-constrained decoding; measure its overhead.
8. Benchmark: prompt-eval vs generation tok/s, TTFT, cold vs warm, sustained N runs, at real context. Compare with bandwidth/weights floor.
9. Eval on golden set + unanswerable/absurd prompts + repetition check + per-language slices; compare to hosted baseline.
10. Decide fallback (hosted with consent, or refuse) when local unavailable.
**Checks:** tok/s plausible vs floor; no CPU fallback; golden prompt diff empty; eval >= bar.
**Mistakes:** moving tag; default context truncating; judging "it runs" as pass; thermal throttle in short benchmarks.
**Done when:** inventory row, golden prompt file, benchmark table, eval report committed.
**Sources:** Sanseviero ch6, App B; Huyen ch5, 7, 9; Fregly ch4, 16; Alammar ch7.

## 5. Quantize and validate
1. Baseline: highest-precision variant that fits; run eval + benchmark (quality, speed, memory) on target hardware/context.
2. Candidate ladder: 8-bit -> 6/5-bit -> 4-bit; stop descending when any gate fails. Prefer smaller model at higher precision over <4-bit.
3. For each: golden eval incl. format adherence, refusal/safety cases, borderline-fact cases, per-language slices; tok/s (prompt and gen), TTFT, peak memory.
4. Compare paired vs baseline; read every case that flipped.
5. Choose by constraint: smallest quantization that keeps quality within agreed tolerance AND is faster/fits. If not faster, no reason to use it (some 8-bit paths are slower).
6. Pin resulting artefact digest; record method; re-validate on runtime/model/template update. For converted formats (OpenVINO-style) validate converted vs source.
**Mistakes:** trusting "<1% loss"; measuring on tiny context; skipping safety/format cases; loading model in wrong numeric format.
**Done when:** table of variants x (quality, tok/s, memory), chosen digest recorded.
**Sources:** Fregly ch16, 19; Sanseviero ch6; Pai ch9; Huyen ch7; Alammar ch7.

## 6. Cut LLM cost
1. Baseline: cost per completed task by feature, from transactional usage counters; break down input/cached/output/reasoning, retries, loop iterations, judge/embedding calls.
2. Find top contributor (feature x token class). Fix biggest first.
3. In order: output length cap + terse formats -> remove hidden/duplicate calls (call-count test) -> prefix caching (stable-first, verify hit) -> shrink context (reranker + smaller k, tool defs, history summary verified) -> batch endpoint for offline jobs -> static route cheap tier for easy call sites (eval per slice) -> cascade/router only if easy-share high -> cache responses (keyed safely) -> distil/local.
4. After each: eval before/after (quality must hold on all slices) + cost/task; keep only changes with positive net.
5. Add alerts: per-user quota, daily budget, provider-side limit, anomaly on tokens/request.
**Mistakes:** saving tokens that lowers quality unnoticed; semantic cache without wrong-hit rate; counting only price/token.
**Done when:** cost/task before/after with eval equal; budget alarms active.
**Sources:** Huyen ch9-10; Pai ch9, 13; Fregly ch16; Aryan ch3.

## 7. Cut latency
1. Define SLO (TTFT, total, p95) per interaction; measure p50/p95/p99 from real traces with spans: pre-model steps, model TTFT, decode, post-processing, network.
2. Find largest span. Typical order of fixes: stream output -> cut output tokens -> parallelise independent steps (retrieval + PII + routing) -> shrink prompt (prefill) / cache prefix -> smaller tier on hot path -> pre-compute/warm (keep-alive local model, warm connections) -> speculative first response (cheap model, then refine).
3. Remove serial waterfalls; avoid retry-on-timeout doubling; set timeouts below user patience with fallback.
4. For guardrails needing full output: stream a placeholder/progress, or run guard on chunks where safe.
5. Re-measure with n and percentiles; compare paired by input length bucket.
**Mistakes:** averaging; testing tiny prompts; ignoring cold start; TTFT without hidden steps.
**Done when:** p95 within SLO at representative load, recorded with n.
**Sources:** Huyen ch9; Fregly ch15-17; performance skill.

## 8. Migrate to a new model or provider
1. Trigger recorded (deprecation, eval win, constraint); not leaderboard.
2. Inventory dependents: prompts, tool schemas, parsers, token budgets, cache keys, eval harness, fallbacks.
3. Extend golden set with recent failures; freeze.
4. Run old vs new: (a) unchanged prompt, (b) minimally adapted. Per-slice paired diff + absolute pass vs bar; flip-rate noise floor.
5. Read all regressions; fix prompt/tool desc; delete obsolete scaffolding and re-test.
6. Check non-quality: tokens/task, cost, latency, truncation, stop reasons, refusal, format validity, tone, rate limits, tokenizer cost per language.
7. Replay logged production inputs through challenger, score.
8. Cohort rollout behind flag; monitor guardrail + bands; rollback model/prompt named; keep old pin until retirement margin.
9. Update inventory, DECISIONS (supersede old), golden replay baseline.
**Mistakes:** alias ids; migrating on average; fallback unevaluated; forgetting cache keys include model id.
**Done when:** full traffic on new pin, baseline band reset, old model decommissioned or documented rollback.
**Sources:** Huyen ch4, 9-10; Aryan ch7; Shankar ch9.

## 9. Roll out an LLM feature
1. Preflight checklist: bar met on eval; adversarial + out-of-scope + unknown cases pass; output caps; stop-reason handling; guard on-fail actions; off switch tested; fallback table; budget/rate limits; PII/privacy review; logging redaction; model inventory row; prompt hash alert; canary prompts; weekly replay scheduled.
2. Internal users 1 week: collect traces; read ~100; promote failures to eval.
3. Cohort (flag): small % or allowlist; watch bands (format, refusal, truncation, fallback, latency p95, cost/task, guardrail metric) for enough events.
4. Go/no-go vs written bar, recorded; no-go returns to step 2.
5. Public: keep flag; post-deploy agenda checks; incident runbook line.
6. Track change failure rate for subsequent releases.
**Mistakes:** rollout without rollback target; judging on volume; no baseline for bands.
**Done when:** go/no-go recorded, dashboards + alerts live, flag tested off.
**Sources:** Nika ch2; Aryan ch7-9; Huyen ch10; Majors ch3, 11.

## 10. Collect and use user feedback
1. Decide questions feedback must answer (is output accepted/edited/wrong; why).
2. Instrument implicit signals (accept as-is, edit + final text, regenerate, stop, rephrase, abandon, escalate, copy) and optional explicit thumbs+reason at error moments. Keep manual path.
3. Store with each: request id, prompt/model/index versions, retrieved ids, output, signal, timestamp, tenant (hashed). State purpose, retention, deletion path.
4. Label ~50-100 traces by hand; check each signal predicts true quality; drop weak signals; check rating distribution for leniency.
5. Weekly triage: cluster negative traces -> failure classes -> eval cases (pseudonymised) -> fix prompt/retrieval/tool -> eval -> release.
6. Report: acceptance/edit rate by version, top failure classes, intervention rate for agents.
**Mistakes:** auto-tuning on thumbs; treating regenerate as failure; feedback without version columns; storing PII without purpose.
**Done when:** signals validated, triage loop scheduled, failures flow into eval set.
**Sources:** Huyen ch10; Aryan ch3, 7; Nika ch8.

## Detect (for reviews of these workflows)
| Symptom | Check | Cause -> fix |
|---|---|---|
| Feature PR has no bar/guardrail | read PR/DECISIONS | skipped planning -> playbook 1 |
| Model/prompt change PR lacks before/after eval numbers | PR body, CI artefacts | unreviewable -> run eval, attach |
| Cost claim w/o per-task figure | search PR for "cheaper" w/o tokens/task | per-token reasoning -> measure |
| Local model setup lacks golden prompt file / digest | repo search `golden`, Modelfile, config | unpinned -> playbook 4 |
| Fine-tune PR with no failure table or regression suite | PR | wrong lever -> playbook 3 |
| Rollout PR missing flag/rollback | grep flag usage | no off switch -> add |

## Further depth
All four reference files in this folder; Huyen ch4, 7-10; Pai ch5-9, 13; Aryan ch5, 7-9; Nika ch2, 5-6, 8; Fregly ch16; Sanseviero ch6; Alammar ch12.
