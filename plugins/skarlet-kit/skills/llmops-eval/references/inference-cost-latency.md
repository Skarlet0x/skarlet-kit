# Inference cost and latency

Gates: `SKILL.md` Cost and latency and Failure handling. This file = levers, ordering, and failure signatures.

## Model the cost first
- Cost per COMPLETED task = sum over calls (input + cached input + output + hidden reasoning tokens) x price + retries + tool-loop iterations + judge calls + embeddings/retrieval + failed-but-billed requests (Aryan ch1; Huyen ch9).
- Output tokens cost several times input tokens and dominate latency; ~100 input tokens add about as much latency as ~1 output token in one experiment (Huyen ch9). Output length is the biggest lever.
- Tokens differ by model/tokenizer/language; count with the target model's tokenizer per language and domain; never chars/4. Tool definitions are resent every call (Pai ch3; Berryman ch8).
- Compare models by cost per task, not price per token or tok/s (Huyen ch9).
- Vector store + retrieval spend can reach a large fraction of model spend (Huyen ch6); measure.
- Budget layers: per-request output cap, per-user rate/quota, app hard budget (read from transactional counters, never sampled telemetry), provider-side spend limit.

## Latency model
- Total = queue + TTFT (prefill, grows with input length) + TPOT x output tokens (decode). Track p50/p95/p99 each, with n; plot TTFT vs input length (Huyen ch9; Fregly ch15, 17).
- User-visible TTFT includes your pre-model steps (retrieval, planning, tool calls, guardrails). Measure time-to-first-visible-output, not model TTFT (Huyen ch9).
- Goodput = share of requests meeting the SLO (TTFT and TPOT thresholds), not raw throughput (Huyen ch9).
- Prefill compute-bound; decode memory-bandwidth-bound: long prompts hurt TTFT, long answers hurt total (Fregly ch16-17).
- Fix order: measure -> largest contributor -> cheapest fix -> re-measure; bottleneck moves after each fix (Fregly ch1, appendix; performance skill).

## Levers, ranked by usual payoff for an API consumer
1. Cut output tokens: terse format instruction, structured fields not prose, cap `max_tokens` sized to schema, stop sequences. Check truncation rate afterwards.
2. Right-size the tier per call (routing/cascade below).
3. Prompt/prefix caching.
4. Shrink input: tighter retrieval (reranker + smaller k), drop unused tool definitions, summarise old history (verify retained facts), strip markup/boilerplate from retrieved text (Huyen ch8, single anecdote).
5. Batch endpoint for non-interactive work (about half price, results in hours; Huyen ch9).
6. Parallelise independent calls; remove serial waterfalls; bound concurrency.
7. Stream everything a user waits on.
8. Response caching (careful).
9. Local/small model for slice.
10. Distil/fine-tune small model (last; see adaptation file).

### Provider prompt caching
**Use when:** shared long prefix (system prompt, tools, documents, history). **How:** stable content first, variable last; prefix must be byte-identical (tokenizer/formatting/ordering/whitespace/timestamps in prefix break it; Fregly ch16); above the provider minimum; account for TTL: idle gaps longer than TTL lose hits (Pai ch9). **Verify:** hit rate from usage fields per request class; cost/task before/after. **Pitfalls:** timestamp or user id early in the prompt; tool list reordered per request; writes billed higher so rarely-reused prefixes lose money; shrink or disable if prefixes rarely repeat (Fregly ch16).

### Response / semantic caching
- Exact-match cache key = tenant/user + prompt version + model id + sampling params + all private context hash. A cache is a data-leak path (Huyen ch10).
- Semantic cache: only with measured wrong-hit rate on your queries and a similarity threshold tuned on labelled near-miss pairs; never for personalised or time-sensitive answers. Embedding caches key on text + embedding model version; never pickle-load (Aryan ch6).
- Define TTL, invalidation on source change, max size.

