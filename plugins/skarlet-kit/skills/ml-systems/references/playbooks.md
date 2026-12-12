# Playbooks (ml-systems)

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Option space and reasons: `data-preparation.md` (DP), `modeling-and-evaluation.md` (ME), `deployment-and-monitoring.md` (DM). Gates: `SKILL.md`.
Index: P1 preprocessing · P2 splits · P3 baseline · P4 tabular classifier · P5 embedding classifier · P6 imbalance+threshold · P7 error analysis · P8 tuning · P9 wake-word/audio · P10 package+deploy · P11 monitor+retrain.

---
## P1. Data preprocessing for ML
**Goal:** a fitted, frozen, saved preprocessing pipeline + clean train/val/test data, with no leakage and a written audit trail.
**Inputs first:** raw data location (work on copies, since raw is the only way back), target + prediction moment, model family (decides scaling/encoding), deployment target (decides what must be serializable), label delay, entity/time columns, PII constraints.
**Steps**
1. (order matters) **Freeze raw.** Copy raw to `data/raw/` (immutable); all steps are scripts producing `data/interim|processed/`. Record source, date, hash.
2. **Frame.** Write target, prediction moment, error costs, baseline, min useful score (DP "Frame"). Decision: which columns exist at prediction time → drop the rest now.
3. (order matters, before any fitting) **Profile** (DP inspection): dtypes vs meaning, missing %, cardinality, ranges, sentinels, target distribution, ceilings, duplicate rate; read 30-50 random rows + 10 extreme rows. Output: data card + per-column table (meaning, unit, dtype decision, missing policy, availability-at-serving).
4. **Check separability**: per-feature class distribution; flag any near-perfect or ID-like/artifact feature (filename, source, device, timestamp, annotator). Drop or explain.
5. **Fix types/units/sentinels/labels** in a deterministic script; coerce explicitly; sentinel → null; hand-audit 50-100 labels; list violations instead of clipping. Write a schema (name, dtype, unit, range, allowed, nullable).
6. (order matters, before the split) **Dedupe** exact + near (text normalise/MinHash/embedding; audio hash + speaker/session). Decide per group: keep one, or keep as split group.
7. (order matters) **Choose split** (P2) and carve the **sealed test set now**; persist ids. Only then continue; from here, all learned steps see train rows only.
8. **Build the pipeline object** (e.g. `Pipeline`/`ColumnTransformer`; same idea in any stack), one branch per column group:
   - numeric: impute median (+ missing indicator if missing >~1-5%) → [log1p if right-skewed] → scale (only if model family needs it: linear/NN/KNN/SVM/PCA yes; trees no).
   - categorical low cardinality: impute constant "missing" → rare-level bucket (train threshold) → one-hot, unknown handled; high cardinality: frequency or out-of-fold smoothed target encoding.
   - text: TF-IDF fit on train, or frozen embedding with pinned model id (DP Text).
   - audio: resample/mono/fixed length → log-mel or pretrained embedding → train-stat normalisation (DP Audio).
   - date: parts from event time in stated tz; history aggregates as-of prediction time.
   - outliers: per DP Outliers; winsorise bounds from train quantiles inside the pipeline.
   - feature selection/PCA last, inside pipeline.
9. (order matters) **Fit on train only; cross-validate the whole pipeline**, since CV on pre-transformed features is optimistic. Call `transform`, not `fit_transform`, on val/test.
10. **Imbalance** (P6): weights/resampling in train only, inside folds; keep natural prevalence in val/test.
11. **Sanity checks before sign-off:**
    - train columns mean≈0/SD≈1 for scaled; test not exactly centred;
    - zero overlap of unit key across splits; per-split class/slice counts printed;
    - no NaN/inf after transform; column count/order stable after save→load→transform round trip;
    - unseen-category and all-missing row transform to defined values;
    - target-shuffle test: train quick model on shuffled labels → score ≈ chance;
    - permutation importance on held-out for a quick model → top features make domain sense;
    - hand-read 10 transformed rows against raw.
