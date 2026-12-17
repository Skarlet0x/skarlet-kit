# Process lifecycle: start, health, shutdown, exit

How a process starts, reports health, stops and exits decides whether deploys drop requests, whether a crash loop is visible, and whether the last minute of telemetry exists. Disposable stateless processes are in `config-and-operability.md`; rollout mechanics (surge, readiness during rollouts) in `ci-cd` → `release-strategies.md`; retries and timeouts per dependency in `contracts-and-integration.md`. Desktop apps: `desktop-app`; Android process death: `ship-gate` → `domains/android-capacitor.md`.

## Startup
- **Fail fast on bad config**: parse and validate all configuration at start into one typed object, and exit non-zero with a message naming the missing or invalid key. A process that starts and fails on first use passes the deploy and breaks the first user *(derived)*.
- **Do not do slow work at import or construction time** (connections, file reads): it makes start order matter and tests impossible (`python-idioms.md` "No work at import time"; Contieri 16.9).
- **Readiness comes last**: report ready only after warm-up (migrations checked, pools connected, caches primed if serving depends on them).

## Health probes: three questions, three probes
- **Startup**: "has initialisation finished?" Protects slow starts (large model load, cache warm) from being killed by the liveness probe. Until it passes, the other probes do not run (Kubernetes semantics; other orchestrators have equivalents).
- **Liveness**: "is this process able to make progress, or must it be restarted?" Check only the process itself: the event loop or worker threads respond, no deadlock. Never check dependencies: a database blip then restarts every replica at once and turns a short dependency outage into a full one. A failing liveness probe means restart, so a false positive is expensive.
- **Readiness**: "should this instance receive traffic now?" False during warm-up, while draining, and when an instance-local resource is unavailable (its pool cannot connect). A shared-dependency check in readiness removes every replica together, so decide per dependency whether "not ready" or "ready, degraded response" is better (`config-and-operability.md` "Define degraded behaviour").
- Probe endpoints are cheap, unauthenticated only on an internal port, and time out faster than the probe period. A hardcoded `200` is not a health check.

## Graceful shutdown
Orchestrators send SIGTERM, wait a grace period, then SIGKILL: Kubernetes `terminationGracePeriodSeconds` defaults to 30 s, `docker stop` to 10 s, systemd `TimeoutStopSec` to 90 s. Everything below must fit inside it, with headroom.
1. **On SIGTERM, stop being ready**: fail readiness, keep serving. Load balancers and endpoint lists update asynchronously, so new requests keep arriving for a few seconds; a short delay before closing listeners (a `preStop` sleep; Kubernetes has a native `sleep` action from 1.29, on by default from 1.30) avoids connection-refused errors during every deploy.
2. **Stop accepting new work**: close listeners, stop polling queues, stop the scheduler from starting jobs.
3. **Drain in-flight work with a deadline** shorter than the remaining grace: finish requests, ack or release messages (a released message returns after its visibility timeout, so consumers are idempotent), checkpoint long jobs so the next process resumes (`side-effects-and-derived-data.md`). Long-lived connections (WebSocket, SSE, gRPC streams) get a close frame and a reconnect hint, since they never drain on their own.
4. **Close resources in reverse order of creation**: worker pools, then clients and connection pools, then files.
5. **Flush telemetry last**: tracing and metrics SDKs batch in memory, so the spans explaining a crash are exactly the ones lost unless `shutdown()`/`force_flush()` runs (OpenTelemetry SDKs; error reporters have their own `flush`). Bound the flush with a timeout.
6. **Exit with a meaningful code**. A second SIGTERM or SIGINT during drain forces immediate exit.
- Serverless and short-lived functions are frozen after the response, so buffered telemetry and background promises may never run; flush before returning *(derived)*.

### Per runtime
- **Containers and PID 1**: the kernel does not apply default signal actions to PID 1, so a process without a SIGTERM handler ignores it and is SIGKILLed at the end of the grace period. Shell-form `CMD`/`ENTRYPOINT` (`CMD npm start`) runs `/bin/sh -c`, which does not forward signals; `npm`/`yarn` wrappers also forward unreliably. Use exec form (`CMD ["node", "server.js"]`), `exec` in entrypoint scripts, and a minimal init (`docker run --init`, tini) when the app spawns children or has no handler.
- **Python**: the default SIGTERM action kills the process without running `finally` blocks, context-manager exits or `atexit`. Install a handler that sets a stop event or raises `SystemExit`. asyncio: `loop.add_signal_handler` (Unix only) to cancel the main task; on Windows there is no SIGTERM delivery to rely on, only console control events. stdout is block-buffered when piped, so container logs lag or vanish on kill: `PYTHONUNBUFFERED=1` or explicit flushing (stderr is line-buffered since 3.9).
- **Node**: register `process.on('SIGTERM')` (a listener replaces the default exit). `server.close()` stops accepting; since Node 19 it also closes idle keep-alive connections, and `server.closeAllConnections()` ends the rest after the deadline. Set `process.exitCode` and let the event loop empty rather than calling `process.exit()`, which can cut off pending writes to piped stdout and pending telemetry. Timers and open handles keep the process alive: an exit that never happens is usually a forgotten interval or client.
- **Rust**: `tokio::signal::ctrl_c` and `tokio::signal::unix::signal(SignalKind::terminate())`; propagate shutdown with a cancellation token and wait for tasks with a tracker (examples: `tokio_util::sync::CancellationToken`, `TaskTracker`). `std::process::exit` skips destructors, so buffered writers lose data; `BufWriter` ignores errors on drop, so call `flush()` and check it.
- **C**: `sigaction`; the handler only sets a `volatile sig_atomic_t` flag or writes to a self-pipe (or uses `signalfd`), because only async-signal-safe functions may run there. `exit()` runs `atexit` and flushes stdio; `_exit()` does not, and is the right call in a forked child after a failed `exec`.
- **Kotlin/Android and desktop**: the OS ends the process without a signal you can count on (Android kills backgrounded apps; users close windows). Save state on the lifecycle callback (`onStop`, `aboutToQuit`, `before-quit`), persist work through a scheduler that survives the process (example: WorkManager), and treat unsaved state as lost on any exit (`desktop-app` "Document lifecycle").

