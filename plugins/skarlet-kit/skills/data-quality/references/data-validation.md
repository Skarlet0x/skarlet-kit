# Data validation: tests, contracts, reconciliation, signals vs quality, quarantine

Baseline tests (unique, not-null, referential, accepted values, freshness, reconciliation) and the other gates are in `SKILL.md`.

## Where to validate (ordering)
1. **Boundary/ingest:** schema, dtype, encoding, required columns, sentinel/unit checks. Fail the RUN on structural drift; quarantine ROWS on value problems.
2. **Staging output:** keys unique, not-null, accepted values, ranges.
3. **Between layers:** counts conserved (see loader identity), grain assertions, fan-out checks on joins.
4. **Mart output:** reconciliation to source, invariants, freshness, anomaly signals.
- Cheap checks first; stop pipeline before publishing (write to staging table, validate, then promote).
- Block vs warn: block on integrity (dup keys, orphan FKs, schema drift, reconciliation break); warn on distributional signals. Every warn has an owner and expiry or it becomes noise.

## Ingest hygiene (Bruce ch1,3,4; Barrasa ch9)
- **Explicit dtypes/schema on read.** Auto-typing converts unseen values to NA/NaN, strips leading zeros from ids, turns "NA"/"null" strings into real nulls or the reverse. Ids and codes = strings.
- **Sentinel values are bugs:** 0, -1, 9999, "N/A", "null", "", 1970-01-01, 1900-01-01 standing for missing. Convert to NULL at staging; count conversions. A 0 in a duration/price/count column: check frequency spike at 0.
- **Mixed units/currencies/timezones in one column:** outlier investigation almost always lands here (partial-interest sale, fat-finger, cents vs dollars). Look at the top and bottom 20 by magnitude before computing anything. Investigate, don't delete.
- Normalise before matching: trim, collapse whitespace, unicode normalise, case, null-ify "null" strings, canonical name order; keep raw beside normalised.
- Empty string vs NULL in CSV import: decide per column; empty field = absent.
- Carry provenance on every loaded row: source, file/batch id, loaded_at.
- Encoding/line-ending/delimiter/quote errors: reject file, don't "best-effort" parse.

## Loader identity (Barrasa ch4)
`source_rows = loaded + skipped(dupes) + rejected(bad)`. Log and persist all four per run; alert if skipped or rejected exceeds tolerance. Importers that "tolerate" dupes or dangling references silently drop rows; every skip class needs a counter and sample rows.

## Row-count and volume checks
- Compare with previous run AND same weekday/period; tolerance derived from historical variability (e.g. k x MAD or percentile band of last N runs), not a fixed 10% . Fewer than ~8 historical points -> wide tolerance + human glance (derived).
- Both directions: a 5x increase (duplication/fan-out) is as bad as a drop.
- Order-of-magnitude change = incident or a fact worth recording; either way surface it.
- Per-partition counts, not just totals (a missing day hides inside a healthy total).
- Null-rate per column vs history catches a source column that quietly broke.

