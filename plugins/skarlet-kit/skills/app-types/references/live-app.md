# Live and collaborative apps (chat, presence, shared editing, live dashboards)

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Client side and offline edits: `frontend-data-layer`.

## Checklist

### Before building

- Transport by need: every 30 s or slower → polling; server to client only → SSE; both ways and often → WebSocket.
- SSE only over HTTP/2 or newer: HTTP/1.1 allows 6 connections per browser and domain, over all tabs, so the seventh tab hangs. [1]
- Conflict rule named per kind of data: last write per property (forms, boards, shapes), CRDT or OT only for text that several people type in, server decides for money and stock. [2]
- The database is the truth, the socket only a hint: each message has an id and position per channel, and "give me everything after N" exists before the live part is built.
- Decided per message type whether it may be lost: cursors and typing yes, chat and edits no.

### While building

- Token goes in the first message after connecting, not in the URL (it lands in logs); until then nothing else is accepted, with a time limit. [3]
- `Origin` compared with an exact list; other programs can forge it, so it does not replace sign-in. [3][4]
- Starting limits: 64 KB per message, 100 messages per minute for chat (cursors need their own, higher one), session checked again every 30 minutes; sign-out closes all the user's sockets at once. [3]
- Ping from the server more often than the shortest idle limit on the way: nginx and AWS ALB both close at 60 s by default, so 20 to 30 s. [5][6]
- Client does not trust its own timers: a hidden Chrome tab may run them once a minute after 5 minutes. On return to the tab, check the connection and catch up. [7]
- Subscribe first, then load the state, then apply buffered messages newer than it; the other way round leaves a gap.
- Send your own change at once, mark it as pending, and ignore older server values for that property until confirmed; otherwise it flickers. [2]
- Order in lists by fractional position, with parent and position in one value; the server refuses moves that make a cycle. [2]
- Undo reverts only the user's own steps and does not overwrite others' newer work. [2]
- Presence expires by itself (lease renewed by the heartbeat), counts devices rather than one flag, and is sent only for people on screen. [8]
- Several nodes: a shared bus; Redis Pub/Sub delivers at most once and forgets, so catching up needs a log or the table. [9]

### Before launch

- Test with network off for 5 minutes, laptop sleep, two tabs, wrong clock, one slow receiver, and access removed in the middle.
- Reconnect test: end one node at full load and watch sign-in, database and start payload; new connections are admitted at a limited rate. [10][11]
- Deploy drains: "please reconnect" spread over minutes, edits saved before the process ends. [12]

### Once it runs

