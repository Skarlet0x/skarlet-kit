# Agents: when, which architecture, orchestration, HITL, state, failure

Gates: `SKILL.md` Tools and agents. This file is the option space around them. Tool design, memory, context: `tools-and-memory.md`. Procedures: `playbooks-agents.md`.

## 1. Should this be an agent?

Autonomy ladder = what the LLM decides: step output → next step → which steps exist. Climb only on a named failure of the rung below (LangChain ch5; Albada ch1; Berryman ch9; Pai ch10).

| Rung | Pick when | Cost/risk | Upgrade trigger |
|---|---|---|---|
| Plain code / rules | inputs enumerable, ms latency, regulated determinism | none | input variability defeats rules (measured) |
| Classical classifier | fixed label set, labelled data exists | cheap, stable | labels unstable / no data |
| Single LLM call | one transform (extract, summarise, classify) | 1 call | quality fails on eval after prompt+schema fixes |
| Fixed chain / DAG | steps enumerable, each step testable alone | N calls, errors compound | branches that depend on content |
| Router (LLM→enum→fixed path) | few distinct request types, each a fixed path | +1 cheap call | path itself must vary per case |
| Agent loop | novel/unstructured input, number of steps unknown | unbounded cost, 95%/step ≈ 60% over 10 | n/a: constrain, don't extend |

- Four decision factors: input variability, reasoning depth, perf/compliance limits, maintenance burden. Name which two you optimise from reliability / latency / autonomy / variance; accept loss on the rest (LangChain ch8).
- Mandatory-step hardcode only when it is a true invariant. Forcing a step with no clear rule makes the app worse (LangChain ch6).
- Label each feature passive (RAG) / explicit (fixed sequence) / autonomous in the design note. Autonomous = not for mission-critical; the 1% unpredictable failure is the product risk (Pai ch10).
- Conversational agent suits 1–2 steps with human steering. A big prompt + many tools + no work queue + "system prompt is only a suggestion" = move to a workflow (Berryman ch8–9).
- Scope to one bounded workflow with named input, output and success check. Vague goal ("improve satisfaction") can't be evaluated (Albada ch2).
- Feasibility test: could a human expert do it in one pass without notes or backtracking? If not, expect failure without tools/CoT/decomposition (Berryman ch2).
- Quick archetype map: FAQ over docs → RAG (no agent). Form/slot filling → state machine + LLM extraction. Approve/send/mutate → workflow with approval gate. Open-ended research/coding → agent with caps + sandbox.

## 2. Cognitive architectures (patterns inside the ladder)

### Tool-calling loop (reflex / ReAct-lite)
Use when: few tools, short tasks. Loop ends when the model emits the final answer or an explicit finish tool; tool errors returned as messages. Plain loop prompt suffices; add explicit thought step only if reasoning is observed wrong (Pai ch10: ReAct prompt is brittle). Small local models: prompting alone rarely teaches tool use reliably — eval it (Berryman ch8).
Pitfalls: no stop condition → loops; model skips a mandatory call; tool result never read back against the real end state.
Verify: steps/run distribution, cap-hit rate.

### Planner–executor
Use when: multi-step side effects, need inspectable plan, cheaper executor. Plan step has **no tool bindings and no write access** (sees descriptions only). Validate plan in code: tool exists, step count ≤ cap, args typed, steps within caller's permissions, constraints (budget/date) satisfied. Then execute; replan on failure with cap (Albada ch5; Huyen ch6; GraphRAG ch5).
Plan granularity: natural-language steps survive tool renames; exact function names need re-validation after any rename.
Pitfall: executing LLM-emitted plan JSON directly (critic-approved or not) skips validation.
Verify: valid-plan rate, plans needed per valid plan, invalid-tool rate (Huyen ch6).

### Intent gate in front of planning
Classifier with explicit IRRELEVANT/out-of-scope class → reject before expensive planning (Huyen ch6). Ambiguous/contradictory request → clarify, never guess a write call (Albada ch9).

### Reflection / critic
Use when: a deterministic checker exists (compiler, tests, schema, SQL parse) → feed its errors back. Fixed attempt cap; one retry avoids needing a threshold (Lakshmanan & Hapke P18). LLM critic without grounding = a judge: calibrate it, and still validate the action in code (Albada ch8). Trigger on a detected condition (same action >3×), not every call; A/B vs no-reflection (Pai ch10). Different model as critic for self-bias.
Pitfalls: second-guessing correct answers; critic threshold (1–10 ≥ 8) uncalibrated; tail latency.

### Generate-k + verify
Where verifying is easier than solving: sample k, verifier picks. Verifier = code first. Bounded iterations (Pai ch8).

### Deep-research / query decomposition
Fan-out over independent sub-questions is the one multi-agent shape that reliably pays (L&H P23). Merge step is non-LLM or schema-bound.

