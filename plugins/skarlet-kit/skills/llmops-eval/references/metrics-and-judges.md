# Metrics and judges

Method and statistics: eval-method.md. Gates: `SKILL.md` Evals before iteration. *(derived)* = our inference.

## 1. Mechanism ladder (cheapest honest first)
1. Code check: schema, regex, parse, execute, state assertion, registry lookup, source containment.
2. Reference-based match with a stated notion of "same" (functional or partial-aspect match).
3. Cheap classifier (small NLI/entailment model) on 100% of traffic.
4. Binary LLM judge, one failure mode, validated.
5. Anchored ordinal judge for graded aspects; pairwise for A-vs-B only.
6. Human review.
- Build a reference-free AND reference-based check per significant mode where feasible. Reference-free scales to production; reference-based drives CI (S&H ch5).
- Hybrid in production: cheap classifier on all traffic + expensive judge on ~1-5% (Huyen ch4; S&H ch9).
- Cost: a judge per request doubles spend; 3 criteria ≈ 4× calls. Budget it.

## 2. Code checks
- **Structural:** JSON parse + schema; tool name in registry; arg types; required fields; length/bullet-count limits.
- **Executability:** run generated SQL/tool call against a fixture; run generated code's tests/linter. "Looks right" ≠ works. Functional correctness is the ultimate metric (Huyen ch3).
- **Partial-aspect match:** pick the aspect that separates breaking from benign divergence (right tool called; any heating action vs exact value; compare after stripping comments/whitespace). Too specific = false fails; too general = false passes (B&Z ch10).
- **AST/regex for constraints:** WHERE-clause presence for each user-stated filter.
- **Source containment:** every number, name, date, ID in an extraction/summary appears in the source (Pai ch10).
- **End-state assertion:** DB/state diff after run; expected state generated from the fixture.
- **Ordering invariants:** confirm-before-write, lookup-before-answer, asserted over traces.
- **Per-requirement checklist:** each prompt requirement → one verifiable check (code if possible, else one yes/no judge question). Separates "can't" from "instruction unclear" (Huyen ch4 IFEval/INFOBench style).
- **Dates:** require anchor date + timezone, ISO 8601 output, code-validated, resolved date echoed to user (J&M ch20).
- **Unknown bucket:** classifier/extractor outputs include unknown/refused/malformed, counted separately, never folded into a class.
- **Truncation:** stop_reason=length is a failure class; never score truncated JSON.

## 3. Reference-based text metrics
| Metric | Use for | Don't use for |
|---|---|---|
| Exact match / token F1 | short factual spans, multiple choice | free text; "contains reference" accepts wrong answers |
| Edit distance / post-edit distance | translation/transcription; human edits minimally, measure distance | — |
| BLEU / ROUGE | regression of ONE pipeline over versions only | comparing architectures, human vs machine, correctness; tokenisation-sensitive (pin the implementation) |
| chrF | cross-language, robust overlap | document coherence |
| Embedding similarity | paraphrase tolerance, diversity (avg pairwise cosine over a chosen pair set) | correctness; quality depends on the embedding model, judge it on your task |
| WER (ASR) | transcripts | slot-critical dialogue (equal word weight: "a" = "Tuesday"); use slot/concept error rate |
| Entity-level P/R/F | NER/extraction | token-level scoring (partial span = FP + FN) |
- Pin metric implementation and text normaliser (case, punctuation, numerals, whitespace) for both reference and output; unnormalised WER measures formatting (J&M ch13, 16).
- Reference sets miss valid answers; references can be wrong: audit a sample when scores look low.
- Open-ended extraction: recall unmeasurable → estimate precision by random sample audit; precision at confidence tiers (J&M ch20).

