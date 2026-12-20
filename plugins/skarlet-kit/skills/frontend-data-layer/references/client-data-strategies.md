# Client data strategies: caching, mutations, optimistic UI, realtime

Companion files: `offline-sync.md`, `playbooks.md`. "Query cache" = any server-state cache.

## Frame
- Client = lagging replica. Every on-screen value is a cached copy (DDIA ch13).
- Split requirements: **timeliness** (stale view; temporary; cure by refetch) vs **integrity** (loss, duplicates, contradiction; permanent until repaired). Spend effort on integrity: idempotent writes, version checks, rollback. Accept bounded lag on timeliness.
- Lag anomalies map to UI bugs: read-your-writes ("saved, list doesn't show it"), monotonic reads (second screen/device older than first), consistent prefix (reply before its question) (DDIA ch6).
- State home: server data -> query cache; linkable/refreshable -> URL; ephemeral -> component; session/theme/locale -> small store; offline queue/drafts -> persisted store with schema version. Form drafts: seed once from cache, never live-bind to a refetching entry.

### State home table
| Kind | Lives in | Examples |
|---|---|---|
| Server state | the query cache | anything fetched |
| URL state | the URL | filters, tab, page, search, selected id; a filter in component state is lost on reload and cannot be shared |
| Local UI state | component state | open/closed, hover, a draft being typed |
| Global client state | a store or context | theme, auth session, locale |

Derive rather than store: two pieces of state that must agree will eventually disagree. Reach for a global store only for state that is genuinely global, not to avoid passing a prop.

## Caching
### SWR defaults
- Freshness window by volatility: 0 volatile; minutes lists; hours reference; infinite immutable. Library default 0 = refetch every mount; always set it.
- Show "refreshing" inline when stale data is on screen; block only on first load.
- Fetch fresh and block (or show "as of") for decision inputs: balance before transfer, stock before purchase.
- Origin error + cached data: keep data, show banner (stale-if-error idea, RFC 5861).
### Keys
- Key = every input: ids, filters, sort, page/cursor, locale, **user/tenant id**. Hierarchical so a prefix invalidates a subtree.
- Clear the entire cache on sign-out/user switch.
- No secrets in keys (devtools, persisted caches). Stable param order; no fresh object identity per render under reference-equality caches.
### Cache shape
| Option | Default? | Upgrade trigger |
|---|---|---|
| Per-query document cache | yes | same entity shown in 3+ places, invalidation fan-out painful (measure) |
| Normalised entity store | no; early normalising is over-build (derived) | graph-shaped data, many views per entity |
| Local DB as cache | only if offline is required | see `offline-sync.md` |
### Invalidate vs patch
- Default: invalidate narrowest key subtree after write.
- Write response into cache only when response is the full authoritative entity AND every query containing it is patched.
- Never hand-insert into filtered/sorted/paginated lists (re-implements server query).
- Optimistic write + invalidate on settle = feel + truth.
- Whole-cache invalidate after every write = reload per write; too narrow = stale second screen.
### Pagination
- Cursor for anything mutating (offset skips/duplicates rows under change). Offset only for small static tables needing jump-to-page.
- Infinite scroll: cap pages in memory, virtualise rows; refetch of infinite list reloads every page sequentially, so reset to page 1 or cap.
- Bound every server response; avoid exact total counts on large tables ("10+").
### Prefetch/persist
- Prefetch on intent (hover/focus/route start), not everything on load; use rate, caps and side-effect rules in `performance` → `references/performance-techniques.md` (Preemptive caching). Seed detail from list row as placeholder flagged incomplete.
- Persisted cache: version it, drop on app upgrade/schema change, no PII beyond device-protected storage.

## Mutations
| Strategy | Use when |
|---|---|
| Pessimistic | money, irreversible, server-computed result, rare writes |
| Pending-row from mutation variables | add-to-list shown in one place; failure keeps row with retry |
| Optimistic cache write + rollback | toggle, reorder, mark-read, send, like |
| Local-first queue | offline requirement |

### Optimistic updates
- Skip when server computes/validates (price, availability, unique name), external effect, or high failure rate.
- Order: cancel in-flight reads of affected keys -> snapshot -> write -> on error restore + tell user -> on settle invalidate.
- Overlapping mutations on one entity: snapshot-restore clobbers the other; use per-field inverse patch, or refetch instead of restore.
- Serialise or last-intent-wins rapid repeats per entity.
- Keep a stable client key when temp id becomes server id (else row remounts, focus lost).
- Success toast only after server confirms.
- Verify with forced failure (state reverts + message), forced slow (pending visible), two rapid mutations (final = last intent).
### Undo window
- Recoverable destructive action: apply locally, "Undo" for seconds, commit on lapse (or soft-delete). Not for immediate external effects.
### Idempotency from client
- Mint request id at user intent (button press); reuse on every retry/replay; server enforces unique in same txn as effect (DDIA ch13 end-to-end). Transport retry, DB txn, broker alone cannot dedupe a browser resubmit.
- Handler-level in-flight guard keyed by intent; disabled button alone fails on re-render.
- Timeout = outcome unknown (DDIA ch9): read back or retry same id; never just "failed".
- Edits: send changed fields only, with last-read version as precondition; never a full record from an old-schema model (drops unknown fields, DDIA ch5 fig 5-1).