- Measured: time from send to seen (p95), reconnects per minute, gaps fetched, bytes waiting per connection, receivers per message.
- Edited documents: snapshot plus a log of changes; an old document opened from the log alone gets slower each week. [12]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Connection drops about every minute when quiet | Is the interval 60 s? Which proxy? | server ping every 20–30 s → raise the proxy's limit → SSE comment line as sign of life | Only raising the limit leaves dead connections unnoticed. HTTP/2 pings do not count on an ALB | [5][6] |
| Never connects behind the proxy, works locally | Status of the upgrade request | pass `Upgrade` and `Connection` on → port 443 with TLS → fallback to SSE or long polling | Fallback with long polling needs sticky sessions; WebSocket alone does not | [4][5][13] |
| Seventh tab does not load | HTTP/1.1 with SSE? | HTTP/2 → one connection shared between tabs → WebSocket | HTTP/2 has about 100 streams by default, shared as well | [1] |
| Messages missing after a short disconnect | Gap in the positions? | ask for everything after the last seen id → log with limited age → full reload when too old | A bus without memory cannot fix this. Always reloading everything is simple and right for small state | [9] |
| Messages twice or in the wrong order | Same id twice, or sorted by client clock? | client-made id with unique constraint → server position per channel → sort on display | One global order is a bottleneck and rarely needed |  |
| Works with one server, half the people see nothing with two | Are both users on the same node? | shared bus → fetch on reconnect → route a room to one node → managed service | Sticky sessions do not solve this: they keep a user on a node, not a room together | [9][13] |
| After a deploy or outage everything collapses | Connections per second, cost of the first load | random wait, growing → limit on admissions → smaller first load, rest on demand → cache near the users | Slack cut the first load 7× to 44× by loading on demand. Backoff on its own was not enough in its 2022 outage | [8][11] |
| Large room is slow, small ones fine | Members × messages per second | bundle for 50–100 ms → only to those looking at it → presence as a number → split sending over workers → fetch instead of push | One event to a big room took Discord 0.9–2.1 s in one process. Bundling adds delay | [8][10] |
| Presence is wrong: ghosts, flicker | Closed cleanly or timed out? Several devices? | lease with expiry → wait some seconds before "offline" → count per device | Faster heartbeats cost battery and traffic for little gain. Do not write each heartbeat to the main database |  |
| Server memory grows with connections | Bytes waiting per connection; listeners after closing | drop replaceable messages (keep the latest) → cap the buffer, then disconnect → compression off | Message compression holds memory per connection and is advised against unless needed. In the browser watch `bufferedAmount`; it does not return to 0 on close | [3][14] |
| Someone's edit disappeared | Whole-document save? Same field? | send changed properties only → version check with a message → CRDT for text | Last write on a text field keeps one person's whole version. A CRDT for a form is too much, and it merges without asking whether the meaning is right | [2] |
| Shared document gets bigger and slower | Size of history against visible content | merge updates → snapshot on load → split into sub-documents | In Yjs merging does not remove deleted content: the document has to be loaded for that. Deleting history breaks clients long offline | [15] |
| Edits lost in a crash | Time between saves | snapshot more often → append-only log beside it → confirm to the client only after saving | Figma: snapshot each 30–60 s plus a log about every 0.5 s, 95 % saved within 600 ms. Confirming each key press synchronously is slow | [12] |
| Live dashboard loads the database | Same query per viewer and per second? | one query per interval for all viewers → send differences → totals kept up to date → replica | Real time is often not needed: ask which decision depends on it. 5 to 30 s is usually enough |  |
| One busy channel slows the others | Load by partition | join identical reads in flight → route a channel to the same instance → partition by channel and time → other database | Discord needed 1–3 anyway; the change of database came on top. Partition by channel alone grows without end | [16] |
| Database notifications fail or stop | Payload size; a listener in a long transaction? | send only the id → separate direct connection for listening → outbox and polling → a bus | Postgres `NOTIFY`: under 8000 bytes; a full queue makes commits fail; no replay; does not work through transaction pooling | [17][18] |
| Removed member still receives messages | Is access checked only at connect? | end the subscription on the permission change → check per message for sensitive data → short sessions | Waiting for the token to end can take an hour. Checking each receiver in the database does not scale: use a cached version number | [3] |

## Sources

1. MDN, Using server-sent events, https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
2. Figma, How multiplayer works, https://www.figma.com/blog/how-figmas-multiplayer-technology-works/
3. OWASP WebSocket Security Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
4. MDN, Writing WebSocket servers, https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API/Writing_WebSocket_servers
5. nginx, WebSocket proxying, https://nginx.org/en/docs/http/websocket.html
6. AWS, Application Load Balancer attributes, https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html
7. Chrome, Timer throttling in Chrome 88, https://developer.chrome.com/blog/timer-throttling-in-chrome-88
8. Slack, Flannel, https://slack.engineering/flannel-an-application-level-edge-cache-to-make-slack-scale/
9. Redis Pub/Sub, https://redis.io/docs/latest/develop/pubsub/
10. Discord, Scaling Elixir to 5M users, https://discord.com/blog/how-discord-scaled-elixir-to-5-000-000-concurrent-users
11. Slack, Incident on 2-22-22, https://slack.engineering/slacks-incident-on-2-22-22/
12. Figma, Making multiplayer more reliable, https://www.figma.com/blog/making-multiplayer-more-reliable/
13. Socket.IO, Multiple nodes, https://socket.io/docs/v4/using-multiple-nodes/
14. MDN, bufferedAmount, https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/bufferedAmount
15. Yjs, Document updates, https://docs.yjs.dev/api/document-updates
16. Discord, Storing trillions of messages, https://discord.com/blog/how-discord-stores-trillions-of-messages
17. PostgreSQL, NOTIFY, https://www.postgresql.org/docs/current/sql-notify.html
18. PgBouncer features, https://www.pgbouncer.org/features.html
