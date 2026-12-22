# Analysis and notebooks: EDA, robust summaries, reproducibility, statistical traps

Notebook basics (restart-run-all, seeds, as-of date, extract to module) are in SKILL.md. Experiment and comparison statistics in depth are outside this skill; here only what an analyst needs while exploring.

## EDA order (first look at an unfamiliar dataset)
1. **Provenance:** source, extract time, query/filter, who produced it, what a row is (grain), what "a customer/user" means (refunds? test accounts? internal?). Define the sampling frame before counting (Bruce ch2).
2. **Shape:** rows, columns, dtypes (explicit), key candidates, uniqueness of key, duplicate rows, date range, per-partition counts (gaps).
3. **Missingness:** null rate per column, sentinels (0, -1, "N/A", 1970), nulls by segment/time (nulls that start on a date = pipeline change).
4. **Per-column distributions:** numeric -> quantiles (min, p1, p5, p25, p50, p75, p95, p99, max), histogram with equal-width bins incl. empty bins, try several bin sizes; categorical -> top-N frequencies plus long tail count; datetime -> counts by day, hour-of-day, weekday.
5. **Extremes:** inspect top/bottom 20 rows by magnitude; classify each (real, unit mix, typo, test data, sentinel) before deciding anything.
6. **Relationships:** correlation (linear only, outlier-sensitive; check scatter), group-by comparisons, facet by the likely confounder (source, region, cohort, time).
7. **Reconcile** a headline number to an independent source before building on it.
8. **Write down** findings + open questions + decisions on cleaning; only then model/aggregate.
- 100k+ points: hexbin/alpha/density, not raw scatter. Avoid pie charts; sort bars; zero baseline for bars.
- Look at several raw rows by eye first; small enough to inspect (Ameisen ch4: data is part of the product).

## Robust summaries (Bruce ch1)
| Situation | Use | Not |
|---|---|---|
| Skewed/long-tailed, outliers | median, trimmed mean, IQR, MAD (x1.4826 to compare with SD) | mean/SD |
| Zero-inflated | median/MAD, share of zeros separately (SD 51 on mean 3.9 is meaningless) | mean/SD alone |
| Totals/revenue | mean x n (sum) | median x n |
| Latency/tail | p95/p99, never averages; report n | average of percentiles |
- State percentile method (software differ); p95 needs roughly >=100 samples, p99 >=1,000 (derived: >=5/10 points beyond quantile). Below that report max + count.
- Weighted mean when sample under-represents groups; reweight strata to population.
- Never average percentiles or ratios of ratios; recompute from counts.
- Define rates explicitly: "false positive rate" has two common denominators (negatives vs predicted positives); label confusion-matrix axes.

## Statistical traps (decision-relevant)
- **Effective n = count of the rare event**: 45,000 views but 382 conversions -> wide interval. Report the rare count, not row count.
- **CI is not P(truth in interval)**; use prediction interval for individual forecasts, CI only for averages.
- **Significance != importance**; big n makes trivial effects significant. Always show effect size + interval; "not proven" != "no effect" (Type 2 when n too small).
- **Multiplicity:** 20 tests at 5% -> 64% chance of >=1 false positive. Pre-declare ONE primary metric; correct (Bonferroni = alpha/m) or label exploratory; subgroup fishing finds something every time.
- **Data snooping / vast search:** pattern found after many looks needs a fresh-data retest or a shuffled-target comparison (Bruce ch2).
- **Regression to the mean:** extreme groups selected on a metric drift back without any intervention; compare to a concurrent control.
- **Concurrent control, not prior experience** (before/after across time confounds seasonality, releases).
- **Simpson/confounding:** aggregate trend can reverse inside strata; stratify by the obvious confounder before concluding. Coefficient signs flip with an omitted variable; don't read regression coefficients causally.
- **Selection/self-selection:** ratings, feedback, opt-in cohorts are not the population.
- **Survivorship:** analysing only records still present (churned users deleted, failed jobs missing).
- **No extrapolation** beyond observed range; check inputs sit inside it.
- **In-sample fit validates nothing**; hold out or cross-validate; report train vs held-out error together.
- **Rule-of-thumb test lengths** ("1,000 visitors, one week") are not statistics; size from metric variance.
- **Bootstrap** resamples the unit of independence (rows may be clustered by user -> resample users); doesn't fix small n.
- **Rare event zero count:** bound with ~3/n at 95% (derived).
- **Time-dependent joins:** analysis on "current" dimension values restates history.
- **Percent vs percentage points**; relative vs absolute change; base rate shown beside every ratio.
- **Leakage:** a feature that trivially separates classes (e.g. length, an id range, a post-outcome field) -> check single-feature separability; removing it is not enough, proxies remain (Ameisen ch4). Fit preprocessing/normalisation stats on training split only.
- Active-learning/targeted samples never serve as the eval set; evaluate on a random sample (Ameisen ch4).
- Clusters: scale first; re-run with different seeds and on held-out data; stable replication is the test, K-means finds clusters in noise.

