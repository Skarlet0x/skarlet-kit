---
name: llmops-eval
description: Designing, choosing, brainstorming and reviewing LLM and agent features - model choice, migration and deprecation, hosted vs local models, fine-tuning vs RAG vs prompting, quantization, prompts and structured output, tool calling and agents, retrieval and embeddings, evals and LLM judges, token cost, latency, caching, guardrails, rollout, monitoring, user feedback, prompt injection. Use before building or changing any prompt, model, tool, index or eval.
---

# LLMOps and evals

Making a non-deterministic system reviewable. A prompt change is a code change, an unmeasured change is not an improvement, and the decision to use a model at all is reviewed first. Every reference ends with a Detect table (symptom, check, cause, fix) for review work; the playbooks files hold step lists for common tasks. Security gates: `security-gate` → `references/llm.md`. Number claims (better, faster): `performance` → `references/comparing-numbers.md`. Production telemetry and alerts: `monitoring-alerting`. Classical ML around the model: `ml-systems`.

| Working on | Read |
|---|---|
| Prompt structure, roles, output contract | `references/prompting.md`, `generation-control.md`, `patterns.md` |
| Chunking, embeddings, indexing, retrieval eval | `references/rag.md`, `retrieval-techniques.md` |
| Loop design, tool set, approval, memory, multi-agent | `references/agents.md`, `tools-and-memory.md` |
| Eval set, slices, statistics, regression | `references/eval-method.md`, `metrics-and-judges.md` |
| Picking or comparing models, licences, migration | `references/model-choice.md` |
| Prompt vs RAG vs fine-tune, LoRA, quantization, local runtimes | `references/adaptation-and-local-models.md` |
| Cost, latency, caching, routing, streaming | `references/inference-cost-latency.md` |
| Rollout, guardrails, fallbacks, feedback, product metrics | `references/llm-release-and-ops.md` |
| Step lists | `references/playbooks-prompting.md`, `playbooks-rag.md`, `playbooks-agents.md`, `playbooks-evals.md`, `playbooks-llmops.md` |

## Intake
1. Could code, a query, a template or a classifier do this? Which 10-20 input/desired-output examples, edge cases included, define the task?
2. The bar: product metric, a guardrail metric that must not get worse, quality floor, latency and cost per completed task.
3. Does it read private or untrusted data, write, spend money, or act without a human?
4. Data sensitivity, residency, offline need, languages.
5. Failing facts (retrieve), form (prompt or tune) or capability (bigger tier)?
6. Volume and interactivity; which model, its retirement date, and the rollback.

## Defaults
- Weakest mechanism first: fixed answer, template, slot flow, classifier, one call, chain, agent.
- Hosted mid-tier model, dated id pinned, behind one wrapper module; output cap on every call; stream user-facing text.
- Facts via retrieval, form via prompt, examples and schema; fine-tune last.
- Golden set from real cases, code checks before judges, paired before/after, A/A noise floor.
- Cheapest tier that clears the bar on every slice; route in code; escalate on mechanical signals.
- Provider prompt caching with a stable prefix; batch endpoint for offline jobs.

## Gates

Before you build
- Write 10-20 examples before choosing an approach; they define the task and seed the eval set.
- Climb the ladder and stop at the first rung passing the eval, because code is cheaper and testable. Missing facts: retrieve. Wrong form: prompt and examples; fine-tune only after a versioned, eval-backed prompt effort failed and the failure is named.
- A corpus that fits in the prompt still needs an eval at real length with realistic distractors; irrelevant context degrades answers.

Evals before iteration (a change without numbers is a guess)
- Read ~100 traces and write your own failure modes before writing evaluators; fix prompts that never stated the requirement first.
- Twenty genuine cases beat two hundred synthetic ones. Every bug report becomes an eval case; include boring cases, refusals, empty, adversarial, wrong-language, too-long and "I don't know" inputs, so regressions are caught where nobody looks.
- Code checks (schema, executing the call, end state) before judges. A judge is binary, one failure mode, validated on held-out labels with TPR/TNR; unvalidated, you have measured the judge.
- A published eval reruns from git: case list with weights, prompts, the commands the run manifests recorded, and a values-free list of truth corrections (judge verdicts, label fixes, manual checks per case and field) are committed, so a reader sees how much the score rests on corrections and a rerun on fresh data knows it must judge its own (`data-quality` playbook 8).
- Keep eval cases out of prompts and examples. Run paired before/after on every prompt, model or tool-schema change and report both numbers with n and an interval. Errored, timed-out and skipped cases count as failures.

