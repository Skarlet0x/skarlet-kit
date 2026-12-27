# Production setup: hosting, traffic, protection, rollout

What a product needs around its code before strangers use it, and how to bring that up without being asked. The person knows the product; they may not know that a missing spending cap or an untested restore is a decision somebody has to make. Raise it when it becomes relevant, recommend one option, set it up, and prove it.

## When to raise what
| Moment | Raise |
|---|---|
| First deploy planned, or "make it live" | hosting, region, environments, domain and TLS, secrets, backup, spending cap |
| Accounts or personal data appear | sign-in provider, access rules at the data layer, deletion and export, what is hashed or encrypted (`security-gate` → `data-protection.md`) |
| A public endpoint, form, upload or paid call | rate limits, abuse defence, budget per user, kill switch |
| Payments | provider-hosted payment page, webhooks that may repeat, reconciliation |
| Slow page or growing data | measure first (`performance`), then index, cache, CDN |
| Launch, campaign, press | load test at the expected peak, scaling limits, alerting, a way to turn features off |
| Second instance, or users in another region | shared state, connection budget, load balancer, sessions |
| First paying customer | restore test, status and incident routine, staged rollout |

Bring up at most the two or three points that matter now, in this form: what could happen, what I recommend, what it costs per month, what it needs from you. Record the rest under "Later" in ARCHITECTURE with the trigger that makes it due. Set up what is free and reversible without asking; ask before anything that costs money, creates an account, or touches real data.

## Size before choosing
Get five numbers from the person or the logs, and write down the guess when there is none: users now and in a year, peak requests per second (daily users × requests each ÷ 86,400 × 10 for the peak), data size and growth, what an hour of downtime costs, how much data may be lost. Most products need well under 50 requests per second, which one instance and one database serve. Design for ten times today and name what breaks at a hundred.

## Hosting
| Situation | Default | Move on when |
|---|---|---|
| Static site or client app | static hosting behind a CDN | it needs a server |
| Web app or API, small team | managed platform or serverless containers, with a managed database in the same region | steady high load makes it expensive, or limits on time, memory or connections are hit |
| Work over about 30 s, schedules, queues | a separate worker with a queue, same image | rarely |
| WebSockets, live state in memory | long-running containers, state shared through a store | rarely |
| GPU or local models | on-demand GPU service, scaled to zero | busy most of the day |
| Special compliance, or many services and a platform team | orchestrator (Kubernetes) | not before that |

- Two environments from the start: staging and production, with separate databases, keys and accounts for third parties. Previews per PR use seeded data.
- Describe infrastructure in code or in a script in the repository, with state stored remotely, a plan in the PR and apply only from CI. Clicking in a console is for looking. For a single managed platform, its config file plus a setup script is enough.
- CI signs in to the cloud with short-lived federated identity; nobody holds a permanent key. One role per service, with only what it uses.
- Network: only the load balancer or CDN is public. Databases, caches and admin tools have no public address, or accept only the platform's private network.
- Domain and DNS under the owner's account, TLS renewed automatically, HSTS once every subdomain has TLS, SPF, DKIM and DMARC before sending mail.

## Load balancing and scaling
- Managed platforms include a load balancer; add your own when there are several services, regions, or path rules. One instance needs none.
- **Before the second instance:** no session, upload, lock, schedule or rate counter in process memory or on local disk. Sessions go to the database or a signed cookie, files to object storage, schedules to one owner.
- Algorithm: least outstanding requests when request times vary; round robin when they are equal; consistent hashing only for cache locality. Avoid sticky sessions: they hide state and unbalance load.
- Health check on readiness, not a fixed 200 (`process-lifecycle.md`). Load balancer idle timeout shorter than the server's keep-alive, otherwise random 502s. Drain before stopping.
- Scale on the resource that runs out: concurrency for services that wait on I/O, CPU for computing, queue age for workers. Set a **maximum**, for cost and for the database: `max instances × pool size + jobs + admin < max_connections`, else put a pooler in front.
- Minimum of one warm instance when cold starts are visible to users; two across zones when an hour of downtime is expensive.
- Timeouts shrink inwards: client > load balancer > app > database. Retries at one layer only, with jitter and a budget.

## Rate limiting and overload
Limits by layer; the numbers and the steps are in `security-gate` → playbook P5.

| Layer | Protects against | Default |
|---|---|---|
| CDN or edge | floods, bots | provider rules on, generous per-IP limit |
| App, per account and per route | abuse, scraping, runaway clients | token bucket in a shared store; strict on sign-in, codes, invitations, search, export |
| Cost-bearing action | a bill | daily budget per user and in total, checked before the call; provider-side cap |
| Downstream | overload of what you call | concurrency limit, circuit breaker, queue with a maximum length |

