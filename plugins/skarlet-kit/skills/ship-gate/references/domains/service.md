# Ship gate — backend / service

## Before deploy
- Migrations are backward compatible with the currently running version — during a rolling deploy both versions run at once. Expand first, contract in a later release.
- Every migration has a stated rollback, tested against a copy of production-shaped data.
- New indexes built without blocking writes where the engine supports it (on Postgres: `CREATE INDEX CONCURRENTLY`); a plain build locks the table.
- Connection budget computed: instances x pool size (plus workers, crons and edge functions) stays under the database's actual connection limit, with headroom for migrations.
- Migrations are tested against the oldest client version still in the field, since installed clients cannot be updated with the deploy.
- If the data store is shared by several applications, the ownership structure in `architecture-review` → `references/data-ownership.md` is in place; each table has one writer.

## Boundaries
- Every endpoint that reaches the database is authorized, including the ones added "temporarily".
- Input validated at the boundary with a schema, not with hand-written checks scattered downstream.
- Rate limiting on anything unauthenticated, and on anything expensive.
- Timeouts on every outbound call; a circuit breaker only where a slow dependency can exhaust a pool or thread budget, not as decoration on every call.
- Side effects that must accompany a state change (events, emails, webhooks) go through an outbox or equivalent, not a dual write.
- Client-supplied request ids make retried writes idempotent.

## Operability
- Health check reflects real dependency state, not a hardcoded `200`.
- One wide structured event per request carries the `release`, and the request id survives across services and is returned to the client.
- An alert exists on the primary journey's user-visible symptom (not just a cause such as CPU), and it routes somewhere you will actually see.
- A scheduled telemetry heartbeat with an absence alert shows when the pipeline itself dies.
- CI runs the architecture checks (import cycles, layer direction) from `ci-cd` → `references/ci-pipelines.md`.
- You can state how to roll back this deploy in one command.