12. **Persist:** pipeline artifact (+ version), schema, split ids file (append-only), data card, seed, library versions; unit tests for schema and for "serving payload → same features as training row".
**Checks:** step 7 (overlap=0, ids committed); step 9 (CV SD reported); step 11 (list above).
**Common mistakes → fix:** fit before split → move into pipeline; imputing the target; one-hot on full data → unknown bucket; scaling trees' inputs needlessly (harmless, but extra serving state); SMOTE/augment before split; encoding IDs; deleting outliers from test only; reseeded split on grown data → persisted ids; preprocessing in a notebook only → script; dropping rows with missing at train but not handling at serve; random split of grouped/temporal data.
**Done when:** pipeline saved and reloaded in a fresh process reproduces training features for 100 sample rows within tolerance; sealed test ids committed; data card + schema written; leakage checks logged; DECISIONS note lists encoding/imputation/scaling choices and why.
**Sources:** Géron ch2, ch1, App B; Ameisen ch4-6; Bruce ch1, 4-7; Vajjala ch2-4; Sanseviero ch9.

---
## P2. Split data correctly (iid, group, time)
**Goal:** train/val/test where test mirrors production and nothing leaks.
**Inputs:** unit of prediction; entity columns (user, speaker, device, session, document, patient); timestamps; label horizon; expected growth of data; production distribution.
**Steps**
1. Identify the **unit that must not straddle**: entity column(s) if any; else row.
2. Predicts the future or data has time order? → chronological. Else if entities repeat → group split. Else stratified random.
3. (order matters) Dedupe first (P1 step 6); duplicates join their group.
4. (order matters) Carve sealed test (typ. 10-20%, ≥ enough rows for CI narrower than the effect that matters; at least dozens of positives *(derived)*): group → hold out whole entities; time → last span, with a **gap ≥ max(feature window, label horizon)** between train and test; iid → stratified on label (+ key slice).
5. Stable assignment: write test ids to `splits/test_ids` (append-only) **or** bucket = hash(immutable id) mod N. New data later joins by rule, existing rows never move.
6. Validation: GroupKFold-style / forward-chaining / stratified k on the non-test remainder. Add a train-dev slice if training source ≠ production source.
7. Make val/test production-like (same sources, languages, devices, class prevalence). If training data is actively sampled/augmented/synthetic, eval on random real data only.
8. Assertions in a test: zero key overlap; max(train time) + gap < min(test time); per-split counts of class and slices logged; minimum positives per fold.
9. Time: plot validation error by period; if worse at the end → shorter training span/more recent weighting.
**Common mistakes → fix:** random split on rows from same speaker/user → group split; reseed after refresh → ids/hash; no gap (windows straddle) → add gap; stratify on label only → also key slices; hash on coarse id as a row split → use finer id or accept group semantics; peeking at test to choose split → don't.
**Done when:** assertions pass in CI; ids file committed; split rationale in DECISIONS.
**Sources:** Géron ch1, ch2, ch16; Ameisen ch5; Bruce ch2; Jurafsky ch3.

---
## P3. Build a baseline
**Goal:** reference numbers any model must beat, plus a plumbed pipeline.
**Steps**
1. Score the current workaround/heuristic on the sealed val split (rule, regex, previous model, human estimate).
2. Majority/prior predictor; for regression, median/mean and last-value for time series.
3. Dummy-through-pipeline: train → save → load → serve → score with a constant prediction; assert metrics code gives the expected number.
4. Cheap strong model with default settings: regularised LR (scaled), and one GBM/forest. Text: TF-IDF+LR. Embeddings: LR.
5. Optional: hosted-LLM zero-shot on 100-200 val items for classification feasibility (cost/latency recorded).
6. Table: baseline | metric | CI | cost/latency. Mark the "good enough" bar from product.
**Checks:** baseline uses identical split/metric; CI via bootstrap or CV SD.
**Mistakes → fix:** tuned model vs untuned baseline (tune both lightly or state); accuracy baseline on imbalance → also PR; baseline evaluated on easier data.
**Done when:** table in repo; decision "ML justified?" recorded (if rule meets bar, ship rule and collect labels).
**Sources:** Ameisen ch1-3; Géron ch2; Vajjala ch2, ch4; Alammar ch4.

