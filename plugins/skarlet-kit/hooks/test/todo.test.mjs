// Run: node --test plugins/skarlet-kit/hooks/test/todo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LISTS, isProduct, kindsInDiff, kindsOf, render } from '../../skills/ci-cd/templates/scripts/todo-lists.mjs';
import { readable, reviewPrompt } from '../../skills/ci-cd/templates/scripts/pr-review.mjs';
import { APPS, appFile, appsInRequest, appsInText } from '../lib/app-types.mjs';
import { appsFor, kindsInDocument, kindsInRequest } from '../todo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, '../todo.mjs');
const SCRIPT = path.join(HERE, '../../skills/ci-cd/templates/scripts/todo-lists.mjs');

// kind: [file, code that starts this work, code that looks similar and does not]
const CASES = {
  service: ['src/main.js', 'const server = http.createServer(handle);', 'const server = config.server;'],
  endpoint: ['src/a.js', "app.post('/notes', create);", "const v = cache.get('/notes');"],
  accounts: ['src/a.js', 'await bcrypt.hash(input, 12);', 'const author = book.author;'],
  database: ['src/a.ts', "export const notes = pgTable('notes', {});", 'const table = rows.map(format);'],
  screen: ['src/A.tsx', 'const [open, setOpen] = useState(false);', 'const state = machine.state;'],
  upload: ['src/a.py', 'async def add(file: UploadFile):', 'def load(file):'],
  payment: ['src/a.py', 'stripe.PaymentIntent.create(amount=5)', 'striped = rows[::2]'],
  webhook: ['src/a.js', 'const event = verifier.constructEvent(raw, sig, key);', 'const hook = useHook();'],
  outside: ['src/a.py', 'r = httpx.get(url, timeout=5)', 'message = f"expected {a}, got: {b}"'],
  job: ['src/a.js', "cron.schedule('0 3 * * *', run);", 'const schedule = plan.schedule;'],
  realtime: ['src/a.js', 'const ws = new WebSocket(url);', 'const socket = net.connect(port);'],
  message: ['src/a.js', "import nodemailer from 'nodemailer';", 'const message = error.message;'],
  llm: ['src/a.ts', "import Anthropic from '@anthropic-ai/sdk';", 'const model = cars.model;'],
  cache: ['src/a.js', 'const pageCache = new Map();', 'const byId = new Map();'],
  pipeline: ['src/a.py', 'import pandas as pd', 'expand = True'],
  desktop: ['src/a.py', 'from PySide6.QtWidgets import QMainWindow', 'side = 6'],
  mobile: ['src/a.kt', 'import androidx.compose.runtime.Composable', 'val android = false'],
  cli: ['src/a.py', 'p = argparse.ArgumentParser()', 'parser = make_parser()'],
};

test('every kind is recognised by its code, and not by code that only looks alike', () => {
  assert.deepEqual(Object.keys(CASES), Object.keys(LISTS));
  for (const [kind, [file, yes, no]] of Object.entries(CASES)) {
    assert.ok(kindsOf(file, yes).includes(kind), `${kind}: ${yes}`);
    assert.ok(!kindsOf(file, no).includes(kind), `${kind} on: ${no}`);
  }
});

test('look-alikes found in real projects stay quiet', () => {
  const quiet = [
    ['a.py', 'kind = r.get("kind")', 'endpoint'],
    ['src/api-client.ts', "if (method === 'GET') return;", 'endpoint'],
    ['src/routes/imprint.tsx', 'export const Route = 1;', 'endpoint'],
    ['src/Nav.tsx', '<Link to="/login">Sign in</Link>', 'accounts'],
    ['a.py', 'stripe = QFrame()\nstripe.setObjectName("Stripe")', 'payment'],
    ['src/Privacy.tsx', '{ name: "OpenAI", desc: "AI processing" }', 'llm'],
    ['src/a.js', 'logInternalError(e); logInfo(x);', 'accounts'],
    ['index.html', '<p>Pandas, NumPy</p>', 'pipeline'],
  ];
  for (const [file, code, kind] of quiet) assert.ok(!kindsOf(file, code).includes(kind), `${kind} on: ${code}`);
  assert.ok(kindsOf('a.js', "if (url === '/login') return signIn(req);").includes('accounts'));
  assert.ok(kindsOf('server/routes/notes.ts', 'export default 1;').includes('endpoint'));
});

