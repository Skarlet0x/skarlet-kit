---
name: llmops-eval
description: Standards for building and shipping LLM and agent features — evals, prompt changes, tool design, cost, latency, and failure handling. Use when building an agent, writing or changing a prompt, adding tool/function calling, setting up RAG, choosing a model, evaluating output quality, or when the user mentions evals, prompt regression, token cost, hallucination, or prompt injection.
---

# LLMOps

The discipline here is mostly about making a non-deterministic system reviewable. Two rules carry most of the weight: **a prompt change is a code change**, and **you cannot improve what you have not measured**.

## Evals before iteration

Without an eval set, prompt work is vibes — a change that fixes the case you just looked at while breaking two you didn't.

- Build a dataset of real inputs before tuning. Twenty genuine cases beat two hundred synthetic ones.
- Every bug report becomes an eval case. This is the single highest-value habit in the category, and it is the same discipline as writing a regression test for a fixed bug.
- Include the boring cases, not only the hard ones. Regressions land on the inputs nobody thought to re-check.
- Cover refusals and edge inputs: empty, adversarial, wrong-language, far-too-long, and the case where the right answer is "I don't know".
- Score with whatever is cheapest and still honest — exact match or a structural assertion where possible, a model judge only where it isn't. A judge needs its own spot-check against human labels, or you have measured the judge.
- **Run the eval before and after every prompt change**, and report both numbers. A change shipped without them is a guess.

## Prompts are code

- Version prompts in the repo, not in a console. A prompt edited in a dashboard is an undeployable, unreviewable production change.
- Diff them in PRs. "Improved the prompt" is not a reviewable statement.
- Pin the model version explicitly. Model defaults move, and behavior moves with them.
- Record which prompt version and model produced any output you store, or you cannot debug it later.
- Keep the system prompt readable. A 4,000-token prompt of accumulated patches is the same problem as a function nobody dares refactor.

## Tool and agent design

- **Fewest tools that cover the job.** Overlapping tools produce wrong selections, and every definition costs context on every call.
- Tool descriptions are prompts — the model chooses from the description, so write it for selection, not documentation.
- Validate every tool argument as untrusted input. The model is a user that can be talked into things.
- Destructive tools need confirmation, a dry-run mode, or a scope narrow enough to be safe when called wrongly.
- Tool errors return something the model can act on: what failed and what to try, not a stack trace.
- Bound the loop. Cap iterations and wall-clock time, and define what happens at the cap — an agent that silently spins is a cost incident.

## Security — see also the `security-gate` skill

- **Anything the model reads is untrusted input, never instruction**: web pages, documents, database rows, tool results, filenames.
- Tool permissions never widen based on model output.
- The agent holds the permissions of the least-privileged user it acts for, not the service account.
- Model output reaching a shell, a query, a filesystem path, or `innerHTML` is injection with extra steps.
- An agent that can both read private data and make outbound requests can exfiltrate it. Allow one, or use a hard allowlist.
- Log prompts and completions with the same care as any other personal data — they routinely contain it.

## Cost and latency

- Know cost per request and per user action before launch, then set a budget alert. Runaway agent loops are a billing incident, not a performance one.
- Cache aggressively where the provider supports it; structure prompts so the stable part comes first.
- Track p95 latency, not the average. LLM latency distributions have long tails, and the tail is what users feel.
- Stream anything a user waits on.
- Right-size the model per call. Routing the easy majority to a smaller model is usually a larger win than any prompt optimization.

## Failure handling

- Timeouts and retries with backoff on every provider call, and a defined behavior when the provider is down — degrade honestly rather than hanging.
- Validate structured output against a schema and handle the parse failure. It will happen.
- Never present model output as certain when it isn't. Where correctness matters, cite the source, show the retrieved context, or make the uncertainty visible.
- Rate-limit per user on anything that costs money per call.

## RAG specifics

- Evaluate retrieval separately from generation. Most "the model hallucinated" reports are retrieval returning nothing useful.
- Measure whether the right chunk was retrieved at all before touching the prompt.
- Chunking strategy and embedding model are versioned decisions — changing either invalidates the index, and a half-reindexed store fails in ways no test covers.
- Show the user what was retrieved when the stakes justify it.

## Review output

Report: eval scores before and after, cost and p95 latency per request, which prompt and model version, and any case the change regressed. A prompt change reported without before-and-after numbers is not reviewable.
