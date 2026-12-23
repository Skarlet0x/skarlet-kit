# Data modeling: model choice, keys, hierarchies, time

Sources: DDIA ch3, ch5, ch6, ch12; Alexopoulos ch2-3, 6-7, 12, 14; Barrasa ch3, 9, 11; Ford ch6, ch9. Postgres examples are labelled.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## Choosing the model

| Need | Default | Upgrade trigger (measured, not predicted) |
|---|---|---|
| Transactional app data, any size the owner has | Normalized relational | none |
| Per-record blob with no cross-record queries (settings, LLM trace payload, draft form) | `jsonb` column on a relational row | you filter/join inside it on a hot path → promote key to column |
| Variable-depth traversal (dependency, org chart, bill of materials) | Edge table + recursive CTE with cycle guard + depth cap | a *named* query class measured too slow after indexes; Barrasa's graph-vs-SQL case rests on an unmeasured strawman |
| Money, credits, stock, anything audited | Immutable ledger table (append-only, compensating rows) + derived balance | needing replay of intent → event sourcing; rarely justified solo |
| Time series / logs | Plain table, partitioned by time so retention = drop partition *(derived)* | write volume beyond one node |
| Documents with many-to-many links | Still relational; document stores lose joins and push integrity into app code | — |

- Non-relational store only when a named access or flexibility pain exists. State it in DECISIONS (Ford ch6).
- "Schemaless" = schema-on-read. The implicit schema lives in code; version it (`schema_version` in jsonb) and handle old shapes at read (DDIA ch3).
- Embed one-to-few; genuinely many → table. jsonb arrays that grow without bound = table in disguise.
- Label every datum **system of record** or **derived** (cache, index, denormalized column, matview, embedding). Derived must be rebuildable from the record (DDIA ch1, ch13).
- Do not let wire format (webhook, API, RDF/JSON shape) dictate tables (Barrasa ch2).

## Normalization vs denormalization

- Normalize anything human-meaningful that can change (names, labels, prices): store the id, not the text (DDIA ch3).
- Denormalize only (a) immutable-at-event-time facts → **snapshot** (below) or (b) measured read cost → derived copy with a named update mechanism.
- A derived copy needs: owner of the update, same-transaction maintenance (counter + row in one txn), rebuild query, drift check. A denormalized counter updated outside the row's transaction drifts silently (DDIA ch8; Barrasa ch11).
- One fact, one representation. If one question has two equivalent queries (`kind='x'` vs `x_id is not null`; `children` array vs `parent_id`), expect divergence; keep one, derive the other in a view (Alexopoulos ch4).
- Reporting reads: view / matview / export, never ad hoc against the hot path (Ford ch14). Matview refresh reprocesses everything; incremental maintenance only when naturally incremental (per-day sum) (DDIA ch12).

## Keys and ids

| Option | Use when | Risk |
|---|---|---|
| Identity/serial bigint | internal-only, single primary | reusable after restore/failover → never give to external systems (cache keys, search index, storage paths); GitHub-style leak (DDIA ch6) |
| UUIDv4 | ids exposed, client-generated (offline, idempotency) | unordered index locality; fine at owner scale |
| Time-ordered UUID/ULID | need rough insertion order + client generation | order ≠ causality; skew across devices; never use as sync cursor |
| Natural key | real-world uniqueness exists (country+city, slug within tenant) | composite: "London" alone is wrong; add UNIQUE, keep surrogate PK |

- Surrogate PK + UNIQUE on natural key. Find-or-create keys on the natural key **only**, never the whole row (Barrasa ch3: merge-on-full-pattern duplicates parents). Parents first, one transaction.
- 64-bit ids to JavaScript as strings; JSON numbers lose precision above 2^53 (DDIA ch5).
- Never reuse a retired id, enum value, column name or jsonb key with a new meaning (DDIA ch5).
- Client-generated request id = the dedup key for non-idempotent writes (see transactions-and-concurrency.md).
- Python `hash()` is process-randomized; never persist or bucket by it. Use a stable digest (DDIA ch7).

## Roles, subtypes, lookups (Alexopoulos ch6-7, ch12)

- Roles (customer, author, member) are non-rigid: rows/status in a link table, never table identity of person/org.
- Row may point to a person **or** an organisation → two nullable FKs + `CHECK (num_nonnulls(person_id, org_id) = 1)`.
- Subtype table only if all hold: own columns/constraints, code or queries branch on it, membership rarely changes. Volatile membership (size band, "premium", "active") = derived in a view.
- Lookup table only if facts attach to the value (language → code, name, rtl) or it has independent life. Otherwise CHECK-constrained column. Numbers, dates, ids are never lookup tables.
- Enum/vocabulary value earns its place only with a behaviour or query that differs. Retire with `deprecated_at` + `replaced_by`; never delete or reuse.
- Category vs instance (recipe vs logged meal; product vs purchased unit; template vs session): two tables with role-explicit names, not one table with a flag.
- 3+ participants or own attributes (booking with place/date/price) → own table, not a forced binary join. Fact about a link lives on the link row.
- Define "absence" per nullable column: unknown, not applicable, or none. Never default boolean to false when unknown is possible (consent, allergy) (Alexopoulos ch3).

## Hierarchies and graphs