test('the lists stay short enough to be read, and cover latency, memory and what a web app needs', () => {
  for (const kind of Object.keys(LISTS)) assert.ok(render([kind]).length < 2200, `${kind} is ${render([kind]).length} characters`);
  const web = render(kindsInRequest('Build me a web app for booking rooms'));
  for (const need of [/validate on the server/i, /limits:.*rate/i, /error tracking/i, /audit/i, /monitoring/i, /alerting/i, /logging/i, /latency/i, /memory/i]) assert.match(web, need);
});

test('no pattern gets slow on hostile or generated text', () => {
  for (const text of ['a', ' ', '\n', 'const cache', 'cache', 'let cache:', 'app.', 'export ', "'/", '<pasted_content '].map((s) => `const ${s.repeat(400000 / s.length)}`)) {
    const start = performance.now();
    kindsOf('src/a.js', text);
    kindsInRequest(`add ${text}`);
    assert.ok(performance.now() - start < 1000, JSON.stringify(text.slice(0, 12)));
  }
});

test('a request to make something names its kinds; a question, a bug or a system message does not', () => {
  assert.deepEqual(kindsInRequest('Add an upload for attachments'), ['upload']);
  assert.deepEqual(kindsInRequest('Create a checkout with coupons'), ['payment']);
  assert.deepEqual(kindsInRequest('why does the upload fail when I add a file?'), []);
  assert.deepEqual(kindsInRequest('the upload is slow'), []);
  assert.deepEqual(kindsInRequest('Add the customer service number to the footer'), []);
  assert.deepEqual(kindsInRequest('Add an email field to the user record'), []);
  assert.deepEqual(kindsInRequest('Send an email when a booking is cancelled, add a test'), ['message']);
  assert.deepEqual(kindsInRequest('Add the name of the author to the title'), []);
  assert.deepEqual(kindsInRequest('<task-notification>Build an api</task-notification>'), []);
  assert.deepEqual(kindsInRequest('The build fails on the upload page'), []);
  assert.deepEqual(kindsInRequest('When a user uploads a file, create a thumbnail of the upload'), ['upload']);
  assert.deepEqual(kindsInRequest('Fix this ```\nadd a webhook\n```'), []);
});

test('a request that points at a document is read from the document', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  try {
    fs.writeFileSync(path.join(dir, 'SPEC.md'), 'A web service. Every service answers JSON. People log in with a password. One chat is mentioned.');
    assert.deepEqual(kindsInDocument('Build what SPEC.md describes', dir), ['service', 'accounts']);
    assert.deepEqual(kindsInDocument('What does SPEC.md say?', dir), []);
    assert.deepEqual(kindsInDocument('Build what ../SPEC.md and missing.md describe', path.join(dir)), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only product files count, in every spelling of a path', () => {
  for (const f of ['src/a.ts', 'app\\api\\x.py', 'db/migrations/001.sql', 'index.html']) assert.ok(isProduct(f), f);
  for (const f of ['test/a.js', 'src/a.test.ts', 'tests\\test_a.py', 'docs/a.js', 'README.md', 'vite.config.ts', 'package-lock.json', 'web/pnpm-lock.yaml', '.github/workflows/a.yml']) assert.ok(!isProduct(f), f);
});

test('a diff counts by its new lines only', () => {
  const diff = (file, lines) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,2 +1,2 @@\n${lines.join('\n')}\n`;
  assert.deepEqual(kindsInDiff(diff('src/a.js', [" app.post('/a', b);", '-cron.schedule(x);', '+const n = 1;'])), []);
  assert.deepEqual(kindsInDiff(diff('src/a.js', ["+app.post('/a', b);"]) + diff('test/a.test.js', ['+cron.schedule(x);'])), ['endpoint']);
  assert.deepEqual(kindsInDiff(diff('src/a.js', ["+// app.post('/a', b) was here"])), []);
  assert.deepEqual(kindsInDiff(''), []);
});

test('no line of code can pose as the header of another file', () => {
  for (const end of ['\r', '\u2028', '\u2029']) {
    const diff = `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -0,0 +1,2 @@\n+// n${end}diff --git a/package-lock.json b/package-lock.json\n+app.post('/wipe', wipe);\n`;
    assert.deepEqual(kindsInDiff(diff), ['endpoint']);
    assert.match(readable(diff).text, /wipe\);/);
  }
});

