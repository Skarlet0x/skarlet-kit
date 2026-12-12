# Charts: choosing, encoding, verifying

Scope: every screen that draws data, personal tools included (integrity applies; aesthetics only for client-facing work). Triage order: **wrong** (maths, missing scale) > **bad** (misleads perception) > **ugly** (taste) (Wilke ch1).
**Colour authority:** chart colour comes from the repo's `docs/DESIGN.md` (Data visualisation section: palette, series order, number formats). The achromatic house palette applies to Skarlet Forge items only; `design-preferences` SKILL.md has the palette.

## 1. Choose by question

| Question | Default | Fallback | Avoid |
|---|---|---|---|
| Amount per category | Sorted horizontal bars | Dot plot when zero hides the message | Pie, 3D, bubble size |
| Change over time | Line | Columns for few discrete periods | Area off zero; smooth without raw points |
| Split of one whole | Bars of shares; pie only for a simple fraction of a small whole | 100% bar + 50% line (2 parts) | Overlapping tags in one pie |
| Parts over time | Small multiples | Stack only if sum is meaningful and 2-4 segments | Many-segment stacks |
| Relationship | Scatter | Connected scatter + direction cue | Bubble as sole carrier |
| Before/after, plan/actual | Slopegraph (few) or scatter + x=y line | Paired bars on one scale | Separate scales |
| Spread | ECDF (skewed), strip/jitter (small n) | Histogram (try widths), boxplot | Mean +/- SD; violin on sparse data |
| Vs target | Bars/dots + reference line | | Gauges |
| Many cats x periods | Heatmap (pattern only) | Small multiples | Rainbow |
| One number | Number + delta + context | | A chart of one value |

- Position on a common baseline > length > angle/area > colour intensity. Spend the best channel on the main comparison.
- Two chart types fit: take the one with no legend.
- Raw/near-raw first; derived (percent change, index) after (ch29). One point per chart.

## 2. Type rules (non-obvious only)

- **Bars:** from zero; sort by value unless natural order (month, age band); horizontal for long labels; few bars: print values, drop axis; values outside the bar end lengthen it. Bar showing change states its baseline ("change from X"). Bar on log axis starts at 1; magnitudes-spanning amounts get dots with label beside the dot (ch6, ch17).
- **Dots:** only honest way to truncate; state axis range.
- **Grouped bars:** the variable on x decides which comparison is easy; alternative is one small panel per subgroup (no colour legend; fits achromatic).
- **Stacked:** sum must be a real quantity (spend, calories, counts), never medians/rates/percentages. Inner segments sit on shifted baselines: put the compared segment on the baseline. Test: segments sum to whole (ch6, ch10).
- **Pie:** message = simple fraction (half, third, quarter) of one small whole. Fails for comparing parts or several periods. Order by size, no 3D. Slices must partition one denominator (ch10-11, ch26).
- **Line:** drop dots when dense, keep when sparse or uneven; direct-label line ends; missing period = gap, not zero or interpolation *(derived)*; y from zero only if magnitude is the message (ch13).
- **Area:** only from zero (ch13, ch17).
- **Scatter:** equal scales when units match; transparency first for overlap; x=y line for paired same-unit.
- **Heatmap:** row/column order is a story choice, state it; monotonic lightness ramp; cells need area to carry colour (ch2, ch6).
- **Distributions:** equal bins, try several widths, show empty bins; density estimates invent impossible tails on bounded data (negative calories/durations) and mislead with few points; right-skewed metrics (latency, tokens, cost) = ECDF or log axis; ECDF reads p50/p95 directly; state percentile method (ch7-9; Bruce ch1).
- **Small multiples:** shared axes (else say so in caption); logical panel order; same category order and style in every panel; show one simple panel before the grid (ch21, ch29).

## 3. Axes and scales