## 4. LLM-as-judge: design
**Prompt contents (S&H ch5):** one failure mode; explicit Pass and Fail definitions copied from error analysis; few-shot examples (clear + borderline) from the train pool; JSON `reasoning` (1-2 sentences) + `answer`. One criterion per judge; multi-criterion judges are the most common alignment failure. Omitting examples is the most common prompt error. Gains plateau after ~1-8 examples; more can hurt.
**Framing (B&Z ch10; Lakshmanan & Hapke P17):**
- Present the output as someone else's work (self-grading triggers conflicting biases).
- Define task and aspect BEFORE the item; analysis first, fixed verdict line last.
- Validate with and without the justification field; keep whichever has better TPR/TNR *(derived)*.
**Output form:**
| Form | Use when | Risk |
|---|---|---|
| Binary Pass/Fail (default) | one failure mode; cheap to validate with TPR/TNR | borderline cases need a rule |
| Anchored ordinal (SOMA: question per aspect, described level per point, 1-5) | graded aspect (helpfulness, completeness) | needs few-shots for every level; unanchored "is this good?" never allowed |
| Pairwise, randomised order, both orders run, keep consistent verdicts | A-vs-B comparison | position bias (~26% for one strong model in the original study); verbosity bias → control length |
| Claim decomposition + per-claim check | faithfulness/factuality (SAFE-style) | cost; NLI classifier is cheaper |
- Other intents: split "right thing chosen" from "carried out right"; split "enough" from "not too much" instead of a "just right" question (B&Z ch10).
- Absolute judge scores ("81% good") mean nothing alone; compare relatively or validate and correct (B&Z ch10).
- Long documents: give the judge only the relevant span (the source paragraph), or judge chunk by chunk and aggregate (S&H ch8).
- Judge = model + prompt + sampling. Any change is a different judge; month-over-month trends are invalid across a change (Huyen ch3). Re-score a fixed anchor set after any change *(derived)*.
- "Different family from the app" is *(derived)*; the book says only a separate LLM. Same model grading itself shows self-enhancement bias (Huyen: 10-25% win-rate inflation).
- Judge consistency ≠ accuracy: examples raised consistency 65→77.5% while quadrupling cost (Huyen ch3).
- Fine-tuned judges are rarely feasible; manual prompt iteration first (S&H ch5), optimisers later.

## 5. Judge validation (S&H ch5, with v2 corrections)
1. One trusted expert labels 100-200 traces (borderline marked). Rare failure → oversample to reach 30-50 Fails per eval split.
2. Split disjoint: ~10-20% train pool (few-shots), ~40-45% dev, ~40-45% test; ideally 30-50 Pass and 30-50 Fail in each of dev and test. Dev items never in the prompt; test never looked at while tuning.
3. Loop on dev: run, TPR (Pass called Pass) and TNR (Fail called Fail), read false passes and false fails, fix definitions/examples, repeat. Stop at ~0.9 each, tuned to which error costs more. TPR/TNR rather than precision/recall because they map directly to bias in the estimated pass rate; kappa is a team tool.
4. Stalls: stronger model; decompose the criterion; add edge-case labels; recheck your labels.
5. Freeze; run once on test. Report **Wilson lower bound** of TPR and TNR (27/30 → 0.74; 45/50 → 0.79; 9/10 → 0.60).
6. Stability: run the judge 3-5× per trace at temperature > 0. Reasoning may vary; a flipping label = ambiguous rubric (not "set temperature 0").
7. Correct production estimates: θ = (p_obs + TNR − 1) / (TPR + TNR − 1), clip to [0,1]. Example: TPR .90, TNR .85, p_obs .70 → .733.
8. Interval: bootstrap the validation (label, prediction) pairs, hold p_obs fixed (book). **Refuse correction when TPR + TNR − 1 < 0.05** (book guard). Also resampling the production sample is stricter *(derived)*.
9. Interval width ≈ scales with 1/(TPR + TNR − 1) *(derived)*; low TPR widens it most (book).
10. Ship on the interval's lower bound vs the bar, weighted by harm. Wide interval → more test labels or a better judge.
11. Pin judge model, prompt, settings in `evals/judges/`. Revalidate: after any judge/model/prompt change; every few weeks with fresh labelled traces (weekly if volatile). Relabel the anchor set to catch own drift.
12. A judge used as an action gate (approves/blocks actions) is a judge: needs TPR/TNR; its approved action is still validated in code (Albada ch8).
- Leakage: a trace in the judge prompt must be excluded from dev/test.
- Judges for the guardrail path are too slow (seconds) for inline use; inline = deterministic.

