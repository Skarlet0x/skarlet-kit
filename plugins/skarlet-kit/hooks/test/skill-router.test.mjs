import os from 'node:os';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROUTES, matchSkills, reminder, matchReply, lastQuestion, matchDocument } from '../skill-router.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillsDir = path.resolve(here, '../../skills');
const script = path.resolve(here, '../skill-router.mjs');

test('every skill has a route and every route names a real skill', () => {
  const skills = fs.readdirSync(skillsDir).filter((d) => fs.existsSync(path.join(skillsDir, d, 'SKILL.md'))).sort();
  assert.deepEqual(Object.keys(ROUTES).sort(), skills);
});

// Reason: an unquoted description containing ": " fails YAML parsing, and the skill then loads with no
// description, so it never triggers. Six skills shipped that way unnoticed.
test('every skill description is a plain YAML scalar or quoted', () => {
  for (const dir of fs.readdirSync(skillsDir)) {
    const file = path.join(skillsDir, dir, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const head = fs.readFileSync(file, 'utf8').split(/^---\s*$/m)[1] ?? '';
    const line = head.split(/\r?\n/).find((l) => l.startsWith('description:'));
    assert.ok(line, `${dir}: no description`);
    const value = line.slice('description:'.length).trim();
    const quoted = /^'(?:[^']|'')*'$/.test(value) || /^"(?:[^"\\]|\\.)*"$/.test(value);
    assert.ok(quoted || !/: |\s#|^[-?:,[\]{}#&*!|>'"%@`]/.test(value), `${dir}: quote the description`);
  }
});

// Reason: the skill listing has a shared budget, and descriptions over it are cut or dropped, triggers included.
test('skill descriptions stay short enough to be listed whole', () => {
  let total = 0;
  for (const dir of Object.keys(ROUTES)) {
    const line = /^description:\s*(.*)$/m.exec(fs.readFileSync(path.join(skillsDir, dir, 'SKILL.md'), 'utf8'))[1].trim();
    assert.ok(line.length <= 255, `${dir}: ${line.length} characters`);
    total += line.length;
  }
  assert.ok(total <= 7500, `total ${total}`);
});

test('text the user did not type names no skill', () => {
  for (const p of [
    '[Request interrupted by user for tool use]',
    '<task-notification><summary>security audit of the deploy pipeline finished</summary></task-notification>',
    '<agent-message from="a1">the database migration and the auth tests failed</agent-message>',
    '[SYSTEM NOTIFICATION - NOT USER INPUT]\nthe CI deploy failed',
  ]) assert.deepEqual(matchSkills(p), [], p);
});

test('pasted text and code blocks are ignored, the words around them count', () => {
  const paste = '<pasted_content id="9af5">\nsecurity, CI pipeline, database schema, deploy\n</pasted_content id="9af5">';
  assert.deepEqual(matchSkills(`${paste}\n\nwhat do you think of this?`), []);
  assert.deepEqual(matchSkills(`${paste}\n\nmake the page load faster`), ['performance']);
  assert.deepEqual(matchSkills('explain this:\n```\nCREATE INDEX on sql schema\n```'), []);
});

test('the skill with more matching words is named first', () => {
  assert.equal(matchSkills('on this branch, add an index and check the query plan for the postgres migration')[0], 'database-design');
});

test('everyday mentions of agents and prompts do not route to llmops-eval', () => {
  for (const p of ['send agents to research this', 'how do I make sure I do not have to prompt', 'put this in my claude.md file']) {
    assert.ok(!matchSkills(p).includes('llmops-eval'), p);
  }
  for (const p of ['rewrite the system prompt for the support bot', 'design an agent loop with approval', 'is our RAG retrieval good enough']) {
    assert.ok(matchSkills(p).includes('llmops-eval'), p);
  }
});

