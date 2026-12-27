# Sources

What the skills were distilled from. Each book below was read in full for the kit and turned into rules, Detect rows and playbooks. In the skill files a citation reads as the short key plus a chapter (`Huyen ch4`) or pattern number (`Lakshmanan P13`). Text marked *(derived)* in a skill is the kit's own inference, not a source claim.

To add a source, cite it in the skill that uses it and add a row here.

## Books

### LLMs, agents and AI engineering

| Key | Book | Cited in |
|---|---|---|
| Huyen | Chip Huyen, *AI Engineering* (O'Reilly, 2025) | `llmops-eval`, `security-gate`, `monitoring-alerting`, `performance`, `ci-cd`, `incident-response` |
| B&Z, Berryman | John Berryman and Albert Ziegler, *Prompt Engineering for LLMs* (O'Reilly, 2024) | `llmops-eval` |
| S&H | Shreya Shankar and Hamel Husain, *Evals for AI Engineers* | `llmops-eval`, `security-gate` |
| Lakshmanan, L&H | Valliappa Lakshmanan and Hannes Hapke, *Generative AI Design Patterns* | `llmops-eval`, `security-gate` |
| Pai | Suhas Pai, *Designing Large Language Model Applications* (O'Reilly, 2025) | `llmops-eval`, `security-gate`, `i18n` |
| Albada | Michael Albada, *Building Applications with AI Agents* | `llmops-eval`, `security-gate`, `dependency-management` |
| LangChain | Mayo Oshin and Nuno Campos, *Learning LangChain* | `llmops-eval` |
| HORP | Ofer Mendelevitch and Forrest Bao, *Hands-On RAG for Production* | `llmops-eval`, `security-gate` |
| AGR, GraphRAG | Julien Alcaraz, *Agentic GraphRAG* | `llmops-eval`, `database-design` |
| Aryan | Abi Aryan, *LLMOps* (O'Reilly, 2025) | `llmops-eval`, `security-gate`, `monitoring-alerting`, `ci-cd` |
| Nika | Marily Nika, *Building AI-Powered Products* (O'Reilly, 2025) | `llmops-eval` |
| Wilson | Steve Wilson, *The Developer's Playbook for Large Language Model Security* (O'Reilly, 2024) | `security-gate`, `llmops-eval`, `dependency-management`, `data-quality` |
| Fregly | Chris Fregly, *AI Systems Performance Engineering* | `performance`, `llmops-eval`, `monitoring-alerting` |
| Alammar | Jay Alammar and Maarten Grootendorst, *Hands-On Large Language Models* (O'Reilly, 2024) | `llmops-eval`, `ml-systems` |
| Sanseviero | Omar Sanseviero, Pedro Cuenca, Apolinário Passos and Jonathan Whitaker, *Hands-On Generative AI with Transformers and Diffusion Models* | `llmops-eval`, `ml-systems`, `security-gate` |
| | David Foster, *Generative Deep Learning* (1st ed., 2019) | read; nothing cited in the skills |

### Machine learning, statistics and NLP

| Key | Book | Cited in |
|---|---|---|
| Géron | Aurélien Géron, *Hands-On Machine Learning with Scikit-Learn, Keras and TensorFlow* (2nd ed.) | `ml-systems` |
| Ameisen | Emmanuel Ameisen, *Building Machine Learning Powered Applications* | `ml-systems`, `data-quality` |
| Bruce, PS | Peter Bruce, Andrew Bruce and Peter Gedeck, *Practical Statistics for Data Scientists* | `ml-systems`, `data-quality`, `performance`, `monitoring-alerting`, `llmops-eval`, `database-design` |
| J&M, Jurafsky | Dan Jurafsky and James H. Martin, *Speech and Language Processing* (3rd ed. draft, January 2025) | `i18n`, `llmops-eval`, `ml-systems`, `database-design` |
| Vajjala | Sowmya Vajjala, Bodhisattwa Majumder, Anuj Gupta and Harshit Surana, *Practical Natural Language Processing* | `i18n`, `llmops-eval`, `ml-systems`, `database-design` |

### Data

| Key | Book | Cited in |
|---|---|---|
| DDIA, Kleppmann | Martin Kleppmann and Chris Riccomini, *Designing Data-Intensive Applications* (2nd ed.) | `database-design`, `architecture-review`, `data-quality`, `frontend-data-layer`, `performance`, `ci-cd`, `security-gate`, `concurrency` |
| Barrasa | Jesús Barrasa and Jim Webber, *Building Knowledge Graphs* (O'Reilly) | `database-design`, `data-quality`, `llmops-eval` |
| Alexopoulos | Panos Alexopoulos, *Semantic Modeling for Data* (O'Reilly, 2020) | `database-design`, `data-quality`, `i18n` |
| Wilke | Claus O. Wilke, *Fundamentals of Data Visualization* | `design-preferences`, `a11y-contrast`, `monitoring-alerting`, `performance`, `llmops-eval` |

### Software engineering and operations

| Key | Book | Cited in |
|---|---|---|
| R&F | Mark Richards and Neal Ford, *Fundamentals of Software Architecture* (2nd ed.) | `architecture-review`, `maintainability-review` |
| Ford | Neal Ford, Mark Richards, Pramod Sadalage and Zhamak Dehghani, *Software Architecture: The Hard Parts* | `architecture-review`, `database-design`, `frontend-data-layer`, `maintainability-review` |
| Ousterhout | John Ousterhout, *A Philosophy of Software Design* | `maintainability-review`, `architecture-review` |
| Reilly | Tanya Reilly, *The Staff Engineer's Path* | `architecture-review`, `maintainability-review`, `ci-cd`, `data-quality` |
| Anaya | Mariano Anaya, *Clean Code in Python* (2nd ed., Packt, 2020) | `maintainability-review`, `native-code-standards`, `performance`, `testing` |
| Contieri | Maximiliano Contieri, *Clean Code Cookbook* (O'Reilly, 2023) | `maintainability-review`, `architecture-review`, `security-gate`, `performance`, `concurrency`, `testing` |
| Osmani | Addy Osmani, *Beyond Vibe Coding* (O'Reilly, 2025) | `maintainability-review`, `performance`, `concurrency`, `testing` |
| Gorelick | Micha Gorelick and Ian Ozsvald, *High Performance Python* (2nd ed., O'Reilly, 2020; Python 3.7 era, checked against current docs; ch4 and ch11 sizes measured again on 3.14) | `performance`, `concurrency`, `maintainability-review` |
| | Imran Ahmad, *40 Algorithms Every Programmer Should Know* | read; not cited, because its complexity tables and listings contain errors |
| Majors | Charity Majors, Liz Fong-Jones and George Miranda, *Observability Engineering* | `monitoring-alerting`, `incident-response`, `ci-cd`, `llmops-eval` |

## Standards, guides and docs

| Source | Cited in |
|---|---|
| OWASP Top 10 (2025), OWASP ASVS, NIST SP 800-63B-4 | `security-gate` |
| [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/) | `security-gate` |
| WCAG | `a11y-contrast`, `ship-gate` |
| Core Web Vitals (web.dev) | `web-standards`, `performance`, `post-deploy-verify` |
| [Google SRE Book](https://sre.google/sre-book/table-of-contents/) and [Workbook](https://sre.google/workbook/table-of-contents/): SLOs, alerting on SLOs, postmortem culture | `monitoring-alerting`, `incident-response`, `ci-cd` |
| OpenTelemetry | `monitoring-alerting` |
| DORA metrics; Martin Fowler on blue-green, canary, feature toggles and parallel change | `ci-cd` |
| [The Twelve-Factor App](https://12factor.net) | `ci-cd` |
| [dbt best practices](https://docs.getdbt.com/best-practices/how-we-structure/1-guide-overview) | `data-quality`, `repo-structure` |
| [C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines) | `native-code-standards` |
| [Pitchfork layout](https://github.com/vector-of-bool/pitchfork), Diátaxis, Keep a Changelog | `repo-structure`, `project-bootstrap` |
| PEP 257, Google Python style guide, Rust API guidelines | `maintainability-review` |
| [Ink & Switch, Local-first software](https://www.inkandswitch.com/essay/local-first/); TanStack Query docs on optimistic updates | `frontend-data-layer` |
| GDPR | `privacy-consent`, `security-gate`, `ship-gate`, `architecture-review`, `project-bootstrap` |
| Playwright docs (best practices, trace viewer, aria snapshots, clock, API mocking, authentication, sharding, test agents, Electron); eslint-plugin-playwright; Electron "Automated testing"; Tauri v2 WebDriver; pytest-qt; Ionic E2E; trycmd/snapbox, cram, insta, syrupy, ApprovalTests; dbt unit tests; vcrpy; Pact; Testcontainers; Hypothesis, fast-check, proptest; libFuzzer, Rust Fuzz Book, Atheris, Jazzer.js 4.0 release notes; cargo-mutants, StrykerJS, mutmut; ThreadSanitizer, loom, shuttle; Claude Code best practices | `testing` |
| Google Testing Blog: "Just say no to more end-to-end tests" (2015); Micco, "Flaky tests at Google" (2016); Listfield, "Where do our flaky tests come from?" (2017) | `testing` (limits of E2E by default) |
| Python free-threading HOWTO, `asyncio`, `multiprocessing`, `concurrent.futures` docs; Node.js `worker_threads` and Globals docs; MDN `AbortSignal`; *The Rust Programming Language* ch16, the Rustonomicon (races), Rust 2024 Edition Guide; tokio docs; kotlinx.coroutines guide; Clang ThreadSanitizer and Thread Safety Analysis; SEI CERT C SIG rules | `concurrency` |
| Linux man-pages (epoll, epoll_ctl, open, io_uring, posix_fadvise); Microsoft I/O Completion Ports and asynchronous I/O docs; Node.js `UV_THREADPOOL_SIZE`; `tokio::fs`; Python asyncio Event Loop and Platform Support | `concurrency` → `async-and-cancellation.md` |
| RFC 5861; [AWS Builders' Library, Caching challenges and strategies](https://aws.amazon.com/builders-library/caching-challenges-and-strategies/); [Google SRE Book, Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/); Caffeine wiki "Refresh"; MDN on `rel=preload`, `rel=prefetch`, Speculation Rules and `Save-Data` | `performance` → `performance-techniques.md` (preemptive caching) |
| Cython, Numba, mypyc, PyO3, nanobind, pybind11, cibuildwheel docs; PEP 803; Node-API, npm `install-scripts`, MDN WebAssembly, Electron and Tauri docs; Cargo profiles, rustc book, [The Rust Performance Book](https://nnethercote.github.io/perf-book/); GCC, LLVM, MSVC and CMake option references; Android JNI tips, 16 KB page sizes, Baseline Profiles, Macrobenchmark, R8; Capacitor `Bridge.java` (checked December 2026) | `performance` → `compiled-hot-paths.md` |
| [GitHub Actions security hardening](https://docs.github.com/en/actions/security-for-github-actions), rulesets and required status checks docs and REST API; [claude-code-action](https://github.com/anthropics/claude-code-action); Claude Code docs on code review, headless mode and settings | `ci-cd` → `pr-loop.md`, `templates/` |
| [Cloud Run, maximum instances](https://docs.cloud.google.com/run/docs/configuring/max-instances-limits) (cost cap, overshoot); the rest of the file is *(derived)* from the kit's other references | `architecture-review` → `production-setup.md` |
| Docker docs (building best practices, multi-stage, cache, secrets, build checks, Compose startup order, port publishing, resource constraints, Engine security, Desktop on WSL, Desktop license); Postgres Official Image page; uv Docker guide; docker-node best practices; Claude Code docs on development containers | `ci-cd` → `containers.md` |
| PyInstaller "Common Issues and Pitfalls"; threadpoolctl README; scikit-learn "Parallelism"; OpenMP 5.2; POSIX robust mutexes; Rust `std::process`; Node.js `child_process` and `cluster`; Android DataStore, Room and `TransactionTooLargeException`; Oracle virtual threads and `ForkJoinPool` | `concurrency` → `per-language.md` |
| Kubernetes probe and Pod Lifecycle docs; Docker `stop` and `--init`; systemd.service; Node.js `process` and `http.Server`; `tokio-util`; OpenTelemetry SDK specification (shutdown, flush) | `architecture-review` → `process-lifecycle.md` |
| PEPs 649, 654, 678, 686, 695, 742, 758, 765; NumPy NEP 50; Rust 1.81 release notes; C23 `<stdckdint.h>` and `[[nodiscard]]`; typescript-eslint rule pages; mypy configuration docs; TSConfig reference | `maintainability-review` → `error-handling.md`, `type-driven-design.md`, `language-traps.md` |
| Python `gc` module docs and What's New in Python 3.14; Node.js CLI docs and "Understanding and tuning memory"; MDN `using`; TypeScript 5.2 release notes; glibc Memory Allocation Tunables; Clang AddressSanitizer docs; SEI CERT C (MEM rules); *The Rust Programming Language* ch15 and `std::mem::forget` | `performance` → `references/memory-and-gc.md` |
| Claude Code hooks reference and plugins reference (`userConfig`); `claude plugin eval` help; ruff and oxlint rule pages; pandas user guide ("Scaling to large datasets", "Enhancing performance") and 3.0 release notes; NumPy `vectorize`, ufunc `out=` and the 2.0 migration guide; Python `functools`, `itertools`, logging HOWTO and the programming FAQ on caching method calls; httpx and aiohttp client docs; Django, SQLAlchemy and Prisma relation-loading docs; psycopg 3 docs; cppreference (`std::endl`, `vector::reserve`); C++ Core Guidelines F.16 | `hooks/code-guide.mjs` and the rules it cites in `performance`, `concurrency`, `database-design`, `testing` |
| Platform documentation, store rules, EU law texts and engineering reports, read on 2026-12-27 and listed at the end of each file | `app-types` |

## Research

| Source | Used for |
|---|---|
| arXiv 2609.09242: effect of code comments on LLM code generation (+17.2% pass@1 for comments from passing solutions, −20.8% for mismatched ones) | comment policy, `maintainability-review` → `references/comments.md` |
| FSE 2026: commented-out defective code and AI coding assistants; ICPC 2026: interface comments and automated bug fixing | same |
| Google, November 2026: agent sessions chasing stale `TODO`/`FIXME` references | same |
| arXiv 2602.07900 (agent-written tests on SWE-bench Verified); 2410.21136 (LLM oracles encode actual behaviour); 2602.00409 (mocking in agent commits); 2510.20270 (ImpossibleBench); 2603.17973 (TDAD); 2510.18270 (regression tests for issue resolution); 2510.09907 and Anthropic "Property-based testing with Claude"; 2501.12862 (Meta ACH, mutation-guided test generation); 2412.14137 (generators that keep only passing tests); 2604.01518 (weak spots in benchmark test suites) | `testing` |
| Yandrapally and Mesbah, "Mutation Analysis for Assessing End-to-End Web Tests" (ICSME 2021); Yuan et al., "Simple Testing Can Prevent Most Critical Failures" (OSDI 2014) | `testing` (journeys that can fail, failing dependencies) |
| Anthropic engineering, "Effective harnesses for long-running agents" and "Harness design for long-running apps"; Böckeler, "TDD inside the agent loop" (martinfowler.com); Beck, "Canon TDD"; Willison, "Agentic manual testing" | `testing` (E2E by default, agent verification) |
| Lance Martin, "Unhobbling agent harnesses" (claude.dev, 8 December 2026) | prompt style of all skills, agents and hook messages (D10) |
| [ponytail](https://github.com/DietrichGebert/ponytail) (skill and agentic benchmark, October 2026); [mattpocock/skills](https://github.com/mattpocock/skills) (`code-review`: specification and standards reviewed separately) | working agreement, `code-reviewer` (D19) |
| Anthropic, ["How the Claude Code team does code review"](https://claude.dev/blog/solving-code-review-at-anthropic/) (15 October 2026); Santana, ["No proof, no bug"](https://dev.to/oscar_alejandrosantanal/no-proof-no-bug-making-an-ai-code-reviewer-prove-each-defect-with-a-failing-test-1k64) (21 November 2026) | re-review of fixes only, findings with a failing input, self-check first (D19) |
| Syntax 1064, ["Poteto's secret to quality AI Code"](https://www.youtube.com/watch?v=oUxt3qG3QvE), interview with Lauren Tan (16 December 2026) | repeated mistakes become checks, boundaries in paths, excuse comments (D20) |
| arXiv 2602.11988 (context files: no general gain in success, over 20% more cost); 2611.01181 (agents rarely foresee their own defects; abstract only) | keeping the always-loaded text small, independent review (D19) |
| Anthropic, ["The new rules of context engineering for Claude 5 generation models"](https://claude.dev/blog/the-new-rules-of-context-engineering-for-claude-5-generation-models/) (24 July 2026); the prompt-audit guide in Claude Code's `claude-api` skill | shorter descriptions, quieter router, testing each change (D15) |
| Sadowski et al., "Tricorder: Building a Program Analysis Ecosystem" (ICSE 2015): checks kept only below 10% effective false positives; arXiv 2508.14419: static-analysis feedback in the loop improves LLM-written code | `code-guide` design and its false-alarm scan (D14) |
| GitHub Docs: "Triggering a workflow" (what `GITHUB_TOKEN` events start), "Events that trigger workflows" (`workflow_run`), "Managing deploy keys"; Semgrep CLI reference (`--baseline-commit`, `--metrics`); zizmor documentation | the automatic fixer and the security job in `ci-cd` templates (D23) |
| OWASP Web Security Testing Guide, API Security Top 10; Hypothesis and fast-check documentation on stateful and model-based testing | `testing` → `deep-checks.md`, `security-gate` → `code-traps.md` (D22, D24) |
