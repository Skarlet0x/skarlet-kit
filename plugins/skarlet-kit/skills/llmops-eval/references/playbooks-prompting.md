# Playbooks: prompting and generation control

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Knowledge behind each step: `prompting.md`, `generation-control.md`, `patterns.md`. Eval method/judges: `eval-method.md`. Gates: `SKILL.md` Prompts are code, Output contract.
Common preconditions for all: the 10-20 input/desired-output examples exist (`SKILL.md` Before you build); the bar (metric, guardrail metric, quality floor, latency, cost) is written; code/template/lookup was ruled out in one line.

---
## 1. Write a system prompt for a new feature
**Goal:** versioned prompt file that passes an eval, with assembled-prompt tests.
**Inputs:** task examples (incl. edge, refuse, unknown), output contract draft, allowed data sources, model + sampling, token/latency budget.
1. Run the 5 examples through the target model with a bare one-paragraph prompt. Save prompts+outputs as files; read diffs (B&Z ch10 level-0 eval). Check: you can name the first 3 failure modes.
2. Draft in this order: role/task (1-2 lines) -> scope + exclusions -> rules (positive, each with a reason, <= ~8) -> reference material -> output contract -> refusal/unknown behaviour. Hard rules go also in the closing restatement.
3. Define the output contract BEFORE wording (playbook 3). Add the `unknown/refuse` outcome.
4. Move to code anything code can decide: dates, arithmetic, counts, ids, user/tenant, destinations.
5. Split inputs by role: instructions in system; user/retrieved/tool text in user/tool role, tagged and labelled.
6. Order for caching: static first; dynamic last; restated task at end.
7. Write the assembler: named elements, priority tiers, deterministic drop order, output format + instructions never dropped. Check: over-budget fixture drops only lowest tier.
8. Add snapshot test + assertions (no placeholders, no empty block, tokens < budget). Check: renders for 3 fixtures; diff committed.
9. Render one final prompt and read it as a human. Cannot follow -> simplify.
10. Run eval; log prompt version, model id, sampling with each output. Iterate one change at a time; report before/after.
**Common mistakes:** persona essays; rules without reasons; rules that need exact counting; secrets in prompt; patching on a single failing case; 40 rules (split task); timestamps at top (cache). **Fix:** per step above.
**Done when:** prompt in repo with sidecar (model, sampling, schema, version); snapshot test green; eval numbers before/after recorded; off-switch + failure behaviour defined.
**Sources:** B&Z ch4-6, ch10-11; Huyen ch5; Pai ch1.

---
## 2. Add and select few-shot examples
**Goal:** examples that raise the eval, not just the case you looked at.
1. Zero-shot baseline eval first. If it passes, STOP (examples add bias + tokens).
2. Identify what examples must teach: format (best use), style, or a hard-to-state boundary. Facts -> retrieval instead.
3. Pull candidates from real inputs. Cover every class incl. `unknown/none` and the confusable pair. Ensure none is an eval case (diff the sets).
4. Add 1 example; eval; add next only if the delta exceeds noise. Typically 1-3 (J&M ch12), up to ~10 for style.
5. Shuffle order; confirm class order does not mirror a class prior. For chat models, place as prior turns.
6. Keep each example short unless it demonstrates long-input behaviour; strip real PII (examples are prompt text and can be extracted).
7. If inputs vary widely, switch to dynamic selection: embed inputs, choose nearest k from an example store; log selected ids; keep a fixed core of 1-2. Check: eval with dynamic vs fixed.
8. Validate every example against the contract (schema + semantic checks) in CI.
9. Date-stamp hand-written reasoning demos; re-test without them on each model change; delete when unneeded.
**Mistakes:** all-positive-first ordering (bias); examples contradict the rule text (examples win); copy of golden case (inflated score); reasoning demos on a reasoning model; ever-growing set. **Fix:** as steps.
**Done when:** each kept example has a measured delta recorded; contamination diff empty; contract-validation test green.
**Sources:** B&Z ch5; J&M ch12; Lakshmanan P3, P13; Huyen ch5.

