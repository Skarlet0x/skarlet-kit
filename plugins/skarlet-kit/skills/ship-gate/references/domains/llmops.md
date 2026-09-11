# Ship gate — LLM and agent features

Practice standards live in the `llmops-eval` skill. This is the release dimension only.

## Before shipping

- **Eval run before and after the change, both numbers reported.** A prompt or model change shipped without them is a guess.
- No regression on previously passing cases. A fix that breaks two older cases is not a fix.
- Model version pinned explicitly. Shipping against a moving default means behavior changes without a deploy.
- Prompt versioned in the repo and diffed in the PR. A prompt edited in a provider console is an unreviewable production change.
- Structured output validated against a schema, with the parse failure handled rather than assumed away.

## Cost and limits

- Cost per request and per user action known, with a budget alert set before launch, not after the bill.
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
- Confirm whether the provider trains on your data under the plan you are actually on.

## After deploy

- Watch cost and token volume for the first hour against yesterday's baseline.
- Watch for a new refusal or error pattern, not just a rate change.
- Spot-check real outputs, not only the eval set. Production inputs are stranger than your dataset.
