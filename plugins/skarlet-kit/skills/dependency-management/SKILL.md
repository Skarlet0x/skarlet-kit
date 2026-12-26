---
name: dependency-management
description: 'Choosing, adding, upgrading and removing packages (npm, pip, cargo, system). Use for version conflicts, audits, deprecations, breaking upgrades, Dependabot or Renovate pull requests, or "should I use this library".'
---

# Dependency Management

The goal is not the fewest dependencies; it is that each one is worth what it costs.

## Before adding one
1. **Is it twenty lines of my own code?** Then write it.
2. **Does the platform already do this?** `Intl`, `fetch`, `crypto.randomUUID`, `structuredClone`, `URL`, `AbortController`.
3. **What does it pull in?** Check the transitive tree.
4. **Is it maintained?** Last release, issue trend, whether security reports get answered. One maintainer and no release in two years means you will own it.
5. **Can I remove it later?** Put a library that would touch every file behind an adapter.

- **Verify a model-suggested package exists and is reputable, your own suggestions included.** Models invent plausible names and attackers register them. Check spelling, publisher, creation date, download history and repository link against the library you meant.
- **Check for an install script;** it runs arbitrary code on every machine that builds the repo. npm 12 skips dependency install scripts until approved (`npm install-scripts ls`, then `approve <package>`) and only warns, so a package that builds or downloads a binary can be silently incomplete. Approve by name, after reading the script.

## Lockfiles and ranges
- Commit the lockfile in every project, libraries included; CI installs frozen (`npm ci`, `uv sync --frozen`, `poetry install --sync`). One package manager per project.
- Regenerate rather than hand-edit, and review the lockfile diff: a one-line manifest change that alters hundreds of lines is where a compromised transitive package arrives.
- npm lockfiles written on one system can omit the optional binaries of another (npm/cli issue 4828). "Cannot find module …-linux-x64…" in CI means regenerate from scratch and check that every target platform is listed.
- A missing prebuilt binary becomes a source build that needs a compiler, usually right after a new Python or Node release. Check that wheels or prebuilds exist before upgrading the runtime.
- Applications pin tightly; libraries use ranges. Pin exactly anything where a patch release changed behavior, and pin CI actions and base images to a SHA or digest, because a tag can be repointed.

## Upgrading
- Little and often. Batch patch and minor updates and let CI decide; take majors one at a time on their own branch with the migration guide open. Upgrade the framework before what plugs into it.
- Read the changelog for behavior changes; the dangerous ones compile fine.
- Wait a few days before adopting a brand-new release, since most compromised packages are caught within days.
- Fix deprecations while the old path still works. A peer-dependency warning is a real incompatibility deferred.

## Update bots (Dependabot, Renovate)
- Automate the proposal; do not auto-merge without passing tests.
- One weekly grouped pull request per ecosystem, with production dependencies and majors in their own groups. Cover CI actions too.
- Cover every lockfile (`git ls-files | grep -E 'lock'`) with a bot entry and an audit; tools in a subfolder collect advisories unnoticed.
- A bot pull request showing "no checks" is untested, not passing (`ci-cd` has the trigger and token quirks). Dependabot-triggered workflows read only Dependabot secrets and get a read-only token, so set needed secrets in both places.
- When a bot pull request breaks CI, adapt the code to the new version rather than pinning the old one back.
- Committing onto the bot's branch stops it rebasing; ask it to recreate the branch for a clean one.

## Security
- Audit (`npm audit --omit=dev`, `pip-audit`, `cargo audit`) and fix what is exploitable; a dev-only tool is not a request path. Record why an advisory is accepted.
- Prefer packages with provenance or signed releases.
- Third-party MCP servers, agent plugins and tools are dependencies that run with your agent's access: name the source, pin a version or commit, review code and permissions before enabling and on every bump.
- Supply-chain picture: `security-gate`.

## Removing
- Grep for an import of every dependency and flag zero hits; this also exposes abandoned migrations and half-finished features.
- Remove a dependency in the change that removes its last use.

## Review output
Per added dependency: what it does, why it beats writing it, transitive weight, maintenance status. For an audit: unused, majors behind, advisories with a triage note, unmaintained but load-bearing.
