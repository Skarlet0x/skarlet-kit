# Deep checks: where ordinary tests stop finding bugs

Example tests check the cases somebody thought of. These find the rest. Take the ones that fit what the change can cost; each is a small amount of code that keeps working for everything added later.

## 1. Inventories: a new part without a test fails
The bug that gets through is mostly in the thing nobody listed. Let code list it, and compare with the table the tests are driven by.

| List from the code | Table in the tests | Fails when |
|---|---|---|
| routes of the running app (the router's own list, or the OpenAPI file) | who may call it: anonymous, each role, owner, other owner | a route has no row, or answers anyone it should refuse |
| tables with a user or tenant column | the row rule and its denied cases | a table has no rule |
| settings the program reads | default, valid values, an invalid one | a setting has no row or no safe default |
| statuses and who may change them | every actor × status × next status | a status was added and not decided |
| event, job and message types | a handler, a repeated and a malformed message | a type has no handler or no test |
| migrations | applied from empty and from the last release with rows in every table | one breaks existing rows |

Write the access table as data, run every cell, and read the stored state back after each refusal:

```js
for (const r of listRoutes(app)) {
  const row = ACCESS[`${r.method} ${r.path}`];
  assert.ok(row, `${r.method} ${r.path} has no row in the access table`);
  for (const who of ['anonymous', 'member', 'otherMember', 'admin']) {
    const before = await snapshot();
    const res = await call(r, who);
    assert.equal(res.ok, row.includes(who), `${who} on ${r.path}: ${res.status}`);
    if (!res.ok) assert.deepEqual(await snapshot(), before);
  }
}
```

## 2. Attack tests
Written as the attacker, run in the normal suite. Expected result: refused, nothing changed, nothing revealed, and still usable for everybody else.

| Attack | Test |
|---|---|
| Other people's data | take an id from account A and use it as B on every route that accepts an id: read, change, delete, export, search, count, file |
| Raising yourself | send `role`, `ownerId`, `price`, `status`, `verified` in every create and update body: ignored or refused |
| Guessing passwords | wrong passwords beyond the limit; the same spread over accounts; a flood of new names in between, after which the first counter still stands; the owner, and people who never signed in before, can still get in during the flood |
| Once only | the same code, reset link or coupon twice, and twenty times in parallel: one succeeds |
| Old access | session, token, signed link and open socket after sign-out, password change, removal and demotion |
| Input as code | quotes, tags, template and shell characters, `../`, a name starting with `-`, in every text field; look at how it comes back on each page and in exports (a cell starting with `=`) |
| Too much | body over the limit, page size a million, deep nesting, an archive that unpacks to gigabytes, a pattern that makes a regular expression crawl: refused early, other requests still answered in time |
| Inside addresses | a URL field with loopback, private and metadata addresses, a name that resolves to one, and a redirect to one |
| Telling | known against unknown account at sign-in, sign-up and reset: same answer, similar time; errors without stack, path or query |
| Forged senders | webhook without, with a wrong and with an old signature; the same delivery twice |

## 3. Random operations against a simple model
For anything with state (cart, ledger, booking, permissions, editor, sync), keep a plain in-memory version that is obviously right, apply the same random operations to both, and compare after every step.
- Operations include the awkward ones: repeat the last, undo, restart, two at once, an operation on something deleted.
- Check rules that always hold: money in equals money out plus balance; no booking overlaps; nobody sees what they may not; what was saved is what is loaded.
- Fixed seed in the normal run and printed on failure; many seeds on the merge. Keep each found sequence, shortened, as an ordinary test.
- Tools: stateful testing in Hypothesis, `fc.commands` in fast-check, proptest-state-machine. A loop with a seeded generator is enough to start.

## 4. Failures planted in dependencies
Mishandled errors cause most of the severe failures (Yuan et al., OSDI 2014). For each call to a store, queue, file or service, make exactly that call fail once, and run the operation:
1. it answers with an error; 2. it never answers; 3. it did the work and the answer was lost; 4. it fails after half the work.

Loop over the calls instead of picking some: a wrapper counts them, and run k fails call number k until a run has no failure left. After each: the caller gets a truthful answer, nothing is half stored, a retry ends in the same state as one clean run, and locks, connections and temporary files are released.

## 5. Growth and memory
- **Growth:** run the changed path at n, 2n and 4n. Count work where possible (queries, calls, rows read) because counts do not depend on the machine; assert that queries stay the same and that time grows no worse than about 2.5× per doubling.
- **Memory over time:** warm up, repeat the action a thousand times, collect garbage, compare; again after a thousand more. The second difference should be near zero. Also compare open handles, listeners, timers and connections, which show the leak sooner than bytes.
- **Big input:** process a file many times larger than the allowed peak in a process with a memory cap (`node --max-old-space-size`, a container limit): it finishes, so it streams.
- **Slow neighbours:** while one request does the heaviest work, a light one is answered within its budget; if not, something blocks the event loop.

## 6. Old against new
For a rewrite, an optimisation or an upgrade: run the old and the new version on the same recorded or generated inputs and compare the complete results, errors included. Every difference is either named in the request or a bug. Keep the slow, obvious version in the tests as the reference for the fast one.

## 7. Would the tests notice?
`test-proof.mjs` (`ci-cd` → `templates/scripts/`) works with any language and test command: the old code must fail the new tests, and small planted faults in the changed lines should be noticed. Read what it reports as missed:
- a limit moved by one, a turned-round condition or a dropped call: a missing test, write it;
- a fault in a log text, a default that nothing depends on, two equal ways to write the same thing: leave it;
- a fault no input can reveal: the code may not be needed.

It cannot plant what is not there: a forgotten check has no line to break. That is what 1 and 2 are for. Tools that know the language (StrykerJS, mutmut, cargo-mutants, Pitest) go deeper for code about money and access (`isolated-tests.md`).

## Which to take
| The change | Take |
|---|---|
| first public route, accounts, roles | 1 access table, 2 |
| money, credit, stock, booking | 3, 4, "once only" from 2 |
| import, sync, background job | 4, 5 |
| list, report, search | 5 growth, "other people's data" from 2 |
| cache, socket, long-running process | 5 memory |
| rewrite, speed-up, upgrade | 6 |
| any logic | 7 |

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| Hole on a route added last week | is there a list made by code? | access tests written by hand → inventory |
| Green tests, wrong total after some days of use | sequences of operations in the tests | only single steps tested → model test |
| Double charge after a timeout | case 3 of the planted failures | lost answer never tried → idempotency key and test |
| Memory climbs for days | the repeat test | only one round tested → thousand rounds |
| Bugs in lines the coverage calls covered | `test-proof.mjs` on the change | the line ran, nobody looked at the result → assert it |

## Sources
Yuan et al., "Simple Testing Can Prevent Most Critical Failures" (OSDI 2014); Hypothesis "Stateful testing"; fast-check "Model based testing"; OWASP Web Security Testing Guide and API Security Top 10 (attack classes). The attack on a full limiter and the access table come from this kit's own benchmark runs. Points not stated there are *(derived)*.
