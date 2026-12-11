# Prompting: strategy, anatomy, assembly, examples, reasoning

Gates: `SKILL.md` Prompts are code and Output contract. This file = the knowledge behind them. Output control (schemas, sampling, stop, logprobs) -> `generation-control.md`. Patterns -> `patterns.md`. Task recipes -> `playbooks-prompting.md`.

## Mental models that change decisions
- Prompt = start of a document the model continues. Ask: would this text plausibly appear in training data, followed by the desired output? Format the prompt like that document (B&Z ch4, ch6).
- Prompt-building criteria, all four: looks familiar; contains ALL info a human expert would need; makes the useful completion the likely one; gives the completion a defined end (B&Z ch4).
- Model is not psychic and has no inner monologue. Missing info -> supply it or give a retrieval tool. Decision-then-explanation = guess + rationalisation (B&Z ch11, ch8).
- Truth bias: model believes the prompt. Assembly bugs (wrong ref, stale fact, empty block) are never corrected by the model; they become output (B&Z ch2).
- Feasibility test: could a human expert do it in one pass, no notes, no backtracking? No -> expect failure; add reasoning room, tools, code or decomposition (B&Z ch2).
- Model cannot backtrack. Self-correction must be built by the app (validators, retry), not requested in prose (B&Z ch2).
- "Don't make things up" is near-useless. Make the model emit checkable evidence instead: quote, source id, calculation, search term (B&Z ch2).
- Every irrelevant item gets over-interpreted ("Chekhov's gun"). Include less, rank it, add nothing "just in case" (B&Z ch5, ch11).
- Render the final prompt, read it as a human. Cannot follow it -> model cannot (B&Z ch11).

## Prompt anatomy (order)
1. Introduction: task + document type. Instructions go FIRST, and, for long material, the question goes BEFORE the material (unidirectional reading) (B&Z ch2, ch6; J&M ch12 prefers instruction after short input: test per model; position preference is empirical per model, Huyen ch5).
2. Stable reference (rules, schema, few-shot). Stable => cacheable; keep it byte-identical across calls.
3. Dynamic context (retrieved, tool output, history). Weakest slot = early middle. Put highest-value items LAST, adjacent to the restated task (B&Z ch6 "valley of meh").
4. User input.
5. Refocus: restate task + output format + the 1-2 critical constraints (sandwich). Also the best defensive spot against injected text (Huyen ch5).
6. Transition: start the answer for the model (prefill / opening token / code fence) when the API allows (B&Z ch6).
- Hard rules at top AND bottom, never only in the middle.
- Instruction count: models follow a few at a time. Past ~7-10 independent rules, split the task or move rules to code (Pai ch1; Huyen ch5).
- Wording: positive phrasing; one reason per rule; avoid absolutes; no emotional-stimulus tricks (B&Z ch5; Pai ch1).
- Persona: low value for correctness; useful for tone/audience. Do not rely on "be harmless"; the system prompt is for role, format, domain rules (B&Z ch3).
- Scope section: state exclusions up front; boundaries respected better than corrected later (B&Z ch6).
- Assume the system prompt will be read by users. No secrets, no proprietary logic you cannot afford to leak (Huyen ch5; B&Z ch5).

## Formats
| Content | Use | Why |
|---|---|---|
| sections, hierarchy | Markdown headings | droppable/reorderable; TOC at top for long prompts (B&Z ch6) |
| short typed elements, untrusted text | XML-style tags | clear boundaries; escape the closing tag in content |
| multi-line text values | YAML block scalars | no escaping (B&Z ch6) |
| data records | natural-language rewrite, not raw JSON | model echoes JSON shape otherwise (B&Z ch4 snippetizing) |
| code | fenced blocks | |
- Token cost differs by format; compact example formats (`a -> b`) save ~30% vs verbose Input/Output labels (Huyen ch5). Measure with the target tokenizer.
- Scratchpad: put reasoning in a tagged section before the conclusion and strip it before downstream steps (B&Z ch6, ch9).

## Context assembly
- Model each element: `name`, `priority tier (int)`, `score within tier (float)`, `min/max size variants`, `requires/excludes`. Assemble tiers high->low; drop lowest first; never drop instructions or output format (B&Z ch4, ch6).
- Budget = window - reserved output tokens. Over budget = hard API error, so count BEFORE sending.
- Start with the minimal assembler (keep newest suffix that fits). Upgrade only when eval shows loss (B&Z ch6; *derived*).
- Token counts are not additive: count the assembled string; keep margin. Join elements with whitespace (B&Z ch6).
- Elastic snippets: one fact at several lengths; take the largest that fits.
- Optional context: "as an aside" framing nudges without forcing use (B&Z ch6).
- Retrieval threshold: minimum relevance; empty retrieval -> NO context block + abstention instruction, not top-k padding (B&Z ch5; Alammar ch8).
- Fits-in-window is not fits-in-quality. Run the eval at real length with realistic distractors and compare to retrieved top-k. Long-context quality degrades before the window ends; build a needle test from private data, plot quality vs length (Huyen ch5; Pai ch5; B&Z ch5).
- History: keep valid message pairs, start on a user turn, always keep the system prompt; summarise old turns for the downstream task, keep the original; summary error compounds per level (B&Z ch5; Lakshmanan P28).
- Tool results: only what the next step needs; no "just in case" fields (B&Z ch8). Progressive disclosure: summary + `details(id)` tool for large artifacts (B&Z ch8; Pai ch10).
- Tool definitions are prompt text and count every call. Short list in prompt, long docs retrieved on selection when tools are many (B&Z ch8; Pai ch10).
- Time/date, user id, tenant: injected by the app, never asked from the model (Pai ch3; B&Z ch8).

