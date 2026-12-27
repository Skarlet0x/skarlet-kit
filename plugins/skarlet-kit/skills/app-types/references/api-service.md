# API or backend service

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Shutdown and probes: `architecture-review` → `process-lifecycle.md`. Access and abuse: `security-gate`.

## Checklist

### Before building

- Every list is paged from version one with a finite default; adding paging later breaks clients. A size above the maximum is lowered to it, a negative one refused. [1]
- Contract file (OpenAPI or similar) is the source: requests are validated against it, and CI fails on a breaking difference from the released version.
- Decided and written: what counts as breaking. New enum values and new fields break strict clients, so tell clients from day one to accept unknown ones.
- One error shape everywhere, including 404, 413, 429 and errors from the proxy: stable code, message, field, request id.

### While building

- Access is checked at three levels: the object, each property (read and write), the function. A test calls every route with another user's ids. [2]
- Response fields come from an allow-list, never the serialised database row; a new column must not appear in the API by itself. [2]
- Page tokens are opaque (base64 alone is not enough), say nothing about rights, and access is checked on each page; changed filters with an old token are refused. [1]
- Idempotency key: unique per account AND key, stored with a hash of the request; same key with other content is an error, still running gives 409. Keep 24 to 72 hours. [3][4]
- No outside call inside a database transaction: commit, call, commit again, with a saved step to resume from. [4]
- Event and data change are written in the same transaction (outbox table); "save, then publish" loses events in a crash.
- Client timeout comes from the called service's p99.9 plus network, and covers DNS and TLS too. [5]
- Retries happen in one layer: 3 tries in each of 5 layers is up to 243 times the load on the database. [5]
- Remaining time is passed on with the call; work whose caller has given up is dropped. [6]
- Batch endpoints: maximum count, a result per item, and rate limits that count items, not requests. [2]
- Outgoing webhooks: signed with a timestamp, event id, retries over days, a replay button, two valid secrets during rotation, private addresses refused. [7][8]

### Before launch

- Load balancer checks look at the process and its local resources only; dependencies are watched elsewhere. A shared dependency in the check takes out all instances at once. [9]
- Capacity is kept free for the health route, so that a busy instance is not declared dead. [9]
- The application's idle timeout is longer than the load balancer's (60 s default on AWS ALB); otherwise occasional 502. [10]
- Overload test beyond the limit: successful answers per second must stay level, not fall. [6]
- Inventory: old versions, debug, metrics and docs routes, staging hosts; each has an owner or is off. [2]

### Once it runs

