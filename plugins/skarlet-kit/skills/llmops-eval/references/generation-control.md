# Generation control: structured output, constrained decoding, sampling, stop, logprobs, validation

Gates: `SKILL.md` Output contract; pattern rows in `patterns.md`. Prompt construction -> `prompting.md`.

## Structured-output ladder (climb only as far as the failure rate demands)
| Rung | Guarantee | Cost | Use when | Upgrade trigger |
|---|---|---|---|---|
| 1 prompt + example | none; model may add commentary | none | prototype, large model, tolerant parser | parse failure > ~1-2% |
| 2 defensive parser (strip fence/preamble, repair known recurring errors, lenient decode) | fixes common formatting | low | known repeated glitch; one team report: ~90% -> ~99.99% valid | residual failures are structural |
| 3 prefill / recognisable start-end markers + stop sequence | start/end testable | low | completion must BE the artifact | schema errors remain |
| 4 provider JSON mode | valid JSON, NOT your schema | low | any parsed output as a floor | missing/extra/wrong-typed keys |
| 5 provider schema-bound output / forced tool call with target schema | schema at decode time (verify!) | low-mid; first call may add schema compile latency | default for hosted, code-parsed output | nested/long schema causes refusals or quality loss |
| 6 local grammar / JSON-schema constrained decoding (e.g. llama.cpp grammar, Ollama format) | token-level guarantee | local only; slower per token | local/small models, regex/enum/label sets, card-like patterns | schema too tight -> accuracy loss |
| 7 validate + one retry with validator error text | catches semantic failures | 2x worst case | semantic/domain rules | first-pass failure > ~10% -> change approach, not retries |
- Retry arithmetic: expected attempts ~ 1/p; at p=0.9 p99 needs 2 tries, at p=0.3 needs ~13. Retrying beats redesign only when first-pass success >= ~90% (Lakshmanan P1).
- "Structured output" in a framework may be a SECOND model call that reformats; check the call count and whether the schema is enforced at decode time (Lakshmanan P2).
- Decode-time constraint guarantees shape, not truth. A forced schema with no escape value makes the model invent: allow `unknown` / nullable / `none` (Lakshmanan P2, P31).
- Constraint caveats: endless whitespace until cap; more refusals/quality loss on deep nested or long schemas; tight enums bias answers (Lakshmanan P2).
- Do not beg ("you MUST output valid JSON") as the mechanism; use grammar/schema/enum types (Lakshmanan P2).
- Schema keywords (min/max/pattern/nested descriptions) may not reach the model or be enforced: validate in code, never assume (B&Z ch8 "don't assume").
- Tool-call arguments are structured output too. Big blobs of code/text in JSON args -> escape errors; pass id/path (B&Z ch8).
- Reduce failure by shape: shorter formats (YAML/delimited) fewer tokens, fewer escapes; split extractions with many keys, deep nesting or many nullable fields into separate calls (B&Z ch9; Huyen ch2).
- Field order = generation order: put reasoning/evidence fields before decision fields; id/echo fields first so truncation loses least (B&Z ch8).
- Enums over free strings; stable names; descriptions on every field (selection by description for tool-calls).
- Multi-valued/cascading decisions: one call per decision when failure of one should not poison others.
- Contract = schema + semantic checks + `unknown/refused/malformed` bucket counted separately, never folded into a valid class.

## Output validation pipeline (run in this order)
1. Stop reason: `length`/`max_tokens` => failure class. Never parse. Resize cap to schema worst case + margin, or shorten schema.
2. Empty/whitespace output => failure class (local models with wrong template return empty without error) (Alammar ch7).
3. Parse (strict). Failure -> defensive repair only for enumerated known glitches.
4. Schema validate (types, required, enums, bounds).
5. Semantic checks in code: identity/checksum (total = parts), set membership (chosen id is in the offered list), range (edit touches 1-5 lines), dates monotonic, entities/numbers in summary appear verbatim in source, required headings present, no repetition loop (Jaccard) (Lakshmanan P19, P31; Pai ch10).
6. On-fail action declared per check: re-ask (bounded) | repair | drop field | refuse | log-only (time-boxed) | raise (Pai ch10; Lakshmanan P32).
7. Feed validator text back in the retry: what failed + required form. Cap 1 retry default.
8. After exhaustion: canned fallback/human queue; count and alert on rate (Huyen ch10).
- Record counts: parse-fail rate, truncation rate, retry rate, unknown-bucket rate, per prompt version.
- Verifiers are not stronger than the generator for judgement; prefer deterministic per-criterion checks over one fuzzy "quality" check (Pai ch10).
- BLEU/ROUGE are poor for free text; use criteria checks (Pai ch10).
- Output sinks: model output reaching shell/SQL/path/HTML = injection; validate against allowlist/grammar, parameterise, sanitise (-> security-gate).

