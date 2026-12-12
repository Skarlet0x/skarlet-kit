# Architecture

<!-- Fill every section or delete it with a reason. Link to code instead of copying it. -->

## Purpose, users, scope, non-goals

<What this does, for whom, what it deliberately does not do.>

## Driving characteristics

- <Up to 3 measurable qualities, e.g. "p95 save latency under 300 ms".>
- Least important: <the quality we will trade away first.>
- Downtime budget: <minutes per year, per area>

## Architecture style

<Chosen style and why; see `architecture-review` → `references/styles.md`.>

## Context diagram

<!-- Mermaid. Solid lines for synchronous calls, dashed for asynchronous, every edge labelled, a key beneath. -->

```mermaid
flowchart LR
  user([User]) -->|HTTPS| app[This system]
  app -.->|event| ext[(External service)]
```

Key: solid = synchronous, dashed = asynchronous.

## Components

```mermaid
flowchart TD
  a[Component A] -->|calls| b[Component B]
```

| Component | Responsibility (one sentence, no "and") | Inputs / outputs | Depends on | Owned data | Enforcing tests |
|---|---|---|---|---|---|

## Data ownership

<Table-ownership list, only if the database is shared with another application.>

## Workflows

<Per critical workflow: trigger, preconditions, states, transition table, must-run-before orderings, failure handling, recovery.>

## Trust boundaries

<Where untrusted input enters, what is validated there, and why the boundary is where it is.>

## External dependencies

| Dependency | SLA (or "none") | Degraded behaviour |
|---|---|---|

## Glossary

<Domain terms, defined once.>
