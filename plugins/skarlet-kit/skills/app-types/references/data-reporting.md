# Data pipeline, reporting and dashboards

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Pipelines and analysis: `data-quality`.

## Checklist

### Before building

- Each published metric has one definition in one place: grain (one row per what), filter, time zone of the day boundary, treatment of refunds and test accounts; every dashboard reads that definition.
- Freshness and correctness each have a target somebody agreed to, e.g. "99 % of events visible within 30 minutes" and a maximum share of wrong rows per quarter. [1]
- Decide per source how deletes arrive. Filtering on `updated_at` never sees a hard delete; that needs change capture, a full key comparison, or a soft delete in the source.
- Decide which history must be kept from day one: a periodic snapshot stores only the state at the moment it runs, changes in between are gone, and it cannot be rebuilt later. [2]
- Raw input is kept unchanged, with load time and source file or batch id, long enough to rebuild everything after it.

### While building

- A task takes its period as a parameter and reads and writes exactly that partition; no `now()` and no "latest" inside the calculation. [3]
- The meaning of that period is tested: in Airflow 3 a bare cron string gives start = end = trigger time, so code written for "the interval that just ended" silently processes nothing or the wrong day. [4]
- Writes replace a partition only when the batch holds all of its rows; a batch of late or changed rows is upserted on a key, otherwise the rest of the day is deleted. Plain `INSERT` doubles rows on the first retry. [3]
- No nullable column in a merge key: null matches nothing, so each run adds the row again. Fill in a value or build a surrogate key. [5]
- The key is tested as unique in the target **and** in the incoming batch; a duplicate in either breaks the merge or picks a row at random. [5]
- Incremental filters reach back over a window (e.g. 3 days) sized from the measured delay of late rows, not from "since the last run". [5]
- Every join has a stated row expectation (1:1, n:1) and a row count test after it; a fan-out inflates sums without any error.
- New output goes to a staging place, is checked, then swapped in; readers never see a half-written table. [1]
- Column files: 100 MB to 10 GB each for DuckDB with 100,000 to 1 million rows per row group; about 100 to 250 MB compressed for warehouse loads (Snowflake). [6][7]
- Orchestrator files do no query, network call or heavy import at module level: they run again at each parse, not once per run. [3]

### Before launch

- A check that fails stops what is downstream, instead of only reporting; decide per check: block or warn. In `dbt build` the default severity blocks. [8]
- Totals are compared with a number the business already trusts (invoicing, ledger) for one closed month, and the difference is explained.
- A backfill of a past month has been run once: result equal, live runs not disturbed, cost known.
- Query cost has a hard stop: a byte limit per query and a daily quota per user. A `LIMIT` does not reduce what is scanned on a table without clustering. [9]
- Each dashboard shows "data up to <time>" from the data itself, not the time of the page load.

### Once it runs

