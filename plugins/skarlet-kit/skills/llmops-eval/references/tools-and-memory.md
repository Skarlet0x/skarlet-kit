# Tools, integrations, code execution, memory, context engineering

Gates: `SKILL.md` Tools and agents. Architecture choice: `agents.md`.

## 1. Tool design

Tool = name + description + schema + implementation. First three are prompt text, counted in tokens every call (Berryman ch8).
- Partition the domain: no two tools with similar action; if a human can't say which applies, the model can't (GraphRAG ch1; Albada ch4).
- Simplified wrapper, few params, simple output. Do not paste the web API / vendor docs verbatim (Berryman ch8; GraphRAG ch6). Mirror naming of a public API the model knows; test by asking the model to recite it.
- Self-documenting names; named args; types and closed sets (enum/Literal), numeric ranges, units in param name. Example invocation in description.
- **IDs not names.** Tools take canonical IDs; ship a lookup tool returning IDs. Name-vs-ID mismatch is the main nested-call failure (GraphRAG ch6).
- No big blobs (code, long text) as arguments: escaping errors; pass a reference/ID/path (Berryman ch8).
- Outputs minimal and predictable; no "just in case" fields. Errors in the model's own view: what failed, what to try; validation error names the field. No stack traces.
- Read/write tagged. Read-only runs get no write tools. Write tools: named operation, narrow credential that cannot exceed it, idempotency key (see agents.md §6). Where untrusted input or authorization is involved, use named narrow operations rather than general executors (SQL, shell, HTTP), so the credential enforces the boundary; trusted internal agents may use general tools.
- Never model-supplied: destination (recipient, channel, URL, webhook, table), identity (user, tenant, owner), current date. Inject server-side (Albada ch5; L&H P21; Berryman ch8).
- Deterministic work in tools/code: arithmetic, date/tz math, unit/currency conversion, counting, ID matching, string-equality (Huyen ch6; Albada ch4).
- Per-tool timeout, rate-limit awareness; metadata (timeout, auth) stored with definition (GraphRAG ch6).
- Tool rename / schema change / description change = prompt change → rerun eval. Model swap changes tool preferences → re-evaluate toolset (Huyen ch6). Widening a grant or tool re-runs the adversarial evals.
- Split a complex function into two simpler tools before upgrading the model (Huyen ch6).
- Unit-test every tool without a model: happy, malformed, adversarial, error, timeout; mock catastrophic deps (Albada ch9).

### Tool choice settings
auto / required / pinned tool / none. Mandatory step → required or pinned. `none` while still passing spec = plan-before-act (Berryman ch9) and tests. Offer per request only tools relevant to intent (Huyen ch6).

### Tool selection at scale (ladder; stop at first rung that fixes measured misselection)
1. Fix descriptions/examples/type constraints. 2. Scope tool set per phase/intent (drop tools not useful now). 3. Group hierarchically (pick group, then tool; slower). 4. Retrieve top-k tools by embedding over descriptions (adds latency; semantic collisions hurt). 5. Split agents (agents.md §4).
- Degradation reported from ~10 tools (LangChain ch6; thresholds are rough *(derived: measure your own)*). Record tool count in design note.
- Many tools: prompt keeps name + one line; details loaded only for the chosen tool (progressive disclosure; Pai ch10; Berryman ch8).
- Log per-tool call counts in prod; ablate against eval; remove never-called tools; plot call distribution to find misused ones (Aryan ch7; Huyen ch6).

## 2. MCP-style integrations (shared tool servers, connectors)

- Benefit = reuse across agents; cost = trust surface. Treat third-party servers as untrusted code AND untrusted content source (Albada ch4).
- Unsolved at book time: authN, RBAC, payload injection, audit, timeouts (Albada ch4; L&H P21) → enforce authz in your own gateway/tool layer, not the protocol.
- Enable servers per task/agent, not "just in case": schema tokens dominate context (GraphRAG ch6).
- Per-agent allowed-tools list; scoped credentials for unsupervised/background agents; interactive trusted CLI is lower risk.
- Pin server versions; review tool descriptions on update (description changes can carry instructions) *(derived)*.
- Skills/instructions loaded on demand beat self-generated ones: curated human-reviewed ~+16%, self-generated ~0 (GraphRAG ch6, preprint-level). Never auto-promote model-written tools/skills without review.
- Auto-generated tool wrappers from an API spec: sandbox, human review, then promote to versioned tool. Regenerating per run is unrepeatable (Albada ch4).

