# Data preparation (models you train yourself)

Executable versions: `playbooks.md` P1 (preprocessing), P2 (splits). This file = decisions, thresholds, failure signatures.

## Invariants
- Every learned statistic (imputer value, scaler, vocabulary, category list, PCA, selection, target encoding, SMOTE neighbours, IDF) is fit on train rows only, inside each CV fold. Val/test/live get `transform` only. (Géron ch2; Ameisen ch4)
- Order: frame → inspect → dedupe → fix types/labels → **split** → fit learned steps. Peeking at the whole set to find bugs is fine; choosing the split, features or thresholds from test-set stats leaks.
- One saved pipeline object defines preprocessing; no re-implementation in app code (see deployment file).
- Hand-read rows before and after each transform, since silent format bugs show up only in the rows.

## Frame before data
- Write: target + prediction moment, error costs, current non-ML solution (= baseline), minimum useful score, label delay. (Géron App B 3,5-7; Ameisen ch1-2)
- Label delayed → recent rows look falsely negative; cut them or censor.
- Check if a product change makes the task easier first: confidence cutoff, top-k, coarser class, capture user correction as label. (Ameisen ch2-3)

## Inspection checklist (non-obvious items only)
- dtype vs meaning (ZIP/ID as int, leading zeros, "Y"/"N"/1 booleans, tz-naive timestamps, epoch s vs ms).
- Sentinels (0, -1, 999, 1970-01-01) = missing. Bimodal histogram = mixed units. (Bruce ch1)
- Target ceilings/floors/rounding: capped label teaches the cap → get true labels or drop capped rows from train AND test. (Géron ch2)
- Recompute any pre-aggregated column from raw; ask how/when it was computed. (Ameisen ch4)
- Per-feature class separability: near-perfect single feature = whole model or collection artifact (length, source, filename, device, annotator). Run before training. (Ameisen ch4-5)
- Hand-label 50-100 rows blind; agreement with existing labels ≈ achievable error floor. Label by hand even when labels exist. (Ameisen ch4, ch6)
- Sampling frame: who/what can't appear (non-responders, filtered rows, devices, accents). Self-selected feedback is biased. Compare composition to production on 3-5 dims. (Bruce ch2)
- Data card: source, span, population, label process, consent/licence, PII. Delete/pseudonymise sensitive fields before copying data into a workspace. (Géron App B; Jurafsky ch2)
- >1 histogram bin width; hexbin/alpha above 100k points; median/IQR/MAD over mean/SD on skew. (Bruce ch1)

## Cleaning
- **Dedupe exact + near before splitting** (normalised text hash; MinHash/embedding cosine at high threshold; audio by file hash + speaker/session). Duplicate group with conflicting labels = label bug. Keep groups intact as the split unit when repeats are real. (Géron ch1)
- Schema = name, dtype, unit, range, allowed values, nullable. Same schema validated in training and serving. List violations; do not silently clip.
- Label audit finds: inverted 0/1, swapped class order, "unknown" coded as class, labels derived from features, heuristic labels encoding the heuristic.

## Missing values
Decide mechanism first: MCAR vs depends-on-other-columns vs depends-on-value (then missingness is signal).

| Option | Best for | Risk |
|---|---|---|
| Median / most-frequent, fit on train | default | shrinks variance |
| Constant + **missing indicator** | informative absence; strong default for trees+linear | indicator that follows the outcome = leak |
| KNN/iterative imputer | correlated cols, small data, measured gain | leak if fit pre-split; hard to serve |
| Native tree handling | boosted trees | still define serving behaviour |
| Drop rows | few rows, MCAR only | never possible at serving time |

- Add indicators when missing rate non-trivial (rule of thumb >1-5% *(derived)*). Do not impute the target, since the model would learn the imputation rule.
- Zero-fill only where 0 is meaningful. Column present in train but absent live = input-check failure, not imputation.

## Outliers
- Classify clusters: error (unit/sensor/sentinel → fix or null), rare truth (keep, transform), other population (exclude + input check routes elsewhere). Investigate, don't delete. (Bruce ch1)
- Dampen: log1p (right skew), train-quantile winsorise, rank/quantile transform. Trees ignore feature outliers; linear/KNN/SVM/NN do not.
- Target extremes dominate squared loss → Huber/MAE or transformed target (invert for reporting).
- Trim train, test and live alike, since a model scored on trimmed data meets untrimmed data in production. Influence check: metric/coefficient shift when extremes removed. (Bruce ch4)
- Linear models extrapolate badly (negative price for empty lot) → input range check at inference. (Bruce ch4)