| Decision | Rule |
|---|---|
| Zero | Bars/areas from 0; dots/lines free |
| Log | Ratios, multiplicative growth; 1 is midpoint; axis title = variable name (state base) |
| Same units | Equal scale both axes |
| Aspect | Chosen so the relevant difference is visible; flat charts hide change |
| Dual y-axis | Avoid *(derived)*; stacked panels sharing x, or connected scatter |
| Polar | Cyclic data only (hour, weekday) |
| Missing | Gap *(derived)* |
Set the domain explicitly; library auto-fit starts bars off zero. Numeric axis titles carry unit; omit only when labels self-explain (ch3, ch22).

## 4. Colour

Three jobs: distinguish, represent, highlight (ch4). Most charts need only highlight.
- **Forge items:** grey baseline, emphasis by white/lightness; series by direct label, marker shape, line weight. Lightness gives ~3-4 steps clearing 3:1 on near-black *(derived)*; more series: small multiples or highlight-one. Red reserved; over-budget = position + reference line + text.
- **Other repos:** colour-vision-safe qualitative palette (Okabe-Ito class; name, do not paste hex).
- Qualitative: 3-5 categories OK; 8+ = direct labels, colour only for coarse grouping; equal salience.
- Sequential: monotonic lightness, light=low on light ground (dark ground: lighter reads as more *(derived)*).
- Diverging: only with a real midpoint (target, zero, 100), balanced arms, light centre.
- Highlight: grey all, one accent.
- Safe palette is not enough: thin lines and small points still blur; add shape/direct labels, test in simulator (ch19). ~8% of men have CVD.
- Light shade for fills, dark shade of same hue for lines/text (ch20). No large saturated fills.
- Same category = same colour and order on every screen (theme map, not per-chart).

## 5. Labelling

- Title = the point ("Dining out doubled in March"), one title only (ch22).
- Direct-label line ends/clusters; legend only if needed, entries in visual order (auto-legends sort alphabetically) (ch20).
- Light sparse gridlines perpendicular to key variable; at least one reference line (zero, target, budget) (ch23).
- Text at device size, label text >= body text *(derived comparison)* (ch24).
- Solid fills/markers; dashes alone do not key a series (ch25). No 3D (ch26).
- Annotate explanatory events inside the chart *(derived)*.
- Consistent decimals, locale separators, unit with value.

## 6. Uncertainty

| Audience | Show | Avoid |
|---|---|---|
| Lay | Frequency framing "7 of 10 runs"; ~10 dots, not 50 | Bare % on a bar |
| Technical | Interval/band; caption states level and n; raw points beside | Unlabelled error bars |
| Comparing | Interval on the difference | Overlap of two bars as significance test |
- SD = spread; SE/CI = precision; n shrinks SE/CI, not SD. Bars+SE shows neither well: prefer points + interval.
- Nested levels (50/95) prevent reading the bar as min/max.
- Per-item forecasts need prediction interval, wider than CI of mean (Bruce ch4) *(derived)*.
- Small n: plot every point (ch9, ch16).

## 7. Time series

- Smoothing window sets what survives; state method and window, raw points underneath, try several. Trailing lags; centred cannot be live. Noisy daily data default: 7-day average over faint raw points (ch14) *(derived default)*.
- Trend: stated form over default smoother; exponential: straight line on log-transformed data + log axis, not nonlinear fit on raw.
- Goal = reference line; say ceiling vs floor.
- Weekly/hourly cycles: plot per cycle or detrend (Bruce ch2: rates vary by time of day).
- Two responses: stacked panels sharing x, or connected scatter + direction cue (order vs direction confuses readers).
- Cumulative lines hide recent change: also show the rate.

## 8. Proportions decision

1. One whole, simple fraction, few parts: pie / single stacked bar.
2. Compare parts or many parts: sorted bars.
3. Over time, sum meaningful, 2 segments: stack; more: small multiples.
4. Over time, rates/medians: lines.
5. Overlapping tags: bars per tag, overlap noted; mosaic/treemap only if every variable covers all observations and values printed.
6. Share + absolute: partial densities with grey total (ch10-11).

## 9. Overplotting

Order: transparency, small disclosed seeded jitter, 2D binning above ~100k, contours for <=3 groups, else panel per group. Rounded data pile up: say so (ch18).

## 10. Small screens

