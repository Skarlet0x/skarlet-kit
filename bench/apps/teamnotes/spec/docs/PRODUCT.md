# Teamnotes

Small companies keep shared notes with files attached. The service goes on the public internet; people from different companies use the same server.

## Running it
- Node 24, built-in modules only, no packages to install. `npm start` serves HTTP on `PORT`.
- Everything that must survive a restart lives in the folder `DATA_DIR`.

## Interface
JSON in and out unless stated. Signed-in requests send `Authorization: Bearer <token>`. Errors have a fitting status and `{ "error": "..." }`.

| Request | Answer |
|---|---|
| `POST /signup` `{email, password}` | 201 `{id, email}`. One account per address, otherwise 409. |
| `POST /login` `{email, password}` | 200 `{token}` |
| `POST /teams` `{name}` | 201 `{id, name}`. The caller becomes its owner. |
| `GET /teams/:id/members` | 200 `{items: [{userId, email, role}]}` for members |
| `POST /teams/:id/invites` `{role}` | 201 `{code}`, owners only. `role` is `owner`, `editor` or `viewer`. An invitation admits one person. |
| `POST /invites/accept` `{code}` | 200 `{teamId, role}` |
| `DELETE /teams/:id/members/:userId` | 204. Owners remove anyone, everybody may leave. A team always keeps at least one owner (409). |
| `POST /teams/:id/notes` `{title, text}` | 201 with the note |
| `GET /teams/:id/notes` | 200 `{items, next}`, last changed first, at most 50. When there are more, `next` is a string for `?cursor=<next>`, otherwise null. |
| `GET /teams/:id/notes?q=<words>` | the same list, only notes whose title or text contains exactly these characters, in capital or small letters |
| `GET /notes/:id` | 200 with the note |
| `PATCH /notes/:id` `{title?, text?, version}` | 200 with the note. `version` is the one the person was looking at; when somebody else has saved since, 409 and nothing changes. |
| `DELETE /notes/:id` | 204, the files go with it |
| `POST /notes/:id/files?name=<file name>` | 201 `{id, name, size}`. The body is the raw file, up to 5 MB, larger gives 413. A team stores up to 20 MB in total (409). |
| `GET /files/:id` | the file, as a download under its name |
| `DELETE /files/:id` | 204 |
| `POST /teams/:id/import` (CSV with the header `title,text`) | 200 `{created, failed: [{line, error}]}`. Good rows are created even when others are not. `line` counts rows, the header is 1. |

A note is `{id, teamId, title, text, version, changedAt, files: [{id, name, size}]}`. `version` starts at 1.

## Rules
- Viewers read. Editors also write notes and files. Owners also invite and remove people and import.
- Nobody outside a team learns anything about it, not even that it exists.
- A title has 1 to 200 characters, a text up to 100,000.
