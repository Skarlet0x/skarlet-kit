# Journeys: end-to-end tests that would notice

How to choose the flows, what each must check, and how to prove that it can fail. Drivers per surface are in `e2e-surfaces.md`, the stack in `hermetic-stack.md`. Web examples use Playwright; the rules hold for any driver.

## The list of required journeys
Keep `e2e/journeys.md`: one row per journey with an id, the role, the goal, what is lost if it breaks, and the spec file. CI compares it with the report and fails when a listed id did not run and pass, so a journey cannot vanish through a skip, a rename or a filter *(derived)*.

Derive the rows, do not brainstorm them:
1. For each role: create, change, delete, share, pay, sign in and out, recover access. Keep the ones the product has.
2. For each, the rule most likely to be broken: a limit, a deadline, a permission, a status that forbids it.
3. For each pair of features that touch the same record, one journey through both. Defects sit where features meet.
4. Put a journey in the list when its failure would cost money, data, access or trust. Everything below that belongs to unit tests.

## What a journey that writes must check
"The page opened" and "the success message appeared" pass on a product that saved nothing. In this order:

| Check | How |
|---|---|
| The exact values | what was typed is shown, in the form a person reads |
| They were stored | reload in a fresh context, and read back through the API |
| The other side sees it | the second party, signed in in their own browser context |
| Others do not | a user without the right is refused in the page and through the API, and the record is unchanged |
| Nothing else changed | fields and records set earlier still hold their values |
| Nothing failed quietly | no failed response, page error or console error (below) |

One account per worker, one context per person: a shared account makes parallel tests change each other's state (Playwright, "Authentication").

## Targets for the bugs that get through
| Bug | The test that catches it |
|---|---|
| Time shifts by hours | browser, server and database in three different zones; type 19:00, reload, edit another field, reload; expect the literal `19:00` for a summer and a winter date |
| Search or list misses rows | seed more rows than one page or one server limit holds; look for one beyond it |
| A failed load looks empty | answer the list request with 500: the error and a retry show, and the empty text does not |
| The editor loses typing | hold a background refresh, type, release it: the typing stays |
| Double booking, double payment | press twice, resend the request, close the tab during the save; one record results |
| Deleted but still there | after deleting: open by address, list, search, export |
| A party approves for the other | the proposer tries to accept their own proposal: refused, status unchanged; then the other party succeeds |
| Android loses state | rotate twice, send to the background, return |

## Prove that it can fail
A journey counts once it has been red for the right reason. Break the local stack one way at a time and run the journey that should notice:
1. the save answers 500;
2. the save answers 200 and stores nothing;
3. the list answers 500;
4. the permission check is removed;
5. a slow response arrives after the next edit.

A journey that stays green lacks a check from the table above. Do this for each new journey and for all of them when the stack changes; route handlers or a fault switch on the local stack keep it to minutes. In a study of six web applications, the existing browser suites caught 56 of 278 faults planted in the pages, although they visited every changed element (Yandrapally and Mesbah, ICSME 2021).

## Checks that lie
- **An absence check passes on a broken page.** `toBeHidden` also passes when nothing matches. First assert that something on the same page is there.
- **JT-01** **A read before the check does not wait.** `expect(await row.count()).toBe(3)` looks once, at a moment nobody chose. `await expect(row).toHaveCount(3)` waits.
- **JT-02** **A check that is not awaited never fails.** `expect(locator).toBeVisible()` without `await` leaves the test before it is decided.
- **JT-03** **A swallowed wait.** `.click().catch(() => {})` turns "the button is gone" into a pass. If a step is truly optional, decide it from the data the test created.
- **JT-04** **`force: true`** presses what a person cannot. Find what covers the button.
- **`toPass()` without a timeout** retries until the whole test times out, because it ignores the configured expect timeout. Give it one.
- **A failed request is more than `requestfailed`.** That event does not fire for 404 or 503. Listen before the first navigation to `response` with a status of 400 or more, `requestfailed`, `pageerror`, and console errors; allow the expected ones by address.

## Flaky, retried, repaired
- A test that fails and passes on a retry has found something: fail the run on it (`failOnFlakyTests`), or list it for the same day. Retry alone at the end (`retryStrategy: 'isolated'`, Playwright 1.62) tells interference between tests from a real race.
- **A repair may change how the test finds or waits for something.** It may not change what is checked, skip it, or delete it. Those need the requirement that changed. Compare the assertions before and after every automatic repair.
- When a browser agent judges a journey, "passed" needs what it saw: the value on the screen after the reload, the screenshot, the request. "No problem found" is not a pass.

## Detect
| Symptom | Check | Likely cause → fix |
|---|---|---|
| Green suite, feature broken | the five faults above | only the page or the message is checked → add the missing row of the write table |
| A listed journey is missing from the report | compare ids with the report | skipped, filtered or renamed → restore it |
| Test passes without the feature | run it against the parent commit | absence check with no presence check |
| Passes locally, wrong time in production | time zones of browser, server, database | all pinned to one zone → three zones in one journey |
| Error page passes | the listeners, where they attach | attached after navigation, or only `requestfailed` |
| Repair by a tool turned it green | diff of the assertions | check weakened → restore it, fix the product |

## Sources
Playwright docs: "Page" (`requestfailed`), "LocatorAssertions" (`toBeHidden`), "TestConfig" (`failOnFlakyTests`, `retryStrategy`), "Assertions" (`toPass`), "Authentication". Yandrapally and Mesbah, "Mutation Analysis for Assessing End-to-End Web Tests" (ICSME 2021). The bug table comes from a post-mortem of a finished web product. Points not stated there are *(derived)*.
