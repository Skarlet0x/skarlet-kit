---
name: frontend-data-layer
description: 'Client-side data: fetching, caching, mutations and sync. Use for useQuery/useMutation, cache invalidation, optimistic updates, realtime, polling, offline queues, or a UI that shows stale data.'
---

# Frontend data layer

Two failures dominate: writes with no pending state, retry or rollback, and server state copied into component state, where it drifts. Outbox, jobs and derived data: `architecture-review` → `references/side-effects-and-derived-data.md`. Bounding list queries: `database-design`.

## Reference table
| Working on | Read |
|---|---|
| State home, cache keys, freshness, invalidate vs patch, pagination, persistence | `references/client-data-strategies.md` (Caching) |
| Pessimistic vs optimistic vs queue, undo window, client request id | `references/client-data-strategies.md` (Mutations) |
| Loading, empty and error states, requests and races | `references/client-data-strategies.md` (States, Requests) |
| Poll vs SSE vs socket vs push, reconcile into cache, gap catch-up | `references/client-data-strategies.md` (Realtime) |
| Offline level, conflict policy, cursors, tombstones, resync | `references/offline-sync.md` |
| Task recipes (fetch, optimistic, realtime, offline, outbox, idempotent endpoint, jobs, derived data) | `references/playbooks.md` |

## Ask first
How stale may it be, and is it a decision input or display? Is the write reversible, and does it have an external effect? Must it work offline, for which entities, one user or shared records? Which old app versions are in the wild?

## Gates
State and queries
- Server data stays in the query cache; derive from the result. Filters, tab, page and selected id live in the URL.
- Every variable the query depends on is in the key (filters, page, ids, locale, user), and sign-out clears the cache; otherwise one user sees another's data.
- Set `staleTime` per query; the default of 0 refetches on every mount.
- Shared query hooks return the error with the data: `data ?? []` alone turns a failed load into an empty list that someone then saves over.
- Search, filters and sorting run where the paging runs; a browser filter over one page of 50 hides matches on the others.
- A self-saving editor keeps its own draft: a refetch never replaces unsaved edits, and each save carries its base version.
- Lists are bounded, with cursor pagination; no per-row requests or query hooks in a loop; superseded requests are aborted. Multiply poll interval by payload before shipping.

Mutations
- Every write has a pending state, an error path saying what to do, and narrow invalidation covering every screen affected; prefer invalidating to hand-patching.
- Pessimistic unless predictable and reversible. Optimistic means cancel in-flight reads, snapshot, write, roll back on error, invalidate on settle. Destructive actions get a short undo window over a confirm dialog.
- A client request id is minted at intent, reused on every retry and replay, and stored under UNIQUE in the server's effect transaction: a timeout is an unknown outcome, and a bare retry duplicates.
- Edits are version-checked; zero rows affected is a conflict, not success. Send changed fields only, because a whole-record upsert from an old client drops unknown fields.
- Guard double submit in the handler, not only by disabling the button.

Realtime
- Reconcile events into the same cache the queries use; refetch on reconnect because gap events are lost; unsubscribe on unmount.
- Payloads carry the row version; refetch until the local version is at least that. After a write the list shows it, and no second screen shows older state.

Offline and sync
- Level 0 or 1 unless a named user need; server authority plus a client queue.
- Hard constraints (unique, balance, capacity) are server-enforced and the UI handles rejection on sync; others may be reconciled afterwards.
- Conflict policy is named per entity; last-write-wins is a stated choice, never a default.
- Pull cursors are a server-assigned sequence, never client time or `created_at`; deletes are tombstones; a full resync path preserves the unsent queue. Never order by the device clock.

States
- Loading, empty, error and success for every async surface; every loading state has a failure exit; "no results for this filter" differs from "nothing yet"; an error boundary per region.

## Review output
Count query hooks against mutation hooks: a large gap means unfinished write paths. Use each reference's Detect table as the checklist.
