# Playbooks: data pipelines, quality, analysis

Goal and Done-when are the contract; steps are the default route — reorder, skip or substitute when the situation differs, and say why. Steps marked (order matters) must stay in sequence.

Detail for each step lives in `pipelines.md`, `data-validation.md`, `analysis-and-notebooks.md`. Gates are in `SKILL.md`.

## 1. Build a batch ETL/ELT job
**Goal:** a rerunnable job that loads a source into Postgres/warehouse with verified counts.
**Inputs first:** source contract (columns, types, units, key, grain, freshness, volume), consumers, window semantics, late-data behaviour, owner, SLA.
1. (order matters) Land raw append-only; freeze it before any transform with provenance (source, batch id, file hash, loaded_at). Check: raw count == source count.
2. Declare explicit schema/dtypes; fail the run on missing/extra/retyped columns. Check: drift test with a deliberately altered file.
3. Stage 1:1 per source table: rename, cast, unit-normalise, sentinel->NULL, no joins/aggregation. Check: sentinel conversions counted.
4. Quarantine row-level failures with rule id + raw payload; reject-rate stop threshold. Check: source = loaded + skipped + rejected.
5. Declare business key and grain; dedup at first layer with the key (see playbook 6).
6. Load idempotently: partition delete+insert in one txn, or upsert with REPLACE semantics; never merge-sum upsert. Check: run twice, diff = 0.
7. Parameterise on half-open window `[start,end)` from the scheduler; single-runner guard (playbook 7); run ledger row.
8. (order matters) Validate before publish: unique/not-null/accepted values, row-count vs history band, reconciliation to raw, freshness. Promote only on pass.
9. Alerts: failure, freshness, dead/quarantine growth. Timeouts + bounded retry on external calls (transient only).
10. Document grain (`comment on table`), owner, SLA, rerun command in README/DECISIONS.
**Mistakes:** implicit "since last run" state -> pass window; per-row writes visible to readers -> swap; `except: pass` -> quarantine; tests only on mart -> add at staging.
**Done when:** double-run diff zero, schema-drift test fails loudly, counts identity logged, reconciliation passes, alerts tested, rerun/backfill command documented.
**Sources:** DDIA ch11-13; Barrasa ch4; Alexopoulos ch9; dbt structure guide.

## 2. Backfill safely
**Goal:** rewrite/fill historical data without loss, partial visibility or unrecoverable change.
**Inputs:** window to fix, additive vs destructive, tables touched, live-writer overlap, max rows, rollback path.
1. (order matters) Classify additive vs destructive. Destructive -> recoverable pre-image (snapshot or keep old table). Check: restore test of pre-image on a copy.
2. Reproduce on a slice/copy; diff against production over an overlapping window; read only changed rows. Check: expected changes only.
3. Build output into a NEW table (staging); never mutate live row-by-row.
4. Batch by window with checkpoint in run ledger; resumable; throttle; off-peak; pause switch. Check: kill mid-run then resume gives identical result.
5. Cap rows touched per run; exceeding requires explicit override (Reilly ch8).
6. Prevent writer collision: pause live pipeline for window or use disjoint partitions with same idempotent key.
7. (order matters) Dry run -> counts (expected updated/inserted/deleted) approved -> real run.
8. Validate: reconciliation old vs new totals, key uniqueness, invariants, sample eyeball. Check: delta explained row-class by row-class.
9. Swap atomically; keep old N days; monitor consumers.
10. Duplicates: link (`merged_into`), don't delete.
**Mistakes:** unresumable script; no pre-image; additive assumed but code deletes; running while live writer active; validating with the same logic that produced it.
**Done when:** counts before/after documented, reconciliation green, rollback tested or old table retained, ledger shows all windows done.
**Sources:** DDIA ch11, ch13; Barrasa ch4, ch9; Reilly ch8.

## 3. Validate incoming data
**Goal:** accept only data that meets contract; surface the rest.
**Inputs:** producer contract or a sample; consumers' assumptions; quality stance (quarantine-and-miss vs load-and-flag).
1. Profile a sample (analysis-and-notebooks.md EDA steps 2-5) to infer the real contract; confirm with producer.
2. Write contract: columns, dtypes (ids as strings), nullability, units, enums, key, ranges, freshness.
3. Structural checks fail the run: schema drift, encoding, empty file, impossible volume.
4. Value checks quarantine rows: sentinels, unit outliers (top/bottom 20 reviewed), enum violations, FK orphans, duplicate keys.
5. Distribution/volume signals warn: row counts vs historical band (per weekday), null-rate shift, category mix, p50/p95 shift.
6. Loader identity counters; reject-rate stop threshold.
7. Estimate real quality: random sample N, label vs truth, error rate + Wilson interval. Do not report anomaly counts as quality.
8. Wire alerts with owners; decay warn rules that nobody acts on.
**Mistakes:** auto-typed ids; fixed % tolerance; 50 alerts from multiplicity; blocking on signals.
**Done when:** each contract line has a test, failure injection per class shows expected outcome (fail/quarantine/warn), quality figure reported as sampled rate.
**Sources:** Bruce ch1, ch3; Alexopoulos ch9; Barrasa ch4, ch9.

## 4. Reconcile totals
**Goal:** prove target matches source (and say what that proves).
**Inputs:** two sides, shared window/timezone, key, tolerance, cutoff/late-data rule.
1. Align definitions: same window `[start,end)`, UTC, same filters, same late-data cutoff, same grain.
2. Compute source side independently from raw, not from the transform under test.
3. Level 1: count, sum, distinct per partition; Level 2: anti-join both directions + sample; Level 3 (external ledger): by provider id.
4. Tolerance: exact for counts/money; stated epsilon otherwise.
5. Triage each break: timing/cutoff, duplicate, dropped, mapping, source error. Fix cause, not the check.
6. Schedule it; alert on break; store results history.
7. Label the report: "copy fidelity" vs "truth verified by sample".
**Mistakes:** same buggy logic both sides; whole-table total only; floats for money; ignoring timezone.
**Done when:** break list empty or each break explained and ticketed; check runs on schedule.
**Sources:** Alexopoulos ch9; DDIA ch11 (accounting reconciliation), ch13.