## Sampling parameters
- Hosted APIs: set explicitly; defaults move between models/versions. Record `temperature, top_p, top_k, seed, max_tokens, stop` with each output (Huyen ch2; Sanseviero ch2).
- Temperature 0 = greedy but NOT deterministic (floating-point, batching, MoE). Never exact-match LLM output in tests/evals; tolerate flake, repeat runs (B&Z ch2; Pai ch5; Huyen ch2).
- Guide (B&Z ch2): 0 correctness/extraction/classification/code; ~0.1-0.4 few alternatives to filter; ~0.5-0.7 many independent samples (10+); > ~1 degrades. Values are model-specific, empirical (Sanseviero ch2).
- Change temperature OR top_p, not both. Top-k/min-p mostly local.
- Greedy/very low temperature with sampling can loop; repeated list items never stop -> detect + cap (B&Z ch2).
- Repetition penalties / no-repeat-ngram: dangerous when legitimate repetition exists (names, code); apply only where repetition is never valid (Sanseviero ch2).
- Multi-sample (`n`): cheap for eval/majority vote/best-of-N with a checkable verifier; cost ~Nx; parallel and take first valid for latency (Huyen ch2; Pai ch5).
- Reasoning/thinking models: the budget param replaces temperature tuning; temperature may be fixed. Check provider docs per model. Do not instruct them to write out their reasoning ("think step by step"); use the effort/thinking setting instead.
- Output cap is also an accuracy control for generative-decoder tasks (hallucinated continuation; ASR example: capping and grounding halved error) (Sanseviero ch9 audio).
- Input tokens are ~10x cheaper/faster than output; long prompt fine, long output costly: cap output (B&Z ch2).
- Context window = input + output; check the sum fits (Alammar ch3).

## Stop sequences and completion anatomy
- Every output needs a recognisable start and end that code can test: header, fence, numbered item, closing tag (B&Z ch7).
- Server-side stop sequence > stream-and-cancel (network delay, wasted tokens); combine both for safety (B&Z ch7).
- Stop strings start with a newline (or are structurally unique); bare strings fire inside code, phone numbers, abbreviations (B&Z ch7).
- Misconfigured stop = endless output or cutoff mid-answer; always pair with max_tokens (B&Z ch4).
- Completion anatomy: preamble (put deterministic boilerplate in the prompt, not the completion), main answer FIRST then optional extras, postscript (cut with stop) (B&Z ch7).
- A trailing section heading ("# Further reading") as stop trigger trims fluff (B&Z ch6).
- Truncation + stop interplay: record which one ended the generation.
- Cancel upstream generation when client disconnects/Stop pressed.

## Logprobs and confidence
- Self-stated confidence ("how sure are you, 0-100") is not proven; do not gate on it (Pai ch13).
- Allowed confidence sources, in order: deterministic check -> explicit `Unknown` option -> logprobs / margin -> sample agreement (Lakshmanan P31).
- Classification: give labels DIFFERENT first tokens ("North.." variants share a token and split mass); read first-token probabilities; leading-space token variants differ (B&Z ch7; Sanseviero ch2).
- Confidence = mean token logprob or margin between top-2 first tokens; summed logprob degrades with length. Restrict to tokens of interest (key values in structured output) because low prob can reflect legitimate alternate phrasings (B&Z ch7; Lakshmanan P31; Pai ch13).
- Logprobs vary run to run (~+-1): test with tolerance or mock (B&Z ch7).
- Calibrate: model decision boundary != yours. Fit per-label offsets or a threshold on labelled data; never default 0.5 or fixed 0.9 (B&Z ch7).
- Many hosted APIs disable logprobs. Check before designing; local models expose them.
- Use: show correction only when confident, escalate to bigger model/human when margin low, retry with more context. Cap escalation rate or it becomes a rubber stamp (B&Z ch7).
- Echoed prompt logprobs find typos/surprising text; local only.