## Requests/lifecycle
- Cancel/ignore superseded requests; debounce typed queries (start 200-400 ms, measure); keep previous result as placeholder.
- Retry: idempotent GET only, backoff+jitter, capped; never 4xx validation; never non-idempotent write without request id.
- Timeout on every request; every loading state has a failure exit.
- No per-row requests; independent queries parallel; batch or server-side join on mobile networks.

## States
- Surfaces: loading, empty, error, success, plus modifiers stale/refreshing and offline.
- First load = skeleton; background refresh = inline indicator; refetch error with data = keep data + banner + retry.
- "No results for filter" != "nothing yet" (copy and action differ).
- Error classes (network, auth, validation, server) have different next actions; auth routes to sign-in preserving intent.
- Error boundary per region. Show data age where staleness matters.
- Unlabelled controls: an icon-only control with no visible label or tooltip is a guessing game for sighted users; `aria-label` serves screen readers only. Reserve bare icons for the universal few (close, back, search). See `a11y-contrast` for the accessibility half.

## Realtime
| Option | Best for | Upgrade trigger |
|---|---|---|
| Refetch on focus/reconnect | low change rate | users notice staleness mid-use |
| Polling | job progress, status | poll cost (requests x payload x clients) measurable or latency < interval |
| SSE / long poll | one-way push | need bidirectional |
| WebSocket / pub-sub | chat, presence | heavy two-way |
| OS push | app closed | not ordered, not guaranteed; can arrive before data is readable |
- Default handler: invalidate affected keys (safe when events are infrequent). Patch cache only with entity id + row version; drop events older than cached version.
- Event can outrun the read path: refetch until local version >= event version (DDIA ch10 cross-channel timing).
- On (re)connect: refetch or "changes since cursor"; gap events are lost.
- Own writes echo back: match by client id, no duplicate rows. Event over optimistic value: reconcile after settle.
- Unsubscribe on unmount; one subscription per channel; backoff+jitter reconnect; re-auth on token refresh; coalesce bursts (frame or 50-100 ms).
- Server filters per user; client events are untrusted display only. OS may suspend sockets silently: "connected" flag lies, use heartbeat.

## Archetypes
| Case | Default | First upgrade |
|---|---|---|
| Dashboard | doc cache, moderate window, focus refetch | server view/aggregate |
| CRUD list/detail | invalidate on write, pending row | optimistic toggle, cursor |
| Chat/feed | cursor + realtime into cache | optimistic send with client id, catch-up by cursor |
| Wizard/draft | persisted local draft, idempotent final submit | versioned autosave |
| Flaky mobile | persisted cache, SWR, backoff | offline queue |
| Job progress | poll with growing interval to terminal state | SSE; job table = truth |

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| "Sometimes shows previous user's/filter's data" | read key arrays; each input in key? sign-out clears cache? | missing key var -> add; clear on sign-out |
| Input wiped while typing | form values bound to query data | live bind -> seed draft once |
| Many query hooks, few mutation hooks | count `useQuery`-style vs `useMutation`-style calls | unfinished write paths: add pending/error/invalidate |
| Mutation without error path | grep mutations lacking error handler/rollback | add rollback+message |
| Optimistic write lacking rollback or cancel | grep `onMutate`-style code for snapshot, cancel, settle-invalidate | complete the 5-step order |
| Stale list after create | write handler invalidates nothing / wrong key | invalidate list prefix |
| Request storm | network panel: same key refetched per mount; interval x payload | set staleness window; lengthen poll or go realtime |
| Per-row request | fetch call inside list item component | batch/join server side |
| Out-of-order search results | no abort/token on typed queries | cancel superseded |
| Duplicate records after retry | create endpoint lacks client id + unique constraint | request id |
| Subscription leak | mount/unmount 100x, count channels | cleanup missing |
| Stale after reconnect | handler lacks refetch-on-resubscribe | add catch-up |
| Own message appears twice | optimistic row + echo | match by client id |
| Infinite spinner | async surface without error/timeout branch | add failure exit |
| Crash after app update | persisted cache unversioned | version + drop on mismatch |
| Server data copied to `useState` | grep state initialised from query data then synced in effect | derive instead |

## Further depth
DDIA ch6 (lag anomalies, sync engines), ch10 (cross-channel timing), ch13 (end-to-end argument, timeliness vs integrity). RFC 5861. TanStack Query docs (caching, optimistic updates): https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates
