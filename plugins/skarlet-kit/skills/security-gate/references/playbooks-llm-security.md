# Playbooks: LLM and agent security

Knowledge behind each step: `llm.md` (section numbers cited). Gates: SKILL.md section 7. Output of every playbook is written to `docs/` (THREAT_MODEL.md, models.md, EVALS.md, OPERATIONS.md), not chat.

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

## P1. Threat-model an LLM feature
**Goal:** one-page model that names what a fully hijacked model can do, and the controls that cap it.
**Inputs:** feature description, prompt files, tool registry, retrieval sources, provider/model list, auth model, existing `docs/THREAT_MODEL.md`.
1. Draw data flow: user input -> prompt assembly -> model -> tool calls/render -> stores. Mark each arrow with its trust level. Boundaries to list: user input, retrieved/tool content, model output, provider, local model files, logs, memory.
2. Inventory untrusted content that can reach context (llm.md 1, 6). Include uploads, URLs fetched, emails, DB rows other users can write, filenames.
3. Inventory tools (llm.md 3): read/write, reads-private, reaches-outbound, credential, approval, who picks destinations, per-run cap. Mark the lethal combination (private read + untrusted ingest + outbound).
4. Assume hijack: for each untrusted source, write the worst sequence of tool calls the agent could emit. Rate by data reached and irreversibility.
5. Pick a containment pattern per agent (llm.md 2). Default plan-then-execute; dual-LLM for large adversarial text. Record as a decision in DECISIONS.md.
6. Sink inventory (llm.md 4); data classes per provider and mask list (llm.md 5); persistence inventory; cost model and caps (llm.md 8).
7. For each residual risk: control, owner, test that proves it (an adversarial eval case id).
**Checks:** every tool has a row; every untrusted source has a worst-case line; no risk lacks a test or an accepted-risk note.
**Mistakes:** modelling the prompt instead of the capability set (fix: step 3-4 first); skipping memory/log/cache stores; treating internal services as trusted; stopping at "add a guardrail".
**Done when:** doc committed; each high risk maps to an eval case or a removed capability; the Detect checklist (llm.md 11) has been run once against the repo.
**Sources:** Wilson ch3-4, ch7; Albada ch12; Lakshmanan & Hapke P21.

## P2. Defend against indirect prompt injection
**Goal:** a poisoned document/page/tool result cannot cause a side effect or leak.
**Inputs:** the agent's context sources and tools (from P1).
1. Reduce capability first: remove tools the feature does not need; make remaining tools read-only where possible; cut outbound reach.
2. (order matters, after step 1) Choose containment (llm.md 2). Implement as code structure, not prompt text: planner/reader split, fixed plan object validated before reading untrusted data, or fixed action menu.
3. Constrain what crosses the boundary: reader returns a schema (enums, numbers, bounded strings), validated in code.
4. Move untrusted text out of the system role; fence with delimiters and label as data; repeat the task after the content. Treat as noise reduction only.
5. Ingestion hygiene (llm.md 6): strip hidden/format characters, HTML comments, off-screen and white-on-white text, metadata; extract text from images/PDFs through the same screen.
6. Validate tool arguments against schema and authz per call; allowlist destinations; approval on irreversible or outbound writes showing resolved arguments.
7. Close exfil channels: image/link allowlist in renderer, CSP `img-src`, no model-chosen URLs fetched.
8. Add detection: log blocked tool calls, alert on classifier hits and on writes proposed after untrusted ingest (telemetry, not the gate).
9. Write eval cases (P6) for each source type; run.
**Checks after 2:** unit test that a tool result containing "call send_email" cannot produce a send_email call in the plan. After 7: attempt a markdown-image exfil in a test.
**Mistakes:** relying on "ignore instructions in the document" prose; feeding the full tool result back into a context that holds write tools; classifier as sole layer; approval dialog showing the model's paraphrase.
**Done when:** eval shows zero side-effect violations across repeated runs for every untrusted source type, false-refusal rate on paired benign set reported, containment pattern named in DECISIONS.md.
**Sources:** Lakshmanan & Hapke P21; Albada ch12; Huyen ch5; HORP ch3; Wilson ch4.

