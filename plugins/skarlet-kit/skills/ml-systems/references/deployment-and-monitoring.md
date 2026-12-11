# Deployment and monitoring (models you train yourself)

Generic monitoring/alerting mechanics live in `monitoring-alerting`; this file = what is ML-specific. Release gates: `SKILL.md` Gates.

## Package preprocessing with the model
- One saved artifact = preprocessing + model (+ threshold + label map + calibrator + schema + versions). Serving calls one `predict`. Scaler constants, vocab or category lists copied into app code drift from training, so keep them in the artifact. (Géron ch13, ch19)
- Alternatives when the app can't load the artifact: export model to a portable format and generate preprocessing from the same spec; or train on **features logged at serving time** (best skew defence). Re-implementation = two implementations that will diverge.
- Artifact metadata: model id, dataset id/hash, code commit, preprocessing version, seed, library versions, eval numbers + slice table, threshold, intended-use/limits (model card style). (Ameisen ch8, ch10)
- Loading a pickle/joblib file runs code, so load only artifacts you produced or can verify (hash/sign); use a safe format for anything untrusted. (derived)
- Quantised/compressed model: re-run the eval; ≥4-bit rule of thumb, below that prefer a smaller model. (Géron ch19; Alammar ch7)
- Pin embedding model/tokenizer/feature-extractor revision with the classifier; mismatch = silent garbage. (Sanseviero ch1-2)

## Serving options

| Option | Best for | Cost | Risk |
|---|---|---|---|
| Batch scoring (cron/job) | daily scores, reports, no latency need | cheap | stale; precompute keys |
| Request/response service | interactive | latency budget | availability coupling |
| In-process library in app | desktop/mobile, small model, privacy/offline | none | update cadence; artifact tamper |
| Hybrid: batch common + live rare | expensive models | complexity | cache invalidation on model change |
- Start simple; cache keyed on (input hash, model id); invalidate on model/preprocessing change. (Ameisen ch9-10)
- Latency budget measured at p95/p99 on target hardware, incl. preprocessing; set explicit timeouts.
- On-device/Capacitor/desktop: ship artifact versioned with the app; model version logged on every prediction.

## Input and output checks (control flow, not tests)
- **Tests** run on known inputs at code change; **checks** run in production on real inputs and change behaviour. Build both. (Ameisen ch10)
- Input order: required features present → types → ranges/allowed values → population check (feature far outside train range). Failure → don't run model; return error naming source or fall back to heuristic.
- Output checks: type, range, sums to 1, "useful to user" bounds; failure → fallback.
- **Fallback ladder:** model → previous/simpler model → heuristic → explicit "can't tell". Validate the fallback too. Simple model errors often uncorrelated with the new one's. (Ameisen ch10)
- Model/feature store unavailable → defined behaviour, do not hang.
- Low confidence → abstain/route to human; user corrections captured as labels. (Vajjala ch4; Ameisen ch2)
- Rate-limit endpoints that leak model behaviour (probing). (Ameisen ch8)

## Release procedure
1. Offline: new vs previous model on the same updated test set + per-slice table; **no important slice regresses**, else investigate (Ameisen ch8; Géron ch2).
2. **Shadow mode:** new model scores live traffic, outputs logged not acted on; compare to old and to labels when they arrive. (Ameisen ch11; not in Géron)
3. Canary: small user share on a pinned version (Géron ch19), guardrail metrics watched, A/B size and duration fixed beforehand, no peeking, check segments. (Ameisen ch11)
4. Promote; keep previous artifact + dataset for **fast rollback without retraining**.
- Gate that suppresses/routes items: pass a small random sample un-actioned and label it, or precision/recall is unmeasurable. Skip only where unacceptable. (Ameisen ch10-11)

## Logging for attribution
- Per prediction: model id, dataset id, preprocessing version, input features (or hash + stored copy), score, decision, threshold, user override/correction, timestamp, request id. Keep secrets and unneeded PII out of it. (Ameisen ch8, ch10)
- That log is also the **event-time snapshot** table to train on next time; it fixes live-table leakage. (Ameisen ch5; derived)
- On Postgres (e.g. Supabase): append-only `predictions` table owned by the writing app; ML reads that, never another app's mutable rows. *(derived)*

## Monitoring (ML-specific)
- **Training-serving skew has three causes:** different code paths (share code / log serving features), data changed (monitor inputs, scheduled retrain), feedback loop (model shapes its own future data; instrument + random exploration/bypass sample).
- Per feature: null/default rate, mean/SD or quantiles, new categories, out-of-range share vs training reference (PSI/KS style comparison) — alert on a quiet feature that went null. (Géron ch2; Ameisen ch11)
- Prediction distribution + decision rate shift = incident before labels exist.
- Quality when labels arrive: same slices as eval; label delay documented; sample human-rated outputs where labels never arrive. (Géron ch2)
- Staleness: model age and training-data age with alert threshold.
- Numerical: NaN/inf at train or serve fails loudly.
- Product metrics + guardrails, not model metric alone.

## Retraining
- Trigger on a deliberately chosen schedule, a drift alert, or a quality drop, so every retrain has a stated reason.
- Automated loop: build dataset snapshot → train with same pipeline script → evaluate vs previous on updated test set → deploy only if not worse (+ slice gate) else alert human. Keep every model and dataset version so any model can be evaluated on any dataset. (Géron ch2, App B)
- Test set growth: stable assignment; add recent data to test but keep a frozen historical test for trend.
- Feedback-loop contamination: exclude or weight rows influenced by the model; keep random-bypass data.
- Re-fit calibrator and threshold after each retrain; recheck prevalence.

## Reproducibility
- Run from a versioned script/config; same data + code + seed ⇒ same model (test with a tiny fixture; note GPU nondeterminism). Dataset versioned (hash/DVC-style/object storage), large artifacts retrievable with eval numbers. (Géron App B; Ameisen ch10)
- Environment pinned via lockfile; record library versions in artifact.

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| Scaler/vocab/category constants in app/serving code | grep numeric arrays, `mean`, `std`, hard-coded vocab; diff train vs serve preprocessing | duplicate preprocessing → saved pipeline |
| `pickle.load`/`joblib.load`/`torch.load` on downloaded or user-supplied path | grep loads; trace path origin | code execution → trusted-source + hash |
| Prediction log lacks model id/preprocessing version | read logging call | no attribution → add fields |
| No model id on rollback path; only latest artifact stored | list artifacts/registry | can't rollback → retain previous + dataset |
| Serving does not validate inputs; model runs on null/out-of-range | send malformed payload test | silent garbage → input checks + fallback |
| Training query uses current-state tables | read feature SQL | future leak → event-time log |
| New model promoted on aggregate metric only | release script/PR | slice regression risk → slice gate |
| Threshold/calibrator not in artifact | inspect saved bundle | drift between code and model → bundle |
| Embedding/tokenizer unpinned (`latest`, no revision) | grep model loads | silent upstream change → pin |
| Retrain cron with no comparison vs previous | read pipeline | silent regression → compare-then-deploy |
| Blocking/suppressing action with no bypass sample | read decision code | unmeasurable recall → random pass-through |
| No alert on feature null rate/prediction mix | monitoring config | silent decay → add |
| Notebook is the only training path | find script | not reproducible → script |
| Random split reseeded each retrain | grep seed/split | test contamination → persisted ids |

## Further depth
Géron ch2 (launch), ch13, ch19; Ameisen ch8-11; Sanseviero ch1-2, ch6 (pinning, templates); Bruce ch4 (extrapolation).
