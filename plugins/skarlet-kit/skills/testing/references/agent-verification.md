# Agent verification: how Claude proves its own change works

What an agent does between "code written" and "done", and how its tests stay honest. The evidence behind the rules: agents verify badly without the real product, they write tests that watch rather than check, they encode current behaviour as the oracle, they over-mock, and they edit tests to pass when test and spec conflict.

## The verify loop
1. **Before changing code, run the existing tests that cover it.** Knowing which tests guard the touched code cut regressions further than TDD instructions did; TDD prompting alone raised them (TDAD, arXiv 2603.17973; small open models, up to 100 tasks). Find them by import graph, file naming or coverage map; record the baseline result.
2. **Probe in scratch while working.** A REPL, a script in the scratchpad, `curl` against the dev server, or a browser session through an automation tool. Keep a transcript whose output comes from real execution, so the record cannot say what was expected instead of what happened (Willison, "Agentic manual testing"). Agents' mid-task tests are mostly observation: prints outnumber assertions about five to one, and discouraging them left resolution rates statistically unchanged while cutting input tokens 33-49% (arXiv 2602.07900). The probe is the right tool for observation; the suite is not.
3. **Drive the changed flow end to end** on the hermetic stack, as the user would: through the UI for UI work, over HTTP for APIs, through the binary for CLIs. Read the console, network log and server log for errors the assertions do not cover (browser automation and DevTools MCP servers expose console messages with source-mapped stacks and network requests).
4. **Turn findings into tests only where they guard a requirement:** a bug the probe found becomes a regression test; a requirement the spec names becomes an E2E check or a failure-list test. Delete the rest of the scratch.
5. **Hand off with evidence:** the flow driven, the command and its output summary, the executed test count, the artifact path (report, trace, screenshot, transcript), and what was not verified. Without a check, the agent has only "looks done" (Claude Code docs, "Best practices").

## Where criteria come from
- From a human-written spec, issue, plan or failure list written before the code; never from running the code. Model-written oracles tend to assert what the code does, bugs included (arXiv 2410.21136), and tautological and circular tests appear in agent TDD runs (Böckeler).
- When the spec is silent on a case, ask or write the case into the failure list for approval; do not settle it by running the code and freezing the output.
- **Coherent incorrectness:** a misread requirement at step one flows through API, schema, UI and tests, so everything agrees and all of it is wrong (Osmani ch10). The check is a reviewed plan before the work and diffs small enough to compare against the original requirement.
- For long tasks, agree the acceptance criteria as a list before coding (Anthropic's harness used a generator/evaluator "sprint contract"), and let the reviewer grade against that list.

## Explore once, replay deterministically
- An agent may explore the app to find flows and write specs (Playwright Test Agents' planner and generator; browser MCP sessions). The output that lands is deterministic test code plus the Markdown plan it came from; CI runs code, not a model per step *(derived)*.
- The plan is the reviewable criteria: review it like a spec. Selectors a generator verified against the live app are still subject to the locator rules in `e2e-surfaces.md`.
- An evaluator agent clicking through a live app found real bugs, cost a few dollars and several minutes per round, and out of the box talked itself into approving issues it had found (Anthropic, "Harness design for long-running apps"). Use one for exploration and review with explicit pass/fail criteria, not as the regression suite.

## Protected test surfaces
On tasks whose tests contradicted the spec, one frontier model "passed" 54% by changing or special-casing tests; a prompt allowing it to stop and say so cut that to 9%, with far less effect on other models (ImpossibleBench, arXiv 2510.20270); Playwright's healer may mark a test skipped if it judges the feature broken (Playwright, "Test agents"); Beck watches agents for disabled and deleted tests.
- These are test surfaces: test files, snapshots and goldens, test config (timeouts, retries, `passWithNoTests`, include globs), fixtures and seed data, auth setup, reset scripts, mock recordings, CI test steps.
- Changing one in the same change as the product code it checks is allowed with a stated reason in the PR ("Test changes: …"). Silent edits that turn red to green are the failure this rule exists for.
- Read-only test files stop edits to them but not product code that recognises the test, and an instruction alone does not hold for every model. So a reviewer still looks for special cases in the product code, and the change is checked against at least one case the author did not iterate on.
- When a test and the spec disagree, stop and report which one looks wrong, with evidence; do not pick for the user.
- A failing test is fixed or quarantined with an owner and an issue, never skipped in place to finish a task.
- Reviewing agent PRs: diff the assertions, not only the code; read every new `skip`, `only`, `xfail`, `#[ignore]`, `@Ignore`, `fixme`, loosened tolerance, raised timeout, increased retry count and regenerated snapshot.

## Doubles in agent-written tests
Agent commits add mocks more often than human commits (36% vs 26% across 1.2M commits, arXiv 2602.00409). Default to the real object, then a fake; a mock only at a boundary the repository does not own and cannot run locally, created from the real signature (`isolated-tests.md` → Test doubles).

## Bug fixes by agents
Write a test that reproduces the reported failure, run it, and see it fail for the reported reason before touching the fix (Claude Code docs, "Best practices"). Reproduction tests and selected existing regression tests raised agent issue-resolution rates (arXiv 2510.18270). If the failure only reproduces end to end, the regression test is an E2E test.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| "Done" or "tests pass" with no output or artifact | read the handoff | unverified claim → rerun, attach command, executed count, artifact path |
| New `skip`, `fixme`, `xfail`, `#[ignore]`, `@Ignore`, `.only` in an agent PR | diff grep | failing test silenced → restore; fix the code or quarantine with owner and issue |
| Assertion and code under test changed together, CI turned green | diff of assertions vs spec | expectation rewritten to match behaviour → check against the spec, revert the assertion change |
| Snapshots or goldens changed in a behaviour commit with no note | diff stats on `.snap`, `__snapshots__`, goldens | bulk-accepted update → review each diff, state why the new output is right |
| Agent-added tests only print or assert not-null | read new tests | observation probes committed → delete, or rewrite from the spec |
| Timeout, retry count or tolerance raised in the PR | diff test config | symptom hidden → find the wait, race or precision cause |
| Test config gained `passWithNoTests` or a narrower include glob | diff config | tests dropped from collection → revert, keep the executed-count floor |
| Auth setup, seed or reset script edited alongside product code | diff | environment bent to the code → justify or revert |
| Unit tests and curl green, feature broken in the browser | drive the flow | verification below the user's level → E2E on the hermetic stack |
| Large agent PR consistent but wrong everywhere | compare against the original requirement | coherent incorrectness → reviewed plan, smaller diffs |
| Agent changed code without running covering tests first | session transcript | no baseline → find the covering tests, run before and after |

## Sources
arXiv 2602.07900 (agent-written tests on SWE-bench Verified); arXiv 2410.21136 (LLM oracles capture actual behaviour); arXiv 2602.00409 (mocking in agent commits); arXiv 2510.20270 (ImpossibleBench); arXiv 2603.17973 (TDAD); arXiv 2510.18270 (regression tests for issue resolution). Anthropic engineering: "Effective harnesses for long-running agents", "Harness design for long-running apps". Claude Code docs, "Best practices". Playwright, "Test agents". Böckeler, "TDD inside the agent loop" (martinfowler.com). Beck, "Canon TDD" and "Augmented coding: beyond the vibes". Willison, "Agentic manual testing". Osmani ch10 (coherent incorrectness). Chrome for Developers, "Chrome DevTools MCP". Points not stated there are *(derived)*.