### Routing and cascades
| Option | Mechanism | Best for | Risk |
|---|---|---|---|
| Static route by task | code picks tier per call site | known-easy subtasks (classify, extract, rewrite) | none; start here |
| Classifier/heuristic router | small model/rules on difficulty or intent | mixed traffic with separable easy class | router errors; needs eval of router itself |
| Cascade small -> big | escalate on mechanical signal | high easy-share, checkable outputs | doubles latency on hard cases; escalation rate can reach ~100% |
- Allowed escalation signals only: schema/verifier failure, calibrated classifier probability, logprob margin (top-2), disagreement across N samples. Never self-stated confidence (Pai ch13).
- Measure easy-share first: cascade pays only if the cheap tier resolves most inputs (Pai ch13; Fregly ch16).
- Tag every request with serving model + whether it fell back; monitor both tiers; cap escalation rate (Fregly ch16; Albada ch11).
- Eval the cheap tier per slice before routing it; hard slices are where it fails.

### Streaming
- Lowers perceived wait, not throughput. Buffer if an output guardrail must see the full text (Huyen ch9, ch10).
- Cancel upstream generation on client disconnect/Stop; bound stream buffers; otherwise tokens are generated and billed for nobody (Fregly ch16).
- Edge function relaying a provider stream: propagate abort signal; set wall-clock limit.
- Disable submit while in flight + server-side dedupe window (double-click = double bill; Fregly ch16).

### Batching and concurrency
- Batch endpoint for reindexing, bulk evals, nightly summaries, migration reprocessing; keep interactive path online.
- Own-queue limits: bounded concurrency and queue length; fail fast with backpressure over unbounded queuing (Fregly ch16-17).
- Honour rate-limit headers; retry only transient errors with bounded backoff + jitter + idempotency key.

### Structured-output and reasoning cost
- Constrained decoding adds latency/complexity: measure TTFT/tok-s with the exact schema (Fregly ch15). Alternative: free decode + validate + bounded retry.
- Reasoning/thinking tokens bill and delay; use only on slices where eval shows gain; set budget caps. n>1 sampling / self-consistency multiplies cost by n: reserve for costly-error, checkable outputs (Pai ch1, ch5).

## Local-model latency (see adaptation file for sizing)
Cold vs warm separate; keep model resident (keep-alive); sustained throughput; context length drives KV memory and prefill time; offload kills decode speed.

## Pitfalls
- Optimising average latency; users feel p95-p99.
- Cache hit rate assumed, never measured; prefix drifted by a timestamp.
- Cheap tier routed without per-slice eval.
- Retry storms on timeouts; each retry billed.
- Hidden calls from frameworks/optimisers/eval harness inflate cost/task (Huyen ch5, ch10).
- Cost alert based on sampled telemetry; meter from counters.
- Streaming unbuffered through output guardrail.
- Summarised history compresses away the one fact needed.
- Agent loop with no iteration/wall-clock cap = billing incident.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Cost/task up, volume flat | usage logs: output tokens, calls/request, retries | verbosity, hidden calls, loop -> caps, call-count test |
| Cached-token field ~0 | inspect usage `cached` fields; diff two consecutive rendered prompts | prefix not byte-stable or below minimum/TTL -> reorder, strip timestamps |
| No `max_tokens` on a provider call | grep wrapper for output cap param | runaway generation -> set cap; handle `stop_reason=length` |
| p95 TTFT high but model TTFT fine | trace spans for retrieval/tool/guardrail before first token | pre-model steps -> parallelise/stream partials |
| Tokens still generated after tab close | provider usage vs completed responses; grep for abort-signal propagation | upstream not cancelled -> wire AbortController/cancel |
| Duplicate identical requests in logs | group by user+prompt hash within 5s | no dedupe/disabled submit -> add both |
| Cache keys lack tenant/prompt version | grep cache key builder | cross-user leak / stale after prompt change -> add fields |
| Escalation rate >~50% | router metric tagged by serving model | cascade not paying -> remove or retrain router |
| Test counts provider calls? none | grep tests for call-count assertion with fake provider | hidden calls unnoticed -> add test |
| Interactive code calls batch-able jobs online | grep nightly/reindex jobs for online endpoint | 2x cost -> batch endpoint |
| Spend cap read from sampled metrics | inspect budget enforcement query | undercount -> transactional counter |

## Further depth
Huyen ch9 (latency metrics, batch, caching, provider variance); Pai ch9, ch13 (caching, cascades/routers); Fregly ch15-17, ch19 (TTFT/TPOT, streaming cancel, admission control, cascade monitoring); Aryan ch3 (prompt cost vs quality), ch6 (embedding cache); Pai ch3 (tokenization).
