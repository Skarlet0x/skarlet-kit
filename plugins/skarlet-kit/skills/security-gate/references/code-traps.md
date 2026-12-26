# Security traps visible in a line of code

Each row is wrong in nearly every program. The `code-guide` hook cites the bold ID when it sees the pattern in new code; keep the ID when you edit the row. The model behind each trap (who may do what, where to check) is in `authn-authz.md` and `input-and-output.md`.

| Rule | What it lets happen | Do instead |
|---|---|---|
| **ST-01** SQL built from values | the value becomes part of the statement | bound parameters; table, column and sort names from a fixed list, because those cannot be bound. For `IN`, build the placeholders, not the values |
| **ST-02** text handed to a shell | `;`, `&&`, `$( )` in a file name or a branch name run as commands | program plus argument list. An argument can still start with `-`: put `--` before it |
| **ST-03** text assigned as HTML | stored script runs in the next reader's session | text rendering; if markup is the feature, sanitise at the point of output with a maintained library and a list of allowed tags |
| **ST-04** data loaded by something that can execute it | whoever writes the file or the message runs code here | JSON or another plain format, `yaml.safe_load`; a map from name to function instead of `eval`. Model files count: load weights only |
| **ST-05** certificate check off | anyone on the network path reads and changes the traffic | install the missing CA, or pass it for this one client. "Only in development" ships |
| **ST-06** predictable random for a secret | the next token can be computed from the last ones | the operating system's generator, at least 128 bits; store only a hash of reset and invite tokens |
| **ST-07** fast hash on a password | a leaked table is tried at billions per second | Argon2id (or scrypt, bcrypt) with its own salt, and the cost stored beside it so it can be raised |
| **ST-08** signature compared with `==` | the time taken tells how many characters were right | constant-time comparison on equal lengths; for webhooks sign the raw body, and check the timestamp |
| **ST-09** token read without verification | anyone writes their own claims | verify with one pinned algorithm, plus issuer, audience and expiry; decode-only is for display |
| **ST-10** any origin together with credentials | every website the user visits can act as them | an explicit list of origins, compared whole: a suffix or prefix test lets `evil-example.com` in |
| **ST-11** a full limiter drops its oldest counter | the attacker floods it with new keys until their own counter is gone, then goes on guessing | count in a fixed array of cells picked by a keyed hash, which is never full; keep counts per account with the account. Refusing new keys, or counting them together, locks everybody out instead (`input-and-output.md` → Rate limiter design) |
| **ST-12** path, address or redirect target from the request | reading `../../.env`, reaching the cloud metadata address, sending people to a copy of the sign-in page | look the value up by id; otherwise resolve it and check that it stays in the folder or on the list (after DNS, and again after each redirect) |
| **ST-13** session in web storage | one injected script takes every session | `HttpOnly`, `Secure`, `SameSite` cookie |
| **ST-14** secret in a log line | logs are read by more people, copied to more places and kept longer than the secret should be | an id, a length, or the last four characters; redaction in the logger for what slips through |

## Traps no pattern can see
Ask these of every new endpoint, job and message handler:
- **The line that ties the record to the caller.** Point at it. A check in the page, or in a different route to the same query, does not count.
- **The second route.** Export, search, count, autocomplete, file download, notification and webhook often reach the same rows without the check.
- **What a refusal reveals.** "Not found" and "not allowed" answered differently tell which ids exist; so do timing and message at sign-in and reset.
- **The same request twice, and two at once.** For codes, credits, invitations and votes: one conditional write, and look at the number of rows it changed.
- **What stays after access ends.** Sessions, tokens, signed links, cached pages, open sockets and scheduled jobs of a removed or demoted user.
- **Size and time.** Body, file, page size, regular expression, archive after unpacking, nested JSON: each has a limit before the work starts.
- **What an error says.** Stack, query, path or upstream reply in the answer.
- **A default that fails open.** Missing setting, unreachable policy service or an exception in the check: the answer is no.

## Prove it
A rule about access or abuse counts when a test plays the attacker and is refused, and the stored state is read back afterwards (`testing` → `references/deep-checks.md`).
