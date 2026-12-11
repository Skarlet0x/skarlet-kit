# Adaptation (prompt / RAG / fine-tune) and local models

Gates: `SKILL.md` Before you build (fix the right failure) and Changing models (local-model pins). This file = decision tree, fine-tune essentials, quantization, runtimes.

## Adaptation ladder
Order (Huyen ch7; Pai ch5-6; Aryan ch5): code/rules -> classical or embedding classifier -> prompt + examples -> RAG (term-based first) -> fine-tune (by failure mode) -> RAG + fine-tune. Define the eval BEFORE step 1; exhaust systematic prompt eval before fine-tune (prompt experiments are usually unsystematic when people ask for tuning; Huyen ch7).

Classify each eval failure first:
| Failure type | Signature | Fix |
|---|---|---|
| Information (missing/outdated/private facts) | right form, wrong/absent fact | RAG / tools |
| Behaviour (format, tone, style, wrong detail level, schema drift) | right facts, wrong shape | prompt + examples -> constrained decoding -> fine-tune |
| Capability (reasoning, long-horizon) | fails with perfect context | bigger tier, decomposition, verifier |
| Instruction overload | prompt >dozens of rules, rules ignored | split chain, then fine-tune |
| Cost/latency only | quality OK, too slow/expensive | smaller model, caching, distil/fine-tune small |

- Fine-tuning exposes existing capability and imitates form; it does not reliably add facts. Tuning on new facts raises hallucination, even on unrelated questions (Pai ch7-8; Sanseviero ch6). RAG over a tuned model often did not beat RAG over the base (Huyen ch7).
- Continual pre-training for knowledge: not worth it; use retrieval (Pai ch7).
- Domain-specific pretrained models lose to next general model within weeks (Huyen ch7). Do not train for facts.

### Prompt vs RAG vs fine-tune: cost shape
| | Up-front | Per request | Update cost | Risk |
|---|---|---|---|---|
| Prompt/few-shot | ~0 | grows with prompt (caching softens) | edit text | instruction limit, drift across models |
| RAG | pipeline + index | retrieval + context tokens | re-ingest | retrieval failure worse than none |
| Fine-tune | data + training + serving | lower (shorter prompt, smaller model) | retrain per base model | forgets other tasks; dies with base-model retirement |
- Prompt caching removed most of the "shorter prompt" argument for tuning (Huyen ch7). Many-shot cached examples are a cheap substitute (Pai ch9).
- Fine-tuning is prepaid and the base model is retired; state payback horizon vs retirement date and who retrains (Aryan ch5).

## When fine-tuning is justified (all must hold)
- Named failure is behavioural, reproduced in eval, survives a versioned best-effort prompt + example effort.
- Or: need small/cheap/local model to match a larger one on a narrow task (distillation), or latency forces small model.
- >=50-100 clean examples exist to pilot; owner can build the eval that proves the gain AND the no-regression suite.
- Plan for: retrain on each base update, adapter-base pairing, rollback to base prompt path.
Do not: tune to teach facts; tune before the eval exists; tune to fix a prompt that never stated the requirement.

## Dataset essentials (Huyen ch8; Sanseviero ch6; Pai ch6)
- Quality > coverage > quantity. A few hundred to ~1k curated examples beat thousands noisy (LIMA-style); data work beats hyperparameter work.
- Pilot: train on 25/50/100% subsets, plot metric vs size; flat curve = more data of the same kind will not help.
- Coverage: build along dimensions users vary on (task type, topic, length, language, typos, formats). Include refusals/"unknown" outputs you want learned.
- Inspect by hand (sample ~100) before training. Check: HTML-entity/markup junk (tuned models reproduce `#39;`-style artefacts), duplicates, label imbalance, PII, licence of source data.
- Format = inference format: train with the exact chat template, system prompt and stop tokens used at serve time. Trailing space/newline mismatch degrades silently (Huyen ch5, ch8; Sanseviero ch6). Use tokenizer's `apply_chat_template`, not hand-built strings.
- Multi-turn behaviour needs multi-turn data; single-turn-only tuning is poor at chat.
- Decontaminate: no eval case (or near-duplicate) in training data; dedupe before splitting. Test split used once; never as Trainer `eval_dataset` and reported as result (Alammar ch11 anti-example).
- Synthetic data: seed with real examples, generate by topic x template grid, filter duplicates/length/contradictions, human-read a sample; verify by execution where possible. Input-first generation skews labels; mix output-first (Pai ch6). Mix with real data; check provider terms before using their outputs to train (Pai ch6).
- Eval/training data derived from production is personal data: pseudonymise, record source in datasheet (`SKILL.md` Gates).

