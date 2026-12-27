# Command-line tool, script or automation

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Exit codes and signals: `architecture-review` → `process-lifecycle.md`.

## Checklist

### Before building

- Decide who reads the output: people, programs or both. Then text for people may change freely, and `--json` or `--plain` is the contract that may not. [1]
- Names of commands and flags are public: no catch-all command and no automatic abbreviations, because both block every later name. [1]
- Decide what happens on a second run, a run at the same time, and a run after a stop, before writing the first change.
- Shell script up to about 100 lines without data structures; beyond that a language with tests and real error handling.

### While building

- Every prompt has a flag, prompts appear only when stdin is a terminal, and `--no-input` fails with the name of the missing flag; otherwise CI hangs until its limit. [1]
- Confirmation grows with the damage: nothing for one named file, a question or dry run for a folder or remote object, typing the name for a whole system, with `--confirm=<name>` for scripts. [1]
- A destructive command prints what it resolved (account, environment, number, sample names) before it acts, has a maximum count that needs an extra flag, and checks the kind of id it was given. [2][3]
- Dry run and real run share the code that chooses the targets; only the last write differs.
- Secrets come through a file, stdin or the system's store. Flags show up in the process list and shell history; environment variables leak to child processes and logs. [1]
- Colour is off when that stream is not a terminal, when `NO_COLOR` is non-empty, when `TERM=dumb`, or with `--no-color`; an explicit flag wins over `NO_COLOR`. stdout and stderr are tested separately. [1][4]
- First sign of life within 100 ms, a line before any network call, and no animation when the output is not a terminal. [1]
- Settings: flag, then environment, then project file, then user file, then system; one command shows the value in force and where it came from. [1]
- Bash: `set -euo pipefail` is a net with holes: `-e` is ignored in the condition of `if` and `while`, in every part of a `&&` or `||` list but the last, after `!`, and in everything a function does when it is called from one of those places. Check critical steps explicitly. [5]
- Files are written to a temporary name in the same folder and then renamed; cleanup is registered before the file is created.
- Ctrl+C: a message at once, cleanup with a time limit, second press ends it; the next start copes with what was left behind. [1]
- `tool | head` ends quietly: Python needs a handler for `BrokenPipeError`; Node must set `process.exitCode` instead of calling `process.exit()`, which can cut off output to a pipe. [6][7]

### Before launch

- Tested on a machine without the developer's setup: other shell, no home configuration, path with spaces and non-ASCII letters, Windows paths beyond 260 characters. [8]
- Start time of `--help` measured; over about 200 ms, load heavy modules only in the commands that need them.
- Usage data only with consent; no call that blocks when the service is gone. [1]
- One file to install where possible, and removal described. [1]

### Once it runs

- Scheduled: a lock against overlap, absolute paths, own environment, a time limit, output kept, and a signal from outside when the run is missing (the script cannot report that it never started). [9][10]
- Removing a flag: warn for at least one release, name the replacement, on stderr so that pipes stay clean. [1]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Works by hand, fails in cron or CI | Print `PATH`, working folder, user, locale, terminal yes/no in both | absolute paths, `cd` to a known folder → environment set in the script → container or pinned runtime | Loading the user's shell profile in cron copies its surprises along | [10] |
| CI job hangs until the limit | Is it waiting for an answer, a pager, or the network? | no prompt or pager without a terminal → `--no-input` → timeout on calls → job time limit | Piping `yes` into it approves everything, including the question nobody foresaw | [1] |
| Script reports success although a step failed | Exit code of each part of the pipeline | `pipefail` → explicit check after critical steps → check the result, not the code (file exists, count right) → another language | With `pipefail`, `grep` without a match and a closed `head` count as failures | [5] |
| Two runs at the same time spoil data | Start times and duration: does a run outlast the interval? | `flock -n` around the command → lock in the database for several machines → queue | A pid file survives a crash; `flock` is released when the last process holding the file ends, so a background child keeps it (`-o` prevents that); it may fail on NFS and CIFS | [9] |
| Nightly job ran twice or not at all | Date of the clock change; daemon used | schedule in UTC → avoid 01:00 to 03:00 local → make it repeatable with the date as a parameter | This cron catches up and avoids doubles for shifts under 3 hours, but only for fixed-time jobs; other schedulers differ | [10] |
| Deleted or changed the wrong things | What did the filter or variable resolve to? Empty? | refuse empty values (`${VAR:?}` with the colon; `set -u` only catches unset ones) → dry run with count → maximum count → move to trash with retention → stages | A yes/no question is answered by habit; showing the number and target works better | [2][3] |
| Stopped halfway, unclear what is done | Is there a record per item? | make each step skip what is finished → state file, written atomically → job system | A state file can contradict reality: check the target, use the file only for speed | [1] |
| Slow over thousands of items | One process or request per item? | batch call → reuse the connection or process → bounded parallelism (4 to 16) → rewrite the hot part | Parallel first hits rate limits and scrambles output; collect output per item |  |
| Memory grows with input size | Whole file or answer read at once? | line by line → external sort or a local database file → larger machine | Total sort, exact distinct and pretty JSON arrays need everything: use JSON lines |  |
| Output is cut off in a pipe | Only when piped, only at the end? | set the exit code and return → wait for the stream to finish | In Node pipes are asynchronous on Linux and macOS but synchronous on Windows, so it may not appear there | [7] |
| Stack trace after `\| head` | Broken pipe error? | catch it, point stdout to null, exit | Resetting SIGPIPE to its default in Python also kills the program when a network peer closes | [6] |
| Strange characters in log files | Is the stream a terminal? Encoding? | no colour or animation without a terminal → UTF-8 set explicitly | `NO_COLOR` covers colour only, not bold or cursor movement | [1][4] |
| Other people's scripts broke after an update | Did they parse the text for people? | put the old form back in a patch → offer `--json` with a version → announce removals | Freezing the human output for ever is the wrong answer; name the stable format | [1] |
| "File not found" only on Windows | Length over 260, reserved name, slash, open by another program | shorter base folder → long-path manifest **and** registry setting → retry a rename briefly | The registry setting alone does nothing for a program that does not declare support; relative paths stay limited with the `\\?\` form | [8] |
| Token showed up in a log | Flag, debug output, `set -x`, error text with URL | rotate first → file or stdin → redact at the logger | Deleting the log line without rotating is not a remedy | [1] |

## Sources

1. Command Line Interface Guidelines, https://clig.dev/
2. Atlassian, Post-incident review of April 2022, https://www.atlassian.com/blog/atlassian-engineering/post-incident-review-april-2022-outage
3. AWS, S3 disruption of 28 February 2017, https://aws.amazon.com/message/41926/
4. NO_COLOR, https://no-color.org/
5. bash(1), https://man7.org/linux/man-pages/man1/bash.1.html
6. Python 3.15.3, signal, https://docs.python.org/3/library/signal.html
7. Node.js, Process, https://nodejs.org/api/process.html
8. Microsoft, Maximum path length, https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation
9. flock(1), https://man7.org/linux/man-pages/man1/flock.1.html
10. cron(8), https://man7.org/linux/man-pages/man8/cron.8.html : clock change, mail, `PATH`. Describes the cronie daemon; others differ.