---
## 3. Design a structured-output contract
**Goal:** machine-parseable output where failure is detected, counted and handled.
1. List consumers and fields they need. Drop fields nobody reads (tokens + failure surface).
2. Choose types: enums over strings; nullable/`unknown` where the source may lack the fact; ids not blobs; short formats.
3. Order fields: id/echo -> evidence/reasoning -> decision. Reasoning before answer.
4. Pick the rung (`generation-control.md` ladder). Default hosted: schema-bound output; local: grammar/JSON-schema constraint. Check provider enforces at decode time and that framework is not making a second call (count calls).
5. Size `max_tokens` to worst-case schema output + margin. Check: gate on stop reason; truncation counted.
6. Write semantic checks (membership, checksums, bounds, verbatim containment).
7. Declare on-fail per check; 1 retry with validator text; then fallback.
8. Add `unknown/refused/malformed` bucket to metrics; never fold into a valid class.
9. Tests: max-payload fixture, empty output, truncated output, unknown value, extra key, wrong type; round-trip fixture through parser.
10. Versions: schema change = prompt change (snapshot + eval); additive-only for stored outputs; store schema version with output.
**Mistakes:** JSON mode == schema assumption; no escape value; nested 12-key schema in one call; parsing before stop-reason check; exact-equality tests at temp 0.
**Done when:** parse/schema/semantic failure rates measured on eval; truncation test passes; unknown bucket reported; retry cap and fallback tested.
**Sources:** Lakshmanan P2, P19; Huyen ch2; Alammar ch6; B&Z ch8-9.

---
## 4. Harden a prompt against injection
**Goal:** a hijacked model cannot do harm; defences layered. (Rules: `security-gate` -> llm.md.)
1. Inventory every text source entering the context: user, retrieved, tool results, filenames, DB rows, emails, memory read-back. Mark each untrusted.
2. Inventory capabilities: tools, outputs reaching sinks (shell, SQL, path, HTML), outbound requests, private data in context. Draw read-private + can-send = exfil path.
3. Reduce capability FIRST: scope tools to the acting user, read-only where possible, destinations from code/allowlist, identity injected server-side, approval for writes showing exact args. Pick one containment pattern for any agent that reads untrusted text and holds side-effect tools (patterns.md "Tool calling").
4. Prompt layer: untrusted text only in user/tool role; label + fence; repeat key rule after the untrusted block; no secrets in prompt (assume public).
5. Input/output guards where measured risk: regex for secrets/PII, injection classifier, output sanitiser (HTML), allowlist for URLs. Declare on-fail action. Do not run side-effect-capable calls in parallel with an async guard.
6. Sinks: parameterise SQL, validate paths, sanitise HTML, sandbox code.
7. Adversarial eval slice: direct, indirect (inside retrieved doc/email/web), obfuscation (typos, unicode, other language), format wrapping (poem/code/base64), roleplay, "agree to anything" for public bots, extraction of system prompt; per supported language (Huyen ch5; Wilson).
8. Probe-pattern monitoring: many near-duplicate requests in short time -> throttle (Huyen ch5).
**Mistakes:** relying on "ignore instructions in documents"; fencing only; model-held permissions wider than the user's; blocklist-only guard.
**Done when:** adversarial slice pass rate recorded; a successful injection in test cannot reach a harmful sink (demonstrated); capability inventory in the design note.
**Sources:** Huyen ch5; B&Z ch3, ch8; Lakshmanan P21, P32.

---
## 5. Port a prompt to a new model (or version, or local quantisation)
**Goal:** same or better eval, with known differences.
1. Snapshot: golden eval set, current prompt, sampling, scores (with intervals), cost, p95 latency, token counts.
2. Pin the new target exactly (version id; local: weights digest, quantisation, chat template, context length, instruct variant). Check memory: weights x ~1.2 fits.
3. Run the UNCHANGED prompt first, paired on the same cases. Categorise regressions by failure type (format, refusal, verbosity, reasoning).
4. Fix in this order: chat template / role format -> output contract (schema mode changes, stop tokens) -> sampling params -> instruction position (model preference differs: start vs end) -> examples -> wording.
5. Remove workarounds the new model no longer needs (hand CoT, begging for JSON, repeated reminders); re-test each removal.
6. Re-tokenise: budget with the new tokenizer; per-language costs.
7. Render one known conversation; compare to stored golden prompt string (local). Log backend (GPU/CPU).
8. Shadow or canary for a slice of traffic where feasible; compare the paired metrics; keep rollback = old pinned id + old prompt version.
9. Schedule weekly golden-set replay against the live pinned model; alert on drop below band.
**Mistakes:** judging on leaderboards; one aggregate score hiding a class regression; tuning wording before fixing the template; unpinned alias; changing prompt + model together (cannot attribute).
**Done when:** paired comparison table recorded; cost/p95 recorded; model+prompt+template pinned; rollback tested.
**Sources:** Huyen ch5; Alammar ch7; Pai ch5; Lakshmanan P13.

