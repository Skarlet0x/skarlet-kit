---
name: app-types
description: "What each type of app needs and which fix fits which problem: web app, API, shop, content site, live, AI, mobile, desktop, game, extension, data, admin, CLI, library. Use when starting or checking one, or for slow reads, write spikes, traffic peaks."
---

# App types: checklists and cheat sheets

One file per type of app. Each holds a checklist (before building, while building, before launch, once it runs) and a table from the problem somebody sees to its solutions, cheapest first. They add to the to-do lists per kind of work (a route, an upload, a payment), which the `todo` hook shows and `skills/ci-cd/templates/scripts/todo-lists.mjs` prints.

| Building or checking | Read |
|---|---|
| Web app or SaaS with accounts and a database | `references/web-app.md` |
| API or backend service | `references/api-service.md` |
| Chat, presence, shared editing, live dashboard | `references/live-app.md` |
| Landing page, blog, docs, portfolio | `references/content-site.md` |
| Online shop, booking, marketplace | `references/shop-booking.md` |
| Chat assistant, document search, agent | `references/ai-app.md` |
| Phone app: native, cross-platform or a web view shell | `references/mobile-app.md` |
| Desktop app | `references/desktop-app.md` |
| Browser extension | `references/browser-extension.md` |
| Game | `references/game.md` |
| Data pipeline, reporting, dashboards | `references/data-reporting.md` |
| Internal tool, admin panel | `references/internal-tool.md` |
| Command-line tool, script, automation | `references/command-line.md` |
| Library or package | `references/library.md` |

## How to use them
- **Starting an app:** read the file for its type, and a second one only when the app is clearly both (a shop on the phone). Settle "Before building" in the plan, because those lines are expensive to change later; put the rest where the work happens. Leave out what the size of the project does not justify, and say so for lines about data loss, money, law or store rejection.
- **Checking an app:** go through the checklist against the code and report each line as in place, missing or not applicable, with the file. A missing line counts when you can say who suffers from it.
- **A problem:** find the row, do the "Look at first" step, then take the first solution that fits what it showed. Solutions further right cost more to run; the popular one is often wrong, and the fourth column says when.
- Store rules, prices, version numbers and laws change: open the linked page before relying on one, and name the date you read it. The files were checked on 2026-12-27.

## Load and speed, for every type with a server
The same few levers return in every system. Each fixes one cause and does nothing for the others, so find the cause first.

| Problem | Look at first | Solutions, cheapest first | Wrong when |
|---|---|---|---|
| Slow reads | queries per request, then the plan: rows read against rows returned | fewer queries → index → fewer columns and a page size → precomputed table → cache → read replica | cache first: the first visitor still waits, and stale data is added. A replica takes load off, it does not speed up one slow query |
| The same expensive answer again and again | share of identical requests | HTTP or CDN cache → shared cache with an end of life and one refill at a time | the answer depends on who asks and the key does not say so |
| Slow writes | lock waits, number of indexes, one commit per row | batches → drop indexes unused for a full business cycle, never one that enforces a constraint → shorter transactions → partition by time | a replica or a cache: neither helps writes |
| Write spikes | peak against average rate | batches → queue as a buffer with a maximum length → limit at the entrance | the average is already too high: the queue only grows |
| Traffic peaks | what runs out first: CPU, connections, an outside service | CDN for public pages → warm instances before a known peak → optional work off → load balancer with more instances → waiting room | the database is the limit: more instances speed up its collapse |
| One server is a single point of failure | what an hour of downtime costs | tested restore → two instances behind a load balancer → standby database | state still lives in the process |
| Slow work inside a request | time per step | leave it out → do it side by side → a job with progress shown | the person needs the result to go on |
| Users far away | round trips × distance | fewer round trips → CDN → a read copy in the region | writes must be consistent everywhere: keep one home region |
| Large files | bytes through the application server | right size and format → direct upload to object storage with a signed address → CDN | access is checked only when the address is made, and it never ends |
| One customer slows everyone | load per customer | limit per customer → own queue lane → own database | a bigger machine: it gives the noisy one more room |
| A service you call is slow or down | threads or connections waiting on it | timeout → cap on parallel calls → fallback → circuit breaker | retries at several layers multiply the load |
| Hot counter or stock row | lock waits on one row | one atomic statement → reserve in advance → split into several rows | the exact value must be read all the time |
| Search is slow or poor | is it `LIKE '%x%'`? | prefix or trigram index → built-in full text → search engine | a second store has to be kept in step and filtered by permission |
| One table grows without end | growth per month, oldest row anyone reads, how long law or contract want it kept | delete in batches what nobody may or must keep → archive the rest, check the copy, then delete → partition by time → shard | sharding before the first three: joins and transactions are lost |
| Bill grows faster than use | cost per resource and per customer | caps and expiry → smaller payloads and logs → right size → reserved capacity | moving providers before knowing which line grows |

Order for almost every case: remove the work, make it cheaper, do it once, do it later, and only then add machines. Sizes and hosting: `architecture-review` → `production-setup.md`. Measuring: `performance`. Queries and indexes: `database-design`.
