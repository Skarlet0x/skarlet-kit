# Ship gate — LLM and agent features

Practice standards live in the `llmops-eval` skill. This is the release dimension only.

## Before shipping

- **Eval run before and after the change, both numbers reported.** A prompt or model change shipped without them is a guess.
- No regression on previously passing cases. A fix that breaks two older cases is not a fix.
- Model version pinned explicitly. Shipping against a moving default means behavior changes without a deploy.
- Prompt versioned in the repo and diffed in the PR. A prompt edited in a provider console is an unreviewable production change.
- Structured output validated against a schema, with the parse failure handled rather than assumed away.
- The usefulness bar is stated up front and includes a guardrail metric (the thing that must not get worse while the target improves), because a single headline number can be gamed by a regression elsewhere.
- Old and new compared on the same cases with a paired eval, not two separate runs, because unpaired differences drown in case-to-case variance.
- Any LLM judge validated against human labels with true-positive and true-negative rates reported, and the golden set has no leakage into prompts or few-shot examples.
- Adversarial and abuse cases run with their failure rates reported.
- Every call has an output cap, and length-truncated output is detected and handled instead of parsed as complete.
- Each guard (validation, moderation, injection filter) names its on-fail action: block, retry, fall back or escalate.
- Extraction features have a source-containment check: every extracted value is found in the source text.
- The off switch (flag or kill switch) is tested, with a defined fallback behaviour per failure class.
- The weekly golden replay is scheduled, and change failure rate for prompt and model releases is tracked.
- On a model change: old versus new reported, retirement date of the pinned version recorded, rollback target named; for local models, the weights digest, quantisation and licence are recorded.

## RAG and agents

- RAG: a tenant-isolation test (user A's query never retrieves user B's chunks), recall@k and faithfulness measured on the shipped index, a reindex plan for embedding or chunking changes, abstention when retrieval is empty, and citations that resolve to real sources.
- Agents: the agent is justified over a fixed workflow; tools are tagged read or write; where untrusted input or authorization is involved, tools are narrow and scoped rather than a generic shell or query executor (general tools are fine for a trusted internal agent); writes are idempotent; approvals are bound to the exact action shown; end-state evals check the outcome, not only the transcript.
- Third-party MCP servers and tool packages are pinned to a version and reviewed before use, because their descriptions and outputs are untrusted input.

## Cost and limits

- Cost per completed task and per user action known, with a hard ceiling enforced from an exact counter and a budget alert set before launch, not after the bill. Caches are scoped per user or tenant.
- Loop bounded: maximum iterations and wall-clock time, with defined behavior at the cap. An agent that spins silently is a billing incident.
- Per-user rate limit on anything that costs money per call.
- p95 latency measured, not the average — the tail is what users feel.
- Provider timeout and retry policy defined, plus a stated degradation when the provider is down.

## Safety

- Untrusted content the model reads — pages, documents, rows, tool results — is treated as input, never instruction.
- Tool permissions do not widen based on model output.
- The agent runs with the permissions of the least-privileged user it acts for, not the service account.
- Model output that reaches a shell, a query, a path, or `innerHTML` is escaped or refused.
- Exfiltration path closed: an agent that reads private data does not also have unrestricted outbound requests.
- Destructive tools have confirmation, a dry run, or a scope safe when called wrongly.

## Privacy

- Prompt and completion logs treated as personal data, because they routinely contain it. Retention stated, access restricted.
- Any provider receiving user data is named in the privacy policy — a model API is a subprocessor like any other.
- Confirm whether the provider trains on your data under the plan you are actually on, and what retention applies to prompts and completions.
- Feedback and thumbs data are stored with the same access and retention controls as the prompts they refer to.

## After deploy

- Watch cost and token volume for the first hour against yesterday's baseline.
- Watch for a new refusal or error pattern, not just a rate change.
- Spot-check real outputs, not only the eval set. Production inputs are stranger than your dataset.
