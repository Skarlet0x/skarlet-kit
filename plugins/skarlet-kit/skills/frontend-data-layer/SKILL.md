---
name: frontend-data-layer
description: 'Client-side data: fetching, caching, mutations and sync. Use for useQuery/useMutation, cache invalidation, optimistic updates, realtime, polling, offline queues, or a UI that shows stale data.'
---

# Frontend data layer

Two failures dominate and they are opposites. Reads get all the attention and writes get none: a codebase with many query hooks and few mutation hooks almost always has writes with no pending state, retry or rollback. And server state gets copied into component state, where it starts drifting. Server-side effects, outbox, jobs and derived data are `architecture-review` → `references/side-effects-and-derived-data.md`; bounding list queries is `database-design`; the accessibility of controls is `a11y-contrast`.

## Reference table
| Working on | Read |
|---|---|
| State home, cache keys, freshness, invalidate vs patch, pagination, persistence | `references/client-data-strategies.md` (Caching) |
| Pessimistic vs optimistic vs queue, undo window, client request id | `references/client-data-strategies.md` (Mutations) |
| Loading, empty and error states, requests and races | `references/client-data-strategies.md` (States, Requests) |
| Poll vs SSE vs socket vs push, reconcile into cache, gap catch-up | `references/client-data-strategies.md` (Realtime) |
| Offline level, conflict policy, cursors, tombstones, resync | `references/offline-sync.md` |
| Task recipes (fetch, optimistic, realtime, offline, outbox, idempotent endpoint, jobs, derived data) | `references/playbooks.md` |

## Intake
1. Is this data fetched, linkable, local, global or persisted (state home)?
2. How stale may it be, and what does a stale read cost: decision input or display?
3. Is the write predictable, reversible, retryable, with an external effect?
4. Must it work offline? Which entities, how much data, one user or shared records?
5. Which constraints are hard (unique, balance, capacity) and which compensatable?
6. How do updates arrive (poll, focus, push, realtime), at what event rate and payload size?
7. Which app versions are in the wild (installed mobile, offline devices)?
8. Who may see which rows (realtime and cache leaks)?

## Defaults
- Server state in a document cache; staleness window set per query; narrow invalidation after a write.
- Cursor pagination; bounded responses; abort superseded requests.
- Pessimistic unless the write is predictable and reversible; optimistic = cancel, snapshot, write, rollback, invalidate on settle. Destructive actions: short undo window over a confirm dialog.
- Realtime: invalidate affected keys, catch up on reconnect, carry the row version.
- Offline: level 0 or 1 unless a named user need; server authority plus client queue.

## Gates
State and queries
- Never copy server data into component state; derive from the query result. Linkable, refreshable or shareable state (filters, tab, page, selected id) lives in the URL.
- Every variable the query depends on is in the key (filters, pagination, ids, locale), and the cache is cleared on sign-out, because a missing variable serves another user's or the previous result.
- Set `staleTime` deliberately; the default of 0 refetches on every mount.
- Shared query hooks return the error along with the data. `data ?? []` alone turns a failed load into an empty list, and someone then edits or saves over data that still exists.
- Search, filters and sorting run where the paging runs. A browser filter over one page of 50 hides every match on the other pages.
- An editor that saves by itself keeps its own draft: a refetch never replaces unsaved edits, and each save carries the version it was based on.
- List queries are bounded (`database-design`); no query hook in a loop and no per-row request from a rendered list. Multiply poll interval by payload before shipping; prefer realtime or a longer interval.

Mutations
- Every write has a visible pending state, an error path saying what happened and what to do, invalidation or an optimistic update, and idempotency if retryable.
- A client request id is created at intent time, reused on every retry and replay, and stored under UNIQUE in the server's effect transaction, because a timeout is an unknown outcome and a bare retry duplicates.
- Edits are version-checked; zero rows affected (or a serialization error) means conflict, not success. Never send a whole-record upsert from the client, because older clients drop unknown fields.
- Optimistic updates cancel in-flight queries, snapshot, roll back on error and invalidate on settle; without rollback a failed write leaves the UI confidently wrong.
- Invalidate after a write as narrowly as the key hierarchy allows, covering every screen affected; prefer invalidating to hand-patching the cache.
- Guard double-submit in the handler, not only by disabling the button.

Freshness and realtime
- Read-your-writes and monotonic reads: after a write the list shows it, and a second screen never shows older state than the first. A push or realtime payload carries the row version; refetch until the local version is at least that.
- Reconcile subscription events into the same cache the queries use; refetch on reconnect because gap events are lost; unsubscribe on unmount.
- Reconcile with the server after an offline replay.

Offline and sync
- Classify each constraint as hard (server-enforced, UI handles rejection on sync) or compensatable (allowed offline, reconciled, with an apology path); client-only enforcement of unique or balance rules does not hold.
- Conflict policy is named per entity; last-write-wins is a stated choice, never a default.
- Pull cursors are a server-assigned monotonic sequence, never client time or `created_at`; apply pulls idempotently with an overlap window.
- Deletes are tombstones, and a full-resync path exists (expired cursor, unknown schema, corruption) that preserves the unsent queue.
- Never trust the device clock. Client events store device event time, device send time and server receive time.
- Old app versions round-trip unknown fields. Merge functions get property tests (commutative, idempotent); reorderable lists use fractional positions.

States
- Design loading, empty, error and success for every async surface; no infinite spinners (every loading state has a failure path); skeletons match the layout; "no results for this filter" differs from "nothing yet". An error boundary per region.

## Top pitfalls
1. Server data copied into component state; a key missing a variable.
2. Optimistic update without cancel, rollback or settle-invalidate.
3. Mutations missing pending, error or invalidation (the hook-count gap).
4. Retry without request id; a timeout treated as failure.
5. Realtime without reconnect catch-up, version check or cleanup.
6. Offline writes ordered by device clock; hard deletes or time-based cursors.
7. Out-of-order responses on search-as-you-type (cancel or ignore superseded requests, debounce).

## Review output
In order: state that should be server or URL state but sits in components; list queries with no bound; mutations missing pending, error or invalidation; per-row requests; missing empty states; offline paths without conflict policy. Count query hooks against mutation hooks: a large gap means the write paths were never finished. Each reference ends with a Detect table to use as the checklist.
