# Generative-AI design patterns as decisions

Source frame: Lakshmanan & Hapke (P1-P32 + ch10), cross-checked with B&Z ch8-9, Pai ch10/13, Huyen ch5-6/10. Pattern-table gates: `SKILL.md` Gates. Retrieval/agent internals are in `rag.md` / `agents.md`; here only the decision.
Order of choice: **code -> template -> assembled reformat -> single call (+schema) -> validated retry -> chain -> router/cascade -> agent**. Each rung adds failure modes (Huyen ch10).

## Decision table
| Need | Pick | Skip when | Pat |
|---|---|---|---|
| output parsed by code | schema-bound output | tolerant human reader | P2 |
| fixed content per segment, reviewable set | template generation | per-request content | P29 |
| wrong facts costly, facts exist in DB/tools | assembled reformat | open-ended text | P30 |
| model may not know | explicit `Unknown` -> logprob check (local) | hosted w/o logprobs | P31 |
| violations costly | guardrails with declared on-fail | prompt+schema already enough | P32 |
| multi-step logic | CoT/thinking | reasoning model; missing fact | P13 |
| criterion code cannot check | judge (calibrated) | code can check | P17 |
| one more pass cheaper than bad output | reflection, 1 retry | validator can fix; irreversible action | P18 |
| multi-call chain | dependency injection + step asserts | single call | P19 |
| stable big prefix | prompt caching | short prompts; per-user data in prefix | P25 |
| answer needs outside data/actions | tool calling | known at call time -> inject | P21 |
| target is a DSL (SQL etc.) | code generation + sandbox + validate | few params | P22 |
| independent parallel subtasks | fan-out | sequential dependence | P23 |
| user-level continuity | extracted-fact memory | stateless | P28 |
| cost/latency too high | route/cascade, smaller model | one tier passes | P24 |

## Entries (decision-relevant only)

### Grammar / schema-constrained output (P2)
**Use when:** code consumes output. **Avoid:** nothing; pick the rung (-> `generation-control.md`). **Traps:** framework "structured" = extra call; tight schema -> inaccuracy; need `Unknown` escape; endless whitespace; refusals on deep schemas. **Verify:** parse-fail rate ~0, unknown rate tracked, call count per request.

### Logit masking / try-again (P1)
**Not used here** (custom processors). Why: needs logit access, round-trip per step => local-only; engineering > benefit; grammar covers 95% of cases. Retry-based variant acceptable only if first-pass failure < ~10%. (Correction to v1: not "needs self-hosting" as the reason.)

### Style transfer / reverse neutralisation / content optimisation (P3-P5)
Few-shot (1-10) for style, fix placeholders (`{name}`) so downstream substitution works. P4/P5 are training-side; not used. Lesson that transfers: optimising a proxy metric invites gaming (engagement -> unreadable content), so judge-optimised prompt loops need a held-out human spot-check (Lakshmanan P5).

### Template generation (P29)
**What:** LLM writes templates offline, human reviews every one, runtime = string substitution. **Use when:** combinations small enough to review (e.g. 3x4x2). **Avoid:** per-request-unique content. **How:** enumerate cases; generate; review; store versioned; select by code. **Pitfalls:** combinatorial blow-up; stale templates after policy change. **Verify:** reviewed count == template count; placeholder-fill test. Prefer this FIRST before assembled reformat.

### Assembled reformat (P30)
**Use when:** facts come from DB/OCR/extraction/RAG and only wording is variable; too many outputs to review. **How:** (1) assemble facts deterministically; (2) LLM rephrases with facts in context; (3) assert each must-keep fact (ids, prices, quantities, names) appears VERBATIM; cheaper than an LLM judge (*derived*). **Pitfalls:** model drops/alters a number; only valid for fairly static content; grounding on a trusted list also limits what it may mention. **Verify:** containment check pass rate; sampled human diff. Order: template -> assembled reformat -> free generation + guardrails.

### Self-check with logprobs (P31)
Order: deterministic check (checksum, membership) -> explicit `Unknown` -> logprobs. Logprobs: only key tokens; calibrate on labelled errors; local models only (hosted often hide); false positives from alternate phrasings. Receipt example: checksum identity total = parts catches imputed numbers cheaper than any model signal.

### Guardrails (P32)
**Use when:** measured risk (injection, PII, moderation, hallucination, policy). **Avoid:** as a substitute for least privilege; "make sure complexity warranted".
**How:**
1. One uniform signature per guard: `(input) -> {activated, stop, sanitized}`; pure function; separate log stream.
2. Place at 4 stages: input, post-retrieval (drop low-score/untrusted), pre-generation (freshness), output.
3. Declare on-fail: re-ask(bounded) | repair | drop field | refuse | log-only(time-boxed) | raise (Pai ch10).
4. Cheap deterministic first (regex for secrets/PII, allowlists), small classifier next, LLM judge last.
5. Parallel execution with the main call is safe only when the main call has no side-effect tools; cancel on trigger (Lakshmanan P32).
6. Streaming defeats output guards (Huyen ch10): buffer, or guard chunks.
**Trade-offs:** latency, false refusals, engineering. **Pitfalls:** log-only forever; guard shares the model's blind spots; guard activations not logged. **Verify:** eval slice of guarded situations; violation rate AND false-refusal rate; latency added.

