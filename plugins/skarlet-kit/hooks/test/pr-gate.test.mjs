// Run: node --test plugins/skarlet-kit/hooks/test/pr-gate.test.mjs
// Covers the merge-gate scripts a project installs from skills/ci-cd/templates/scripts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../skills/ci-cd/templates');
const { findings, parseDiff, reasonFor } = await import('../../skills/ci-cd/templates/scripts/pr-integrity.mjs');
const { report } = await import('../../skills/ci-cd/templates/scripts/pr-review.mjs');

const file = (name, added = [], removed = [], status = 'changed') => ({ file: name, added, removed, status });
const kinds = (...files) => findings(files).map((f) => f.kind);

test('a diff is read per file, with content lines that look like headers', () => {
  const files = parseDiff('diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,2 @@\n-old\n+new\n+++ counter\ndiff --git a/t.md b/t.md\ndeleted file mode 100644\n@@ -1 +0,0 @@\n-x\n');
  assert.deepEqual(files, [file('src/a.js', ['new', '++ counter'], ['old']), file('t.md', [], ['x'], 'deleted')]);
});

test('a sound change has no findings', () => {
  assert.deepEqual(kinds(file('src/a.js', ['return 2']), file('test/a.test.js', ['assert.equal(f(), 2)'])), []);
  assert.deepEqual(kinds(file('docs/x.md', ['text'])), []);
  assert.deepEqual(kinds(file('src/old.js', [], ['x'], 'deleted')), []);
  assert.deepEqual(kinds(file('src/a.js', ['x']), file('test/b.test.js', ['expect(1).toBe(1)']), file('test/a.test.js', [], ['expect(1).toBe(1)'])), [], 'a moved test is not a lost one');
});

test('each way to weaken the safety net is found', () => {
  assert.deepEqual(kinds(file('src/a.js', ['x'])), ['no-tests']);
  assert.deepEqual(kinds(file('test/a.test.js', [], ['expect(a).toBe(1)'])), ['tests']);
  assert.deepEqual(kinds(file('test/a.test.js', ['it.skip("a", () => {'])), ['tests']);
  assert.ok(kinds(file('tests/test_a.py', [], ['x = 1'], 'deleted')).includes('tests'));
  assert.deepEqual(kinds(file('src/__snapshots__/a.snap', ['b'], ['a'])), ['tests']);
  assert.deepEqual(kinds(file('src/a.ts', ['// @ts-ignore']), file('src/a.test.ts', ['expect(1).toBe(1)'])), ['suppressions']);
  assert.deepEqual(kinds(file('.github/workflows/pr-gate.yml', ['x'])), ['gates']);
});

test('only a real reason under the right heading accepts a finding', () => {
  assert.ok(reasonFor('tests', 'What\n\n**Test changes:** rounding moved to money.test.ts'));
  assert.equal(reasonFor('tests', 'Test changes: ok'), null);
  assert.equal(reasonFor('tests', 'No tests: this only renames a variable'), null);
  assert.equal(reasonFor('gates', undefined), null);
});

test('ci-ok passes only when every job succeeded or may be skipped', () => {
  const ok = (needs, skip = '') => spawnSync(process.execPath, [path.join(TEMPLATES, 'scripts/ci-ok.mjs')], { env: { ...process.env, NEEDS: JSON.stringify(needs), MAY_SKIP: skip } }).status;
  const result = (r) => ({ result: r });
  assert.equal(ok({ test: result('success'), review: result('success') }), 0);
  assert.equal(ok({ test: result('success'), review: result('skipped') }), 1);
  assert.equal(ok({ test: result('success'), review: result('skipped') }, 'integrity,review'), 0);
  assert.equal(ok({ test: result('cancelled') }, 'test'), 1);
  assert.equal(ok({}), 1);
});

test('the workflow feeds every job into ci-ok and pins every action', () => {
  const text = fs.readFileSync(path.join(TEMPLATES, 'workflows/pr-gate.yml'), 'utf8');
  const jobs = [...text.slice(text.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  const needs = /ci-ok:[\s\S]*?needs: \[([^\]]+)\]/.exec(text)[1].split(',').map((s) => s.trim());
  assert.deepEqual(needs, jobs.filter((j) => j !== 'ci-ok'));
  for (const [, ref] of text.matchAll(/uses: \S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
});

test('a review that cannot run is no verdict, never a pass', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-review-'));
  const r = spawnSync(process.execPath, [path.join(TEMPLATES, 'scripts/pr-review.mjs'), '--dir', out, '--base', 'a', '--head', 'b', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), /no verdict/);
});

test('the report names what blocks, when it happens and the fix', () => {
  const f = { file: 'a.js', line: 3, severity: 'blocker', title: 'Ids repeat', scenario: 'delete, then add', fix: 'use a counter' };
  const text = report({ blockers: [f], refuted: [], notes: [], requirements: [{ text: 'delete works', met: true }] }, 'abcdef1234567');
  assert.match(text, /1 to fix before merging[\s\S]*Ids repeat[\s\S]*a\.js:3[\s\S]*delete, then add[\s\S]*use a counter/);
});
