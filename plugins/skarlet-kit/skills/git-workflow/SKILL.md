---
name: git-workflow
description: Git practice — commit granularity and messages, branching, merging and rebasing, resolving conflicts, tagging releases, and recovering from mistakes. Use when committing or pushing, creating a branch or PR, deciding between merge and rebase, resolving a conflict, cleaning up history, tagging a release, or when the user asks how to structure commits, what branching strategy to use, or how to undo something in git.
---

# Git Workflow

Pipeline-side branch protection and rulesets are in `ci-cd`. This is the practice.

The whole discipline serves one purpose: **six months from now you will need to know why a line is the way it is.** `git log` and `git blame` are the only tools that can answer, and they can only answer as well as your commits allow.

## Commits

**One logical change per commit.** Not one file, not one day's work — one change that could be described in a sentence and reverted on its own.

- A commit that mixes a rename, a bug fix and a new feature cannot be reverted, cherry-picked, or understood. When something breaks, you cannot take back the bad third of it.
- **Separate mechanical changes from meaningful ones.** A rename or reformat lands in its own commit with no behaviour change, so the next commit's diff is actually readable. Mixing them hides a real change inside three hundred lines of whitespace.
- Commit working states. Every commit should build, so `git bisect` works — and bisect is the highest-leverage debugging tool you have (see `debugging`).
- Use `git add -p` to split what you actually did into what you meant to do.

## Commit messages

Subject line: **imperative mood, under ~70 characters, no trailing period.** "Add rate limiting to signup", not "added rate limiting" or "rate limiting stuff".

The body matters more than the subject, and it answers **why**, not what:

```
Cap inbox query at 50 conversations

The query had no limit and hit the REST row cap at 1000, at which
point older conversations silently vanished from the inbox with no
error — a data-visibility bug rather than a slow query.

Sorting moved into the database so the cap applies to the newest
rather than an arbitrary thousand.
```

The diff already shows what changed. It cannot show what you tried, what you rejected, or what constraint forced the odd-looking line. Write those down.

- Reference the issue or incident where one exists.
- If you find yourself writing "and" in a subject line, it is two commits.
- "Fix bug", "wip", "updates", "changes" — these throw away the only chance to record the reasoning. A history of them makes `git log` worthless.

## Branching

For continuously deployed apps: **short-lived branches off `main`, merged within a day or two.**

- `main` is always deployable.
- Branch per change, named for the change: `fix/inbox-truncation`, not `petra-2`.
- A branch older than a few days is a merge conflict accruing interest. Merge `main` into it daily, or rebase onto it, so the conflict stays small.
- Feature flags let you merge unfinished work safely — that is what they are for, and it is why long-lived branches are unnecessary.
- Delete branches on merge.

### Do you need a staging branch?

Usually no, and this is where teams add ceremony that costs more than it returns.

- **`main` → deploy to staging automatically → promote the same artifact to production.** Environments are a deployment concern, not a branching one. One branch, two environments, one artifact (see `ci-cd`).
- A long-lived `staging` or `develop` branch means the same change gets merged twice, diverges, and eventually someone hotfixes one and forgets the other. That is the failure mode Gitflow is famous for.
- **Gitflow earns its keep only when you ship versioned software that customers install** and must support multiple released versions at once. Then `release/*` and maintenance branches are real. For anything continuously deployed they are pure overhead.
- If you want a gate before production, use a **manual approval on the deploy**, not a second branch.

## Merge, rebase, squash

- **Squash-merge PRs by default.** One commit per change on `main`, a clean bisectable history, and the messy work-in-progress commits stay in the PR where they are still visible.
- **Rebase your own unpushed branch freely** to tidy it before review.
- **Never rebase or force-push a branch someone else is working from.** Rewriting shared history is the one genuinely destructive git habit.
- If you must force-push your own branch, use `--force-with-lease`, which refuses when someone else has pushed in the meantime.
- Keep history linear. A graph full of "Merge branch 'main' into..." commits is noise that makes `log` unreadable.

## Conflicts

- Conflicts are easier the more often you integrate. A daily merge from `main` beats a two-week reckoning.
- Understand both sides before resolving. Taking "yours" or "theirs" wholesale is how a fix silently disappears.
- **After resolving, run the tests.** A conflict resolution that compiles is not necessarily correct — this is where silently-dropped changes hide.
- `git rerere` if you resolve the same conflict repeatedly during a long rebase.

## What must never be committed

- Secrets of any kind. **A committed secret is compromised — rotate it; removing the file does not remove it from history.** Verify with `git ls-files`, not by reading `.gitignore`, which does nothing for an already-tracked file.
- Build output, `node_modules`, `.venv`, caches.
- Large binaries — use LFS or object storage. Git history is forever, and a 200MB file makes every future clone slow.
- Personal editor config, `.DS_Store`.
- Production data, including "just a sample" CSV of real rows. That is a breach with a commit hash.

## Tagging releases

- Annotated tags (`git tag -a v1.2.0 -m "..."`), not lightweight ones — annotated tags carry author, date and message, and are what release tooling expects.
- Semantic versioning where anything consumes your output; a date-based scheme is fine for an app nobody depends on.
- Tag the commit you actually deployed, and write release notes describing user-visible changes, not commit subjects.

## Undoing things

Know these before you need them, under pressure:

| Situation | Command |
|---|---|
| Amend the last commit (not pushed) | `git commit --amend` |
| Undo the last commit, keep changes | `git reset --soft HEAD~1` |
| Undo a commit already pushed | `git revert <sha>` — adds a commit, never rewrites shared history |
| Discard local changes to a file | `git restore <file>` |
| Recover a deleted branch or lost commit | `git reflog`, then `git checkout <sha>` |
| Stash work to switch context | `git stash push -m "..."` |

**`git reflog` is the safety net** — almost nothing committed is truly lost for about 90 days, including after a bad reset or a deleted branch. Before any destructive operation, note the current SHA.

**`git reset --hard` and `git clean -fd` destroy uncommitted work with no recovery.** Look at `git status` before running either.

## Pull requests

- One PR, one purpose. A PR touching forty files for three unrelated reasons will not be reviewed properly, whoever reviews it.
- The description says why, what changed at a high level, and how it was verified.
- Draft PRs for work in progress, so CI runs without implying it is ready.
- Working solo, a PR is still worth it: it gives CI somewhere to run and a place to write down the reasoning.
