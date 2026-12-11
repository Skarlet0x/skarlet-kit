# Playbooks: charts, dashboards, tables

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Colour for all playbooks: read repo `docs/DESIGN.md` Data visualisation section first; Forge items achromatic (`charts.md` section 4).

## 1. Choose a chart for a question
**Goal:** one chart type justified by the reader's question.
**Inputs:** question as a sentence; data shape (categories/time/pairs/distribution), count of series and points; audience (lay/technical); device.
1. (order matters) Write the takeaway sentence, before choosing a type. Default: this is the title.
2. Classify the data: amounts, time, parts of whole, relationship, distribution, paired.
3. Pick from `charts.md` section 1 table; if two fit, pick the one needing no legend.
4. Series > 4 (Forge) or > 5 (others): small multiples or highlight-one.
5. Check scale: bar/area -> zero; ratios/magnitudes -> log or dots.
6. Check overlap: tags overlapping -> not pie/stack.
**Checks:** after 3, can the reader read the takeaway in 5 s; after 5, ratio of marks = ratio of values.
**Mistakes:** picking by library gallery -> start from question; 3D/pie by habit -> table.
**Done when:** chart type, takeaway title, scale choice and rejected alternative are written in the PR/comment.
**Sources:** Wilke ch5-6, ch10-12.

## 2. Build a spending-by-category chart
**Goal:** accurate breakdown of spend per category for a period.
**Inputs:** transaction schema (is a transaction one category or many tags?), currency, period, income/refund sign convention, budget per category if any.
1. (order matters) Decide the whole: expenses only; refunds net or separate (state); transfers excluded.
2. (order matters) If a transaction can carry several tags: do not pie. Either enforce one primary category or show bars per tag with "tags overlap" note.
3. Write pure function `spendByCategory(txns, period) -> {category, total}[]` sorted descending; top N (6-8) + "other (k)" with drill-down; test totals equal sum of transactions (the whole).
4. Chart: horizontal bars from zero, value and percent printed on bars, axis dropped. Pie only if message is "one category is about half".
5. Budget: reference tick/line per bar; over-budget shown by position + text ("+EUR 40"), not red-only (Forge: red reserved).
6. Over time: month-over-month small multiples with shared axis, same category order.
7. Format: locale currency, equal decimals, tabular figures; period and timezone boundary stated.
8. States: empty period, one category, all-refund, long category name, huge outlier.
**Checks:** sum of bars + other = period total (test); category colour/order same on all screens; works at 360 px.
**Mistakes:** double-counted tags -> partition test; alphabetical order -> sort by value; "other" bigger than top bar -> split further; negative totals hidden -> show and label.
**Done when:** tests pass for sum, sorting, empty and tie cases; screenshot at phone width reviewed; table alternative exists.
**Sources:** Wilke ch6, ch10-11, ch21-22.

## 3. Build a progress-over-time chart (calories, weight)
**Goal:** show trend toward a goal despite daily noise.
**Inputs:** daily data with gaps?, unit, goal (target value, direction, date), measurement noise, week boundary convention.
1. Plot raw daily values as small solid dots (faint); missing day = no dot.
2. Add 7-day trailing average line (state "7-day average"); leading days with <4 observations omitted (derived); window a named constant.
3. Goal as horizontal reference line labelled with value; ceiling vs floor stated. Calories: daily intake vs target bars from zero are fine; weight: line with y-range fitted to data (not zero), range stated.
4. Direct label latest value and delta from start/last week; title states the point ("Down 1.2 kg in 4 weeks").
5. Skip trend extrapolation unless you state the method; if used, linear fit with interval.
6. Range toggle 4w/12w/all; smoothing window fixed per range, stated.
7. Lay uncertainty: avoid false precision (1 decimal max for weight); no forecasts as dates without interval.
8. Pure transform `movingAverage(points, window)` unit-tested incl. gaps, one point, timezone day boundary.
**Checks:** line break on gaps; first/last values match table; contrast marks 3:1.
**Mistakes:** interpolating gaps; area fill on non-zero axis; centred average on live data; y-axis zero squashing weight change; ignoring weekly cycle (compare same weekday).
**Done when:** tests for transform; raw+smooth both visible; goal line present; caption/legend states window.
**Sources:** Wilke ch13-14, ch17, ch23; Bruce ch2.