test('routes typical requests to the expected skills', () => {
  assert.ok(matchSkills('add merge protections to main and require CI green').includes('ci-cd'));
  assert.ok(matchSkills('dependabot check will fail, fix it').includes('dependency-management'));
  assert.ok(matchSkills('the build is broken since yesterday').includes('debugging'));
  assert.ok(matchSkills('restructure the repo following best coding practices').includes('maintainability-review'));
  assert.ok(matchSkills('we are about to deploy to production').includes('ship-gate'));
});

test('routes caching and prefetching requests to performance', () => {
  for (const prompt of [
    'add preemptive caching for the dashboard',
    'add a cache in front of this endpoint',
    'prefetch the next page of results',
    'warm the cache after deploy',
    'use stale-while-revalidate here',
    'preload the next image in the gallery',
  ]) {
    assert.ok(matchSkills(prompt).includes('performance'), prompt);
  }
});

test('routes async I/O requests to concurrency', () => {
  for (const prompt of [
    'use asynchronous I/O for the file loader',
    'asynchronous\nI/O in the importer',
    'use non-blocking sockets here',
    'switch this to io_uring',
    'make the file reads async',
  ]) {
    assert.ok(matchSkills(prompt).includes('concurrency'), prompt);
  }
});

test('routes compiled hot path requests to performance', () => {
  for (const prompt of [
    'speed this up with cython',
    'use numba here',
    'bind this rust crate with pyo3',
    'port the parser to WebAssembly',
    'write a napi addon for the decoder',
    'use SIMD in the inner loop',
    'move the filter to the NDK',
  ]) {
    assert.ok(matchSkills(prompt).includes('performance'), prompt);
  }
});

test('routes parallel runtime requests to concurrency', () => {
  for (const prompt of [
    'the OpenMP loop gives different results',
    'BrokenProcessPool after an hour',
    'do we need freeze_support in the exe',
    'replace iter with par_iter',
  ]) {
    assert.ok(matchSkills(prompt).includes('concurrency'), prompt);
  }
});

test('routes container requests to ci-cd', () => {
  for (const prompt of [
    'write a Dockerfile for the api',
    'dockerize this service',
    'set up docker compose with postgres and redis',
    'containerise the worker',
    'add a devcontainer',
  ]) {
    assert.ok(matchSkills(prompt).includes('ci-cd'), prompt);
  }
});

test('container patterns do not match lookalikes', () => {
  for (const prompt of ['center the card container', 'a Jetpack Compose list item', 'compose an email to the team']) {
    assert.ok(!matchSkills(prompt).includes('ci-cd'), prompt);
  }
});

test('compiled code patterns do not match lookalikes', () => {
  for (const prompt of ['rename the numbat label', 'swasmi is a typo', 'fix the typo in the jnines file']) {
    assert.ok(!matchSkills(prompt).includes('performance'), prompt);
  }
});

test('caching and async patterns do not match lookalikes', () => {
  assert.ok(!matchSkills('delete the __pycache__ folders').includes('performance'));
  assert.ok(!matchSkills('expose this API in the electron preload script').includes('performance'));
  assert.ok(!matchSkills('make the lint job non-blocking').includes('concurrency'));
  assert.ok(!matchSkills('write the summary asynchronously to the team').includes('concurrency'));
});

// Reason: the trigger evals measure whether a prompt loads its skill; the router is the cheap half of that, so
// every eval prompt must at least name the skill its grader expects. The first run missed three of twelve.
test('every trigger eval prompt routes to the skill its grader expects', () => {
  const evals = path.resolve(here, '../../evals');
  for (const name of fs.readdirSync(evals)) {
    const graders = path.join(evals, name, 'graders');
    if (!fs.existsSync(graders)) continue;
    const prompt = fs.readFileSync(path.join(evals, name, 'prompt.md'), 'utf8').split(/^---\s*$/m).slice(2).join('---').trim();
    for (const g of fs.readdirSync(graders)) {
      const m = /\(\?:\[\\w-\]\+:\)\?([\w-]+)"/.exec(fs.readFileSync(path.join(graders, g), 'utf8'));
      if (m) assert.ok(matchSkills(prompt).includes(m[1]), `${name}: expected ${m[1]}, got ${matchSkills(prompt).join(', ') || 'nothing'}`);
    }
  }
});