- Freshness is measured from the newest event in the table, not from the job's success: a green job can load zero rows.
- Row count and null share per partition are compared with the same weekday, not with yesterday.
- Change capture from Postgres: alert on the size of log held back by the replication slot; a stopped or idle consumer fills the source's disk. [10]
- Unused dashboards and tables are removed on a schedule, by last-read date; each has an owner.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Two dashboards show different numbers for the same metric | Compare the SQL for one day: filter, day boundary, join, freshness | same period and time zone → one shared definition or table → semantic layer | A semantic layer is a product to run; for under about ten metrics a shared view does it |  |
| Total too high after adding a column | Row count before and after each join | aggregate to the join key before joining → deduplicate the lookup by a rule → uniqueness test on the lookup | `DISTINCT` at the end hides it and removes genuine equal rows |  |
| Duplicates after a retry or rerun | Same key, different load time? Key null? | replace the partition if the run recomputes all of it → upsert on a non-null key → deduplicate on read | Dedupe on read costs on every query. "Exactly once" from a queue does not cover your write | [3][5] |
| Yesterday's number changes for days | Distribution of (load time − event time) | look-back window → mark recent days "provisional" → rebuild recent partitions nightly | A longer window costs on each run; for closed books post a correction instead of changing the past | [5] |
| Rows deleted at the source are still in the report | Compare key sets, not counts | soft delete in the source → periodic full key comparison → log-based change capture | Change capture is an operated system with disk risk on the source; not for a daily report | [2][10] |
| Job green, dashboard empty or old | Newest event time and rows written by the last run | fail when rows = 0 is not normal → freshness check on the source before building → alert on data age | Some sources are legitimately empty at weekends: threshold per source | [11] |
| New source column never appears | Schema policy of the incremental step (dbt default: ignore) | append new columns → fail on change for critical tables → full rebuild | Adding a column does not fill old rows; that needs a backfill. Removing a source column fails the default | [5] |
| Pipeline takes longer each week | Bytes or rows read per run against rows changed | filter on the partition column → fewer columns → incremental build → bigger machine → distributed engine | Incremental adds late-data and drift bugs: stay with full rebuild while it fits the time window | [5][9] |
| Analysis runs out of memory on one machine | Peak memory against file size; is the whole file loaded? | column file and only needed columns → lazy or out-of-core engine → larger machine → cluster | A cluster for tens of GB is usually slower to build and to run |  |
| Queries on files are slow | Number of files, row groups, compression | merge small files → row groups of 100,000 rows or more (2,048-row groups were about 3.7× slower) → load into a database for join-heavy or repeated queries | Loading copies the data; files were 1.1 to 4.1× slower in the vendor's own test, often fine | [6] |
| Dashboard opens slowly | Slowest single query, then number of tiles sent at once | default filter on a short period → fewer tiles, details behind a click → index or partition on the filter column → summary table → cached or prewarmed results → replica or warehouse | Cache before 1 to 4 only hides it until the first miss. Per-user row security multiplies cache entries and refresh queries | [12][13] |
| Every click on a filter floods the database | Queries per interaction | "Apply" button → switch off cross-filtering → limit parallel queries per source | Limiting connections queues tiles, so one page may show states from different moments | [14] |
| Reports slow down the production app | Long queries by role on the primary | `statement_timeout` for the report role → run at night → summary table → replica → warehouse | On a Postgres replica long queries get cancelled by replay; `hot_standby_feedback` avoids that but bloats the primary, a longer delay makes data older | [15][16] |
| Summary refresh blocks readers | Is it a plain materialized view refresh? | `REFRESH ... CONCURRENTLY` → incremental summary table → build beside and swap | Concurrent needs a unique index on plain columns covering all rows and is slower when much changes; only one refresh per view at a time | [17] |
| Surprise bill for queries | Top queries by bytes, and who or what schedules them | fewer columns, partition filter → dry run in CI → store intermediate results → byte limit and quotas → reserved capacity | Estimates are upper bounds on clustered tables, so a limit can refuse a cheap query; dry runs report 0 with row-level security | [9] |
| Source database disk fills up | Log held by the replication slot; is the connector running, are its tables quiet? | restart the consumer → heartbeat that writes to a small table → alert on retained log → cap retained log (`max_slot_wal_keep_size`, unlimited by default) | Heartbeats are off by default in Debezium. Dropping the slot, or passing the cap, saves the disk but loses changes: new snapshot needed | [10] |
| One bad record stops everything | Same record at each retry? | set the record aside and count it → switch to skip a key → stop when the bad share passes a threshold | Skipping without a threshold publishes a wrong total. Late data is nearly always better than wrong data | [1] |
| Wrong numbers were already published | First bad partition; which outputs read it | stop publishing → restore the last good version → rebuild only affected partitions → tell readers which figures changed | A full rebuild overwrites corrections and may be impossible when raw data has expired | [1] |

## Sources

1. Google SRE Workbook, Data Processing Pipelines, https://sre.google/workbook/data-processing/
2. dbt, Snapshots, https://docs.getdbt.com/docs/build/snapshots
3. Apache Airflow 3.4.1, Best Practices, https://airflow.apache.org/docs/apache-airflow/stable/best-practices.html
4. Apache Airflow 3.4.1, Dag Runs, https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html : trigger against interval timetables, catchup off by default. The consequence for old code is judgement.
5. dbt, Incremental models, https://docs.getdbt.com/docs/build/incremental-models
6. DuckDB 2.0, File formats, https://duckdb.org/docs/2.0/guides/performance/file_formats.html : file and row group sizes, benchmarks. The Parquet project itself recommends row groups of 512 MB to 1 GB, reasoning from HDFS (https://parquet.apache.org/docs/file-format/configurations/); follow the engine that reads.
7. Snowflake, Preparing data files, https://docs.snowflake.com/en/user-guide/data-load-considerations-prepare
8. dbt, build command, https://docs.getdbt.com/reference/commands/build
9. BigQuery, Control costs, https://docs.cloud.google.com/bigquery/docs/best-practices-costs
10. Debezium, PostgreSQL connector, https://debezium.io/documentation/reference/stable/connectors/postgresql.html
11. dbt, Freshness, https://docs.getdbt.com/reference/resource-properties/freshness
12. Metabase, Making dashboards faster, https://www.metabase.com/learn/metabase-basics/administration/administration-and-operation/making-dashboards-faster : filters, caching, indexes, replica, summary tables. The page puts caching second; the order in the table is judgement.
13. Microsoft, Power BI optimization guide, https://learn.microsoft.com/en-us/power-bi/guidance/power-bi-optimization
14. Microsoft, DirectQuery guidance, https://learn.microsoft.com/en-us/power-bi/guidance/directquery-model-guidance
15. PostgreSQL 19, Hot Standby, https://www.postgresql.org/docs/current/hot-standby.html
16. PostgreSQL, Client connection defaults, https://www.postgresql.org/docs/current/runtime-config-client.html
17. PostgreSQL, REFRESH MATERIALIZED VIEW, https://www.postgresql.org/docs/current/sql-refreshmaterializedview.html
