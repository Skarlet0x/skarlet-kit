# Curriculum

Reading and courses that map onto the stack this kit covers. Not a link farm — everything here is either free, rule-shaped, or the canonical reference for its area. The skills distill *what to do*; these explain *why*, which is what you need when a rule doesn't fit the situation in front of you.

Ordered by payoff for this stack, not by difficulty.

## Production reliability

| Resource | Why |
|---|---|
| [Google SRE Book](https://sre.google/sre-book/table-of-contents/) + [Workbook](https://sre.google/workbook/table-of-contents/) | Free. The source for SLOs, error budgets, the four golden signals, alerting philosophy, and incident response. Chapters 4 (SLOs) and 6 (monitoring) are the highest-value hours here. Feeds `monitoring-alerting`. |
| [The Twelve-Factor App](https://12factor.net) | An hour to read, and it settles most config, state and deploy arguments permanently. Feeds `architecture-review`. |

## System design and architecture

| Resource | Why |
|---|---|
| *Designing Data-Intensive Applications* — Kleppmann | The one paid book worth it. Replication, partitioning, consistency, and why distributed transactions are a trap. Explains the reasoning behind most of `architecture-review`. |
| [system-design-primer](https://github.com/donnemartin/system-design-primer) | Free, comprehensive, well-maintained. Best single free resource for fundamentals. |
| [awesome-scalability](https://github.com/binhnguyennus/awesome-scalability) | Real companies' write-ups of real scaling problems. Read when you hit a specific wall, not front to back. |

## Web and frontend

| Resource | Why |
|---|---|
| [web.dev Learn](https://web.dev/learn/) | Google's structured courses — Performance, Accessibility, CSS, Privacy. The Performance one directly covers Core Web Vitals in `web-standards`. |
| [WCAG Quick Reference](https://www.w3.org/WAI/WCAG22/quickref/) | The actual standard, filterable by level. Worth reading once properly rather than absorbing second-hand. |
| [roadmap.sh](https://roadmap.sh) — frontend, backend, devops | Gap-finding, not learning. Skim the tree, notice what you can't explain, go read about that. |

## Security

| Resource | Why |
|---|---|
| [OWASP Top 10](https://owasp.org/Top10/) | The canonical vulnerability classes. Short. |
| [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) | A verification checklist with levels, not prose. Use it as a rubric when you need to prove something, not as reading. |
| [OWASP Top 10 for LLM Applications](https://owasp.org/www-project-top-10-for-large-language-model-applications/) | Prompt injection, insecure output handling, excessive agency. Directly relevant given the agent work. |

## Data engineering

| Resource | Why |
|---|---|
| [Data Engineering Zoomcamp](https://github.com/DataTalksClub/data-engineering-zoomcamp) (DataTalks.Club) | Free, project-based: warehousing, orchestration, dbt, batch and streaming. Cohort-based but self-servable any time. |
| [dbt best practices](https://docs.getdbt.com/best-practices) | The staging → intermediate → marts layering in `data-quality` and `repo-structure` comes from here. |

## Machine learning

| Resource | Why |
|---|---|
| [Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml) — Google | 43 numbered rules, free, an afternoon to read. The single highest-value ML engineering document that exists. Directly feeds `ml-systems`. |
| [The ML Test Score](https://research.google/pubs/the-ml-test-score-a-rubric-for-ml-production-readiness-and-technical-debt-reduction/) | 28 specific tests for production readiness. A rubric you can score yourself against. |
| [MLOps Zoomcamp](https://github.com/DataTalksClub/mlops-zoomcamp) | Free. Experiment tracking through deployment and monitoring — MLflow, Docker, Evidently. The monitoring module pairs with `monitoring-alerting`. |

## LLM and agents

| Resource | Why |
|---|---|
| [LLM Zoomcamp](https://github.com/DataTalksClub/llm-zoomcamp) | Free, 10 weeks. RAG, vector search, agents, function calling, **evaluation and monitoring** — the eval half is the part most teams skip and the part that matters. |
| [Anthropic docs](https://docs.claude.com) — tool use, agents, prompt caching | Canonical for the model family in use here. |
| [Awesome-LLMOps](https://github.com/tensorchord/Awesome-LLMOps) | Tooling index. Use it to find a tool, not to learn a practice. |

## C++ and Python

| Resource | Why |
|---|---|
| [C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines) | Stroustrup and Sutter. Read the Resource Management (R) and Interfaces (I) sections first — they carry most of `native-code-standards`. |
| [Effective Modern C++](https://www.oreilly.com/library/view/effective-modern-c/9781491908419/) — Meyers | Paid. Still the clearest explanation of move semantics and smart-pointer ownership. |
| [PyPA Packaging Guide](https://packaging.python.org) | Canonical on `src/` layout, `pyproject.toml`, and distribution. |
| [Python's own docs — Anti-patterns](https://docs.python-guide.org/writing/gotchas/) | Short. Covers the mutable-default and late-binding traps directly. |

## Keeping this honest

Add something here only when you have actually used it and it changed how you work. A reading list nobody reads is the same failure as a checklist nobody ticks — see `maintainability-review` on docs decay.
