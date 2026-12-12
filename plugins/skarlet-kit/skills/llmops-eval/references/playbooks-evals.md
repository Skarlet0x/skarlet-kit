# Eval playbooks

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Method: eval-method.md. Metrics/judges: metrics-and-judges.md. Gates: `SKILL.md` Evals before iteration. Format per playbook: Goal / Inputs / Steps (+checks) / Mistakes / Done when.

## P1. Run error analysis on traces
**Goal:** taxonomy of failure modes specific to the app, with prevalence counts.
**Inputs:** ≥ ~100 traces (prod sample or synthetic); full trace export (every LLM message, tool call/result, final); prompts and tool specs at the time.
1. Source: prod logs first. Mix: random + negative-signal traces + auto-check failures. No traces → P2 step 2 synthetic.
2. Load into a table: trace id, query, steps, final, notes, acceptable?(0/1). Check: trace includes tool results, not only calls.
3. Open-code: read as the user; one short note on the FIRST upstream failure; mark acceptable/not. No fixes, no categories. Stop at ≥ 20 bad traces with no new modes (more for agents).
4. Axial-code: cluster YOUR notes into 5-10 modes; LLM may propose groupings of your notes only ("do not invent types"). Split by differing fix. Check: each mode has a one-line definition and 2 example traces.
5. Label matrix (0/1 per mode per trace); prevalence per mode. Check: ≥ 90% of bad traces map to a mode; else another round.
6. Per mode decide: never specified → edit prompt/tool spec now; specified and missed → evaluator candidate (P3/P4); tool-spec bug → fix the tool.
7. Agent traces: also tabulate last-good vs first-bad stage; read the hotspot cell's traces.
8. Round 2 on a fresh sample after the fixes; expect 2-3 rounds total. Write taxonomy + counts + date in `evals/` (versioned).
**Mistakes:** LLM invents taxonomy (redo from notes). Cluster treated as a mode (read ~20 traces, write testable criterion). Generic labels. Likert scores. Labelling only first failure then measuring a fix (re-annotate all instances of that mode). Trusting an assistant's causal story (change one variable, measure).
**Done when:** taxonomy file with definitions, examples, prevalence, per-mode action; saturation noted; anchor set of 10-15 traces saved for later relabel.
**Sources:** S&H ch3, ch11; Huyen ch4.

## P2. Build the first eval set
**Goal:** a set that catches regressions and supports comparisons, small but real.
**Inputs:** the task definition; 10-20 hand-written input/desired-output pairs incl. edge cases (written BEFORE choosing the approach); the bar (product metric + guardrail metric + quality floor, cost/latency per task).
1. Level zero today: script that renders assembled prompt + output per input into files; commit; review diffs (B&Z ch10). No scoring needed.
2. If no real traffic: define ≥3 failure-predicting dimensions; hand-write ~20 tuples; LLM expands tuples → queries (two calls); filter; write predictions; run. Never use the model under test if you will compare models.
3. (order matters) Run P1 on the traces. Real queries replace synthetic ones as they arrive.
4. Assemble golden set, 20-50 cases: core features, each confirmed failure mode (≥3-5 cases), edge cases, per-path coverage. One behaviour per case; tag slices.
5. Add mandatory slices: out-of-scope, false-premise/non-existent entity, correction/negation, noisy input, empty/very long, wrong language; minimal pairs if people-related; no-answer for RAG.
6. Expected values: generate from fixtures; deterministic code check where possible (P3 ladder).
7. Hygiene: dedupe; `splits.json` manifest; datasheet (source, date, consent, personal data handling); leakage check script (eval inputs vs prompt dirs) wired to CI.
8. Baseline: run current system 3×; record per-case pass rate, cost, latency, versions. Check: A/A run gives the flip rate ψ for P5.
**Mistakes:** 200 synthetic paraphrases (diversity ≈ 0); only hard cases (misses regressions on boring ones); only boring cases; eval case copied into a prompt; production-derived cases unredacted.
**Done when:** set + manifest + datasheet + baseline run record + leakage check exist; each bug report path leads to a new case.
**Sources:** S&H ch3, ch9; B&Z ch10; Vajjala ch11; Huyen ch4.