## 3. Code execution and generated queries

Use when target is a DSL (SQL, plotting, diagram) rather than a few params (L&H P22). Narrow DSL + parser beats general Python.
- Sandbox: no network, no secrets, CPU/memory/time limits, fresh per run, patched. Never user's main environment (Huyen ch5; Pai ch10).
- Validate before running even in sandbox: parse, allow-list statement types, static analysis.
- Feed compiler/runtime errors back (bounded).
- Model-written SQL: read-only role on allowlisted views, statement timeout, row cap, SQL logged. Prefer parameterised named queries/RPCs; text-to-SQL is last tier (GraphRAG ch5). One transaction.
- Promote working generated code into reviewed, tested, versioned tools.

## 4. Memory

Types: working (context window), episodic (past messages/runs), semantic (extracted facts), procedural (user profile/instructions) (L&H P28; Huyen ch6). Always-used info → bake into prompt; rare → retrievable store; structured data → table not transcript.

### Working memory / history
- Code-enforced token cap, unit-testable. Keep system prompt + **pinned task statement**; summarise older turns, don't FIFO-drop (Huyen ch6).
- Keep human/AI pairs intact; start on a human message; no partial tool-call/result pairs; merge consecutive same-role messages if provider rejects (LangChain ch4).
- Reserve budget share for retrieved memory (e.g. fixed fraction) *(Huyen ch6)*. Most relevant content near the end (Albada ch5–6).
- Update memory atomically after each interaction: never question without answer (LangChain ch4). Durable relational store; inspectable/editable outside an LLM call.
- Drop history on topic change/inactivity.

### Long-term memory
- Prefer extracted facts over raw messages: fewer, deterministic to search, fewer cache-miss errors (L&H P28). Extraction skips chit-chat and general knowledge; do it in background, off request path.
- Write path decides add / update / discard per candidate; store durable attributes, never transient state ("allergic" yes, "having coffee" no) (GraphRAG ch4).
- **Supersede, never overwrite**: new row with valid_from, valid_until (old), reason, source; `supersedes` link. Add recorded-time column only if "what did it know when it decided" matters (GraphRAG ch4).
- Conflict policy: newer AND more credible wins, keep old; different authority → keep both with weights; high uncertainty → mark conflict. Newest-wins default (Huyen ch6).
- Separate epistemic status: observed fact / agent action / inference+confidence / summary. Human-authored vs agent-written separated; agent-written carries TTL, last_accessed, pruned when contradicted/unused (GraphRAG ch4, ch7).
- Provenance on every row: source episode ids, model/prompt version, ingestion time.
- Consolidation off request path; consolidated fact links to source episodes.
- Core memory has capacity; evict to archive, not delete.
- Learned artifacts (reflections, insight lists, dynamic few-shot banks): versioned, eval-gated before use, rollbackable; reflection buffer ~last few entries (Albada ch7). Learning is optional cost.
- Scope: `owner_id` on every row + RLS; filter by user on every read/write; user can inspect, switch off, delete; deletion reaches embeddings, summaries, traces, caches, eval fixtures. Keep PII out of derived stores, keyed by UUID, identity in one table (GraphRAG ch8). Poisoning/consent: books silent *(derived: memory write-backs reviewed; untrusted-source facts flagged)*.
- Read-back memory is untrusted input.
- Test: store, retrieve, update-on-contradiction, expiry, cross-user isolation (A cannot retrieve B), similar-but-wrong retrieval, db-unavailable partial failure (Shankar & Husain ch6; Albada ch9).
- A/B arms must not share a memory store (Albada ch11, derived).

