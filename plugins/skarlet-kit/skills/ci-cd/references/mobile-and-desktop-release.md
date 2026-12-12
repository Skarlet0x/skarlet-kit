# Mobile and desktop release

Core fact: **you cannot recall a shipped binary.** Rollback = halt exposure + flag off + forward-fix build, fast. So the safety net moves server-side (flags, kill switches, tolerant APIs) and into staged exposure. Stack-neutral; hybrid (webview-wrapped) apps inherit web *and* native problems.

## Staged rollout (store-distributed)
**How (generic):** submit with staged/phased option on; start small, widen only on health; halt on breach.
- **Platform A style (phased release):** fixed automatic schedule over ~a week (cumulative 1,2,5,10,20,50,100%), random sample of users with auto-update on; pause allowed (cumulative limit, ~30 days); can release to everyone early; users can still manually download the new version any time, so "phased" is not a hard gate. Removing the app from sale ends the phase. (developer.apple.com help: "Release a version update in phases")
- **Platform B style (staged rollout):** you choose the percentage and raise it manually; countries can be restricted but not removed after start; **halt stops further spread; users already updated stay on the new version**; resume continues; the only remedy is a new fixed release (support.google.com/googleplay/android-developer/answer/6346149).
**Decisions:** start 1-5% *(derived)*; step only after crash-free sessions and key-event rate for **that version** hold vs prior version at a minimum sample (hundreds of sessions, not a handful); each step soaks ≥ 24h to cover daily cycle and users who open the app rarely; review time ≠ rollout time (budget review delay into hotfix plans; expedited review request exists but don't rely on it).
**Pitfalls:** halting does not downgrade anyone; the 1% cohort may be power users/early adopters (biased) — compare against same-cohort baseline; new-version crashes arrive late via delayed crash upload; server-side change shipped same day as binary conflates causes; store-listing/metadata changes can restart review; releasing "to all" in a hurry bypasses the point.
**Verify:** per-version crash-free users/sessions, ANR/startup time, key journey completion, adoption curve; halt trigger written before release (e.g. crash-free drops > X pts vs previous version, or any data-loss report).
**Rollback:** halt → flag/kill switch off → forward fix → expedite review → staged again. Never promise "revert".

## Server contract with old clients
Treat every API as supporting all versions in the oldest-client window (see schema-and-data-rollout.md). Practices: send `client_version`/platform/build header on every request, log it in wide events; server tolerates unknown fields and enum values; additive-only changes in-place, breaking changes as new versioned endpoint; the client ignores unknown response fields and handles unknown enum values; feature capability negotiation (client lists capabilities, server answers) beats version-number comparisons; remote config for tunables so tuning doesn't need release. Hybrid apps: web assets bundled in binary are old-version too — remote-loaded web content creates a second, unreviewed release channel (check store policy; keep native shell stable, don't hot-swap behaviour that changes the app's purpose).

## Forced and soft update
| Mechanism | Use when | Notes |
|---|---|---|
| Soft prompt (dismissible) | normal releases | rate-limit nags |
| Hard block below `min_supported_version` | security fix, incompatible API, data-loss bug | served from remote config/endpoint independent of main API; must itself never be unreachable → fail-open to last known |
| Server returns "upgrade required" status | contract ending | client shows clear message + store link |
| Kill by deprecation date | long tail | announce, measure, then enforce |
Rules: the block screen ships in a version **long before** you need it (a client that doesn't know the mechanism can't be forced); test with min version > current; never block offline users from reading their own data *(derived)*; link must reach the store page; allow data export before block when possible. Pitfall: forced update before the new build is actually available in every store region/rollout %, locking out users with no update to install — gate min version on rollout reaching 100%.

## Version skew
Matrix to reason about: client N-k × server N × schema N × flags. Test "oldest supported client vs newest server" in CI with recorded requests; test "newest client vs previous server" too (client ships before server fully rolled, or server rolled back). Local data on device: migrate forward on launch, **never assume downgrade works** (user reinstalls older build or store rolls back): keep local schema migrations forward-only and make older builds refuse gracefully (detect newer db version → read-only/"update required" instead of corrupting). Offline queued mutations written by old client replayed after update must still be accepted — version the mutation format.

## Mobile release mechanics
- Version code strictly increasing; build number unique per upload; keep release branch/tag per store build, symbol/mapping files archived per build (otherwise crashes can't be symbolicated — check upload step in CI).
- Signing keys: upload key vs app-signing key (store-managed) — lose the upload key = recoverable via support; lose a key you solely hold = cannot update app. Back up keystores/certs offline, in two places, outside repo. Provisioning profiles/certs expire — calendar entry.
- Store review: ship-gate lists requirements; allow review buffer; test the exact submitted binary (release configuration, release signing, minified/obfuscated), not the debug build — minification strips reflection/serialization classes (symptom: release-only crash).
- Beta tracks (internal → closed → open): use as ring 0/1 (see release-strategies.md).
- OS-update drift: test latest and oldest-supported OS releases each cycle; re-test when new OS beta appears.
- In-app purchase/consent flows: reviewed separately — keep unchanged unless intended.

## Desktop release and auto-update
Operating channel detail lives in the kit's `desktop-app/references/distribution.md` (channel choice, hosting, signing, per-stack updater table). Below is only the decision layer.
- **The updater is a remote-code-execution channel.** Verify signature before executing; HTTPS only; feed from hosts you control; separate signing key from CI deploy credential; rotate with a documented procedure (key rotation needs the old key — plan in advance; update framework with signed-metadata roles, e.g. TUF-style, supports this).
- **Atomic swap:** download fully → verify → stage → swap on restart/helper; kill process mid-download and mid-swap in a test; previous version must still launch. Installer elevation vs per-user install decides whether silent update can work: per-user install avoids admin prompt (default for tools).
- **Feed fields:** version, notes, URL, signature, min_supported, rollout percentage/allowlist, channel. Deterministic per-install bucket (hash of install id) so a client's rollout membership is stable across polls; raising % only adds clients.
- **Staged:** beta channel → 5% → 25% → 100%, soak per step 24-48h, signal = update-success rate, post-update crash-free rate, launch success telemetry (opt-in/disclosed).
- **Rollback:** repoint feed to previous release AND ensure clients accept downgrade (many updaters refuse lower version — test; alternative: ship a higher version number that contains previous code, "roll-forward revert"). Feed cache TTL short (minutes) else the bad build lingers.
- **Frozen/bundled runtimes:** rebuild per OS from clean env; sign after final binary modification (signing then patching breaks the signature); smoke-test the frozen artifact on a clean VM without dev tooling (missing hidden imports/data files show only there); antivirus false positives on freshly frozen unsigned binaries — sign + submit to vendors.
- **User data migrations** on first launch of new version: back up data dir before migrating, forward-only, version stamp, and old version refuses newer data format politely.
- **Update-safe UX:** never restart with unsaved work; defer allowed; offline/unreachable feed silent; failure reported (otherwise indistinguishable from "user chose not to update").
- **Adoption telemetry:** version distribution tells when to drop compat and when to contract schema.
- **Certificate expiry:** expiry breaks new installs while old keep working → silent conversion drop; calendar it. Timestamp every signature.

## Hotfix path for installed software
Pre-build the fast lane: pipeline can produce signed artifacts from a tag in minutes; store expedited review contact path known; flags/remote config for mitigation; minimum-version gate ready; changelog template. A hotfix is cherry-picked onto release tag, full build/test/sign, staged at accelerated but non-zero steps (1% → 10% → 100% over hours) unless actively losing data (then straight wide + message).

## Detect (review signatures)
| Symptom | Check | Likely cause → fix |
|---|---|---|
| No way to force-update | grep client for min-version/`upgrade required` handling | missing mechanism → ship it now, before you need it |
| Min-version served by same API that may be down | trace where config comes from | single point of failure → static endpoint/CDN, fail-open |
| Requests carry no client version | inspect headers/log fields | can't size oldest-client window → add header + log field |
| Strict decode of server payloads | grep client for strict/exhaustive enum or schema decoders | crash on new value → tolerant decoding with unknown case |
| Release-only crash | compare debug vs release build settings (minify/shrink rules) | stripped classes → keep rules; test release build in CI |
| Unsymbolicated crashes | check CI uploads mapping/dSYM per build | missing artifact retention → upload step |
| Local DB migration without version guard | open app db with newer version, then old build | downgrade corrupts → refuse/read-only on newer |
| Updater downloads then runs without signature check | read updater code path | unsigned trust → verify before exec |
| Feed served over HTTP / cache >1h | inspect URL + headers | MITM / slow rollback → HTTPS, short TTL |
| Rollout bucket re-randomised each poll | read bucketing code | client flaps in/out → hash of stable install id |
| No halt criteria | search release checklist/runbook | none → write thresholds before staging |
| Keystore/cert only on one laptop or in repo | `git ls-files` keystore/pfx/p12; ask backup location | loss/leak risk → offline backups, rotate if committed |
| Signed then modified binary | order of build steps | signature invalidated → sign last |
| Forced update before rollout 100% | compare min_version bump timing | lockout → gate on availability |
| Frozen build works only on dev machine | run on clean VM | hidden imports/data files → spec file/collect rules |

## Pitfalls (stories, distilled)
- Halted a staged rollout expecting rollback; 10% users stayed on the bad build for 4 days awaiting review of the fix. Mitigation must exist server-side beforehand.
- Hard-block check lived in the broken build's own code path; the bug crashed before it ran. Block mechanism must be minimal and early at startup.
- Updater replaced install but not user config schema → silent settings loss. Test upgrade from previous release with real user data.
- Release candidate tested; store build rebuilt with different flags; tested artifact ≠ shipped artifact. Promote the tested artifact (12-factor: release immutable).

## Further depth
Kleppmann ch5 (compat); Majors ch11 (per-release comparison, post-deploy questions); Reilly ch6 (finishing, undiscoverable launches); Aryan ch8 (disablement); store docs linked above; kit `desktop-app/references/distribution.md`; `ship-gate` android/desktop domain files.
