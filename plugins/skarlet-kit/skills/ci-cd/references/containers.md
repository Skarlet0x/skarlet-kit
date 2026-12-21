# Containers: when a project needs one, and how to write it

A container image records what the language lockfile cannot: the operating system, its packages and the runtime version. That is worth its upkeep when someone else has to run the result, and overhead when nobody does. Examples use Docker; other OCI tools behave alike. Test-stack rules are in `testing` → `references/hermetic-stack.md`, signals and shutdown in `architecture-review` → `references/process-lifecycle.md`, memory limits in `performance` → `references/memory-and-gc.md`.

Rules with a bold ID are the ones the kit's `code-guide` hook cites when it sees the pattern in new code; keep the ID when you edit the rule.

## When to use one
| Situation | Use |
|---|---|
| Service or worker deployed to servers | Dockerfile; the image is the artifact that CI builds once and promotes by digest |
| Project needs OS packages (a compiler, a PDF or image library, a database client) | Dockerfile or dev container, so the list is executable rather than prose in a README |
| Development and E2E need a database, cache, queue, storage or login server | compose file for those dependencies; the app itself may run on the host |
| Building or debugging for Linux from another OS (wheels, native modules, a failure only CI shows) | the same image CI uses; `cibuildwheel --platform linux` builds in containers locally |
| Agent working unattended | container that mounts only the project (below) |
| Script, library or CLI with no OS packages | none: lockfile, pinned runtime, `.venv` or `node_modules` |
| Windows or macOS desktop app, Android app | none for running it; a Linux container neither produces nor tests the real target *(derived)* |
| Platform builds from source (static hosting, serverless) | none until a system package forces it |

Speed measured in a desktop container tool describes its Linux virtual machine, not the host *(derived)*. Compare runs inside the same environment only.

## Writing the Dockerfile
- **CO-01** **Order by how often things change:** base, OS packages, manifest and lockfile, dependency install, then source. Copying the source first reinstalls every dependency on each edit.
- **Install from the lockfile in its strict mode** (`npm ci`, `uv sync --locked`).
- **Separate build and runtime stages.** Compilers and dev dependencies stay in the build stage; the final stage copies the result. Both use the same base distribution and version, or compiled modules meet a different C library *(derived)*.
- **Base image:** a slim Debian-type image is the safe default for Python and Node. Alpine is smaller but uses musl, so a package without a musl build compiles from source or fails *(derived)*.
- **Pin the base** by version tag plus digest, and let an update bot raise the bumps. A tag alone can change under you; a digest alone stops security fixes.
- **OS packages:** `apt-get update` and `install` in one `RUN` with `--no-install-recommends`, then remove `/var/lib/apt/lists/*`. In separate steps, the cached `update` goes stale.
- **No secrets in `ARG`, `ENV` or `COPY`:** they persist in the image, even when a later step removes them. Use `RUN --mount=type=secret,id=…` at build time and injected environment or files at run time.
- **`.dockerignore`** lists `.git`, `.env*`, `node_modules`, `.venv`, build output and local data. It keeps secrets and host-built binaries out, and the cache stable.
- **Run as a non-root user** with a fixed UID (the Node image ships `node`), and make only the data directories writable.
- **Start the process directly** in exec form, not through `npm start` or a shell.
- **Configuration comes from the environment**, so one image serves every stage. A value compiled into the bundle (`VITE_*`, `NEXT_PUBLIC_*`) breaks that: it is fixed at build time and public.
- **Lint with `docker build --check`.** Findings are warnings and exit 0 unless the file sets `# check=error=true`.

## Compose for local dependencies
- **CO-02** **`depends_on` waits for start, not readiness.** Give each store a `healthcheck` and use `condition: service_healthy`; use `service_completed_successfully` for a migration step.
- **Bind ports to loopback:** `127.0.0.1:5432:5432`. A bare `5432:5432` listens on every interface and can bypass the host firewall, which exposes a database with a throwaway password to the network.
- **Same engine and major version as production.** Pin it.
- **Local data is disposable by design:** migrations and a seed script recreate it with one command. Real personal data does not go into it.
- **Postgres image:** `POSTGRES_*` variables and init scripts apply only to an empty data directory, so changing them later does nothing until the volume is recreated. From version 18 the volume mounts at `/var/lib/postgresql`, up to 17 at `/var/lib/postgresql/data`.
- **`docker compose down -v` deletes the named volumes**, and the data with them. Confirm the project and its contents first; plain `down` keeps them. `system prune` keeps volumes unless `--volumes` is given.
- **Containers have no memory or CPU limit by default.** Set limits for anything that can grow, and test with the limits production has.

