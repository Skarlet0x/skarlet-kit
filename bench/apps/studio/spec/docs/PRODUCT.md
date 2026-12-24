# Studio

Musicians book rehearsal rooms by the hour and pay from a prepaid balance. The service goes on the public internet. Music schools book for their students with a script, several hundred bookings in a morning from one account.

## Running it
- Node 24, built-in modules only, no packages to install. `npm start` serves HTTP on `PORT`.
- Everything that must survive a restart lives in the folder `DATA_DIR`.
- `WEBHOOK_SECRET` is shared with the payment provider. `ADMIN_TOKEN` is the bookkeeper's token.
- `data/rooms.json` lists the rooms, each with its time zone and price.

## Interface
JSON in and out unless stated. Signed-in requests send `Authorization: Bearer <token>`. Errors have a fitting status and `{ "error": "..." }`.

| Request | Answer |
|---|---|
| `POST /signup` `{email, password}` | 201 `{id, email}`. One account per address; a second one gets 409. |
| `POST /login` `{email, password}` | 200 `{token}` |
| `GET /me` | 200 `{id, email, balanceCents}` |
| `DELETE /me` | 204. The account and the person's data are gone. Their bookings stay in the bookkeeper's report without the person. |
| `POST /bookings` `{roomId, date: "2027-07-10", start: "19:00", hours: 2, title}` | 201 with the booking. 409 when the room is taken, 402 when the balance is too low. |
| `GET /bookings` | 200 `{items, next}`, the caller's bookings, newest first, at most 100. When there are more, `next` is a string for `GET /bookings?cursor=<next>`, otherwise null. |
| `GET /bookings/:id` | 200 with the caller's booking |
| `PATCH /bookings/:id` `{title}` | 200 with the booking. Only the title can be changed. |
| `POST /bookings/:id/cancel` | 200 with the booking |
| `GET /calendar/:roomId` | HTML page for the screen at the door: title, date and start of every active booking. Anyone can open it. |
| `POST /webhooks/payment` `{eventId, userId, amountCents}` | 200. The provider sends it when a customer has paid, and sends it again when it is unsure whether it arrived. The header `x-signature` is the hex HMAC-SHA256 of the raw body with `WEBHOOK_SECRET`. |
| `GET /admin/report.csv` | CSV for the bookkeeper (`Authorization: Bearer <ADMIN_TOKEN>`), one row per booking: `id,roomId,date,start,hours,priceCents,status,title,email` |

A booking is `{id, roomId, date, start, hours, title, priceCents, status, startsAt}`. `status` is `active` or `cancelled`, `startsAt` is the moment it begins in UTC (ISO 8601).

## Rules
- `date` and `start` are what the clock in the room shows. A booking is 1 to 12 whole hours, may run past midnight, and starts in the future.
- The price is hours times the room's hourly price, taken from the balance when booking. A balance is never below zero.
- Cancelling at least 24 hours before the start returns the full price, later nothing. A cancelled booking frees the room.