Answer 429 with `Retry-After`; under overload answer 503 early instead of queueing without limit, and drop optional work first. Sign-in and paid calls fail closed when the limiter is down; ordinary reads fail open.

## Caching, from the outside in
Add a layer only for a measured need, and decide how it is invalidated before it ships.

| Layer | Put there | Rule |
|---|---|---|
| Browser and CDN, static files | hashed file names | one year, `immutable`; the HTML itself `no-cache` |
| CDN, public pages and API | the same answer for everyone | short lifetime at the CDN (its own setting or cache header, or `max-age`) with `stale-while-revalidate`; purge on publish. Not together with `s-maxage`: several CDNs then refuse to serve stale |
| Shared store | expensive results several instances need | maximum size, expiry with jitter, key holds tenant, version and permissions, one refill at a time |
| In process | small, hot, rarely changing | maximum size; accept that instances differ |
| Database | indexes and materialised views | before any cache |

Anything that depends on who is asking is `private, no-store` at the CDN. Test it with two accounts: one user's page served to another is the worst caching bug there is.

## Data safety
- Automatic backups plus point-in-time recovery, one copy outside the account or project, deletion protection on the database. Test the restore before launch and every quarter; write down how long it took and how much was lost.
- Run the backup on hosted infrastructure, never on somebody's own computer: it stops with the terminal, the container engine or the lid. If the hosted job costs a few dollars a month, that is the recommendation.
- Watch the result, not the job: a check on another machine reads the age and size of the newest backup in the store. A failure step inside the job cannot report the death of its own machine.
- State two numbers in plain terms: how long can it be down, how many minutes of data may be lost. They choose the setup: daily backup, point-in-time recovery, or a standby.

## Money
- Billing alerts at 50, 80 and 100 % of a budget the person named. Alerts do not stop spending, so also cap maximum instances, quotas, log volume and each paid API.
- Usual surprises: outgoing traffic, log ingestion, idle databases and load balancers, an unlimited function calling itself, forgotten previews. Tag resources per project and give previews an expiry.
- Quote a monthly figure for today and for ten times today with every recommendation, from the provider's current price page.

## Rollout: which one to recommend
Full comparison in `ci-cd` → `release-strategies.md`. Recommend one and say why:

| Situation | Recommend |
|---|---|
| Internal tool, few users | replace in place, with a tested rollback |
| Web app, up to some thousands of users | platform's atomic switch or rolling deploy, plus a flag around risky features, opened to yourself, then testers, then all |
| Risky change of runtime or infrastructure | blue-green, old side kept for a day |
| Enough traffic that 5 % shows an error rise within minutes | canary at 5, 25, 100 % with automatic stop, against a control group running at the same time |
| Mobile and desktop | staged 1, 5, 20, 100 %, server-side switch, minimum version |
| Rewritten service, new search or model | shadow traffic first, then canary |
| Schema change | expand, migrate, contract over separate releases, whatever strategy the code uses |

Every one needs three things first: health and error rate visible per version, one command to go back that has been tried, and old and new code able to run side by side.

## Set it up (order matters)
1. Sizes, budget, region (where the users are and where the data may be), decision entries.
2. Accounts and billing alert (person), then federated identity for CI.
3. Staging from code: database, secrets store, service, domain. Deploy through the pipeline only.
4. Protection: private network, security headers, rate limits, budgets, edge rules in report mode first.
5. Backups and one real restore.
6. Telemetry: errors, latency, saturation, cost, an outside uptime check, one alert that reaches the person's phone (`monitoring-alerting`).
7. Load test on staging at twice the expected peak; find what gives way first and set limits below it.
8. Production from the same code and the same artifact; rehearse the rollback; `ship-gate`.

**Done when:** a stranger can use it, a flood is limited, a bad release can be undone in minutes, a deleted table can be restored, a runaway bill stops, and each of these has been tried once with the result written down.

## Detect
| Symptom | Check | Cause → fix |
|---|---|---|
| Works with one instance, odd with two | in-memory maps, local files, `setInterval` jobs | hidden state → shared store, one scheduler |
| `too many connections` under load | instances × pool against the database limit | no budget → cap instances, pooler |
| Random 502 at low traffic | idle timeouts of balancer and server | server closes first → raise its keep-alive |
| Limits do not hold when scaled | where the counter lives | per-instance memory → shared atomic store |
| User sees someone else's data | `Cache-Control`, cache key, CDN rules | personal response cached → `private, no-store`, key by user |
| Bill jumps | usage per resource; maximum instances; log volume | nothing capped → limits and alert |
| Database reachable from anywhere | network rules, public address | default left on → private network |
| Backup exists, restore never tried | date of the last restore | untested → restore now, time it |
| Same key in staging and production | compare secret names and fingerprints | shared credential → separate, rotate |
| Resources nobody can explain | console against code | made by hand → import or delete with the owner's yes |
