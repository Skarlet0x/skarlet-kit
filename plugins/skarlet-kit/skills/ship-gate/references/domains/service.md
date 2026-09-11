# Ship gate — backend / service

## Before deploy
- Migrations are backward compatible with the currently running version — during a rolling deploy both versions run at once. Expand first, contract in a later release.
- Every migration has a stated rollback, tested against a copy of production-shaped data.
- New indexes created concurrently where the engine supports it; a plain `CREATE INDEX` locks the table.
- Connection pool sized against the database's actual connection limit.

## Boundaries
- Every endpoint that reaches the database is authorized, including the ones added "temporarily".
- Input validated at the boundary with a schema, not with hand-written checks scattered downstream.
- Rate limiting on anything unauthenticated, and on anything expensive.
- Timeouts on every outbound call, and a circuit breaker on anything you call in a request path.

## Operability
- Health check reflects real dependency state, not a hardcoded `200`.
- Structured logs with a request id that survives across services.
- An alert exists for the failure you most expect, and it routes somewhere you will actually see.
- You can state how to roll back this deploy in one command.
