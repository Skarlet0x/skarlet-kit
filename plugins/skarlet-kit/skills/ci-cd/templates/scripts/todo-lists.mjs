#!/usr/bin/env node
// What each kind of work needs besides the feature itself: one to-do list per kind, and how to recognise the kind.
// The todo hook shows a list when work of that kind starts; pr-review.mjs hands the same lists to the reviewers.
//   node todo-lists.mjs                  the kinds
//   node todo-lists.mjs endpoint upload  their lists
//   node todo-lists.mjs --base main      the lists for what changed since main, uncommitted and new files included
// `each` is done for every such change; `project` once per project, so it is only checked when it exists.
// `code` is matched against new lines with comments removed, `path` against the file name, `words` against a request.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LISTS = {
  service: {
    title: 'A server that others can reach',
    code: /\bcreateServer\s*\(|\bBun\.serve\s*\(|\bDeno\.serve\s*\(|\b(?:express|fastify|Fastify|new Hono|new Koa|new Elysia|FastAPI|Flask|Starlette)\s*\(|\.listen\s*\(\s*(?:\w*port\w*|\d{4}|process\.env|config|\{)|\bNestFactory\.create|\buvicorn\.run\s*\(|\bhttp\.ListenAndServe|\baxum::serve|\bHttpServer::new|@SpringBootApplication|\bembeddedServer\s*\(/i,
    words: /\b(?:web ?apps?|web ?sites?|saas|backend|back-end|servers?|micro-?service|(?<!(?:customer|self|room|external|other|outside)[- ])services?|full-?stack|api)\b/i,
    each: [],
    project: [
      'Logging: one structured line per request with id, route template, status, duration, user as a pseudonym and release, written on errors and timeouts too; no passwords, tokens or personal text; levels set by configuration.',
      'Error tracking: one function that every unexpected error, unhandled rejection and browser error passes through, with release and request id. It writes to the log and, when an address is configured, sends to a tracker without delaying the request.',
      'Monitoring: count, errors and p50, p95, p99 per route, event-loop or thread-pool delay, memory and queue length, on a protected route or as a log line every minute; fixed-size histograms, not lists of samples.',
      'Alerting: a health route that tests what the service depends on, for an uptime check from outside, and rules in the repository for main journey failing, latency over budget, disk or memory running out, a job that did not run. The owner says where alerts go.',
      'Limits: request rate per visitor and per account, body size, header and idle timeouts, a cap on work at the same time that no single client can use up.',
      'Headers and transport: TLS, HSTS, a content security policy, exact CORS origins, cookies `HttpOnly`, `Secure`, `SameSite`.',
      'Start and stop: settings checked at start, health and readiness, running work finished before the process ends.',
      'Dependencies: a CI workflow with tests, audit and secret scan on every push, a lockfile, automatic update requests. Without packages: tests and secret scan.',
      'Data: a backup command that is safe while the service runs, a restore that a test has tried, and a schedule to a place outside the machine.',
      'Memory: every process-wide map, cache and queue has a bound; big answers and files are streamed; responses compressed; connections reused.',
    ],
  },
  endpoint: {
    title: 'A route or server action',
    code: /\b(?:app|router|server|api|fastify|r|route|routes|\w+Router)\s*\.\s*(?:get|post|put|patch|delete|all)\s*\(\s*['"`]\/|@(?:app|router|bp|blueprint|api)\.(?:route|get|post|put|patch|delete)\s*\(|@(?:Get|Post|Put|Patch|Delete|Request)Mapping\b|@(?:Get|Post|Put|Patch|Delete)\s*\(\s*['")]|\bexport\s+(?:async\s+)?(?:function|const)\s+(?:GET|POST|PUT|PATCH|DELETE)\b|['"]use server['"]|\b(?:req|request)\.method\s*===?\s*['"](?:GET|POST|PUT|PATCH|DELETE)['"]|['"`](?:GET|POST|PUT|PATCH|DELETE) \/|\b(?:public|protected)Procedure\b/,
    path: /(?:^|\/)(?:routes?|controllers?|endpoints?)\/[^/]+\.(?:[cm]?[jt]s|py|rb|php|go|rs|java|kt|cs)$|(?:^|\/)api\/.+\.(?:[cm]?[jt]s|py)$/,
    words: /\b(?:end-?points?|routes?|apis?|server actions?|web ?apps?|(?:GET|POST|PUT|PATCH|DELETE) \/\w*)/i,
    each: [
      'Validate on the server, with a schema: type, length, range, allowed values, unknown fields refused. Checks in the browser are only for comfort.',
      'Access on the server: who may call it, and whose record it is, in the query itself; refusals tested for a stranger, another user and each role.',
      'Limit it: rate per account and visitor when it is public, costly, or can be guessed at; body size; page size with a maximum.',
      'Safe to repeat: a second identical write (double click, retry) does not double it; parallel writes do not lose one.',
      'Errors: the right status and a message the caller can act on, no internals; the cause is logged with the request id.',
      'Latency: number of queries independent of the number of rows, an index for each filter and sort, calls that do not depend on each other at once, a timeout on each call out, slow work handed to a job.',
      'Memory: rows and files streamed or paged, only the needed columns read.',
      'Personal answers are `private, no-store`; public ones have a cache time.',
    ],
  },
  accounts: {
    title: 'Sign-in, sessions and permissions',
    code: /\b(?:bcrypt|argon2|scrypt|pbkdf2|passlib|jsonwebtoken|jose|jwt)\b|\b(?:signIn|signUp|sign_in|sign_up|resetPassword|reset_password|createSession|create_session|verifyPassword|verify_password|hashPassword|hash_password)\w*\s*\(|\blog_?in\s*\(|(?<!\b(?:to|href)=\{?)['"`/](?<!\b(?:to|href)=\{?['"`]\/)(?:login|signin|sign-in|signup|sign-up|logout|password-reset|reset-password)['"`/?]/i,
    words: /\b(?:log ?in|sign[- ]?in|sign[- ]?up|accounts?|auth(?!or(?!i))\w*|passwords?|sessions?|roles?|permissions?|invit\w+)\b/i,
    each: [
      'Repeated wrong passwords and codes are slowed down per account and per visitor, without a stranger being able to lock the owner out.',
      'Passwords: minimum length, a check against known leaked ones, a slow hash with a salt, hashing capped so that it cannot use up the CPU.',
      'Same answer and similar time for a known and an unknown account, at sign-in, sign-up and reset.',
      'Tokens: random, stored hashed, with an end; reset links work once; all sessions end on password change, removal and demotion.',
      'Cookies `HttpOnly`, `Secure`, `SameSite`; protection against requests forged from another site.',
      'Permissions decided on the server, denied by default, tested as a table of role × action × owner.',
      'Sign-ins, failures and permission changes are recorded without secrets.',
      'A way to sign out everywhere, to export the data and to delete the account with everything that belongs to it.',
    ],
  },
  database: {
    title: 'Stored data: tables, migrations and queries',
    code: /\bCREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\b|\bALTER\s+TABLE\b|\b(?:pgTable|sqliteTable|mysqlTable)\s*\(|\bop\.(?:create_table|add_column|alter_column|create_index)\s*\(|\bmodels\.Model\b|\bdeclarative_base\b|\bmapped_column\s*\(|@Entity\b/i,
    path: /(?:^|\/)migrations?\/|\.(?:sql|prisma)$/,
    words: /\b(?:tables?|migrations?|schema|database|data model|columns?)\b/i,
    each: [
      'The database itself refuses wrong data: not null, unique, foreign keys, checks; money as whole cents, times in UTC.',
      'An index for every foreign key and for each filter with its sort; the plan looked at with realistic numbers of rows.',
      'Every list has a maximum and a stable order; no query per item.',
      'Things that belong together are written in one transaction; counters and stock change in one statement; a stale edit is noticed.',
      'Migration: runs from empty and from the last release with rows in it, does not lock a big table, old code still works on it, the way back is written down.',
      'Row access rules for tables that clients reach directly; deletion covers dependent rows and files.',
      'Growth: which table grows without end, and what archives or deletes it.',
    ],
  },
  screen: {
    title: 'A page, screen or form',
    code: /\buse(?:State|Form|Query|ActionState)\s*\(|<form\b|\bonSubmit\s*=|\$state\s*\(|@Composable\b|\bstruct\s+\w+\s*:\s*View\b/,
    path: /\.(?:html|vue|svelte|astro)$/,
    words: /\b(?:pages?|screens?|forms?|dashboards?|ui|frontend|front-end|web ?apps?|web ?sites?|landing)\b/i,
    each: [
      'All states: loading, empty, error with a way to try again, no permission, very long text, thousands of rows.',
      'Forms: labels, errors beside the field and announced, input kept after a failure, no double submit; the server checks everything again.',
      'Keyboard, visible focus, names for icon buttons, measured contrast, reduced motion; checked at phone and desktop width.',
      'Fast: main content under 2.5 s and a reaction under 200 ms on an average phone; code split per route, images sized and lazy, long lists drawn in windows, no request chains.',
      'Memory: listeners, timers, observers, subscriptions and object URLs end with the screen; an outdated answer does not overwrite a newer one.',
      'Text from users or services is never put in as HTML; no secret in what is sent to the browser.',
      'Reload, back button and a shared link lead to the same place; errors in the browser are reported.',
    ],
  },
  upload: {
    title: 'Uploads and imports',
    code: /\b(?:multer|formidable|busboy|UploadFile|MultipartFile|createPresignedPost|createSignedUploadUrl)\b|\btype\s*=\s*["']file["']|\bmultipart\/form-data\b|\brequest\.files\b|\b(?:csv[-_]?parse\w*|Papa\.parse|csv\.(?:reader|DictReader))\b/i,
    words: /\b(?:uploads?|imports?|attachments?)\b/i,
    each: [
      'Size, number and total per account limited on the server while it is being received; empty files count too.',
      'Type decided from the content, name made by the server, stored outside the web root, sent back as a download or from another origin.',
      'Streamed, never held whole; archives and images limited by what they unpack to.',
      'An import can be repeated without doubling, names the bad rows, and is all or nothing or can continue.',
      'Wrong encoding, cut-off file, quotes and line breaks inside fields, formulas in exports (`=`, `+`, `-`, `@`).',
      'Who may read each file is checked on every download; deleting the record deletes the file; abandoned uploads are cleaned up.',
    ],
  },
  payment: {
    title: 'Money and credit',
    code: /\b(?:paypal|mollie|adyen|braintree|lemonsqueezy)\b|\bimport\s+stripe\b|\bfrom\s+['"]stripe['"]|@stripe\/|\bnew Stripe\s*\(|\bstripe\.\w+\.\w+|@paddle\/|\b(?:charge|refund|payout|checkout|invoice)\w*\s*\(/i,
    words: /\b(?:payments?|checkout|refunds?|invoices?|subscriptions?|billing|credits?|balance|coupons?)\b/i,
    each: [
      'Whole cents with a currency; the price comes from the server, never from the request.',
      'A key per attempt so that a repeat or a lost answer does not charge twice; the provider\'s message decides, not the return page.',
      'A record that only grows explains every balance; totals tested with random and parallel operations.',
      'Refund, partial refund, failure, dispute and expiry each have a state and a test.',
      'A daily comparison with the provider, and an alert on a difference.',
      'Card data never touches the server; amounts and refunds need a permission and leave a trace.',
    ],
  },
  webhook: {
    title: 'Messages from other systems',
    code: /\bwebhooks?\b|\bconstructEvent\s*\(|['"]x-hub-signature/i,
    words: /\bweb-?hooks?\b/i,
    each: [
      'Signature checked over the raw body, in constant time, with a limit on its age.',
      'The same delivery twice, or in the wrong order, gives the same result.',
      'Answered at once, work done in a job; what fails is kept and can be run again.',
      'Body size limited; unknown types accepted and logged; an alert when none arrive.',
    ],
  },
  outside: {
    title: 'A call to another service',
    code: /\b(?:axios|requests|httpx|aiohttp|urllib3?|reqwest|OkHttpClient|HttpClient)\b\s*(?:[.(]|::)|\bfrom\s+['\"](?:got|ky)['\"]|\bfetch\s*\(\s*(?:['"`]https?:|`?\$\{?\w*(?:url|base|host|api))/i,
    words: /\b(?:integrat\w+|third[- ]party|external (?:api|service)|sync with)\b/i,
    each: [
      'A timeout, and a limit on calls at the same time; connections reused.',
      'Repeated only when that is safe, with growing random pauses and an end; 429 and `Retry-After` respected.',
      'Error, timeout, empty and half an answer each tested: what the user sees, what is stored.',
      'The answer is checked with a schema and its size limited; all pages are read.',
      'An address that users influence is limited to allowed hosts, private networks refused after the name is resolved.',
      'Key in the secret store, separate per environment, never logged; duration and failures measured per service; a spending limit where it costs.',
    ],
  },
  job: {
    title: 'Background and scheduled work',
    code: /\b(?:node-cron|bullmq|celery|APScheduler|BackgroundScheduler|sidekiq|WorkManager|pg_cron|pg-boss)\b|\bcron\.schedule\s*\(|@(?:shared_task|celery\.task|Scheduled|Cron)\b|^[ \t]{0,20}(?:-[ \t]{0,5})?cron:/im,
    words: /\b(?:cron|background (?:jobs?|tasks?|work)|scheduled?|queues?|workers?|nightly|reminders?)\b/i,
    each: [
      'One run at a time where two would clash; a run that overlaps, repeats or stops halfway does no harm.',
      'Work in batches with a saved position; memory does not grow with the number of rows.',
      'Limited tries, then set aside where somebody sees it and can start it again.',
      'A deadline per run; stops cleanly when the process is told to end.',
      'Last success, duration and oldest waiting item measured; an alert when it did not run.',
      'Time zone and the clock change are decided and tested.',
    ],
  },
  realtime: {
    title: 'Live connections',
    code: /\bnew\s+(?:WebSocket(?:Server)?|EventSource)\s*\(|\bsocket\.io\b|\btext\/event-stream\b|\bwebsockets?\.(?:serve|connect)\s*\(|@(?:app|router)\.websocket\b/,
    words: /\b(?:real-?time|web-?sockets?|live updates?|chat|presence|collaborat\w+)\b/i,
    each: [
      'Access checked when connecting and again per message and channel; ends when the access ends; origin checked.',
      'Limits: connections per user, message size and rate; a slow receiver is dropped instead of filling memory.',
      'A sign of life in both directions; dead connections closed and everything held for them freed.',
      'Reconnecting with random pauses; what was missed is fetched; doubled and late messages do no harm.',
      'Works with more than one server; a restart does not bring all clients back in the same second.',
      'Open connections, queue length and delivery time measured.',
    ],
  },
  message: {
    title: 'E-mail, SMS and notifications',
    code: /\b(?:nodemailer|sendgrid|mailgun|postmark|twilio|smtplib|firebase-admin\/messaging)\b|\b(?:resend\.emails\.send|sendMail|send_mail|sendEmail|send_email|sendSms|send_sms)\s*\(/i,
    words: /\b(?:sms|newsletters?|notifications?|(?:sen[dt]\w*(?: an?| the)?|by|via) e-?mails?|e-?mail (?:alerts?|remind\w*|confirm\w*|notif\w*))\b/i,
    each: [
      'Rate per receiver, per account and in total; nobody can make the server write to strangers.',
      'Links and sender come from configuration, never from the request; user text is escaped, line breaks refused in headers.',
      'Sent by a job, once per event, repeated on failure; tests and previews never reach real people.',
      'Consent and a working unsubscribe for anything that is not needed for the service.',
      'Bounces and complaints handled; SPF, DKIM and DMARC set; failures measured.',
    ],
  },
  llm: {
    title: 'A call to a language model',
    code: /@anthropic-ai\/|@ai-sdk\/|\b(?:import|from)\s+['"]?(?:anthropic|openai|langchain\w*|litellm|ollama)\b|\bapi\.(?:anthropic|openai)\.com\b|\bmessages\.create\s*\(|\bchat\.completions\b/i,
    words: /\b(?:llms?|chat-?bots?|ai (?:feature|assistant|agent|summar\w+)|language model|rag)\b/i,
    each: [
      'Limits: output length, steps, time, budget per user and in total, and a cap at the provider.',
      'What it reads is untrusted: it cannot choose receivers, addresses or users, and actions with consequences are confirmed.',
      'The answer is checked with a schema before use, a cut-off one is a failure, and it is never run or shown as HTML.',
      'A fixed set of real cases is run before and after each change of prompt or model, with both numbers noted.',
      'Streamed to the user, stopped when they leave, stable start of the prompt cached; time to first word and cost measured.',
      'Prompt version, model, tokens and cost recorded; personal text left out or short-lived; a switch turns it off.',
    ],
  },
  cache: {
    title: 'A cache',
    code: /\b(?:ioredis|redis|memcached|lru-cache|LRUCache|TTLCache|lru_cache|unstable_cache|functools\.cache)\b|\b(?:const|let|private|static|self\.)\s*#?_?\w{0,40}cache\w{0,40}\s{0,20}(?::[^=\n]{1,200})?=\s*(?:new\s+Map|\{\})/i,
    words: /\b(?:cach(?:e|es|ing))\b/i,
    each: [
      'A measured reason, and the hit rate measured afterwards.',
      'A bound in entries or bytes, and an end of life with a random part.',
      'The key holds everything the answer depends on: user or tenant, permission, language, version. Tested with two accounts.',
      'What removes an entry when the data changes; how old an answer may be, in seconds.',
      'Many misses at once load it once; a failure is not cached for long; it still works when the cache is down.',
    ],
  },
  pipeline: {
    title: 'Data pipelines and analysis',
    code: /\b(?:import|from)\s+(?:pandas|polars|pyspark|airflow|dagster|prefect|duckdb)\b|\{\{\s*(?:ref|source)\s*\(/i,
    words: /\b(?:data pipelines?|etl|elt|warehouse|dbt|analysis)\b/i,
    each: [
      'All pages, rows and fields are read; counts and totals compared with the source.',
      'A repeated run gives the same result; late and corrected data have a rule.',
      'Input checked at the door: types, units, time zones, missing against zero, duplicates; bad rows are set aside and counted.',
      'Memory: read in pieces or lazily, only the needed columns; no loop over rows where a whole-column operation exists.',
      'Freshness, row counts and failures measured, with an alert.',
      'Every published number can be made again from committed code and a named input.',
    ],
  },
  desktop: {
    title: 'A desktop app',
    code: /\b(?:PySide6|PyQt[56]|tkinter|customtkinter)\b|\bfrom\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)|\btauri::|@tauri-apps\//,
    words: /\b(?:desktop (?:app\w*|tool|program)|electron|tauri|pyside\d*|qt)\b/i,
    each: [
      'Nothing slow on the thread that draws; progress and cancel for longer work; late results for a closed window are dropped.',
      'Saving is whole or not at all, with the old file kept; unsaved work survives a crash; files of older versions open.',
      'Closing ends threads, timers, handles and child processes; memory is back after opening and closing a hundred documents.',
      'Paths with spaces and other scripts, no rights, full disk, network drive gone, several screens and scales.',
      'Keyboard, undo, shortcuts and focus as users of the system expect.',
    ],
    project: [
      'Crash and error reports with the version, with consent; a log file with a size limit.',
      'Signed installer, updates that can fail safely, tried on a clean machine; secrets in the system\'s store.',
    ],
  },
  mobile: {
    title: 'A mobile app',
    code: /@capacitor\/|\breact-native\b|\bimport\s+androidx?\.|\bimport\s+(?:SwiftUI|UIKit)\b|package:flutter\//,
    path: /(?:^|\/)AndroidManifest\.xml$|\.xcodeproj\//,
    words: /\b(?:mobile app|android|ios|iphone|capacitor|react native|flutter)\b/i,
    each: [
      'Offline, slow and changing network; the app being killed and coming back in the middle of an action.',
      'Nothing slow on the main thread; lists drawn in windows; images decoded at display size; listeners end with the screen.',
      'Permissions asked when needed, with a path after a refusal.',
      'Battery: no polling and no wake-ups without need; background work through the system\'s scheduler.',
      'Small and large screens, large text, dark mode, screen reader, back gesture, keyboard covering the field.',
    ],
    project: [
      'Crash reports, start time and frozen frames per version; a minimum version the server can require.',
      'Tokens in the system\'s secure store; no secret in the package; old app versions still work with the server.',
      'Upgrade from the last released version tested with its data; staged release.',
    ],
  },
  cli: {
    title: 'A command-line tool or script',
    code: /\b(?:argparse\.ArgumentParser|click\.command|typer\.Typer|commander|yargs|parseArgs)\b|\bclap::/,
    words: /\b(?:cli|command[- ]line|scripts?)\b/i,
    each: [
      'Help, exit codes, results on stdout and messages on stderr; an error names the cause and the next step.',
      'Changing or deleting much: a dry run first, counts, a way back; safe to run again after a stop.',
      'Large input streamed; progress for anything over a few seconds; stops cleanly on Ctrl+C.',
      'No secrets in arguments or output; file names with spaces and leading dashes work.',
    ],
  },
};

export function render(kinds) {
  return kinds.map((kind) => {
    const { title, each, project = [] } = LISTS[kind];
    return [`${title} (${kind})`, ...each.map((t) => `- ${t}`), ...(project.length ? ['Once per project, each one built, already there, or named to the owner with what happens without it:', ...project.map((t) => `- ${t}`)] : [])].join('\n');
  }).join('\n\n');
}

// The kinds of work in one piece of new code. `text` is the new lines only, so old code does not count.
export function kindsOf(file, text) {
  const name = file.replace(/\\/g, '/');
  return Object.keys(LISTS).filter((kind) => LISTS[kind].path?.test(name) || LISTS[kind].code.test(text));
}

const SOURCE = /\.(?:py|[cm]?[jt]sx?|rs|kts?|java|go|swift|dart|cs|rb|php|scala|vue|svelte|astro|html|sql|prisma|ya?ml)$|(?:^|\/)AndroidManifest\.xml$/i;
const NOT_PRODUCT = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures?|node_modules|dist|build|vendor|docs?|\.github|\.claude)\/|(?:^|\/)test_[^/]*\.py$|_test\.\w+$|\.(?:test|spec|e2e|config)\.\w+$|\.min\.js$|(?:^|\/)pnpm-lock\.yaml$/i;
const COMMENT = /^\s*(?:\/\/|#(?!\[)|\*|\/\*|--\s|<!--)/;

export function isProduct(file) {
  const name = file.replace(/\\/g, '/');
  return SOURCE.test(name) && !NOT_PRODUCT.test(name);
}

export function withoutComments(text) {
  return text.split('\n').filter((l) => !COMMENT.test(l)).join('\n');
}

// The kinds of work in a unified diff, in the order of LISTS.
// Risk: no `m` flag here. With it, ^ also matches after a lone carriage return, so a line of code could pose as the next file's header.
export function kindsInDiff(diff) {
  const found = new Set();
  for (const part of diff.split(/(?<=^|\n)(?=diff --git )/)) {
    const file = /^\+\+\+ "?b\/(.*?)"?\s*$/m.exec(part)?.[1];
    if (!file || !isProduct(file)) continue;
    const body = part.slice(part.indexOf('\n@@'));
    const added = body.split('\n').filter((l) => l.startsWith('+')).map((l) => l.slice(1)).join('\n');
    if (added.trim()) for (const kind of kindsOf(file, withoutComments(added))) found.add(kind);
  }
  return Object.keys(LISTS).filter((k) => found.has(k));
}

const MAX_BUFFER = 256 * 1024 * 1024;
const MAX_NEW_FILE = 1024 * 1024;

function changedSince(base) {
  // Reason: on Windows a program is looked up in the working directory first, so a repository could supply its own git.exe.
  process.env.NoDefaultCurrentDirectoryInExePath = '1';
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: MAX_BUFFER });
  const root = git('rev-parse', '--show-toplevel').trim();
  const from = git('merge-base', base, 'HEAD').trim();
  const found = new Set(kindsInDiff(git('diff', '--text', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', from)));
  for (const name of git('-C', root, 'ls-files', '-o', '--exclude-standard', '-z').split('\0').filter((n) => n && isProduct(n))) {
    const full = path.join(root, name);
    if (fs.lstatSync(full).isFile() && fs.statSync(full).size <= MAX_NEW_FILE) for (const k of kindsOf(name, withoutComments(fs.readFileSync(full, 'utf8')))) found.add(k);
  }
  return Object.keys(LISTS).filter((k) => found.has(k));
}

function main(args) {
  if (!args.length) return Object.entries(LISTS).map(([k, l]) => `${k}: ${l.title}`).join('\n');
  if (args[0] === '--base') {
    if (!args[1]) throw new Error('--base needs a branch or commit');
    const kinds = changedSince(args[1]);
    return kinds.length ? render(kinds) : 'No list fits this change.';
  }
  const unknown = args.filter((a) => !Object.hasOwn(LISTS, a));
  if (unknown.length) throw new Error(`unknown kind: ${unknown.join(', ')}. Known: ${Object.keys(LISTS).join(', ')}`);
  return render(args);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}
