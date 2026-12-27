#!/usr/bin/env node
// UserPromptSubmit hook: names the skarlet-kit skills that match the prompt, so the model loads them instead of
// working from memory. A skill only helps if it is read; descriptions alone were not enough to trigger them.
// Reason: never block or fail a prompt; any error ends silently with exit 0.

import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/state.mjs';

const PLUGIN = 'skarlet-kit';

// Invariant: every directory under skills/ has exactly one entry here (test/skill-router.test.mjs enforces it).
export const ROUTES = {
  'a11y-contrast': /\b(a11y|accessib\w*|wcag|contrast|screen ?reader|aria)\b/i,
  'app-types': /\b(cheat-?sheets?|(app|launch|production|web ?site|shop) check-?lists?|saas|online shop|web ?shop|e-?commerce|market ?place|(booking|reservation) (app|site|system|platform)|landing page|browser extension|chrome extension|admin panel|back ?office|chat app|white ?board app|(write|traffic|load) (spikes?|peaks?|bursts?)|(spikes?|peaks?) (of|in) (traffic|writes?|load|requests)|slow (reads?|writes?)|flash sales?|over-?s(old|ell\w*)|(small|mobile|browser|web|multiplayer) game)\b/i,
  'architecture-review': /\b(architect\w*|system design|service boundar\w*|microservice\w*|monolith|coupling|rfc|design doc|graceful shutdown|sigterm|signal handl\w*|liveness|readiness|startup probe|exit codes?|pid 1|connection pool\w*|load balanc\w*|auto-?scal\w*|scal(e|ing) (up|out|to|the)|hosting|host (it|this|the \w+)|cloud (setup|infra\w*|provider|run|architecture)|(aws|gcp|azure|hetzner|cdn)|spending cap|go(ing)? live|make it live|infrastructure)\b/i,
  'build-performance': /\b(slow (build|compile)|compile time|cmake|ninja|ccache|sccache|build (is )?slow|tsc .*slow)\b/i,
  'ci-cd': /\b(ci|cd|ci\/cd|pipeline\w*|github actions?|workflows?|ruleset\w*|branch protection|required checks?|status checks?|merge protections?|branch protections?|actionlint|deploy pipeline|staging|roll-?outs?|canary|blue-?green|merge gate|green (gates?|checks?)|(review|fix)[ -](and[ -])?(fix|push|merge) loop|docker\w*|podman|containeri[sz]\w*|dev ?containers?|container images?)\b/i,
  'concurrency': /\b(concurren\w*|(read|write|append|exec|spawn|readdir|stat|exists|mkdir|copy|unlink|rename)\w*sync|block(s|ing|ed)? the (event )?loop|stall\w* under load|rate[- ]?limit\w*|too many requests|(http|status|error|returns?|returning|got|gets?)\s+(code\s+)?429|429\s+(errors?|responses?|status)|fan-?out|requests? at once|paralleli[sz]\w*|parallelism|multi-?thread\w*|threading|thread[- ]?(pool|safe\w*|local)|(main|ui|background|worker) threads?|worker_threads|web workers?|race conditions?|data races?|racy|deadlock\w*|livelock\w*|mutex\w*|semaphores?|spinlock\w*|atomics|memory[_ ]order\w*|async\/await|async (fn|def|functions?)|(async|asynchronous|non-?blocking|overlapped)\s+((file|disk|network|socket)\s+)?(i\/o|io|reads?|writes?|sockets?)|(reads?|writes?|i\/o) async|io_uring|epoll|kqueue|iocp|asyncio|event loop|unawaited|floating promises?|unhandled (promise )?rejections?|promise\.(all|allsettled|race|any)|gil|free-?threaded|multiprocessing|process ?pool\w*|coroutines?|goroutines?|dispatchers\.(io|default|main)|tokio|rayon|par_iter|openmp|brokenprocesspool|freeze_support|spawn_blocking|structured concurrency|cancell?ation (token|safe\w*)|abortcontroller|abortsignal|backpressure|bounded queues?|lost updates?|async(hronous)?)\b/i,
  'data-quality': /\b(etl|elt|data pipeline\w*|warehouse|dbt|notebook\w*|data quality|reconcil\w*|numbers? (don'?t|do not) match|row counts?|re-?run\w* (it |this |the \w+ )?from (git|scratch|a clean checkout)|reproducib\w* (numbers?|results?|analys[ie]s|reports?|benchmarks?)|(numbers?|results?|analys[ie]s|reports?|benchmarks?) (are |is |stay )?reproducib\w*|(re-?run|reproduce) the (analysis|numbers|report|results|benchmarks?)|published (numbers|results|figures|benchmarks?))\b/i,
  'database-design': /\b(n\+1|orm|query logs?|(hundreds|thousands|dozens|too many|\d+) (of )?queries|select_related|prefetch_related|selectinload|joinedload|eager[- ]?load\w*|lazy[- ]?load\w*|schema|migration\w*|index(es|ing)?|postgres\w*|supabase|sql|query plan|foreign key|table design|data model\w*|ledger|payments?|refund\w*|invoic\w*|(prepaid|account|user|credit|wallet) balances?|double[- ]book\w*)\b/i,
  'debugging': /\b(bug|broken|fails?|failing|failed|error|crash\w*|flaky|intermittent\w*|regression|still broken|doesn'?t work|not working|root cause|hangs?|hung|freez(e|es|ing)|frozen|stuck|never (finish(es)?|returns?|ends?)|false pass(es)?|what('s| is| went) wrong|can(no|')t (scroll|click|type|open))\b/i,
  'dependency-management': /\b(dependenc\w*|dependabot|renovate|npm (install|update|audit)|pip install|package\.json|lockfile|upgrade|bump|outdated|cargo add)\b/i,
  'design-preferences': /\b(palette|typography|colou?rs?|styling|restyle|theme|look and feel|ui design|visual design|animat\w*|fad(e|es|ing) (in|out)|shadows?)\b/i,
  'desktop-app': /\b(desktop app\w*|qt|pyside|pyqt|tkinter|winforms|wpf|electron|tauri|tray|taskbar|always on top|on top of all|msix|msi|installer)\b/i,
  'forms-validation': /\b(forms?|validation|input field\w*|submit button|zod|yup)\b/i,
  'frontend-data-layer': /\b(react query|tanstack|swr|optimistic update\w*|cache invalidation|data fetching|useQuery|mutation\w*)\b/i,
  'git-workflow': /\b(git|commit\w*|branch\w*|rebase|merge conflict\w*|cherry-pick|tag(ging)? (a )?release|pull request|pr|push(?!-to))\b/i,
  'i18n': /\b(i18n|l10n|locali[sz]\w*|internationali[sz]\w*|translat\w*|multilingual|plurali[sz]\w*)\b/i,
  'incident-response': /\b(incident|outage|prod(uction)? (is )?down|degraded|post-?mortem|on-?call|users? report\w*)\b/i,
  'llmops-eval': /\b(llms?|system prompts?|prompt (engineering|templates?|versions?|injection|caching)|(the|my|our|this|these|a) prompts?|prompts? (that|for)|(ai|llm|coding|autonomous) agents?|agents? (loops?|design|tools?|evals?)|agentic|multi-?agent|evals?|openai|anthropic|claude (api|sdk|opus|sonnet|haiku)|rag|retrieval[- ]augmented|tool (use|calling|calls?)|token cost|model output)\b/i,
  'maintainability-review': /\b(review|refactor\w*|clean ?up|code quality|dead code|maintainab\w*|tech debt|best (coding )?practices|readab\w*|senior[- ]ready|senior level|error handling|exception handling|result types?|newtypes?|branded types?|sum types?|exhaustive (match\w*|switch\w*|check\w*)|type safety|strict types|floating[- ]point|integer overflow|bigint|rounding|atomic (write|save|rename)|line endings|crlf)\b/i,
  'ml-systems': /\b(ml|machine learning|model training|train(ing)? a model|features? store|inference|serving|drift|classifier|embedding\w*|lora|fine-?tun\w*|reinforcement learning|wake[- ]?words?|trainer|training (data|set|samples?)|speech recognition|voice recognition)\b/i,
  'monitoring-alerting': /\b(monitor\w*|alert\w*|observab\w*|dashboard\w*|slos?|slis?|error budgets?|metrics?|logging|tracing|watcher|wächter)\b/i,
  'native-code-standards': /\b(c\+\+|cpp|python|\.py\b|raii|pybind|type hints?)\b/i,
  'performance': /\b(slow(er|est|ness|s)?|speed (it |this )?up|faster|make it fast|takes (minutes|hours|forever)|scales? to|scalab\w*|iterrows|latency|performance|profil(er|ers|ing|ed)|profile (it|this|the code)|flame ?graphs?|optimi[sz]\w*|p95|p99|throughput|memory leak|garbage collect\w*|out of memory|oom\w*|(memory|ram)[- ](usage|use|footprint|efficien\w*|hungry)|(less|too much|save|reduce) (memory|ram)|heap|cach(e|es|ed|ing)|pre-?fetch\w*|pre-?load\w*(?! script)|stale-while-revalidate|read-?ahead|cython|numba|mypyc|pybind11|nanobind|pyo3|maturin|web ?assembly|wasm|napi(-rs)?|node-api|simd|vectori[sz]\w*|ndk|jni|baseline profiles?|quadratic|o\(n\^?2|big[- ]?o|time complexity|algorithmic complexity|data structures?|slow-?downs?|speed fix(es)?|takes? (so |too |this )?long)\b/i,
  'post-deploy-verify': /\b(just (deployed|shipped|released)|after (the )?deploy\w*|post-?deploy|smoke test\w*|is it live)\b/i,
  'privacy-consent': /\b(privacy|gdpr|dsgvo|consent|cookie\w*|personal data|pii|datenschutz|impressum|terms of service)\b/i,
  'project-bootstrap': /\b(new (repo|project)|bootstrap|scaffold\w*|set ?up (a |the )?repo|claude\.md|gitignore)\b/i,
  'repo-structure': /\b(repo(sitory)? (structure|layout)|folder structure|directory layout|project layout|monorepo)\b/i,
  'security-gate': /\b(security|secrets?|credential\w*|token\w*|auth\w*|endpoints?|uploads?|user input|input validation|sign(ed)?[- ]?in|log(ged)?[- ]?in|passwords?|cors|sanitiz\w*|vulnerab\w*|injection|xss|csrf|ssrf|rls|permission\w*|access codes?|full access|all access|hash(ed|ing)?|encrypt\w*|plain ?text|(both|also|still) (get )?accepted|need(s)? (an? )?approval)\b/i,
  'ship-gate': /\b(ship|release|deploy\w*|publish|go live|cut a version|merge to main|production)\b/i,
  'systems-programming': /\b(serial|usb|syscall\w*|driver\w*|mmio|memory-mapped|real-?time|low-?latency|embedded|firmware)\b/i,
  'testing': /\b(tests?|testing|tdd|unit tests?|test coverage|regression tests?|snapshot\w*|fixture\w*|e2e|end-to-end|playwright|cypress|flaky|golden (files?|tests?)|approval tests?|property-based|fuzz(ing|ers?)?|mutation test\w*|mutants?|mocks?|mocking|test doubles?)\b/i,
  'web-standards': /\b(seo|metadata|core web vitals|lcp|cls|bundle size|sitemap|robots\.txt|open ?graph|nextjs|next\.js)\b/i,
};

// Reason: each named skill costs about 2,000 tokens to load, and a long list gets loaded whole or ignored whole.
const MAX_SKILLS = 2;

// The hook also fires for task notifications, messages from other sessions and interruptions, and the input has no
// field that says so; their text starts with a tag or a fixed marker.
const NOT_TYPED = /^\s*(?:\[(?:Request interrupted|SYSTEM NOTIFICATION)|<(?:task-notification|agent-message|system-reminder|local-command|command-name|bash-|ci-monitor-event|side-sessions-event))/;

// Reason: words in a pasted log, review or code block describe that material, not what the user asks for.
function typedText(prompt) {
  if (NOT_TYPED.test(prompt)) return '';
  return prompt
    .replace(/<(pasted_content|system-reminder|task-notification|agent-message)\b[^>]*>[\s\S]*?(?:<\/\1[^>]*>|$)/g, ' ')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ');
}

// Every route the text hits, best first: most distinct words matched, then earliest mention.
function rank(text) {
  const hits = [];
  for (const [skill, re] of Object.entries(ROUTES)) {
    const found = [...text.matchAll(new RegExp(re.source, 'gi'))];
    if (found.length) hits.push({ skill, words: new Set(found.map((m) => m[0].toLowerCase())).size, index: found[0].index });
  }
  return hits.sort((a, b) => b.words - a.words || a.index - b.index);
}

export function rankSkills(prompt) {
  if (typeof prompt !== 'string') return [];
  const text = typedText(prompt);
  return text.trim().length < 8 ? [] : rank(text).map((h) => h.skill);
}

export function matchSkills(prompt) {
  return rankSkills(prompt).slice(0, MAX_SKILLS);
}

// Reason: "Yes, trace it" names no topic; the question it answers does.
const SHORT_REPLY = 40;
const DECLINED = /^\s*(?:no|nope|nah|not|don'?t|stop|wait|skip|later|leave|cancel)\b/i;
const TAIL_BYTES = 256 * 1024;

// The question the assistant last put to the user: the `ask` of its wrap-up, else its closing question.
export function lastQuestion(lines) {
  let users = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    let row;
    try {
      row = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    // Boundary: the question must come from the turn just answered, not from an earlier one.
    if (row.type === 'user' && typeof row.message?.content === 'string' && !row.isMeta && ++users > 1) return '';
    if (row.isSidechain || row.type !== 'assistant' || !Array.isArray(row.message?.content)) continue;
    for (const b of [...row.message.content].reverse()) {
      if (b.type === 'tool_use' && typeof b.input?.ask === 'string') return b.input.ask;
      if (b.type === 'text' && b.text.trim()) {
        const asked = b.text.trim().split(/\n\s*\n/).at(-1).match(/[^.!?\n]*\?/g);
        if (asked) return asked.join(' ');
      }
    }
  }
  return '';
}

function tail(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, TAIL_BYTES));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString('utf8').split('\n');
  } finally {
    fs.closeSync(fd);
  }
}

export function matchReply(prompt, readLines) {
  const own = matchSkills(prompt);
  if (own.length || typeof prompt !== 'string' || prompt.trim().length > SHORT_REPLY || NOT_TYPED.test(prompt) || DECLINED.test(prompt)) return own;
  return matchSkills(lastQuestion(readLines()));
}

// Reason: "build what docs/PRODUCT.md describes" names no topic; the document does.
const DOCUMENT = /(?:^|[\s"'`(@])((?:[\w.-]+[\\/])*[\w.-]+\.(?:md|mdx|txt|rst|adoc))(?![\w])/gi;
const NOT_A_SPEC = /^(?:readme|changelog|claude|agents|license|contributing)\b/i;
const DOCUMENT_BYTES = 64 * 1024;

// The text of the project documents a prompt names, at most three.
export function namedDocuments(prompt, cwd) {
  if (typeof prompt !== 'string' || !cwd) return [];
  const names = [...typedText(prompt).matchAll(DOCUMENT)].map((m) => m[1]).filter((n) => !NOT_A_SPEC.test(path.basename(n)));
  const texts = [];
  for (const name of names.slice(0, 3)) {
    try {
      // Boundary: only files inside the project, links resolved.
      const root = fs.realpathSync(cwd);
      const file = fs.realpathSync(path.resolve(root, name));
      if (!file.startsWith(root + path.sep)) continue;
      texts.push(head(file));
    } catch {
      continue;
    }
  }
  return texts;
}

export function matchDocument(prompt, cwd) {
  for (const text of namedDocuments(prompt, cwd)) {
    // Reason: one matching word in a long document is chance ("error" does not make it a debugging task).
    const skills = rank(text).filter((h) => h.words > 1).map((h) => h.skill);
    if (skills.length) return skills.slice(0, MAX_SKILLS);
  }
  return [];
}

function head(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(DOCUMENT_BYTES);
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
  } finally {
    fs.closeSync(fd);
  }
}

export function reminder(skills) {
  if (skills.length === 0) return '';
  const names = skills.map((s) => `${PLUGIN}:${s}`).join(', ');
  return `skarlet-kit standards that may fit this request: ${names}. Before you write code, load each one that fits with the Skill tool; skip one only if it is unrelated to the task.`;
}

function main() {
  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    return;
  }
  let event;
  try {
    event = JSON.parse(input);
  } catch {
    return;
  }
  const skills = matchReply(event.prompt ?? '', () => (event.transcript_path ? tail(event.transcript_path) : []));
  const text = reminder(skills.length ? skills : matchDocument(event.prompt, event.cwd));
  if (!text) return;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } }),
  );
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch {
    // Reason: a broken router must never block the user's prompt.
  }
  process.exit(0);
}