## LoRA / QLoRA essentials (minimal; owner rarely trains)
- LoRA trains small low-rank adapters on a frozen base; adapter is a few tenths of a percent of params, small file, swappable per task, mergeable into base (no extra latency after merge; unmerged adds roughly single-digit % latency; Pai ch7).
- Starting point: rank 8, alpha = 2x rank; too high overfits, too low underfits (Sanseviero ch6). Target all linear layers > attention-only for quality, at more memory. Tune rank/lr only after data is clean.
- QLoRA = frozen 4-bit base + higher-precision adapters: saves GPU memory, trains slower. Use when memory-bound; else plain LoRA.
- Train in bf16 where supported; fp16 can overflow; fp32 wastes memory (Sanseviero ch6; Pai ch9).
- Adapter is valid only against its exact base (id + revision + quantization). Record base digest with the adapter; changing base = new model, rerun eval.
- A tuned embedder/adapter is a new model version: reindex vectors, record base + adapter digest (Alammar ch10, 12).
- Keep checkpoints + validation prompts per epoch; early-stop on held-out eval, not train loss. Hold regression suite from base capabilities; tuning can erase behaviours (Aryan ch5; Pai ch6).
- Preference tuning (DPO etc.): out of scope unless a measured style/safety gap remains after SFT (derived).

## Memory and sizing (local)
- Weights bytes = params x bytes/param (16-bit 2B, 8-bit 1B, 4-bit ~0.5B + overhead). Inference footprint ~ weights x 1.2 at modest context/batch; KV cache grows linearly with context length and concurrent sessions, large past ~100k tokens (Huyen ch7, ch9; Sanseviero App B).
- Mixture-of-experts: ALL parameters resident though few active; poor fit for small machines (Sanseviero ch10).
- Decode speed ceiling ~ memory bandwidth / bytes of weights; quantizing lowers bytes and so often raises tokens/s on bandwidth-bound hardware. Prefill is compute-bound (Fregly ch16-17; Huyen ch9; *derived* floor check: if measured tok/s is far under bandwidth/weights, suspect CPU fallback/offload).
- Rule: check weights x1.2 + KV(context) fits in the fast memory BEFORE choosing; offload to CPU/disk "works" but is too slow (Sanseviero ch6).

## Quantization
- Lossy trade of memory vs speed vs quality; three-way, measure all three on exact hardware and context length (Fregly ch16; Sanseviero ch6; Pai ch9).
- Gains are workload-dependent: 8-bit via some methods runs slower than 16-bit (Sanseviero ch6). Never assume smaller = faster.
- Step down in stages: 16 -> 8 -> 6/5 -> 4-bit; below ~4-bit prefer a smaller model at higher precision (Alammar ch7; Fregly ch16).
- Load in the numeric format the model ships for; a bf16 model loaded as fp16 lost much quality (Huyen ch7).
- Quantization flips borderline facts and can erode safety/refusal and format adherence: include those in the eval; A/B safety (Fregly ch16).
- Vendor "<1% loss" claims are method/model specific. Different quantization = different model for eval/pin purposes.
- Same-name tags can change contents; pin file digest.

