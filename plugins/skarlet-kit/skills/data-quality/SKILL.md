---
name: data-quality
description: Standards for data work — pipelines, ETL/ELT, warehouses, notebooks, and analytics. Use when building or reviewing a data pipeline, writing transformations or SQL models, designing a schema, running a backfill or migration, handling CSV/Parquet ingestion, or when the user mentions dbt, Airflow, dagster, a data warehouse, or asks why numbers don't match.
---

# Data Quality

Data bugs are quiet. Code that crashes gets fixed; a pipeline that silently drops 3% of rows gets believed for months and poisons every decision downstream. Everything here optimizes for **failing loudly over failing quietly**.

## Pipelines

### Idempotency is the requirement, not a nice-to-have
A pipeline will be re-run — after a failure, a backfill, a late-arriving file. Re-running must produce the same result, not duplicates.

- Writes are upserts keyed on a real business key, or a delete-then-insert scoped to the partition being rebuilt. A bare `INSERT` in a retryable task is a duplication bug waiting for its first retry.
- Every run is scoped to an explicit window. A job that means "since last time" and stores that state implicitly produces a gap the first time it fails.
- Partition or batch boundaries are closed intervals you can name. Off-by-one at a day boundary is the most common silent data loss in the category.

### Failure behavior
- **Fail the run on a schema change you did not expect.** Silently ignoring a new or missing column is how a pipeline keeps "succeeding" while producing wrong output.
- Row counts checked against the source, and against the previous run. An order-of-magnitude change is either an incident or a fact worth knowing — never something to discover a quarter later.
- No `except: pass` around a row-level transform. Route bad rows to a quarantine table with the reason, and count them.
- Timeouts on every external call; retries with backoff on transient failure only, never on a validation error.

### Backfills
- Run against a copy first, and diff the result against production for an overlapping window.
- Backfill in bounded batches you can stop, with progress recorded — an eight-hour unresumable script will fail at hour seven.
- State explicitly whether the backfill is additive or destructive, and take a snapshot before anything destructive.

## Schema and modeling

- **Types carry meaning.** Money is a decimal, never a float — accumulated float error in a sum is a real and embarrassing failure. Timestamps are timezone-aware and stored in UTC. Identifiers are strings unless arithmetic is genuinely performed on them.
- Nullability is a decision. A column that is never legitimately null gets `NOT NULL`, so the pipeline breaks at write time rather than the dashboard breaking at read time.
- Constraints and foreign keys in the warehouse where the engine supports them; a documented and *tested* assumption where it doesn't.
- A natural key exists and is unique — assert it, because "should be unique" is how fan-out joins silently multiply revenue.
- Store the grain in the model's name or description. Most "the numbers don't match" incidents are two models at different grains being joined.

## Tests that earn their place

Test the assumptions a human would otherwise re-check by hand:

- **Uniqueness** on every primary and natural key.
- **Not-null** on every column the business logic assumes present.
- **Referential integrity** on joins that matter.
- **Accepted values** on anything enum-like — a new status value appearing upstream should break a test, not a dashboard.
- **Freshness**: data older than its SLA is an alert. A pipeline that stopped running looks identical to a quiet week unless you check.
- **Reconciliation**: a total in the mart matches the same total computed from the source. This single test catches more real bugs than the rest combined.

## Notebooks and analysis

- A number quoted to anyone comes from code that can be re-run, not from a cell executed out of order in a since-modified notebook.
- Restart-and-run-all before trusting any result. Hidden state in a notebook kernel is the reason two analysts get different answers from the same file.
- Seed randomness, pin the query window, and state the as-of date next to the number.
- Move anything reused into a module with a test. A function copy-pasted between three notebooks has three divergent definitions within a month.

## Privacy in data work

Data workloads concentrate personal data, so the ordinary rules bite harder:

- Select the columns you need. `SELECT *` into a shared warehouse copies personal data into places your retention policy never mentioned.
- Pseudonymize or hash direct identifiers in analytics models; keep the join key in one governed place.
- Sample and fixture data are real data unless deliberately synthetic. A CSV of production rows committed for testing is a breach with a commit hash.
- Retention applies to derived tables and extracts too, not just the source of truth.

## Review output

State what you checked, then findings by severity: silent data loss and duplication first, then correctness, then performance. For each, name the query or model and the specific rows or window that demonstrate it.