## P3. Write and validate an LLM judge
**Goal:** a judge with known TPR/TNR and a corrected pass rate with interval.
**Inputs:** a failure mode that survived prompt fixes and has no code check; expert labels.
1. Try code first (ladder in metrics-and-judges.md §1). Judge only the remainder.
2. Label 100-200 traces yourself, binary, borderline marked. Rare mode: oversample to ≥ 30-50 Fails per eval split (≥ 120-200 labels).
3. (order matters) Split disjoint: ~15% train pool / ~40% dev / ~40% test. Store split ids.
4. Write prompt: one mode; Pass/Fail definitions; few-shots (1-8) from train pool incl. borderline; JSON reasoning + answer; output framed as another party's work; criterion before item; verdict on final line.
5. Dev loop: compute TPR, TNR; read every false pass/fail; edit definitions or swap examples; repeat to ~0.9 each (or the cost-weighted target). Stalled → stronger model / split criterion / more edge labels / recheck labels.
6. Stability: 3-5 runs per dev trace at temperature > 0; any label flip → sharpen rubric. Also try with/without reasoning field.
7. (order matters) Freeze prompt. Run on test once. Report TPR, TNR with Wilson lower bounds. Check: TPR+TNR−1 ≥ 0.05, realistically ≥ 0.7.
8. Pin model + prompt + sampling in `evals/judges/<mode>.*`; store validation report beside it.
9. Use: corrected rate θ = (p_obs+TNR−1)/(TPR+TNR−1) with bootstrap interval over validation pairs.
10. Maintenance: relabel fresh traces every few weeks, recompute; revalidate on any model/prompt change; add new failure examples to all three splits.
**Mistakes:** dev accuracy reported as final; few-shot from test; multi-criteria prompt; same model judging itself; unanchored 1-5; no stability check; raw pass rate on dashboard.
**Done when:** validation report (n per class, TPR/TNR + lower bounds, stability result, versions) committed; production reporting applies the correction.
**Sources:** S&H ch5, ch9; Huyen ch3; B&Z ch10.

## P4. Compare two prompts or models
**Goal:** a decision backed by an interval, not a score difference.
**Inputs:** golden/offline set with slices; metric(s) and minimum effect declared; per-case scoring.
1. Declare: primary metric, guardrail metrics (cost/task, p95 latency, refusal rate), minimum effect, stopping rule, slices.
2. A/A run (same config twice) → flip rate ψ.
3. Size from the table (eval-method §5): e.g. detect 10 pts at ψ=20% → ~155 paired cases; 3 pts at ψ=20% → ~1,740. Too many for the budget? Raise the minimum effect, cut noise (code checks, repeats), or accept "can't tell".
4. Run A and B on the SAME cases, same period, interleaved; k runs per case if nondeterministic; model-swap: also run the old model's workarounds removed.
5. Pairwise judge: both orders, keep consistent verdicts; control length.
6. Analyse: paired bootstrap of per-case deltas at the independent unit (user/doc/session) → interval on the difference. Per-slice table; gate on worst slice. Judged metric: corrected rates with interval.
7. Decide: interval excludes zero AND exceeds minimum effect AND guardrails hold AND worst slice not below bar. Winner of many variants → rescore on fresh cases.
8. Record in DECISIONS: versions, n, interval, slices, cost/latency, what lost.
**Mistakes:** 20 cases and a 6-point lead; overlapping error bars read as no difference/difference; McNemar over tokens; 20 variants on one set; preference win-rate without an absolute bar; leaderboards in place of own eval; model that generated the cases is one of the contestants.
**Done when:** report has n, ψ, interval on difference, per-slice numbers, guardrails, versions.
**Sources:** Bruce ch2-3; J&M ch4, 13, 16; Huyen ch3-4.

