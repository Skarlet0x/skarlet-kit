import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROUTES, matchSkills, reminder } from '../skill-router.mjs';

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
  assert.ok(many.length <= 4);
});

test('hook prints UserPromptSubmit context and never fails', () => {
  const out = execFileSync('node', [script], { input: JSON.stringify({ prompt: 'set up GitHub Actions CI for this repo' }) });
  const json = JSON.parse(out.toString());
  assert.equal(json.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(json.hookSpecificOutput.additionalContext, /skarlet-kit:ci-cd/);
  assert.equal(execFileSync('node', [script], { input: 'not json' }).toString(), '');
  assert.equal(execFileSync('node', [script], { input: JSON.stringify({ prompt: 'ok' }) }).toString(), '');
});