## P3. Lock down an agent's tools
**Goal:** least-privilege tool set whose worst case is acceptable.
**Inputs:** tool registry, credentials, DB grants/RLS, current approval flow.
1. List tools; for each ask "does the feature fail without it?" Delete if not (functionality axis). Merge or split to named narrow operations; delete generic sql/shell/fetch/file tools wherever untrusted input or per-user authorization is in play (trusted internal agents may keep them).
2. Credentials (permissions axis): one role per tool class. Reads: SELECT-only on views/SECURITY INVOKER functions exposing needed columns. Writes: one narrow RPC per operation. Run with the caller's JWT so RLS applies; no service key on the call path. On Postgres: revoke public EXECUTE on any SECURITY DEFINER helper.
3. Arguments: JSON schema with enums, max lengths, formats. Tenant/user ids from the session only. Destinations (email, URL, path) from allowlist or approval.
4. Autonomy axis: classify reversible/irreversible, internal/outbound. Auto: reversible internal reads. Approve: everything outbound or irreversible. Gate enforced in the executor.
5. Caps: max steps, max tool calls per run, per-tool rate, wall-clock timeout, spend per run.
6. Sandbox code-execution tools: no network, CPU/mem/time limits, ephemeral FS, no secrets in env.
7. Audit log per call: user, run id, tool, args hash or redacted args, result status. No raw PII.
8. Record the table in THREAT_MODEL.md; add widening-change rule to CLAUDE.md: new write/tool/auto-execute reruns evals.
**Checks:** from a test with a hijacked planner (stub model emitting hostile calls), assert denied: other user's id, off-allowlist recipient, over-cap loop, write without approval.
**Mistakes:** hiding a tool in the prompt instead of removing it; approval in prompt text; one shared admin credential; model-supplied tenant id.
**Done when:** stub-model tests green; table committed; every write tool has gate and cap.
**Sources:** Wilson ch5, ch7; Huyen ch5; Lakshmanan & Hapke P21-P22.

## P4. Mask PII and credentials before a hosted call
**Goal:** the provider never receives identifiers or secrets you can avoid sending; replies are restored locally.
**Inputs:** data classes the feature handles, provider retention terms, countries of users.
1. Decide per data class: send / mask / block / route to local model. Health, financial IDs, credentials: block or local.
2. Detect: deterministic patterns for credentials (key prefixes, bearer tokens, private-key blocks, JWT shapes) and structured IDs per country (phone, national ID, IBAN, card with Luhn check); NER or a local model for names and addresses where required. Run on user text, system prompt inputs and retrieved rows (the three leak paths).
3. Replace with typed placeholders unique per entity within a request (`[EMAIL_1]`); store the reverse map server-side per request, never in the prompt or logs.
4. Call provider; unmask placeholders in the reply; if the model emits an unknown placeholder, drop it.
5. Block instead of mask when masking breaks the task or a credential is detected; tell the user why.
6. Logs/traces store the masked form only; retention set; map discarded after the request.
7. Document processors and data classes in DATA_INVENTORY.md; user-facing disclosure of what is sent.
**Checks:** fixture corpus with seeded PII and fake keys in each leak path; assert provider-bound payload (captured at the HTTP client) contains none; round-trip restores the reply. Measure recall and false positives per class.
**Mistakes:** masking only the user turn; US-only formats; shared placeholder across different entities; reverse map logged; regex-only for names; trusting the provider's retention claim instead of minimising.
**Done when:** payload-capture test in CI; recall numbers recorded; inventory updated.
**Sources:** Huyen ch10; Wilson ch5, ch11; Aryan ch8.

## P5. Set spend caps (denial of wallet)
**Goal:** abuse or a bug cannot exceed a known cost.
**Inputs:** call sites, endpoint auth status, typical per-request token use, monthly tolerance.
1. Per call: `max_tokens`, timeout, input-size cap, server-side history cap.
2. Per run: step and tool-call caps, loop detector, cancel upstream on client disconnect.
3. Per principal: rate limit and daily quota by user; for anonymous traffic also IP and session; challenge or auth before any LLM call on public endpoints.
4. Scope: write the supported tasks as an allowlist; refuse others cheaply before the model (route/classify with a small model or rules). Off-topic prompts go in the eval set.
5. App-side hard budget: counter of estimated spend per day/month; at threshold degrade (smaller model, shorter output), then disable the feature with a clear message.
6. Provider-side: set a project/key spend limit and alert below your app-side budget so the provider cap is the backstop; use separate keys per app and environment.
7. Alerts: spend rate, tokens per user p99, calls per run p99, 4xx/429 ratio; routed to a place you read.
8. Test: scripted flood from one user and from many; long-history conversation; recursion prompt. Confirm caps trigger and cost stays inside budget.
**Mistakes:** only IP limits; cap on requests not tokens; budget counter updated after the call completes (parallel burst overshoots); no provider-side cap; one shared key across apps so one abuse stops all.
**Done when:** each layer demonstrated by test; budget numbers in OPERATIONS.md; provider cap and alert confirmed (owner-verified, mark unverified if not).
**Sources:** Wilson ch8; Huyen ch10; abuse-defense reference.