---
## P4. Train a classifier on tabular data
**Preconditions:** P1, P2, P3 done.
**Steps**
1. Features: availability test per feature; group history features as-of time.
2. Train LR (scaled) and GBM (early stopping on val; regularised) inside the pipeline; stratified/group CV; record mean±SD.
3. Learning curves for each → decide data vs features vs capacity (ME).
4. Compare to baseline with paired bootstrap on the same items.
5. Tune per P8 only if gain plausible (>CV SD).
6. Threshold + calibration per P6 on out-of-fold scores.
7. Permutation importance on held-out; read the top 10 by hand; error analysis (P7).
8. Final fit on train+val with fixed hyperparameters (record), evaluate once on sealed test; slice table.
9. Package (P10).
**Mistakes → fix:** CV on transformed features; selecting features on all data; tree depth unbounded; reporting val after tuning on val; ignoring prevalence.
**Done when:** model card: metric ± interval vs baseline, split rationale, leakage checks, slices, threshold, config count, seeds.
**Sources:** Géron ch2-4, ch7; Bruce ch5-6; Ameisen ch5.

---
## P5. Train a classifier on embeddings
**Goal:** small head on frozen vectors (text, audio, image) with honest evaluation.
**Steps**
1. Choose embedding model: check tokenizer/preprocessing on real data ([UNK] rate, language coverage, truncation), size/latency, licence; pin id + revision.
2. Embed once; cache with (input hash, model id). Use document vs query mode consistently; same truncation; L2-normalise.
3. **Group split by source** (document, user, speaker): near-duplicate/neighbouring chunks of one source must stay together; dedupe by cosine > high threshold first.
4. Zero-shot probe: cosine to label descriptions on 100 labelled items (feasibility, no training).
5. Fit LR (C via CV) → then small MLP/GBM only if CV gap; standardise if concatenating other features.
6. Compare with TF-IDF+LR (text) as baseline; paired bootstrap.
7. Calibrate; choose confidence cutoff and abstain path (P6); label a random sample of abstained items.
8. Slice by language/length/source; identity-swap pairs if people are affected.
9. Learning curve: if more labels help, use uncertainty sampling to pick what to label; evaluate on random sample only. With few labels: label cluster representatives, propagate only to nearest ~20% of each cluster. (Géron ch9)
10. Ship embedding model id + head + threshold in one artifact (P10); changing embedding model = new model version, retrain head.
**Mistakes → fix:** different embedding model/mode at serve; leakage via chunks of same doc across splits; unnormalised vectors; ignoring truncation; evaluating on actively sampled set.
**Done when:** head beats TF-IDF/LR baseline beyond CI, cutoff chosen from cost, pinned embedding id logged per prediction.
**Sources:** Alammar ch2, ch4, ch8; Vajjala ch3-4; Géron ch9; Ameisen ch4.

---
## P6. Handle class imbalance and choose a threshold
**Steps**
1. Keep natural prevalence in val/test; report prevalence.
2. Train with class/sample weights (default); try hard-negative mining or more minority data before resampling; resample train only, inside folds.
3. (order matters) Get **out-of-fold probabilities** on train+val (cross_val_predict-style, pipeline included).
4. Calibrate (sigmoid/isotonic) on OOF/separate calibration set; check reliability diagram.
5. Write the cost: cost(FP), cost(FN) or capacity (reviews/day, false alarms/hour, FPR cap). Plot PR (and ROC with the cap line).
6. Pick threshold on OOF scores: maximise expected utility, or recall at precision floor, or FPR cap; **report the pair** (e.g. precision at recall R) and precision at production prevalence.
7. (order matters) Freeze threshold in the artifact; evaluate once on sealed test; report interval (bootstrap).
8. Streaming: add smoothing/vote across windows, evaluate alarms per unit time, not per window.
9. If an action suppresses items, define the random bypass sample (DM).
10. Re-check threshold after every retrain/prevalence change.
**Mistakes → fix:** 0.5 default; threshold tuned on test; precision on balanced test; weights then raw probability as cost; ROC for rare positives hiding poor precision; "99% precision" with no recall.
**Done when:** operating point + justification + CI recorded; threshold stored with model.
**Sources:** Bruce ch5; Géron ch3; Ameisen ch5, ch11; Jurafsky ch4.

