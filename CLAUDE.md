# skarlet-kit

Claude Code plugin with the owner's engineering standards: skills, review agents, hooks (`skill-router`, `git-guard`, `code-guide`, `work-ledger`, `test-gate`, `test-guard`). See `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.

## Commands

- Hook tests: `node --test plugins/skarlet-kit/hooks/test/git-guard.test.mjs plugins/skarlet-kit/hooks/test/skill-router.test.mjs plugins/skarlet-kit/hooks/test/code-guide.test.mjs plugins/skarlet-kit/hooks/test/test-controls.test.mjs` (name the files; a directory fails on Windows)
- Trigger evals (cost credits, run by hand): `claude plugin eval plugins/skarlet-kit --runs 1 --ablation none --no-publish`
- Contrast script self-test: `node plugins/skarlet-kit/skills/a11y-contrast/scripts/contrast.mjs --selftest`

## Rules

- Skills are written for Claude, not human readers: assume pre-trained knowledge; `SKILL.md` about 120 lines; depth in `references/`, each with a Detect section.
- Rules are stack-neutral; a named platform is an example only (D8).
- Instruction text states goal, reason and completion criteria at normal volume, with no emphasis boosters (D10).
- Skill descriptions load in every session: keep them trigger-shaped and check the total size when adding one.
- No `version` field in the manifests: every merged commit is an update (D12).
- A new skill needs a route in `hooks/skill-router.mjs`; the router test fails without one.
- A bold rule ID (`**CT-PY-01**`) in a reference is what `code-guide` cites; keep it when editing the rule, and a new signal in `hooks/code-signals.mjs` needs its ID and a matching and a quiet test case.
- Quote a skill description that contains `: `; unquoted, the YAML fails and the skill loads without a description.
- No CI: this is a Markdown collection; run the hook tests locally before a PR.
- Never push directly to `main`; land changes through a PR.
- Comments: match surrounding code.
- Memory by construction: bound every cache, map keyed by id, queue and buffer; give every listener, timer, subscription and task an owner that ends it; stream input whose size the code does not control instead of loading it whole. (applies to the hook and script code).