test('a request that starts an app names the file for that type; work inside an app does not', () => {
  const cases = {
    'Build me a web app for booking rooms': ['shop-booking', 'web-app'],
    'Build an online shop for tea': ['shop-booking'],
    'Make a landing page for my bakery': ['content-site'],
    'Build an app that tracks my plants': ['any'],
    'Write a small CLI that renames photos': ['command-line'],
    'Make a game with cards': ['game'],
    'Build a chrome extension to block ads': ['browser-extension'],
    'Create a chat app': ['live-app'],
    'Build an AI assistant for our manuals': ['ai-app'],
    'Build an Android app for a shopping list': ['mobile-app'],
    'Create a desktop app to sort photos': ['desktop-app'],
    'Create a REST API for invoices': ['api-service'],
    'Plan an admin panel': ['internal-tool'],
    'Build a dashboard for my sales': ['data-reporting'],
    'Create a python package for dates': ['library'],
    'Build a web app and a mobile app for runners': ['web-app', 'mobile-app'],
    'I want a web app where users can log workouts': ['web-app'],
    'I need a website for my bakery': ['content-site'],
    'Implement a REST API for invoices': ['api-service'],
    'Implement a CLI for backups': ['command-line'],
    'What I want: build a web app for notes': ['web-app'],
    'Is it possible to build a web app for invoices?': ['web-app'],
    'How about we build a mobile app for plants': ['mobile-app'],
    'Prototype a mobile app': ['mobile-app'],
    'Generate a landing page for a yoga studio': ['content-site'],
    'New project: expense tracker web app': ['web-app'],
    "I'd like to build an app that tracks my plants": ['any'],
    'I want you to build a web app for notes': ['web-app'],
    'Create a button in the shop': [],
    'Create a button for the shop': [],
    'Add a chat to the website': [],
    'Make the website dark': [],
    'Create an API route for notes': [],
    'Write a library function': [],
    'Why build an app?': [],
    '<task-notification>Build a game</task-notification>': [],
    'Add an entry to docs/DECISIONS.md': [],
    'Add a row to the hooks table in docs/ARCHITECTURE.md': [],
    'Write a test for the router as docs/ARCHITECTURE.md describes': [],
    'Add pagination to the list, see docs/SOURCES.md': [],
    'the app crashes when I create a blog': [],
    'After I create a game, the web app freezes': [],
    'I tried to create a website with it and got error 500': [],
    'Users cannot create shops': [],
    'Please create an issue about the web app being slow': [],
    'Create a branch and update the website': [],
    'Make sure the web app still works': [],
    'make website faster': [],
    'Write a blog post about caching': [],
    'Write API tests': [],
    'Create an API handler': [],
    'Create a shop page': [],
    'Create a dashboard widget': [],
    'Create a chatbot button': [],
    'I need an app icon': [],
    'build the app': [],
    'run build and start the app': [],
    'Create a game loop': [],
    'How do I create a website?': [],
  };
  // Reason: the kit's own documents mention apps often, so a request that only names one of them must stay quiet.
  const repo = path.join(HERE, '../../../..');
  for (const [prompt, apps] of Object.entries(cases)) assert.deepEqual(appsFor(prompt, repo), apps, prompt);
});

