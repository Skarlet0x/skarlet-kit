---
name: llmops-eval
description: 'LLM and agent features. Use before building or changing a prompt, model, tool, agent loop, retrieval index or eval, and for model choice, RAG, fine-tuning, structured output, LLM judges, token cost, or guardrails.'
---

# LLMOps and evals

An unmeasured change is not an improvement. For reviews use the references' Detect tables. Security: `security-gate` → `references/llm.md`. Number claims: `performance` → `references/comparing-numbers.md`. Telemetry: `monitoring-alerting`. Classical ML: `ml-systems`.

| Working on | Read (in `references/`) |
|---|---|
| Prompt structure, roles, output contract | `prompting.md`, `generation-control.md`, `patterns.md` |
| Chunking, embeddings, indexing, retrieval eval | `rag.md`, `retrieval-techniques.md` |
| Loop design, tools, approval, memory, multi-agent | `agents.md`, `tools-and-memory.md` |
| Eval set, slices, statistics, judges | `eval-method.md`, `metrics-and-judges.md` |
| Picking or migrating models, licences | `model-choice.md` |
| Fine-tuning, quantization, local runtimes | `adaptation-and-local-models.md` |
| Cost, latency, caching, routing, streaming | `inference-cost-latency.md` |
| Rollout, guardrails, fallbacks, feedback | `llm-release-and-ops.md` |
| Step lists | `playbooks-prompting.md`, `playbooks-rag.md`, `playbooks-agents.md`, `playbooks-evals.md`, `playbooks-llmops.md` |

## Gates

Before you build
- Write 10-20 input/output examples first; they seed the eval set. Set the bar: product and guardrail metric, quality floor, latency, cost per completed task.
- Weakest mechanism that passes the eval: template, classifier, one call, chain, agent. Missing facts: retrieve. Wrong form: prompt and examples. Fine-tune last.
- Default: hosted mid-tier model, dated id, one wrapper module.

Evals before iteration
- Read ~100 traces and name the failure modes before writing evaluators.
- Prefer real cases to synthetic. Every bug report becomes a case; include boring, refusal, empty, adversarial, wrong-language and too-long inputs.
- Code checks (schema, execution, end state) before judges. A judge is binary, one failure mode, validated on held-out labels (TPR/TNR).
- Paired before/after on every prompt, model or tool-schema change, against an A/A noise floor, with n, interval and slices. Errored and skipped cases count as failures. Keep eval cases out of prompts.
- A published eval reruns from git: commit the weighted case list, prompts, recorded commands and a values-free list of truth corrections (`data-quality` playbook 8).

Prompts are code
- Prompts live in the repo. Store prompt version, model id and sampling params with every output.
- Snapshot-test the assembled prompt: no unresolved placeholder or empty block.
- User, retrieved and tool text never goes in the system prompt. No secrets or private policy in prompts: assume extraction.

Output contract
- Cap output on every call, sized to the schema, and check the stop reason: never parse truncated JSON.
- Native structured output, then schema validation, then one bounded retry. Schema-valid is not true. Allow `Unknown`.
- Count unknown, refused and malformed outputs in their own bucket. Extracted values must appear in the source.

Tools and agents
- With untrusted input or authorization involved, use narrow named operations on a credential that cannot exceed them.
- Code, not the model, supplies destination (recipient, URL, table) and identity (user, tenant). Model-written SQL runs read-only on allowlisted views with timeout and row cap; generated code runs sandboxed.
- Destructive actions need approval bound to the exact arguments, never auto-approved on timeout.
- Cap iterations, depth, wall-clock and spend in code.

Changing models
- A model swap or provider fallback gets the full eval, old vs new; name the rollback model and prompt first. Record each pin's retirement date.
- Replay the golden set weekly against the live pin and alert below the baseline band: providers drift behind a fixed id.
- Local models: pin digest, quantization and chat template; log the backend, since CPU fallback is silent.

Cost, latency, failure
- Budget alert, hard ceiling metered from transactional counters, provider-side spend limit, per-user rate limit.
- Response-cache keys include tenant, prompt version, model and private context.
- Timeout, backoff and a fallback per failure class, outside the primary's failure domain; a tested off switch without redeploy.
- Escalate on mechanical signals, never self-stated confidence. Public-bot prices and policy come from data.
- Prompts, completions and feedback are personal data; pseudonymise production eval cases. Never tune automatically on raw feedback.

RAG
- Measure retrieval (recall@k, labelled by source span) separately from generation, against a no-retrieval baseline.
- Access control sits inside the retrieval query. Re-embed by build, eval, switch, keeping the old index.