## Running local models
Pin (all five): weights digest, quantization, chat template, context length, instruct-vs-base variant; plus runtime version and sampling params. Keep runtime config (e.g. Ollama Modelfile: base, template, system, params) in the repo.
- Chat template: use the model's own, through the runtime's chat endpoint; render one known conversation and diff against a stored golden prompt string; log the rendered prompt in debug (Huyen ch5; Sanseviero ch6). Redo on model or runtime update.
- Empty/garbled first reply with no error = template mismatch first suspect (Alammar ch7).
- Context length: runtime default may be far below model max and truncates silently; set explicitly and assert prompt tokens < window using the target tokenizer. Always set max new tokens (uncapped small models loop).
- Structured output: small models need constrained decoding (grammar/JSON-schema constraint in llama.cpp-style runtimes; label-set constraint for classifiers). Measure TTFT/tok-s with your exact schema; keep grammars compact (Fregly ch15; Pai ch5).
- Backend assertion at startup: log device (GPU/CPU/NPU), layers offloaded, quantization, digest, context. A silent CPU fallback is a finding; fail health check when expected accelerator absent (Fregly ch4, ch16).
- OpenVINO-style runtimes: convert + weight-compress offline, validate converted model against the original on the eval (numerics change), pin the converted artefact, not the source; device choice (CPU/iGPU/NPU) is part of the pin and benchmark (derived).
- Benchmark protocol: prompt-eval tok/s and generation tok/s separately; TTFT; context length; quantization; offload; cold (model load + first request) vs warm; sustained not burst (thermal throttling on laptops). Report p50/p95 with n (Fregly ch16, ch19).
- Logprobs available locally: usable for abstention only with labelled-case validation; take label tokens from the target tokenizer (leading-space variants differ per tokenizer; Sanseviero ch2).
- Small-model evals add: unanswerable/absurd prompts, repetition/n-gram loop check, per-language scoring (Sanseviero ch6, ch9).
- Downloaded classifiers: verify id->label map and matching tokenizer/processor on 3 examples; truncation silently drops overflow (Sanseviero ch6).
- Security: no `trust_remote_code=True`, no pickle checkpoints from untrusted sources, tokens in env/secret store, explicit `push_to_hub` visibility (security-gate llm.md).
- Ollama/llama.cpp small models (7B-class) need retrieval almost always; large hosted models sometimes better without (Pai ch12).

## Archetypes
| Situation | Default | Upgrade trigger |
|---|---|---|
| Output wrong shape, facts fine | few-shot + schema + constrained decoding | tune small model if still failing and 100+ clean examples |
| Facts stale/private | RAG with citations | reranker, hybrid retrieval |
| Cost too high at volume | route + cache + batch | distil to small model after eval proves ceiling |
| Local offline assistant | quantized 7-8B instruct + RAG | next size up only if memory fits with KV |
| Narrow classifier | embedding + LR (tens of labelled examples can suffice; Alammar ch4, ch11) | tuned encoder |

## Pitfalls
- Fine-tuning to inject documents; hallucination rises.
- Tuned model evaluated on new golden set only; base-capability regression unnoticed.
- Training data formatted differently from serving prompt.
- Adapter loaded on a re-quantized or updated base.
- "It runs" judged as success while on CPU at 3 tok/s.
- Quantization chosen from vendor claim; refusal/format regressions unseen.
- Context default truncates retrieved docs silently.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Fine-tune proposed with no failure classification | PR/DECISIONS lacks eval failure table | wrong lever -> classify info vs behaviour first |
| Train/serve prompt differ | diff training formatter vs serving renderer; render golden conversation | silent quality loss -> single shared template function |
| Eval ids in training file | hash/n-gram overlap script train vs eval | contamination -> remove, retrain |
| Garbage tokens in tuned output (`&#39;`, boilerplate) | grep training set for entities/markup | dirty data -> clean, retrain |
| Local tok/s far below expectation | startup log lacks device/offload; compare bandwidth/weights floor | CPU fallback/offload -> fix runtime, pick fitting size |
| Truncated/looping local outputs | no max-new-tokens; context default | set caps, window assert |
| Empty or odd first reply | rendered prompt vs golden | template mismatch -> use model template |
| Model tag in config, no digest | grep `ollama pull|FROM` lines, Modelfile | moving pin -> pin digest/file hash |
| Adapter file without base record | model inventory lacks base column | unreproducible -> record base id + revision |
| `from_pretrained(` w/o `revision=`, `trust_remote_code=True` | grep | unpinned/remote code -> pin, remove |

## Further depth
Huyen ch7 (when to finetune, memory), ch8 (datasets), ch9 (inference); Pai ch5-7, ch9; Sanseviero ch6 (full workflow, LoRA, quantization, chat templates); Alammar ch10-12 (embedding tuning, SFT/PEFT, eval); Aryan ch5 (fine-tune vs prompt economics); Fregly ch16 (quantization caveats).