## Encoding categoricals

| Encoding | Best for | Risk |
|---|---|---|
| Ordinal int | truly ordered; trees | false order in linear/distance |
| One-hot, unknown→ignore | linear/NN, cardinality ≲20-50 | width; unseen levels |
| Frequency/count | high cardinality, trees | level collisions |
| Target encoding, out-of-fold + smoothing | high cardinality, strong signal | in-fold leak; top-importance giveaway |
| Hashing | open vocabulary | collisions, opaque |
| Rare→"other" (train threshold) | long tail | default for any long tail |

- Fix level list/order on train; reserve an unseen bucket; drop one level for unregularised linear (avoids collinearity). (Bruce ch4)
- ID-like columns that are entity keys → model memorises entity; drop or group-split.

## Scaling
- Needed: KNN, k-means, SVM, PCA, regularised linear/logistic, NNs. Not needed: trees/forests/boosting. (Bruce ch6-7; Géron ch5)
- Default z-score; robust scaler for heavy tails; min-max only if bounded and outlier-free; log1p right-skewed positives. Mixed binary+z-score clustering lets binaries dominate → Gower or subsets. (Bruce ch7)
- Check: train columns mean≈0/SD≈1, test not exactly centred (exactly centred ⇒ fitted on test). Some book examples scale all data first; fit on train instead.

## Feature engineering (payoff order)
1. Ratios/rates, differences, time-since-last, recency/frequency windows.
2. Date parts from event time in a stated tz; sin/cos for linear models.
3. History aggregates **as of prediction time** (event-time snapshot / append-only log), not current table values, which change after the fact. (Ameisen ch5)
4. Interactions/polynomials/bins for linear only.
5. Heuristic output as a feature or 99%-precise pre-filter. (Vajjala ch2)
6. PCA last: scale, fit on train, pick by cumulative variance/CV; try raw features first. (Bruce ch7; Géron ch8)
- Every feature: name, definition, as-of rule, available-at-serving note. Drop features with ~0 held-out permutation importance (each is a pipeline dependency). Good representation + ordinary model > reverse. (Vajjala ch3)

## Text
- Default ladder: TF-IDF (word+char n-grams) + logistic regression → frozen embedding + logistic/GBM head (CPU-only, often beats a task-specific fine-tuned encoder; may use hosted embeddings) → fine-tuned encoder only if gap measured. (Alammar ch4; Vajjala ch4)
- Case-fold helps retrieval/ASR, hurts NER/sentiment; keep raw text as source. No `split(" ")`. (Jurafsky ch2)
- Before choosing an embedding model: run its tokenizer over real text, measure [UNK] rate (diacritics, emoji, CJK, code, numbers, language); <~80% vocab coverage → expect poor results. (Vajjala ch3; Alammar ch2)
- Same embedding model, query-vs-document mode, truncation, normalisation at train and serve; record model id.
- Upstream extraction (PDF/OCR) dominates quality: train and eval on the real input format, not clean text. (Vajjala ch5)
- Embedding bias: identity-swap pair test before decisions about people. (Jurafsky ch4, ch6)
- Zero-shot via label-description cosine = free feasibility probe before labelling. (Alammar ch4)

## Audio
- Fix at both train and serve: sample rate (resample with proper filter; speech models commonly 16 kHz), mono, clip length + alignment rule, gain handling. Mismatched resample = silent degradation. (Sanseviero ch9)
- Features: log-mel (≈25 ms window, ≈10 ms hop, 40-80 bins) *(derived)* or frozen pretrained audio embedding + small head (best default when recordings are few). Per-bin normalisation from train stats.
- Augment train only (noise at random SNR, RIR, shift, gain, small speed/pitch, codec/mic sim); each original + its augmentations stay in the same split.
- Streaming windows at training must mimic live windowing/overlap.
- Check per-class loudness, duration, silence ratio, device/room: any that separates classes is a shortcut.

