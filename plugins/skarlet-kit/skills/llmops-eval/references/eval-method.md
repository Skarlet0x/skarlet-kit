# Eval method: error analysis, datasets, where evals run, comparison statistics

Gates: `SKILL.md` Evals before iteration; number claims: `performance` → `references/comparing-numbers.md`; this file is the knowledge behind them. Numbers are starting points unless marked exact. *(derived)* = our inference, not in a book.

## 0. Core ordering
- Loop: Analyze (read traces) → Measure (evaluators) → Improve. Never build evaluators before reading ≥ ~100 traces (Shankar & Husain ch1, 3).
- Three gulfs decide the fix. Comprehension: you haven't read enough traces. Specification: the prompt never stated it → edit the prompt, no evaluator. Generalization: clear instruction, still fails → evaluator + stronger fix (examples, retrieval, task moved to code, bigger model) (S&H ch1, 5).
- Test: skim the 10 worst traces and ask "did the prompt say what I wanted?" About half of early failures are spec errors (S&H ch12). Tool-spec errors count: a missing "reschedule" tool is not a model failure.
- If the model keeps failing a clear instruction, remove the task from the model (read the sender from metadata, not from text).
- Level zero, before any metric: 5-20 inputs; script writes assembled prompt + output to files; commit; review git diffs. Costs nothing, starts with prompt v1 (Berryman & Ziegler ch10).
- Metric levels unlock decisions: write what each level of a metric authorises (ship, beta, block) before measuring (Huyen ch4).

## 1. Error analysis

### Build the trace set
**Source preference:** production logs > hand-written > synthetic. ~100 traces to start; stop on saturation (last ~20 traces add no new mode), not on count. Simple apps saturate early; agents with many tools need more.
**Production sampling mix:** random slice + negative signals (thumbs-down, rephrase, abandonment, stop) + traces failing automated checks. Failure-driven sampling is high-precision, low-recall; only the random slice gives an unbiased rate. Book starting mix 50% failure-driven / 30% evaluator-disagreement / 20% random: a seed, not a rule (S&H ch3, 10).
**Synthetic traces:** never "generate 50 queries" (collapses to paraphrases). Procedure:
1. Pick ≥3 dimensions that predict failure (feature × persona × input quality: well-specified / ambiguous / out-of-scope).
2. Hand-write ~20 tuples; LLM expands tuples to 100+ (tuples first, queries second, two calls).
3. Filter hard (drop awkward, unrealistic); write predictions of where it will fail BEFORE running.
4. Run end-to-end; export full trace (every LLM message, tool call, tool result, final answer).
- Alternative accepted by the book: 10-20 deeply curated queries enriched over time.
- Model under test must not generate cases when comparing models (self-preference) (B&Z ch10).
- Several samples in one call listing distinct cases > repeated high-temperature calls for variety (B&Z ch10).

### Open coding → axial coding
- Open code: one short free-form note per trace on the **first upstream failure**. Read as the user. Add holistic binary acceptable/unacceptable (forces a side). Don't diagnose causes yet. Stuck? Use known failure types as lenses (hallucination, wrong tool, constraint dropped).
- Stop when ≥ 20 problem traces and no new modes.
- Axial: cluster notes into 5-10 modes specific to this app. Split when causes/fixes differ (hallucinated listing facts vs hallucinated user actions). LLM may cluster YOUR notes ("do not invent categories"); it must not propose a taxonomy from scratch (generic priors: "hallucination", "tone").
- Label matrix: 1 column per mode, 0/1 per trace; prevalence = column mean. Expect 2-3 rounds; merge/split/clarify definitions; never freeze the schema.
- **First-failure labels undercount late-occurring modes.** To measure a fix, re-annotate EVERY instance of the mode being fixed (only that mode) (S&H ch3).
- Likert on first pass = noise. Binary per specific mode reproduces.
- A cluster/chart is not a failure mode: read ~20 traces of it, write a testable criterion, require it to hold on 70-80% of the cluster. LLM-extracted features need a small labelled check; below ~90% agreement use rules or manual (S&H ch11).
- An assistant's explanation of why traces fail is a hypothesis until a one-variable change moves the measured rate. Use assistants to search, summarise, plot; not to conclude (ch11).
- Correlation traps: more tool calls ↔ more failures because harder queries cause both; stratify first (ch11). Trace metrics are skewed: use IQR/percentiles, not mean±sd.
- Intermittent failure: rerun the same query 3-5×; report a rate. One failure ≠ bug, one pass ≠ fix (Albada ch10, S&H ch3).
- Domain expert labels. Outsourced/LLM labelling without context gives superficial labels (S&H ch3, 5).
- Relabel an anchor set of 10-15 early traces periodically; revise earlier labels on drift (ch4, 10).
- Review tool for solo use: hotkeys Next/Pass/Fail/Defer first, failure-tag checkboxes, revisable labels, per-trace tool calls/tokens/latency (a 10× cost trace = looping agent) (ch10).

