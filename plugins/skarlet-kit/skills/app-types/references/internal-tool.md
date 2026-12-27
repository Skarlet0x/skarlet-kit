# Internal tool or admin panel

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Roles and audit trail: `security-gate`.

## Checklist

### Before building

- Check first whether a generated admin or a low-code tool does it. Django says its own admin is meant for internal management, not as a front end; as soon as the work is a process with steps, write own screens. [1]
- List the ten most frequent tasks with the people who do them; build tasks ("refund an order"), not table editors, because a raw edit skips the rules the product applies.
- Roles come from tasks, at least: look, handle cases, money, manage access. A single "is admin" flag can no longer be split without breaking everybody. [2]
- Sign-in through the company's identity provider, so that leaving the company ends access; no separate password list.
- MFA for every administrator, on every way in including API and mobile, and again when raising rights to an admin session. [3]

### While building

- Admin actions call the same domain functions as the product. Bulk paths bypass them easily: Django's bulk delete does not call the model's own `delete()`. [4]
- Permission is checked per object inside a bulk action, not only for the button; frameworks check the action, not each record. [4]
- Record for each action: who, on whose behalf, when, which object, before and after, reason, request id. Exports, reports with personal data and use of emergency accounts count as events too. [5]
- The audit trail cannot be changed by the people it records: insert-only rights or a copy elsewhere. [5]
- Bulk action: shows the number and a sample, says "all 4,312 matching" against "these 50 on the page", runs as a job, reports each failure.
- Where a deletion has to be undone, it is a soft delete with a retention time or a copy in an archive table, and bulk deletes go in stages. Atlassian's 2022 script removed 883 customer sites in 23 minutes; restoring took up to 14 days. [6]
- An input that takes ids checks their type and shows the name they resolve to; that same script was given ids of the wrong kind and the interface accepted both. [6]
- A tool that removes capacity or access refuses to go below a minimum and works slowly by default (AWS added both after its 2017 storage outage). [7]
- Lists: page size set, "show all" capped, exact total switched off for big tables (check the query log: some frameworks count in two places), foreign keys as search fields instead of a drop-down with every row. [1]
- Acting as a customer: read-only by default, time limited, visible banner, reason, recorded with both identities; no access to change their password or payment details.
- User text is escaped here too: the admin is where stored scripts from customers run with the highest rights.
- Personal data is masked in lists and shown on click, and the click is recorded.

### Before launch

- Money, rights and mass deletion above a set amount need a second person; changing the data after approval cancels the approval, and the server checks again at execution. [8]
- Separate host name and session from the product, behind the company's access proxy; the network is an extra layer, not the permission check.
- Staging and production look different (colour and name in the header).
- Exports: a permission of their own, a row limit, formulas neutralised, and Excel's limits respected: 1,048,576 rows, 32,767 characters per cell, 15 digits of a number (longer ids must be text). [9][10]

### Once it runs