## Schema contracts
- Producer-published contract: columns, types, nullability, units, enum values, key, grain, freshness SLA, owner. Consumer pins what it reads (column list, not `SELECT *`).
- Drift policy: unexpected removal/type change = fail; new column = warn + explicit decision (unknown columns round-trip, don't drop on rewrite).
- Exports/webhooks/CDC mirroring table columns = public API: expose a view/outbox so internal refactors don't break consumers (DDIA ch12).
- Enum drift: accepted-values test on every status/type column; new upstream value breaks the test not the dashboard.
- Compatibility: backward (new reader, old data) and forward (old reader, new data) both matter for stored/exchanged data; old versions must round-trip unknown fields (DDIA ch5).

## Named invariant tests (Barrasa ch11, ch9)
| Structure | Invariants to assert |
|---|---|
| Tree/DAG/dependency table | acyclic (recursive CTE with path array + depth cap, scoped to subset on big graphs); no orphans; single root where applicable |
| Weighted parents / shares | weights sum to expected total (1 or 100%); absolute weights equal declared total |
| Capacity/consumption | consumed <= capacity; derived running totals are computed, or updated in the same txn as the edge |
| Redundancy / quorum | set size >= declared threshold (watch `>` vs `>=` off-by-one) |
| Entity resolution | one master per component; strong-id conflict never merged; count(masters) == expected cardinality |
| Cardinality ("one phone per person") | assert count; SAMPLE the violations: they are either fraud/shared-household facts or ingest bugs; triage which |
- Cardinality surprise = signal worth investigating (expected 2.4M disjoint groups, got 1.8M -> shared identifiers).

## Reconciliation
- Level 1 totals: sum/count/distinct of mart vs same computed independently from source/raw. Compare per partition, per key class.
- Level 2 row-level: anti-join both directions (in source not in target; in target not in source), sample differing rows.
- Level 3 cross-system: provider ledger vs own table (payments, usage billing) on a schedule; webhooks lossy so reconcile is mandatory.
- Compute the check from raw, not from the intermediate being tested (circular proof).
- Tolerances: exact for counts and money; documented epsilon for floats/FX; timing differences handled by cutoff alignment (same window, same timezone, same late-data rule).
- **Fidelity vs truth:** reconciliation proves the pipeline copied faithfully, not that the source is right. Label every report "reconciled to source" or "verified against ground truth sample" (Alexopoulos ch9).
- Self-audit: derived data can be recomputed and compared; periodic read-back; TEST RESTORES of backups (DDIA ch13).
- Separate integrity (no loss/dup/contradiction; permanent until repaired, spend effort here) from timeliness (staleness; fixes itself) (DDIA ch13).

## Signals vs quality (Alexopoulos ch9)
- Anomaly counts, outlier counts, null rates, drift scores = **signals** (find suspects). They do not equal quality. A low outlier count does not mean accurate data.
- Quality figure = error rate from a labelled random sample: draw N rows at random, label against truth/reference, report rate with interval (Wilson for proportions). Sample size from required precision; 0 errors in n -> bound ~3/n at 95% (rule of three, derived).
- Pick thresholds by cost of an error, written down with an owner; reject arbitrary score tables.
- Quality dimensions conflict (accuracy vs completeness; conciseness vs understandability): pre-decide the winner per dataset.
- Vague assertions ("is this record relevant/duplicate?") need >=2 judges and reported disagreement, not forced consensus.
- Extraction/matching quality: grade against truth, not "was extracted as written".

## Quarantine design
- Quarantine table: run id, source, raw payload (unmodified), rule id, reason text, first_seen, status (open/fixed/discarded), reviewer.
- Counted per rule per run; trend alert; threshold stops the run when rejection rate exceeds tolerance (a source break looks like 100% rejects).
- Reprocess path: fixed rows re-enter via the normal idempotent path.
- Never `except: pass` or drop-on-parse-failure in row transforms.

## Statistical sanity on inputs
- Distribution check vs history: median/IQR/MAD (robust), quantiles p95/p99, share null, cardinality of categoricals; use robust stats, not mean/SD on skewed data (analysis-and-notebooks.md).
- Per-segment checks (by source, region, device); aggregate shifts hide segment breaks.
- Don't test 50 columns at alpha 0.05 and chase alerts: multiplicity gives ~1 - 0.95^20 = 64% chance of a false flag in 20 tests (Bruce ch3). Tune per-check, rank by magnitude.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Numbers differ between dashboards/models | find the two models' grain (`comment on table`, group-by keys); count rows pre/post join | grain mismatch/fan-out -> assert uniqueness of join keys; aggregate first |
| "No unique test" on a key | grep schema/test config for `unique` per model's key; query `group by key having count>1` | missing assertion -> add unique + not_null |
| Loader reports success but fewer rows | compare source count, loaded, skipped, rejected | silent skip -> add counters, fail on tolerance |
| Spike of zeros / 1970 dates / -1 | `select col,count(*) group by col order by 2 desc limit 20`; min/max per column | sentinel as value -> NULL at staging, count |
| Ids lost leading zeros / became floats | check dtype of id columns on read | auto-typing -> explicit schema, ids as strings |
| Outlier distorts average | top/bottom 20 by magnitude; compare mean vs median | unit mixing/typo -> fix source or flag; report median/trimmed |
| Test suite all green but users report wrong numbers | list tests: only not-null/unique present, no reconciliation | missing reconciliation to source -> add total + anti-join |
| Row-count alert fires weekly | alert threshold vs history weekday seasonality | fixed % tolerance -> derive from history per weekday |
| New enum value crashes dashboard | grep for accepted_values tests on status/type columns | no enum test -> add, fail at ingest |
| `SELECT *` into marts or consumers | grep `select \*` in transform SQL and exports | schema drift leaks downstream -> explicit columns |
| Quality "score" is an outlier count | read the report definition | signal reported as quality -> sample-based error rate |
| Rejected rows vanish | grep `except` / `continue` / `dropna` in transforms | silent drop -> quarantine with reason + count |
| Merged entities wrongly joined | rule list: strong-id conflict veto? score stored? | fuzzy auto-merge -> link with score; conflicting strong id vetoes |
| Tree/graph table has loops or weights != 100% | run named invariant queries | no invariant tests -> add and run per load |

## Pitfalls
- Tests added only on mart; source break found a day later.
- Reconciling mart against intermediate built by the same buggy logic.
- Alert tolerance too tight -> muted -> real incident missed.
- Treating a falling null count as improvement when a default filler was introduced.
- Checking only the whole-table total.

## Further depth
Alexopoulos ch9 (quality management, signals vs metrics), ch4 (model quality dimensions). Barrasa ch4, ch9 (data prep, matching layers), ch11 (invariant queries). Bruce ch1 (EDA/dtypes), ch3 (multiplicity, effective n). DDIA ch5 (compatibility), ch13 (integrity, audits).
