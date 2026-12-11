# Modeling and evaluation

## Order of work
1. Rule/heuristic or current workaround scored on the same split = baseline #0. Often ships first and yields labels + pipeline. (Ameisen ch1; Vajjala ch2, ch4)
2. Trivial model through the **whole** path (train → save → load → serve → score) before any tuning; test plumbing with a fixed dummy prediction so pipeline bugs aren't tuned as modeling problems. (Ameisen ch3)
3. Strong cheap baseline: majority/prior, then regularised linear (TF-IDF+LR for text; frozen embedding+LR for embeddings), then one tree ensemble.
4. Only then: tuning, bigger models. Model is ~5-10% of the project; fix the data/product first. (Vajjala ch4)

## Baselines (report with every result, same split, same metric)
- Majority class / prior; previous system; heuristic; hosted-LLM zero-shot as upper-cost reference on classification tasks (Ameisen ch1; Alammar ch4).
- A number without baseline is not reviewable. Gain smaller than CV SD = no gain. (Géron ch2)
- Estimated human/label-noise error level (hand-label 50-100) = floor to compare train error to.

## Model choice

| Data | First model | Upgrade trigger |
|---|---|---|
| Tabular, any size | regularised linear → gradient boosted trees (random forest as stable alt) | linear underfit (learning curve: both errors high & close) |
| Tabular, tiny (<~1k rows) | regularised linear, shallow trees; high-bias | more data |
| Text | TF-IDF + LR/linear SVM | embedding head → fine-tune encoder |
| Embeddings (vectors) | L2-normalise → LR → small MLP/GBM | LR plateau vs MLP gap on CV |
| Audio, few clips | frozen pretrained audio embedding + small head | small CNN on log-mel if domain far from pretraining |
| Distance models (KNN, SVM-RBF) | scale first | n large → linear/approx |

- Single decision tree: unstable, high variance; use ensembles. Boosting = most accurate on tabular but needs regularisation + early stopping + CV. Fully grown tree = 100% train = overfit. (Bruce ch6; Géron ch6-7)
- Pick by product fit too: calibration, explainability, speed, size — not aggregate metric alone. (Ameisen ch7)
- Prefer an interpretable model early, because most bugs are data bugs. Inspect linear weights/feature importances for sanity. (Jurafsky ch5)
- NB double-counts correlated features (overconfident) but wins on tiny data; LR default beyond. (Jurafsky ch5)
- Pretrained big model can lose to simple features on small data (BERT 73 vs CRF+handcrafted 85 F1 on slot filling). Measure. (Vajjala ch6)

## Training mechanics (small models)
- Regularise a little by default, because unregularised fits chase noise. Linear: L2 default, L1/elastic-net for selection; C/alpha tuned on CV. (Géron ch4)
- **Learning curves** decide next move: train≪val error and gap shrinks with data → collect data; both plateau high & close → richer features/model; more rows will not fix it. (Géron ch4)
- Early stopping on validation metric with patience; checkpoint best; for boosting n_estimators via early stopping, not grid. (Géron ch4, ch7, ch10)
- Small NN: standardise inputs, Adam-type optimiser, LR is the first hyperparameter (sweep log scale, loss curve), then batch size, width/depth, then dropout/weight decay. Dropout makes training loss misleading: compare val only. (Géron ch10-11)
- Seeds: fix them for reproducibility, but treat seed-to-seed spread as noise bar; rerun the winner with ≥3-5 seeds before claiming a gain. (Géron ch11)
- NaN/inf → fail loudly; check loss at init ≈ ln(classes) *(derived)*.
- A renamed/deprecated hyperparameter can be silently ignored; read `get_params()` / the model summary to confirm it took effect. (Bruce ch6)

## Hyperparameter tuning without fooling yourself
- Search only on train via CV (or fixed val); test untouched. Random search over log-scaled ranges beats coarse grid at equal budget *(derived)*; coarse→fine refinement.
- Preprocessing + selection inside the CV pipeline; nested CV when the number of configs is large or data tiny (outer score is the honest one).
- **Log number of configs tried**; report it with the score. Re-run winner with new seeds/folds; gain must exceed spread. (Géron ch11)
- Tune after: features, split, metric/threshold fixed. Tuning on test turned 5% offline into 15% live in Géron's example. (Géron ch1)
- Test set: looked at once per release decision, count the looks. A test set you tune against is a validation set.
- Feature selection on all data then CV = leak. Stepwise/all-subset selection is in-sample; validate with CV. (Bruce ch4)

