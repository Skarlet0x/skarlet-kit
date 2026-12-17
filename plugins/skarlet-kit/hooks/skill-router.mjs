#!/usr/bin/env node
// UserPromptSubmit hook: names the skarlet-kit skills that match the prompt, so the model loads them instead of
// working from memory. A skill only helps if it is read; descriptions alone were not enough to trigger them.
// Reason: never block or fail a prompt; any error ends silently with exit 0.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = 'skarlet-kit';

// Invariant: every directory under skills/ has exactly one entry here (test/skill-router.test.mjs enforces it).
export const ROUTES = {
  'a11y-contrast': /\b(a11y|accessib\w*|wcag|contrast|screen ?reader|aria)\b/i,
  'architecture-review': /\b(architect\w*|system design|service boundar\w*|microservice\w*|monolith|coupling|rfc|design doc|graceful shutdown|sigterm|signal handl\w*|liveness|readiness|startup probe|exit codes?|pid 1|connection pool\w*)\b/i,
  'build-performance': /\b(slow (build|compile)|compile time|cmake|ninja|ccache|sccache|build (is )?slow|tsc .*slow)\b/i,
  'ci-cd': /\b(ci|cd|ci\/cd|pipeline\w*|github actions?|workflows?|ruleset\w*|branch protection|required checks?|status checks?|merge protections?|branch protections?|actionlint|deploy pipeline|staging|docker\w*|podman|containeri[sz]\w*|dev ?containers?|container images?)\b/i,
  'concurrency': /\b(concurren\w*|(read|write|append|exec|spawn|readdir|stat|exists|mkdir|copy|unlink|rename)\w*sync|block(s|ing|ed)? the (event )?loop|stall\w* under load|rate[- ]?limit\w*|too many requests|(http|status|error|returns?|returning|got|gets?)\s+(code\s+)?429|429\s+(errors?|responses?|status)|fan-?out|requests? at once|paralleli[sz]\w*|parallelism|multi-?thread\w*|threading|thread[- ]?(pool|safe\w*|local)|(main|ui|background|worker) threads?|worker_threads|web workers?|race conditions?|data races?|racy|deadlock\w*|livelock\w*|mutex\w*|semaphores?|spinlock\w*|atomics|memory[_ ]order\w*|async\/await|async (fn|def|functions?)|(async|asynchronous|non-?blocking|overlapped)\s+((file|disk|network|socket)\s+)?(i\/o|io|reads?|writes?|sockets?)|(reads?|writes?|i\/o) async|io_uring|epoll|kqueue|iocp|asyncio|event loop|unawaited|floating promises?|unhandled (promise )?rejections?|promise\.(all|allsettled|race|any)|gil|free-?threaded|multiprocessing|process ?pool\w*|coroutines?|goroutines?|dispatchers\.(io|default|main)|tokio|rayon|par_iter|openmp|brokenprocesspool|freeze_support|spawn_blocking|structured concurrency|cancell?ation (token|safe\w*)|abortcontroller|abortsignal|backpressure|bounded queues?|lost updates?)\b/i,
  'data-quality': /\b(etl|elt|data pipeline\w*|warehouse|dbt|notebook\w*|data quality|reconcil\w*|numbers? (don'?t|do not) match|row counts?|re-?run\w* (it |this |the \w+ )?from (git|scratch|a clean checkout)|reproducib\w* (numbers?|results?|analys[ie]s|reports?|benchmarks?)|(numbers?|results?|analys[ie]s|reports?|benchmarks?) (are |is |stay )?reproducib\w*|(re-?run|reproduce) the (analysis|numbers|report|results|benchmarks?)|published (numbers|results|figures|benchmarks?))\b/i,
  'database-design': /\b(n\+1|orm|query logs?|(hundreds|thousands|dozens|too many|\d+) (of )?queries|select_related|prefetch_related|selectinload|joinedload|eager[- ]?load\w*|lazy[- ]?load\w*|schema|migration\w*|index(es|ing)?|postgres\w*|supabase|sql|query plan|foreign key|table design)\b/i,
  'debugging': /\b(bug|broken|fails?|failing|failed|error|crash\w*|flaky|intermittent\w*|regression|still broken|doesn'?t work|not working|root cause)\b/i,
  'dependency-management': /\b(dependenc\w*|dependabot|renovate|npm (install|update|audit)|pip install|package\.json|lockfile|upgrade|bump|outdated|cargo add)\b/i,
  'design-preferences': /\b(palette|typography|colou?rs?|styling|restyle|theme|look and feel|ui design|visual design)\b/i,
  'desktop-app': /\b(desktop app\w*|qt|pyside|pyqt|tkinter|winforms|wpf|electron|tauri)\b/i,
  'forms-validation': /\b(forms?|validation|input field\w*|submit button|zod|yup)\b/i,
  'frontend-data-layer': /\b(react query|tanstack|swr|optimistic update\w*|cache invalidation|data fetching|useQuery|mutation\w*)\b/i,
  'git-workflow': /\b(git|commit\w*|branch\w*|rebase|merge conflict\w*|cherry-pick|tag(ging)? (a )?release|pull request|pr|push)\b/i,
  'i18n': /\b(i18n|l10n|locali[sz]\w*|internationali[sz]\w*|translat\w*|multilingual|plurali[sz]\w*)\b/i,
  'incident-response': /\b(incident|outage|prod(uction)? (is )?down|degraded|post-?mortem|on-?call|users? report\w*)\b/i,
  'llmops-eval': /\b(llm|prompt\w*|agent\w*|evals?|claude|openai|rag|tool use|token cost|model output)\b/i,
  'maintainability-review': /\b(review|refactor\w*|clean ?up|code quality|dead code|maintainab\w*|tech debt|best (coding )?practices|readab\w*|senior[- ]ready|senior level|error handling|exception handling|result types?|newtypes?|branded types?|sum types?|exhaustive (match\w*|switch\w*|check\w*)|type safety|strict types|floating[- ]point|integer overflow|bigint|rounding|atomic (write|save|rename)|line endings|crlf)\b/i,
  'ml-systems': /\b(ml|machine learning|model training|train(ing)? a model|features? store|inference|serving|drift|classifier|embedding\w*)\b/i,
  'monitoring-alerting': /\b(monitor\w*|alert\w*|observab\w*|dashboard\w*|slos?|slis?|error budgets?|metrics?|logging|tracing|watcher|wächter)\b/i,
  'native-code-standards': /\b(c\+\+|cpp|python|\.py\b|raii|pybind|type hints?)\b/i,
  'performance': /\b(slow(er|est|ness|s)?|speed (it |this )?up|faster|make it fast|takes (minutes|hours|forever)|scales? to|scalab\w*|iterrows|latency|performance|profil(er|ers|ing|ed)|profile (it|this|the code)|flame ?graphs?|optimi[sz]\w*|p95|p99|throughput|memory leak|garbage collect\w*|out of memory|oom\w*|heap|cach(e|es|ed|ing)|pre-?fetch\w*|pre-?load\w*(?! script)|stale-while-revalidate|read-?ahead|cython|numba|mypyc|pybind11|nanobind|pyo3|maturin|web ?assembly|wasm|napi(-rs)?|node-api|simd|vectori[sz]\w*|ndk|jni|baseline profiles?|quadratic|o\(n\^?2|big[- ]?o|time complexity|algorithmic complexity|data structures?)\b/i,
  'post-deploy-verify': /\b(just (deployed|shipped|released)|after (the )?deploy\w*|post-?deploy|smoke test\w*|is it live)\b/i,
  'privacy-consent': /\b(privacy|gdpr|dsgvo|consent|cookie\w*|personal data|pii|datenschutz|impressum|terms of service)\b/i,
  'project-bootstrap': /\b(new (repo|project)|bootstrap|scaffold\w*|set ?up (a |the )?repo|claude\.md|gitignore)\b/i,
  'repo-structure': /\b(repo(sitory)? (structure|layout)|folder structure|directory layout|project layout|monorepo)\b/i,
  'security-gate': /\b(security|secrets?|credential\w*|token\w*|auth\w*|endpoints?|uploads?|user input|input validation|sign(ed)?[- ]?in|log(ged)?[- ]?in|passwords?|cors|sanitiz\w*|vulnerab\w*|injection|xss|csrf|ssrf|rls|permission\w*)\b/i,
  'ship-gate': /\b(ship|release|deploy\w*|publish|go live|cut a version|merge to main|production)\b/i,
  'systems-programming': /\b(serial|usb|syscall\w*|driver\w*|mmio|memory-mapped|real-?time|low-?latency|embedded|firmware)\b/i,
  'testing': /\b(tests?|testing|tdd|unit tests?|test coverage|regression tests?|snapshot\w*|fixture\w*|e2e|end-to-end|playwright|cypress|flaky|golden (files?|tests?)|approval tests?|property-based|fuzz(ing|ers?)?|mutation test\w*|mutants?|mocks?|mocking|test doubles?)\b/i,
  'web-standards': /\b(seo|metadata|core web vitals|lcp|cls|bundle size|sitemap|robots\.txt|open ?graph|nextjs|next\.js)\b/i,
};

// Reason: more than this many names in one reminder reads as noise and gets ignored.
const MAX_SKILLS = 4;

export function matchSkills(prompt) {
  if (typeof prompt !== 'string' || prompt.trim().length < 8) return [];
  const hits = [];
  for (const [skill, re] of Object.entries(ROUTES)) {
    const m = prompt.match(re);
    if (m) hits.push({ skill, index: m.index ?? 0 });
  }
  // Boundary: earliest mention first, as a cheap proxy for what the prompt is mainly about.
  return hits.sort((a, b) => a.index - b.index).slice(0, MAX_SKILLS).map((h) => h.skill);
}

export function reminder(skills) {
  if (skills.length === 0) return '';
  const names = skills.map((s) => `${PLUGIN}:${s}`).join(', ');
  return [
    `skarlet-kit standards that match this request: ${names}.`,
    'Before planning or changing anything, load each one that actually applies with the Skill tool and follow it;',
    'skip a match only if it is clearly unrelated. In the handoff, say which skarlet-kit skills you applied.',
  ].join(' ');
}

function main() {
  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    return;
  }
  let prompt = '';
  try {
    prompt = JSON.parse(input).prompt ?? '';
  } catch {
    return;
  }
  const text = reminder(matchSkills(prompt));
  if (!text) return;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } }),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch {
    // Reason: a broken router must never block the user's prompt.
  }
  process.exit(0);
}
