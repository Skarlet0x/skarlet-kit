---
name: debugging
description: 'Finding the actual cause of a bug. Use when something is broken, intermittent, or works locally but not in production, when a fix did not work, or when an error is not understood.'
---

# Debugging

The failure to prevent: changing code that looks suspicious, seeing the symptom disappear, and calling it fixed. Reproduce, narrow, hypothesize, test one thing, verify the mechanism.

| Working on | Read |
|---|---|
| The answer is in production telemetry (events, traces, release comparison) | `monitoring-alerting` → `references/debugging-in-production.md` |
| Production is down right now | `incident-response` (mitigate first, diagnose after) |

## 1. Reproduce
- Get exact inputs, steps and environment, and write the reproduction as a failing test where possible.
- Intermittent means a hidden variable: time, ordering, concurrency, cache state, unseeded randomness, state left by a previous run. Name it rather than adding a retry.
- Works locally but not in production: list the differences instead of theorizing (build mode, environment variables, data volume and shape, concurrency, latency, CDN and caching, permissions or role, third parties, runtime version).

## 2. Read the actual error
- Read the whole trace, including the innermost frame and "caused by". The first error in the log is usually the real one.
- Check the error is what you think: an empty result, a 200 carrying an error body, an exception swallowed.
- For an undefined value, find where it became undefined, usually somewhere else.

## 3. Check the usual causes first
- **It is not running the code you think:** stale build or cache, wrong branch or environment, a service worker serving an old bundle, a deploy that silently no-opped, workers and crons on old code. Verify the running version before anything else.
- State from a previous run: cached data, dirty database, stale session or token.
- A swallowed error: empty `catch`, unawaited promise, `.catch(() => {})`.
- An async race: state set after unmount, a listener firing twice, double submit, responses out of order.
- A result set silently capped or filtered, so the code is right and the input incomplete.
- Type coercion or null at a boundary; timezone or encoding; permissions, where the query is right and the role cannot see the rows.

## 4. Narrow before theorizing
- **`git bisect`** when it used to work; it is underused.
- Bisect the data (one row, an empty string, a specific user) and the stack (is the value already wrong leaving the database, the API, the component?).
- Minimize the reproduction until every remaining line is necessary.
- In production telemetry: confirm the change is real (same hour yesterday, same `release` and cohort, no synthetic traffic, and a second window, since extremes regress on their own). Then compare events inside and outside the anomaly field by field, filter to the strongest difference and repeat, rather than looking for dashboards that wiggle together.

## 5. Test one hypothesis
- State it as a falsifiable prediction: "if the cache is stale, clearing it makes this pass."
- Change one thing at a time.
- Prefer observation (log the value, inspect state, read the query plan) over editing code.
- When stuck, list what you assumed without checking and check the cheapest; re-read the documentation of the part you are sure about.

## 6. Verify the mechanism
Answer: why did this produce exactly this symptom? If you cannot trace cause to symptom, you found a change that helps, not the bug.

- The reproduction passes now and failed before the fix; keep it as a regression test.
- Search for the same faulty expression across every language in the repository, SQL included, and list each hit as fixed or unaffected, because copied code carries its bugs.
- Add the telemetry field or alert that would have shortened the investigation, in the same change.
- In a red CI run the failing check is the symptom; the cause is the change that introduced it. Silencing it (`eslint-disable`, renaming an unused variable to `_x`, a skipped test, a looser rule) is not a fix. Guardrails for automated fixers are in `ci-cd`.

## Reporting a finding
State the reproduction, the mechanism (cause → symptom), the fix and how it was verified. If the mechanism is not understood, say "symptom is gone, cause not confirmed".
