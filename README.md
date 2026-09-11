# skarlet-kit

Personal engineering standards as Claude Code skills. One install per machine, and every project gets the same gates.

## Install

```
/plugin marketplace add Skarlet0x/skarlet-kit
/plugin install skarlet-kit@skarlet-kit
```

Then restart Claude Code. Updates come through git — re-run `/plugin` to pull them.

## Why skills instead of markdown

Everything in a `CLAUDE.md` is in context on **every turn**. A 500-line standards document there buries the signal and degrades accuracy on every trivial question.

Skills load only when their `description` matches what you are doing. That is the whole architecture:

| Layer | Loads | Holds |
|---|---|---|
| `CLAUDE.md` | always | ~40 lines: stack, commands, hard rules |
| Skill | when triggered | the standard itself |
| `references/` | when the skill reads it | the long tail |

So a skill's description is the most important line in it. It is the trigger.

## Skills

### Shipping
| Skill | Fires when |
|---|---|
| `ship-gate` | deploying, releasing, "is this ready to ship" |
| `post-deploy-verify` | just deployed, "did that work", "should I roll back" |

`ship-gate` is phase-aware — `internal`, `beta`, `public` — because a flat 90-item list gets skimmed and a tiered one gets used. It loads one domain file per platform: `web`, `android`, `desktop-electron`, `desktop-native` (Python/C++), `service`, `data`, `llmops`.

### Correctness & safety
| Skill | Fires when |
|---|---|
| `security-gate` | auth, input handling, migrations, endpoints, "is this safe" |
| `maintainability-review` | PR review, refactoring, "does this look right" |
| `tdd-loop` | writing tests, fixing a bug, coverage questions |
| `debugging` | something is broken, intermittent, or "still broken" |
| `incident-response` | production is down, writing a postmortem |

### Building
| Skill | Fires when |
|---|---|
| `database-design` | schema, queries, indexes, N+1, pagination |
| `frontend-data-layer` | fetching, caching, mutations, loading states |
| `forms-validation` | any form, validation, submit handling |
| `performance` | something is slow, profiling, budgets |
| `dependency-management` | adding, upgrading or auditing a package |
| `i18n` | translations, locale, multilingual UI |

### Compliance & UI
| Skill | Fires when |
|---|---|
| `privacy-consent` | policies, cookie banners, GDPR, sensitive data |
| `a11y-contrast` | accessibility, WCAG, contrast, keyboard nav |
| `design-preferences` | building or restyling any UI |
| `web-standards` | SEO, metadata, Core Web Vitals, SPA routing |

### Design & architecture
| Skill | Fires when |
|---|---|
| `architecture-review` | system design, service boundaries, API contracts, scaling |
| `repo-structure` | new repo, "where does this file go", reorganizing |

### Domains
| Skill | Fires when |
|---|---|
| `data-quality` | pipelines, ETL, schemas, "why don't the numbers match" |
| `ml-systems` | training/serving models, drift, feature pipelines |
| `llmops-eval` | agents, prompts, evals, RAG, token cost |
| `native-code-standards` | C++ and Python — ownership, UB, type safety |
| `desktop-app` | GUI architecture, document lifecycle, frozen builds |
| `systems-programming` | devices, serial/USB, syscalls, DMA, real-time |
| `build-performance` | slow compiles, incremental builds, link time |

### Operations
| Skill | Fires when |
|---|---|
| `git-workflow` | committing, branching, merging, tagging, undoing |
| `ci-cd` | pipelines, branching, staging, "CI keeps failing" |
| `monitoring-alerting` | metrics, traces, SLOs, alert design, drift |

### Setup
| Skill | Fires when |
|---|---|
| `project-bootstrap` | new repo, setting up CLAUDE.md |

Background reading that explains the *why* behind these rules is in [CURRICULUM.md](CURRICULUM.md).

## Sources worth knowing

The domain skills distill rule-shaped sources rather than link lists:

| Source | Feeds |
|---|---|
| [Google, Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml) + [ML Test Score](https://research.google/pubs/the-ml-test-score-a-rubric-for-ml-production-readiness-and-technical-debt-reduction/) | `ml-systems` |
| [C++ Core Guidelines](https://github.com/isocpp/CppCoreGuidelines) | `native-code-standards` |
| [The Twelve-Factor App](https://12factor.net) | `architecture-review` |
| [Pitchfork layout](https://github.com/vector-of-bool/pitchfork), PyPA `src/` layout | `repo-structure` |
| OWASP Top 10:2025, ASVS 5.0 | `security-gate` |

Curated "awesome-*" lists were deliberately not used. They index tools, and a tool list does not convert into a rule you can check.

## The contrast script

`skills/a11y-contrast/scripts/contrast.mjs` computes WCAG ratios and **self-validates before reporting** — white on black must return exactly 21:1, `#767676` on white 4.54:1. If those fail, every other number would be wrong too, so it refuses to run.

```bash
node contrast.mjs --selftest
node contrast.mjs "0 0% 50%" "0 0% 3%"              # hex, rgb, oklch, hsl, shadcn triplets
node contrast.mjs "0 0% 50%" "0 0% 3%" --alpha 0.6  # the opacity case
node contrast.mjs --file src/index.css
```

The `--alpha` flag exists because opacity modifiers like `text-muted-foreground/60` never appear in your CSS variables, so no token-level audit can see them — and they land around 2.5:1 against a 4.5:1 requirement.

## Where this came from

The checklists began as a separate notes repo and were folded in here, then generalized past web-only and stripped of anything project-specific. Items marked 🔎 exist because that exact failure was found in production code, not because they sound sensible. Those are the ones worth not skipping.

## Maintaining it

- After a deploy breaks something a gate did not catch, **add the item.** That is the most valuable line the list will ever get.
- An item unticked for two quarters is noise — do it or delete it.
- A skill nobody triggers is dead weight. Fix the description or remove the skill.
- Keep it small enough to actually revise. A few maintained skills beat twenty stale ones.

## License

Personal use. No warranty — these are opinions that have been expensive to learn.
