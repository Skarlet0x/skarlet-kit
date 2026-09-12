---
name: architecture-review
description: System design and architecture judgment — service boundaries, coupling, state, API contracts, and scaling. Use when designing a new system or feature, choosing between architectural options, adding a service or queue, designing an API, reviewing a technical design or RFC, deciding how to split or merge components, or when the user asks about scalability, system design, or "how should I structure this".
---

# Architecture Review

Most architecture damage is done early and cheaply, by a decision nobody wrote down. Two questions carry most of the value: **what does this couple to?** and **what happens when it fails?**

For a written design doc or RFC, or an audit of an existing codebase's shape, hand it to the `architecture-reviewer` agent — it reads the repo alongside the document, which is where intent and reality turn out to disagree.

## Start by resisting the architecture

The most common failure is not a bad design — it is an elaborate design for a problem that does not exist yet.

- Can this be a function in the existing codebase? A module? Only then a service.
- Splitting a service you do not need converts a function call into a network call with partial failure, versioning, and deployment coordination. That is a large permanent cost for a speculative benefit.
- A modular monolith with clean internal boundaries is a better default than microservices for almost everything a small team builds, and it leaves the split available later.
- Name the specific pain driving the change — independent scaling, independent deploy, team ownership, blast-radius isolation. "It's cleaner" is not one of these.

## Boundaries

- A boundary is worth drawing where the **data** is genuinely separate, not where the nouns are. Splitting by noun produces services that cannot answer a question without three network calls.
- Two components that must deploy together are one component. If a change routinely touches both sides of a boundary, the boundary is in the wrong place.
- Coupling to a *contract* is fine. Coupling to another component's **database** is the one to refuse — it makes their schema your API, permanently and invisibly.
- Depend inward, toward stable things. Business logic should not import the web framework or the ORM.
- Cyclic dependencies between modules are a design bug, not a build problem.

## State is the hard part

Everything difficult in distributed systems is state:

- Name the single source of truth for every piece of data. Two systems that both believe they own a value will diverge, and you will find out from a customer.
- A cache is a second copy with a staleness window — state its TTL and what a stale read costs.
- Anything retryable must be idempotent. For APIs that means an idempotency key; for jobs, an upsert on a business key. A retry that duplicates a payment is the canonical version of this bug.
- Prefer recomputing over storing derived state. Stored derived state goes stale silently.
- Distributed transactions are almost never the answer. Prefer one owner, or an explicit saga with a compensating action you have actually written.

## Config and process — the twelve-factor subset that still matters

- **Config lives in the environment**, not in the code, and differs between deploys. One build artifact promotes through environments unchanged.
- **Processes are stateless and disposable.** Anything in local memory or on local disk is lost on the next deploy — sessions, uploads, and caches all need a backing service.
- **Logs are an event stream to stdout**, not files the app manages.
- **Dev/prod parity**: the further they drift, the more bugs appear only in production. A different database engine between dev and prod is a bug generator.
- Explicit, isolated, locked dependencies. No reliance on anything installed globally.
- Admin and migration tasks run as one-off processes against the same release, not by hand on a box.

## API contracts

- Version from day one. Adding `/v1` costs nothing now and is painful to retrofit.
- **Expand, then contract.** Add the new field, migrate consumers, remove the old one in a later release. Both versions run simultaneously during a rolling deploy — a change that assumes otherwise breaks mid-deploy.
- Pagination on every list endpoint, before the collection gets big. Cursor over offset for anything that changes while being read.
- One error shape across the whole API, with a machine-readable code. Clients branch on codes, not on message text.
- Never break a consumer silently: removing a field, narrowing a type, or making an optional field required are all breaking.

## Failure behavior

Design the failure path deliberately, because it is what determines whether an outage is contained:

- Every network call has a timeout. An unbounded call is an outage waiting for a slow dependency.
- Retries use backoff and jitter, and only on transient errors — never on validation failures. Synchronized retries turn a blip into a thundering herd.
- Circuit breakers on anything in a request path, so a slow dependency sheds load rather than exhausting your connection pool.
- Define degraded behavior per dependency: what still works when the cache, the search index, or the email provider is down? "Everything 500s" is a choice, usually an unintended one.
- Bulkhead the pools so one slow dependency cannot consume all your capacity.

## Operability

- Define an SLO before you need one, and let it decide the tradeoff: an error budget converts "are we reliable enough?" from an argument into a number.
- Every service emits a request id that survives across service boundaries — without it, debugging a multi-service failure is guesswork.
- Health checks reflect real dependency state, not a hardcoded 200.
- Alert on symptoms users feel (latency, error rate, staleness), not on causes (CPU). Cause-based alerts page you for things nobody noticed.

## Write the decision down

An ADR is a page: **context, the decision, alternatives considered, consequences.** The value is the alternatives and the consequences — six months later the question is always "did we consider X, and what did we accept?" Keep them in the repo beside the code, and mark one superseded rather than editing history.

## Review output

State the decision being made, the constraint that actually drives it, and what it costs. For each finding: what breaks, under what load or failure, and the smallest change that addresses it. Distinguish **"this will not work"** from **"this will be expensive to change later"** — they lead to different decisions.
