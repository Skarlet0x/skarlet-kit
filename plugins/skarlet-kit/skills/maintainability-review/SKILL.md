---
name: maintainability-review
description: Review code for correctness traps, dead weight, and decay that tests do not catch. Use when reviewing a PR or diff for quality, cleaning up or refactoring, auditing a codebase for tech debt, checking whether code does what it claims, or when the user asks for a code review, "does this look right", or help making code more maintainable.
---

# Maintainability Review

Quality review, not a bug hunt — use `security-gate` for vulnerabilities. The target is code that will be wrong later, or that is already lying about what it does.

For a whole PR or branch, hand it to the `code-reviewer` agent instead — same checks, but in a context that has not already talked itself into the design.

## Start with: does it actually do what it says?

The highest-yield check in this whole skill, because it finds defects that pass every test and look correct in review.

**Handlers that report success without doing anything.** Grep submit handlers for a success toast or a `setState(confirmed)` with no `await`, `fetch`, `rpc` or mutation anywhere in scope. A production submit handler once told users their request had been confirmed and a notification sent, while making zero network requests and discarding the submission entirely. Cheap static check, enormous yield:

```bash
grep -rn "toast.success\|setSubmitted(true)\|setConfirmed(true)" src/ -A6 -B12 | grep -L "await\|fetch\|mutate\|rpc"
```

Related patterns worth the same suspicion:
- A `catch` that shows a success message, or swallows the error and continues as if nothing happened.
- An optimistic UI update with no rollback on failure.
- A form that validates, disables the button, and never sends the value it validated.
- A feature flag checked in the UI but not on the server.

**Configured infrastructure that verifies nothing.** A test framework with no test files, a linter with everything disabled, a CI job that exits 0 on failure. Check what actually executed, not what is configured.

## Correctness traps

- Async races: state set after unmount, listeners registered twice, double-submit on payment or booking forms.
- `useEffect` with a missing or over-broad dependency array — one causes stale reads, the other causes loops.
- Error handling that catches and rethrows nothing useful, or catches a broader class than intended.
- Off-by-one at boundaries: pagination, date ranges, batch windows.
- Floating-point money. A decimal type or integer cents, always.
- Timezone handling that works in your timezone only.

## Dead weight

- Dead code removed rather than commented out — version control already remembers it.
- **Dependencies in the manifest that nothing imports.** Cheap check with real yield: for each dependency, grep for an import of it and flag any with zero hits. This catches abandoned migrations and half-finished features, not just bloat — a theme library left in the manifest can ship a whole set of dead tokens that are *worse* than the live ones, while reading as a completed feature from the outside.
- A dependency that could be twenty lines of your own code. State why each one earns its place, especially anything with a `postinstall` script.
- Duplicated logic that has already diverged. Two copies that differ are a bug; two copies that are identical are a bug waiting.
- Feature flags for features that fully shipped or were fully abandoned.
- Commented-out blocks, `TODO`s older than a quarter, and unreachable branches.

## Decay signals

Not blocking, but worth naming when you see them:

- A function you cannot summarize in one sentence.
- A file that has become a junk drawer — everything named `utils` eventually is.
- Prop drilling more than three levels, or a component taking more than about seven props.
- A name that no longer matches what the thing does. Renaming is the cheapest maintainability fix there is.
- A comment that contradicts the code. One of them is wrong, and usually it is the comment — which makes it worse than no comment.
- Inconsistent patterns for the same job: three ways to fetch data, two error-handling conventions.

## Checklists and docs decay too

- A checklist item unticked for two quarters is noise. Either do it or delete it — a permanent backlog item trains you to skim the list, which is how the important items get skipped.
- A README describing a setup that no longer works is worse than no README, because it costs someone an hour before they stop believing it.
- Tier long lists (blocking / important / nice-to-have). A tiered 90-item list gets used; a flat one gets skimmed.

## Output

Group by severity, most consequential first, with `file:line` and the specific fix. Separate **"this is wrong"** from **"this will hurt later"** — conflating them makes the real findings easy to dismiss. If nothing significant is found, say so and name what you reviewed.
