# Web app / SaaS with accounts and a database

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Lists per kind of work (accounts, payment, upload) come from the `todo` hook. Tenant isolation: `security-gate`. Queries: `database-design`.

## Checklist

### Before building

- Tenant model chosen: shared tables with a tenant column by default; a database per tenant only for own keys, own region or own restore policy. Never a set of tables per tenant or a column for one customer. [1]
- Tenant id is on every tenant-owned row, not only on the parent, and leads the composite indexes and unique keys (`unique (tenant_id, email)`).
- Written down: how ONE tenant is restored, exported and removed. In a shared database that means restoring to a second database and copying the tenant's rows back. [1]
- A plan is data (feature, limit, period), read through one function on the server; no `if plan == "pro"` spread over the code.
- Account and membership are separate: one person in several organisations, ownership can be transferred, the last owner cannot leave.

### While building

- Row-level policies are tested with the role the app really uses: superusers, `BYPASSRLS` roles and (without `FORCE`) the table owner skip them silently. Enabled without a policy means no rows. [2]
- Tenant context is set per transaction (`SET LOCAL`), never per session, behind a transaction-mode pooler; a session `SET` can reach another request. [3]
- Composite index: equality columns first, then the range or sort column. More than three columns rarely pays. [4]
- Lists use a cursor over (sort column, unique id); a sort without a unique last column skips and repeats rows. [5][6]
- Images: made in several widths at upload, `srcset` with `sizes`, AVIF or WebP with a fallback, width and height set; the main image is NOT lazy and has `fetchpriority="high"` (on one or two images at most). [7][8]
- Limits (seats, records, storage) are enforced under a lock: lock the tenant's row, or one conditional update of a counter (`set used = used + 1 where used < max`), in the transaction of the insert. Counting in the same transaction alone still lets two parallel requests through.
- Subscription state comes from the provider's events: `trialing` and `active` give access, every other state does not, except a grace period you set for `past_due`, which may never end by itself; `incomplete` ends after 23 hours. [9]
- Downgrade below current usage has a rule: keep and read-only, block new, never delete.
- Search, export, autocomplete, counts and file links carry the same tenant and permission filter as the main list; each has its own two-tenant test.
- Export above a few thousand rows is a job: streamed to a file, short-lived link, permission checked again at download.

### Before launch

- New index on a live table is built without blocking writes (`CONCURRENTLY`): not inside a transaction, and a failed build leaves an INVALID index that still costs writes, so the migration checks for it. The session that builds it has no statement timeout; a failed index is dropped before the retry, because `IF NOT EXISTS` would skip it. [10]
- New foreign key or check goes in as `NOT VALID`, then `VALIDATE`; for `NOT NULL` that works from PostgreSQL 18, before it through a `CHECK (col IS NOT NULL)`, validated, then `SET NOT NULL`. A column with a volatile default (random UUID) rewrites the whole table. [11]
- Timeouts set for the application's database role, migrations have their own: statement, lock (shorter than statement), idle in transaction. In Postgres all are off by default. [12]
- Tested with one tenant 100 times larger than the median, not with evenly spread seed data.

### Once it runs

