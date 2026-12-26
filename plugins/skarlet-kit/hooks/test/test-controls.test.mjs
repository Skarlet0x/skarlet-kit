// Run: node --test plugins/skarlet-kit/hooks/test/test-controls.test.mjs
// Covers the session ledger, the stop-time test check, the untested-push gate and the test-weakening guard.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'skarlet-kit-controls-'));
process.env.CLAUDE_PLUGIN_DATA = DATA;

const HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { handle } = await import('../work-ledger.mjs');
const gate = await import('../test-gate.mjs');
const guard = await import('../test-guard.mjs');
const { unreviewed, untested, testFailed, classify, TEST_COMMAND } = await import('../lib/ledger.mjs');

let sid;
let n = 0;
beforeEach(() => {
  sid = `s${process.pid}x${n++}`;
});

const edit = (file, agent) => handle({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: file }, agent_id: agent });
const run = (command, stdout, extra = {}) =>
  handle({ session_id: sid, tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '' }, ...extra });

test('classify separates code, tests and other files', () => {
  assert.equal(classify('/r/src/app.py'), 'code');
  assert.equal(classify('/r/tests/test_app.py'), 'test');
  assert.equal(classify('C:\\r\\src\\cart.test.ts'), 'test');
  assert.equal(classify('/r/app/src/test/java/a/CartTest.kt'), 'test');
  assert.equal(classify('/r/README.md'), 'other');
  assert.equal(classify('/r/package.json'), 'other');
});

test('test commands are recognised across runners, other commands are not', () => {
  for (const cmd of ['pytest -q', 'npm test', 'pnpm run test:unit', 'npx vitest run', 'node --test a.test.mjs', 'cargo test', 'go test ./...', './gradlew testDebugUnitTest', 'uv run pytest', 'cd app && npm run e2e']) {
    assert.ok(TEST_COMMAND.test(cmd), cmd);
  }
  for (const cmd of ['npm install', 'git status', 'ls tests', 'cat test_app.py', 'npm run build']) {
    assert.ok(!TEST_COMMAND.test(cmd), cmd);
  }
});

test('failure output is recognised', () => {
  assert.ok(testFailed('===== 2 failed, 10 passed in 1.2s ====='));
  assert.ok(testFailed('ℹ pass 9\nℹ fail 1'));
  assert.ok(testFailed('test result: FAILED. 3 passed; 1 failed'));
  assert.ok(!testFailed('===== 12 passed in 1.2s ====='));
  assert.ok(!testFailed('ℹ pass 9\nℹ fail 0'));
});

test('a code edit stays untested until a passing run follows it', () => {
  assert.equal(untested(sid), null);
  edit('/r/src/app.py');
  assert.deepEqual(untested(sid).files, ['/r/src/app.py']);
  run('pytest', '3 passed');
  assert.equal(untested(sid), null);
});