## Reproducible analysis
- One entry point (script/notebook/make target) from raw extract to final numbers; parameters at top (window, as-of date, seed).
- Query pinned: explicit window `[start,end)`, snapshot time or table version recorded in the output; extract saved (hash) or re-pullable deterministically.
- Environment pinned (lockfile, tool versions); notebook kernel = project env.
- Restart-and-run-all in CI or a pre-publish step; output cells cleared or regenerated; notebooks diff-able (strip outputs or pair with a text format).
- Seeds set for every random op (sampling, splits, bootstrap, clustering) AND recorded.
- Number lineage: each quoted figure carries as-of date, filter, n, and source table. Final report = generated from code, not pasted.
- Reusable logic -> module with tests; no copy-paste across notebooks.
- Preprocess once, serialise, re-use (Ameisen ch4) but keep the raw and the transform code.
- Sample and fixture data from production are real data; synthesise or de-identify before committing (privacy rule in SKILL.md).
- Large exploratory pulls: select needed columns only; sample with a seeded hash of the key so the sample is stable across reruns.

## Choosing outputs
- Chart choice: comparison -> sorted bars; trend -> line with consistent time grain; distribution -> histogram/ECDF/box with n; relationship -> scatter/hexbin. Annotate n, period, filter.
- Table beats chart for exact lookups. One message per figure.
- When a result hinges on an assumption, include a sensitivity line (what if outliers excluded / different window).

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Notebook result differs on rerun | restart kernel, run all; diff outputs; grep for `random`/`sample` without seed | hidden state / unseeded -> seed, order cells, extract functions |
| Figure quoted without date/n | scan report for numbers lacking as-of, filter, n | no lineage -> add metadata, generate from code |
| Mean reported for money/latency/durations with outliers | compare mean vs median vs p95; look at max | skew -> median/percentiles, state n |
| "Significant" finding from many cuts | count comparisons in notebook; was metric declared first? | multiplicity -> correct or label exploratory; retest on fresh data |
| Effect vanishes by segment or flips | group by source/cohort/time | confounding/Simpson -> stratify; report per-stratum |
| Model/metric looks too good | train-vs-test gap; permutation importance on held-out; single-feature separability | leakage/proxy -> remove, re-split, preprocess within train |
| Preprocessing fit on all data | grep `fit`/`fit_transform` called before split; scaler on full frame | leak -> fit on train only |
| Group differences with small cells | n per cell; rare-event counts | underpowered -> widen, aggregate, report intervals |
| Same notebook function pasted in 3 places | grep identical function bodies across notebooks | divergent definitions -> module + test |
| Spike at 0 in a metric | value_counts of 0 vs null | sentinel zero (e.g. last-session time recorded as 0) -> null it |
| Trend breaks on one date | plot daily counts; compare pipeline/deploy dates | upstream change not analysis finding -> check lineage before explaining |
| Prod data in committed fixture | grep fixtures/CSV for emails/ids | privacy breach -> remove, rotate history, synthesise |
| Published figure has no script in git | for each figure in the docs, find the committed script that prints it; `git check-ignore` the scripts that do | code in an ignored data folder or a deleted notebook -> move under `src/`, test, regenerate |
| Same figure differs between two docs | grep the number and its neighbours across docs; compare denominators | retyped on different bases -> one script prints it, docs quote that output |
| Free-text data columns printed in a session or log | grep transcripts and logs for note/comment fields | values leaked -> inspect by keys and lengths only |
| Percentiles averaged | grep `mean(p95)`/avg of percentile columns | invalid -> recompute from raw or histograms |

## Pitfalls
- Spending model effort before reading the data; most real gains come from data fixes.
- Cleaning decisions made silently (dropping outliers) and not recorded.
- Comparing groups with different time windows or as-of dates.
- Explaining a pipeline artefact as a business trend.

## Further depth
Bruce ch1 (EDA, robust stats), ch2 (sampling, bootstrap, snooping), ch3 (experiments, multiplicity, power), ch4 (extrapolation, confounders, intervals), ch5 (rare-class metrics), ch6 (permutation importance). Ameisen ch4 (dataset acquisition, leakage, validation sample).