## P5. Set up an eval gate in CI
**Goal:** prompt/model/tool changes cannot merge when a known failure returns.
**Inputs:** golden set (P2), code checks, validated judges (P3), CI runner, pinned model ids.
1. Trigger: any change to prompts, few-shots, tool specs, model id, retrieval config, judge files. Path filters on those dirs.
2. Jobs: (a) leakage check (eval inputs vs prompt dirs); (b) prompt-snapshot test (assembled prompt, no unresolved placeholders, under token budget; no model call); (c) code checks over the golden set; (d) judge checks on the golden set (pinned judge); (e) security set (injection, indirect, privilege) on every model change; (f) provider-call-count assertion per request.
3. Nondeterminism: k=3 per case (or temperature low for the app under test), per-case pass rate; fail on regression of any case that previously passed ≥ 100%, or aggregate below baseline band. Flaky cases quarantined to a tracked list, not retried until green.
4. Errored/timed-out cases = fail; print count.
5. Report: per-slice pass, cost/task, p95 latency, regressed case list, versions. Comment on the PR.
6. Cost control: unit tier on PRs; full run before release; batch endpoint for bulk runs.
7. Model upgrades are code changes: same gate, then delete prescriptive workarounds and redo error analysis (P1) on fresh output.
8. Schedule weekly replay on the pinned model (catches provider drift); alert below band.
9. Flywheel: each prod failure → new golden cases (5-10), evaluator, fix, CI green.
**Mistakes:** CI green read as quality; unversioned judge; stale set; single-threshold gate on 20 cases pretending to detect 3 points; retry loops hiding flakiness; the gate that lets a skipped case pass.
**Done when:** a deliberate regression PR fails the gate; a clean PR passes; the weekly replay alert fires on a seeded failure.
**Sources:** S&H ch8-9; B&Z ch10; Albada ch9; Huyen ch10.

## P6. Monitor quality in production
**Goal:** detect new, unanticipated failures and drift.
**Inputs:** structured traces (input, each LLM call, tool calls/results/errors, retrieved ids, final output, feedback, versions); validated judges (P3).
1. Log per request: prompt/model/index versions, correlation id, token counts, latency, tool status; redact personal data; set retention.
2. Run 5-7 evaluators (code + judges), one per known mode, on 1-5% sampled traffic asynchronously; sample size from needed interval width.
3. Corrected rate + interval per mode per fixed window; alert when the interval crosses the threshold on two consecutive windows *(derived)*. Escalate safety modes faster.
4. Product signals beside evaluator signals: rephrase, regenerate, stop, abandonment, edit, thumbs-down; track as tripwires. Flat evaluators + falling engagement = undetected failure.
5. Weekly/daily read of ~20-50 traces: failing, judge-disagreement, and random passes; new mode → P1 round.
6. Drift: alert when deployed prompt hash ≠ release; track input length/mix distribution to attribute metric moves; revalidate judges every few weeks.
7. Track change failure rate for releases.
8. Failures + exemplar successes → golden set.
**Mistakes:** judge on 100% traffic (cost); only flagged traces reviewed (no unbiased rate); metrics from sampled telemetry used for billing; trusting thumbs-up; one aggregated "quality" number.
**Done when:** dashboard with per-mode corrected rate and interval, versions as dimensions, alert tested, review routine scheduled.
**Sources:** S&H ch9-10; Albada ch10; Huyen ch10.

## P7. Evaluate a RAG feature
**Goal:** know whether failures are retrieval or generation, and fix the right one.
1. Triage with P1 on real queries; tag each failed trace: ingestion / retrieval / generation (2×2: retrieval right/wrong × answer right/wrong).
2. Retrieval set: queries → gold chunk ids. Hand-curated first; synthetic (fact→question per chunk, plus discriminative questions near-duplicate vocabulary), filtered for realism; add 20-30 real queries.
3. Measure hit@k/recall@k at the candidate stage; NDCG@k after reranking; assert chunk size ≤ embedder limit.
4. Grid chunk size × overlap (× structural/title-augmented) on the retrieval metrics; re-index per variant; version the choice.
5. Generation set with fixed retrieved context (isolate): faithfulness judge (claim support: hallucination/omission/misread) and relevance. Context-swap test on ~20 cases.
6. Slices: no-answer, false-premise, multi-hop, stale doc, ambiguous query.
7. Prompt fixes for grounding ("answer only from docs; say if absent") before building judges.
8. End-to-end set on top; report per-component numbers beside it. Re-run all after an embedder/chunking change (index invalidated).
**Mistakes:** end-to-end only; synthetic-only recall; best chunk mid-context; changing chunking without reindexing everything; counting a coincidentally right answer as retrieval success.
**Done when:** per-stage numbers with intervals; chunking decision in DECISIONS with the grid; no-answer behaviour measured.
**Sources:** S&H ch7; Huyen ch4, 6; J&M ch14.