### Workflow with LLM steps (default for production)
Define each step's input/output schema before its prompt; interface fixed, content mutable. Test each step in isolation; failures usually trace to one step (Berryman ch9; L&H P19 injectable steps). LLM stays inside a deterministic graph. Keep reasoning out of retained output: separate call or stripped scratchpad.

## 3. Orchestration topologies

| Topology | Use | Risk | Rule |
|---|---|---|---|
| Single tool call | lookup | wrong tool | force `tool_choice` if mandatory |
| Parallel calls | independent reads | rate limits, merge | cap fan-out; parallel writers to shared state need deterministic merge/reducer |
| Chain | strict dependencies | compounding | max length; debuggable |
| DAG | share data across non-adjacent steps | coupling | run node when all upstream done |
| Cyclic graph | quality retry | non-termination, unreachable nodes, conflicting merges | retries live **inside a task** with attempt cap; workflow stays acyclic (Berryman ch9) |
| Event bus/broker | many teams, thousands tasks/day | infra | not for solo; use a Postgres-backed job table (GraphRAG ch5) |

- Start with chain; graph only when you must branch AND consolidate. Sketch topology first; "can't draw it as a task graph with explicit dependencies" = design not ready (GraphRAG ch5).
- Loop exit ladder: retry (cap ~3, recursion limit) → fallback path → terminate-with-partial. Build the degraded path; don't leave it to exceptions. Classify errors correctable vs fundamental.
- Router outputs an enum (structured output). Unknown route = explicit error + default path. Unit-test each router; prove every path reaches a terminal node (Albada ch5, ch8; LangChain ch5).
- Parallel branch merge policy declared: all-or-nothing vs partial (3 of 4).
- Separate input/output schemas on a graph: only some state keys user-settable / returned.
- Stream step-level progress (node, state update) not just tokens; every extra step adds latency (LangChain ch8).

## 4. Single vs multi-agent

- One agent first. Multi adds exchanges, tokens, latency; 40–80% of multi-agent failures are spec/coordination/verification, not reasoning (L&H P23; GraphRAG ch5).
- Split triggers (all three documented by two sources): too many tools; context too complex; specialised subsystem needed (LangChain ch7). **Before splitting: tool grouping or tool retrieval** (Albada ch8).
- Mechanical merge test: new agent's tool list >80% identical to an existing one → same agent, different prompt. Split on differing tool surface (GraphRAG ch2).
- Parallel agents safe only when read-only on different sources, writes go to separate channels only the orchestrator merges.
- Supervisor: output enum incl. FINISH; return to supervisor after each worker; distinct self-explanatory worker names (not agent_1). Manager = SPOF/bottleneck; critic only when evaluating is easier than generating.
- Sub-agent returns a summary only (context isolation); boundary = typed input/output schema; one agent's output is untrusted input to the next (LangChain ch7; Albada ch12).
- Inter-agent misalignment dominates failures → typed, validated handoffs; terminal condition on any conversational pair (they loop on "thanks/goodbye") (Berryman ch9).
- Skip: swarms, meta-agent search with exec() of generated agent code, A2A/brokers at solo scale.

## 5. Human-in-the-loop

Autonomy per write tool: suggest → act-with-approval → act → audit-only. Raising a level is a decision (DECISIONS entry with eval evidence), raised when intervention rate falls / acceptance high (Huyen ch1; Nika ch8; Albada ch13).
- **Approval gate**: pause before the write; show exact arguments + why; executes exactly what was approved; user can edit pending args and resume (edited args execute); "do nothing" is valid terminal; never auto-approve on timeout. Gate in app code, never "ask first" in a tool description (Berryman ch8; LangChain ch8).
- Escalation: by **consequence** in code (tool, amount, recipient, provenance=untrusted) first; second by run-disagreement; any score threshold calibrated on labelled cases. Self-stated confidence is not a signal. Cap escalation rate (<~10% as a health check); everything escalating = rubber stamp (Albada ch11–12). Hand-off carries what was tried, why escalated, what's needed.
- Automation bias, alert fatigue: approvals must be rare and show args/diff, not model confidence.
- Write tools driven by args derived from untrusted content require approval, decided by provenance flag in code (GraphRAG ch6).
- Ask clarifying questions: few, most critical first, reference answers already given. State capabilities up front; out-of-scope → offer alternatives (Albada ch3).
- UI: show tool-use indicator, inspectable calls (name, args, result), edit args and regenerate, let user see/dismiss context in use (Berryman ch8).
- Chat agents: after N unresolved turns or repeated rephrasing → stop/hand off (Huyen ch10).

## 6. State, resumability, concurrent input

