// Run: node --test plugins/skarlet-kit/hooks/git-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'git-guard.mjs');

function repo(branch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-guard-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', branch);
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

function run(command, cwd, env = {}) {
  const event = JSON.stringify({ tool_input: { command }, cwd });
  const result = spawnSync(process.execPath, [HOOK], {
    input: event,
    encoding: 'utf8',
    env: { ...process.env, SKARLET_KIT_SKIP_GIT_GUARD: '', SKARLET_KIT_ALLOW_MAIN_PUSH: '', ...env },
  });
  return result.status;
}

const BLOCKED = 2;
const ALLOWED = 0;

test('plain push from main is blocked', () => {
  assert.equal(run('git push', repo('main')), BLOCKED);
});

test('explicit push to main from a feature branch is blocked', () => {
  assert.equal(run('git push origin feat/x:main', repo('feat/x')), BLOCKED);
  assert.equal(run('git push -u origin main', repo('feat/x')), BLOCKED);
});

test('push of HEAD while on master is blocked', () => {
  assert.equal(run('git push origin HEAD', repo('master')), BLOCKED);
});

test('feature-branch pushes pass', () => {
  assert.equal(run('git push -u origin feat/x', repo('feat/x')), ALLOWED);
  assert.equal(run('git push', repo('feat/x')), ALLOWED);
});

test('tag-only push from main passes', () => {
  assert.equal(run('git push origin --tags', repo('main')), ALLOWED);
});

test('escape hatches allow a deliberate main push', () => {
  assert.equal(run('git push', repo('main'), { SKARLET_KIT_ALLOW_MAIN_PUSH: '1' }), ALLOWED);
  assert.equal(run('git push', repo('main'), { SKARLET_KIT_SKIP_GIT_GUARD: '1' }), ALLOWED);
});

test('force-push to main stays blocked even with the main-push escape', () => {
  assert.equal(run('git push --force origin main', repo('feat/x'), { SKARLET_KIT_ALLOW_MAIN_PUSH: '1' }), BLOCKED);
});

test('staged Hugging Face token blocks the commit', () => {
  const dir = repo('feat/x');
  fs.writeFileSync(path.join(dir, 'cfg.py'), `TOKEN = "hf_${'a'.repeat(34)}"\n`);
  execFileSync('git', ['add', 'cfg.py'], { cwd: dir });
  assert.equal(run('git commit -m x', dir), BLOCKED);
});

test('non-git commands are ignored', () => {
  assert.equal(run('npm test', repo('main')), ALLOWED);
});