## Constrained decoding vs masking vs retry
| Option | Needs | Verdict |
|---|---|---|
| provider schema mode | hosted support | default |
| local grammar / JSON schema | local runtime | use for local models; covers enum/regex/label sets |
| custom logits processor / logit masking | self-hosted logits access | not worth it: round trips per step, engineering; use grammar or retry (Lakshmanan P1) |
| try-again loop | none | acceptable only if first-pass failure < ~10% |
| fine-tuning for format | training | only after prompt effort failed and failure named |
- Grammar for classification: constrain to the label set; still add `unknown`.

## Pitfalls
- 4096-token cap on a schema that needs ~5000: valid-looking JSON cut mid-field, parsed by a lenient repairer into a wrong record. Fix: stop-reason gate before repair.
- JSON mode on, schema assumed: key renamed, extra key added. Fix: validate schema in code.
- Framework "structured output" = second call: latency doubled, budget wrong. Fix: count calls.
- Deep nested schema with 12 nullable fields: model fills nulls with plausible junk. Fix: split calls, add unknown.
- Asserting equality on temp-0 output in CI: flakes. Fix: structural asserts, tolerance.
- Stop `"\n\n"`-less string "Note:" fired inside content. Fix: newline-prefixed or structural markers.
- Threshold 0.5 on logprob-derived probability: 3x false accepts. Fix: calibrate on labelled set.
- Long loop of identical list items burns the cap. Fix: repetition detector + cap + stop.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| `json.loads`/parse directly on model text with no stop-reason check | grep parse calls; trace back to API response handling for `finish_reason`/`stop_reason` | truncated JSON parsed -> gate on stop reason |
| regex `\{.*\}` extraction of JSON from prose | grep for greedy regex around completions | fragile parser -> schema mode/prefill |
| "respond ONLY in JSON" is the only enforcement | grep prompt files; look for provider schema param in the call | begging -> schema/grammar rung |
| temperature unset or hard-coded 0 + `assertEqual` on output | grep tests for exact string compare on model output | flake -> structural assertions |
| sampling params not logged | check log/store schema for temperature, seed, max_tokens, model id | irreproducible -> add to record |
| enum/class output has no unknown bucket | read schema/labels, classifier mapping code; look for `else: default_class` | silent miscount -> add unknown/refused/malformed |
| schema has no escape value for facts the doc may lack | read extraction schema for required non-null fields | forced invention -> nullable/Unknown |
| retries without feeding error back or without cap | grep retry loops around model calls | blind retry / cost blow-up -> 1 retry with error text |
| confidence read from model's own number | grep prompts for "confidence", "0-100", "how sure" | uncalibrated -> logprob/agreement/deterministic |
| stop strings without newline or too common | grep `stop=`/`stop_sequences` | premature stop -> structural marker |
| local model, hand-built prompt string, empty/garbage completions | log rendered prompt; compare to runtime chat template | wrong template -> chat endpoint |
| output flows into eval/exec/SQL/innerHTML unvalidated | grep sinks consuming model output | injection -> validate/parameterise/sanitise |
| framework structured-output wrapper | count provider calls per request in a test | hidden second call |

## Further depth
- Lakshmanan & Hapke P1-P2 (masking, grammar), P18-P19 (reflection, assertions), P31-P32 (self-check, guardrails). B&Z ch7 (taming the model). Huyen ch2 (sampling, structured outputs, test-time compute). Alammar ch6 (verification, grammar). Sanseviero ch2 (decoding). Pai ch5 (decoding), ch10 (verifiers, on-fail actions).