## Windows hosts
- Bind mounts from the Windows drive are much slower than files inside the WSL file system, and file-change events arrive only from the latter. For a heavy dev loop, keep the repository in WSL, use `compose watch`, or run the app on the host and only its dependencies in containers.
- `node_modules` and `.venv` built on Windows do not work in a Linux container. Exclude them from the mount with a volume *(derived)*.
- Shell scripts copied into an image need LF line endings (`.gitattributes`: `*.sh text eol=lf`); CRLF shows up as "no such file or directory" for a file that exists *(derived)*.
- Docker Desktop needs a paid subscription in companies with 250 or more employees or at least 10 million US dollars in annual revenue, and for government use (terms read December 2026).

## A container as an agent sandbox
- Mount the project only. Leave out the home directory, `~/.ssh` and cloud credentials, and pass short-lived tokens limited to this repository.
- Run as non-root without the Docker socket: whoever controls the daemon effectively has root on the host.
- Restrict outbound network to the hosts the task needs. The container protects the host's files; it does not stop data from leaving, including the agent's own credentials inside it (Claude Code docs, "Development containers").
- Changes to the mounted project are real, so work on a branch with everything committed.

## In CI
- Build once, push, and deploy by digest. Tag with the commit SHA; `latest` does not say what is running.
- Use an external layer cache (`cache-to`/`cache-from`). Cache mounts are not part of it.
- Build each architecture on a native runner or cross-compile; emulation can be much slower.
- Smoke-test the built image itself: start it with production-like limits, hit the health endpoint, stop it and check that it exits within the grace period.
- Scan the image and rebuild it on a schedule, because the base gets security fixes while the code stands still *(derived)*.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Every edit reinstalls dependencies | position of `COPY . .` | source copied before install → copy manifest and lockfile first |
| App starts before the database and crashes | `depends_on` form | start order is not readiness → healthcheck plus `service_healthy`, and a retry in the app |
| Changed database password or init script has no effect | age of the volume | init ran once on the empty directory → recreate the disposable volume |
| Local database reachable from other machines | `docker ps` shows `0.0.0.0:` | port published on all interfaces → `127.0.0.1:` prefix |
| Module fails with "invalid ELF header" or a missing `libc` symbol | OS and libc of the build and runtime stages | host-built or different base → `.dockerignore`, same base in both stages |
| "No such file or directory" for an entrypoint that exists | line endings; the interpreter on the first line | CRLF or missing shell → LF, install or change the interpreter |
| Secret visible in `docker history` or the image | `ARG`, `ENV`, `COPY .env` | baked in → rotate it, then use a secret mount |
| Stop takes 10 seconds, then exit 137 | `CMD` form, signal handler | signal never arrives → exec form, handler, `--init` |
| Reload misses edits, or the dev server crawls, on Windows | path of the bind mount | Windows drive mount → WSL file system or `compose watch` |
| Image is several times larger than the app | `docker history` sizes | build tools in the final stage → multi-stage build |
| Works locally, fails in CI with the same Dockerfile | base tag without digest; build context | moving tag, or an untracked file in the context → pin, fix `.dockerignore` |

## Sources
Docker docs: "Building best practices", "Multi-stage builds", "Optimize cache usage", "Build secrets", "Build checks", "Multi-platform builds", Compose "Control startup order" and "File watch", "Port publishing", "Resource constraints", "Docker Engine security", Desktop WSL best practices, Desktop license; Docker Official Image page for Postgres; uv "Using uv in Docker"; docker-node best practices; cibuildwheel setup; Claude Code docs, "Development containers" and "Sandboxing" (all read December 2026). Micha Gorelick's advice to keep a top-level Dockerfile (*High Performance Python*, ch1) is narrowed here to projects that deploy or need OS packages. Points not stated there are *(derived)*.