Prompts are code
- Prompts live in the repo, are diffed in PRs, with model id pinned; store prompt version, model and sampling params with every output, or it cannot be debugged.
- Snapshot-test the assembled prompt for fixture inputs; assert no unresolved placeholder, no empty retrieved block, tokens under budget. Whitespace edits count as changes.
- User, retrieved and tool text go in user or tool messages, never the system prompt: roles are the one boundary the API enforces.
- Keep the system prompt readable; a 4,000-token pile of patches is an unrefactorable function. No secrets, internal URLs or private policy in prompts; assume extraction.
- Do not tell reasoning models to write out their reasoning; set effort or thinking budget.

Output contract
- Truncation (`stop_reason` = length) is a failure class: never parse truncated JSON; size the cap to the schema.
- Native structured output or constrained decoding, then schema validation, then one bounded retry. JSON mode is not a schema; schema-valid is not true. Reasoning field before the answer field; allow an explicit `Unknown`.
- Classifier and extractor outputs get a counted unknown/refused/malformed bucket. Every number, name and date in an extraction must appear in the source.

Tools and agents
- Fewest tools, proven by ablation; descriptions written for selection; errors say what failed and what to try.
- Where untrusted input or authorization is involved, use narrow named operations backed by a credential that cannot exceed them; trusted internal agents may use general tools.
- The model never chooses a destination (recipient, URL, table) or supplies identity (user, tenant); code injects them. Model-generated SQL runs read-only on allowlisted views with timeout and row cap; generated code runs sandboxed.
- Arithmetic, dates, counting and ID matching happen in code. Validate arguments as untrusted.
- Destructive actions need approval bound to the exact arguments, never auto-approved on timeout. Widening a grant or tool re-runs the adversarial evals.
- Bound the loop (iterations, depth, wall-clock) with a code stop condition, so a spinning agent is not a billing incident.

Security: untrusted-input rules, exfiltration paths and least privilege live in `security-gate` → `references/llm.md`. Prompts and completions are personal data; log accordingly. Eval cases from production are pseudonymised first.

Changing models
- Record each pin's retirement date. A model swap, provider fallback or tool schema change is a prompt change: run the full eval old vs new, then try deleting workarounds the new model does not need.
- If metrics shift and nothing changed, suspect provider drift: replay the golden set weekly against the live pinned model and alert below the baseline band.
- Choose on your own eval; leaderboards only shortlist. Roll out via shadow or a small cohort; name the rollback model and prompt first.
- Local models: pin weights digest, quantization, chat template, context length and instruct variant; compare a rendered golden prompt; log the backend (silent CPU fallback is a finding); check weights x ~1.2 fit memory.

Cost and latency
- Know cost per completed task (retries, tool loops, judge calls) before launch; budget alert plus a hard ceiling and provider-side spend limit for public features. Meter from transactional counters, not sampled telemetry.
- Output cap on every call. Track p95 TTFT and total, not averages. Count tokens with the target tokenizer.
- Prompt caching: stable prefix first; check the prefix is byte-identical. Response-cache keys include tenant, prompt version, model and private context; no semantic cache without a measured wrong-hit rate.
- Route to a cheaper tier only after the eval holds on that slice. Cancel the upstream call on disconnect; dedupe submits; assert provider calls per request in a test.

Failure handling
- Timeouts and backoff on every call; a fallback per failure class; every feature has an off switch that works without a redeploy, with tested degraded behaviour.
- Escalate on mechanical signals (schema or verifier failure, logprob margin, sample disagreement) or consequence decided in code; never self-stated confidence. Cap the escalation rate or review becomes a rubber stamp.
- A fallback must not share a failure domain with the primary. Public-bot prices, refunds and policy come from data or a tool with a source.
- Rate-limit per user wherever a call costs money. Show sources and uncertainty where correctness matters.

RAG
- Measure retrieval (recall@k on labelled queries) separately from generation, against a no-retrieval baseline; label by source doc and span, not chunk id.
- Access control sits inside the retrieval query. Ingestion is idempotent and reconciled; chunk-to-source links are mandatory.
- Chunker and embedding model are versioned; re-embedding is build, eval, switch, keep the old index.

Feedback
- Log the suggestion next to the user's final edit, with retrieved ids and prompt/index versions. Triage into eval cases; never tune automatically on raw feedback.

## Top pitfalls
1. Choosing on leaderboards or vibes; evaluating a different prompt than the shipped one.
2. Fine-tuning to inject facts; moving aliases; unnoticed provider drift.
3. Truncated output parsed; no output cap.
4. Cache or log keys missing tenant or prompt version.
5. Uncalibrated judge; averages hiding failing slices; single-run deltas under noise.
6. Retrieval blamed on the model (or reverse) with stages never measured separately.
7. Agents without loop caps, destination control or exact-argument approval.
8. Local model silently on CPU, wrong template or truncated context.

## Review output
Eval scores before/after (paired, with noise floor), cost per task, p95 TTFT and total, prompt and model versions, regressed cases and slices, off-switch and fallback status, Detect-table findings.
