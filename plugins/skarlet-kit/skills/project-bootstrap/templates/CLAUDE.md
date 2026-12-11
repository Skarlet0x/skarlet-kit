# <Project name>

<One line: what this is and who uses it.>

## Stack

- <Language / runtime + version>
- <Framework>
- <Database / backend>
- <Hosting / deploy target>

## Commands

```bash
<dev>          # run locally
<build>        # production build
<test>         # full suite
<lint>         # lint + typecheck
<deploy>       # ship it
```

## Rules

<!-- Only things that must never be violated. Delete what doesn't apply. -->

- Never commit secrets. `.env` stays untracked; a leaked key gets rotated, not deleted.
- Never push directly to `main`.
- Every bug fix ships with a failing-test-first reproduction.
- Comments: <ai | human | both>. <Default: match surrounding code. Detail in `maintainability-review` → `references/comments.md`.>
- <Project-specific rule>

## Gotchas

<!-- Only genuinely surprising things. Delete this section if there are none. -->

- <e.g. `src/integrations/*/types.ts` is generated — regenerate, never hand-edit.>
- <e.g. Requires a local Postgres on :54322; `<command>` starts it.>

## Docs

<!-- Backticked paths, not @imports: imports load with the file and do not save context. List only docs that exist. -->

- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`
- <`docs/OPERATIONS.md`, `docs/THREAT_MODEL.md`, ... per the project type>

## Standards

This project follows the `skarlet-kit` standards. Relevant skills:

- `ship-gate` — before any deploy
- `post-deploy-verify` — immediately after
- `security-gate` — auth, input handling, database policies
- `<domain skill: web-standards / data-quality / llmops-eval>`

Do not restate their content here. Keep this file at 50 lines or fewer; 100 is the hard cap.