test('a failing run after the edit is reported and does not clear it', () => {
  edit('/r/src/app.py');
  run('pytest -q', '1 failed, 2 passed');
  assert.equal(untested(sid).failedAfter, 'pytest -q');
  handle({ session_id: sid, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm test' }, error: 'Exit code 1' });
  assert.equal(untested(sid).failedAfter, 'npm test');
});

test('documentation edits, background runs and interrupted runs are not recorded', () => {
  edit('/r/docs/ARCHITECTURE.md');
  assert.equal(untested(sid), null);
  edit('/r/src/app.ts');
  run('npm test', 'all passed', { tool_input: { command: 'npm test', run_in_background: true } });
  handle({ session_id: sid, tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: '', interrupted: true } });
  assert.ok(untested(sid));
});

test('a throwaway script outside any repository needs no test, a file in another repository does', () => {
  const [work, other] = [repo('feat/x'), repo('feat/y')];
  const scratch = fs.mkdtempSync(path.join(DATA, 'scratch-'));
  const write = (file, cwd) => handle({ session_id: sid, tool_name: 'Write', tool_input: { file_path: file }, cwd });
  write(path.join(scratch, 'probe.mjs'), work);
  assert.equal(untested(sid), null);
  write(path.join(other, 'lib', 'a.py'), work);
  assert.deepEqual(untested(sid).files.map((f) => path.basename(f)), ['a.py']);
  write(path.join(scratch, 'app.mjs'), scratch);
  assert.equal(untested(sid).files.length, 2, 'a project without git still gets the check');
});

test('code put back to what a run already passed on is tested, any other content is not', () => {
  const dir = repo('feat/restore');
  const app = path.join(dir, 'app.py');
  const other = path.join(dir, 'other.py');
  const rewrite = (file, content, later) => {
    fs.writeFileSync(file, content);
    touch(file, later);
  };
  handle({ session_id: sid, hook_event_name: 'SessionStart' });
  // Reason: a second after the start, because a file written in the same millisecond can count as older than it.
  rewrite(app, 'limit = 5', 1000);
  run('pytest', '3 passed', { cwd: dir });
  assert.equal(untested(sid, undefined, dir), null);
  rewrite(app, 'limit = 0', 5000);
  run('pytest', '1 failed, 2 passed', { cwd: dir });
  assert.deepEqual(untested(sid, undefined, dir).files.map((f) => path.basename(f)), ['app.py'], 'still broken');
  rewrite(app, 'limit = 5', 9000);
  assert.equal(untested(sid, undefined, dir), null, 'back to what passed');
  rewrite(other, 'x = 1', 9000);
  assert.deepEqual(untested(sid, undefined, dir).files.map((f) => path.basename(f)), ['other.py'], 'a file no run has seen');
  rewrite(app, 'limit = 7', 9000);
  touch(other, -HOUR);
  run('pytest', '3 passed', { cwd: dir });
  rewrite(app, 'limit = 5', 20000);
  assert.deepEqual(untested(sid, undefined, dir).files.map((f) => path.basename(f)), ['app.py'], 'an older version than the last one that passed');
});

test('the stop check asks for the full report again', () => {
  edit('src/a.py');
  assert.match(gate.decide({ session_id: sid, hook_event_name: 'Stop' }).reason, /complete report again/);
});

test('stop check blocks once per edit, then lets the agent stop', () => {
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop' }), null);
  edit('/r/src/app.py');
  const out = gate.decide({ session_id: sid, hook_event_name: 'Stop', cwd: '/r' });
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /src[\\/]app\.py/);
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop', cwd: '/r' }), null);
  edit('/r/src/other.py');
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop' }).decision, 'block');
});

test('stop check respects stop_hook_active', () => {
  edit('/r/src/app.py');
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop', stop_hook_active: true }), null);
});

test('subagent stop check looks only at that subagent\'s edits', () => {
  edit('/r/src/app.py', 'agent-a');
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'SubagentStop', agent_id: 'agent-b' }), null);
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'SubagentStop', agent_id: 'agent-a' }).decision, 'block');
});

test('stop check names a failing run', () => {
  edit('/r/src/app.py');
  run('pytest', '1 failed');
  assert.match(gate.decide({ session_id: sid, hook_event_name: 'Stop' }).reason, /failed \(pytest\)/);
});

function testFile(content) {
  const dir = fs.mkdtempSync(path.join(DATA, 'guard-'));
  const file = path.join(dir, 'tests', 'test_cart.py');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, content);
  return file;
}

const pre = (tool_input) => guard.decide({ session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input });

test('guard stops an edit that removes assertions from a test', () => {
  const out = pre({ file_path: '/r/tests/test_cart.py', old_string: '    assert total == 3\n    assert count == 1\n', new_string: '    assert total\n' });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /removes 1 assertion/);
});

test('guard counts assert.method() calls, not only bare assert', () => {
  const out = pre({ file_path: '/r/tests/cart.test.mjs', old_string: 'assert.equal(a, 1);\nassert.strict.equal(b, 2);', new_string: '' });
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /removes 2 assertions/);
});

test('guard stops an edit that adds a skip or focus marker', () => {
  const js = pre({ file_path: '/r/src/cart.test.ts', old_string: 'it("adds", () => {', new_string: 'it.skip("adds", () => {' });
  assert.match(js.hookSpecificOutput.permissionDecisionReason, /adds 1 skip or focus marker/);
  const py = pre({ file_path: '/r/tests/test_cart.py', old_string: 'def test_a():', new_string: '@pytest.mark.xfail\ndef test_a():' });
  assert.equal(py.hookSpecificOutput.permissionDecision, 'deny');
  const kt = pre({ file_path: '/r/app/src/test/java/CartTest.kt', old_string: '@Test', new_string: '@Disabled\n@Test' });
  assert.equal(kt.hookSpecificOutput.permissionDecision, 'deny');
});