---
## P7. Error analysis
**Steps**
1. Fix a model + split; compute predictions with ids.
2. Confusion matrix normalised by true class, diagonal zeroed; list top-3 confusable pairs; read 20 examples each.
3. For each class/cluster: k=10-20 most-confident-correct, most-confident-wrong, most uncertain — **on train and val**.
4. Interpret: uncertain train = conflicting labels/near-duplicates → relabel/dedupe; confident-wrong val and human-clear = missing data/feature; worst on train = features; worst only on val = split/distribution.
5. Slice metrics (language, device, speaker, length, time, source, rare category); mark worst slice.
6. Tag each error with a cause; count causes; fix the largest cheap one (data, label, feature, product UX, threshold); re-run same analysis.
7. Check label noise estimate vs remaining error.
8. Keep an error-category table in repo; regression slice test for each fixed cause.
**Mistakes → fix:** reading only val; random errors only (read the confident ones); fixing by tuning instead of data.
**Done when:** ranked cause table + action taken + metric delta.
**Sources:** Ameisen ch5-6, ch8; Géron ch3, App B.

---
## P8. Hyperparameter tuning without fooling yourself
**Steps**
1. (order matters) Fix split, features, metric, threshold policy before tuning. Sealed test untouched.
2. Define a small search space by model (LR: C; GBM: depth/leaf size, learning rate, n_estimators by early stopping, subsample, regularisation; NN: LR first, then width/depth/weight decay/dropout).
3. Random search (log scale) with CV over the **full pipeline**; budget stated up front; stop rule.
4. Log every trial (params, score, SD, seed) to a file. Count trials.
5. Take the best; if many trials or small data, nested CV for the honest estimate.
6. Rerun the winner with ≥3-5 new seeds/fold shuffles; gain over default must exceed the SD.
7. Confirm params took effect (`get_params`); learning curve of the final config.
8. (order matters) One final sealed-test evaluation; report score, interval, trials count.
**Mistakes → fix:** tuning on test; selecting features outside CV; reporting best of N without N; one lucky seed; tuning before fixing the metric.
**Done when:** trial log + seed spread + final test number with trials count in model card.
**Sources:** Géron ch1-2, ch10-11; Bruce ch4, ch6; Jurafsky ch4.