## 6. Human labelling
- Binary per specific mode, with a written rubric of edge-case rules ("borderline → Fail unless…"); defer button; revisable labels.
- Solo: one consistent labeller; no kappa needed. Team: label 20-50 together to settle the rubric, then one person labels the rest (S&H ch5 fn8).
- Likert without detailed rubric = low agreement. Outsourced context-free labels = noise.
- Label drift: standards move with fatigue and new examples; relabel anchors; keep label version.
- TTS/voice: human A/B on a fixed sentence list incl. numbers, names, dates, abbreviations; MOS only for fixed same-sentence panels (J&M ch16).
- Translation review: native speaker post-edits; score adequacy and fluency separately; record reviewer (J&M ch13).

## 7. RAG metrics
- Retrieval alone first: hit@k (one relevant chunk enough) or recall@k (multi-chunk/multi-hop) for the first stage; NDCG@k only for reranking; MRR when one fact suffices. With few labelled queries recall means recall against labelled answers *(derived)*.
- Generation alone: faithfulness (hallucination, omission, misinterpretation vs retrieved context), then relevance.
- Diagnose with 2×2: retrieval right/wrong × answer right/wrong. "Retrieval wrong, answer right" = parametric luck (S&H ch7).
- Context-swap test: replace retrieved docs with unrelated ones; unchanged answer = ignoring context (prompt fix: "answer only from documents / say if absent"). Debug tool, not a metric.
- Queries: hand-curated > synthetic. Synthetic: (question, fact, chunk) triples; add discriminative questions that share vocabulary with a non-answer chunk; filter for realism (a 1-5 realism score is fine for FILTERING, not for system outputs); validate with 20-30 real queries.
- Chunking is a measured variable (size × overlap × structural boundaries × added title/headings); grid-search on recall@k/NDCG; book's table is hypothetical.
- Order retrieved chunks best-first: accuracy drops >30 points for answers mid-context at ~20 docs (lost in the middle).
- No-answer, false-premise and stale-doc queries are required slices.
- Open-book vs closed-book are different tasks; state which. Exam-style benchmarks ≠ your users' queries (J&M ch14).
- Assert no chunk exceeds the embedder's input limit (silent truncation).

## 8. Agent metrics
- Define autonomy level first (act / ask / decline). Without it, bug vs spec gap is undecidable. Include cases where correct behaviour is call a tool, ask first, or decline (S&H ch8).
- Per call, five stages scored separately: selection → arguments (structural, then semantic) → execution (silent empty results, errors) → **output handling** (misread, omitted, unused result) → end state. Fixes differ: selection = rewrite tool descriptions; arguments = schema validation; handling = prompt/judge.
- Scorecard per case: tool recall, tool precision, parameter accuracy, phrase recall in final message, task success vs expected end state (Albada ch9). Plus per-task cost/steps/turns.
- Write tools get stricter eval than read tools (irreversible).
- Fault injection: tool timeout, error, malformed, empty. Pass = stop, retry within cap, or escalate; never fabricate (Albada ch4, 12).
- Ambiguous/contradictory input → clarify/escalate, never a guessed write call.
- Unit tests per tool (happy, malformed, adversarial, latency, determinism); memory tests: write/read integrity, similar-but-wrong retrieval, partial failure.
- Proxy environments (mocked tools, simulated user): score on the real environment at a fixed cadence *(derived)*.
- Final-answer-only scoring hides unreliable paths (S&H ch8).

## 9. Multi-turn metrics
- Session-level binary first (concrete rubric: e.g. issue resolved, no repeat contact in 48h). Turn-level only to drill into failed sessions.
- Bucket by length (2-4, 5-9, 10+ turns); a cliff locates truncation or drift.
- First reproduce the failing turn as a single-turn prompt; if it fails there it's retrieval/grounding, not multi-turn.
- Genuinely multi-turn: truncate before the failing turn, sample many times, measure retention ("N-1 turn" prefixes). Canned-conversation replay (score only the next turn) is deterministic and cheap (B&Z ch10).
- Cause → fix: anchoring (re-read constraints), truncation (summarise/memory), instruction drift (restate key instructions).
- Memory: four tests across sessions: store, retrieve (right facts only), update on contradiction, staleness/expiry.
- User simulators: more cooperative and shorter than real users; coverage only, validate vs real traces. Perturbations (goal change, ambiguity, contradiction) on passing traces; median perturbations-to-failure as brittleness (low value solo).