test('guard stays quiet for added assertions, product code and comments', () => {
  assert.equal(pre({ file_path: '/r/tests/test_cart.py', old_string: 'assert a == 1', new_string: 'assert a == 1\nassert b == 2' }), null);
  assert.equal(pre({ file_path: '/r/src/cart.py', old_string: 'assert x', new_string: '' }), null);
  assert.equal(pre({ file_path: '/r/tests/test_cart.py', old_string: '# assert a == 1\nassert b == 2', new_string: 'assert b == 2' }), null);
  assert.equal(pre({ file_path: '/r/src/cart.test.ts', old_string: 'const s = "it.skip(";', new_string: 'const s = "it.only(";' }), null);
});

test('guard compares a whole-file write with the file on disk', () => {
  const file = testFile('def test_a():\n    assert a == 1\n    assert b == 2\n');
  const out = guard.decide({ session_id: sid, tool_name: 'Write', tool_input: { file_path: file, content: 'def test_a():\n    assert a == 1\n' } });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(guard.decide({ tool_name: 'Write', tool_input: { file_path: file + '.new.py', content: 'def test_a():\n    pass\n' } }), null);
});

test('guard covers every edit of a MultiEdit', () => {
  const out = pre({ file_path: '/r/tests/test_cart.py', edits: [{ old_string: 'x = 1', new_string: 'x = 2' }, { old_string: 'assert x == 1', new_string: '' }] });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
});

