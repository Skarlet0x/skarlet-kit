# Browser extension

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Limits are Chrome's unless another browser is named.

## Checklist

### Before building

- Write the single purpose in one sentence. Two unrelated functions mean two extensions, or a rejection. [1][2]
- Manifest V3 only: V2 stopped working for everyone with Chrome 139, and the last V2 items left the store on 2026-08-31. [3]
- No logic from a server: no remote scripts, no `eval` of fetched text, no interpreter for fetched commands. Remote configuration is fine when the logic is in the package. Only the User Scripts and Debugger APIs are exempt. [1][4]
- Plan permissions before the first release: adding one with a warning later disables the extension for each user until they accept. Start with `activeTab`, take the rest as optional at the moment of use. [5]
- Blocking or changing requests: check the rule counts first (30,000 static rules guaranteed, 30,000 dynamic of which 5,000 unsafe, 5,000 session, 1,000 regular expressions per type). [6]

### While building

- The service worker ends after 30 s idle, when one event takes over 5 min, or when a fetch takes over 30 s to answer. No state in globals: `storage.session` (10 MB) for the session, `storage.local` for the rest. [7][8]
- Register every listener at the top level and synchronously, not after an `await`. [9]
- Use alarms, not `setInterval`, for repeated work; look on each worker start whether important alarms still exist. They do not wake a sleeping device, and missed ones fire once. [10]
- `storage.sync` is for settings: 100 KB in total, 8 KB per item, 512 items, 120 writes a minute and 1,800 an hour. Collect writes while the user types. [8]
- Messages from a content script are untrusted input: check them, accept an id instead of a URL, and build the address in the worker. [11][12]
- Page text goes in through `textContent`. Own UI in a shadow root, so that page styles do not break it. [11]
- Cross-origin fetches belong in the worker with a host permission; in a content script they follow the page's rules. [11]
- Tokens in `storage.session`, which content scripts cannot read by default; `local` and `sync` are readable by them unless the access level is changed. [8]

### Before launch

- Remove every unused permission and give a reason for the others; `<all_urls>` draws a closer review. Plan days, sometimes weeks. [1][13]
- Data collection: shown clearly and agreed to, even when closely tied to the purpose; dashboard, privacy policy and code say the same. The stricter Limited Use rule has been enforced since 2026-08-01. [1][14]
- Privacy policy URL for every submission, also without data collection, and a "no data" box or a category: announced for January 2027, mandatory four weeks after going live. [15]
- Minified is allowed, obfuscated is not. Firefox also wants the original source with build steps for generated code. [1][16]
- Firefox: new add-ons declare `data_collection_permissions` in the manifest (since 2025-11-03), `["none"]` included; existing ones later. [17]
- Test the exact zip that is uploaded, on a fresh profile: wrong paths and upper/lower case are their own rejection reason. [2]
- Update test: install the public version, load the new one with a higher version number, look for a permission prompt and for old stored data. [5]

### Once it runs