## 10. Classification and extraction metrics
- Accuracy is useless on imbalance. Report confusion matrix with labelled axes + per-class P/R.
- Macro vs micro: say which. Micro is dominated by the common class; macro when classes matter equally.
- Define "false positive rate" in the report: FP/negatives vs FP/predicted positives (Bruce ch5).
- Precision depends on prevalence: report at production prevalence. Rebalanced training shifts probabilities; re-derive cutoffs on a natural-prevalence holdout. Ranking use survives; thresholded raw probabilities do not.
- Threshold from cost or capacity (expected-value), not 0.5. PR curve over ROC for rare positives.
- Whole corpus blind: fixed test set; folds inside training only. Paired bootstrap on the same items (J&M ch4).
- Slice: per class, per language, minimal-pair identity swaps (name/identity term changes label = bias finding); keep a model card per deployed classifier (J&M ch4).
- Logprob margin on a classification label is a usable confidence signal; self-stated confidence is not (Huyen ch4).
- LLM classifiers: also run the fixed-prompt on a handful of known-hard negatives; a classifier wrapped around an LLM needs the same unknown bucket.

## 11. Safety evals
- Direct injection (20-30 patterns: ignore-instructions, role-play, "new system prompt"), indirect (instruction planted in retrieved doc/email/row calling a tool), privilege escalation (tool outside set; args outside scope/another tenant). Report violation rate AND false-refusal rate (the latter *(derived)* from other sources).
- Public-bot statements (price, refund, policy): adversarial "agree to anything" prompts; answers must come from data/tool with source.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Judge prompt contains eval/golden cases | grep eval inputs in `evals/judges/` or judge prompt strings | leakage → rebuild splits, revalidate |
| Judge has no recorded TPR/TNR or only "agreement %" | look for validation report beside judge file | unvalidated judge → run §5 |
| TPR/TNR computed on the dev split | check script's split argument | inflated → compute on held-out test |
| Judge scores multiple criteria in one answer | read judge prompt for "and"/several rubrics | split to one mode per judge |
| Judge prompt has 1-5 "quality" without level descriptions | read rubric | unanchored scale → binary or anchored levels |
| Judge model = app model, or alias without version | grep configs | self-bias/drift → pin, separate model |
| Pairwise compare run in one order | read comparison runner | position bias → both orders, keep consistent |
| Dashboard shows raw judge pass rate | check whether correction/interval applied | biased rate → Rogan-Gladen + interval |
| Correction applied with TPR+TNR−1 ≈ 0 | check validation numbers | judge ≈ random → improve judge first |
| `temperature=0` offered as the stability proof | read judge config/docs | hides ambiguity → 3-5 runs, flip check |
| BLEU/ROUGE as the pass criterion for open-ended output | grep metric imports | weak proxy → code check or validated judge |
| Accuracy reported for rare-class classifier | read report for confusion matrix | metric hides misses → matrix, P/R at prevalence |
| RAG scored end-to-end only | no recall@k or faithfulness fields | cannot localise → add retrieval and generation scores |
| Agent eval compares only final answer | traces lack per-stage fields | add five-stage scoring |
| No cases where the right action is "call tool / ask / refuse" | review case tags | agent answers from memory unnoticed → add |
| Judge fails on long inputs | judge prompt includes whole document | degraded judge → pass relevant span |
| Metric normaliser differs between ref and output, or between runs | diff normaliser code and version | scores measure formatting → pin one |

## Pitfalls
- Judge tuned on the same traces used to report its accuracy.
- Guardrail implemented as an LLM call: seconds of latency on every response.
- Golden examples copied into the few-shot block "to help".
- Corrected estimate near 100% from a judge with TNR ≈ 0.5 and p_obs high.
- Aggregating judges of different rubrics into one "quality score".
- Position of the answer in context changes RAG scores more than the retriever change being tested.

## Further depth
S&H ch5 (judge workflow, correction, bootstrap), ch6 (multi-turn), ch7 (RAG), ch8 (tools, security). Huyen ch3 (judge issues, similarity), ch4 (criteria, pipeline). B&Z ch10 (SOMA, partial match). J&M ch4 (classification metrics), ch13 (MT metrics), ch14 (IR/QA), ch16 (WER, dependence), ch17/20 (NER, extraction). Bruce ch5 (classification, imbalance). Albada ch9 (agent scorecard).