function repo(branch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-gate-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', branch);
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

function push(command, cwd, env = {}) {
  const result = spawnSync(process.execPath, [path.join(HOOKS, 'git-guard.mjs')], {
    input: JSON.stringify({ session_id: sid, tool_input: { command }, cwd }),
    encoding: 'utf8',
    env: { CLAUDE_PLUGIN_OPTION_REVIEW_GATE: 'false', ...process.env, SKARLET_KIT_SKIP_GIT_GUARD: '', SKARLET_KIT_ALLOW_UNTESTED_PUSH: '', CLAUDE_PLUGIN_OPTION_PUSH_GATE: '', ...env },
  });
  return result.status;
}

test('push of a feature branch is blocked while code is untested', () => {
  const dir = repo('feat/x');
  assert.equal(push('git push -u origin feat/x', dir), 0);
  edit(path.join(dir, 'src', 'app.py'));
  assert.equal(push('git push -u origin feat/x', dir), 2);
  run('pytest', '4 passed');
  assert.equal(push('git push -u origin feat/x', dir), 0);
});

test('push gate escapes: env, plugin option, branch deletion and tags', () => {
  const dir = repo('feat/x');
  edit(path.join(dir, 'src', 'app.py'));
  assert.equal(push('git push', dir, { SKARLET_KIT_ALLOW_UNTESTED_PUSH: '1' }), 0);
  assert.equal(push('git push', dir, { CLAUDE_PLUGIN_OPTION_PUSH_GATE: 'false' }), 0);
  assert.equal(push('git push origin --delete old-branch', dir), 0);
  assert.equal(push('git push origin --tags', dir), 0);
});

function spawnHook(name, input, env = {}) {
  return spawnSync(process.execPath, [path.join(HOOKS, name)], { input, encoding: 'utf8', env: { ...process.env, ...env } });
}

test('the hook scripts end quietly on bad input', () => {
  for (const name of ['work-ledger.mjs', 'test-gate.mjs', 'test-guard.mjs']) {
    for (const input of ['', 'not json', '{}', '{"session_id": 5}']) {
      const r = spawnHook(name, input);
      assert.equal(r.status, 0, `${name} ${input}`);
      assert.equal(r.stdout, '', `${name} ${input}`);
    }
  }
});

test('end to end: ledger and stop check through their scripts, and the off switch', () => {
  const event = (o) => JSON.stringify({ session_id: sid, ...o });
  spawnHook('work-ledger.mjs', event({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: '/r/src/a.rs', content: '' } }));
  const off = spawnHook('test-gate.mjs', event({ hook_event_name: 'Stop' }), { CLAUDE_PLUGIN_OPTION_TEST_GATE: 'off' });
  assert.equal(off.stdout, '');
  const on = spawnHook('test-gate.mjs', event({ hook_event_name: 'Stop' }));
  assert.equal(JSON.parse(on.stdout).decision, 'block');
  const ask = spawnHook('test-guard.mjs', event({ tool_name: 'Edit', tool_input: { file_path: '/r/tests/test_a.py', old_string: 'assert a == 1', new_string: '' } }));
  assert.equal(JSON.parse(ask.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const quiet = spawnHook('test-guard.mjs', event({ tool_name: 'Edit', tool_input: { file_path: '/r/tests/test_a.py', old_string: 'assert a == 1', new_string: '' } }), { CLAUDE_PLUGIN_OPTION_TEST_GUARD: 'no' });
  assert.equal(quiet.stdout, '');
});

test('PowerShell runs and failures count like Bash', () => {
  edit('/r/src/app.py');
  run('npm test', '1 failed', { tool_name: 'PowerShell' });
  assert.equal(untested(sid).failedAfter, 'npm test');
  run('npm test', '3 passed', { tool_name: 'PowerShell' });
  assert.equal(untested(sid), null);
});

test('hooks that watch shell commands match both shells', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8'));
  const shell = Object.values(hooks).flat().filter((h) => /Bash|PowerShell/.test(h.matcher ?? ''));
  assert.equal(shell.length, 3);
  for (const h of shell) assert.equal(h.matcher, 'Bash|PowerShell');
});

function workspace(files) {
  const dir = fs.mkdtempSync(path.join(DATA, 'ws-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

test('a passing run limited to unrelated test files does not cover an edit', () => {
  const dir = workspace({ 'tests/date.test.js': "import '../src/date.js'", 'tests/checkout.test.js': "import '../src/cart.js'" });
  const cart = path.join(dir, 'src', 'cart.js');
  edit(cart);
  run('node --test tests/date.test.js', 'pass 3', { cwd: dir });
  assert.deepEqual(untested(sid).files, [cart]);
  run('node --test tests/checkout.test.js', 'pass 3', { cwd: dir });
  assert.equal(untested(sid), null);
});

test('a run without file names, or naming a file that cannot be read, covers everything', () => {
  edit('/r/src/cart.js');
  run('node --test', 'pass 3', { cwd: '/r' });
  assert.equal(untested(sid), null);
  edit('/r/src/cart.js');
  run('node --test tests/gone.test.js', 'pass 3', { cwd: '/r' });
  assert.equal(untested(sid), null);
});

const HOUR = 3600 * 1000;
function touch(file, offset) {
  const at = new Date(Date.now() + offset);
  fs.utimesSync(file, at, at);
}

test('files changed through the shell are untested until a pass follows, committed or not', () => {
  const dir = repo('feat/x');
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'old.py'), 'x = 1');
  touch(path.join(dir, 'old.py'), -HOUR);
  handle({ session_id: sid, hook_event_name: 'SessionStart' });
  assert.equal(untested(sid, undefined, dir), null, 'a file older than the session is not this session\'s edit');
  fs.writeFileSync(path.join(dir, 'app.py'), 'x = 2');
  touch(path.join(dir, 'app.py'), 1000);
  assert.deepEqual(untested(sid, undefined, dir).files.map((f) => path.basename(f)), ['app.py']);
  git('add', '-A');
  git('commit', '-qm', 'x');
  assert.equal(push('git push -u origin feat/x', dir), 2);
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop', cwd: dir }).decision, 'block');
  assert.equal(gate.decide({ session_id: sid, hook_event_name: 'Stop', cwd: dir }), null, 'blocks once');
  touch(path.join(dir, 'app.py'), -1000);
  run('pytest', '3 passed');
  assert.equal(push('git push -u origin feat/x', dir), 0);
});

const post = (before, after, file = '/r/tests/cart.test.js') =>
  guard.note({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file, old_string: before, new_string: after } });

test('guard notes a changed expectation, a vaguer check, a wider tolerance and a swallowed failure', () => {
  assert.match(post('expect(total).toBe(90)', 'expect(total).toBe(100)'), /different expectation.*90.*100/);
  assert.match(post('expect(total).toBe(90)', 'expect(total).toBeDefined()'), /vaguer check/);
  assert.match(post('expect(x).toBeCloseTo(1.5, 5)', 'expect(x).toBeCloseTo(1.5, 0)'), /different tolerance/);
  assert.match(post('expect(f()).toBe(1)', 'try { expect(f()).toBe(1) } catch {}'), /swallowed/);
  assert.match(post('assert total == 90', 'assert total == 100', '/r/tests/test_a.py'), /different expectation/);
  assert.match(post('assert total == 90', 'assert total is not None', '/r/tests/test_a.py'), /vaguer check/);
  assert.match(post('assert.equal(total, 90)', 'assert.equal(total, 100)'), /different expectation/);
});

test('guard stays quiet when a test is added, moved, renamed around or made stricter', () => {
  assert.equal(post('expect(a).toBe(1)', 'expect(a).toBe(1)\nexpect(b).toBe(2)'), null);
  assert.equal(post('  expect(a).toBe(1)', '    expect(a).toBe(1)'), null);
  assert.equal(post('it("a", () => { \nexpect(a).toBe(1)', 'it("b", () => { \nexpect(a).toBe(1)'), null);
  assert.equal(post('assert drawn(a) == {"x": 1, "y": 2}', 'assert drawn(a) == {"x": 1,\n  "y": 2}', '/r/tests/test_a.py'), null);
  assert.equal(post('self.assertFalse(again.ok)', 'self.assertFalse(again.ok, when)', '/r/tests/test_a.py'), null);
  assert.equal(post('expect(a).toBeDefined()', 'expect(a).toBe(1)'), null);
  assert.equal(post('expect(a).toBe(1)', 'expect(a).toBe(2)', '/r/src/cart.js'), null);
});

test('guard script sends the note after the edit and never asks there', () => {
  const r = spawnHook('test-guard.mjs', JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: '/r/tests/test_a.py', content: 'assert a == 2' }, tool_response: { originalFile: 'assert a == 1' } }));
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.match(out.additionalContext, /different expectation/);
  assert.equal(out.permissionDecision, undefined);
});