## 4. Build an ops/latency dashboard
**Goal:** orient a responder in 30 s after an alert.
**Inputs:** the SLO and alert rules (thresholds), request metric names, dependencies, deploy events, platform limits.
1. Write the question: "Are users hurt, where, since when, after which change?"
2. Top row: SLO status (budget remaining, burn short/long), error ratio, p50/p95/p99, traffic. Event-based SLI, 30-day rolling.
3. Latency: percentile lines from histogram data; success and failure separate; add latency-histogram heatmap or ECDF for the window. Check sample count per bucket supports p95/p99.
4. Saturation row: queue lag, pool, resource-limit proximity; freshness row: last success per job.
5. Dependencies row: error/latency per upstream.
6. Annotations: deploys, flag changes, incidents on every time chart.
7. Draw alert thresholds on the same charts; read thresholds from the same config as alerts.
8. Shared time range, UTC stated, explicit bucket size, relative+absolute picker; drill link to pre-filtered query.
9. Per-panel loading/error/stale; "updated at".
10. Skip host/infra panels on managed platforms.
**Checks:** inject a slow endpoint or error burst and watch every relevant panel move; kill telemetry and confirm "no data" shows as stale, not flat zero.
**Mistakes:** `avg` latency; averaged percentiles; calendar window; panels for every metric; no deploy markers; unlabeled units (ms vs s).
**Done when:** a fault drill is diagnosed from the dashboard alone to the right row; thresholds match alerts.
**Sources:** Majors ch2-3, ch12-13; Wilke ch8-9, ch23; `monitoring-alerting`.

## 5. Show uncertainty to lay users
**Goal:** reader forms a correct sense of "how sure".
**Inputs:** what is uncertain (estimate, forecast, model confidence, pass rate), sample size, available repeats.
1. Name the quantity in plain words ("passed 7 of 10 runs").
2. Convert probabilities/percent to counts out of ~10 (or 100 for tiny rates); render as a row of 10 dots/squares, k filled.
3. For ranges: "likely between A and B"; shade a band with a one-line caption; graded inner/outer bands if both needed.
4. Small n: say "only n = 8" and show all points; no one-decimal precision.
5. Comparisons: show the difference with its range; do not say "no difference" because ranges overlap.
6. Forecast: prediction interval, not the interval of the mean.
7. Model/LLM confidence: only show if calibrated (check against outcomes); else show categories ("low/medium/high") with behaviour attached.
8. Provide a technical tooltip/detail with level, n, method for experts.
**Checks:** ask a non-expert to restate; confirm every band states meaning.
**Mistakes:** 95 shown as certainty; 50-icon arrays; error bars unlabelled; SD vs SE mix.
**Done when:** caption states level, n, method; frequency framing used; copy reviewed.
**Sources:** Wilke ch16, ch9; Bruce ch2, ch4.

## 6. Make a chart accessible and colour-blind safe
**Goal:** chart readable without colour discrimination, at size, by keyboard and screen reader.
1. Choose palette: repo DESIGN.md; else Okabe-Ito class. Forge: achromatic (lightness, shape, weight).
2. Add redundant coding: marker shapes for series, direct labels at line ends, position; dashes alone do not key a series.
3. Contrast: marks vs ground >= 3:1, text >= 4.5:1 (compute with the `a11y-contrast` script); dark lines/text, light fills.
4. Simulate: greyscale and protan/deutan/tritan; confirm series still separable; thin lines thicker or labelled.
5. Legend order = visual order or remove legend.
6. Text size >= body at 360 px; test 200% zoom.
7. Add text alternative: one-sentence summary + data table reachable in the same view.
8. Interactive: keyboard focus on points/regions, visible focus, tap alternatives to hover, reduced-motion respected.
9. Live updates: polite announcements, throttled.
**Checks:** screenshot through simulators attached to PR; automated contrast on tokens.
**Mistakes:** relying on a safe palette alone; red/green status; opacity reducing contrast; tooltip-only values.
**Done when:** simulator images reviewed, contrast numbers recorded, table alternative present.
**Sources:** Wilke ch19-20, ch24; `a11y-contrast`.

## 7. Design a data table
**Goal:** scannable, sortable, accessible table.
**Inputs:** columns with data type, row count, interaction needs, mobile need.
1. List columns by priority; types decide alignment (text left; numeric right, equal decimals, tabular figures; headers match).
2. Rules: header separator only; no vertical rules; no row rules; subtle shading if row aid needed.
3. Units in header; format values locale-aware; consistent negatives.
4. Sort on raw values; stable secondary sort; show default sort and direction.
5. Pagination: keyset on unique key; virtualise above ~100 rows; show count.
6. Filters/search; active filters visible; empty state explains cause.
7. Selection and bulk actions: state counts; confirm destructive.
8. Mobile: cards or frozen first column + horizontal scroll; actions visible without hover.
9. A11y: table semantics, `aria-sort`, focus order, announced selection.
10. Tests: sort by number/date, stable order, empty, long text, locale, 1 row.
**Mistakes:** formatted-string sort; offset pagination on live data; truncating IDs; hover-only actions.
**Done when:** tests pass; screenshots at desktop and 360 px; a11y checked with keyboard-only use.
**Sources:** Wilke ch22; `dashboards-and-tables.md`.
