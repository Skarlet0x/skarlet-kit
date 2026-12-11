# Secrets, keys, dependencies, build and release integrity

## 1. Secret classification: decide first

| Class | Examples | Where it may live | If leaked |
|---|---|---|---|
| Public by design | BaaS anon/publishable key, analytics id, public maps key (referrer-restricted) | client bundle | harmless only if authz/RLS is correct; restrict by referrer/app id |
| Server secret | service-role key, DB password, signing keys, webhook secrets, payment secret key, LLM API keys | server env / secret store only | rotate immediately |
| User secret | session tokens, refresh tokens, API keys issued to users, OTPs | hashed at rest where verifier-only | revoke + notify |
| Build/release secret | signing certs, store upload keys, publish tokens, CI deploy creds | CI secret store, scoped, ideally OIDC | rotate + audit builds |

Prefixes like `VITE_`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_` inline into bundles: anything there is public. Desktop/mobile binaries are public too: frozen Python builds, APK/IPA, Electron/Capacitor assets are trivially unpacked; a key inside is not a secret. Anything the client holds must be useless on its own (scoped, short-lived, rate-limited) or proxied through your server.

## 2. Where to keep secrets

| Option | Best for | Risk | Upgrade trigger |
|---|---|---|---|
| Local `.env` (gitignored) + committed `.env.example` placeholders | local dev | machine loss, accidental commit, shell history | second developer |
| Platform env/secrets (host, CI, functions) | solo/small prod | visible to anyone with project admin; shows in build logs if echoed | many services/environments |
| Cloud secret manager with IAM | multi-service, rotation | IAM misconfig | compliance, dynamic creds |
| Dynamic short-lived credentials (DB creds per workload, OIDC federation to cloud from CI) | high-value targets | integration effort | any long-lived deploy key you fear |
| Encrypted-in-repo (sealed secrets) | GitOps | key loss | rarely for solo *(derived)* |
| Password manager for human-held secrets | break-glass, registrar, root accounts | — | — |

Rules:
- Separate credentials per environment; prod secrets never on dev laptops or in preview deployments from forks/PRs. Preview/PR builds from untrusted branches get no secrets.
- Least privilege per secret: read-only DB role for reporting; per-function API keys; scoped tokens (repo-limited, expiry); separate keys per service so revocation is surgical.
- CI authenticates to cloud via short-lived OIDC federation, not stored long-lived keys; pipeline secrets limited to jobs/branches that need them; protect environments with required reviewers for prod.
- Never log secrets; scrub `Authorization`, cookies, query-string tokens in logs, traces, error reports, analytics, support exports. Don't put secrets in URLs (end up in logs/referrers/history), command-line args (visible in process list), or Docker `ARG`/image layers.
- App code reads secrets from one config module, fails at startup if required ones are missing, and never prints config.
- Rotation: schedule by risk (rotate on staff/machine change, on suspected exposure, and on an interval you will actually keep); design for two valid credentials during overlap (dual-key window); where a vendor allows one key only, stage, test, then swap and have rollback. A credential that can't be rotated without downtime is itself a finding. Signing keys (JWT): publish key id (`kid`), keep old public key until old tokens expire.
- Inventory: every secret has owner, scope, location, rotation date, and revocation procedure (kept in the OPERATIONS doc).
- Secret-bearing artefacts: backups, DB dumps, crash dumps, HAR files, screenshots, chat pastes, LLM conversation/context (agents read `.env`; add deny rules for env files and secret paths in agent permissions), Terraform state, Docker images, mobile app bundles.

## 3. Detection and prevention
Layers: pre-commit/`git-guard` (mechanical pattern block; kit hook covers high-signal formats) -> CI secret scan on full history and PRs -> host-side push protection -> periodic scan of built bundles and container images -> provider alerts. Combine pattern and entropy detection; tune allowlist with explicit inline justification; scanners miss custom/low-entropy passwords and secrets split across lines or base64-wrapped. Test the scanner with a canary token.
Honeytokens: plant fake credentials (canary keys) in repo/env; alert on use *(derived)*.

## 4. Leaked-secret response (see playbook)
Order: revoke/rotate first (assume already harvested; automated scrapers find public leaks within minutes), then assess blast radius via provider audit logs, then clean history, then prevent. History rewriting is hygiene, not remediation: forks, clones, caches and PR refs persist. Check for usage between leak and revocation (cloud trail, billing, unexpected resources, new users/keys/OAuth apps, webhook changes, mail forwarding rules).

## 5. Cryptography choices (don't invent)
- Use high-level, vetted libraries/APIs (AEAD like AES-GCM or ChaCha20-Poly1305; libsodium-style secretbox). Never ECB, never unauthenticated CBC, never reuse a nonce with the same key under GCM.
- Randomness: CSPRNG for tokens/ids (`secrets`, `crypto.randomBytes`, `getrandom`); `Math.random`/`random` for tokens is a finding.
- Token compare: constant-time compare for MACs/API keys/OTPs.
- Hashing: passwords = slow KDF (authn-authz.md); API keys you issue = store SHA-256 of a high-entropy key (fast hash is fine for ≥128-bit random); integrity = SHA-256+; MD5/SHA-1 only for non-security checksums.
- Keys: separate keys per purpose; KMS/HSM envelope encryption for data keys when key custody matters; version keys to allow rotation (store `key_id` with ciphertext).
- TLS: modern defaults, certificate validation never disabled (`verify=False`, `rejectUnauthorized:false`, `InsecureSkipVerify` are findings); HSTS; pin only with a rotation plan.
- Webhook verification: HMAC over the raw body with the provider secret, constant-time compare, timestamp tolerance (replay), reject on mismatch before parsing.

## 6. Supply chain

Threats: malicious/typosquatted/hallucinated package names, maintainer account takeover, dependency confusion (internal name published publicly), install-time scripts, compromised build tooling/CI actions, poisoned base images, abandoned packages, vulnerable transitive deps, tampered artefacts, model/plugin/MCP-server supply chain (llm.md).

### Adding a dependency: decision
1. Needed? Stdlib or ~20 lines beats a package. Fewer, bigger, maintained dependencies beat many tiny ones.
2. Verify the name resolves to the intended project: registry page, linked repo, release history, weekly downloads vs similarity to a popular name. An assistant-suggested package that you can't find a source repo for = possible hallucination; confirm exists before install.
3. Check maintenance (recent releases, issues), maintainers count, licence compatibility, install scripts (`preinstall/postinstall`, native build), transitive footprint.
4. Pin via lockfile; install in CI with the frozen/locked command (`npm ci`-style, `pip install --require-hashes`/lock tool, `cargo --locked`) so drift fails the build.
5. Run install scripts only for allowlisted packages (`ignore-scripts` default, opt in per need).
6. Review lockfile diffs in PRs for unexpected new packages, changed registry URLs, or resolved hosts.

### Keeping current
- Automated update PRs on a schedule, grouped, with a cooldown (don't adopt a release minutes after publication; malicious versions are usually yanked within days) *(derived)*. Security updates fast-tracked.
- Vulnerability audit in CI scoped to production deps; triage by reachability and exploitability, not count; record accepted risks with expiry. Dev-only tooling vulnerabilities matter less, except those that run in CI with secrets.
- Remove unused dependencies; one package manager per repo; no `latest`/`*`/git-branch dependencies in production.

### Build and release integrity
- CI workflows: least-privilege token permissions (read by default, write per job), third-party actions pinned to commit SHA, no `pull_request_target` checkout of fork code with secrets, no interpolating untrusted values (PR title/branch name/issue body) into shell steps (script injection), caches keyed by lockfile and never trusted across privilege levels.
- Publish via trusted publishing (OIDC) with provenance; 2FA/hardware keys on registry and source-host accounts; signed tags/artefacts for distributed binaries; SBOM generated per release.
- Desktop/mobile distribution: code signing keys in CI secret store or hardware; frozen build reproducible from locked deps; auto-update channel verifies signatures (unsigned update channel = remote code execution for all users); store-listing credentials guarded.
- Base images: pinned by digest, minimal, rebuilt on schedule, scanned; no secrets baked in; non-root user.
- Dependency confusion: scope private packages to your namespace and configure registry mapping so internal names never resolve publicly.
- Third-party scripts in web pages (analytics, chat widgets, tag managers) run with full page privileges: minimise, self-host or pin with subresource integrity where possible, load on pages without sensitive forms only.
- Third-party SaaS/APIs: least-scoped OAuth grants, review periodically, remove unused integrations and webhooks (persistent configuration), vendor breach = your rotation drill.
- Models/agent plugins/MCP servers: named source, pinned version, review before enabling; safe serialisation formats for model files (llm.md).

## Pitfalls (failure stories)
- Service-role key in `.env` committed in the very first commit; deleted from tip; still in history of a public repo; used within minutes.
- Key placed in `VITE_` variable "just for now"; shipped in production bundle; source maps published too.
- Frozen desktop app embedding a vendor API key; extracted from the executable; bill spike.
- `postinstall` of a compromised maintainer release stole environment variables from CI.
- Workflow took PR title into a shell `run:` step; fork PR exfiltrated the deploy token.
- Rotation done by editing the host env but not the CI/functions copy; weeks later an outage when the old key expired; team stopped rotating.
- `.env.example` containing a real value because it was copied from `.env`.
- Debug endpoint printed `process.env`.

## Detect (symptom -> check -> cause -> fix)
| Symptom | Check | Cause -> Fix |
|---|---|---|
| High-entropy/known-format strings in repo | secret scanner over full history (`git log -p` pattern grep: provider prefixes, `-----BEGIN`, `eyJ` JWT with service role claim) | committed secret -> rotate first, then purge history |
| `.env*` tracked or missing from `.gitignore` | `git ls-files | grep -E '\.env'`; read ignore file | exposure -> untrack, ignore, rotate |
| Secret name inside client-exposed prefix | grep env usage for `VITE_|NEXT_PUBLIC_|EXPO_PUBLIC_|REACT_APP_` with KEY/SECRET/TOKEN/SERVICE | public secret -> move server-side |
| Key strings in built output | grep `dist/`, `build/`, `.next/`, APK/ asar contents, source maps | shipped secret -> remove, rotate, drop maps from prod |
| Secrets in logs/errors | grep logging of `req.headers`, `process.env`, full request bodies, `config` dumps; check log samples | leakage -> allowlist log fields, redact |
| `.env.example` values look real | compare entropy/format against provider patterns | real secret committed -> placeholders |
| Same credential in dev/staging/prod | diff env sets across environments | blast radius -> separate creds |
| Long-lived cloud keys in CI secrets | inspect workflows for access-key vars | static key -> OIDC federation |
| Actions referenced by tag/branch (`@v3`, `@main`) | grep `uses:` | mutable ref -> pin SHA |
| `run:` steps using `${{ github.event.* }}` text | grep workflows | script injection -> pass via env var, quote |
| `pull_request_target` + checkout of PR head | grep | fork code with secrets -> split workflows, no secrets |
| Lockfile missing or install not frozen | check repo and CI install command | drift -> commit lockfile, frozen install |
| Dependency with `git+`/URL/`*` version, or typo-near name | read manifest | tamper/typosquat -> pin, verify source |
| Install scripts enabled for all | `.npmrc`/config | arbitrary code at install -> ignore-scripts + allowlist |
| `verify=False`, `rejectUnauthorized: false`, `--insecure`, `InsecureSkipVerify` | grep | MITM -> remove, fix CA trust |
| `Math.random`/`random.random` generating tokens/ids/codes | grep near token/otp/reset/session | predictable -> CSPRNG |
| `==` comparing secrets/signatures | grep webhook/HMAC verify | timing leak -> constant-time compare |
| Auto-updater fetches over HTTP/unsigned | read updater config | update RCE -> HTTPS + signature verification |
| Agent/IDE can read `.env` and secret dirs | inspect permission/deny config | secret into model context -> deny rules, use secret manager refs |

## Further depth
OWASP Cheat Sheets: Secrets Management, NPM Security, Cryptographic Storage, Password Storage (cheatsheetseries.owasp.org); Top 10 2025 A03 (supply chain), A04, A08; ASVS V11 (crypto), V13 (config/secrets) at asvs.owasp.org. Wilson ch9 (supply chain, SBOM, model artefacts, leaked hub tokens), ch6 (package hallucination).