test('guard lets the same edit through the second time, and stops a different one', () => {
  const event = (old_string) => ({ session_id: sid, tool_name: 'Edit', tool_input: { file_path: '/r/tests/test_cart.py', old_string, new_string: '' } });
  assert.equal(guard.decide(event('assert a == 1')).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(guard.decide(event('assert a == 1')), null);
  assert.equal(guard.decide(event('assert b == 1')).hookSpecificOutput.permissionDecision, 'deny');
});

const reviewed = (agent_type = 'skarlet-kit:code-reviewer') => handle({ session_id: sid, hook_event_name: 'SubagentStop', agent_id: 'r1', agent_type });

test('code needs a review once before a push; fixing the findings does not need another', () => {
  edit('/r/src/app.py');
  edit('/r/tests/test_app.py');
  assert.deepEqual(unreviewed(sid), ['/r/src/app.py']);
  reviewed('Explore');
  assert.equal(unreviewed(sid).length, 1, 'only a review agent counts');
  reviewed();
  edit('/r/src/app.py');
  assert.deepEqual(unreviewed(sid), []);
  edit('/r/src/new.py');
  assert.deepEqual(unreviewed(sid), ['/r/src/new.py'], 'a file first changed after the review was not in it');
});

test('a successful push starts a new round of review, a failed one does not', () => {
  edit('/r/src/app.py');
  reviewed();
  handle({ session_id: sid, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'git push' } });
  edit('/r/src/app.py');
  assert.deepEqual(unreviewed(sid), []);
  handle({ session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git -C /r push -u origin feat/x' }, tool_response: { stdout: '' } });
  edit('/r/src/app.py');
  assert.deepEqual(unreviewed(sid), ['/r/src/app.py']);
});

const did = (command, cwd) => handle({ session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: '' }, cwd });

test('only a push of this repository\'s code starts a new round', () => {
  const dir = repo('feat/x');
  const app = path.join(dir, 'app.py');
  edit(app);
  for (const line of ['git push --tags', 'git push origin --delete old', 'git commit -m "block git push until reviewed"', 'git push --dry-run']) did(line, dir);
  did('git push', repo('feat/y'));
  assert.deepEqual(unreviewed(sid, dir), [app]);
  did('git push -u origin feat/x', dir);
  assert.deepEqual(unreviewed(sid, dir), []);
});

test('a push is judged on the files of its own repository', () => {
  const dir = repo('feat/x');
  edit(path.join(repo('feat/y'), 'probe.py'));
  assert.equal(push('git push', dir, { CLAUDE_PLUGIN_OPTION_REVIEW_GATE: '' }), 0);
  edit(path.join(dir, 'app.py'));
  assert.equal(push('git push', dir), 2);
});

test('a shell change after a tool edit was tested, and one from before a resume, still count', () => {
  const dir = repo('feat/x');
  const app = path.join(dir, 'app.py');
  handle({ session_id: sid, hook_event_name: 'SessionStart' });
  fs.writeFileSync(app, 'x = 1');
  touch(app, -1000);
  edit(app);
  run('pytest', '3 passed');
  assert.equal(untested(sid, undefined, dir), null);
  touch(app, 1000);
  assert.deepEqual(untested(sid, undefined, dir).files.map((f) => path.basename(f)), ['app.py']);
  handle({ session_id: sid, hook_event_name: 'SessionStart', source: 'resume' });
  assert.ok(untested(sid, undefined, dir));
});

test('a review covers the shell changes it could see, and a plan review covers none', () => {
  const dir = repo('feat/x');
  handle({ session_id: sid, hook_event_name: 'SessionStart' });
  const change = (name) => {
    fs.writeFileSync(path.join(dir, name), 'x = 1');
    touch(path.join(dir, name), 1000);
  };
  const review = (agent_type) => handle({ session_id: sid, hook_event_name: 'SubagentStop', agent_id: 'r', agent_type, cwd: dir });
  const names = () => unreviewed(sid, dir).map((f) => path.basename(f));
  review('skarlet-kit:code-reviewer');
  change('a.py');
  assert.deepEqual(names(), ['a.py'], 'a review from before the code says nothing about it');
  review('skarlet-kit:architecture-reviewer');
  assert.deepEqual(names(), ['a.py']);
  review('skarlet-kit:code-reviewer');
  assert.deepEqual(names(), []);
  change('b.py');
  assert.deepEqual(names(), ['b.py']);
});

test('guard lets an edit pass when it cannot remember that it stopped it', () => {
  const event = { tool_name: 'Edit', tool_input: { file_path: '/r/tests/test_cart.py', old_string: 'assert a == 1', new_string: '' } };
  assert.equal(guard.decide(event), null);
});

test('git-guard blocks an unreviewed push, and the option turns that off', () => {
  const dir = repo('feat/x');
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  edit(path.join(dir, 'src', 'app.py'));
  run('pytest', '3 passed');
  const push = (env = {}, cwd = dir) => spawnSync(process.execPath, [path.join(HOOKS, 'git-guard.mjs')], {
    input: JSON.stringify({ session_id: sid, tool_name: 'Bash', tool_input: { command: 'git push origin feat/x' }, cwd }),
    encoding: 'utf8', env: { ...process.env, SKARLET_KIT_SKIP_GIT_GUARD: '', ...env },
  });
  const blocked = push();
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /no review has looked at/);
  assert.equal(push({ CLAUDE_PLUGIN_OPTION_REVIEW_GATE: 'false' }).status, 0);
  // The review job on the pull request takes over, once it is on the protected branch of the server.
  const flow = path.join(dir, '.github', 'workflows', 'gate.yml');
  fs.mkdirSync(path.dirname(flow), { recursive: true });
  const publish = (text) => {
    fs.writeFileSync(flow, text);
    git('add', '-A');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'gate');
  };
  publish('on:\n  pull_request:\njobs:\n  review:\n    steps:\n      - run: node pr-review.mjs\n');
  assert.equal(push().status, 2, 'a workflow that is only in this push has reviewed nothing');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(push().status, 0);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  assert.equal(push({}, path.join(dir, 'src')).status, 0, 'also from a folder below the root');
  publish('on:\n  pull_request:\njobs:\n  test:\n    steps:\n      # - run: node pr-review.mjs\n      - run: npm test\n');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(push().status, 2, 'a job that is commented out reviews nothing');
  reviewed();
  assert.equal(push().status, 0);
});

test('session start gives the working agreement, and the option turns it off', () => {
  const start = (env = {}) => spawnSync(process.execPath, [path.join(HOOKS, 'working-agreement.mjs')], { input: '{}', encoding: 'utf8', env: { ...process.env, ...env } });
  assert.match(JSON.parse(start().stdout).hookSpecificOutput.additionalContext, /One independent review for every change/);
  assert.equal(start({ CLAUDE_PLUGIN_OPTION_WORKING_AGREEMENT: 'false' }).stdout, '');
});
