---
name: git-workflow
description: 'Git practice. Use when committing, pushing, branching, opening a PR, merging or rebasing, resolving conflicts, cleaning up history, tagging a release, or undoing something in git.'
---

# Git Workflow

Branch protection and rulesets are in `ci-cd`. The purpose here: in six months `git log` and `git blame` can say why a line is the way it is.

## Commits
- One logical change per commit, describable in a sentence and revertible on its own. An "and" in the subject means two commits.
- Renames and reformats get their own commit with no behaviour change, so the next diff is readable.
- Every commit builds, so `git bisect` works (`debugging`).
- Subject: imperative, under ~70 characters, no trailing period. The body says why: the constraint, what was tried and rejected, the issue or incident.

```
Cap inbox query at 50 conversations

The query had no limit and hit the REST row cap at 1000, at which
point older conversations silently vanished from the inbox with no
error — a data-visibility bug rather than a slow query.
```

## Branching
- Short-lived branches off `main`, one per change, named for it (`fix/inbox-truncation`), merged within a day or two and deleted on merge. Integrate `main` daily if one lives longer; use feature flags to merge unfinished work.
- `main` is always deployable and moves only through a merged PR, solo repos included, so CI runs first. The `git-guard` hook blocks direct pushes; the user can allow a one-off (such as a new repo's first push) with `SKARLET_KIT_ALLOW_MAIN_PUSH=1`.
- **No staging branch by default.** `main` deploys to staging automatically and the same artifact is promoted to production. A long-lived `staging` or `develop` diverges, and a hotfix lands in only one. For a gate before production, use a manual approval on the deploy.
- `release/*` and maintenance branches are only for versioned software that customers install, with several released versions supported at once.

## Merge, rebase, conflicts
- Squash-merge PRs by default and keep history linear.
- Rebase your own unpushed branch freely. Do not rebase or force-push a branch someone else works from; on your own branch use `--force-with-lease`.
- Understand both sides of a conflict: taking "yours" or "theirs" wholesale silently drops a fix. Run the tests after resolving.
- `git rerere` helps when the same conflict repeats during a long rebase.

## Keep out of Git
- Secrets. A committed secret is compromised: rotate it, since removing the file leaves it in history. Verify with `git ls-files`; `.gitignore` does nothing for a tracked file.
- Production data, including a "sample" CSV of real rows.
- Build output, `node_modules`, `.venv`, caches, personal editor config. Large binaries go to LFS or object storage.

## Tagging releases
- Annotated tags (`git tag -a v1.2.0 -m "..."`) on the commit actually deployed; release tooling expects them.
- Semantic versioning where anything consumes the output; dates are fine for an app nobody depends on. Release notes describe user-visible changes, not commit subjects.

## Undoing things
- Undo a pushed commit with `git revert`; reset and amend only what has not been pushed.
- `git reflog` recovers committed work for about 90 days, including after a bad reset or a deleted branch. Note the current SHA before any destructive operation.
- `git reset --hard` and `git clean -fd` destroy uncommitted work with no recovery. Look at `git status` first.

## Pull requests
- One PR, one purpose. The description says why, what changed at a high level, and how it was verified.
- Use a draft PR for work in progress, so CI runs without implying it is ready.
