# Dashboards and UI tables

Table rules in section 4; ops panels link to `monitoring-alerting`. Chart colour from repo `docs/DESIGN.md`; Forge items achromatic.

## 1. Dashboard layout

- **One question per dashboard**; name it in the title ("Is checkout healthy?"). 6 charts max per screen/story (ch29 *(derived)* for apps).
- Reading order: answer first (status/KPI row with delta and context), then trend, then breakdown, then detail table. Top-left = most important.
- KPI tile: value + unit + comparison (vs previous period or target) + sparkline optional. Number alone is uninterpretable. State period and timezone on the dashboard.
- Same metric = same colour, order, format on every panel. Panels in a row share x-axis/time range; one global time-range control.
- Filters: show active filters visibly; default to the most common view; reset button. Filter state in URL for sharing *(derived)*.
- Drill-down: summary -> slice -> raw rows; keep the filter when drilling; the chart point opens the pre-filtered detail (alert links the same way).
- Freshness: show "updated at"; stale data styled as stale; no data != zero.
- Empty/loading/error/partial per panel; one failing panel must not blank the page.
- Density: personal dashboards can be dense; public/client ones comfortable. Mobile: single column, KPI first, collapse breakdowns (CollapsibleCard-like), no hover.
- Reduce chart junk but keep context: reference line per time chart (target, SLO, budget) (ch23).

## 2. Personal/app dashboards (spend, health, habits)

- Lead with progress against a goal; secondary = trend; tertiary = breakdown.
- Period toggles (week/month/year) change aggregation, not just range; keep the previous period as ghost comparison.
- Tag-based data: breakdown charts must partition (see `charts.md` section 8).
- Celebrate nothing decorative; streaks and badges only if they encode data.
- Rolling averages for noisy series; show raw too.

## 3. Ops dashboards

Layout: top row user-facing symptoms; middle causes/saturation; bottom per-dependency detail. Dashboards are for orientation after an alert; alerts do the paging (`monitoring-alerting`).

| Row | Panels |
|---|---|
| Symptom | Request rate, error ratio, latency p50/p95/p99 (success and failure separated), SLO budget |
| Saturation | Queue depth/lag, pool use, CPU/memory/limit proximity (serverless: duration and memory vs limit) |
| Freshness | Last success per job; pipeline lag; model/data staleness |
| Dependencies | Upstream error/latency per dependency |
| Release | Deploy markers on every time chart |

- **Latency:** percentile lines, or heatmap of the latency histogram over time; ECDF for a chosen window. Mean +/- SD misleads on skewed metrics (ch8-9). A percentile line needs enough samples: p95 meaningless under ~100 requests per bucket, p99 under ~1000 *(derived)*.
- **Errors:** ratio and absolute count; ratio alone hides 1-of-1 events.
- **Traffic:** show next to errors to separate "errors up" from "everything up".
- **SLO panels (Majors ch12-13):** event-based SLI (good events / eligible events; slow 200 counts bad); rolling 30-day window, not calendar; show remaining budget and burn rate with short and long windows (lookahead window ~1/4 of alarm horizon); budget as bar/line with 100% reference; a brownout burns only bad requests.
- **Dimensions:** group-by on high-cardinality fields belongs in query exploration (event-level), not pinned panels; dashboards can only show dimensions someone predicted (Majors ch2-3).
- **Deploy markers** and feature-flag changes as vertical annotations.
- **Thresholds on charts:** draw the alert threshold line so the panel matches the alert.
- **Colour:** status colours only for state; keep series colours separate; not green/red alone.
- **Time:** one shared range; relative ("last 6h") and absolute pickers; UTC vs local stated. Bucket size explicit and tied to range (too coarse hides spikes, too fine = noise).
- **Aggregation traps:** averaging percentiles across instances is wrong; merge histograms or compute from raw events. Rates from counters need reset handling.
- Managed platform: skip host panels; keep end-to-end checks and resource-limit proximity.

## 4. UI tables