### LLM-as-judge (P17) -> `eval-method.md`
Prompt form: judge sees someone else's output, task + aspects before item, analysis then fixed verdict line, binary or anchored ordinal. Leniency inflates absolute scores: compare pairs, randomise order. Biases: self-preference (different model), length, position, polish. Justification may lower accuracy for some judges: validate with and without. Calibrate TPR/TNR against own labels. Never use a judge where code can check.

### Reflection / self-repair (P18)
**Use when:** a do-over is harmless AND feedback is concrete (compiler/test/validator text). **Avoid:** irreversible actions; validator alone can repair; reflecting on every call (second-guessing hurts, Pai ch10). **How:** exactly one retry with the error text; trigger on detected condition; different model as critic if LLM critic (self-bias). **Verify:** first-pass failure rate (>~10% => change the approach); retry success rate; A/B vs no-reflection on eval; tail latency.

### Dependency injection for chains (P19)
Each LLM step takes its callable as a parameter; stub in tests; assert step outputs in code (list length > N, choice is a member of generated set, edit size bounded). Contract test per step. Keeps "vibe checking" out. Assertions must run in prod paths only where cheap; always in tests.

### CoT / ToT (P13, P14)
CoT: demonstrate LOGIC (RAG demonstrates FACTS). Skip on reasoning-native models and on missing-fact failures; post-hoc "why" is fabricated. Review date every ~6 months for hand-written demos. ToT: tens of calls, minutes, small project each; start CoT, move only if insufficient. Alternatives: reasoning model, least-to-most, reflection.

### Adapters / evol-instruct / distillation / SLM (P15, P16, P24)
Not used here (training). Decision rule that matters: fine-tuning teaches form/behaviour, not facts or jargon; try few-shot -> CoT -> adapter, in that order; redo on every base-model change; distilled student inherits teacher errors. Quantised local model: pick bit-width on own eval; below 4-bit prefer a smaller higher-precision model. Hosted: route by difficulty instead.

### Prompt caching (P25)
- Provider prefix cache: static first, dynamic last; minimum prefix length and TTL apply (minutes); reduces TTFT/cost, not total generation time.
- Response cache (exact): key = hash(normalised input + user/tenant id + model version + prompt version + sampling). Invalidate all on model/prompt change.
- Semantic cache: embedding threshold; false hits; loses nuance; only after measured hit-rate (Huyen ch10).
- Multi-tenant leak: generic-looking query answered from user X's data cached and served to Y. Cache user-specific answers only with the user in the key; do not cache or time-sensitive answers without the user in the key.
- Large context + prefix cache is an alternative to RAG for small stable corpora (P6) but still needs a long-context eval.

### Tool calling (P21) -> `agents.md`
Fewer tools; names self-documenting; descriptions written for selection; enums; app-known values injected not asked; errors descriptive for retry; model emits name+args only, client executes. Containment patterns for untrusted-reading agents (Beurer-Kellner six; P21): action-selector (fixed action set, outputs not fed back), plan-then-execute (plan fixed before reading untrusted data), dual-LLM / split reader (no tools) from planner, map-reduce isolation, context minimisation, code-then-execute. Pick one per agent that reads untrusted text AND holds side-effect tools.

### Code execution (P22)
**Use when:** target is a DSL (SQL, charts, diagram). **How:** narrow DSL + parser; validate syntax/static analysis BEFORE executing even in sandbox; sandbox: no network, no secrets, CPU/mem/time limits; read-only DB role for SQL; send errors back (reflection). One transaction generated rather than model-managed integrity. **Pitfalls:** exfiltration, resource exhaustion, patching the sandbox.

### Multi-agent (P23)
Prompt chaining is the simple form. Real gain: parallel fan-out over independent items. 40-80% of failures are design/coordination/verification (Lakshmanan P23). Coordination cost grows nonlinearly; success falls per step (95%/step ~ 60% over 10). Choose a single agent if UX, human-in-the-loop or expectations can make it suffice.

### Routing and cascade (Pai ch13; Huyen ch10)
- Router: intent classifier -> cheap model | canned reply (out-of-scope, no call) | clarifying question (ambiguous) | human. Router must be fast, cheap, calibrated; watch window-size mismatch across models.
- Cascade small->large on confidence: calibrated classifier probability, sample agreement, top-2 margin. Pays only if measured easy-share is high; NOT self-stated confidence.
- Assign model per task tier: weak for classification, strong for response (Huyen ch5).

### Long-term memory (P28)
Types: working (token-budget trim, valid pairs), episodic (retrieval with metadata filters), procedural (user profile prompt), semantic (extracted facts). Prefer extracted facts over raw message retrieval (fewer, deterministic, debuggable). Extract in background; skip chit-chat/general knowledge; resolve contradictions on write; scope every read/write by user id; add deletion/consent/retention (book silent: *derived* gap); treat read-back memory as untrusted input.