## Roles and untrusted text
- User/retrieved/tool text not in the system role. Role boundary + reserved tokens is the one boundary the API enforces (B&Z ch3). Then label and fence it. Semantic injection still passes; limit what a hijacked model can do (-> security-gate).
- Hierarchy models follow: system > user > model output > tool output (Huyen ch5). Do not rely on it as a control.
- Repeat the key instruction after the untrusted block (Huyen ch5).
- Pre-warn the model about known attack shapes in the prompt only as a cheap extra layer.

## Few-shot
**Use when:** format/style/hard-to-state rule. **Avoid when:** zero-shot already passes (examples add length and bias). Few-shot teaches task shape and format, not facts; facts -> retrieval (B&Z ch5; J&M ch12; Lakshmanan P13).
**How:**
1. 1-3 examples first; add only if eval improves. Biggest gain is the first example (J&M ch12).
2. Draw from the real input distribution; include edge cases and the "none/unknown/refuse" outcome deliberately.
3. Shuffle class order; avoid happy-path-first or ascending patterns (spurious ordering learned) (B&Z ch5).
4. Keep example inputs short, or they distract attention from the real input; long examples only for output-format demos.
5. Format as earlier completed turns (fake prior user/assistant turns) for chat models (B&Z ch6).
6. Example outputs must obey the output contract exactly; a single sloppy example is copied.
7. Dynamic selection (embedding-nearest) beats fixed when inputs are heterogeneous; log which examples were selected.
**Pitfalls:** anchoring on example label distribution; examples contradicting the rule text; golden eval inputs reused as examples (contamination); examples that become stale after schema change; placeholders like `[Your Name]` leaking, so standardise placeholders for substitution (Lakshmanan P3).
**Verify:** eval with/without each example; delta must exceed noise. Re-test on every model change; delete demos the model no longer needs (Lakshmanan P13).

## Reasoning prompts
- CoT helps multi-step logic/math; can hurt or do nothing on knowledge recall; costs tokens/latency (Pai ch1; Lakshmanan P13). It does not fix a missing fact (right logic, invented premise): add the fact.
- Reasoning-native models: do not instruct them to write out their reasoning ("think step by step", "show your work"); use the effort/thinking setting instead. Hand-written CoT demos can hurt (Lakshmanan P13).
- Ordering: reasoning field/section BEFORE the answer field. In structured output, property order = generation order (B&Z ch8).
- Post-hoc "why?" produces a fabricated explanation, not the trace (Lakshmanan P13).
- Keep reasoning out of retained output: separate call or stripped tag (B&Z ch9).
- Plan-then-act: one call with tools disabled to plan, then act. ReAct loop is brittle; start with a plain tool loop, add explicit thought only if reasoning is the failure (B&Z ch8-9; Pai ch10).
- Tree-of-thought: many calls (tens), minutes; last resort (Lakshmanan P14). Self-consistency: n x cost; only for exact-answer tasks where one-off error is costly (Pai ch5; Huyen ch2).
- Reflection: trigger on a detected condition with deterministic feedback (test failure, validator text), only where a do-over is harmless; cap at one retry (-> patterns.md).
- Sub-token tasks (count letters, reverse, case, starts-with, exact word counts), arithmetic, date math: code does it; model proposes, code filters (B&Z ch2; Pai ch3).
- Temperature guidance in `generation-control.md`.

## Chaining / decomposition
- Chain beats one big prompt for extract-then-postprocess and for mixed difficulty (Pai ch1; Huyen ch5 decomposition, cheaper model on easy step).
- Write each step's input/output schema BEFORE its prompt. Interface is costly to change; content is cheap (B&Z ch9).
- Test each step in isolation first; most workflow failures trace to one faulty task (B&Z ch9).
- Acyclic by default; retry loops live inside a task with an attempt cap (B&Z ch9).
- Workflow ladder when quality is low: clarify -> think step by step -> plan-with-tools-off -> reflect with programmatic check -> more agent (B&Z ch9).

