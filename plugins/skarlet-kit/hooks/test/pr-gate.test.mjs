// Run: node --test plugins/skarlet-kit/hooks/test/pr-gate.test.mjs
// Covers the merge-gate scripts a project installs from skills/ci-cd/templates/scripts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../skills/ci-cd/templates');
const { changedScripts, findings, parseDiff, reasonFor } = await import('../../skills/ci-cd/templates/scripts/pr-integrity.mjs');
const { hollow, readable, report, safe } = await import('../../skills/ci-cd/templates/scripts/pr-review.mjs');
const { merged, wantedRuleset } = await import('../../skills/ci-cd/templates/scripts/setup-repo.mjs');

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

test('more ways to skip a test or loosen a setting are found', () => {
  assert.deepEqual(kinds(file('test/a.test.js', ['it.skip.each([1])("a", () => {'])), ['tests']);
  assert.deepEqual(kinds(file('tests/test_a.py', ['    pytest.skip("later")'])), ['tests']);
  for (const name of ['CLAUDE.md', '.gitattributes', '.claude/settings.json', '.gitleaksignore']) assert.deepEqual(kinds(file(name, ['x'])), ['gates'], name);
  assert.deepEqual(kinds(file('pyproject.toml', ['addopts = "-k fast"'])), ['gates']);
  assert.deepEqual(kinds(file('pyproject.toml', ['version = "1.2.0"'])), []);
  const pkg = (scripts) => JSON.stringify({ scripts });
  assert.deepEqual(changedScripts(pkg({ ci: 'vitest', dev: 'vite' }), pkg({ ci: 'true', dev: 'vite', docs: 'x' })), ['ci']);
  assert.deepEqual(changedScripts('', pkg({ ci: 'vitest' })), []);
});

test('a Dependabot update of pinned actions needs no reason, anything else in the workflow does', () => {
  const pin = (name, c) => `      - uses: ${name}@${c.repeat(40)} # v1`;
  const flow = (added, removed) => findings([file('.github/workflows/a.yml', added, removed)], { dependabot: true }).length;
  assert.equal(flow([pin('actions/checkout', 'a')], [pin('actions/checkout', 'b')]), 0);
  assert.equal(flow([pin('evil/checkout', 'a')], [pin('actions/checkout', 'b')]), 1);
  assert.equal(flow([pin('actions/checkout', 'a'), '      - run: true'], [pin('actions/checkout', 'b')]), 1);
  assert.equal(findings([file('.github/workflows/a.yml', [pin('actions/checkout', 'a')], [pin('actions/checkout', 'b')])]).length, 1, 'only for Dependabot');
});

// A repository with one commit; `change` edits it, and the script judges the difference.
function integrity(change, script = path.join(TEMPLATES, 'scripts/pr-integrity.mjs')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integrity-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  git('init', '-q', '-b', 'main');
  write('src/a.js', 'export const a = 1;\n');
  write('test/a.test.js', 'expect(a).toBe(1);\nexpect(b).toBe(2);\n');
  write('test/prüfung.test.js', 'expect(c).toBe(3);\n');
  write('package.json', '{"scripts":{"ci":"vitest run"}}');
  git('add', '-A');
  git('commit', '-qm', 'base');
  change({ write, remove: (name) => fs.rmSync(path.join(dir, name)) });
  git('add', '-A');
  git('commit', '-qm', 'change');
  const r = spawnSync(process.execPath, [script, 'HEAD~1', 'HEAD'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PR_BODY: '', DEPENDABOT_ONLY: '' } });
  return { status: r.status, out: r.stdout };
}

test('a pull request cannot hide a change behind attributes, a file name or a script', () => {
  const hidden = integrity(({ write }) => {
    write('.gitattributes', '* -diff\n');
    write('src/a.js', '// eslint-disable\nexport const a = 2;\n');
    write('test/a.test.js', 'expect(a).toBe(1);\n');
  });
  assert.equal(hidden.status, 1);
  for (const kind of ['gates', 'tests', 'suppressions']) assert.match(hidden.out, new RegExp(`OPEN +\\[${kind}\\]`));
  const name = integrity(({ remove }) => remove('test/prüfung.test.js'));
  assert.equal(name.status, 1);
  assert.match(name.out, /prüfung\.test\.js deleted/);
  assert.match(integrity(({ write }) => write('package.json', '{"scripts":{"ci":"true"}}')).out, /OPEN +\[gates\] package\.json/);
});