### RAG family (P6-P12) pointers
- Evaluate against no-RAG and whole-corpus-in-context baselines; small (<=7B) local models need retrieval more; large popular-entity questions may do better without (Pai ch12).
- HyDE/expansion inherit model knowledge: may hallucinate or shift intent; keep the original query in the mix; adopt only if retrieval eval improves (P9).
- Reranker before bigger k; similarity != relevance (table-of-contents chunk).
- Contradictions resolved by metadata (date/version/authority) not by LLM pair comparison (N^2 calls) (P10).
- Abstention threshold from out-of-scope queries in the eval, per embedding model (Alammar ch8; P11).
- Deep search: loop until good enough OR time/cost budget; state kept; rank sources.
- Citations: source-level over-cites; "citation needed" marker when none found.

### Prompt optimisation (P20) and inference optimisation (P26)
Not used by default. Optimisers: hidden call multiplication, overfit dev set, re-run per model. P26 internals (continuous batching, speculative decoding, prompt compression): self-hosting only; compression via LLM loses information, verify on eval. Local batch jobs: submit concurrently, not a serial loop (*derived*).

### Degradation testing (P27)
Pre-launch only for many-concurrent-user features. Measure TTFT, end-to-end p50/p95/p99, tokens/s, requests/s on a representative query set; find the load where >5% breach target; for hosted APIs the limit is provider rate limit. Mitigations: stream, shorten output (diffs), parallelise independent calls, speculative next step, tiered models.

### Composable workflow (ch10)
Own thin orchestration beats framework when direct control matters; three model tiers per task; prompts from templates service; structured output + 2 retries; input guard = small-model bool in parallel; separate logs for prompts, guards, feedback, evals; capture implicit feedback (AI suggestion vs user's final edit); join delayed business metrics back to steps; beware automation fatigue and "expert edits the last step, not the faulty agent".

## Archetypes (default design -> first upgrades)
| Use case | Default | Upgrades |
|---|---|---|
| classify/triage text | code/regex -> embedding+LR -> single call w/ enum + `unknown` | few-shot, logprob margin, router |
| extract fields from docs | schema-bound call, nullable fields, per-field semantic checks | split by field groups, retry w/ error, human queue |
| summarise | single call, task-directed, original kept | map-reduce for long; fact-containment check |
| customer-facing answers | assembled reformat / template | guardrails, citations |
| Q&A over corpus | whole corpus in prompt w/ caching if small | RAG w/ abstention threshold, rerank |
| text-to-SQL | read-only role, schema comments, validate, execute, reflect once | allowlisted views, row cap |
| writing assistant | single call + user edits logged | style few-shot, feedback loop |
| agent w/ write actions | fixed chain + approval | tool scoping per phase, containment pattern |

## Pitfalls (stories)
- Guard ran parallel to a tool-calling agent: violation detected after the tool already wrote. Fix: guard before side effects.
- Reflection on every call: model "corrected" correct answers. Fix: trigger on validator failure only.
- Response cache keyed on query text: user B saw user A's balance. Fix: key includes user/tenant, model, prompt version.
- Multi-agent for a 3-step job: 4x cost, lower success. Fix: chain.
- Judge-optimised prompt loop: score up, human preference down. Fix: spot-check holdout.
- Memory stored raw messages: retrieval returned stale contradictions. Fix: extracted facts + contradiction resolution.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| judge/guard calls with no on-fail action | read guard code: what happens on activation? grep `log` only paths | log-only guard forever -> declare action, time-box |
| reflection/retry loops lacking cap or fed raw output | grep retry/while around model calls; check max attempts | spin/cost -> 1 retry w/ validator text |
| parallel guard + tool-capable main call | read orchestration for concurrent gather of guard and agent call | side effects before verdict -> sequential or no tools |
| cache keyed on prompt text only | read cache key construction | cross-user leak -> add user/tenant, model, prompt version |
| semantic cache without hit-rate data | grep embedding-similarity cache; look for metrics | wrong hits -> measure or remove |
| multi-agent where chain suffices | list agents; check data dependencies between them | coordination cost -> chain/single agent |
| LLM generating SQL/code executed directly | trace generated string to executor | no sandbox/validate -> read-only role, parse, sandbox |
| assembled-reformat output not fact-checked | grep post-processing for must-keep assertions | silent fact drift -> verbatim containment test |
| memory table without user_id filter / retention | read schema + queries | cross-user leak, no deletion -> scope, TTL, delete path |
| optimiser/eval tool run without call-count cap | check config for #candidates x #examples x judge | surprise bill -> count + spend cap |
| confidence from model self-report in router/cascade | grep prompts "confidence" | uncalibrated routing -> margin/agreement |
| everything escalates to human/big model | metric escalation rate | rubber-stamp/cost -> cap, recalibrate |
| framework chains with hidden calls | test counting provider calls | extra latency/cost -> thin wrapper |

## Further depth
- Lakshmanan & Hapke: ch2 (P1-P5), ch4 (P9-P12), ch6 (P17-P20), ch7 (P21-P23), ch8 (P24-P28), ch9 (P29-P32), ch10. B&Z ch8-9. Pai ch10, ch12-13. Huyen ch5-6, ch10.