## Leakage catalogue
| Leak | Defence |
|---|---|
| Feature unavailable at prediction moment / derived from label | per-feature availability test |
| Preprocessing/selection/target-encoding/SMOTE fit pre-split | pipeline inside CV |
| Duplicates across splits | dedupe, group split |
| Same user/speaker/patient/essay both sides | group split |
| Live-table value read later | event-time snapshot |
| Random split on temporal data | chronological + gap |
| Repeated test peeking | sealed test, counted looks |
| Dataset-internal codes (file id, source, annotator, device) | separability check, drop |
Detectors: permutation importance on held-out data (read top features by hand); target-shuffle test (shuffled labels must score at chance); CV vs time-forward gap; score far above hand-estimated human error. (Ameisen ch5; Bruce ch2, ch6)

## Splits

| Situation | Split |
|---|---|
| iid rows | stratified random (label + key slice) |
| Repeated entities | group split; stratify groups if possible |
| Predicts future | chronological train<val<test **with gap** ≥ label/feature horizon; plot val error over time (much worse at end ⇒ train on shorter span) (Géron ch16) |
| Time CV | forward-chaining; no shuffling |
| Few rows | repeated stratified k-fold + small sealed test; report spread |
| Prod ≠ train source | val/test drawn from production-like data + **train-dev** slice to separate overfit from mismatch (Géron ch1) |
| Data grows | persisted test ids or hash(immutable id)→bucket; reseeded split leaks after growth (Géron ch2) |
| Active/biased sampled training set | eval on a **random** sample only (Ameisen ch4) |
- Carve sealed test first; commit ids (append-only). Assert zero overlap on the unit key. Log per-split class/slice counts. Test set big enough that bootstrap CI is narrower than the effect you care about.
- Hash split on coarse id puts all rows sharing an id together (fine for groups, wrong as a row split).

## Class imbalance
- Keep natural prevalence in val/test. Change learning and decision only.
- Order: better/more minority data + hard negatives → class/sample weights → threshold moving (out-of-fold scores) → undersample majority (train only, bagged) → oversample/SMOTE (train only, inside folds; dubious on categorical/text). (Bruce ch5; Vajjala ch4)
- Reweighting/resampling distorts probabilities → recalibrate before using as probability or cost threshold.
- Precision depends on prevalence: report at production prevalence; precision target is meaningless without its recall. (Bruce ch5; Géron ch3)
- Accuracy alone hides rare-class failure. PR curve over ROC when positives rare.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| `fit_transform`/`.fit(` called on data containing val/test; scaler fit before `train_test_split` | grep `fit_transform\|\.fit(` order vs split call; read pipeline construction | leakage → Pipeline/ColumnTransformer fit inside CV |
| Val score ≫ prod or time-forward score | permutation importance on held-out; target-shuffle test; time-forward re-eval | leak or non-iid split → fix feature/split |
| Top feature is an ID, filename, timestamp, source, device, or null-flag | importance list, per-class distribution | collection artifact → remove, regroup |
| `train_test_split(..., random_state=)` on grown/refreshed data, no id file | grep split code; look for persisted ids/hash | silent test drift → persist ids/hash |
| Random split with a user/speaker/session column | `groupby(entity)` overlap count across splits | group leakage → GroupKFold-style split |
| `get_dummies`/categories built on full frame | grep; transform of unseen level | serving crash/mismatch → fitted encoder + unknown bucket |
| Imputer/scaler constants hard-coded in app code | grep numeric literals near preprocessing | duplicated preprocessing → single saved pipeline |
| Oversampling/SMOTE/augmentation before split | read order in script | duplicate/near-duplicate rows both sides → split first |
| Accuracy only reported, imbalanced target | read eval script | metric trap → PR, per-class recall, majority baseline |
| Training SQL reads current-state tables | read feature query for `now()`/no as-of filter | future leakage → event-time snapshot |
| Notebook-only preprocessing, cell-order dependent | find script in repo | irreproducible → script + seed + data version |
| Same feature in two code paths (train vs serve) | diff the two implementations | skew → shared module or logged serving features |

## Further depth
Géron ch2, ch1, ch16, App B; Ameisen ch4-6; Bruce ch1, 4-7; Vajjala ch2-4; Alammar ch2, 4; Sanseviero ch9; Jurafsky ch2-4.