test('the scripts also run when they are started through a link', () => {
  const link = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'linked-')), 'scripts');
  fs.symlinkSync(path.join(TEMPLATES, 'scripts'), link, 'junction');
  const r = integrity(({ remove }) => remove('test/a.test.js'), path.join(link, 'pr-integrity.mjs'));
  assert.equal(r.status, 1);
  assert.match(r.out, /a\.test\.js deleted/);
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
  const text = fs.readFileSync(path.join(TEMPLATES, 'workflows/pr-gate.yml'), 'utf8').replace(/\r\n/g, '\n');
  const jobs = [...text.slice(text.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  const needs = /ci-ok:[\s\S]*?needs: \[([^\]]+)\]/.exec(text)[1].split(',').map((s) => s.trim());
  assert.deepEqual(needs, jobs.filter((j) => j !== 'ci-ok'));
  for (const [, ref] of text.matchAll(/uses: \S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
});

test('the gate runs only for pull requests into the protected branch, with the scripts of that branch', () => {
  const text = fs.readFileSync(path.join(TEMPLATES, 'workflows/pr-gate.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(text, /pull_request:\n(?: +#.*\n)* +branches: \[main\]/);
  assert.doesNotMatch(text, /\|\| script=/, 'no fallback to the scripts of the pull request');
  assert.doesNotMatch(text, /export \w+="\$\(/, 'export hides a failed command');
});

test('a review that cannot run is no verdict, never a pass', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-review-'));
  const r = spawnSync(process.execPath, [path.join(TEMPLATES, 'scripts/pr-review.mjs'), '--dir', out, '--base', 'a', '--head', 'b', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), /no verdict/);
});

test('the diff names lockfiles and binaries, and prints every source file', () => {
  const part = (name, body) => `diff --git a/${name} b/${name}\n@@ -1 +1 @@\n+${body}\n`;
  const { text, names } = readable(part('package-lock.json', 'x'.repeat(5000)) + part('logo.png', 'a\0b') + part('src/a.js', 'evil()\0'));
  assert.deepEqual(names, ['package-lock.json', 'logo.png', 'src/a.js']);
  assert.ok(text.length < 1000);
  assert.match(text, /lockfile[\s\S]*binary file[\s\S]*evil\(\)/);
});

test('a review that opened no changed file or no requirement is not a review', () => {
  const r = (opened, requirements = [{}]) => ({ opened, requirements });
  assert.equal(hollow(r(['C:\\x\\pr\\src\\a.js']), ['src/a.js'], 'Adds a'), null);
  assert.match(hollow(r([]), ['src/a.js'], 'Adds a'), /0 of 1 changed files/);
  assert.match(hollow(r(['/x/a.js']), ['a.js', 'b.js', 'c.js'], ''), /1 of 3/);
  assert.equal(hollow(r(['/x/a.js', '/x/b.js']), ['a.js', 'b.js', 'c.js'], ''), null);
  assert.match(hollow(r(['src/a.js'], []), ['src/a.js'], 'Adds a'), /no requirement/);
  assert.equal(hollow(r([], []), [], ''), null, 'a change that only deletes files has none to open');
});

test('credentials and remote images never reach the posted report', () => {
  process.env.ANTHROPIC_API_KEY = 'odd-shaped-value';
  const text = safe(`a odd-shaped-value b ${['sk', 'ant', 'x'.repeat(24)].join('-')} ![p](https://example.invalid/p.png)`);
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(text, 'a [removed] b [removed] [p](https://example.invalid/p.png)');
});

test('applying the ruleset again keeps what a team added', () => {
  const wanted = wantedRuleset({ ownMerge: false });
  const live = structuredClone(wanted);
  live.id = 7;
  live.bypass_actors = [{ actor_id: 1, actor_type: 'Team' }];
  live.rules.push({ type: 'required_signatures' });
  const params = (set, type) => set.rules.find((r) => r.type === type).parameters;
  Object.assign(params(live, 'pull_request'), { required_approving_review_count: 2, require_code_owner_review: true, required_review_thread_resolution: false });
  params(live, 'required_status_checks').required_status_checks = [{ context: 'compliance' }];
  const next = merged(live, wanted);
  assert.equal(params(next, 'pull_request').required_approving_review_count, 2);
  assert.equal(params(next, 'pull_request').require_code_owner_review, true);
  assert.equal(params(next, 'pull_request').required_review_thread_resolution, true, 'a loosened setting is tightened again');
  assert.deepEqual(params(next, 'required_status_checks').required_status_checks.map((c) => c.context), ['compliance', 'ci-ok']);
  assert.ok(next.rules.some((r) => r.type === 'required_signatures'));
  assert.deepEqual(next.bypass_actors, live.bypass_actors);
  assert.equal(merged(null, wanted), wanted);
});

test('the report names what blocks, when it happens and the fix', () => {
  const f = { file: 'a.js', line: 3, severity: 'blocker', title: 'Ids repeat', scenario: 'delete, then add', fix: 'use a counter' };
  const text = report({ blockers: [f], refuted: [], notes: [], requirements: [{ text: 'delete works', met: true }] }, 'abcdef1234567');
  assert.match(text, /1 to fix before merging[\s\S]*Ids repeat[\s\S]*a\.js:3[\s\S]*delete, then add[\s\S]*use a counter/);
});