- 2-step verification on the publisher account (required) and as few people and tokens as possible who can publish: a stolen account ships code to all users. [1]
- Use deferred publishing (approved versions wait up to 30 days); percentage rollout exists only above 10,000 weekly users and does not cover new installs; know where the rollback button is. [18][19]
- Publishing scripts on store API v1: move to v2. v1 is blocked without an acknowledgement from 2027-04-06 and ends 2027-06-30. [15]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| State gone after a minute | Does it fail only with DevTools closed? An open inspector keeps the worker alive | `storage.session` → `storage.local` → IndexedDB for much data | Keep-alive pings are the popular answer and the wrong one: battery cost, and a crash still loses it | [7][8] |
| Event sometimes missed after idling | Listener registered inside a callback or after `await`? | Move it to the top level, load state inside the handler | None | [9] |
| `sendResponse` arrives as undefined | Asynchronous listener without `return true` | Return literal `true` → return a promise (Chrome 148 and later, 152 with a DevTools page) | An `async` listener on older versions returns a promise that is not understood; on newer ones, one that returns nothing can answer `undefined` before the right listener does | [12] |
| Long job stops halfway | Over 5 min for one event, or a fetch silent for 30 s | Split into steps with a saved position → alarm for the next step → offscreen document or server | A WebSocket extends the life since Chrome 116, but only while messages flow | [7] |
| Fetch fails with CORS although the host is permitted | Is the call made in the content script? | Send a message to the worker and fetch there | A worker that fetches any URL it is sent is an open proxy for every page | [11] |
| Extension disabled after an update | New permission with a warning? | Make it optional → `activeTab` → explain it before release | Pairing permissions to hide a warning still draws review | [5] |
| Rejected: Blue Argon | Search the bundle for remote scripts and `eval`, also inside libraries | Bundle the library → build without the remote loader → sandboxed page | Sandbox and iframe are allowed only if the full function stays visible to the reviewer | [2][4] |
| Rejected: Purple Potassium | Each permission against an actual API call | Delete → optional → narrower host pattern | "For later" is not a reason | [2] |
| Rejected: Purple Argon, Nickel or Lithium | What does the network tab show, libraries included? | Declare it → stop collecting it → consent screen before the first request | A changed policy text alone does not help when the code sends more | [2] |
| Review pending for weeks | Broad hosts, big diff, new account? | Smaller update → narrower hosts → contact support (after more than three weeks) | Upload dates must not be tied to a campaign day; use deferred publishing | [13][19] |
| Works on the first page, not after a click inside a single-page site | Does the address change without a load? | Listen for history changes in the worker → a narrow mutation observer → match the whole site | An observer on the whole document slows every page |  |
| "Extension context invalidated" in open tabs | Did an update or reload just happen? | Catch it and stop the old script → tell the user to reload → inject again on install | Injecting again without a guard doubles the UI |  |
| Site slower with the extension | Performance trace with and without it | Fewer matches → `document_idle` → load the UI on click → batch DOM reads and writes | `document_start` only when something must happen before the page's scripts | [20] |
| Settings do not sync, or a quota error | Item over 8 KB? Writes per keystroke? | Wait for a pause → one key per setting → big data in `local` or on a server | `unlimitedStorage` lifts the limit of `local`, not of `sync` | [8] |
| Block rules silently missing | Enabled rules against the guaranteed 30,000; regular expression count | Merge domains into one rule → replace regular expressions → several rule sets, enabled on demand (at most 50 at once) | Rules above the guarantee share a pool with the user's other extensions | [6] |
| Broken version reached users | Is the fault in stored data or in code? | Store rollback → fixed version → partial rollout next time | Rollback goes only to the version published before, needs a new version number and drops pending submissions. It does not undo a storage migration: keep the old keys for one version | [18] |

## Sources

1. Chrome Web Store policies, https://developer.chrome.com/docs/webstore/program-policies/policies
2. Violation codes, https://developer.chrome.com/docs/webstore/troubleshooting
3. Manifest V2 timeline, https://developer.chrome.com/docs/extensions/develop/migrate/mv2-deprecation-timeline
4. MV3 requirements, https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
5. Permission warnings, https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings
6. declarativeNetRequest, https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest
7. Service worker lifecycle, https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle
8. Storage API, https://developer.chrome.com/docs/extensions/reference/api/storage
9. Service worker events, https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/events
10. Alarms API, https://developer.chrome.com/docs/extensions/reference/api/alarms : gives a minimum of 1 s, while source 7 says 30 s since Chrome 120; plan with 30 s
11. Network requests, https://developer.chrome.com/docs/extensions/develop/concepts/network-requests
12. Messaging, https://developer.chrome.com/docs/extensions/develop/concepts/messaging
13. Review process, https://developer.chrome.com/docs/webstore/review-process
14. Policy updates, https://developer.chrome.com/blog/cws-policy-updates-2026
15. Store updates, https://developer.chrome.com/blog/cws-updates-dec-2026
16. Firefox add-on policies, https://extensionworkshop.com/documentation/publish/add-on-policies/
17. Firefox data consent, https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/
18. Updating an item, https://developer.chrome.com/docs/webstore/update
19. Publishing an MV3 item, https://developer.chrome.com/docs/extensions/develop/migrate/publish-mv3
20. Content scripts, https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts
