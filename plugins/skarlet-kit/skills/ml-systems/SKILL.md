---
name: ml-systems
description: 'Standards and knowledge for designing, choosing, brainstorming and reviewing machine learning you train yourself: tabular models, small nets, heads on embeddings, audio and wake-word classifiers. Covers data inspection, preprocessing, leakage-safe splits, imbalance, thresholds, calibration, baselines, tuning, error analysis, packaging, drift and retraining. Use when training or evaluating a model, building features, or when a model scores well offline but badly in use. For prompting, agents and hosted LLMs use llmops-eval.'
---

# ML Systems

Models you train yourself, where failures come from data and skew more than from the model. Most of the value is in the data and the pipeline around it, so build the whole path with a trivial model first. For prompting and agents over someone else's model, see `llmops-eval`.

## Reference table

| Working on | Read |
|---|---|
| Inspecting, cleaning, imputing, encoding, scaling, splits, leakage, imbalance, text and audio features | `references/data-preparation.md` |
| Baselines, model choice, tuning, cross-validation, metrics, thresholds, calibration, error analysis | `references/modeling-and-evaluation.md` |
| Packaging, serving, input checks, fallbacks, release, logging, monitoring, retraining | `references/deployment-and-monitoring.md` |
| Step-by-step runs (P1 preprocessing to P11 monitoring, P9 wake-word) | `references/playbooks.md` |
| Generic alerting and dashboards | `monitoring-alerting` |
| Prompting, agents, LLM evals | `llmops-eval` |

## Intake

1. Target, prediction moment, cost of each error type, label delay?
2. Current non-ML solution and its score (the baseline); minimum useful score?
3. Data unit and structure: repeated entities (user, speaker, session), time order, growth?
4. Class balance and production prevalence; threshold or capacity constraint?
5. Modality (tabular, text, embeddings, audio) and label count?
6. Where it runs (server, edge, desktop, device), latency and size budget, offline?
7. Behaviour on failure or low confidence (fallback, human)?
8. How it is monitored and retrained; when labels arrive?

## Decisions and defaults

- ML at all vs a heuristic first: ship the heuristic when it meets the bar, and collect labels with it.
- Baselines: heuristic, majority class, regularised linear; then gradient-boosted trees for tabular. Text: TF-IDF + LR, then a frozen embedding + LR. Audio: a frozen pretrained embedding + small head.
- Preprocessing is one pipeline fitted on train inside each fold and saved with the model.
- Split: group when entities repeat; chronological with a gap when future-facing; sealed test ids persisted; dedupe first.
- Imbalance: weights, natural prevalence in val and test, PR curve; threshold from out-of-fold scores plus a cost or capacity limit; recalibrate after rebalancing.
- Report metric with interval, baseline, number of configurations tried and a per-slice table.

## Gates

- **Inspect the data by hand first** (read rows, hand-label 50-100): label and collection bugs are cheaper to find there than in a metric.
- **Fit every learned step on the training split only, inside each fold** (imputer, scaler, vocabulary, selection, target encoding, oversampling): fitting before the split leaks test statistics.
- **Order: dedupe, then group split, then as-of features**: duplicates across splits and live-table values both leak.
- **A suspiciously good score means a leak** until permutation importance on held-out data and a target-shuffle test say otherwise.
- **Validation and test match production** (sources, devices, prevalence): a clean test set overstates noisy field performance, and for streaming detectors measure per unit time, not per clip.
- **Split ids are stable**: persist test row ids or bucket by a hash of an immutable id, because a reseeded split leaks once data grows.
- **Look at the test set once per release decision**, and count the looks: a test set tuned against is a validation set.
- **k-fold with spread**: report mean and SD; a gain smaller than the spread is not a gain.
- **Report how many configurations you tried and rerun the winner with other seeds**: best-of-N hides selection bias.
- **Every result has a baseline and a split rationale**: a number without them is not reviewable.
- **Imbalanced targets get confusion matrix, per-class precision and recall, prevalence and PR curve**, and a cost-based threshold rather than 0.5; accuracy hides rare-class failure.
- **Recalibrate after reweighting or resampling** when probabilities drive costs, thresholds or abstention; use calibrated scores for abstain and human-routing.
- **Follow the debug ladder** (pipeline test, data inspection, overfit one batch, grow the slice, compare to baseline) before blaming the model, and do top-k error analysis on train and validation.
- **Ship preprocessing inside the model artifact**, defined once: two implementations diverge and cause training-serving skew.
- **Training rows from live tables are event-time snapshots**: current-state values leak the future.
- **Log model id, dataset id and preprocessing version with every prediction**: without them a regression cannot be attributed or rolled back.
- **Input checks gate inference** (required, types, ranges, population) and failure routes to a fallback, so malformed or shifted inputs do not become silent garbage.
- **Run a new model in shadow mode, then canary, and keep the previous artifact** so rollback needs no retraining.
- **A new model replaces the old only if no important slice regresses**: aggregate gains can hide a worse subgroup.
- **A gate that suppresses or routes items needs a random bypass sample**, otherwise its recall and precision cannot be measured.
- **Check labels for ceilings and caps**, and use learning curves to decide whether more labels will help.
- **Use permutation importance on held-out data as the leak detector**, and confirm a renamed hyperparameter took effect.
- **Load only artifacts you produced or can verify, and pin embedding and tokenizer revisions**: pickles execute code and upstream changes alter outputs silently.

## Top pitfalls

1. Preprocessing, selection or oversampling fit before the split.
2. Entity or time leakage from a random split; reseeded split after data growth.
3. Feature unavailable at prediction time, or read from live mutable tables.
4. Tuning on test; best-of-N without N or seed spread.
5. Accuracy on imbalanced data; default 0.5 threshold; precision on a balanced test.
6. Preprocessing duplicated in training and serving code.
7. Clean training data vs noisy production (audio, OCR).
8. Promoting on an aggregate metric while a slice regresses.
9. No input checks, fallback, rollback, or drift and null-rate alert.
10. Unreproducible training (notebook only, unrecorded data version or seed).

## Review output

Metric with interval and baseline; split rationale; leakage checks run; threshold and its cost rationale; slices; trials count; skew defences; what is monitored after deploy.
