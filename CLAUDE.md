# skarlet-kit

Claude Code plugin with the owner's engineering standards: skills, review agents, one git hook. See `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.

## Commands

- Hook tests: `node --test plugins/skarlet-kit/hooks/git-guard.test.mjs` (pass the file; a directory fails on Windows)
- Contrast script self-test: `node plugins/skarlet-kit/skills/a11y-contrast/scripts/contrast.mjs --selftest`

## Rules

- Skills are written for Claude, not human readers: assume pre-trained knowledge; `SKILL.md` about 120 lines; depth in `references/`, each with a Detect section.
- Rules are stack-neutral; a named platform is an example only (D8).
- Instruction text states goal, reason and completion criteria at normal volume, with no emphasis boosters (D10).
- Skill descriptions load in every session: keep them trigger-shaped and check the total size when adding one.
- Bump `version` in both `plugins/skarlet-kit/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` on release.
- Never push directly to `main`; land changes through a PR.
- Comments: match surrounding code.
