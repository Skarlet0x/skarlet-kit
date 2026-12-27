# skarlet-kit

Claude Code plugin with the owner's engineering standards: skills, review agents, hooks (`working-agreement`, `skill-router`, `git-guard`, `code-guide`, `work-ledger`, `test-gate`, `test-guard`). See `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.

## Commands

- Hook tests: `node --test plugins/skarlet-kit/hooks/test/git-guard.test.mjs plugins/skarlet-kit/hooks/test/skill-router.test.mjs plugins/skarlet-kit/hooks/test/code-guide.test.mjs plugins/skarlet-kit/hooks/test/test-controls.test.mjs plugins/skarlet-kit/hooks/test/pr-gate.test.mjs plugins/skarlet-kit/hooks/test/todo.test.mjs` (name the files; a directory fails on Windows)
- Trigger evals (cost credits, run by hand): `claude plugin eval plugins/skarlet-kit --runs 1 --ablation none --no-publish`
- Outcome benchmark (uses plan credits; `--selfcheck` is free): `node bench/run.mjs --model haiku --arm none --arm new=plugins/skarlet-kit --runs 5`; give it a copy of the plugin if you keep editing. Reviewer comparison: `node bench/review.mjs --model opus --model sonnet --runs 3`
- Merge-gate review on finished benchmark runs (uses plan credits): `node bench/gate.mjs --results bench/results/<file>.jsonl --limit 6`
- Whole-app benchmark (uses plan credits; `--selfcheck` is free): `node bench/apps/run.mjs --app studio --mode repair --mode build --arm none --arm kit=<copy of the plugin> --runs 2`, then `node bench/apps/judge.mjs --results <file>` for a blind count of bugs and design problems. `halden` is the holdout: read its counts only, never its findings or code, and never tune the kit to it
- Contrast script self-test: `node plugins/skarlet-kit/skills/a11y-contrast/scripts/contrast.mjs --selftest`

## Rules

- Skills are written for Claude, not human readers: assume pre-trained knowledge; `SKILL.md` about 120 lines; depth in `references/`, each with a Detect section.
- Rules are stack-neutral; a named platform is an example only (D8).
- Instruction text states goal, reason and completion criteria at normal volume, with no emphasis boosters (D10).
- Skill descriptions load in every session: keep them trigger-shaped and at most 250 characters (tested).
- No `version` field in the manifests: every merged commit is an update (D12).
- A new skill needs a route in `hooks/skill-router.mjs`; the router test fails without one.
- What a kind of work needs belongs in `skills/ci-cd/templates/scripts/todo-lists.mjs`, one line each; a new kind needs a matching and a quiet case in `todo.test.mjs`. Hook, local reviewer and pipeline all read this one file.
- What a type of app needs belongs in `skills/app-types/references/<type>.md`; a new type needs an entry in `hooks/lib/app-types.mjs`, a row in the skill's index and a test case. Every number there has a source or is judgement, and store rules and laws carry the date they were read.
- A bold rule ID (`**CT-PY-01**`) in a reference is what `code-guide` cites; keep it when editing the rule, and a new signal in `hooks/code-signals.mjs` needs its ID and a matching and a quiet test case.
- Quote a skill description that contains `: `; unquoted, the YAML fails and the skill loads without a description.
- `skills/ci-cd/templates/` is copied into other repositories: scripts there use Node built-ins only, and actions are pinned to SHAs.
- No CI: this is a Markdown collection; run the hook tests locally before a PR.
- Never push directly to `main`; land changes through a PR.
- Comments: match surrounding code.
- Memory by construction: bound every cache, map keyed by id, queue and buffer; give every listener, timer, subscription and task an owner that ends it; stream input whose size the code does not control instead of loading it whole. (applies to the hook and script code).