test('performance words do not route to monitoring', () => {
  assert.ok(!matchSkills('the report is the slowest step of the job').includes('monitoring-alerting'));
  assert.ok(matchSkills('define SLOs and an error budget for checkout').includes('monitoring-alerting'));
  assert.ok(!matchSkills('show the user profile page with their avatar').includes('performance'));
  assert.ok(matchSkills('profile this function, it is the hot path').includes('performance'));
});

test('a 429 routes to concurrency only as an HTTP status', () => {
  assert.ok(matchSkills('the API returns 429 when we send everything at once').includes('concurrency'));
  assert.ok(matchSkills('we keep getting HTTP 429 from the payment provider').includes('concurrency'));
  assert.ok(!matchSkills('see issue 429 in the tracker for the details').includes('concurrency'));
});

test('rerun-from-git prompts route to data-quality, everyday reruns do not', () => {
  assert.ok(matchSkills('rerun the analysis from git and check the published numbers').includes('data-quality'));
  assert.ok(matchSkills('make the benchmark results reproducible from a clean checkout').includes('data-quality'));
  assert.ok(matchSkills('is this code senior-ready?').includes('maintainability-review'));
  for (const p of ['I cannot reproduce the crash on my machine', 'rerun the failing CI job', 'benchmark the two JSON parsers']) {
    assert.ok(!matchSkills(p).includes('data-quality'), p);
  }
});

test('stays quiet on short or unrelated prompts', () => {
  assert.deepEqual(matchSkills('ok'), []);
  assert.deepEqual(matchSkills('thanks, that looks good to me'), []);
  assert.equal(reminder([]), '');
});

test('caps the number of named skills', () => {
  const many = matchSkills('security review of the CI pipeline, tests, schema migration, deploy and performance bug');
  assert.equal(many.length, 2);
});

test('hook prints UserPromptSubmit context and never fails', () => {
  const out = execFileSync('node', [script], { input: JSON.stringify({ prompt: 'set up GitHub Actions CI for this repo' }) });
  const json = JSON.parse(out.toString());
  assert.equal(json.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(json.hookSpecificOutput.additionalContext, /skarlet-kit:ci-cd/);
  assert.equal(execFileSync('node', [script], { input: 'not json' }).toString(), '');
  assert.equal(execFileSync('node', [script], { input: JSON.stringify({ prompt: 'ok' }) }).toString(), '');
});

const said = (...content) => JSON.stringify({ type: 'assistant', message: { content } });
const text = (t) => ({ type: 'text', text: t });

test('a short reply is routed by the question it answers', () => {
  const ask = (q) => () => [said({ type: 'tool_use', input: { ask: q } }), said(text('Nothing is pushed.'))];
  assert.deepEqual(matchReply('Yes, trace it', ask('Look into the slow drawing import next?')), ['performance']);
  assert.deepEqual(matchReply('go', () => [said(text('All done.\n\nShould I build the wake-word trainer next, or pause?'))]), ['ml-systems']);
});

test('the question is ignored for a no, a longer prompt, a prompt with its own topic, and text not typed', () => {
  const ask = () => [said({ type: 'tool_use', input: { ask: 'Push this and rebuild?' } })];
  for (const p of ['Not yet', 'no', 'NOT YET, CONTINUE BUILDING', 'what I would rather have is a list of everything that is left', '[Request interrupted by user]']) assert.deepEqual(matchReply(p, ask), [], p);
  assert.deepEqual(matchReply('fix the crash', ask), ['debugging']);
});

test('only the turn just answered counts, and unreadable rows are skipped', () => {
  const user = JSON.stringify({ type: 'user', message: { content: 'hi' } });
  assert.equal(lastQuestion([said({ type: 'tool_use', input: { ask: 'Deploy?' } }), user, said(text('ok')), user]), '');
  assert.equal(lastQuestion([said({ type: 'tool_use', input: { ask: 'Deploy?' } }), '{broken', user]), 'Deploy?');
  assert.deepEqual(matchReply('yes', () => []), []);
});

test('prompts missed in real sessions are routed', () => {
  for (const [p, skill] of [
    ['Trace the slowdown', 'performance'],
    ['but, async style of programming?', 'concurrency'],
    ['Fix the gate false pass', 'debugging'],
    ['also, code 7288 and 7288++ both get accepted', 'security-gate'],
    ['the app should start in tray always, I dont want it on taskbar', 'desktop-app'],
    ['the minimisation animation should be smoother', 'design-preferences'],
    ['I want LoRA', 'ml-systems'],
  ]) assert.ok(matchReply(p, () => []).includes(skill), p);
  assert.deepEqual(matchSkills('start the app so I can try push-to-talk'), []);
});

test('router script reads the question from the transcript', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'router-')), 't.jsonl');
  fs.writeFileSync(file, `${said({ type: 'tool_use', input: { ask: 'Put both speed fixes in?' } })}\n`);
  const script = fileURLToPath(new URL('../skill-router.mjs', import.meta.url));
  const go = (event) => execFileSync(process.execPath, [script], { input: JSON.stringify(event), encoding: 'utf8' });
  assert.match(go({ prompt: 'Yes, fix both', transcript_path: file }), /skarlet-kit:performance/);
  assert.equal(go({ prompt: 'Yes, fix both', transcript_path: `${file}.missing` }), '');
});