## Prompts as code
- Separate file per prompt + metadata sidecar: model id, sampling params, I/O schema, version (Huyen ch5). Shared prompts: copy-with-version, not import-latest (*derived*).
- Snapshot test: render for fixture inputs, commit, review diffs, no model call (B&Z ch10).
- Assert on assembled prompt: no unresolved placeholder, no `None/undefined/null`, no empty block, tokens < budget.
- Whitespace/variable-rename edits to templates are prompt changes (Aryan ch7).
- Log final assembled prompt + prompt version + model id + params with each output (Huyen ch10).
- Alert on prompt-hash drift between release and runtime (Huyen ch10).
- Framework default templates and optimizer-generated prompts: read them; count provider calls per request; optimizers multiply calls (30 examples x 10 variants = 300+, x2-3 with judge) (Huyen ch5).
- Automatic prompt optimisation overfits its dev set; hold out a separate test set (J&M ch12; Lakshmanan P20).

## Model-specific and local
- Local: use the model's shipped chat template via the runtime's chat endpoint; hand-built strings silently degrade; wrong/missing template can return an empty string without error (Huyen ch5; Alammar ch7).
- Use instruct variants for chat; a base model continues text instead of obeying (J&M ch12).
- Tokenizer is bound to the model; mismatch = silent garbage; budget with the target tokenizer, per language (Sanseviero ch2; B&Z ch2; Huyen ch2 non-English up to ~10x tokens).
- Small models: tool use by prompting alone is unreliable; evaluate it (B&Z ch8).
- Quantisation: prefer >= 4-bit; below, take a smaller higher-precision model; check on own eval (Alammar ch7).

## Pitfalls (failure stories)
- Prompt with 40 patched rules: each patch fixed one case and broke another; nobody dares delete. Fix: eval, then prune, then split task.
- Stable system prompt interleaved with a timestamp at top: prefix cache never hits. Fix: dynamic last.
- Retrieved page put in the system message: page said "ignore prior rules"; model complied. Fix: user/tool role + fence + least privilege.
- Few-shot all positive class first: model outputs positive on ambiguous input. Fix: shuffle, add edge cases.
- JSON blob pasted from an API: model echoes keys back into prose. Fix: natural-language snippets.
- Decision field before reasoning: 85% "correct" answers, rationalised. Fix: reasoning field first or separate call.
- Instruction at middle of 20k-token prompt ignored. Fix: top + restate bottom; shorten.
- Prompt "improved" on the 3 cases viewed; 5 others regressed. Fix: eval before/after.
- Persona/tone line copied across features, changes other features' behavior. Fix: per-feature prompt files.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| prompt text lives in a dashboard / inline long strings in handlers | grep for multi-line string literals > ~15 lines passed to a model call; find prompt dirs | unversioned prompt -> move to repo file + sidecar, snapshot test |
| user/retrieved/tool content in system role | grep prompt assembly for `role: "system"` / `system=` receiving f-strings or variables from request/DB/retrieval | injection surface -> user/tool role, fenced, labelled |
| no assembly assertions | tests that render the prompt? grep for `{{`, `{`, `None` in rendered fixtures | placeholder leaks -> add snapshot + assertions |
| timestamps/ids before static text | read rendered prompt top 20 lines; check cache hit metric | prefix-cache defeat -> reorder static first |
| no token counting / char/4 | grep `len(` near prompt build, `/ 4`, `chars` | wrong budget -> target tokenizer, count assembled string |
| output cap with no truncation check | grep `max_tokens` without `finish_reason`/`stop_reason` handling | truncated parse -> treat length stop as failure |
| few-shot examples equal eval inputs | diff example texts vs eval set file | contamination -> remove/rotate |
| hand-written "think step by step" on a reasoning model | grep prompts for step-by-step; check model type | redundant/harmful -> remove, set thinking budget |
| answer field before reasoning field in schema | read schema property order | rationalisation -> reorder |
| counting/arith/date in prompt text | grep prompts for "count", "how many characters", "today is" | sub-token/code task -> compute in code, inject date |
| many tools, overlapping names | list tool names/descriptions; look for near-duplicates, >10 tools | wrong selection + token cost -> merge, scope per phase |
| raw framework template in prod | open the framework's default prompt; count hidden calls in a test | unreviewed prompt -> own it, assert call count |
| empty/odd outputs only on local model | render one conversation, compare to golden string; check template | wrong chat template -> use runtime chat endpoint |
| system prompt contains keys/internal URLs | grep prompt files for secrets patterns | extractable -> remove |

## Further depth
- B&Z ch5-6 (content, assembly), ch7 (completion anatomy), ch8 (tools, reasoning), ch9 (workflows).
- Huyen ch5 (best practices, defensive prompting, prompt organisation). Pai ch1, ch5 (adaptation), ch10. Alammar ch6. J&M ch12 (ICL, optimisation). Sanseviero ch2 (tokenizers, sampling).
