# Comparing numbers (statistics for engineers)
The gates are in `SKILL.md`. This file holds thresholds, defaults and failure signatures. Sources: Bruce et al. (PS) ch1-5; Kleppmann ch2; Fregly ch13/16; Huyen ch9.

## Choose the summary
| Data | Report | Never |
|---|---|---|
| Latency, durations, sizes (long right tail) | median + IQR or MAD + n; p95/p99 when a tail matters | mean alone; mean of per-run p99s |
| Totals, cost, capacity, throughput | mean (times count = total) | median (loses the total) |
| Zero-inflated or sentinel-heavy (error 0, last-session 0) | split zeros from positives; MAD over SD | SD of the raw column (PS ch3 example: SD far above any real spread) |
| Rates (error, conversion, flip) | count/n with Wilson interval | normal-approx interval at small n or near 0/1 |
- Trimmed mean (10-20%) when median is too coarse. MAD x 1.4826 ~ SD for normal data only.
- Percentile definitions differ across tools (interpolation, rank rule). State method; use one implementation for before and after.
- Outliers: investigate before dropping. In PS they were unit mixes, partial records, typos, sentinels. Keep a count of dropped points and the rule.
- Normality is the last assumption to grant; raw timings are long-tailed. Means of many runs approach normal; single timings do not.

## Percentiles
- Sample floor *(derived)*: p95 needs >= ~100 samples, p99 >= ~1,000 (>= 5 / >= 10 points beyond the quantile). Fewer: report max, count, and the sorted tail; do not print p99 from 50 points.
- Never average percentiles across hosts, windows or runs. Merge raw samples or histograms with fixed buckets, then take the percentile (Kleppmann ch2).
- Measure at the client or load generator: server-side time omits queueing (Kleppmann ch2). Load generators that wait for the previous response before sending hide queueing (coordinated omission) -> use open-loop arrival rate.
- Tail amplification: a request fanning out to N backends waits for the slowest; P(at least one slow) = 1 - (1-q)^N. 100 calls at 1% slow -> 63% of requests hit a slow one *(derived arithmetic)*.
- Failed and successful requests separately; fast errors flatter the distribution.
- Plot the distribution (histogram or ECDF, log x-axis for latency); two modes mean two populations (cache hit/miss, cold/warm), not noise.
- Percentile of a ratio, or of per-user means, is a different quantity than of requests. Say which.

## Noise floor and repetition
- Run A/A first: same build vs itself, interleaved. The spread is the smallest effect you can claim. Set CI gates from it, not from a fixed 5%.
- 5-10 interleaved repetitions minimum (ABABAB), randomised order if drift suspected. Sequential blocks confound with thermal state, cache, background load, time of day.
- Concurrent control always; "prior experience" and last week's number are not baselines (PS ch3).
- Report: median, spread, n, environment (hardware, power plan, build type, input size), and the A/A floor.
- First runs are a different population (JIT, page cache, connection setup, model load): drop or report separately; never mix.

## Intervals and comparing two things
- Interval on the difference or ratio, not "do the error bars overlap". Overlapping 95% intervals can still be a significant difference; non-overlap is sufficient, not necessary (PS ch3; Wilke ch16).
- Bootstrap CI (default for non-normal metrics): resample the observed units with replacement, recompute the statistic >= 1,000 times (10,000 for tails), take the 2.5/97.5 percentiles. Resample the unit of independence (user, session, test case, cluster), not rows, when rows correlate. Bootstrap shows sampling variability; it cannot invent information that n is too small to hold (PS ch2).
- Paired design beats unpaired whenever the same inputs run on both versions: bootstrap the per-input differences. Variance drops sharply when input-to-input spread dominates.
- Ratio of medians or median of per-pair ratios for speedups; report as "x% faster, interval". Geometric mean for ratios across benchmarks.
- SE shrinks with sqrt(n): 4x samples for half the width. If the interval is too wide, say so and add data; do not squint.
- A CI for the mean is not where individual values fall. For a single prediction, ETA or latency forecast use a prediction interval (PS ch4); for an average, a confidence interval.
- Confidence interval is not "95% chance the truth is inside"; it is a procedure property. Do not narrate it that way.
- Permutation test when there is no distributional comfort: shuffle labels, recompute difference, p = share of shuffles at least as extreme.
- Not significant is not equal. "No effect proven" with a wide interval means unknown (type-2, too little n). Report the interval so the reader sees what is ruled out.
- Significant is not important: with big n, trivial effects clear 0.05. Always give effect size beside p. Decide the minimum effect that matters before the run.

## Rare events
- Effective sample size = count of the rare event, not rows. 45,000 views with 382 conversions is a 382-event sample (PS ch3). Size tests on events.
- Zero events in n trials: upper 95% bound ~ 3/n (rule of three, *derived*). Never report "0%".
- Survival: (1-p)^n; 0.98^200 = 1.8% *(PS ch2)*.
- Rates: define numerator and denominator. "False positive rate" means FP/negatives in one convention and FP/predicted-positives in another; label confusion-matrix axes (PS ch5). Precision depends on prevalence; quote at production prevalence.
- Small-sample rate intervals are asymmetric: TPR 0.9 with n=30 -> Wilson ~0.74-0.97, not +/-0.1 symmetric. Quote the Wilson lower bound.

