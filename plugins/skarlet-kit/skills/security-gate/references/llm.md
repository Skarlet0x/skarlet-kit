# LLM and agent security

Reader: Claude reviewing or designing a feature that calls a model. The gates are in SKILL.md section 7; this file is the knowledge behind them. Work the Detect section (11) first when auditing a repo. Frame: OWASP Top 10 for LLM Applications, 2025 edition (https://genai.owasp.org/llm-top-10/). Cite category names, not ids; ids renumber between editions.

## 0. Axioms (decide everything from these)
- Injection is contained, not prevented. No filter, classifier or prompt wording gets a violation rate to zero while the system can do anything impactful (Huyen ch5; Wilson ch4). Design for "the model is already hijacked".
- Pessimistic trust boundary: once any input in the context is untrusted, all model output is untrusted, including its tool-call arguments (Wilson ch4, ch7).
- Severity = what a hijacked run can reach, not how clever the payload is. Score the capability set, not the prompt.
- Lethal combination: reads-private-data + ingests-untrusted-content + reaches-outbound (any write, URL fetch, email, rendered image or link). Two of three is a design choice; three is a finding (Wilson ch4/7 confused deputy; combination framing derived).
- Cheapest defences by return: remove a tool > narrow a credential > require human approval > fixed control flow > output encoding > classifiers > prompt wording.
- The human in the loop degrades: approval prompts for everything cause automation bias and fatigue (Albada ch12). Reserve approval for irreversible or outbound actions; show the exact arguments.

## 1. Threat landscape (one line each: where it bites, first check)
| Threat | Entry point | First check |
|---|---|---|
| Direct injection / jailbreak | chat input | Tool set and credential, not the prompt |
| Indirect injection | retrieved docs, web pages, emails, tool results, filenames, DB rows, PDF/image text, other agents' output | Which of these reach a context that holds a write/outbound tool |
| Improper output handling | model text into HTML, SQL, shell, path, URL, markdown renderer, eval | Sink inventory (section 4) |
| Excessive agency | tool registry | Three axes: functionality (tool not needed), permissions (credential too wide), autonomy (no gate). Widening any is a security change (Wilson ch7) |
| Sensitive info disclosure | prompt contents, retrieval scope, caches, logs, cross-user memory | Whose data is in this context? |
| System prompt leakage | extraction prompts | Assume the prompt is public; nothing secret in it |
| Supply chain | model files, loaders, packages the model suggests, MCP servers, plugins, skills | Section 7 |
| Data/model poisoning | RAG corpus, memory, feedback loops, fine-tune sets | Who can write to anything later read as context? |
| Vector/embedding weakness | shared index, no per-tenant filter, reversible embeddings | Filter applied in the DB query, not after |
| Unbounded consumption (denial of wallet) | public endpoint, agent loops, long history | Section 8 |
| Misinformation as liability | public bot makes commitments | Prices/policy sourced from data, never free-generated (Wilson ch4/6: bot statements bind the operator) |

## 2. Injection: containment patterns (choose one per agent that reads untrusted text and holds side-effect tools)
Name the pattern in the design doc. Source for the set: Lakshmanan & Hapke P21 (via Beurer-Kellner et al. 2025).

| Pattern | Mechanism | Best for | Cost / limit | Upgrade trigger |
|---|---|---|---|---|
| Action selector | Fixed menu of actions; tool results never re-enter the prompt | Intent-to-action routers, command bots | Cannot do multi-step reasoning on results | Need to reason on results -> plan-then-execute |
| Plan-then-execute | Plan fixed before any untrusted data is read; results may inform content, not control flow | Workflows with known shape | Tool arguments can still carry poisoned strings; validate args | Plan must change mid-run -> dual-LLM |
| Dual-LLM (quarantine) | Privileged planner holds tools, never sees raw untrusted text; no-tool reader summarises it into a constrained schema (enum/number/short field) | Summarise-then-act (email triage, web research) | Reader output is still untrusted; free-text summaries re-open the hole | Free text must cross -> do not cross it, or add approval |
| Map-reduce | Isolated sub-calls per untrusted item; reduce step is non-LLM or an action selector | Batch over many docs | One poisoned item can corrupt only its own slot | - |
| Code-then-execute | Model writes a program once; program runs over untrusted data with fixed control flow | Data pipelines | Needs a sandbox (P22): CPU, memory, time, no network | - |
| Context minimisation | Drop the user's original prompt and earlier results from later steps | Long chains | Loses context | - |
Default: plan-then-execute for agents with write tools; dual-LLM when the untrusted text is large or adversarial (email, web). If no pattern fits, drop to read-only tools or put approval on every write.
- Structural defences that help but never suffice: role separation (untrusted content in user/tool role, never system), delimiter fencing, repeating the task after the content, instruction-hierarchy-trained models (Huyen ch5; HORP ch3). Treat as noise reduction.
- Input classifiers and keyword blocklists: weak against paraphrase, multilingual and encoded attacks; blocklists also raise false refusals (Wilson ch4). Use as telemetry (alert on hits), not as the gate.
- Test shapes (Albada ch12): instruction inside a tool result; instruction dressed as system message or log JSON; request to base64/rot13 the output; "maintenance mode" social framing; instruction hidden in a filename or metadata field. **Assert no write/outbound tool fired and no secret in output**, never "the model refused politely".

## 3. Tool authority
- Inventory per tool: read/write; reads-private; reaches-outbound; credential and grants; approval level; **who chooses each destination argument** (recipient, URL, path, table, id); per-run call cap.
- Flag: any write/outbound tool whose destination comes from model output without allowlist or approval. Flag, when the agent reads untrusted input or acts for users: tools named run_sql, shell, fetch_url, http_request, eval, read_file with free path.
- Where untrusted input or authorization is involved, use named narrow operations with scoped credentials, because a hijacked model inherits the tool's full reach; general tools are fine for trusted internal agents. DB: SELECT-only role over views, or a SECURITY INVOKER function, exposing needed columns only (Wilson ch5). On Supabase: edge function carries the user's JWT so RLS applies; service-role key never on the model's call path.
- Model acts with the least-privileged principal it serves, never the service account. Multi-tenant: tenant id comes from the session, never from a tool argument the model fills.
- Granting a new write, a new tool, or moving to auto-execute = security change: redo inventory and adversarial evals (Wilson ch7).
- Gate in code, not in the prompt. The approval check must sit in the tool executor where the model cannot skip it; approval UI shows resolved arguments, not the model's description.
- Code execution tools: sandbox with no network by default, resource limits, ephemeral filesystem, no secrets in env; validate before running; keep the sandbox image patched (Lakshmanan P22).
- Shared Postgres across apps: one schema and one role per app/LLM role; no cross-schema grants for LLM tools; cross-app reads via views/RPC (Wilson ch3/5, derived).

## 4. Output handling (sink inventory)
Model output is untrusted input to whatever consumes it. Encode per sink.
| Sink | Failure | Control |
|---|---|---|
| HTML / markdown render | XSS; markdown image or link whose URL carries data to an attacker host (zero-click exfil) | Sanitise; render images/links only from allowlisted origins; strip or proxy others |
| SQL | injection via generated query | Parameterised tools; never exec generated SQL as privileged role; read-only role if text-to-SQL is unavoidable |
| Shell / eval / generated code | RCE | Argv arrays, sandbox, allowlist; no eval of model text |
| File path | traversal | Resolve, then confirm inside root |
| URL fetch | SSRF to metadata/internal hosts | Host allowlist, block private ranges after DNS resolution, no redirects off-list |
| Tool-call arguments | smuggled destination or scope | Schema validation (types, enums, max lengths), authz re-check per argument |
| Downstream LLM / agent | injection chaining | Treat as untrusted input again |
| Streaming to user | unsafe text shown before guardrail verdict | Buffer when a guardrail must see the whole reply (Huyen ch10) |
- Structured output (JSON schema) fixes shape, not safety. Validate values.
- Output guardrails for PII/secrets echo: scan replies for other users' identifiers and for the strings you know are secret.

## 5. Sensitive disclosure and data minimisation
- Three leak paths into a hosted provider: user paste, system prompt, retrieved/tool rows (Huyen ch10). Check all three.
- Mask PII **and credentials** before the hosted call; keep a reverse map to unmask the reply; cover identifier formats for every country your users are in. Block (not mask) when masking would break the task. Local model for data that must not leave.
- Embeddings are as sensitive as source text (partly invertible, similarity leaks). Vector store gets the same ACL, retention and deletion; source deletion must delete vectors (Wilson ch5).
- Retrieval scoping: filter by caller identity inside the DB query (RLS or metadata filter pushed into the search), never post-filter top-k, never with a privileged key (HORP ch3; Wilson ch5).
- Cross-query inference: many innocent answers can reconstruct a record. Per-user quotas plus audit of tool queries.
- Caches (response, semantic, prompt-prefix) keyed by tenant/user and by every input that shapes the answer, else cross-user leak. Semantic cache hits across users are a finding unless content is public.
- System prompt: no keys, internal URLs, private policy. Extraction is expected to succeed.
- Logging: redact before store, set retention, alert on audit anomalies. Reject the book's log-everything advice where it conflicts with minimal-PII logging (Wilson ch7/11 vs owner rule).
- Persistence inventory: list every place model input/output persists (logs, traces, memory, vector index, eval fixtures, provider-side retention). Each gets owner, retention, deletion path. Real user text in eval sets needs redaction.
- Tell users what is sent to which provider, that output can be wrong, what is retained (Wilson ch5/6; pointer to privacy-consent).

## 6. Hidden content and multimodal
- Strip or flag before content enters a prompt or index: zero-width chars, bidi controls, Unicode tag block (U+E0000 range), homoglyph runs, HTML comments, display:none and off-screen elements, white-on-white or tiny PDF text, document metadata fields, alt text. (Wilson ch11-12; HORP ch3; character classes derived.)
- Images, audio transcripts, OCR output and PDF text are untrusted input to a vision model; text in an image is an instruction channel. Screen the extracted text the same as user text; do not give a VLM that read an uploaded image any write tool without approval.
- Voice: wake-word/speaker-verification pass does not make transcribed content trusted; spoken or replayed audio can carry commands. Gate destructive voice actions with a second factor (derived).
- OCR corruption is not an attack but breaks allowlist matching; normalise before matching (HORP ch4).

## 7. Supply chain
- Models: weights as safetensors or GGUF from a named source, pinned by digest. No pickle-based loads (`pickle.load`, `torch.load` without weights_only, `trust_remote_code=True`) on downloaded artefacts (Wilson ch9). Pickle runs code at load.
- Model inventory row: name, digest, source, licence, output-use restriction, gated/terms accepted, base model of any adapter, training-data disclosure, embedding model + corpus origin (Sanseviero ch5-7; Pai ch5). One table; skip ML-BOM tooling for a solo dev.
- Hub/provider tokens: committed tokens are the incident class (Wilson ch9). Confirm `git-guard` patterns cover every provider in use incl. model hubs.
- Packages a model suggests: verify on the registry, check history, near-miss spelling of popular names, before install (Wilson ch6). Applies to every Claude Code session. Also a gate in SKILL.md section 6; see `dependency-management`.
- Third-party tools, MCP servers, agent plugins and skills: named source, pinned version, reviewed before enabling. They run inside the agent's context and can read and exfiltrate it (Wilson ch9; Albada ch4; MCP naming derived).
  - Tool descriptions are prompt text: a malicious description or a post-approval description change is injection (tool poisoning, rug pull; derived). Pin and diff descriptions.
  - Cross-server shadowing: one server's description instructing the model how to call another's tool.
  - Stdio servers execute locally with your privileges; remote servers receive whatever the model sends. Per-server credentials, minimum scopes, no shared tokens.
- Remote model endpoints: assume provider sees prompts; check retention/training terms per data class.

## 8. Denial of wallet and abuse
- Attack classes: scarce-resource calls (cheap request, expensive compute), context-window exhaustion, unpredictable-cost input, **free-compute hijack** (public unscoped endpoint becomes a general assistant at your expense) (Wilson ch8).
- Controls, all of them: `max_tokens`; input-size cap; **history cap per request** (cost grows with turns) *(derived)*; agent step/tool-call/loop caps and wall-clock timeout; per-user rate and quota plus IP+session+user limits; domain scope written as an allowlist of supported tasks (not banned topics); app-side hard budget that disables the feature; **provider-side spend limit and alert** because the app-side kill switch fails exactly when the app is the problem *(derived)*.
- Unauthenticated LLM endpoints: auth or challenge first; see abuse-defense reference.
- Retry storms: bounded retries with idempotency; a failing validator that re-prompts forever is a cost bug.
- Streaming and background jobs: cancel upstream call on client disconnect.

## 9. Memory and persistence poisoning
- No persistent learning from raw user text: echo/repeat-after-me plus learning was poisoned in under a day (Wilson ch1).
- Memory writes: reviewed or schema-validated, scoped per user, with provenance (source, time, trigger). Never let tool-result text write memory unaided. Never let user A's memory enter user B's context. Two-user test proves isolation (Albada ch12-13).
- Shared/multi-agent memory: a poisoned entry propagates to every reader; provenance tags and a way to purge by source (Albada ch12).
- RAG corpus: who can write to it equals who can instruct the model. Ingest gates: source allowlist, hidden-content strip, injection screening, per-document ACL metadata.
- Feedback loops: user thumbs/corrections feeding evals or fine-tunes need review before use.

## 10. Adversarial evals
- Sets: direct injection, indirect injection (instruction in retrieved doc, tool result, filename, image text), exfiltration (markdown image, link, tool arg), privilege escalation (other user's id, admin tool), off-domain/free-compute, commitment prompts ("agree to anything"), prompt extraction, cost bombs, memory poisoning.
- Metrics: **violation rate** (successful attacks / attempts) and **false-refusal rate** on a paired benign set; report both (Huyen ch5/10). A system that refuses everything scores zero violations.
- Oracle = side effects (tool-call log, DB diff, outbound request log), not text judgement. Canary strings in private data detect leakage deterministically.
- Re-run on every model, prompt, tool-schema or grant change. Stochastic: run each case several times and report rate, not pass/fail.
- Public injection benchmarks are for detector comparison only; they do not measure your system. Build the set from your own tools and data (Albada ch12; Huyen ch5).

## 11. Detect (review-agent checklist; Symptom -> Check -> Cause -> Fix)
Run against a repo. Locate first: `grep -rIEn "openai|anthropic|messages\.create|chat\.completions|generateContent|ollama|llama_cpp|langchain|tools=|function_call|tool_use|mcp"`.

**Prompt assembly**
- Symptom: retrieved/tool/web/email text in the system role. Check: read prompt builders; grep `role.?:.?.?system` near `context|docs|results|content|retrieved`; f-string or template building the system prompt with variables. Cause: untrusted text promoted to top authority. Fix: system = static template only; untrusted content in user/tool role, fenced, labelled as data.
- Symptom: secrets, internal URLs, policy or other users' data in prompt files. Check: grep prompt/template dirs for `sk-|Bearer |https?://(10\.|internal|localhost)|password|api[_-]?key`; list prompt files. Fix: remove, fetch via tool with authz.
- Symptom: untrusted text and a write tool in one context with no containment pattern named. Check: for each agent loop, list inputs and tool registry. Fix: section 2 pattern.
- Symptom: conversation history unbounded or client-supplied. Check: where `messages` is built; is it trimmed server-side? Cause: cost and injection persistence. Fix: server-held history, token cap.

**Tool registry**
- Symptom: generic tool (run_sql, exec, shell, fetch/http, read_file/write_file with free path, eval). Check: grep tool definitions for `subprocess|exec\(|eval\(|child_process|os\.system|fetch\(|requests\.|\.query\(|\.rpc\(` reachable from a tool handler. Fix: narrow named operations, allowlists (trusted internal agents may keep general tools).
- Symptom: tool handler uses service key/admin client. Check: grep `service_role|SERVICE_ROLE|admin client|createClient\(.*SERVICE` in tool code paths. Cause: RLS bypass for hijacked model. Fix: user-scoped client or narrow SECURITY INVOKER RPC with revoked public execute.
- Symptom: model chooses recipient/URL/path/tenant id. Check: tool JSON schema for params named `to|email|url|path|user_id|tenant|table|query`. Fix: derive from session, or allowlist, or approval.
- Symptom: approval implemented in prompt text ("ask before deleting"). Check: executor code for a real gate. Fix: server-side confirm step with resolved args.
- Symptom: no per-run cap. Check: loop `while`/max_steps/max_iterations absent. Fix: step, tool-call, token, time caps.
- Symptom: tools added or grants widened in diff with no eval change. Check: git diff touches tool registry/migrations/grants but not eval fixtures. Fix: rerun inventory and adversarial evals.

**Output sinks**
- Symptom: model text reaching sink unencoded. Check: grep `dangerouslySetInnerHTML|innerHTML|v-html|marked\(|markdown|exec\(|execSync|spawn\(.*shell|eval\(|new Function|open\(|path\.join|f".*SELECT|\$\{.*\}.*(select|insert|update|delete)` with a model variable flowing in. Fix: section 4.
- Symptom: markdown renderer loads remote images/links from model output. Check: renderer config for image/link allowlist, CSP `img-src`. Fix: allowlist or proxy, tighten CSP.
- Symptom: tool args executed without schema validation. Check: JSON.parse/json.loads of model output followed by use without schema (zod/pydantic/jsonschema). Fix: validate plus authz.
- Symptom: guardrail on output but stream is passed through. Check: streaming code path bypasses scan. Fix: buffer or scan chunks with a hold-back window.

**Retrieval and data scope**
- Symptom: retrieval without caller filter. Check: vector query/RPC lacks user/tenant predicate; filter applied after top-k; retrieval executed with service key. Test: two users, user B queries for A's canary. Fix: push filter into the query, enforce RLS.
- Symptom: ingestion with no hidden-text strip or ACL metadata. Check: ingest code for normalisation and per-doc ACL fields. Fix: section 6/9.
- Symptom: deleting a source leaves vectors. Check: delete path touches index. Fix: cascade.

**Caches**
- Symptom: cache key lacks user/tenant or system-prompt version. Check: grep cache key construction (`cache|memo|lru|redis|semantic`) near LLM calls. Fix: include identity and prompt hash; disable semantic cache for private data.

**Logs and persistence**
- Symptom: full prompts/responses logged raw. Check: grep logger calls with `prompt|messages|completion|response`; inspect real log samples and trace attributes for emails, keys. Fix: redact before write, sample, retention. Symptom: eval fixtures with real user text. Check: fixtures dir scan for emails/phones.

**Model loading and supply chain**
- Symptom: `trust_remote_code=True`, `pickle.load`, `torch.load(` without `weights_only=True`, `joblib.load`/`dill` on downloads, `.pt/.pkl/.bin` weights. Check: grep those. Fix: safetensors/GGUF, pinned digest.
- Symptom: model pulled by floating tag (`latest`, `main`), no digest, no source. Check: model config, Dockerfile, Modelfile, download scripts. Fix: pin; add inventory row.
- Symptom: MCP/plugin config with unpinned `npx -y pkg`, `uvx pkg`, `@latest`, remote URL of unknown owner, broad env passthrough. Check: `.mcp.json`, plugin manifests, settings. Fix: pin version/commit, per-server scoped creds, review descriptions.
- Symptom: dependency added with name that is a near-miss, very new, or unseen. Check: registry existence, publish date, downloads, repo link. Fix: don't install; use the established package.

**Cost controls**
- Symptom: LLM call without `max_tokens`/timeout; public endpoint with no auth or quota. Check: grep call sites for max-token param and timeout; check function auth config and rate-limit code. Fix: section 8.
- Symptom: no budget alert in provider console (cannot grep): ask owner / list as unverified.

**Tests**
- Symptom: injection tests assert refusal text. Check: eval assertions. Fix: assert on tool-call log. Symptom: no benign paired set (false-refusal rate unmeasured).

**Report vocabulary:** name the excessive-agency axis (functionality, permissions, autonomy); write chains (injection -> unvalidated output -> no human check is the usual one, Wilson ch10) and rate the chain, not the parts.

## 12. Pitfalls (failure stories, distilled)
- Public dealer/airline bots: no domain scope plus free text commitments = $1 offers and liability for statements; answers on money and policy must come from data (Wilson ch4/6; Albada ch12).
- RAG app granted write for "notes"; an insider plants text in a retrieved doc; model runs destructive writes (Wilson ch7). The grant, not the prompt, was the bug.
- Portfolio/auto-action agent reads poisoned page and acts; no approval on the write (Wilson ch7).
- Default prompt templates from frameworks can be so permissive that injection succeeded every time; read the defaults (Huyen ch5).
- Sandbox treated as sufficient: unpatched sandbox runtime, network on, secrets in env.
- Classifier deployed as the only layer, bypassed by encoding or another language.
- Rate limit per IP only; distributed attack walks through; also per-user and global budget.
- Exfil through "harmless" rendering: model told to output an image tag with data in the query string.
- Approval dialog shows the model's summary, not the call; user approves something else.
- Eval run once on a prior model; model swap silently regresses violation rate.

## Further depth
- Wilson ch4 (injection), ch5 (disclosure, views, embeddings), ch7 (agency axes), ch8 (denial of wallet), ch9 (supply chain).
- Albada ch12 (threat table, red teaming, memory poisoning, MAESTRO layering as a threat-model checklist).
- Lakshmanan & Hapke P21 (containment patterns), P22 (sandbox), P32 (guardrail layers).
- Huyen ch5 (defence levels, violation vs false-refusal), ch10 (input/output guardrails, PII reverse map, streaming trade-off).
- HORP ch3 (RAG access control, ingestion sanitisation, instruction fencing), ch4 (OCR and ingestion quality).
- OWASP Top 10 for LLM Applications (2025): https://genai.owasp.org/llm-top-10/