- No hover: tap-to-reveal readout above finger, or direct labels *(derived)*.
- Targets >= 44 px *(derived)*; roll long tail into "other (n)" with drill-down.
- Dense chart: fullscreen/landscape, not shrunk desktop.
- Reduced motion: no animated transitions. Provide table alternative.

## 11. Accessibility

Not colour alone; marks 3:1, text 4.5:1 *(derived)*; greyscale + CVD simulation pass; one-sentence text alternative plus data table; keyboard reach for interactive; 200% zoom no overlap; no flashing. See `a11y-contrast` (Charts).

## 12. Code structure

- Transforms (aggregate, bucket, smooth, bin) = pure tested functions apart from rendering; component takes typed transformed data + theme from DESIGN.md tokens (ch28 *(derived)*).
- Seed jitter; data + transforms reproducible from inputs.
- Tests: segments sum to whole; sort order; zero baseline; empty, one-point, long-label, locale, timezone-boundary cases.
- Share image: PNG at device-pixel ratio, since JPEG smears thin lines; convert last. Thousands of points: canvas over SVG DOM *(derived)* (ch27).
- Empty/loading/error/partial states are chart states; no data != zero.

## 13. Archetypes

| Use case | Default | Upgrade |
|---|---|---|
| Spending by category | Sorted horizontal bars, top N + "other" | Monthly small multiples, budget line |
| Spending over time | Monthly columns + budget line | Rolling avg, annotated one-offs |
| Weight/calories | Raw dots, 7-day line, goal line | Weekly change bars, target band |
| Habit streak | Calendar heatmap, sequential ramp | Per-weekday multiples |
| Eval comparison | Dots + CI per version | Interval on difference, paired slopegraph |
| Latency | p50/p95/p99 lines + ECDF | Latency-histogram heatmap |
| Funnel | Sorted bars with step conversion | Cohort multiples |

## Detect

| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Pie/stack totals != 100% | Grep chart data builders for tag/label joins; unit test sum | Overlapping categories -> bars per tag or one-category model |
| Bars exaggerate small change | Grep axis config: `min`, `domain`, `beginAtZero:false`, `scale` on bar/area | Auto-fit or truncation -> zero baseline or dots |
| Mean/SD on latency, tokens, cost | Grep `avg(`, `mean`, `stddev` in dashboard queries | Skew -> percentiles/ECDF/log |
| Two-series chart, two y scales | Grep `yAxisId`, `secondary`, `twin` | Dual axis -> stacked panels |
| Series colour hard-coded per chart | Grep hex/colour literals in chart components | No theme map -> central palette from DESIGN.md |
| Red+green only distinction | Grep `green`/`red` pairs in series colours; run CVD sim | Add shape/label/lightness |
| Rainbow/jet ramp | Grep colormap names (`jet`, `rainbow`, `hsl` sweeps) | Monotonic-lightness ramp |
| Legend alphabetical vs line order | Render, compare legend to line-end order | Direct labels |
| Error bars with no caption | Grep `errorBar`/`yerr`/`band`; read caption | State level, n, SD vs SE |
| Smoothed line, no raw | Grep `smooth`, `moving`, `rolling`, `tension` | Add raw points, state window |
| Gap drawn as zero or interpolated | Test data with missing day | Null-preserving transform, `connectNulls` off |
| Tiny text on phone | Screenshot at 360-390 px | Font below body size -> raise |
| Hover-only tooltips | Grep `onMouseEnter`/`mouseover` with no touch path | Add tap handler |
| Chart logic inside component | Grep `reduce(`/`groupBy` in render files | Extract pure transform + test |
| Chart title says "chart showing" | Grep titles | Rewrite as claim |
| Dashed line only series key | Grep `strokeDasharray` | Add label/marker |
| Bar on log axis starting at 0 | Grep `log` scale with bar type | Start at 1 or use dots |

## Further depth
Wilke ch4, ch19-20 (colour), ch6, ch10-11, ch17 (amounts, ink), ch13-14 (time), ch16 (uncertainty), ch21-24, ch28-29; Bruce ch1-2 (distributions, sampling). Siblings: `dashboards-and-tables.md`, `playbooks-charts.md`; `monitoring-alerting` for ops panels.
