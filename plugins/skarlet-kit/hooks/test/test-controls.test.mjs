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
const { untested, testFailed, classify, TEST_COMMAND } = await import('../lib/ledger.mjs');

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

const pre = (tool_input) => guard.decide({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input });

test('guard asks when an edit removes assertions from a test', () => {
  const out = pre({ file_path: '/r/tests/test_cart.py', old_string: '    assert total == 3\n    assert count == 1\n', new_string: '    assert total\n' });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /removes 1 assertion/);
});

test('guard asks when an edit adds a skip or focus marker', () => {
  const js = pre({ file_path: '/r/src/cart.test.ts', old_string: 'it("adds", () => {', new_string: 'it.skip("adds", () => {' });
  assert.match(js.hookSpecificOutput.permissionDecisionReason, /adds 1 skip or focus marker/);
  const py = pre({ file_path: '/r/tests/test_cart.py', old_string: 'def test_a():', new_string: '@pytest.mark.xfail\ndef test_a():' });
  assert.equal(py.hookSpecificOutput.permissionDecision, 'ask');
  const kt = pre({ file_path: '/r/app/src/test/java/CartTest.kt', old_string: '@Test', new_string: '@Disabled\n@Test' });
  assert.equal(kt.hookSpecificOutput.permissionDecision, 'ask');
});

test('guard stays quiet for added assertions, product code and comments', () => {
  assert.equal(pre({ file_path: '/r/tests/test_cart.py', old_string: 'assert a == 1', new_string: 'assert a == 1\nassert b == 2' }), null);
  assert.equal(pre({ file_path: '/r/src/cart.py', old_string: 'assert x', new_string: '' }), null);
  assert.equal(pre({ file_path: '/r/tests/test_cart.py', old_string: '# assert a == 1\nassert b == 2', new_string: 'assert b == 2' }), null);
  assert.equal(pre({ file_path: '/r/src/cart.test.ts', old_string: 'const s = "it.skip(";', new_string: 'const s = "it.only(";' }), null);
});

test('guard compares a whole-file write with the file on disk', () => {
  const file = testFile('def test_a():\n    assert a == 1\n    assert b == 2\n');
  const out = guard.decide({ tool_name: 'Write', tool_input: { file_path: file, content: 'def test_a():\n    assert a == 1\n' } });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(guard.decide({ tool_name: 'Write', tool_input: { file_path: file + '.new.py', content: 'def test_a():\n    pass\n' } }), null);
});

test('guard covers every edit of a MultiEdit', () => {
  const out = pre({ file_path: '/r/tests/test_cart.py', edits: [{ old_string: 'x = 1', new_string: 'x = 2' }, { old_string: 'assert x == 1', new_string: '' }] });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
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
    env: { ...process.env, SKARLET_KIT_SKIP_GIT_GUARD: '', SKARLET_KIT_ALLOW_UNTESTED_PUSH: '', CLAUDE_PLUGIN_OPTION_PUSH_GATE: '', ...env },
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
  assert.equal(JSON.parse(ask.stdout).hookSpecificOutput.permissionDecision, 'ask');
  const quiet = spawnHook('test-guard.mjs', event({ tool_name: 'Edit', tool_input: { file_path: '/r/tests/test_a.py', old_string: 'assert a == 1', new_string: '' } }), { CLAUDE_PLUGIN_OPTION_TEST_GUARD: 'no' });
  assert.equal(quiet.stdout, '');
});