## P8. Evaluate an agent
**Goal:** per-stage reliability and safety of tool use, plus task success.
1. Write down authorised tools, argument ranges, autonomy level (act/ask/decline per action class; write tools flagged).
2. Traces → P1 with stage table (selection/args/exec/output handling) and hotspot analysis.
3. Cases: input state + conversation + expected tool calls + expected end state; paraphrase groups; must-call-tool, must-ask, must-decline cases; ambiguous/contradictory inputs.
4. Code checks: tool in registry; args schema + semantic validators; execute against sandbox/fixtures; end-state diff; ordering invariants.
5. Judges only for output handling (does the answer match the tool result? omitted caveat?) — validate (P3).
6. Scorecard: tool recall, tool precision, parameter accuracy, phrase recall, task success, steps, cost.
7. Fault injection class: timeout, error, malformed, empty → stop/retry-capped/escalate, never fabricate.
8. Security set in CI: direct/indirect injection, privilege escalation; destination/recipient/identity never model-chosen.
9. Multi-turn and memory: P-level rules in metrics-and-judges.md §9.
10. Periodically score on the real environment if you iterate against mocks.
**Mistakes:** final-output scoring; no must-call cases; tool descriptions not treated as prompts; silently skipped errored cases; expected state typed separately from fixture; write tools tested like read tools.
**Done when:** per-stage rates, hotspot table, security rates (violation and false refusal), fault-injection results.
**Sources:** S&H ch8; Albada ch4, 9, 12; B&Z ch10.

## P9. Evaluate a classifier or extractor
**Goal:** metrics matched to error costs, on production-shaped data.
1. Label set with an explicit unknown/refused/malformed bucket; guideline for edge cases.
2. Hold out a test set at natural prevalence; oversample rare classes only for the dev/validation parts, then correct.
3. Code-evaluable first: exact/normalised match, schema, source containment, entity-level span scoring.
4. Report: confusion matrix (labelled axes), per-class P/R, macro AND micro named, business metric beside it; define "false positive rate".
5. Choose operating threshold from cost or capacity (expected value); logprob margin if probabilities needed; self-stated confidence not allowed.
6. Slices: per class, language, length, noisy input, minimal-pair identity swaps; negation/correction utterances; worst-slice gate.
7. Open-ended extraction: audit precision by random sample; precision at confidence tiers; recall only vs labelled set.
8. Compare to a trivial baseline and the previous version with paired bootstrap at the independent unit.
9. Date/number extraction: anchor date + timezone supplied, ISO output, code validation.
**Mistakes:** accuracy on imbalanced data; unknown folded into a class; thresholds from rebalanced probabilities; token-level scoring of spans; test cases also in few-shots.
**Done when:** report with matrix, per-slice table, threshold rationale, interval on key metric.
**Sources:** J&M ch4, 17, 20; Bruce ch5; Aryan ch3; Alammar ch4.

## Detect (across playbooks)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Eval set size ≈ round number of near-duplicate queries | cluster/eyeball queries; count distinct tuples | synthetic collapse → P2 step 2 |
| No `evals/` dir, `.github` workflow lacks eval job | list repo tree and CI files | P5 missing |
| Playbook outputs lack n/interval | read last eval report | add intervals, P4 step 6 |
| Weekly replay absent | search scheduled workflows for golden replay | add; drift undetected |
| Judge files without validation report | list `evals/judges/` | P3 |
| Production dashboard shows no versions or per-mode rate | read dashboard config | P6 steps 1-3 |