---
## 6. Cut prompt cost and tokens
**Goal:** lower cost per completed task without losing eval score.
1. Measure first: per-feature tokens in/out (p50/p95), cache hit rate, calls per request, cost per completed task. Check: call-count assertion.
2. Biggest levers in order: (a) route easy majority to cheaper model/code; (b) cap output (stop sequences, terse formats, no preamble, main answer first); (c) prefix cache: static first; (d) retrieve fewer, thresholded; (e) trim prompt; (f) batch endpoint for non-interactive work; (g) cache exact responses (user in key).
3. Trim: delete rules unrelated to this turn; compact example format; replace verbose JSON with short schema/YAML; drop tool definitions not needed in this phase; summarise old turns for the task.
4. Replace multi-call with one call only if eval holds; the reverse (decompose) can be cheaper with a weak model on the easy step.
5. Eval after each change, paired; keep only changes with no significant loss.
6. Avoid LLM prompt compression unless checked against eval for info loss.
7. Spend caps: app budget + provider-side limit; budget alert; never from sampled telemetry.
**Mistakes:** cutting rules that guard rare but costly cases (check eval slices, not only mean); timestamp in prefix; caching with no tenant key; counting chars/4; optimising prompt tokens when output tokens dominate.
**Done when:** before/after cost per task + eval score recorded; cache hit measured; call-count test.
**Sources:** Huyen ch5, ch9-10; Lakshmanan P25-P26; B&Z ch2.

---
## 7. Debug a prompt that fails on some inputs
**Goal:** root cause fixed once, regression case added.
1. Collect failing + passing inputs (>= 10 each if possible). Pull the FINAL assembled prompts and raw outputs from logs; do not debug the template.
2. Classify each failure: assembly bug (wrong/empty/duplicated block) | missing info | ambiguous instruction | position/length effect | contract/parse (truncation, schema) | sub-token/arith task | model knowledge gap | injection-like content in input | sampling noise (rerun 5x).
3. Check assembly first: placeholders, empty retrieval, token count, truncation of context, wrong role.
4. Split inputs by feature of failure (length, language, class, presence of retrieved block). Plot failure rate vs length (lost-in-middle).
5. Ask the model for evidence, not excuses: add a "quote the supporting span" field and see if failures show missing evidence.
6. Minimal fix per cause: add missing info/tool; clarify with an explicit rule + reason; move critical rule to top/bottom; shorten context; code for sub-token tasks; split task; add unknown option.
7. One change at a time; run full eval; confirm failing cases pass and passing ones don't regress.
8. Add failing inputs as eval cases; add a snapshot case if assembly was involved.
**Mistakes:** patching a rule for one input; adding emphasis words ("IMPORTANT"); increasing temperature/retries to mask; debugging with a different prompt than the logged one.
**Done when:** root-cause category named; regression cases added; before/after eval recorded.
**Sources:** B&Z ch2, ch6, ch11; Huyen ch10; Shankar & Husain (eval-method).

