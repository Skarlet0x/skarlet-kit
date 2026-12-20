---
name: dependency-management
description: Choosing, adding, upgrading and removing dependencies across npm, pip, cargo and system packages. Use when adding a library, upgrading or auditing dependencies, resolving a version conflict or peer warning, dealing with a deprecation or breaking change, setting up or triaging Dependabot or Renovate pull requests, or when the user asks whether to use a package or how to keep dependencies current.
---

# Dependency Management

Every dependency is code you did not write, cannot fully review, and are responsible for anyway. The goal is not the fewest dependencies — it is that each one is worth what it costs.

## Before adding one

Ask in this order:

1. **Is it twenty lines of my own code?** A date-formatting helper, a debounce, a clamp. Writing it is usually cheaper over the project's life than owning the dependency.
2. **Does the platform already do this?** `Intl` for formatting, `fetch`, `crypto.randomUUID`, `structuredClone`, `URL`, `AbortController`. A surprising share of small utility packages predate their platform equivalent.
3. **What does it pull in?** Check the transitive tree, not just the package. One small helper dragging forty packages is forty packages.
4. **Is it maintained?** Last release, open issue trend, whether a security report has ever been answered. A package with one maintainer and no release in two years is one you will end up owning.
5. **Can I remove it later?** A library touching every file is a marriage. One behind an adapter is a rental.

**Verify a model-suggested package exists and is reputable before adding it.** Models invent plausible package names, and attackers register those names (package hallucination, Wilson ch. 6). Look the name up in the registry, check the publisher, creation date, download history and repository link, and compare it against the library you meant. Do this for every package a model proposes, including your own suggestions in an agent session, because a nonexistent name that installs is a squatted one.

**Check for an install script.** A `postinstall` runs arbitrary code on every machine that builds the repo, CI included. That is not a reason to refuse the package, but it is a reason to look. npm 12 skips dependency install scripts until they are approved (`npm install-scripts ls`, then `approve <package>`) and only warns, so a package that builds or downloads a binary on install can be silently incomplete. Approve by name, after reading the script.

## Lockfiles

- Committed in every project, including for libraries, where the lockfile pins your *development* environment even though consumers resolve their own.
- CI installs from the lockfile in frozen mode (`npm ci`, `uv sync --frozen`, `poetry install --sync`), so a build never silently resolves something new.
- **Review the lockfile diff.** A one-line manifest change that alters four hundred lockfile lines deserves a look; that is where a compromised transitive package arrives.
- Change the manifest and regenerate rather than hand-editing a lockfile, because a hand edit drifts from what the resolver would produce.
- **Platform-specific packages:** npm lockfiles written on one system can omit the optional binaries of another (npm/cli issue 4828). "Cannot find module …-linux-x64…" in CI means regenerate the lockfile from scratch and check that it lists every target platform.
- **A missing prebuilt binary becomes a source build** that needs a compiler, usually right after a new Python or Node release. Check that wheels or prebuilds exist for your platform and version before upgrading the runtime.
- One package manager per project. Two lockfiles means two different dependency graphs and a bug nobody can reproduce.

## Version ranges

- Applications pin tightly and upgrade deliberately; the lockfile makes this concrete.
- Libraries use ranges, so consumers are not forced into conflicts.
- Pin exactly anything that has burned you, and anything where a patch release changed behavior.
- Pin CI actions and base images to a digest or SHA, not a moving tag — a tag can be repointed at different code.

## Upgrading

Little and often. A dependency two majors behind is a project; the same dependency upgraded each release is an afternoon.

- **Automate the proposal, not the merge.** A bot opening upgrade PRs is good; auto-merging them without tests passing is how a supply-chain compromise ships itself.
- **Patch and minor**: batch them, let CI decide, glance at the changelog.
- **Major**: one at a time, on its own branch, with the migration guide open. Do not bundle two majors: when something breaks you will not know which caused it.
- Upgrade the framework before the things that plug into it.
- **A cooldown before adopting a brand-new release** is cheap insurance. Most compromised-package incidents are caught within days, and nothing is gained by installing a version that is hours old.
- Read the changelog for *behavior* changes, not just API changes. The dangerous ones compile fine and do something different.

## Update bots (Dependabot, Renovate)

- **Group, schedule, label.** One weekly grouped pull request per ecosystem (e.g. `github-actions`, npm dev dependencies) beats a stream of single-package pull requests nobody reads. Keep production dependencies and majors in their own groups, so a breaking change doesn't hide in a batch.
- **Cover the CI actions too**, not just the package manager. Action versions go stale and get security fixes like any dependency.
- **Make sure CI actually runs on the bot's pull requests.** A bot pull request showing "no checks" is untested, not passing. See `ci-cd` for trigger and token quirks.
- **Dependabot-triggered workflows only read Dependabot secrets** and get a read-only token by default. Any workflow those pull requests rely on needs its secrets set in both places.
- **A bot pull request that breaks CI is a migration, not a nuisance.** Adapt the code to the new version. Pinning the old version back only postpones the same work to a worse time.
- Committing your own fix onto the bot's branch stops the bot rebasing that pull request. Ask it to recreate the branch if you need a clean one.

## Security

- Run the audit and fix what is genuinely exploitable: `npm audit --omit=dev`, `pip-audit`, `cargo audit`.
- **Triage rather than chase zero.** A vulnerability in a dev-only tool is not the same as one in a request path. Record why something is accepted, so the next person does not re-litigate it.
- Typosquatting is real: check the package name character by character on first install, especially for a name typed from memory or suggested by a model.
- Prefer packages with provenance or signed releases where available.
- Third-party MCP servers, agent plugins and tools are dependencies too: name the source, pin a version or commit, and review the code or permissions before enabling, because they run with your agent's access and can change under an unpinned reference (Wilson ch. 9; Albada ch. 4). Re-review on every version bump.
- See `security-gate` for the supply-chain picture.

## Removing

The most neglected half, and the cheapest maintenance there is:

- **Grep for an import of every dependency; flag any with zero hits.** This catches abandoned migrations and half-finished features, not just bloat — a library left in the manifest can ship a whole set of dead configuration that reads as a completed feature from the outside.
- Remove a dependency in the same change that removes its last use, or it will sit there for years.
- Deleting one is a real win: less to upgrade, less to audit, less to break.

## Deprecations

- Treat a deprecation warning as a scheduled outage, not as noise. It has a date, even if the date is not published.
- Fix deprecations while the old path still works and both are documented — that window is the only cheap time.
- A peer-dependency warning is a real incompatibility deferred, not a cosmetic message.

## Review output

For each dependency added in a change: what it does, why it beats writing it, its transitive weight, and its maintenance status. For an audit: unused dependencies, majors behind, unaddressed advisories with a triage note, and anything unmaintained that is load-bearing.