- Rights are compared with the plan every quarter; unused ones are removed. [2]
- Alert on unusual use: many records viewed, large export, access outside the role, repeated refusals. [11]
- SQL run by hand against production is counted; each recurring one becomes a screen or command with a check.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| List page slow on a big table | Query log of one page load: many small queries, one `COUNT(*)`, or a sort | load relations with the list → drop or estimate the total → index for the default filter and sort → cursor paging | An estimate depends on the last statistics run. Cursor paging loses "go to page 57", which staff do use | [1][12] |
| Search box takes seconds | Is it `ILIKE '%x%'` over several columns? | exact match for id and e-mail first → prefix search → trigram index → search engine | A trigram index slows writes and hardly helps with very short terms. A search engine for an admin tool is nearly always too much | [1][13] |
| Edit form takes long to open | Size of the HTML; a drop-down with all customers? | id field with lookup → autocomplete with server search | Autocomplete on an unindexed column moves the problem | [1] |
| Two colleagues overwrite each other | Last saved time against opened time | version check on save with a message showing who changed what → save only changed fields → "X is editing" sign → locks | Hard locks stay behind when a browser closes; use only for long exclusive work |  |
| "Who changed this?" has no answer | Is the change made outside the tool (SQL, script, job)? | log in the domain function → database trigger as a net → forbid direct writes | Triggers know the database user, not the person, unless the app passes it. Django's history stores a message, not old values | [1][5] |
| Someone changed 40,000 records by mistake | Filter stored with the action? Old values kept? | undo from recorded old values, only where the record still holds what the mistake wrote, the rest to a person → restore into a side copy and merge by id → full restore | A full restore loses everybody's later work. Prevention: count and sample before, stages, soft delete | [6] |
| Bulk action times out or stops halfway | Is it running inside the request? | smaller batches → job with progress and a list of failures → set-based update | A set-based update skips hooks, events and per-object rights | [4] |
| Customer mail went out during a data fix | Which hooks run on save? | explicit "no notifications" option, on by default for corrections → separate function for corrections | Skipping hooks altogether also skips search index, audit and cache |  |
| Everyone is administrator | Which rights were used in the last 90 days | read-only as the default role → three or four task roles → rights with an expiry → attribute rules | Fine-grained roles nobody understands end in "give them admin". Attribute rules only when roles multiply | [2] |
| Support asks for customers' passwords or screenshots | Which view do they lack? | read-only customer view → view-as with banner and log → act-as with approval | View-as that shares the customer's session mixes both in the log and leaks rights |  |
| Exported file shows wrong ids, dates or runs formulas | Open in a text editor: file or spreadsheet at fault? | long numbers as text, ISO dates → prefix dangerous cells → real `.xlsx` with cell types | The prefix becomes part of the data, so not for files a machine reads; no method is safe for every spreadsheet program | [9][10] |
| Staff keep a parallel spreadsheet | What is in it that the tool lacks? | saved filters and an export → a notes field and an owner per case → import with a check → new screen | Forbidding the sheet hides the need. Two-way sync with a sheet has no owner of the truth |  |
| A tool query blocks the product | Blocking session and its role | `lock_timeout` and `statement_timeout` for the tool's database role → read-only role for viewing → replica for reports | All of these are off by default in Postgres; an idle open transaction also needs its own timeout | [14] |
| Former colleague can still sign in | Local accounts, API keys, shared logins | disable the account, end its sessions and revoke its keys now → rotate shared secrets → single sign-on with automatic removal → short sessions | Single sign-on alone does not end running sessions or personal keys | [3] |

## Sources

1. Django 6.1, Admin site, https://docs.djangoproject.com/en/stable/ref/contrib/admin/
2. OWASP Authorization Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
3. OWASP Multifactor Authentication Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html
4. Django 6.1, Admin actions, https://docs.djangoproject.com/en/stable/ref/contrib/admin/actions/
5. OWASP Logging Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
6. Atlassian, Post-incident review of April 2022, https://www.atlassian.com/blog/atlassian-engineering/post-incident-review-april-2022-outage
7. AWS, S3 disruption of 28 February 2017, https://aws.amazon.com/message/41926/
8. OWASP Transaction Authorization Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html : change invalidates approval, final server check. Written for a user confirming an operation; applying it to a second approver is judgement.
9. OWASP CSV Injection, https://community.owasp.org/attacks/CSV_Injection
10. Microsoft, Excel specifications and limits, https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3
11. OWASP Top 10 2025, A01 Broken Access Control, https://top10.owasp.org/2025/A01_2025-Broken_Access_Control
12. PostgreSQL wiki, Count estimate, https://wiki.postgresql.org/wiki/Count_estimate
13. PostgreSQL, pg_trgm, https://www.postgresql.org/docs/current/pgtrgm.html
14. PostgreSQL, Client connection defaults, https://www.postgresql.org/docs/current/runtime-config-client.html
