# Playbooks: agents, tools, memory

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Concepts in `agents.md`, `tools-and-memory.md`. Gates: `SKILL.md` Tools and agents. Eval method: `eval-method.md`.

## P1. Decide: chain vs router vs agent
**Goal:** pick the weakest adequate rung, recorded.
**Inputs:** 10–20 example inputs with desired outcomes incl. edge cases; the bar (product metric, guardrail metric, quality floor, latency, cost per completed task).
1. Write the task as steps. Enumerable → chain; stop. Check plain code/classifier first.
2. Variable path but few request types → router: enum output, each type a fixed chain.
3. Need agent only if step count/order depends on content. Estimate typical action count (Albada ch5) and per-step success; compute p^n.
4. Name which of reliability/latency/autonomy/variance you optimise.
5. Hardcode any always-step (true invariant only).
6. Write 1 paragraph in DECISIONS: rung chosen, rungs rejected and why, upgrade trigger.
**Checks:** every example mapped to a path; router paths terminate; success check named.
**Mistakes:** agent because demo is flashy → ladder table; multi-agent first → single agent + tool grouping.
**Done when:** decision recorded, caps chosen, eval cases drafted. **Sources:** Albada ch1–2, 5; LangChain ch5; Berryman ch9; Pai ch10.

## P2. Design a tool and its schema
**Goal:** a tool the model selects and fills correctly.
**Inputs:** the operation, who may call, read/write, credential available.
1. Name the operation narrowly; check overlap with existing tools (list them; ask "which applies?").
2. Params: canonical ids (add lookup tool), enums for closed sets, ranges, units in names. Remove anything the app knows (identity, destination, date).
3. Write description for selection: when to use, when not, one example call. No vendor-doc paste.
4. Output: minimal, predictable shape; errors = what failed + what to try.
5. Write tool: idempotency key, narrow credential, named op rather than a general executor on untrusted-input paths, autonomy level (default act-with-approval).
6. Timeout, rate limit, logging of args (redacted) and result.
7. Unit tests with no model: happy, malformed, adversarial, error, timeout, determinism.
8. Add eval cases: right tool, right params, right confirmation; near-neighbour tool cases.
9. Ablate: eval with and without the tool.
**Checks:** schema validated at runtime with same schema used to generate it; arithmetic/date not left to model.
**Mistakes:** `name` as key → id; blob args → reference; `ask user first` in prose → gate in code.
**Done when:** tool tests green, eval cases added, tool listed in inventory with read/write tag. **Sources:** Albada ch4–5; Berryman ch8; GraphRAG ch6; L&H P21.

## P3. Add an approval gate
**Goal:** no write executes without a reviewable human yes.
1. List write tools; set autonomy level each; decide gate trigger in code (tool, amount, recipient, untrusted-provenance).
2. Pause before the call; persist pending action row (run id, tool, exact args, reason, created_at, status).
3. UI/message shows exact args, why, and effect; allow edit, approve, reject, redirect with message.
4. On approve: execute the stored (possibly edited) args, not a regenerated call. Edited args create a new checkpoint.
5. Timeout → stays pending or rejects; never approves.
6. Escalation hand-off carries what was tried, why, what is needed.
7. Metrics: approval rate, edit rate, escalation rate, intervention rate; alert when escalation ≈ 100% or approval ≈ 100% w/o edits (rubber stamp).
8. Test: reject path, edit path, resume after crash, timeout, replayed approval (idempotent).
**Mistakes:** gate decided by model confidence → consequence rule; approving a summary not args.
**Done when:** tests pass; autonomy level + evidence recorded. **Sources:** LangChain ch8; Albada ch3, 11–13; Berryman ch8; Nika ch8.

## P4. Persist and resume agent state
1. Tables: `agent_runs(id, owner_id, status, versions)`, `agent_steps(id, run_id, parent_step_id, type, input, output, status, started, finished, prompt/model/tool versions)`. RLS by owner.
2. Insert step row before the call (status running); update after. Idempotency key on each write tool.
3. Checkpoint state at node boundaries; separate working vs audit state.
4. Resume: load last complete checkpoint, repair dangling tool calls (call without result), re-enter with no new input.
5. Edit state: new checkpoint; fork from historical checkpoint when needed.
6. Concurrent input policy: choose (reject/queue/interrupt/rollback) and implement; bound queues.
7. Run ids unguessable; owner from auth, not client.
8. Retention per row type.
**Checks:** kill process mid-tool then resume: no duplicate side effect, trace intact; user B cannot read A's run.
**Mistakes:** state only in memory; step row after call; retry non-idempotent write.
**Done when:** crash test and double-input test pass. **Sources:** LangChain ch4, 8–9; GraphRAG ch5, 7.

