---
name: ml-systems
description: Standards for machine learning systems in production — features, training, evaluation, serving, and model monitoring. Use when training or deploying a model, building features or a feature pipeline, evaluating model quality, debugging a model that performs worse in production than in training, or when the user mentions ML, model drift, training-serving skew, feature engineering, or retraining. For LLM and agent features use llmops-eval instead.
---

# ML Systems

Distinct from `llmops-eval`, which covers prompting and agents over someone else's model. This is for models you train, where the failure modes are about data and skew rather than prompts.

The organizing idea, from Google's *Rules of Machine Learning*: **most of the value is in the infrastructure and the data, not the model.** Teams consistently over-invest in modeling and under-invest in the pipeline that feeds it.

## Before you train anything

- **Consider shipping without ML first.** A heuristic you can reason about often captures most of the value and gives you the labels, the pipeline, and the baseline you will need anyway. If a rule gets you 80% of the way, ship it and collect data.
- **Get the infrastructure right before the model is good.** Build the end-to-end path — features, training, evaluation, serving, monitoring — with a trivial model. A great model with no reproducible pipeline cannot be shipped or improved.
- **Test the infrastructure independently of the model.** Confirm you can train, serve, and score with a fixed dummy prediction. Otherwise a pipeline bug looks like a modeling problem, and you will tune hyperparameters against a plumbing failure.
- Define the metric that matters to the product, and how it relates to the loss you optimize. They are never the same thing, and the gap is where most disappointing launches live.
- **Start interpretable.** A simple model you can debug beats a better model you cannot, especially in the first six months when most bugs are data bugs.

## Features

- **Save the features computed at serving time** and train on those. This is the single most effective defense against training-serving skew, and it removes an entire category of silent failure.
- Any feature computed by different code in training and serving **will** diverge. Share the transformation code or accept that you are shipping two implementations of the same idea.
- Keep the number of feature weights roughly proportional to the amount of data you have. More features on the same data is memorization.
- Remove features that are unused or barely contribute — every one is a pipeline dependency that can break.
- A feature derived from a table that changes between training and serving is a skew source. Pin the as-of time.
- **Leakage check**: would this value actually be available at prediction time, for a real request? Any feature computed from the future, or from the label, produces a model that is excellent offline and worthless in production.

## Evaluation

- Split by time, not randomly, whenever predictions are made about the future. A random split leaks the future into training and inflates every number.
- Split by entity (user, account) when rows are correlated, or the same user appears in train and test.
- Hold out a test set you look at rarely. A test set you tune against is a validation set.
- Report a baseline alongside the model — the heuristic, the previous model, or predicting the majority class. A number without a baseline says nothing.
- Evaluate on the slices that matter, not just the aggregate. A model can improve overall while getting materially worse for a subgroup, and the aggregate hides it.
- Check calibration when probabilities are used for decisions or thresholds, not just ranking quality.

## Serving and skew

**Training-serving skew** — the model performs worse in production than in evaluation — has three causes, and the fix differs for each:

1. **Different code paths** between training and serving. Fix by sharing code, or by logging serving-time features and training on them.
2. **Data changed** between when you trained and when you serve. Fix by monitoring input distributions and retraining on a schedule you chose deliberately.
3. **A feedback loop** — the model influences the data it is later trained on. This one is invisible without explicit instrumentation, and it compounds quietly.

Monitor it directly rather than inferring it: compare the distribution of features at serving time against the training distribution, and alert on drift.

Also required:
- Model version recorded with every prediction you log, or you cannot attribute a regression.
- A rollback path to the previous model that does not require retraining.
- Latency budget for inference, measured at p95.
- Defined behavior when the model or feature store is unavailable — fall back to a heuristic or a cached value, never hang.

## Monitoring — the part that gets skipped

A model degrades silently. Nothing crashes; the numbers just get worse.

- **Staleness**: how old is the deployed model, and how old is the data feeding it? Set a threshold that alerts.
- **Input distributions**: alert on drift per feature. Most production ML failures are an upstream data change, not a modeling problem.
- **Prediction distribution**: a sudden shift in output distribution is an incident even before you have labels.
- **Null and default rates per feature**: a feature that silently starts arriving as null degrades the model without any error.
- **Prediction quality**, once labels arrive, sliced the same way you evaluated.
- **Numerical stability**: NaN or infinity in training or serving fails loudly, never silently.
- Training pipeline reproducibility: same data plus same code plus same seed gives the same model, and it is tested.

## Reproducibility

- Data version, code version, config and seed recorded for every trained model. "Which data produced this model?" must have an answer.
- Training runs from a script in version control, not from a notebook executed in an order nobody remembers.
- The artifact is versioned and immutable, with its evaluation numbers attached.

## Review output

Report: the metric and its baseline, the split strategy and why, any leakage risk, the skew defenses in place, and what is monitored after deploy. A model reported without a baseline and a split rationale is not reviewable.