- Field data at the 75th percentile, phone and desktop apart: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. A good lab score does not replace it. [13]
- Load, slow queries, storage and cost are visible per tenant (in logs or events, not as a metric label). [1]
- Daily comparison of plan in the app against the provider's subscription; alert on `invoice.finalization_failed`, where the subscription stays active and nothing is collected. [9]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| One list or page is slow | Number of queries per request, then the plan with real row counts: rows read against rows returned | remove per-row queries → composite index → fetch fewer columns → precomputed table → cache → replica | Cache first is the popular wrong answer: the first visitor still waits and stale data is added. Each index slows writes | [4] |
| Index exists but is not used | Is the leading column in the filter? Function or cast on the column? Old statistics? | `ANALYZE` → reorder columns → expression or partial index → rewrite the query | On a small table, or when most rows match, the full scan is right. Skip scan helps only if the skipped column has few values | [4] |
| Page 1 is fast, page 500 slow; rows repeat or vanish while paging | `OFFSET` in the query; is the sort unique? | unique last sort column → cursor → cap the depth and offer filters | A cursor cannot jump to page N. OFFSET is fine for small admin tables | [5][6] |
| The list is fast but the page waits for "1–20 of 48,312" | Time of the count query alone | drop the total, fetch one row more for "next" → count up to a cap ("1,000+") → estimate → counter table | Exact counts must visit all matching rows. One counter row per tenant becomes a hot row under many writes | [14] |
| Everything is slow at the same time | Connections waiting for the pool, or database CPU? Long or idle transactions? | end idle transactions, no outside calls inside a transaction → fix the top query by total time → smaller pool, or a pooler → bigger machine → replica | A larger pool usually makes it worse. Transaction pooling breaks session `SET`, `LISTEN`, session advisory locks; prepared statements need a setting | [3][12] |
| Writes pile up in spikes (import, campaign, tracking) | Lock waits on the same rows, or simply volume? | batch rows per statement or `COPY` → drop indexes that no query and no constraint needs → queue as buffer with a cap → partition by time → shard | A queue makes the write late: show "processing", and the reader may not find their own row. It does not help if the average rate is too high | [15] |
| Traffic peak: launch, 9 a.m., newsletter | What runs out first: CPU, connections, or an outside service? | CDN for public pages and files → warm instances before a known peak → switch off optional work → load balancer with more instances → waiting room | More app instances against one full database speed up the collapse. Autoscaling is minutes late; do not let shedding hold CPU below the scaling target | [16] |
| One customer makes it slow for all | Load by tenant id | limit concurrency and rate per tenant → own queue lane or spillover for heavy ones → move the tenant to its own database | A queue per tenant works only for few tenants. A bigger machine only gives the noisy tenant more room | [1][17] |
| Replica added; users miss what they just saved | Lag at that moment; which reads go there | read own writes from the primary for some seconds → only reports on the replica → wait until the replica has reached the write's position | Replicas do not help writes. A replica does not speed up one slow query. Long reports get cancelled once replay has been held up for 30 s in total (default), or, with feedback on, bloat the primary | [18][19] |
| First view is slow on phones | Split LCP: server answer, load delay, download, render delay | main image in the HTML, not lazy → right width and format → less blocking script → CDN or cached HTML | Compressing is useless when the delay is discovery or script. The two delay parts should each be under 10 % | [8] |
| Images are the bandwidth bill | Delivered pixels against displayed pixels | right widths → quality setting → WebP or AVIF → long cache with hashed names → image service | AVIF costs encoding time: do it at upload or in a job, not in the request. An open resize endpoint is a DoS: fixed list of sizes | [7] |
| Search box is slow | `LIKE '%x%'` without a fitting index? | prefix search on a normal index → trigram index → built-in full text → search engine | A trigram index is no help below 3 characters. An engine adds a second copy to sync, delete from and filter by permission | [20] |
| Search finds nothing for obvious words | Accents, word forms, wrong language setup, or index lag? | normalise both sides → language setting per row → typo tolerance → log searches without results | Semantic search is wrong for names, numbers and codes |  |
| Export times out or kills the process | Memory curve; is the whole result loaded? | stream with a cursor → job plus link → replica → ready-made nightly file | Raising the timeout only moves the wall. A long read transaction holds back cleanup on the primary | [12] |
| Paid, but no access (or access without paying) | Event log: missing, late, failed or out of order? | on each event fetch the current subscription → store event ids → daily comparison → "check again" button | Do not grant from the return page. Event order and `created` time are not reliable | [9][21] |
| Migration froze the site for minutes | Statement waiting for a lock behind a long transaction; everyone else queues behind it | short lock timeout with retries → non-blocking variants → expand and contract | `CONCURRENTLY` is slower and waits for old transactions as well | [10][11][12] |

## Sources

1. Azure Architecture Center, storage and data in multitenant solutions, https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/approaches/storage-data
2. PostgreSQL 19, Row Security Policies, https://www.postgresql.org/docs/current/ddl-rowsecurity.html
3. PgBouncer features, https://www.pgbouncer.org/features.html
4. PostgreSQL 19, Multicolumn Indexes, https://www.postgresql.org/docs/current/indexes-multicolumn.html
5. Use The Index, Luke, https://use-the-index-luke.com/no-offset
6. PostgreSQL, SELECT, https://www.postgresql.org/docs/current/sql-select.html
7. web.dev, Image performance, https://web.dev/learn/performance/image-performance
8. web.dev, Optimize LCP, https://web.dev/articles/optimize-lcp
9. Stripe, Subscription webhooks, https://docs.stripe.com/billing/subscriptions/webhooks
10. PostgreSQL, CREATE INDEX, https://www.postgresql.org/docs/current/sql-createindex.html
11. PostgreSQL, ALTER TABLE, https://www.postgresql.org/docs/current/sql-altertable.html
12. PostgreSQL, Client settings, https://www.postgresql.org/docs/current/runtime-config-client.html
13. web.dev, Web Vitals, https://web.dev/articles/vitals
14. PostgreSQL wiki, Slow Counting, https://wiki.postgresql.org/wiki/Slow_Counting
15. PostgreSQL, Populating a Database, https://www.postgresql.org/docs/current/populate.html
16. Amazon Builders' Library, Load shedding, https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload
17. Amazon Builders' Library, Queue backlogs, https://builder.aws.com/content/3EuRcgkTP1MI0c7zM8W6HL3WIqA/avoiding-insurmountable-queue-backlogs
18. PostgreSQL, Hot Standby, https://www.postgresql.org/docs/current/hot-standby.html
19. PostgreSQL, Replication settings, https://www.postgresql.org/docs/current/runtime-config-replication.html
20. PostgreSQL, pg_trgm, https://www.postgresql.org/docs/current/pgtrgm.html
21. Stripe, Webhooks, https://docs.stripe.com/webhooks