## P5. Add memory to a chat agent
1. Decide what must persist: preferences, facts, task state (structured → table, not transcript).
2. Working memory: token-cap assembler, pinned task, pair integrity; unit-test.
3. Long-term: extraction step in background; write path add/update/discard; skip chit-chat.
4. Schema: owner_id, fact, category, valid_from, valid_until, supersedes, source episode, model/prompt version. RLS.
5. Retrieval: filter by owner first, top-k with cap on injected tokens; inject in user/tool role, fenced, labelled untrusted-ish.
6. Contradiction: supersede, never overwrite.
7. User controls: view, edit, disable, delete; deletion reaches embeddings and caches.
8. Tests: store/retrieve, contradiction, expiry, cross-user isolation, similar-but-wrong, db down. Eval with and without memory.
**Mistakes:** raw transcript stuffing; no TTL; service key on query path.
**Done when:** tests pass, retention + deletion path documented. **Sources:** L&H P28; Huyen ch6; GraphRAG ch4; LangChain ch4; Albada ch13.

## P6. Evaluate an agent
Pointer: method in `eval-method.md`; here only agent specifics.
1. Cases: real tasks, paraphrase groups, ambiguous/contradictory, out-of-scope, injection, fault injection (tool timeout/500/malformed/empty).
2. Expected end state generated from the fixture, not typed twice.
3. Scorecard: tool recall, tool precision, parameter accuracy, end-state assertion, required phrases; invariants (confirm before write) hold across paraphrases.
4. Per-task: steps, cost, wall time, cap-hit rate, slowest tool, human-intervention rate.
5. Classify failures: invalid tool / invalid args / wrong values / goal missed / false done / inefficient.
6. Errored case = failure; report count.
7. Rerun failures 3–5×; report pass-rate.
8. Gate in CI; stamp versions in traces; add production failures and good traces as cases.
**Done when:** baseline stored, regression fails CI. **Sources:** Albada ch9–12; Huyen ch6; GraphRAG ch7.

## P7. Debug a looping or wrong-tool agent
1. Pull the trace (step rows). Count repeated identical (tool, args).
2. Loop: check stop condition/finish tool; tool error text actionable?; result actually consumed; cap in place; add reflection only on repeat condition.
3. Wrong tool: list tool descriptions side by side; overlap? name vs id; too many tools? Apply ladder: fix description → scope per phase → group → retrieve → split.
4. Wrong values: schema types/enums; model guessing known value; lookup tool missing.
5. Dangling or invalid history after interrupt; consecutive same-role rejected.
6. Rerun 3–5× for variance; compare model/tool/prompt versions (drift if none changed).
7. Fix, add trace as eval case, rerun suite.
**Mistakes:** bigger model first; editing prompt prose to force a step → `tool_choice`.
**Done when:** regression case fails before fix, passes after. **Sources:** Huyen ch6; LangChain ch6; Albada ch5, 10.

## P8. Multi-step workflow with retries
1. Define goal; tasks with input/output schemas; deterministic supervisor.
2. Implement each task in isolation with offline harness; assert outputs in code (length, membership, ranges).
3. Retry inside task: attempt cap, pass failure info back, then fallback → terminate with partial.
4. Workflow stays a DAG; persist state per step; idempotent writes.
5. Choose parallel only for independent reads; declare merge policy.
6. Time/step budget end-to-end; stream step progress.
7. Fault-inject each external dependency; confirm recovery.
8. Record I/O from traffic for later eval.
**Done when:** each task tested alone, e2e eval, fault tests pass. **Sources:** Berryman ch9; GraphRAG ch5; Albada ch5, 12.

## Detect (playbook-level)
| Symptom | Check | Cause → fix |
|---|---|---|
| Feature shipped without recorded ladder decision | grep DECISIONS for agent/rung | run P1 |
| No inventory of write tools with autonomy level | read feature doc | run P2/P3 |
| No kill/crash-resume test | grep tests for resume | P4 |
| Eval has no fault-injection or paraphrase cases | list case tags | P6 |

## Further depth
Albada ch5, 8–9, 12–13; LangChain ch6–8; Huyen ch6; Berryman ch8–9; GraphRAG ch5–7.