## Cross-validation
- Stratified k (5-10) for iid; **group** k-fold for entities; forward-chaining for time. Report mean ± SD (SD is the info a single val set can't give). (Géron ch2)
- Repeated CV for small data. Out-of-fold predictions = the right input for thresholds, calibration, stacking.
- CV on already-fitted features is looser than the pipeline form so CV the whole pipeline. (Géron ch2, ch9)
- Paired bootstrap on the same test items to compare two models; report effect size + interval, not p alone. (Jurafsky ch4; Bruce ch3)
- Many comparisons: 20 tests at 5% ≈ 64% chance of a false win; pre-specify the one metric. (Bruce ch3)

## Metrics and thresholds
- Metric from product cost, not default. Imbalanced: PR curve/AP, per-class precision/recall, confusion matrix with labelled axes; macro-average when classes matter equally, micro hides rare classes. (Jurafsky ch4; Bruce ch5)
- Define "false positive rate" explicitly (FP/negatives vs FP/predicted positives); matrix orientation varies by library. (Bruce ch5)
- Report operating point as **pair** (precision at recall R; or recall at FPR ≤ X). "99% precision" is free at tiny recall. State production prevalence. (Géron ch3; Bruce ch5)
- **Threshold from a cost or capacity constraint**, picked on out-of-fold scores of train/val, then frozen and applied once to test. Default 0.5 is rarely the right operating point. e.g. support capacity → FPR cap drawn on ROC. (Ameisen ch5)
- Score > threshold hysteresis/smoothing for streaming (consecutive-window vote) before counting alarms *(derived)*.
- Regression: RMSE vs MAE by outlier tolerance; report prediction intervals for individual predictions, not confidence intervals of the mean. (Bruce ch4)
- Speech-style tasks: normalise reference and hypothesis text identically before WER/CER; report model size/latency/memory beside accuracy. (Sanseviero ch9; Jurafsky ch16)
- Perplexity comparable only at identical tokenizer/vocab. (Jurafsky ch3)
- Intrinsic gain must be confirmed on the extrinsic/product metric. (Vajjala ch2)

## Calibration
- Needed when the probability drives a threshold, cost calculation, abstain/route-to-human, or is shown to users. Not needed for pure ranking.
- Read the reliability diagram + Brier/log-loss on held-out; fit calibrator (Platt/sigmoid for small data, isotonic when ≳1k per fit *(derived)*) on out-of-fold or separate calibration split; keep test out of it.
- Rebalanced/weighted training and boosted trees/SVM produce miscalibrated scores; recalibrate after. (Ameisen ch5; derived — Géron has no calibration)
- Confidence cutoff + human/fallback path is often the best "model improvement" (Ameisen ch2; Vajjala ch4).

## Error analysis (top-k method)
1. Confusion matrix, normalise by true class, zero the diagonal, read real examples of the top confusable pair. (Géron ch3)
2. Per class/cluster: k most confident-correct, k most confident-wrong, k most uncertain, on **train and validation**. Uncertain on train = conflicting labels/near-duplicates; confident-wrong on val that a human finds clear = missing training data/features. (Ameisen ch5)
3. Worst on train → missing features; worst only on val → split/distribution problem. (Ameisen ch6)
4. Ask what a human used to avoid the error (Géron App B) → new feature/data.
5. Cluster errors; tag causes; fix highest-count cause; re-measure. Slice metrics by language, device, speaker, length, time. A new model replaces the old only if **no important slice regresses**. (Ameisen ch8)
6. Counterfactual/identity-swap pairs where decisions touch people. (Jurafsky ch4)

## Debugging ladder (stop at the first failing rung)
1. Pipeline test: dummy/constant prediction goes through train → serve → score. 
2. Data inspection: labels sane, shapes, no NaN, class order, label ids mapped (e.g. `LABEL_1` mapping). (Sanseviero ch6; Ameisen ch6)
3. Overfit one example/batch → loss→~0, else code/label/LR bug.
4. Grow the slice (10 → 100 → 1k), evaluate on the data you fit: should stay stable near the hand-estimated error level; if not, task difficulty or features, not generalisation. (Ameisen ch6)
5. Train vs val gap → regularise/more data/simplify.
6. Compare to simpler baseline; if baseline wins, you have a bug or a data ceiling.
7. Tests for ingestion, processing, output shape/range; silent format bugs (swapped columns, inverted labels).

## Archetypes
- **Tabular classifier:** stratified/group split → median+indicator impute, one-hot+rare bucket → LR baseline → GBM → CV → threshold from cost → calibration → slice report.
- **Embedding classifier:** L2-normalised frozen embeddings → LR; group-split by source doc/user; embedding model id pinned; calibrate; abstain below cutoff; zero-shot cosine as probe.
- **Wake-word/audio:** frozen audio embedding or small CNN; hard-negative mining; speaker/session grouped split; metrics = false accepts per hour at fixed false-reject rate; evaluate on long real-room negative audio (see `playbooks.md` P9).
- **Rare-event detector:** weights + out-of-fold threshold; PR; prevalence-adjusted precision.

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| Metric reported without baseline or split rationale | read report/README/notebook | unreviewable → add baseline + split reason |
| Accuracy on imbalanced target | read eval | metric trap → per-class P/R, PR curve |
| Threshold literal `0.5` / `argmax` in decision code | grep `> 0.5\|>= 0.5\|predict(` in serving | untuned operating point → threshold from out-of-fold + cost, stored in artifact |
| Same split reused for tuning and final report | count evaluations of test; look for loops over test | test used as val → new sealed test, count looks |
| Only best config reported; no trial count | search logs/config | selection bias → log trials, reseed rerun |
| One seed, gain < CV SD | rerun with 5 seeds | noise → don't claim |
| Probabilities used as costs, model trained with `class_weight`/resampling, no calibration | grep calibrat | miscalibration → calibrate OOF |
| Aggregate improved, no per-slice table | eval script | hidden regression → slice gate |
| Train loss ≈ 0, val bad | learning curve | overfit → regularise/early stop/more data |
| Both errors high | learning curve | underfit/features → richer features/model, not more rows |
| Loss NaN/inf | check inputs/LR | scaling/LR bug → fail loud |
| Hyperparameter in config has no effect | diff `get_params()` vs config | renamed param ignored → fix |
| Test metric > train metric | check split/preprocessing | leak or small test → investigate |
| Comparison with no interval | read eval | noise → bootstrap CI |

## Further depth
Géron ch1-4 (+ch7, ch10-11 tuning, App B); Ameisen ch5-8; Bruce ch3-6; Jurafsky ch4 (metrics, bootstrap), ch16 (speech eval); Vajjala ch4; Alammar ch4; Sanseviero ch6, ch9.
