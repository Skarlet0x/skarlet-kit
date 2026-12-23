---
name: debugging
description: 'Finding the actual cause of a bug. Use when something is broken, intermittent, or works locally but not in production, when a fix did not work, or when an error is not understood.'
---

# Debugging

The failure this exists to prevent: **changing code that looks suspicious, seeing the symptom disappear, and calling it fixed.** That produces a codebase of defensive patches around causes nobody found, and the bug returns in a different shape.

The discipline is short: reproduce, narrow, hypothesize, test one thing, verify the mechanism. Skipping straight to a fix is the mistake.

| Working on | Read |
|---|---|
| Failure that lives in production and the answer is in telemetry (events, traces, release comparison) | `monitoring-alerting` → `references/debugging-in-production.md` |
| Production is down right now | `incident-response` (mitigate first, diagnose after) |

## 1. Reproduce it first

If you cannot reproduce it, you cannot know you fixed it — you can only know the symptom stopped appearing while you were watching.

- Get exact inputs, exact steps, exact environment. "Sometimes it fails" is not yet a bug report.
- **Write the reproduction as a failing test** where possible. That converts the whole problem into a loop with a clear exit condition, and leaves a regression test behind.
- If it only happens in production, find what differs: data shape, scale, concurrency, configuration, network, permissions, a different user's role.
- Intermittent means a hidden variable — time, ordering, concurrency, cache state, an unseeded random, leftover state from a previous run. Name the variable rather than adding a retry.

## 2. Read the actual error

- Read the **whole** stack trace, including the innermost frame and anything after "caused by". The first line is usually the least informative part.
- The first error in the log is usually the real one; everything after is often consequence. Scroll up.
- Check the error is what you think — an empty result, a 200 carrying an error body, a caught exception logged and swallowed.
- **`undefined is not a function` almost never means what the line says.** Find where the value became undefined, which is usually somewhere else entirely.

## 3. Narrow before theorizing

Halve the search space rather than guessing at causes:

- **`git bisect`** when it used to work. This is the single highest-leverage tool available and it is consistently underused — it turns "somewhere in 200 commits" into about eight checkouts.
- Bisect the data: does it fail with one row? An empty string? A specific user?
- Bisect the stack: is the value already wrong when it leaves the database? The API? The component?
- Comment out half the feature. Does the symptom survive?
- Minimize the reproduction until every remaining line is necessary. Doing this usually reveals the cause before you finish.

## 3b. When the evidence is in production telemetry

Reproduction is often impossible, but the data to find the cohort is already in the events. Run the loop instead of flipping dashboards:

1. Confirm the change is real: compare against the same hour yesterday, within the same `release` and cohort, excluding synthetic traffic. An extreme window regresses to the mean on its own, so require a second window before concluding.
2. Compare events inside the anomaly with events outside it, field by field (release, route, tenant, platform, flag, error class, dependency, model id), and sort by how much each field's share differs.
3. Filter to the strongest field and repeat until one more split explains nothing; then read a handful of raw events or traces.
4. Name the mechanism as a falsifiable prediction before touching code.

Checking that dashboards happen to wiggle together confirms a hunch and finds only the dimensions someone chose in advance. Compare `release` on live events against what you shipped before anything else, since workers, crons and edge functions often keep running old code. When the investigation shows the data could not answer the question, add the field that would have, in the same change as the fix.

## 4. Hypothesize, then test *one* thing

- State the hypothesis as a **falsifiable prediction**: "if the cache is stale, then clearing it makes this pass."
- **Change one thing at a time.** Changing three and seeing it work tells you nothing about which mattered, and leaves two unexplained changes in the diff.
- Prefer observation over mutation: log the value, inspect the state, read the query plan. Editing code to find a bug changes the thing you are measuring.
- A hypothesis that survives a real test is a cause. One that merely sounds right is a guess.

## 5. Verify the mechanism

Before declaring it fixed, answer: **why did this produce exactly this symptom?**

If you cannot trace cause to symptom, you have found *a* change that helps, not *the* bug. That distinction is the whole point — a patch that works for an unknown reason will fail again for a related unknown reason.

Then:
- Confirm the failing reproduction now passes, and that it **failed before the fix** — a test that never failed proves nothing.
- Check for the same pattern elsewhere, because copied code carries its bugs. Search for the faulty expression itself, across every language in the repository, SQL included, and list each hit as fixed or unaffected in the fix. A status bug fixed in one database function and left in three copies is still a live bug.
- Keep the reproduction as a regression test.
- Add the telemetry field or alert that would have shortened the investigation, since the next bug of this class should not need the longest-tenured person.

The same discipline applies to a red CI run, whether a person or an automated fixer is fixing it. The failing check is the symptom; the cause is the change that introduced it. Making the check pass by silencing it (`eslint-disable`, renaming an unused variable to `_x`, a skipped test, a looser rule) is the textbook "symptom disappeared" fix. See `ci-cd` for the guardrails on automated fixers.

## Common causes, roughly by frequency

Check these before exotic theories:

- **It is not running the code you think.** Stale build, stale cache, wrong branch, wrong environment, a service worker serving an old bundle, a deploy that silently no-opped. Verify the version actually running *first* — this one wastes more hours than any other.
- **State from a previous run**: cached data, a database left dirty, a stale session, a lingering token.
- **A silently swallowed error**: an empty `catch`, an unawaited promise, a `.catch(() => {})`.
- **An async race**: something set after unmount, a listener firing twice, a double submit, two requests resolving out of order.
- **Truncated or filtered data** — a result set silently capped, so the code is correct and the input is incomplete.
- **Type coercion and null handling** at a boundary — an id compared as string to number, an optional field assumed present.
- **Timezone or encoding** — correct in your locale only.
- **Permissions**, not logic: the query is right and the role cannot see the rows.

## When it works locally but not in production

Enumerate the differences rather than theorizing: build mode, environment variables, data volume, data shape, concurrency, network latency, CDN and caching, permissions, third-party availability, and the runtime version. The cause is in that list far more often than in the code.

## When genuinely stuck

- Explain the problem out loud, in full, to someone or to a file. The explanation frequently surfaces the assumption you did not know you were making.
- Ask what you have assumed without checking, then check the cheapest one.
- Re-read the documentation for the thing you are *sure* you understand.
- Stop. Fatigue narrows the search space in exactly the wrong way.

## Reporting a finding

State: the reproduction, the mechanism (cause → symptom), the fix, and how it was verified. **If the mechanism is not understood, say so explicitly** rather than implying the bug is closed. An honest "symptom is gone, cause not confirmed" is far more useful to the next person than false certainty.