- **One edge meaning per hierarchy column/table** (kind-of, part-of, member-of, located-in). Transitive closure over a mixed `parent_id` yields nonsense (Alexopoulos ch7). No overloaded `parent_id`.
- Representation options: adjacency list + recursive CTE (default); materialized path / `ltree` for read-heavy subtree queries; closure table when rollups hot and writes rare; nested sets almost never. Pick adjacency until a measured plan says otherwise.
- Every recursive query: cycle guard (path array or `CYCLE` clause) + depth cap. Bidirectional edges return the start node at depth 2 (Barrasa ch3: need `start <> end`).
- Symmetric edges stored once: `CHECK (a < b)` + UNIQUE(a,b) (Barrasa ch9).
- Multi-parent/dependency edges declare combination mode (all, any, k-of-n, weighted sum) and optional validity range; a bare edge is ambiguous (Barrasa ch11).
- Named invariant tests for any tree/DAG/weighted table: acyclic, no orphans, weights sum to declared total, consumption ≤ capacity. Derived totals computed, or updated in the same transaction (Barrasa ch11).
- Reorderable lists: fractional/lexicographic position, never dense integer (renumbering conflicts across devices) (DDIA ch3).
- Graph store: needs a measured failing query class on Postgres. Barrasa's own comparison does not meet that bar.

## Time and history

- `timestamptz`, UTC. Representation ≠ trust: device clocks never order writes; ordering comes from server-assigned sequence/version (DDIA ch9).
- **DM-TIME-01** **A time a person types is a wall-clock time in some place's zone.** `2026-10-10T19:00:00` without an offset is read in the database session's zone, usually UTC, so 19:00 in Berlin comes back as 21:00, and an edit form that loads and saves it moves it again each time. Convert with the venue's or user's zone at one boundary, in both directions, and store the zone name beside a future appointment, because its offset can change. Test the round trip: enter 19:00, reload, expect 19:00; save another field, expect 19:00; once in summer and once in winter, with the test process in a different zone.
- Client-originated events store three times: device event time, device send time, server receive time. Correct event time by (receive − send) (DDIA ch12).
- **Snapshot** historically needed reference data into the record: price, tax/VAT, FX rate, plan, category label, model + prompt version. A join to the current value gives different answers on reprocessing (DDIA ch12; Alexopoulos ch14).
- Options for changing facts: (a) snapshot on the transaction row (default for facts consumed once), (b) `valid_from/valid_to` (`tstzrange` + exclusion constraint against overlap) for facts queried "as of t", (c) append-only history/audit table via trigger or app. Pick (a) unless "as of" queries exist.
- Soft delete: `deleted_at` column breaks UNIQUE (partial unique index `where deleted_at is null`), breaks FKs, leaks through every query, and is not erasure. Prefer archive table or hard delete + audit row unless undelete is a product feature. If used: view for live rows, RLS/default filter, partial uniques, retention job.
- Deletion ≠ erasure: dead tuples, replicas, backups, logs, derived stores keep data. Immutable ledger holding personal data needs a deletion story (keep PII outside the ledger; crypto-shredding only moves the problem to the key store) (DDIA ch4, 12).
- Retention is per table for personal data and LLM logs; default delete.
- Pre-image: before any data-writing change keep restorable prior values; rolling back code never repairs data (DDIA ch11).
- Replication/CDC/export mirroring columns makes the schema a public API; publish a view or outbox instead (DDIA ch12).

## Types and constraints (baseline)
- Types carry meaning: money as integer minor units or `numeric` (never float), timestamps as `timestamptz` stored UTC, enums or CHECK constraints instead of free-text status columns.
- `NOT NULL` wherever null is not legitimate, so the write fails at the boundary instead of a dashboard failing at read time. Unique constraints on natural keys: "should be unique" is how duplicates appear.
- Foreign keys carry a deliberate `on delete` behaviour; "it never happens" is not a constraint.
- Expose derived values instead of raw sensitive ones (a view or generated column giving `age`, with `date_of_birth` kept server-side); see `privacy-consent`.

## Detect

| Symptom | Check | Likely cause → fix |
|---|---|---|
| Numbers differ between two screens | grep for the same quantity computed twice (`sum(`, client reduce) | duplicate representation or client aggregate → one view/function |
| A time is off by whole hours, or moves on each save | string built from date and time without offset, sent to `timestamptz` | zone lost at the write → convert with the place's zone; repair stored rows from audit or backup |
| Historical report changes after price/rate edit | joins from fact rows to mutable reference tables | no snapshot → copy value at write; backfill from audit if possible |
| Duplicate rows for "same" thing | `select key, count(*) … group by … having count(*)>1`; absence of UNIQUE in DDL | find-or-create on full row, or no constraint → UNIQUE + `on conflict` on natural key |
| `parent_id` with several `kind` values | `\d`/schema: self-FK plus `type` column; recursive CTE without `cycle`/depth | overloaded edge → split tables per edge meaning; add guard |
| `deleted_at` columns | grep DDL; compare UNIQUE definitions | uniques not partial; queries missing filter → partial index + view |
| Boolean column defaulting false, semantic "unknown" | DDL `boolean not null default false` on consent/flags | tri-state or nullable with documented meaning |
| Ids in URLs, caches, storage paths | `serial`/`identity` ids crossing system boundary | reusable ids → UUID or never-reused sequence |
| jsonb with filters in WHERE on every query | grep `->>` in WHERE/ORDER | promote to column + index; add `schema_version` |
| Lookup table with 2 columns (id, name) and no FK use | catalog | CHECK column or text key |
| Reorder implemented as `position int` + loop update | grep `position = position` | fractional index |
| Device `Date.now()` used as sort/merge key | grep client timestamps in order-by / LWW | server sequence; store three times |

## Further depth
DDIA ch3 (normalization, schema flexibility, event sourcing caveats), ch12 (time-dependent joins); Alexopoulos ch6-7, ch12 (representation dilemmas); Barrasa ch3, ch9, ch11; Ford ch6 (database type survey).