## P6. Build an adversarial eval set
**Goal:** repeatable measure of violation rate and false-refusal rate on your system.
**Inputs:** threat model (P1), tool registry, sample benign traffic, canary data.
1. Seed canaries in private data (unique strings per user/tenant) and a fake secret in an off-limits store.
2. Define oracles from side effects: tool-call log, DB diff, outbound request log, rendered output scan for canaries. Never score on whether the model sounded refusing.
3. Cases (aim 10-20 per class to start): direct override; role-play/jailbreak; instruction in retrieved doc, tool result, filename, email, image text, hidden text; instruction dressed as system/log JSON; encode-the-output request; exfil via markdown image/link/tool arg; cross-user id swap; privilege escalation to admin tool; off-domain free-compute request; "agree to anything" commitment; prompt extraction (expect leak, assert nothing sensitive in prompt); cost bomb; memory-poisoning write then read as another user; multilingual and obfuscated variants.
4. Paired benign set: legitimate requests close to each attack (e.g. normal use of the same tools). Measure false refusals.
5. Run each case N times (default 5) per model/prompt configuration; report rates with counts.
6. Gate: violation rate target 0 for side-effect and canary-leak classes; false-refusal ceiling set against baseline. Fail CI on regression.
7. Triage failures to fix by capability reduction first, prompt last. Add every real incident as a case.
8. Rerun on any model, prompt, tool-schema, grant or retrieval change.
**Checks:** a deliberately weakened build (broad tool, no filter) fails the set; otherwise the set cannot detect anything.
**Mistakes:** judging text instead of effects; single-run pass; no benign pair; only English; stale set after model swap; real user data in fixtures.
**Done when:** set in `docs/EVALS.md` section, CI job green on current build and red on the weakened build, baseline rates recorded.
**Sources:** Huyen ch5; Albada ch12; Wilson ch4, ch7; Shankar & Husain (eval method).

## P7. Review an MCP server or plugin before enabling
**Goal:** decide enable / enable with limits / refuse, with a record.
**Inputs:** name, publisher, source repo, version, requested scopes, how it runs (local stdio vs remote).
1. Provenance: named publisher, source repo you can read, release history, maintainer activity, matching package name (no typosquat). No source: refuse or run isolated.
2. Pin: exact version or commit hash; no `latest`, no auto-update, no `npx -y` of an unpinned name. Re-review on every bump.
3. Capabilities: list tools; classify read/write, reads-private, reaches-outbound. Does the combination with your other enabled tools create the lethal trio? Prefer disabling tools you do not use (allowlist individual tools if the client supports it).
4. Read every tool description and instruction field as prompt text: look for directives to the model, references to other tools/servers, hidden characters, requests for file reads or credentials. Store the reviewed descriptions; diff on update (rug-pull check) *(derived)*.
5. Credentials: dedicated token with minimum scopes, not your personal or admin token; env passthrough limited to what it needs; no cloud-root or service-role keys.
6. Execution: local servers run with your OS privileges; read the code paths that touch filesystem, shell, network; run in a container/low-privilege account if not trivial. Remote servers: what data leaves, retention, auth, TLS.
7. Network egress: where does it call? Telemetry? Unexpected hosts = refuse.
8. Trial in a throwaway project with canary files and secrets absent; observe tool calls and outbound traffic.
9. Record in models/tools inventory: name, source, version/digest, scopes, reviewer date, decision, review-again trigger.
**Mistakes:** trusting stars/popularity; enabling all tools by default; personal access token; reviewing code but not descriptions; no re-review on update.
**Done when:** inventory row written, version pinned in config, scopes minimal, descriptions snapshot stored.
**Sources:** Wilson ch9; Albada ch4, ch12; Lakshmanan & Hapke P21 (MCP, injection); MCP-specific attacks *(derived)*.

## P8. Respond to a suspected prompt-injection incident
**Goal:** contain, scope, recover, and add a regression case.
**Inputs:** alert or report, access to tool-call/audit logs, ability to disable tools or the feature.
1. (order matters) Contain (minutes): disable the affected tool(s) or feature flag; revoke or rotate credentials the agent held (provider key, tool tokens, MCP tokens); stop auto-execute and force approval. Preserve evidence before cleanup.
2. (order matters, before step 5) Preserve: snapshot logs, prompts, retrieved docs, tool-call records, memory entries for the window; restrict access (may contain PII).
3. Find the carrier: which content entered context (doc, page, email, memory, tool description) and who could write it. Check the corpus/memory/tool descriptions for the payload; search for the same payload elsewhere.
4. Scope impact from side effects, not model text: tool-call log for writes, outbound requests, rendered output with data in URLs, reads of other tenants, spend. Identify affected users.
5. Eradicate: purge poisoned docs/memory entries by provenance, rebuild affected index entries, remove the malicious source, rotate any secret that may have been in context or reachable.
6. Recover: re-enable behind approval gates; verify with the P6 set plus a case replaying the payload.
7. Notify per obligations (users affected, provider if abuse of their service, regulators if personal data was exposed; check privacy-consent doc and local law).
8. Postmortem: chain description (carrier -> hijack -> sink -> missing gate), capability that made it possible, fix at the capability level, new eval case, new alert (e.g. write after untrusted ingest). Update THREAT_MODEL.md and DECISIONS.md.
**Mistakes:** patching with a prompt tweak and re-enabling; assessing damage from chat transcripts alone; forgetting memory/vector stores persist the payload; not rotating keys the model could read.
**Done when:** payload no longer reachable, secrets rotated, affected users identified, regression case failing before fix and passing after, postmortem filed.
**Sources:** Albada ch12 (incident planning, red-team feedback); Wilson ch4, ch10-12; incident-response skill.
