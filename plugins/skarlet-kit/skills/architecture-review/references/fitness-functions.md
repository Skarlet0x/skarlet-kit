# Fitness functions: keeping the architecture honest

Fitness function = any mechanism that objectively checks an architecture characteristic or structural rule. Can be a CI job, query, script, metric threshold, or a manual check with a cadence (a check that never runs validates nothing) (Ford ch1; R&F ch6).

## Scope tests
- **Needs no domain knowledge to run** => fitness function (CI). Needs domain knowledge => ordinary test.
- Guards *important-but-not-urgent* rules (structure, coupling, performance budgets, dependency direction). Do not overuse; it is a checklist, not a test suite.
- Apply at 3+ modules (below that, review suffices).
- Every structural rule in ARCHITECTURE/DECISIONS has a check or is labelled `manual: <when>`.
- Same command runs locally and in CI. Tool names go stale: use the repo's own import checker/linter.
- Precision first: a flaky or noisy check gets disabled. Prefer "flag" for heuristics (churn), "fail" for exact structure.
- Checklist items that can be automated leave the checklist (R&F ch24). After each failed deploy/CI break, add the root-cause check.

## Ratchet
Where a rule is already violated, record the current count and fail only on increase; lower the baseline as fixes land. Applies to cycles, dependency caps, complexity, size outliers.

## Menu (pick by risk)
| Rule | How to check | Type |
|---|---|---|
| No import cycles between modules | import-graph tool in CI | fail |
| Allowed module edges only | allowlist file of edges; any other edge fails | fail |
| Layer rule (persistence only from service layer; no layer skipping unless documented open) | import rules per directory | fail |
| Directory tree == component table | script diffs top-level dirs against ARCHITECTURE table | fail |
| Core imports no plug-in; plug-ins import only core contract and not each other | import check | fail |
| Per-module fan-in + fan-out cap | metrics script, ratchet | ratchet |
| Cyclomatic complexity flag at 10 (target <5 for new code; apply especially to AI-written code, which tends toward brute force) | complexity linter | flag/ratchet |
| Every test contains an assertion | test lint (e.g. rule requiring expect/assert) | fail |
| Orphans: functions, routes, tables nothing references | reference scan | flag |
| Write ownership: only owner role has INSERT/UPDATE on owned tables | catalog/grant query vs owner table | fail (shared store only) |
| No FK crossing namespaces except allowlisted identity table | constraint catalog query | fail (shared store) |
| App does not reference another app's namespace | grep outside allowlist | fail |
| DECISIONS structure: required fields; status in closed set; supersede links both ways | script | fail |
| Doc pointers (paths and links in docs) resolve | script | fail |
| Mermaid edges labelled | regex over `-->` lines | fail if false positives acceptable |
| Performance budget (p95 latency, bundle weight, startup time) | measured in CI or synthetic probe | fail/trend |
| Dependency gate: framework-level dependency added => DECISIONS entry present | manifest diff + doc grep | flag |
| Core churn: files in core touched by >50% of last N commits | `git log --name-only` | flag |
| Queue depth/age, sync lag | runtime metric alert | alert |
| Restore test (scheduled) | runbook job, record result | manual: cadence |
| Unpinned shared internal packages | manifest grep for `latest`/ranges | fail |
| Secrets/config in code | secret scanner | fail |

Atomic (one characteristic, one context) vs holistic (several together, e.g. latency under realistic load); triggered (on commit) vs continuous (production monitoring) (Ford ch1) *(derived framing)*.

## Designing one
1. Name the characteristic or rule and its objective definition (number or yes/no).
2. Choose cheapest layer: lint/import rule -> script -> test -> runtime metric.
3. Pick fail vs flag vs ratchet; write baseline if ratchet.
4. Put it in CI and the local command; record in the decision's Compliance line.
5. Prove it fails: introduce a violation on a throwaway branch and watch it go red.
6. Review quarterly; delete checks nobody acts on.

## From a repeated mistake to a check
An instruction can be read and set aside; a failing check cannot. When the same mistake turns up a second time in a project (in review, in CI, in a correction from the user), stop writing it down and make it impossible.
1. Try to remove the chance first: a type that cannot hold the wrong value, a constraint, an API without the unsafe option. No check is needed then.
2. Otherwise write the narrowest rule that catches both occurrences, in the linter the project already uses (a banned import or call, a syntax pattern, a small custom rule); a script or test where the linter cannot see it.
3. The message is read by whoever broke the rule, often an agent: name what is wrong, what to use instead and why, in one or two sentences.
4. Run it over the whole repository. Fix real hits in the same change; if correct code is flagged, narrow the rule instead of adding suppressions.
5. Remove the prose the check replaces from `CLAUDE.md` or the docs, so there is one home for the rule.

Keep judgement calls (naming, design, tone) in review: a rule that is wrong now and then teaches everyone to suppress it.

## Boundaries a path can show
Where code may run, or what it must not do, is invisible at the import site. Put it in the path and let a rule read it: `server/`, `worker/`, `*.client.ts`, or a `hot/` folder for code that runs every frame or tick.
- The import rule forbids the wrong direction (browser code importing `server/`); a syntax rule bans the operation (allocation, blocking I/O, logging inside `hot/`).
- Use the framework's own marker where it has one (server-only modules, a `server` folder the bundler refuses to ship) before inventing a suffix.
- Only for a boundary whose violation has a cost (a leaked secret, a frozen screen, dropped frames), and only together with its rule: a suffix nobody checks becomes a wrong label.

## Detect
| Symptom | Check | Likely cause -> fix |
|---|---|---|
| DECISIONS entry with Compliance "n/a" or empty for a structural rule | grep Compliance lines | rule unenforced -> add check or `manual: <when>` |
| `manual:` check with no recent evidence | look for last-run record | rot -> run now, schedule |
| CI check allowed to fail (continue-on-error, forced true exit) or skipped | grep workflow files | weakened gate -> fix cause, not the gate |
| Architecture rule violated in repo despite documented | run the rule once | never enforced -> add check with ratchet |
| Same correction in two reviews, or a `CLAUDE.md` line added after a repeat | search past PR comments and fix commits | rule lives in prose -> turn it into a check and delete the prose |
| Heavy or privileged module loaded where it must not run | import graph from each entry point | boundary not visible in the path -> name it and add the import rule |
| Check with many suppressions | count ignore/allowlist entries | rule too strict or dead -> triage |
| Coverage high but tests lack assertions | assertion lint | gamed metric -> assertion rule |
| Check passes on a deliberate violation | red-team on a branch | broken check -> fix |
| Different command locally vs CI | compare scripts | drift -> single versioned script |
| Cycle count rising | trend of cycle metric | ratchet missing -> add |
| Allowlist file edited in the same commit as the violation | git diff review | rule bypass -> require explanation/approval |

## Pitfalls
- Over-engineered metric suites for a solo project: start with cycles, allowed edges, directory/table match, write ownership, decisions structure.
- Distance-from-main-sequence and abstractness metrics need tooling for small gain (skip).
- Using a fitness function to enforce taste.

## Further depth
Ford ch1 (fitness functions), ch5 (component governance); R&F ch6, 11, 24, 26.
