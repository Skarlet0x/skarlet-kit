# Model choice: selecting, comparing, hosting, licensing, migrating

Gates: `SKILL.md` Changing models; launch checks in `ship-gate`; this file is the option space around them.

## Decision order
1. Write the bar first (product metric, guardrail metric, quality floor, latency, cost per completed task). Mark each criterion fixed vs flexible before looking at any model (Pai ch5; Huyen ch1; Nika ch6).
2. Hard constraints filter the field: licence/use restrictions, data residency/privacy, offline need, context fit, modality, languages, tool/structured-output support, retirement date.
3. Shortlist 2-4 across tiers (small / mid / frontier). Leaderboards and public benchmarks are shortlist input only (Pai ch5; Alammar ch12; Aryan ch7).
4. Run YOUR eval (golden set, production prompt, same sampling, same n-shot) on every candidate. Paired per-case comparison; report absolute pass rate vs bar, not only win rate (Huyen ch3-4).
5. Pick cheapest tier that clears the bar on every slice that matters. Record the decision (DECISIONS.md): candidates, scores, cost/task, p95 latency, licence, rollback model.
6. Wrap provider calls in ONE module so a swap is a config + eval, not a refactor (Sanseviero ch10).

## Hosted vs local
| Axis | Hosted API | Local (Ollama/llama.cpp/OpenVINO) |
|---|---|---|
| Quality ceiling | highest | bounded by RAM/VRAM; small models need retrieval almost always (Pai ch12) |
| Cost shape | per token, scales with use | fixed hardware; cheap only at sustained volume (derived) |
| Privacy/offline | data leaves; check retention terms | stays on device; works offline |
| Control | sampling knobs only; logprobs often absent | logits, grammars, adapters, exact pin |
| Drift | provider changes behind same id; retirement | frozen until you update; you own template/runtime drift |
| Ops burden | keys, quotas, outages | model files, runtime versions, hardware variance, thermals |
- Main legitimate reasons to go local: privacy, offline, logit access, adapter use, fixed cost at volume. "Cheaper" is rarely true for a solo app (Pai ch5; derived).
- Start hosted to learn whether an LLM solves the task at all; move local only when a named constraint demands (Aryan ch9).
- Hybrid default: local small model for private/offline/cheap-classify slice, hosted for hard slice, routed by code (see inference-cost-latency.md).
- Same open model served by different providers can score differently (quantization, serving tweaks). Provider swap with "same" model = re-run eval (Huyen ch9).

## Selection criteria that actually discriminate
- Task pass rate per slice (language, length, doc type, tool-use turn, refusal cases). Averages hide a failing slice.
- Cost per completed task, not per-token price or tokens/s: tokenizers differ, so same text costs different token counts per model and per language (Huyen ch9; Pai ch3).
- Output-token behaviour: verbosity multiplies output cost and latency; reasoning-style models bill hidden thinking tokens. Measure total tokens per task.
- Structured-output reliability: schema-valid rate with your schema, truncation rate at your cap, unknown/refusal rate.
- Tool-calling accuracy with your tool set (selection, argument validity). Re-ablate tools per model.
- Long context: test at your real length with realistic distractors; advertised window overstates usable window (Huyen ch5; Pai ch5). Needle tests with unrelated filler overstate quality (Pai ch12).
- Latency: TTFT vs input length, TPOT, p95, at your concurrency; hidden planning steps lengthen user-visible TTFT.
- Safety behaviour: violation rate AND false-refusal rate on your adversarial + benign sets.
- Language fit: test each language you serve natively; benchmarks skew English (Alammar ch12; Sanseviero ch6).
- Retirement date, deprecation policy, regional availability, rate limits, batch endpoint availability.

## Benchmarks and leaderboards
- Known failure modes: contamination (answers public, may be memorised), harness variance (same benchmark scored three ways crowns different winners; Pai ch5), human-preference arenas biased to length and authoritative tone, single-turn/English skew.
- Use: pick benchmarks testing the capability you need (not the task name), to cut the field. Never to decide.
- Compare models only with identical prompt technique and n-shot; vendor tables mixing CoT@k with 5-shot are not comparable (Huyen ch1).
- Do not switch models because a new leader appeared. Switch on: own-eval win, hard constraint, price/latency need, deprecation (Pai ch5).
- Eval with the prompt you will ship; bare-prompt evals underestimate CoT-capable models (Pai ch5).

## Licences and provenance
- "Open weights" is not "open source" (weights without data/training code). Check: commercial use, use-restriction clauses (acceptable-use lists), user-count thresholds, attribution, output-use restrictions (some forbid training other models on outputs), gated repo/terms accepted per account (Pai ch5; Sanseviero ch1, 5, 6).
- Dataset licence is separate (a non-commercial dataset taints a fine-tune). Training-data disclosure (y/n) matters for commercial and for legal exposure (derived).
- Hosted-provider terms: outputs used to train/distil a competing model may be prohibited; check before generating synthetic training data (Pai ch6; Huyen ch8).
- Preference order for commercial local use: permissive (Apache/MIT) > custom with clear terms > research/non-commercial (do not ship).
- Model inventory row (links to security-gate llm.md): id, revision SHA (Hub) or digest (Ollama/GGUF), quantization, licence + use restrictions, output-use restriction y/n, gated/terms accepted, base model for any adapter, training data disclosed y/n, owner, retirement date, rollback target.
- Hub `revision=` pin is a commit SHA, not a tag; unpinned loaders re-download when the remote changes (Sanseviero ch1).