| Memory option | Best for | Cost | Risk | Upgrade trigger |
|---|---|---|---|---|
| Window trim + pinned task | short chats | none | loses old facts | users repeat themselves |
| Rolling summary | long single session | 1 call/turn or batch | lossy tone/nuance, drift | summaries wrong in eval |
| Key-value profile table | stable preferences | tiny | stale | volume > what fits prompt |
| Extracted facts + retrieval | cross-session personalisation | extraction + index | poisoning, contradictions | recall@k misses |
| Episodic raw retrieval | audit, "what did I say" | index + latency | cache-miss, hard debug | needed verbatim |
| Graph memory | multi-hop relational | heavy | schema/maintenance | vector memory fails multi-hop (measured); stay in Postgres first |

## 5. Context engineering

- Assemble per step: preamble (rules, tools, few-shot) / history / artifacts / current exchange. Relevance over volume; irrelevant context degrades even when it fits (Berryman ch5, 8; Albada ch5).
- Budget = window − response cap; start with suffix-truncating assembler, upgrade on measured loss (Berryman ch5).
- Artifacts: summary + `details(id)` unfurl tool, or retrieval over big artifact; keep tool calls in history (free examples) (Berryman ch8).
- User/retrieved/tool text never in system role; fence it .
- Retrieval scoped by entity id (plan/customer/doc) before similarity; near-miss distractors in eval (GraphRAG ch5 "distracting effect").
- Restate task after long context. Tool definitions: count tokens per call.
- Long-context vs retrieval: test needle recall on your own cases (Albada ch6).
- Prompt-assembly assertions: no unresolved placeholder, no empty retrieved block, token count under budget.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Tool takes `name` string for entity | grep tool schemas for `name`/`title` params used as keys | add id param + lookup tool |
| Tool accepts `query`/`sql`/`command` free string | grep schemas | named operation; read-only role; sandbox |
| Tool has `user_id`, `tenant`, `to`, `url`, `channel` param | grep schemas | inject/allowlist server-side |
| Tool description copied from vendor docs / >~150 words | read descriptions | rewrite for selection; one-line summary + details-on-demand |
| Overlapping tools (`search_x`, `find_x`, `query_x`) | list tools; ask which applies | merge or sharpen |
| Tool count high, no usage telemetry | grep logging per tool | add call counts; ablate |
| Model does date/arithmetic in prose | eval cases with dates/sums; grep prompt for "today" | inject date; calculator tool |
| Third-party MCP enabled "just in case" | read agent config for enabled servers vs tasks | per-task enable |
| Generated code run via `exec`/`eval`/subprocess in app process | grep | sandbox with limits |
| History trimmed by slicing last N | grep `messages[-` / FIFO | token budget, pinned task, pair integrity |
| Memory table lacks owner_id/RLS/deletion path | read schema; test cross-user read | add owner, policy, delete job |
| Memory `UPDATE` overwrites fact | grep write path | supersede row |
| Memory stores raw messages only | inspect rows | extraction step |
| No expiry on agent-written memory | schema has `valid_until`/TTL? | add + prune job |
| Retrieved memory placed in system prompt | read assembler | user/tool role, fenced |
| Agent-written rule/skill/example auto-used | trace write→read path | version, eval gate, review |
| Conversation tool results appear without matching call id | inspect history after interrupt | repair dangling calls |

## Pitfalls
- 16-tool agent mis-selecting: fix was grouping, not a bigger model.
- Memory silently collapsed past a few thousand facts; last-writer-wins lost a conflict nobody saw.
- Chat-history FIFO dropped the first message holding the task purpose.
- Vector store client used service key, no tenant filter → cross-tenant memory (LangChain ch9 sample).
- Tool "ask user first" in description, model skipped it.

## Further depth
Albada ch4–7. Learning LangChain ch4, 6. Huyen ch6. L&H P21, P22, P28. Pai ch10. GraphRAG ch4 (memory), ch6 (tools). Berryman ch8 (tool guidelines, artifacts).
