---
name: data-quality
description: 'Data pipelines and analysis. Use for CSV/Parquet ingest, ETL, dbt, warehouse models, notebooks, backfills, deduplication, validation, rerunning published numbers, or "why don''t the numbers match".'
---

# Data quality

A pipeline that silently drops 3% of rows gets believed for months, so prefer failing loudly. Transactional schema: `database-design`; alert design: `monitoring-alerting`; personal data rules: `privacy-consent`; ML leakage: `ml-systems`.

| Working on | Read |
|---|---|
| Batch vs stream, layering, idempotency, scheduling, late data, backfill, dead letters, dual writes | `references/pipelines.md` |
| Validation placement, contracts, loader identity, row-count tolerance, invariants, reconciliation, quarantine | `references/data-validation.md` |
| EDA order, robust summaries, statistical traps, reproducible analysis | `references/analysis-and-notebooks.md` |
| Recipes (ETL job, backfill, validate, reconcile, explore, dedup, scheduling, analysis) | `references/playbooks.md` |

Settle first: source of truth, grain and business key of every table touched, freshness SLA, and per dataset whether bad rows are quarantined and missed or loaded and flagged.

## Defaults
- Batch over stream; SQL and the existing database before distributed tooling.
- raw (append-only) → staging 1:1, no joins → intermediate → marts at a declared grain.
- Median and percentiles with n; one primary metric declared up front, because a subgroup found by looking is not a finding.

## Gates
Idempotency and runs
- Write by replace-semantics upsert on a business key, or partition delete+insert in one transaction. A merging upsert (sum/coalesce) or bare insert double-counts on the first retry.
- Every run takes an explicit half-open UTC window; "since last run" leaves a gap after the first failure.
- Scheduled jobs hold a database-enforced lock or unique run key; the dedup record commits in the same transaction as the effect. Keep a run ledger.
- Queue tables carry max attempts, last error and a `dead` status; any dead row alerts.
- Writing a database plus another system uses outbox or CDC, not two writes.

Failure behaviour
- Fail the run on unexpected schema change.
- Loaders report source = loaded + skipped + rejected and quarantine bad rows with a reason.
- Compare row counts with the previous run and the same weekday, with tolerance from historical variability, not a fixed percentage.
- Timeouts on external calls; retry transient failures only.

Backfills and mutations
- Rehearse on a copy and diff an overlapping window; destructive changes keep a recoverable pre-image.
- Write a new table and swap; batches are bounded, resumable and recorded.
- A bulk mutation or delete refuses to exceed a max count without an explicit override.
- Link duplicates, never delete them.

Schema, tests, meaning
- Money is decimal, timestamps are UTC and timezone-aware, ids are strings; set explicit dtypes on ingest. Sentinel zeros and mixed units are bugs.
- Declare the grain per model: joins at mismatched grain fan out and multiply revenue, and joining a current dimension restates history.
- Test keys (unique), assumed-present columns (not-null), important joins (referential), enums, freshness, and mart totals against source.
- Reconcile from raw, not from the transform's own intermediate. That proves copy fidelity, not truth; say which was measured. Anomaly counts are signals, not quality.
- Exports, webhooks and CDC that mirror columns are a public API: expose a view or outbox.

Notebooks and published numbers
- A quoted number comes from code that restarts and runs all, with seeds, a pinned window and an as-of date; reused code moves to a tested module.
- Published figures rerun from git plus documented read access: commit the case list (ids, strata, weights), the query that rebuilds the inputs, and every script; regenerated outputs match byte for byte (playbook 8).
- A number that appears in two documents is printed by a script, not retyped.

Privacy
- Select only needed columns; pseudonymise direct identifiers in analytics. Production samples and fixtures are real data; retention covers derived tables and extracts.
- In an agent session, inspect data by shape, keys, counts and lengths. Never print free-text columns: they carry names and addresses even when structured fields are pseudonymised, and the values land in the transcript.
- Internal ids in a committed list become personal data the day the repo goes public; say so in the README. Keep account numbers out of docs.

Reviews list silent loss and duplication first, each with the query and rows that show it, using the references' Detect tables.