test('routes production, rollout, merge-loop, hashing and memory requests', () => {
  for (const [prompt, skill] of [
    ['do we need a load balancer for this?', 'architecture-review'],
    ['where should I host this app', 'architecture-review'],
    ['make it live', 'architecture-review'],
    ['which rollout should we use, canary or blue-green?', 'ci-cd'],
    ['only merge when all green checks are there', 'ci-cd'],
    ['should phone numbers be hashed or plain text?', 'security-gate'],
    ['this uses too much memory, what structure fits?', 'performance'],
  ]) assert.ok(matchSkills(prompt).includes(skill), `${prompt} -> ${matchSkills(prompt)}`);
});

test('requests that move money or bookings route to database-design', () => {
  for (const p of ['add refunds to the shop', 'customers top up a prepaid balance', 'stop double-booking the court', 'build a ledger for payments']) assert.ok(matchSkills(p).includes('database-design'), p);
  assert.ok(!matchSkills('balance the layout on both sides').includes('database-design'));
});

test('a request that points at a document is routed by the document', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'router-doc-'));
  const project = path.join(root, 'app');
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(project, 'docs', 'SPEC.md'), 'Users sign in with a password and get a token. An error is a JSON body.');
  fs.writeFileSync(path.join(project, 'docs', 'plain.md'), 'The error text is short.');
  fs.writeFileSync(path.join(project, 'README.md'), 'Users sign in with a password and get a token.');
  fs.writeFileSync(path.join(root, 'outside.md'), 'Users sign in with a password and get a token.');
  const go = (prompt) => matchDocument(prompt, project);
  assert.deepEqual(go('Build what docs/SPEC.md describes.'), ['security-gate']);
  assert.deepEqual(go('Build what docs/plain.md describes'), [], 'one word is chance');
  assert.deepEqual(go('Fix the typo in README.md'), []);
  assert.deepEqual(go('Build what ../outside.md describes'), []);
  assert.deepEqual(go('Build what docs/missing.md describes'), []);
  assert.deepEqual(matchDocument('Build what docs/SPEC.md describes.', undefined), []);
  const out = execFileSync(process.execPath, [script], { input: JSON.stringify({ prompt: 'Build what docs/SPEC.md describes.', cwd: project }), encoding: 'utf8' });
  assert.match(out, /skarlet-kit:security-gate/);
});
