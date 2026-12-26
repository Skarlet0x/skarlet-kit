---
name: ml-systems
description: 'Machine learning you train yourself: tabular, small nets, embedding heads, audio and wake-word models. Use for features, splits, leakage, imbalance, thresholds, calibration, drift, or a model that fails in real use.'
---

# ML Systems

Models you train yourself fail through data and skew more than through the model, so build the whole path with a trivial model first. Prompting and agents: `llmops-eval`. Generic alerting: `monitoring-alerting`.

| Working on | Read |
|---|---|
| Inspecting, cleaning, encoding, splits, leakage, imbalance, text and audio features | `references/data-preparation.md` |
| Baselines, model choice, tuning, cross-validation, metrics, thresholds, calibration, error analysis | `references/modeling-and-evaluation.md` |
| Packaging, serving, input checks, release, logging, monitoring, retraining | `references/deployment-and-monitoring.md` |
| Step-by-step runs (P1 preprocessing to P11 monitoring, P9 wake-word) | `references/playbooks.md` |

Settle first: target and prediction moment, cost of each error type, label delay, the current non-ML score, repeated entities or time order, production prevalence, where it runs, and behaviour on low confidence.

## Defaults

- Ship a heuristic when it meets the bar, and collect labels with it.
- Baselines in order: heuristic, majority class, regularised linear, then gradient-boosted trees for tabular. Text: TF-IDF + LR, then frozen embedding + LR. Audio: frozen pretrained embedding + small head.

## Gates

Data and splits
- Read rows and hand-label 50-100 before modelling; check labels for ceilings and caps.
- Dedupe, then split, then fit. Every learned step (imputer, scaler, vocabulary, selection, target encoding, oversampling) is fitted on train only, inside each fold.
- Group split when entities repeat; chronological with a gap when predicting the future. Persist test ids or hash an immutable id, because a reseeded split leaks once data grows.
- Rows from live tables are event-time snapshots; current values leak the future.
- Validation and test match production in sources, devices and prevalence. Streaming detectors are measured per unit of time, not per clip.
- A suspiciously good score is a leak until permutation importance on held-out data and a target-shuffle test say otherwise.

Evaluation
- Report the metric with interval, baseline, split rationale, per-slice table and number of configurations tried. A gain smaller than the fold or seed spread is not a gain; rerun the winner with other seeds.
- Look at the test set once per release decision and count the looks.
- Imbalanced targets: class weights, PR curve, per-class precision and recall, and a threshold from out-of-fold scores plus a cost or capacity limit, not 0.5.
- Recalibrate after reweighting or resampling when probabilities drive costs, thresholds or abstention.
- Before blaming the model: pipeline test, data inspection, overfit one batch, grow the slice, compare to baseline. Confirm a renamed hyperparameter took effect; libraries can ignore it silently.

Serving
- Preprocessing ships inside the model artifact, defined once; a second implementation causes training-serving skew.
- Log model id, dataset id and preprocessing version with every prediction.
- Input checks (required, types, ranges, population) gate inference; failure goes to a fallback.
- Release through shadow, then canary, and keep the previous artifact. Do not promote if an important slice regresses.
- A gate that suppresses or routes items needs a random bypass sample, or its recall cannot be measured.
- Alert on drift and per-feature null rate.
- Load only artifacts you produced or can verify (pickles execute code), and pin embedding and tokenizer revisions.
