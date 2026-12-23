// Run: node --test plugins/skarlet-kit/hooks/git-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { mergeProblem, mergeTarget } = await import('../lib/merge-check.mjs');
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

test('a commit or push is judged in the directory the command names', async () => {
  const { gitDir } = await import('../lib/git-dir.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git dir-'));
  const slashed = dir.replace(/\\/g, '/');
  assert.equal(gitDir(`cd "${slashed}" && git commit -m x`, 'C:/base', 'commit'), path.resolve(dir));
  assert.equal(gitDir(`git -C "${slashed}" push`, 'C:/base', 'push'), path.resolve(dir));
  assert.equal(gitDir('git commit -m "cd elsewhere && x"', 'C:/base', 'commit'), 'C:/base');
  assert.equal(gitDir('cd "$DIR" && git commit -m x', 'C:/base', 'commit'), 'C:/base');
});

test('the first push of a new repository to main passes, later ones and forced ones do not', () => {
  const dir = repo('main');
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('remote', 'add', 'origin', 'https://example.invalid/x.git');
  assert.equal(run('git push -u origin main', dir), ALLOWED);
  assert.equal(run('git push --force origin main', dir), BLOCKED);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(run('git push origin main', dir), BLOCKED);
});

test('merge check reads the pull request, repository and --admin from the command', () => {
  assert.deepEqual(mergeTarget('gh pr merge 12 --squash -R a/b'), { admin: false, target: '12', repo: 'a/b' });
  assert.deepEqual(mergeTarget('cd x && gh pr merge --squash --subject "fix 3" --repo=a/b --admin'), { admin: true, target: null, repo: 'a/b' });
  assert.equal(mergeTarget('gh pr view 12'), null);
});

test('merge check passes only when every latest check is done and green', () => {
  const run = (name, conclusion, startedAt = '1', status = 'COMPLETED') => ({ name, conclusion, status, startedAt });
  assert.equal(mergeProblem([run('ci-ok', 'SUCCESS'), run('docs', 'SKIPPED')], true), null);
  assert.match(mergeProblem([run('test', 'FAILURE'), run('ci-ok', 'SUCCESS')], true), /failed: test/);
  assert.match(mergeProblem([run('test', '', '1', 'IN_PROGRESS')], true), /not finished: test/);
  assert.match(mergeProblem([run('ci-ok', 'SKIPPED')], true), /ci-ok gate did not pass/);
  assert.equal(mergeProblem([run('ci-ok', 'CANCELLED', '1'), run('ci-ok', 'SUCCESS', '2')], true), null, 'a newer run replaces an older one');
  assert.match(mergeProblem([{ context: 'deploy', state: 'PENDING' }], true), /not finished/);
  assert.match(mergeProblem([], true), /nothing has tested it/);
  assert.equal(mergeProblem([], false), null, 'a repository without workflows has nothing to wait for');
});

test('merging past the checks is blocked', () => {
  assert.equal(run('gh pr merge 3 --admin', repo('feat/x')), BLOCKED);
  assert.equal(run('gh api -X PUT repos/a/b/pulls/3/merge', repo('feat/x')), BLOCKED);
});