## Migration (new model version or new provider)
- A model swap, provider fallback, tool rename and schema change are all prompt changes: full eval old vs new (Huyen ch4, ch9, ch10; Aryan ch7).
- Triggers: deprecation notice, price/latency need, eval win, licence change. Not triggers: leaderboard news.
- Sequence: inventory what depends on the model id -> freeze golden set (+ add cases from recent failures) -> run candidate with OLD prompt and with minimal-adapted prompt -> diff by slice -> inspect every regression by hand -> remove workarounds the new model does not need (CoT/few-shot/safety scaffolding; Lakshmanan P13; Aryan ch7) -> cost/latency/token deltas -> shadow replay -> cohort rollout -> keep old model pinned until retirement margin.
- Shadow for a solo dev = replay logged inputs through challenger, score on eval; no user feedback exists for shadow outputs (Aryan ch9; derived).
- Re-check: stop reasons/truncation rate, output length shift, refusal rate, JSON validity, tool-call args, tone (flattery/agreeableness shifts on provider updates), tokenizer cost shift, rate limits, parallel tool-call behaviour.
- Pin explicit dated id, never alias like "latest". Record retirement date beside pin; calendar alert 30-60 days before.
- Provider drift behind same id: if metrics shift and you changed nothing, replay golden set first (weekly scheduled replay; see llm-release-and-ops.md).
- Fallback provider/model = a different model: it needs its own eval and prompt variant; must not share a failure domain (account, key, network) with primary.

## Archetypes
| Use case | Default | First upgrade |
|---|---|---|
| Classification/routing/extraction with labelled set | embedding + logistic regression or small tuned encoder; LLM zero-shot as baseline | LLM few-shot only on the slice classifier fails |
| Chat/Q&A over own docs | mid-tier hosted + retrieval + citations | local small model if privacy forces; add reranker before bigger model |
| Agent/tool loop | strongest affordable tier for planner; cheaper tier for sub-steps | cascade only after eval shows cheap tier holds |
| Offline/private desktop assistant | local 7-8B-class instruct, quantized, + retrieval + grammar-constrained output | hosted fallback behind explicit user consent |
| Voice/real-time | smallest model clearing the bar; stream; low TTFT beats quality headroom | speculative/local on-device for first token (derived) |
| Bulk batch (reindex, summarise, eval runs) | batch endpoint, cheaper tier | local overnight |

## Pitfalls
- Picking by price per token; the verbose model costs more per task.
- Eval on a bare prompt, ship a tuned prompt (or vice versa).
- Comparing one run each at n~50 on unpaired differences of 1-3 points: noise. Measure A/A flip rate first (Aryan ch3).
- Judge from the same model family as the candidate (self-preference). Different family or human-calibrated.
- Migration done on average score; the failing slice was "French invoices".
- Alias id auto-upgrades; production silently changes.
- "Fallback" provider reached through same cloud account; one outage kills both.
- Licence read as "commercial: yes" without reading use restrictions.
- Local model chosen without memory check; silently offloads to CPU.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Model id is `latest`/alias/no date | grep config/env/code for model strings; compare to inventory file | auto-upgrade drift -> pin dated id, add retirement date |
| Provider SDK called from many modules | grep provider client imports/`chat.completions`/`messages.create` outside the wrapper | no swap seam -> single wrapper module |
| Model chosen with no recorded eval | DECISIONS.md / PR lacks candidate scores | decision by vibes/leaderboard -> run own eval, record |
| Prompt has CoT/"you are careful" scaffolding from older model | ablate on new model; compare pass rate | dead weight/regression -> delete if eval equal |
| Metrics shifted with no deploy | git log shows no change; golden replay fails | provider drift/retirement reroute -> replay, pin, open ticket |
| Fallback config points to same key/account | inspect fallback chain config | shared failure domain -> separate account/provider |
| No licence row for a local model | inventory missing columns | unrecorded use restrictions -> fill before shipping |
| Cost/task rose after swap, tokens/request up | compare output tokens per task old vs new | verbosity/tokenizer shift -> cap output, tighten prompt, re-evaluate tier |
| Hub load without `revision=` or with `trust_remote_code=True` | `grep -rE "from_pretrained\(|snapshot_download\(|trust_remote_code"` | moving pin/remote code execution -> pin SHA, drop flag |

## Further depth
Pai ch5 (licences, selection, leaderboards, long context); Huyen ch3-4, ch9 (selection workflow, provider variance); Sanseviero ch6 (selection factors, licences); Alammar ch12 (benchmarks, judges, Goodhart); Aryan ch7 (drift, retirement), ch9 (shadow vs A/B).
