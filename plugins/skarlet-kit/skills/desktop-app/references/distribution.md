# Hosting and updating desktop software

Getting a build onto a user's machine, and replacing it later without breaking anything. Packaging basics are in `ship-gate` (`references/domains/desktop-native.md`); this is the delivery infrastructure.

The governing constraint: **an update mechanism is a remote code execution channel you built on purpose.** Everything below follows from making that channel safe, and from the fact that a failed update must never leave a user with no working application.

## 1. Pick the channel

| Channel | Use when | Cost |
|---|---|---|
| **Direct download + built-in updater** | you want control over release timing and the update UX | you own signing, hosting, and the updater |
| **Package manager** (winget, Homebrew, apt, Flathub) | technical users; you want discoverability | manifest maintenance, review lag |
| **App store** (Microsoft Store, Mac App Store) | consumer distribution, in-app purchase | review delays, sandbox restrictions, revenue share |

Direct download is the default for an internal or B2B tool. A store's sandbox often forbids exactly what a desktop tool needs — arbitrary filesystem access, spawning processes, talking to hardware.

## 2. Host the artifacts

You need somewhere immutable and cheap to serve binaries, plus a small metadata file the app polls.

- **GitHub Releases** is the pragmatic default. Free, versioned, has a stable URL pattern, and every mainstream updater supports it. Private repos work too, but the app then needs a token — usually a reason to move the artifacts elsewhere.
- **Object storage + CDN** (S3, R2, Azure Blob) when you want your own domain, download metrics, or artifacts decoupled from your source host. R2 has no egress fee, which matters once installers are hundreds of megabytes.
- **Never serve updates over plain HTTP**, and never from a host you do not control. Both turn the updater into an attack.

Rules regardless of host:

- **Artifacts are immutable.** Never overwrite `v1.2.0`; publish `v1.2.1`. Someone has cached, mirrored, or is mid-download of the old one.
- Keep old versions available. Rollback means "install the previous build", and that requires it to still exist.
- Publish checksums alongside, and the signature the updater verifies.

## 3. The update feed

A small file the app fetches on a schedule: current version, release notes, download URL, signature, minimum-supported version.

- **Per-channel feeds** — `stable`, `beta` — so you can test on real installs before everyone gets it.
- **Support staged rollout**: a percentage, or an explicit allowlist, so a bad build reaches 5% rather than everyone. This is the single most valuable thing the feed can do for you.
- Include a **minimum supported version** so the app can tell a user on a two-year-old build that they must update rather than silently failing against a changed API.
- Cache-control short enough that a rollback propagates quickly. A feed cached for 24 hours means a bad release is live for 24 hours.

## 4. Signing

Unsigned software gets a frightening warning, silent removal, or outright refusal. Two things changed recently that invalidate older advice:

**Since June 2023**, the private key for any publicly trusted OV *or* EV code-signing certificate must live on certified hardware — a FIPS-validated token or HSM. You can no longer keep a `.pfx` in CI. This is what makes traditional certificates awkward to automate.

**Since 2024, EV no longer buys instant SmartScreen reputation** — EV-signed binaries go through the same reputation-building as OV. The old advice to "buy EV to skip the SmartScreen warning" is obsolete, and EV is roughly three times the price for a benefit that no longer exists in that form.

### Windows
- **Azure Trusted Signing (Artifact Signing)** is the sensible default now: no hardware token, keys in a managed HSM, signs directly from CI, about $10/month for a small-volume tier. Generally available, for public trust open to organizations in listed countries (US, Canada, EU, UK and some others) and to individuals only in the US and Canada (read 2026-12-27).
- A traditional **OV certificate** (~$99/yr) if you are outside those regions or want a certificate you own outright — but budget for the hardware token and the resulting manual signing step.
- Either way, **reputation accrues to the publisher identity over time and volume.** Early downloads of a brand-new identity will still see warnings; this is expected and it fades.
- Timestamp every signature. Without a timestamp, everything you ever signed stops validating when the certificate expires.

### macOS
- Apple Developer ID certificate, then **notarize** and **staple** the ticket. Unnotarized software is blocked outright on current macOS, not merely warned about.
- Notarization is automated and part of the build, not a manual step before release.

### Linux
- Sign the repository (apt/yum) or rely on the store's own signing (Flathub, Snap).
- AppImage has no built-in trust model — publish a detached signature and a checksum, and expect users to ignore both.

## 5. Update mechanisms by stack

| Stack | Mechanism |
|---|---|
| **Electron** | `electron-builder` + `electron-updater`. NSIS differential updates on Windows, Squirrel/ZIP on macOS. Mature, works with GitHub Releases out of the box. |
| **Tauri** | Built-in updater, feed as a small JSON file with version, notes, signature and URL. Signature verification is on by default. |
| **macOS native** | **Sparkle** — the standard. Appcast XML feed, delta updates, EdDSA signatures. |
| **Windows native** | **WinSparkle** (the Sparkle port), MSIX with its own update servicing, or Squirrel.Windows. MSIX gets update handling from the OS, at the cost of packaging constraints. |
| **Python (PyInstaller/Nuitka)** | **`tufup`** — built on The Update Framework, actively maintained, handles signed manifests, key rotation and delta patches. (`PyUpdater`, which older guides recommend, is unmaintained — do not start there.) The simpler alternative is to check a version endpoint and download and run the new installer, which is easy to get subtly wrong. |
| **Anything** | Ship an installer that can upgrade in place, and have the app check a version endpoint and point the user at it. Least magic, most reliable, and a perfectly respectable answer for an internal tool. |

## 6. Rules the updater must follow

These are where update systems actually fail:

- **Verify the signature before executing anything.** An updater that downloads and runs without verifying has handed root to whoever can spoof your feed. This is the whole security model.
- **A failed or interrupted update leaves the previous version working.** Download fully, verify, *then* swap. Test by killing the process mid-update and mid-download.
- **Test the upgrade path from the previous release**, not just a clean install. Migrations of settings and document formats break here — see the file-format versioning rules in the skill.
- Never update while the user has unsaved work, and never restart without asking.
- Handle the unwritable-install-directory case: a per-machine install under Program Files needs elevation to update, and a silent failure there means the app never updates again.
- On Windows, a running executable cannot replace itself — the swap happens via a helper, on restart, or through the installer.
- Respect an offline or restricted network: fail quietly and retry later, never block startup on reaching the update server.
- Let users defer. A forced restart mid-task is how people disable updates entirely.

## 7. Operating it

- **Staged rollout for anything non-trivial**, and watch crash-free rate on the new version before widening.
- **Keep a rollback path.** Re-point the feed at the previous version and confirm clients downgrade — many updaters refuse to move backwards, so test this before you need it.
- Track version adoption. Knowing what share of installs is on which build tells you when you can drop compatibility.
- Report update failures. A silently failing updater looks identical to users who chose not to update.
- Have a plan for the long tail: an old version that can no longer talk to your backend should say so clearly rather than erroring.
- Certificate expiry is a calendar event. An expired certificate breaks new installs while existing ones keep working, so nobody notices until downloads stop converting.