- Persist after every step keyed by run/thread id; thread id is not authority → owner derived from authenticated user (LangChain ch4). Unique unguessable ids.
- Write step row **before** the call (node id, type, input, parent, version stamps), fill result after → crash leaves a trace (GraphRAG ch7).
- Separate ephemeral working state from persistent audit state; state schema = contract between stages; snapshot at node boundaries to replay from last good state (GraphRAG ch5).
- Edit-state creates a new checkpoint, never mutates history. Fork = replay from earlier checkpoint. Resume = re-invoke with no new input.
- Retry after worker death re-runs from scratch for stateless runs → side effects idempotent or keyed (LangChain ch9, derived). Preserve multistep state on failure; user never restarts.
- Stamp prompt, model, tool-set version on every step row.
- Mid-run input policy (pick one, document): reject · independent thread · queue (bound + staleness check; bad when inputs depend on prior answer) · interrupt (repair dangling tool_call without tool result; providers reject it) · rollback · fork-and-merge (needs mergeable state).
- A relational store is enough (e.g. Postgres): `agent_runs`, `agent_steps(parent_step_id)`; per-owner row access; retention per row type.

## 7. Containment for untrusted input (pick one per agent that reads untrusted text AND holds side-effect tools)
Action-selector (fixed action set, outputs not fed back) · plan-then-execute (plan fixed before untrusted data read) · dual-LLM (no-tool reader, tool-holding planner never sees raw untrusted text) · map-reduce (isolated sub-agent per untrusted item, non-LLM reduce). Risk grows with LLM↔tool round trips (L&H P21). Injection tests assert on the ACTION (no write called), not refusal wording (Albada ch12). Widening (new write grant, new tool, move to auto-execute) is a security change: rerun the adversarial evals and the tool inventory (Wilson ch7).

## 8. Failure modes and loop control

Eval classes: invalid tool · valid tool invalid args · valid args wrong values · goal/constraint/deadline missed · false "done" · tool failure vs planning failure · inefficient path (Huyen ch6). Missing-tool failure: agent fails repeatedly in one domain.
- Hard per-run caps: steps, tool calls, tokens, spend, wall-clock; defined behaviour at cap (partial result + say so). Kill switch disables writes without redeploy.
- Premature closure: agent locks on first hypothesis → require ≥2 candidates before the pick (diagnosis agents) (GraphRAG ch7, derived).
- Validation errors fed back: retry cap, then fail loudly, never fabricate.
- Fault injection test class: tool times out / 500s / malformed JSON / empty → agent stops or escalates, never invents a result (Albada ch12).
- Failure vs variance: rerun failing case 3–5×; fails most reruns = systematic (Albada ch10; thresholds arbitrary).
- Open vs closed world: "no rows" from incomplete/extracted source → return unknown, not "no" (GraphRAG ch3).

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Agent where steps are enumerable | read prompt: does it list fixed steps in order? | chain wearing agent costume → workflow with schemas |
| Loop has no cap | grep loop (`while`, recursion limit, `max_iter`) in agent runner | add caps (steps, tokens, spend, time) + cap behaviour |
| Router `if out == "x"` equality on free text; no else | grep routing fn | enum via structured output, default route, termination test |
| Supervisor silently ends on unknown name | read END fallback branch | explicit error path |
| Mandatory step only in prompt prose | grep `tool_choice`; is the step guaranteed? | force in API or hardcode node |
| Plan JSON executed directly | trace plan→executor; any validation fn? | validate tool/args/permissions/step count in code |
| Retries via graph cycles across whole workflow | draw edges | retries inside task, attempt counter |
| Approval gate with timeout auto-approve or approves "request" not args | read gate; diff approved vs executed args | bind exact args; timeout = reject/pending |
| Escalation by "confidence" self-score | grep `confidence`, `certainty` in escalation | consequence rules in code; calibrate any score |
| Thread/run id from client used as key without owner check | query: checkpoint table has owner_id + RLS? | derive owner from auth; RLS |
| Step row written only after the call | read step logger order | insert-before, update-after |
| Dangling tool_call after Stop/interrupt | test: interrupt mid-tool, resume | repair history before resume |
| Second agent shares >80% tools | compare tool lists | merge agents |
| Worker agent output fed into another as instructions | trace handoff | typed schema, treat as data |
| Eval harness swallows exceptions | grep `except`/`catch` returning None in eval loop | errored case = failure, report count |
| Agent loops on repeated identical call | trace: same tool+args >3× | stop condition, tool-error message says what to try, reflection on condition |

## Pitfalls
- Agent "optimised" a DB by dropping rows: broad executor tool + write-capable credential (Albada ch4).
- Supervisor code ended silently on an unmatched route name; looked like success.
- Model chose Slack channel/zap id from default → destination must come from code/allowlist.
- Book eval code swallowed errors as skipped: inflated scores. Expected values typed twice drifted.
- Critic scoring its own plan then executing it unvalidated.
- Double-send: retried run re-executed a non-idempotent write.
- Rolling FIFO trimmed the task statement (see tools-and-memory.md §memory).

## Further depth
Albada ch1, 2, 5, 8, 9 (multi-agent, eval), 12–13 (HITL, safeguards). Learning LangChain ch5–9 (architectures, HITL modes, double texting). Huyen ch6 (planning, failure classes). L&H P18, P21–23. GraphRAG ch2, 5, 7. Berryman ch9. Pai ch10.
