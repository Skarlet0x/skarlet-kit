---
name: frontend-data-layer
description: Client-side data fetching, caching, mutations and state — React Query/TanStack Query, optimistic updates, invalidation, and loading and error states. Use when fetching data in a component, writing a mutation, handling loading or error UI, debugging stale or duplicated requests, deciding where state should live, or when the user mentions useQuery, useMutation, cache invalidation, or a UI that feels slow or out of date.
---

# Frontend Data Layer

Two failures dominate, and they are opposites. **Reads get all the attention and writes get none** — a codebase with many query hooks and few mutation hooks almost always has writes with no pending state, no retry, and no rollback. And **state that belongs on the server gets copied into component state**, where it immediately starts drifting.

## Where state lives

Classify before writing anything, because most state bugs are misclassification:

| Kind | Lives in | Examples |
|---|---|---|
| **Server state** | the query cache | anything fetched, ever |
| **URL state** | the URL | filters, tab, page, search, selected id |
| **Local UI state** | component state | open/closed, hovered, a draft being typed |
| **Global client state** | a store or context | theme, auth session, locale |

Rules that follow:

- **Never copy server data into `useState`.** The copy is stale the moment anything else updates it, and now you own the synchronization. Derive from the query result.
- **Anything a user should be able to link to, refresh into, or share belongs in the URL.** A filter in component state loses its value on reload and cannot be sent to anyone — this is the most common avoidable UX bug in a dashboard.
- `useState` for anything genuinely ephemeral. Do not reach for a global store because passing a prop felt tedious.
- Derive rather than store. Two pieces of state that must agree will eventually disagree.

## Queries

- **Query keys are the cache contract.** Every variable the query depends on goes in the key — filters, pagination, ids, locale. A key missing a variable serves the wrong cached data, and the bug looks like "sometimes it shows the previous user's results".
- Structure keys hierarchically (`['bookings', eventId, { status }]`) so you can invalidate a whole subtree.
- **Set `staleTime` deliberately.** The default of 0 refetches constantly. Reference data that changes hourly does not need a network round trip on every mount.
- **Bound every list query** — see `database-design`. An unbounded fetch can silently truncate and produce wrong totals.
- **Multiply the poll interval by the payload before shipping.** A large response on a short `refetchInterval` is a load problem for your backend and a battery problem on mobile. Prefer realtime subscriptions or a longer interval over aggressive polling.
- Never call a query hook in a loop, and never fire a per-row request from a rendered list — that is N+1 wearing a component costume. Batch it, or move the join into a view.
- Prefetch on intent (hover, route transition) rather than loading everything up front.

## Mutations deserve equal care

Every write needs four things, and most codebases ship one:

1. **A pending state** the UI actually shows. A disabled button with no spinner reads as broken.
2. **An error path** that tells the user what happened and what to do.
3. **Cache invalidation or an optimistic update**, so the screen reflects reality.
4. **Idempotency** for anything retryable — a double-submit must not create two records.

### Optimistic updates

Worth it when the write almost always succeeds and the user is looking at the thing being changed — toggles, reordering, marking as read, sending a message.

The full pattern is: snapshot the previous value, apply the change, **roll back on error**, and settle by invalidating. An optimistic update without a rollback is worse than none, because a failed write leaves the UI confidently wrong.

For destructive actions, prefer **local-first with a short undo window** over a confirmation dialog — it is faster for the common case and safer for the mistaken one.

### Invalidation

- Invalidate after a write, scoped as narrowly as the key hierarchy allows.
- Prefer invalidating over hand-patching the cache; hand-patching quietly diverges from what the server would return.
- A write that affects several screens invalidates all of them. A stale list after a successful create is the most-reported "it didn't save" that was actually a cache bug.

## Loading and error states

Every async surface needs all four states designed: **loading, empty, error, success.** Empty is the one that gets skipped, and it is the first thing a new user sees.

- No infinite spinners: every loading state has a failure path and a timeout.
- Skeletons that match the eventual layout, so nothing shifts when data lands.
- Errors say what failed and offer the next action — a retry button beats a red toast.
- Distinguish "no results for this filter" from "nothing exists yet". They need different copy and different actions.
- An error boundary catches render crashes so a component failure is not a white screen.

## Requests and races

- Cancel or ignore superseded requests. Two in-flight requests resolving out of order render the older result last — classic on search-as-you-type.
- Debounce input-driven queries.
- Never set state after unmount.
- Guard double-submit at the handler, not only by disabling the button — the button can be re-enabled by a re-render mid-flight.

## Realtime

- Reconcile subscription events into the same cache the queries use, so there is one source of truth on screen.
- Handle reconnect: refetch on resubscribe, because events during the gap are lost.
- Unsubscribe on unmount. A leaked subscription per mount is a slow memory and quota leak that only shows up in long sessions.

## A note on unlabelled controls

Not strictly data-layer, but it is the most common complaint about AI-assisted UIs and it belongs somewhere: **an icon-only control with no label and no tooltip is a guessing game.** An `aria-label` satisfies a screen reader and does nothing for a sighted user hovering over an ambiguous glyph. Give icon-only controls a visible label, or a tooltip, or both — and reserve bare icons for the handful that are genuinely universal (close, back, search). See `a11y-contrast` for the accessibility half.

## Review output

Report, in order: state that should be server or URL state but is in components; list queries with no bound; mutations missing pending, error or invalidation; per-row requests; and missing empty states. Count query hooks against mutation hooks — a large gap is a reliable signal that the write paths were never finished.