### Agent traces: localise
- Define stages (parse, args, execute, handle output). For each failed trace record last-good state and first-bad state; count in a from×to table (SQL group-by over JSONL). Hotspot = largest cell. Regenerate after each fix and tool change (S&H ch8).
- Score only the first wrong decision; later steps inherit its error (B&Z ch10).

## 2. Failure-mode archetypes (seeds for lenses, not a taxonomy)
| Feature | Typical modes worth checking |
|---|---|
| Tool/agent | wrong tool; hallucinated tool; constraint dropped from args; empty result treated as success; tool error ignored then fabricated; write action without confirmation; answers from memory instead of calling tool; wrong order |
| RAG | right chunk missed; right chunk retrieved but ignored; context contradicted; answers when corpus has no answer; stale doc |
| Extraction/classify | value not in source; unknown folded into a class; truncated output; relative date without anchor; negation/correction missed |
| Chat | forgets constraint (anchoring / truncation / instruction drift); contradicts earlier turn; over-long vs "quick" request |
| Any | false-premise/non-existent entity accepted; identity-term swap changes output; refusal of valid request |

## 3. Datasets
**Slices (declare each with n):** production-like, known-hard, noisy/typo, out-of-scope, adversarial, per language/script/length, false-premise, correction/negation ("10 minutes instead of half an hour"), minimal pairs swapping one identity term for any feature touching people (Jurafsky & Martin ch4, 15; Huyen ch4; Vajjala ch6).
**Golden set (CI):** 20-50 → 100-200 mature. Each case = one behaviour to preserve. Contents: core features, past production failures (each bug becomes a case), edge cases, per-path coverage (each tool, RAG branch). Add on confirmed failure mode only; retire stale cases (S&H ch9). Capture exemplar successes too (Albada ch10).
**Weights:** a stratified set misstates production rate; reweight strata to production share or report strata separately.
**Case anatomy:** input state + conversation + expected tool calls/params + expected end state + slice tags + source. Generate expected values from the fixture, never type them twice (Albada ch9: the book's own sample mismatches an ID).
**Paraphrase groups:** cases in groups; order invariants (confirm before write, photo before refund) asserted on all members (Albada ch9).
**Leakage:** no eval input in prompt, few-shot, or judge prompt. Mechanical check on every commit (normalise whitespace/case; fail on verbatim hit in prompt dirs). Most common silent CI invalidator (S&H ch9).
**Hygiene:** dedupe; split manifest; datasheet per set; production-derived cases are personal data (pseudonymise, record source) *(derived)*; eval set private if real user data.
**Eval run record:** dataset version, rubric version, judge model + prompt hash + sampling, prompt/model/index versions (Huyen ch4). Record the model id the provider says it served, not the one requested; a router that returns only the alias makes reruns incomparable, so the docs say so.
**Truth corrections:** every judge verdict, label fix and manual check that changed the truth is exported per case and field without values, with who or what decided; scores that rest on corrections say how many *(derived)*.
**Errored, timed-out, skipped cases count as failures; the report prints the count.** Swallowed exceptions inflate averages (Albada ch9).
**Synthetic-data warning:** recall on synthetic QA looks great, users still suffer → add 20-30 real queries (S&H ch7). Synthetic skews extractive; misses multi-hop/judgment.

## 4. Where each eval runs
| Where | What | Size | Fails on |
|---|---|---|---|
| Every change (CI) | golden set; code checks; judges pinned; k repeats for flaky cases | 20-50 → 100-200 | any previously-fixed case regressing; aggregate below band |
| Offline pre-release / model swap | all slices; corrected rates with intervals; cost + latency | all | worst declared slice below bar |
| Scheduled live | weekly golden replay on the pinned model | golden | falls below baseline band |
| Production async | validated judges on 1-5% sample; fixed windows | sized by needed n | interval crosses threshold on two consecutive windows *(derived)* |
| Weekly by hand | failing + judge-disagreement + random traces | 20-50 | new mode found → analysis round |
- CI pass = known failures haven't returned. It is a smoke test, not a quality estimate.
- Unit tier (one model pass) for prompt tuning; whole-loop regression for model/architecture change. Single-prompt effects drown in whole-loop noise (B&Z ch10). Log tokens and latency in every run.
- Flaky case: rerun k=3-5, record per-case pass rate; flaky = neither all-pass nor all-fail. Never retry-until-green.
- CI judge: pinned model version in agent AND judge; unversioned alias lets both move at once.
- Guardrails (inline) are deterministic only (schema, regex, parser). Test on sampled passing traces; false-positive rate < ~1%; log every trip; define fallback (safe message / one bounded retry / simpler path) (S&H ch9).
- Security evals (20-30 injection patterns, indirect injection planted in retrieved/tool content, privilege-escalation: tool outside set, another user's data) run in CI on every model update (S&H ch8).
- **Change failure rate** = share of prompt/model/retrieval releases needing fix or rollback. High = gate too weak (Huyen ch10).
- Metrics conflict (concise vs accurate): rank them before work; safety/correctness guardrails first (S&H ch9).
- Engagement drops while evaluator metrics stay flat → undetected failure; read random traces (S&H ch9).
- Provider drift: metrics shift, you changed nothing → replay golden on pinned id first. Same open model on a different provider also differs (quantisation) (Huyen ch9).
- Model change: run CI; delete prescriptive workarounds that now pass; redo error analysis on a fresh sample; pairwise preference says "better", not "good enough" → also check absolute bar (Huyen ch3). Set max model age.
- Leaderboards shortlist only. Hard constraints (privacy, licence, latency) filter first; own eval decides (Huyen ch4).

## 5. Statistics of comparisons
### Sample sizes (exact; α 0.05, power 0.8, two-sided)
| Comparison | Cases needed |
|---|---|
| Paired, 10-point net change, flips 10% (all one way) / 20% / 30% / 40% | ~80 / ~155 / ~230 / ~310 |
| Paired, 3-point net change, flips 10% / 20% / 30% / 40% | ~870 / ~1,740 / ~2,610 / ~3,490 |
| Independent, 10 points from a 50% base | ~385 per arm (base-rate dependent; 80→90% ~196) |
- Paired n = (z_α√ψ + z_β√(ψ−d²))² / d², ψ = flip share (cases where A and B disagree), d = net difference. ψ can't be below d (v1 "70 cases if <10% flip" was wrong).
- Measure ψ with an A/A run: same config twice (Aryan ch3). Nondeterminism alone creates flips.
- Rules of thumb ("1000 visitors, one week") are folklore; size from variance (Bruce ch3). 3× smaller effect = ~10× cases. Public sample-size tables for unpaired tests are optimistic ~4× for paired work (Huyen ch4, *derived*).
- Effective n = count of the rare event, not rows (382 conversions in 45k views) (Bruce ch3).
- "0 failures in n" bounds the rate below ~3/n (rule of three) (Bruce ch2). 0/50 → upper ~7% (Wilson).
- Single proportion ± 5 points needs ~385, ± 10 needs ~96 *(derived)*. Wilson lower bound for 27/30 = 0.74; 45/50 = 0.79.
### Procedure
1. Declare metric, minimum effect, stopping rule, slice list BEFORE running. One primary metric; post-hoc metric choice = bias (Bruce ch3).
2. Same cases for A and B; same session; interleave (concurrent control, not memory of last week).
3. Interval on the **difference** (paired bootstrap of per-case deltas), not two overlapping error bars (Bruce; Wilke ch16). Bootstrap shows sampling variability, not extra information; small n stays small.
4. Resample at the independent unit: user, document, session. McNemar/per-row tests invalid when errors cluster (word-level, chunks of one doc) (J&M ch16).
5. Gate on worst declared slice, not mean (J&M ch10). Simpson: A wins every slice, loses aggregate when mix shifts; compare within strata (Huyen ch4).
6. m comparisons → 1−0.95^m false-positive chance (20 → 64%); Bonferroni α/m or pre-declare (Bruce ch3). Subgroup fishing counts.
7. Re-score a winner on fresh cases; selecting the best of many variants on one set regresses to the mean.
8. Significant ≠ important: report effect size with interval vs minimum effect.
9. Bootstrap the eval set itself: resample 100 cases; wild score swings = set too small (Huyen ch4).
10. Pass@k vs pass@1: always state k for retry-based success.
- Judged metrics: compare corrected rates; the interval includes judge uncertainty (metrics-and-judges.md §5).
- Online A/B is low bandwidth; solo apps rarely have n. Use shadow mode (run both, serve one, log shared request id) or a per-user flag canary with metrics split by version tag; define guardrail metrics before (B&Z ch10; Albada ch10).
- Feedback signals: negative thumbs are reliable, positives diluted; edits are the strongest signal; regenerate is ambiguous. Validate against labelled traces before relying (Huyen ch10; B&Z ch10).

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Prompt PRs cite no before/after numbers | search PR/CHANGELOG for eval output; look for `evals/` dir | no eval → level-zero suite then golden set |
| Failure-mode list reads "hallucination, tone, verbosity" | compare taxonomy to open-code notes file | taxonomy invented → redo open coding |
| Eval inputs appear in prompt/few-shot/judge files | `grep -rF` each eval input string in prompt dirs (normalised) | leakage → remove from prompt, add CI diff check |
| Eval script has `try/except: continue` or returns None | grep eval runner for bare except, `[SKIPPED]`; compare cases in vs scored | errors dropped → count as fail, print count |
| Model id is an alias / "latest" in agent or judge | grep config for model strings without date/version | silent drift → pin, add weekly replay |
| Winner chosen on < ~80 cases or unpaired means | read compare script: n, pairing, interval | underpowered → size via §5; paired bootstrap |
| Single aggregate score only | report has no per-slice table | Simpson/hidden slice → slice report, worst-slice gate |
| McNemar or t-test over tokens/chunks | grep stats code; check unit of resampling | dependence → cluster bootstrap |
| Expected values hard-coded in two places | diff fixture vs expected files | drift → generate from fixture |
| Golden set unchanged for months, prod bugs not in it | compare bug tracker to golden cases | stale set → one case per fixed bug |
| CI green but users complain | compare CI pass rate to production sampled rate | smoke test mistaken for quality → production eval |
| Docs give eval commands nobody ran | diff README commands against the run manifests' recorded arguments | written from memory -> copy from manifests, run once |
| Score depends on corrections a reader cannot see | count judge verdicts and label fixes per set; look for them in git | hidden truth -> values-free corrections export |
| No prompt/model/index version on stored outputs | inspect trace schema | cannot attribute → add version columns |

## Pitfalls
- Judge scores climb while product metrics are flat: the judge was never validated, or optimised against.
- Fix measured on first-failure labels shows no gain: undercounted mode; re-annotate all instances.
- Eval built for a spec failure that a prompt edit would have fixed.
- Synthetic set from the model under test, then used to rank models.
- Dev-set accuracy reported as judge accuracy.
- Whole eval set rerun on every micro-edit with a judge: cost; use unit tier + code checks, full run before merge.

## Further depth
S&H ch3 (error analysis), ch9 (CI/CD, drift), ch10 (review tools), ch11 (trace analysis). Bruce ch2-3 (bootstrap, power, multiple tests). Huyen ch3-4 (eval pipeline, model selection). B&Z ch10 (example suites, SOMA). J&M ch4, ch13 (paired bootstrap), ch16 (dependence). Albada ch9 (validation pitfalls).
