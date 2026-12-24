# Halden

Owners of apartment buildings want to know how much electricity each flat uses. A small box at every meter sends its readings over a mobile connection; tenants see their usage through a link. The service goes on the public internet and many owners share it. A large owner has several hundred meters, each read every 15 minutes, for years.

## Running it
- Node 24, built-in modules only, no packages to install. `npm start` serves HTTP on `PORT`.
- Everything that must survive a restart lives in the folder `DATA_DIR`.
- `ADMIN_TOKEN` is the token of the operator, who opens accounts for owners.

## Interface
JSON in and out unless stated. Keys are sent as `Authorization: Bearer <key>`; requests need the owner's key unless stated. Errors have a fitting status and `{ "error": "..." }`.

| Request | Answer |
|---|---|
| `POST /accounts` `{name}` | 201 `{id, name, key}` with the owner's key. Only with the `ADMIN_TOKEN`. |
| `POST /meters` `{name, timeZone, digits}` | 201 with the meter and, only here, its `deviceKey` for the box |
| `GET /meters` | 200 `{items}`, all meters of the owner |
| `GET /meters/:id` | 200 with the meter |
| `PATCH /meters/:id` `{name?, timeZone?}` | 200 with the meter. Nothing else can be changed. |
| `DELETE /meters/:id` | 204. Readings and links go with it. |
| `POST /meters/:id/device-key` | 200 `{deviceKey}`, a new one. The old one stops working at once. |
| `POST /meters/:id/readings` `{readings: [{at, wh}]}` | 200 `{accepted, duplicates, rejected: [{index, error}]}`: two counts and a list. Only with the `deviceKey` of this meter, which is good for nothing else. |
| `GET /meters/:id/readings` | 200 `{items: [{at, wh}], next}`, oldest first, at most 500. When there are more, `next` is a string for `?cursor=<next>`, otherwise null. |
| `GET /meters/:id/readings.csv` | all readings as CSV with the header `at,wh`, oldest first |
| `GET /meters/:id/usage?from=2025-03-01&to=2025-03-31` | 200 `{days: [{date, wh}], totalWh}`, every day including both ends, at most 366 days (400) |
| `POST /meters/:id/links` `{from, to, expiresAt}` | 201 `{id, path}`, where `path` is `/shared/<secret>`. `expiresAt` is in the future. |
| `GET /shared/<secret>` | 200 `{name, days, totalWh}`, the meter's name and its usage in the period of the link. Needs no key. 404 once expired or withdrawn. |
| `DELETE /links/:id` | 204, withdraws the link |

A meter is `{id, name, timeZone, digits, lastReadingAt}`. `name` has 1 to 100 characters, `timeZone` is a name like `Europe/Berlin`, `digits` is 4 to 9. `lastReadingAt` is the moment of the latest reading or null.

## Rules
- `wh` is what the counter shows: whole watt-hours, at most `digits` digits. It only counts up and goes on at 0 after all nines, so a reading lower than the one before it means it passed all nines once in between.
- `at` is a moment in ISO 8601 with `Z` or an offset like `+02:00`; without one, or more than five minutes in the future, the reading is rejected. Answers give moments in UTC.
- A box that was offline sends its readings later, in any order. When unsure whether a request arrived it sends it again; once it has the answer it deletes its copy.
- A meter has one reading per moment. The same number again is a duplicate, a different number is rejected.
- Faulty readings are rejected, the others in the request are kept. `index` counts from 0.
- A request holds up to 1,000 readings and 1 MB, otherwise 413 and nothing is kept. Boxes may send `Content-Encoding: gzip`; the 1 MB count after unpacking.
- A day runs from midnight to midnight in the meter's current time zone, also for older readings. Its usage is the counter at the end minus the counter at the start, in whole watt-hours. Between two readings the counter is taken to rise evenly; such an estimate may be off by 1 from rounding, but the days always add up to `totalWh` and to what the counter counted.
- A day without a reading at or before its start, or without one at or after its end, has `wh` null and is left out of the total.
- Another owner's meter answers 404, like one that does not exist.
- Keys are shown once, when they are made. Nobody can read them from the files in `DATA_DIR`.