## Experiments (A/B, benchmarks on users)
- Declare before the run: one primary metric, minimum effect, alpha, power, n or duration, stopping rule, analysis unit. Post-hoc metric choice is researcher bias (PS ch3).
- Randomise at the unit that interacts (user, not request, if a user sees both arms). Assignment must be sticky and logged. Check sample-ratio mismatch (observed split vs designed, chi-square) before reading any result; mismatch = broken assignment or logging.
- Power: four linked quantities (n, effect, alpha, power); fix three, solve one. Defaults alpha 0.05 two-sided, power 0.80.
  - Two proportions, 50% base, 10-point lift: ~385/arm. Base-rate dependent; always recompute.
  - 1.1% -> 1.21% (10% relative): ~117k/arm one-sided; 1.1% -> 1.65%: ~5.5k/arm (PS ch3, recomputed).
  - Paired binary (McNemar), 80% power: net 10 points needs ~80 cases only if ~10% flip all one way; ~155 at 20% flip share, ~230 at 30%, ~310 at 40%; net 3 points needs ~1,700-3,500.
  - Power by simulation when unsure: build the data-generating process with assumed rates, add the effect, resample, repeat, count significant runs.
- "1,000 visitors / one week" is folklore (PS ch3). Duration from variance and weekly cycles: full weeks, not partial.
- Peeking: stopping at the first p<0.05 inflates false positives. Fixed horizon, or a sequential method chosen in advance with its boundaries.
- Multiplicity: 20 independent tests at 5% -> 64% chance of >=1 false win. Bonferroni alpha/m for few comparisons; pre-specify subgroups; treat unplanned subgroup findings as hypotheses and re-test on fresh data.
- Winner's curse and regression to the mean: the best of many variants, or a group picked for extreme values, will look worse next time. Re-test winners on fresh data; do not credit an intervention applied to the worst performers without a control.
- Simpson's paradox: aggregate direction reverses within strata when the mix changes between arms (device, region, new vs old users, input size). Compare within strata and check that arm mix is equal; report both.
- Confounding: regression coefficients flip sign with omitted or correlated variables (PS ch4). Do not read coefficients causally.
- No extrapolation: valid inside the tested range. Tiny-input benchmarks do not scale (Fregly ch14); a model fit outside range can give impossible values.
- Proxy metrics (LLM judge, clicks, synthetic latency): validate against the true variable on a sample before trusting them (PS ch3).
- Novelty and primacy effects: run past the first-exposure bump. Guardrail metrics (error rate, latency, cost) are checked in every test.
- Consent and user-facing manipulation: see `privacy-consent`.

## Archetypes
| Question | Design | Statistic |
|---|---|---|
| Is v2 faster than v1 on a benchmark | interleaved paired runs, same inputs | bootstrap CI of median per-pair ratio, vs A/A floor |
| Did the deploy change p99 | before/after windows with load matched, plus canary arm | merged-histogram percentile, bootstrap by time block |
| Does variant B convert better | randomised sticky split | two-proportion interval on difference, power set up front |
| Is model/prompt B better on eval set | same cases, paired | McNemar or paired bootstrap; flip share reported |
| Did the metric "improve" after intervention on the worst users | needs a control | difference-in-differences or randomised holdout |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| "X is 12% faster" with no n or spread | read the PR text, bench output | single run -> rerun interleaved, report interval and A/A floor |
| Dashboard/report p99 equals average of per-pod p99 | inspect query: `avg(` over percentile columns | averaged percentiles -> aggregate histograms/raw |
| p99 reported, fewer than ~1,000 samples | count rows behind the quantile | quote max and count instead |
| Bench loop reuses the same input or result is discarded | grep bench for constants, unused return values | optimiser removed work -> consume result, vary inputs |
| Two runs separated by hours/days compared | timestamps in artefacts | environment drift -> interleave |
| CI perf gate with fixed threshold (e.g. 5%) and flaky | gate history: failures without code change | threshold under noise -> derive from A/A spread, require N consecutive |
| A/B result declared on a stated "trend" or after peeking | analysis notes, run log | no stopping rule -> fixed horizon or sequential plan |
| 10+ metrics, one significant | count comparisons in the report | multiplicity -> correct, or re-test winner |
| Treatment applied to worst cases shows gains, no control | design section | regression to the mean -> add control |
| Arm A and B differ in device/region mix | group-by on assignment table | Simpson risk -> stratify |
| Arm counts differ from designed split by more than chance | chi-square on counts | sample-ratio mismatch -> fix assignment/logging, discard result |
| Percentile computed from histogram with coarse buckets | bucket boundaries around p95 | bucket error larger than effect -> finer buckets near target |
| Speedup shown on small input only | input sizes in benchmark | extrapolation -> test production sizes |

## Further depth
PS ch2 (sampling, bootstrap, CI), ch3 (experiments, power, multiple testing), ch4 (prediction intervals, confounders), ch5 (rate definitions). Kleppmann ch2 (percentiles, tail amplification, computing percentiles sidebar). Wilke ch16 (uncertainty visualisation). Fregly ch13 (CI regression), ch16 (percentiles at volume).