---
## P9. Train and evaluate a wake-word / audio classifier
**Goal:** a keyword/wake-word (or speaker-verification) model whose field false-accept rate and false-reject rate are measured honestly. Books are thin here; the core = Sanseviero ch9, Jurafsky ch16, Géron ch2/3 mechanics; wake-word specifics are standard practice *(derived)*.
**Inputs:** target phrase(s), device mics, rooms, languages/accents, speakers available, target false accepts per hour (e.g. ≤1/hr) and false-reject rate, compute budget, always-on power constraint.
**Steps**
1. **Define the operating point first:** FA per hour of non-wake audio at FRR ≤ X%. Accuracy is meaningless (positives ~0.0001% of live audio).
2. **Collect/generate data:** real positives from many speakers/devices/rooms; synthetic TTS positives only as a supplement (label as synthetic; evaluate on real); negatives = diverse speech (incl. phonetically similar phrases, the wake word's substrings), TV/music, noise, silence, plus **hours of real ambient audio from target rooms**. Record speaker, session, device, room per clip.
3. **Standardise audio** (DP Audio): rate, mono, clip length, alignment (wake word position in window), gain. Same code in training and runtime.
4. (order matters) **Split by speaker (and session/room)**: every speaker's clips on one side; sealed test = unseen speakers + unseen rooms + one long continuous ambient recording that is never used in training. Augmented clips follow their source.
5. **Augment train only:** noise at SNR range, RIR, gain, time shift, small speed/pitch, mic/codec effects, background speech/music mixing.
6. **Model:** start from frozen pretrained audio/speech embedding + small head; or small CNN/CRNN on log-mel if latency/size demands. Class weights; negatives ≫ positives.
7. **Hard-negative mining loop:** run the current model over long negative audio; collect false accepts; add to training; repeat; keep a held-out negative set to measure honestly.
8. **Evaluate:** DET/ROC of FRR vs FA/hour on the continuous test audio using the *runtime* streaming windowing + smoothing/refractory period; per-slice (speaker, accent, distance, noise level, device); SNR sweep.
9. (order matters) **Threshold** at target FA/hour on OOF/validation continuous audio; freeze; verify once on sealed test.
10. **Speaker verification (if any):** evaluate equal error rate and FA/FR at the chosen threshold with enrolment-disjoint speakers; trials list fixed; calibrate score per device; never evaluate on enrolled speakers' training clips; rate-limit/lockout; spoof (replay) risk noted.
11. **Package:** feature extraction + model + threshold + smoothing in one artifact; test on-device latency, CPU, memory; verify identical features between training code and runtime code on the same wav (tolerance).
12. **Field shadow mode:** log scores near threshold + triggers (with consent), review false accepts weekly, feed back as hard negatives.
**Checks:** step 4 overlap by speaker = 0; step 8 uses continuous audio, not clip classification; step 11 feature parity.
**Mistakes → fix:** clip-level accuracy reported → FA/hour; random split by clip → speaker split; clean-only test → noisy rooms; TTS-only positives → real positives; augmentations leaking across split; threshold from test → from validation; resample mismatch at runtime → shared code + parity test; no refractory period → duplicate triggers.
**Done when:** FRR at target FA/hour with CI, per-slice table, parity test, latency numbers, field-review loop defined.
**Sources:** Sanseviero ch9; Jurafsky ch16; Géron ch3; Ameisen ch10-11; practice *(derived)*.

---
## P10. Package and deploy a model
**Steps**
1. Training script emits one artifact: pipeline + model + threshold + calibrator + label map + schema; metadata: model id, dataset id/hash, code commit, preprocessing version, seed, lib versions, eval numbers + slices, intended use/limits.
2. (order matters, before rollout) Round-trip test: save → load in fresh process → predict on 100 fixture rows equals training-time output within tolerance.
3. Serving wrapper: input checks (present, types, ranges, population), `predict`, output checks, fallback ladder, timeouts, defined behaviour on failure.
4. Prediction log with model id, dataset id, preprocessing version, features, score, decision, user override.
5. Load safety: only load artifacts you built/hashed; pin embedding/tokenizer revisions.
6. Latency/memory p95/p99 on target hardware; recheck after quantisation/compression.
7. Rollout: shadow → canary → full; previous artifact kept; rollback tested without retraining.
8. Docs: ARCHITECTURE/DECISIONS entry; model card; runbook (how to roll back, retrain).
**Mistakes → fix:** preprocessing re-implemented in app → one artifact; no input checks; model id missing from logs; deploy on aggregate only → slice gate; unpinned upstream models.
**Done when:** round-trip + malformed-payload + fallback tests pass in CI; rollback rehearsed.
**Sources:** Géron ch13, ch19; Ameisen ch8-11.

---
## P11. Monitor and retrain
**Steps**
1. Reference snapshot of training feature distributions, prediction distribution, label rate, saved with the artifact.
2. Dashboards/alerts (via `monitoring-alerting`): per-feature null/default rate, quantile or PSI drift, new categories, out-of-range share; prediction/decision-rate shift; latency; fallback rate; model/data staleness.
3. Label pipeline: how/when ground truth arrives; sample human review where it doesn't; quality metric per slice computed on a delayed schedule.
4. Retrain triggers: schedule + drift + quality drop; document each.
5. Retrain job: frozen dataset snapshot → same script → compare vs previous on updated test and slice table → deploy only if not worse → else alert human.
6. Maintain random bypass sample and exploration to avoid feedback-loop bias.
7. After retrain: recalibrate, recheck threshold, shadow, canary, retain old model.
8. Quarterly: review slice table, label drift, test set freshness, whether ML still beats the heuristic.
**Mistakes → fix:** retrain on model-influenced labels only; test set never refreshed; drift alert on every feature (noise) → prioritise by importance; no staleness alert.
**Done when:** alerts fire in a drill (feed shifted data); retrain job passes dry run; runbook updated.
**Sources:** Géron ch2 (launch), App B; Ameisen ch8, ch10-11.