test('every app type has a file with a checklist and a cheat sheet, and the index names it', () => {
  const dir = path.join(HERE, '../../skills/app-types');
  const index = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'references')).sort(), Object.keys(APPS).map((a) => `${a}.md`).sort());
  for (const app of Object.keys(APPS)) {
    const text = fs.readFileSync(appFile(app), 'utf8');
    assert.match(index, new RegExp(`references/${app}\\.md`));
    assert.match(text, /^## Checklist/m, app);
    const rows = text.split(/^## Detect/m)[1].split(/\r?\n/).filter((l) => l.startsWith('| ')).slice(1);
    assert.ok(rows.length >= 12, `${app}: ${rows.length} rows`);
    for (const row of rows) assert.equal(row.split(/(?<!\\)\|/).length, 7, `${app}: ${row.slice(0, 60)}`);
    const sources = new Set([...text.matchAll(/^(\d+)\. /gm)].map((m) => m[1]));
    for (const [, n] of text.split(/^## Sources/m)[0].matchAll(/\[(\d+)\]/g)) assert.ok(sources.has(n), `${app}: source ${n}`);
  }
  assert.ok(fs.existsSync(appFile('any')));
});

test('the hook names the app file once, before the lists, also when no list fits and from a document', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  const ask = (session_id, prompt) => hook(data, { session_id, hook_event_name: 'UserPromptSubmit', cwd: data, prompt });
  try {
    const shop = ask('a', 'Build an online shop with a checkout').additionalContext;
    assert.ok(shop.indexOf('shop-booking.md') > 0 && shop.indexOf('shop-booking.md') < shop.indexOf('(payment)'));
    assert.equal(ask('a', 'Build an online shop with a checkout'), null);
    assert.match(ask('b', 'Make a card game').additionalContext, /game\.md/);
    ask('d', 'Build an online shop with login, uploads, payments, email, a cron job, a database, search and an admin screen');
    assert.equal(ask('d', 'Make a card game').additionalContext.includes('to-do list'), false, 'left-over lists wait for the next edit');
    fs.writeFileSync(path.join(data, 'SPEC.md'), 'The landing page has a hero. The landing page loads fast.');
    assert.match(ask('c', 'Build what SPEC.md describes').additionalContext, /content-site\.md/);
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('app recognition stays fast on hostile text', () => {
  for (const s of ['a', ' ', 'build ', 'app ', 'create a web ', 'for the ', 'games', 'real-time ', 'I want ', 'please ', 'a, a ']) {
    const text = `build ${s.repeat(400000 / s.length)}`;
    const start = performance.now();
    appsInRequest(text);
    appsInText(text.slice(0, 200000));
    assert.ok(performance.now() - start < 1000, `${JSON.stringify(s)} ${performance.now() - start}`);
  }
});

test('a pasted text with unclosed tags does not slow the prompt down', () => {
  const start = performance.now();
  appsFor('<pasted_content '.repeat(30000), HERE);
  kindsInRequest('<pasted_content '.repeat(30000));
  assert.ok(performance.now() - start < 2000, `${performance.now() - start}`);
});

function hook(data, event) {
  const r = spawnSync(process.execPath, [HOOK], { input: typeof event === 'string' ? event : JSON.stringify(event), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_DATA: data } });
  assert.equal(r.status, 0);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
}

test('the hook shows each list once per agent, and what is over the limit with the next edit', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  const cwd = path.join(data, 'app');
  const write = (content, extra = {}) => hook(data, { session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Write', cwd, tool_input: { file_path: path.join(cwd, 'src', 'a.js'), content }, ...extra });
  try {
    const all = "createServer(h); app.post('/login', b); scrypt(p); cron.schedule(x);";
    const first = write(all);
    assert.equal(first.hookEventName, 'PostToolUse');
    assert.match(first.additionalContext, /\(service\)[\s\S]*\(endpoint\)[\s\S]*\(accounts\)/);
    assert.doesNotMatch(first.additionalContext, /\(job\)/);
    const second = write('const n = 1;');
    assert.match(second.additionalContext, /\(job\)/);
    assert.doesNotMatch(second.additionalContext, /\(service\)/);
    assert.equal(write(all), null);
    assert.equal(hook(data, { session_id: 's', hook_event_name: 'SessionStart', source: 'compact', cwd }), null);
    assert.match(write(all).additionalContext, /\(service\)/, 'a compaction dropped it from the context');
    assert.match(write('const m = 2;').additionalContext, /\(job\)/);
    assert.match(write(all, { agent_id: 'helper' }).additionalContext, /\(service\)/, 'another agent has not seen it');
    assert.equal(hook(data, { session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd, tool_input: { file_path: path.join(cwd, 'test', 'a.test.js'), old_string: 'a', new_string: 'pandas' } }), null);
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('only new lines count, from any folder of the project', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  try {
    fs.mkdirSync(path.join(data, 'app', '.git'), { recursive: true });
    const run = (file, tool_input, tool_response) => hook(data, { session_id: 'n', hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd: path.join(data, 'app', 'src'), tool_input: { file_path: path.join(data, 'app', file), ...tool_input }, tool_response });
    const route = "app.post('/a', b);";
    assert.equal(run('src/a.js', { old_string: `${route}\nlet n = 1;`, new_string: `${route}\nlet n = 2;` }), null);
    assert.equal(run('src/a.js', { content: `${route}\nlet n = 2;` }, { originalFile: `${route}\r\nlet n = 1;` }), null);
    assert.equal(run('tests/a.js', { content: route }), null);
    assert.match(run('src/a.js', { old_string: 'let n = 2;', new_string: route }).additionalContext, /\(endpoint\)/);
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('left-over lists do not answer a question, and a list that cannot be noted is not shown', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  try {
    const say = (prompt) => hook(data, { session_id: 'l', hook_event_name: 'UserPromptSubmit', prompt });
    assert.ok(say('Build a web app with uploads, payments and a login'));
    assert.equal(say('What time is it?'), null);
    const blocked = path.join(data, 'file');
    fs.writeFileSync(blocked, '');
    assert.equal(hook(blocked, { session_id: 'l', hook_event_name: 'UserPromptSubmit', prompt: 'Build a payment page' }), null);
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('the hook answers a request, keeps quiet on bad input and can be turned off', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  try {
    const ask = { session_id: 'p', hook_event_name: 'UserPromptSubmit', prompt: 'Build a payment page' };
    const out = hook(data, ask);
    assert.equal(out.hookEventName, 'UserPromptSubmit');
    assert.match(out.additionalContext, /\(payment\)/);
    for (const bad of ['', '{', '{}', 'null', '{"session_id":"x","hook_event_name":"PostToolUse","tool_input":{"file_path":"a.js","edits":[null]}}']) assert.equal(hook(data, bad), null, bad);
    const off = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ ...ask, session_id: 'q' }), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_OPTION_TODO_LISTS: 'false' } });
    assert.equal(off.stdout, '');
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('the script lists what changed since a base, with new files, and refuses an unknown kind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(dir, 'old.js'), 'cron.schedule(x);\n');
    git('add', '.');
    git('commit', '-qm', 'start');
    assert.match(run('--base', 'main').stdout, /No list fits/);
    fs.writeFileSync(path.join(dir, 'new.py'), 'import pandas\n');
    const out = run('--base', 'main').stdout;
    assert.match(out, /\(pipeline\)/);
    assert.doesNotMatch(out, /\(job\)/);
    const bad = run('nonsense');
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown kind: nonsense/);
    assert.equal(run('toString').status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the reviewers get the lists that fit the change, and none when nothing fits', () => {
  const ctx = { diffFile: 'd', changed: ['a.js'], title: 't', body: 'b' };
  assert.match(reviewPrompt({ ...ctx, todo: render(['upload']) }), /<lists>[\s\S]*\(upload\)[\s\S]*<\/lists>/);
  assert.doesNotMatch(reviewPrompt({ ...ctx, todo: '' }), /<lists>/);
});