## Exit codes
- `0` success, `1` general failure, `2` usage error (argument parsers such as argparse and clap use it). `126` not executable, `127` command not found. `128 + N` killed by signal N: `130` SIGINT, `137` SIGKILL (often the OOM killer, `performance` → `memory-and-gc.md`), `143` SIGTERM. `sysexits.h` codes (64-78) are optional and only worth it when a caller branches on them.
- Rust panics exit 101; an uncaught exception exits 1 in Python and Node.
- A non-zero exit is the only failure signal schedulers, CI and shells see: a job that logs an error and exits 0 is reported as success (`maintainability-review` gate "Check what actually executed").

## CLI conventions
- **stdout carries data, stderr carries diagnostics**: logs, progress, warnings and prompts go to stderr so `tool | next` and `> file` get clean output.
- **Exit non-zero on any failure**, including partial failure in batch mode (state in the summary how many items failed).
- `--help` prints usage to stdout and exits 0; a usage error prints a short hint to stderr and exits 2. `--version` exists.
- **Machine-readable output** behind a flag (`--json`) with a stable shape; human formatting may change, the JSON may not without a version.
- **TTY awareness**: colours, spinners and interactive prompts only when the stream is a terminal; honour `NO_COLOR`; no prompt when stdin is not a TTY (fail with a message, or take `--yes`).
- `-` means stdin/stdout; `--` ends options. Precedence: flags over environment over config file over defaults, and `--help` or a `config show` command reveals the effective values.
- **Broken pipe** (`tool | head`): Python raises `BrokenPipeError` and prints a traceback, Rust `println!` panics. Exit quietly instead (the Python `signal` docs "Note on SIGPIPE" show the pattern).
- **Destructive commands** default to a dry run or confirmation and report counts (global data-integrity rule). Secrets come from environment or files, never from argv, which other users can read in the process list.

## Resource pools
- **Size from the downstream limit**: database `max_connections` divided by (instances × pools per instance), minus headroom for migrations and admin; autoscaling and serverless multiply instances, so a pooler belongs in front (`data-ownership.md` connection budget; `performance-techniques.md`).
- **Acquire with a timeout**; an exhausted pool should fail fast with a named error, not queue requests forever. One pool per dependency (bulkheads, `config-and-operability.md`).
- **Create once, close on shutdown**: a client or pool constructed per request leaks sockets and pays connection setup every time; one never closed holds server-side sessions past the deploy.
- Validate or recycle idle connections (max lifetime below the server's or load balancer's idle timeout), or the first request after a quiet period fails.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| 502/connection refused during every deploy | timing of readiness flip vs listener close | no drain delay → fail readiness, wait, then close |
| Pods take the full grace period to stop, exit 137 | `docker stop` duration; `CMD` form; signal handler present | PID 1 ignores SIGTERM or shell does not forward → exec form, `--init`, handler |
| Whole fleet restarts when the database blips | liveness handler contents | dependency in liveness → liveness checks only the process |
| Slow-starting service in a crash loop | restart reason "liveness probe failed" during init | no startup probe → add one sized to worst-case start |
| Last spans or error reports before a crash missing | shutdown path calls SDK `shutdown`/`flush`? | buffered telemetry dropped → flush with timeout on exit |
| Python container logs appear late or not at all | `PYTHONUNBUFFERED`; stdout piped | block buffering → unbuffered or flush |
| `finally`/cleanup never runs on stop (Python) | SIGTERM handler installed? | default action kills → handler raising `SystemExit` |
| Node process never exits after tests or shutdown | open handles (`--detect-open-handles` in Jest; `why-is-node-running`) | timer, socket or client left open → close it on shutdown |
| Cron job "succeeds" while failing | exit code of the script path that logs the error | exits 0 after an error → non-zero exit |
| Pipeline output corrupted by log lines | where logs and progress are written | diagnostics on stdout → stderr |
| `too many connections` after scaling out | pool size × instances vs server limit | pool sized per instance in isolation → budget, pooler |
| Queue messages processed twice after deploys | consumer stop path; ack timing | killed mid-message → drain on SIGTERM, idempotent consumer |

## Sources
Kubernetes docs: "Configure Liveness, Readiness and Startup Probes", "Pod Lifecycle" (termination), "Container Lifecycle Hooks" (sleep action, 1.29/1.30). Docker docs: `docker stop`, `--init`, Dockerfile exec vs shell form. systemd.service `TimeoutStopSec`. Python `signal` docs (SIGPIPE note), What's New 3.9 (stderr buffering). Node.js docs: `process` signal events and `exitCode`, `http.Server.close`/`closeAllConnections`. Tokio docs `tokio::signal`; `tokio-util` `CancellationToken`/`TaskTracker`; Rust `std::process::exit`, `BufWriter`. POSIX `sigaction` and signal-safety(7). OpenTelemetry SDK specification (`Shutdown`, `ForceFlush`). Contieri 16.9. Startup validation, serverless flush and drain ordering are *(derived)*.