## 5. Explore a new dataset before analysis
**Goal:** know what the data is, and what it is not, before computing conclusions.
1-8 (order matters) follow EDA order in analysis-and-notebooks.md (provenance -> shape -> missingness -> distributions -> extremes -> relationships -> reconcile -> write down).
9. Record: grain, key, cleaning decisions, open questions, known biases (selection, survivorship), segments to stratify by.
10. Only then choose estimators (robust stats), models or experiments.
**Mistakes:** assuming meaning of column names; skipping extremes; averaging skewed data; trusting a headline number never reconciled.
**Done when:** written data note exists; each cleaning decision listed with count of rows affected.
**Sources:** Bruce ch1-2; Ameisen ch4.

## 6. Deduplicate a dataset
**Goal:** one record per real entity without destroying evidence.
**Inputs:** business key candidates, strong identifiers, tolerance for false merge vs missed merge, downstream references.
1. Measure first: duplicates by exact key, by normalised key, near-duplicates; sample 50 pairs by eye.
2. Normalise into SEPARATE match columns (trim, case, unicode, null-ify "null", canonical name order, derive year from age with as-of date); keep raw.
3. Exact duplicates (same key and payload): collapse with deterministic survivor rule (latest by source sequence, then lowest id).
4. Entity matching in layers: strong id exact -> auto-link; weak/fuzzy -> candidate with score (0..1, higher stronger; check distance vs similarity inversion); strong-id CONFLICT vetoes; nonidentifying features adjust score; threshold drops. Blocking keys to avoid n^2. Keep each rule's evidence.
5. Never auto-merge fuzzy matches; review queue by score band. Symmetric pairs stored once (a<b check).
6. Link not delete: `merged_into_id`, every source record stays referenced; master ids minted once and persisted, surviving id chosen when masters merge; re-run keeps existing ids.
7. Handle source deletes and un-merge (re-match after removal).
8. Add unique constraint on the business key so duplicates cannot return; fix the ingest path (idempotent upsert).
9. Validate: counts (before - merged = after), downstream FK integrity, sampled precision of merges and misses.
**Mistakes:** destructive delete; recomputed cluster ids; merging on weak id; fuzzy auto-merge; deduping in the mart only.
**Done when:** merge precision on sample reported, reversibility demonstrated, constraint in place.
**Sources:** Barrasa ch9; DDIA ch13.

## 7. Schedule jobs that tolerate reruns and overlap
**Goal:** firing twice, late, or overlapping changes nothing.
1. Job takes explicit window args; scheduler computes them, job never infers "now".
2. Run key = (job, window); unique constraint on run ledger; insert-if-absent claims the run.
3. Single-runner guard enforced in the DB (advisory lock/lease with expiry/`SKIP LOCKED`); must release on crash; no flag row without fencing.
4. Writes idempotent (playbook 1 step 6). Output all-or-nothing per window.
5. Retry policy: transient only, backoff+jitter, max attempts, then `dead` + alert.
6. Catch-up job enumerates missing windows from the ledger; lookback K windows for late data.
7. Timeouts on every external call; job-level max runtime shorter than interval or overlap guard handles it.
8. Test: fire twice concurrently; kill mid-run; rerun a past window; skip a day then catch up. Output identical to single clean run.
**Mistakes:** lock stored in app memory; cron on two instances; "since last success" cursor; retry on validation error.
**Done when:** all four tests pass; freshness alert based on ledger.
**Sources:** DDIA ch8, ch10, ch12, ch13.

## 8. Build a reproducible analysis
**Goal:** anyone reruns and gets the same numbers.
1. Pin question, metric (one primary declared first), population/sampling frame, window, as-of date.
2. Pin data: query/table version, extract hash or timestamp; read-only access.
3. Pin env (lockfile) and seeds.
4. EDA per playbook 5; record cleaning decisions in code.
5. Compute with robust stats; report n, rare-event count, interval, effect size; stratify by obvious confounders; control for multiplicity.
6. Reusable logic in tested module; notebook = narrative + calls.
7. Restart-and-run-all; compare to previous output.
8. Output generated from code with lineage line (as-of, filter, n, source).
   - Inputs that cannot be committed (personal data, documents) are rebuilt from a committed id list: a versioned query renders with the list as a filter, refuses to write outside the ignored data folder when it carries a secret (salt, key), and fails on any unfilled placeholder. Placeholders inside SQL comments get filled too, so comments name parameters without the placeholder syntax.
   - Run folders and input paths are arguments; the published runs are named once, in one paths module, as defaults.
   - The README's commands are the ones the run manifests recorded, then run once to confirm; what a rerun cannot reproduce (labels that changed since, served model snapshots, a fixed grading date) is listed there.
9. Sanity: reconcile headline to independent source; sensitivity check (drop outliers / alt window).
**Mistakes:** pasted numbers; unseeded sampling; undeclared metric; "current" dimensions joined to history.
**Done when:** a copy of `git ls-files` (no ignored data) passes the tests, with data-dependent tests skipping and saying why; with the inputs rebuilt, every published output regenerates byte-identical; lineage on every figure.
**Sources:** Bruce ch1-4; Ameisen ch4; notebooks gates in `SKILL.md`.