Rules (Wilke ch22):
- No vertical rules. No rules between data rows (header separator and outer frame OK; row aid = subtle shading).
- Text columns left-aligned; numeric columns right-aligned with equal decimals and tabular figures; header alignment matches its column; single-character columns centred.
- Header set off by tone/weight; sticky header for scroll.
- Units in the header, not repeated in cells; negative convention consistent.
- Uppercase tracked headers per house style (Forge).

Decisions:
| Decision | Default | Upgrade trigger |
|---|---|---|
| Rows | Paginate or virtualise by count (~100+ rows) | Infinite scroll only if no need to find position/count |
| Sort | Click header; default sort stated and visible; stable secondary sort | Multi-sort |
| Filter | Column filters for known fields; search for free text | Saved views |
| Selection | Checkbox column; bulk actions confirm with count | Select-all-across-pages needs explicit wording |
| Mobile | Card list per row, or horizontal scroll with frozen first column | Priority columns |
| Edit | Inline for single fields; sheet/dialog for multi-field | |
| Totals | Footer row, separated | |
| Empty | Say why (no data vs filtered out) with clear-filters action | |
- Numbers sorted numerically not lexically; dates by value; locale-aware collation for text.
- Truncated cells: full value on tap/focus; truncating identifiers silently makes them unusable.
- Row actions: visible on touch, hover-reveal only on pointer *(derived)*.
- Accessibility: real table semantics (`th scope`), sortable header announces state, focus order follows reading order, selection announced; virtualised lists keep row count/index announced.
- Server-side: stable pagination (keyset on a unique key) so sorting/inserts do not skip or repeat rows; total count cost-aware.
- Table beside chart: a chart's accessible alternative; same numbers, same formatting.

## Pitfalls

- Dashboard built around available data, not a question: 30 panels, none answers anything.
- Alert threshold differs from the panel line: responder disagrees with the pager.
- Percentiles averaged across hosts.
- Calendar-month SLO window resets budget and hides a burn.
- Panels with different time ranges compared by eye.
- Auto-refresh that resets scroll, filters, or open tooltips.
- Table sorted on formatted strings ("$1,000" before "$200").
- Right-aligned text and left-aligned numbers.

## Detect

| Symptom | Check | Cause -> fix |
|---|---|---|
| Dashboard with no title question or period | Read header; grep for range/timezone label | Add question, period, timezone |
| KPI number with no comparison | Inspect tiles for delta/target | Add previous-period or target |
| Latency panel uses `avg` | Grep panel queries for `avg`/`mean` on duration | Percentile or histogram |
| Percentile of percentiles | Grep `avg(p95)`, `mean` over quantile series | Merge histograms |
| No deploy markers | Check annotations config | Add release annotations |
| Panel line != alert rule | Diff threshold constants between dashboard and alert | One source of truth |
| One panel error blanks page | Throttle/kill one query; observe | Per-panel error boundary |
| Stale data presented as live | Stop the feed; observe | Add updated-at and stale style |
| Auto-refresh resets state | Refresh while a filter is set | Keep state in URL/store |
| Table with `border-b` on every row, `border-r` per cell | Grep table cell classes for borders | Remove, use header rule |
| Numbers left-aligned or ragged decimals | Grep numeric cells for `text-left`; check `tabular-nums`, `toFixed`/format | Right-align, fixed decimals |
| Sorting formatted text | Check sort comparator input type | Sort on raw value |
| Offset pagination on mutable list | Grep `OFFSET`/`range(` in list query | Keyset pagination |
| Unnamed sortable header | Check `aria-sort`, button semantics | Add |
| Mobile table overflows | Screenshot at 360 px | Card layout / frozen column |
| Hover-only row actions | Grep `group-hover` with no focus/touch path | Always visible on touch |
| Select-all ambiguity | Inspect copy/count | Show "N selected of M" |

## Further depth
Wilke ch22 (tables), ch21, ch23, ch29; Majors ch2-3 (dashboard limits), ch12-13 (SLO display); Bruce ch1 (distribution summaries). Siblings: `charts.md`, `playbooks-charts.md`; `monitoring-alerting`.