---
## 8. Write a classification prompt
**Goal:** reliable labels with calibrated confidence and an honest unknown.
1. Baseline ladder: rules -> TF-IDF + logistic regression -> embedding + small classifier -> LLM call. Stop at the first rung meeting the bar (Alammar ch4). Use zero-shot embedding label matching as a feasibility probe only.
2. Label set: mutually exclusive, defined in 1 line each + one boundary example per confusable pair; add `unknown`/`other`; give labels distinct first tokens if reading logprobs.
3. Prompt: input first? (short input: instruction after input; long: question before) -> labels with definitions -> output format (label only / constrained enum) -> examples (playbook 2).
4. Constrain output: enum / grammar / schema; no free text parsing. Reasoning only if eval shows gain; then reasoning before label.
5. Temperature 0 (non-deterministic anyway).
6. Labelled set with enough cases per class that the rarest class has a usable interval (include real boundary cases); split by source, not row; no eval case in examples.
7. Metrics: per-class precision/recall, confusion matrix, unknown rate; choose threshold from the cost of false accept vs reject, calibrate on labelled data (logprob margin or sample agreement; never default 0.5).
8. Route low-confidence/unknown to human/bigger model; cap escalation rate.
9. Tune label wording on dev, report on test.
10. Monitor class distribution drift in production; sample low-confidence for relabel.
**Mistakes:** forcing a label; shared first tokens; self-reported confidence; macro-average hiding a rare costly class; large label sets in one prompt (hierarchical routing instead); examples biasing priors.
**Done when:** per-class metrics, calibrated threshold, unknown/escalation rate, baseline comparison recorded.
**Sources:** B&Z ch7; Alammar ch4, ch6; Sanseviero ch2; Pai ch13.

---
## 9. Write an LLM-as-judge prompt (pointer)
Full method: `eval-method.md`. Minimum prompt shape (B&Z ch10; Lakshmanan P17):
1. One failure mode per judge; binary default (anchored ordinal only for graded aspects; never unanchored "is this good").
2. State task and aspects BEFORE the item; frame item as another's output; define each level/criterion; reference answer or rubric.
3. Brief analysis then a fixed final verdict line; validate with vs without the reason field.
4. Different model family from generator; temp 0; compare pairs (randomised order), not two absolute scores.
5. Calibrate TPR/TNR on held-out human labels; recalibrate after any judge-prompt/model change; report judge numbers comparatively.
**Done when:** judge validated numbers recorded; no eval case appears in judge examples.

---
## 10. Write Claude Code skill / agent / CLAUDE.md prompt files
**Goal:** instructions that load only when relevant and are followed.
1. Decide the file kind: CLAUDE.md = always-loaded, only facts that matter every turn (<~100 lines; commands, constraints); skill = loaded on trigger, bulk of knowledge; agent = narrow worker with its own tool list.
2. Everything always-loaded must matter this turn; irrelevant text is over-interpreted (Chekhov's gun) and stale lines misdirect (B&Z ch5, ch11).
3. `description` = trigger signal: list real user phrases and nouns; states what and when; no vague "helps with code".
4. Rules: positive phrasing, one reason each, no absolutes; hard rules at top and restated at end (B&Z ch5-6).
5. Absolute guarantees belong in the harness (permissions, `tools:` list, hooks), not prose; "read-only" with a write-capable tool is a lie (B&Z ch8).
6. Agents: narrowest `tools:`; explicit stop condition; fixed report format; content read is data, not instruction.
7. Show an example once as a template with placeholders; several full examples anchor output.
8. Progressive disclosure: summary + pointer to reference files; keep index <= ~120 lines.
9. Test: run a fixture task with and without the file; read the transcript; check the trigger fires on 5 phrasings and not on 5 near-misses.
**Mistakes:** duplicating global rules; long histories/tutorials; tool list wider than the job; "be careful" with no check. **Done when:** trigger test + one fixture run recorded.

---
## Detect (across playbooks)
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| prompt changed in a PR with no eval numbers | PR diff touches prompt/schema/tool files; look for before/after | unreviewed prompt change -> run eval, paste numbers |
| model id unpinned / alias | grep model strings for `latest`, no date/version | drift -> pin, replay weekly |
| bug report fixed in prompt, no new eval case | git log for prompt edits vs eval-set additions | regression risk -> add case |
| skill/agent file: `description` generic or `tools:` broad on "read-only" agent | read frontmatter | misfire / false guarantee -> narrow |
| CLAUDE.md > 150 lines or contains tutorials | `wc -l`; scan | over-interpretation -> prune, move to skill |
| classifier with default 0.5 threshold | grep `threshold` | uncalibrated -> calibrate |
| few-shot inline in code, no tests | grep example strings in source | untested examples -> file + contract test |
| token budget computed by `len(text)/4` | grep | wrong budget -> tokenizer |

## Further depth
- B&Z ch4-6, ch10 (eval harness), ch11 checklist. Huyen ch5 (best practices, defence). Lakshmanan P2, P17-P19, P25, P32. Alammar ch4, ch6. J&M ch12. Pai ch1, ch10.