- Usage per client and version is recorded; without it nothing can be switched off.
- Retirement: `Deprecation: @<unix time>`, `Sunset` as HTTP date and not earlier, a link to the guide, short planned outages before the end. [11]
- Queues alert on the age of the oldest message at its first try, not only on length. [12]
- Periodic jobs get a fixed offset per host, not all at :00. [5]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| p50 is fine, p99 is bad | Trace of slow requests: waiting (pool, lock, GC) or working? Big accounts only? | cap page and payload → fix the wait → calls side by side → hedged second request for reads | A cache lifts the median and leaves the tail. Hedging under overload adds load |  |
| A dependency is slow and the whole service hangs | Threads or connections waiting on that one call | timeout → concurrency cap per dependency → fallback or part of the answer → circuit breaker → queue | A breaker switches abruptly and is hard to test; a retry budget (token bucket) is the gentler first step | [5] |
| Service does not come back after a short outage | Request rate against normal: retries? Empty cache? | shed early → limit retries → let clients in step by step → raise in small steps | Restarting everything empties caches and brings all clients at once. Backoff alone does not save it | [5][13] |
| Throughput is high, but clients see timeouts | Useful answers against all answers; age of a request when work starts | drop requests past their deadline → bounded, short queue → newest first when overloaded → more capacity | A longer queue is the popular wrong answer: work is finished after the caller has left | [6] |
| Queue grows and never empties | Arrival against finish rate; one message that always fails? One customer? | set aside poison messages → batch → more workers up to the database's limit → old messages to a side queue, fresh first | Newest first breaks order. After 1 h of outage, double capacity still needs about 1 h | [12] |
| Double order or double charge | Same key twice, or no key? Two workers with one message? | unique constraint on the business key → idempotency key → idempotent consumer | "Exactly once" from the broker does not cover your side effect. Check-then-insert without a constraint still races | [3][4] |
| Retry with the same key keeps returning the old 500 | Does the server store failures under the key? | document it → store only final results → resume from the saved step | Stripe's v1 deliberately replays a 500: a new key there may do the work twice | [3] |
| Random 502 without a log line in the app | Do they come after idle time or at deploys? | app idle timeout above the balancer's → drain before stopping → retry safe methods at the balancer | More instances do not change it | [10] |
| All instances unhealthy at once | What does the check test? A shared database? | local check only → balancer sends to all when all fail → cap on automatic removal | Then one broken instance needs another way to be noticed (error rate per instance) | [9] |
| Clients complain about 429 | Real abuse, polling, or bursts from one job? | show limit and remaining → burst allowance → webhook or `ETag` in place of polling → bulk endpoint → higher plan | Raising the limit for all removes the protection. Limit by account, not by IP: offices share one |  |
| Clients poll all day for changes | Share of answers without a change | `ETag` and 304 → `updated_since` with a cursor → webhooks → stream | 304 saves transfer, not the query, unless the version is cheap to read. `updated_since` misses deletions and late commits |  |
| Webhook receiver misses or doubles events | Delivery log: slow answer, wrong body, repeat? | verify the raw body → store, answer 2xx, work later → unique event id → fetch the current object → regular comparison | GitHub counts no answer within 10 s as failed and never repeats by itself: redeliver by hand or script. Stripe retries for up to 3 days and promises no order | [7][8] |
| Workers block each other on a job table | Lock waits on the same first rows | `FOR UPDATE SKIP LOCKED` → partial index on open jobs → delete or archive finished ones → a broker | A broker first is often wrong: you lose the shared transaction. Skip locked is not for reports | [14] |
| Event published, but no data (or the reverse) | Is publishing after the commit, or inside it? | outbox table with a sender → change stream from the database log | Outbox delivers at least once. An abandoned replication slot keeps log files without limit by default and fills the disk | [15] |
| A release broke a client nobody knew about | Diff of the contract; usage per version | roll back → additive change only → contract check in CI → new version for the one resource | `/v2` for everything doubles maintenance for years |  |
| The answer contains too much | Compare with the declared fields; who asks? | allow-list per role → test that unknown fields fail | Hiding it in the client is not a fix. GraphQL needs the check per field and a cost limit | [2] |

## Sources

1. Google AIP-158 Pagination, https://google.aip.dev/158
2. OWASP API Security Top 10 2023, https://api-security.owasp.org/editions/2023/en/0x11-t10
3. Stripe, Idempotent requests, https://docs.stripe.com/api/idempotent_requests
4. Brandur Leach, Idempotency keys in Postgres, https://brandur.org/idempotency-keys
5. Amazon Builders' Library, Timeouts, retries and jitter, https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter
6. Amazon Builders' Library, Load shedding, https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload
7. Stripe, Webhooks, https://docs.stripe.com/webhooks
8. GitHub, Webhook best practices, https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks
9. Amazon Builders' Library, Health checks, https://builder.aws.com/content/3Ev53O39izHCtWLzp4XU6t8PC1O/implementing-health-checks
10. AWS, Application Load Balancer attributes, https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html
11. RFC 9745, Deprecation header, https://www.rfc-editor.org/rfc/rfc9745.html
12. Amazon Builders' Library, Queue backlogs, https://builder.aws.com/content/3EuRcgkTP1MI0c7zM8W6HL3WIqA/avoiding-insurmountable-queue-backlogs
13. Slack, Incident on 2-22-22, https://slack.engineering/slacks-incident-on-2-22-22/
14. PostgreSQL, SELECT, https://www.postgresql.org/docs/current/sql-select.html
15. PostgreSQL, Replication settings, https://www.postgresql.org/docs/current/runtime-config-replication.html
