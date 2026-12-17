---
name: data-quality
description: Designing, choosing, brainstorming and reviewing data pipelines and analysis - batch vs stream, ETL/ELT layering, idempotency, scheduling, rerun and overlap, late data, backfills, dead letters, validation, contracts, reconciliation, quarantine, deduplication, notebooks, EDA and "why don't the numbers match". Use for CSV/Parquet ingest, warehouse/dbt/Airflow models, SQL transforms, data migrations.
---

# Data quality

Data bugs are quiet: a pipeline that silently drops 3% of rows gets believed for months. Everything here optimizes for failing loudly over failing quietly. Transactional schema and constraints are `database-design`; alert design is `monitoring-alerting`; personal data rules are `privacy-consent`; ML leakage is `ml-systems`.

## Reference table
| Working on | Read |
|---|---|
| Batch vs stream, layering, idempotency, scheduling, late data, backfill, dead letters, dual writes | `references/pipelines.md` |
| Validation placement, contracts, loader identity, row-count tolerance, invariants, reconciliation, quarantine | `references/data-validation.md` |
| EDA order, robust summaries, statistical traps, reproducible analysis, leakage | `references/analysis-and-notebooks.md` |
| Task recipes (ETL job, backfill, validate, reconcile, explore, dedup, scheduling, analysis) | `references/playbooks.md` |

## Intake
1. Source of truth, and what is derived (rebuildable from immutable raw)?
2. Grain and business key of every table touched?
3. Freshness SLA, late-data behaviour, batch or stream?
4. What happens on rerun, overlap, concurrent writers?
5. Additive or destructive change; is there a pre-image?
6. Quality stance per dataset: quarantine-and-miss or load-and-flag; cost of an error?
7. Who consumes it, and does it mirror columns (a public API)?
8. Is the output a number someone will act on (needs lineage and reconciliation)?

## Defaults
- Batch over stream; SQL and the existing database before distributed tooling.
- raw (append-only) → staging 1:1, no joins → intermediate → marts at a declared grain.
- Replace-semantics upsert on business key, or partition delete+insert in one transaction; build-new-then-swap for rebuilds.
- Half-open UTC windows passed as arguments; one DB-enforced runner; a run ledger.
- Tolerances from history per weekday; reconciliation computed from raw.
- Median and percentiles with n; one declared primary metric; a lineage line on every figure.

## Gates
Idempotency and runs
- Writes are replace-semantics upserts on a real business key or partition delete+insert; a merging upsert (sum/coalesce) or bare insert in a retryable task duplicates or double-counts on the first retry.
- Every run takes an explicit half-open window, because "since last run" state leaves a gap after the first failure; day-boundary off-by-one is the commonest silent loss.
- Cron and queue jobs take a run key or lock (advisory lock, unique run row, `skip locked` claim) and are safe to run twice; the dedup record is written in the same transaction as the effect.
- Job and queue tables carry max attempts, last error and a `dead` status; any dead row alerts, because a poison message otherwise loops silently.
- A pipeline writing a database plus another system uses outbox or CDC, not two writes.

Failure behaviour
- Fail the run on unexpected schema change; silently ignoring a column keeps a pipeline "succeeding" with wrong output.
- Bulk loaders report source = loaded + skipped + rejected, and quarantine bad rows with reason; no `except: pass` around row transforms.
- Row counts are compared with the previous run and the same weekday, with tolerance derived from historical variability, not a fixed percentage.
- Timeouts on every external call; retries with backoff on transient failure only.

Backfills and mutations
- Rehearse on a copy and diff an overlapping window; state additive or destructive; destructive keeps a recoverable pre-image.
- Write to a new table and swap rather than mutating live rows; batches are bounded, resumable and recorded.
- A bulk mutation or delete takes a max count per run and refuses to exceed it without an explicit override.
- Duplicates are linked, never deleted.

Schema, tests, meaning
- Types carry meaning: money is decimal, timestamps are UTC and timezone-aware, ids are strings; set explicit dtypes on ingest; sentinel zeros and mixed units are bugs.
- Declare the grain per model (name or `comment on table`); joins at mismatched grain fan out and multiply revenue.
- Tests on every key (unique), assumed-present column (not-null), important join (referential), enum (accepted values), SLA (freshness), and mart totals reconciled to source. Reconciliation computed from raw proves copy fidelity, not truth; say which was measured.
- Trees and DAGs get named invariant tests (acyclic, weights sum to total, cardinality).
- Anomaly counts and outlier rates are signals, not quality.
- Exports, webhooks and CDC mirroring columns are a public API: expose a view or outbox so refactors do not break consumers.

Notebooks, privacy
- A quoted number comes from code that re-runs: restart-and-run-all, seeded randomness, pinned window, as-of date beside it; reused code moves to a tested module.
- Published figures rerun from git plus documented read access, because a result only its author can regenerate cannot be checked. Commit the case or sample list (ids, strata, weights) and the query that rebuilds the inputs from it; every script behind a figure is versioned, none sits in an ignored data folder; regenerated outputs compare byte for byte with the committed ones (playbook 8).
- One basis per figure: a number that appears in two documents is printed by a script, not retyped, because hand-copied figures drift onto different denominators.
- Select needed columns; pseudonymize direct identifiers in analytics models; production-row samples and fixtures are real data; retention covers derived tables and extracts.
- Inspect local data in an agent session by shape, keys, counts and lengths. Never print free-text columns (notes, comments, sources): they carry names, addresses and other identifiers even when the structured fields are pseudonymised, and printed values land in the transcript.
- Internal ids in a committed list are fine for an internal repo and become personal data the day it goes public; say so in the README. Account numbers (billing, bank, tenant) stay out of docs that do not need them.

## Top pitfalls
1. Merging upsert or bare insert in a retryable task.
2. Implicit "since last run" window.
3. Reconciliation against the transform's own intermediate; fidelity reported as truth.
4. Backfill mutating the live table in place, with no pre-image or cap.
5. Current-dimension join restating history; fan-out join at mismatched grain.
6. Multiple comparisons or a snooped subgroup presented as a finding.

## Review output
What was checked, then findings by severity: silent loss and duplication first, then correctness, then performance. For each, name the query or model and the rows or window that demonstrate it. Each reference file ends with a Detect table to use as the checklist.
