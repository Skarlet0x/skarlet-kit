# Config, process model and operability

The deployment-shape rules that still matter when the design looks fine on paper. Failure handling per dependency (timeouts, retries, breakers) is in `contracts-and-integration.md`; alert and SLO detail is in `monitoring-alerting`.

## Config and process (twelve-factor subset)
- Config lives in the environment, not the code, and differs per deploy. One build artifact is promoted through environments unchanged.
- Processes are stateless and disposable: anything in local memory or on local disk is lost on the next deploy, so sessions, uploads and caches need a backing service.
- Logs are an event stream to stdout, not files the app manages.
- Dev/prod parity: a different database engine or queue between dev and prod produces bugs that appear only in production.
- Dependencies are declared, isolated and locked; nothing relies on a globally installed tool.
- Admin and migration tasks run as one-off processes against the same release, not by hand on a box.
- Desktop and installed apps: the same rules hold for the build artifact and its config; local state lives in a documented per-user location with a migration path.

## Failure containment
- Bulkhead pools so one slow dependency cannot consume all capacity; breakers sit where a pool can be exhausted or a dependency has a rate cap.
- Define degraded behaviour per dependency: what still works when the cache, search index or email provider is down. "Everything 500s" is a choice, usually an unintended one.
- Build and test the rollback switch before a risky change, not during the incident.

## Operability
- Define the SLO before it is needed; the error budget turns "reliable enough?" into a number and lets it decide the trade-off.
- A request id survives every service boundary; without it a multi-service failure is guesswork.
- Health checks: readiness reflects whether this instance can serve, including instance-local dependencies; liveness checks only the process itself, because a dependency check there restarts the whole fleet on a database blip (`process-lifecycle.md`). A hardcoded 200 is neither.
- Alert on symptoms users feel (latency, error rate, staleness), not causes (CPU); cause-based alerts page for things nobody noticed.
- Quality goals state availability as a downtime budget per area (minutes per year), not "always up".

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| Secrets or hostnames in source or baked into the image | grep for URLs, keys, per-environment branches (`if env ==`) | config in code -> inject from environment |
| Upload, session or cache written to local disk | grep file writes outside temp; check what survives a redeploy | stateful process -> backing service |
| App manages its own log files or rotation | grep log-file handlers | log to stdout, let the platform collect |
| Different database engine or queue in dev vs prod | compare compose/dev config with deploy config | parity drift -> same engine locally |
| Health endpoint returns 200 unconditionally | read the handler | no real check -> split readiness and liveness; readiness probes what this instance needs (`process-lifecycle.md`) |
| No request id in logs of two services for one request | trace one request across logs | missing propagation -> add header and log field |
| Alerts on CPU or memory only | read alert rules | cause-based paging -> alert on user-visible symptom |
| One shared pool for all outbound calls | read client setup | no bulkhead -> pool per dependency |
