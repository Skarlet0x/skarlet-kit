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

test('the reader finds each command, its words and its directory', async () => {
  const { shellCommands, gitCalls } = await import('../lib/shell-commands.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git dir-'));
  const slashed = dir.replace(/\\/g, '/');
  const base = os.tmpdir();
  const git = (line, ps) => gitCalls(line, base, ps).map((c) => [c.verb, ...c.args]);
  const dirs = (line) => gitCalls(line, base).map((c) => c.dir);
  assert.deepEqual(dirs(`cd "${slashed}" && git commit -m x`), [path.resolve(dir)]);
  assert.deepEqual(dirs(`git -C "${slashed}" push`), [path.resolve(dir)]);
  assert.deepEqual(dirs(`cd "${slashed}" && git --no-pager push`), [path.resolve(dir)]);
  assert.deepEqual(dirs(`(cd "${slashed}" && git add .); git push`), [path.resolve(dir), base], 'a subshell keeps its cd to itself');
  assert.deepEqual(dirs('cd "$DIR" && git push'), [base]);
  assert.deepEqual(dirs(`R="${slashed}"; git -C "$R" push && cd "${'${R}'}" && git push`), [path.resolve(dir), path.resolve(dir)]);
  assert.equal(gitCalls(`$r = "${slashed}"; git -C $r push`, base, true)[0].dir, path.resolve(dir));
  assert.deepEqual(dirs('cd ~ && git push'), [os.homedir()]);
  assert.deepEqual(git('git commit -m "cd elsewhere && git push"'), [['commit', '-m', 'cd elsewhere && git push']]);
  assert.deepEqual(git('git push origin a && git -c a=b push origin "main"'), [['push', 'origin', 'a'], ['push', 'origin', 'main']]);
  assert.deepEqual(git('git push \\\n  origin main 2>&1 | tail -3'), [['push', 'origin', 'main']]);
  assert.deepEqual(git('git commit -F - <<\'EOF\'\ngit push origin main\nEOF\ngit status'), [['commit', '-F', '-'], ['status']]);
  assert.deepEqual(git('git commit -m "$(cat <<\'EOF\'\nsay "git push" here\nEOF\n)" && git status'), [['commit', '-m', '$()'], ['status']]);
  assert.deepEqual(git('FOO=1 sudo git push; bash -c "git push origin main"; if true; then git fetch; fi'), [['push'], ['push', 'origin', 'main'], ['fetch']]);
  assert.deepEqual(git('echo "git push"; grep -rn "git push" docs # git push'), []);
  assert.deepEqual(git('git -C C:\\none push'), [['push']]);
  assert.deepEqual(git('git commit -m @\'\nit isn\'t git push\n\'@\nif ($?) { git push origin `\n  main }', true), [['commit', '-m', "it isn't git push"], ['push', 'origin', 'main']]);
  assert.deepEqual(shellCommands('gh pr merge 5 --squash > out.txt 2>&1', base)[0].words, ['gh', 'pr', 'merge', '5', '--squash']);
});

test('a push is found however the line is written', () => {
  const dir = repo('feat/x');
  for (const line of ['git -C . push origin main', 'git -c a=b push origin main', 'git push origin a && git push origin main', 'git push origin "main"', 'git push origin +feat/x:main', 'git push \\\n origin main']) {
    assert.equal(run(line, dir), BLOCKED, line);
  }
  assert.equal(run('git push --all origin', repo('main')), BLOCKED);
  assert.equal(run('git push -u origin "$(git branch --show-current)"', repo('main')), BLOCKED);
  assert.equal(run('git push -u origin "$(git branch --show-current)"', dir), ALLOWED);
  assert.equal(run('git commit --allow-empty -m "never git push origin main"', dir), ALLOWED);
});

test('a credential is found when it is staged in the same line or committed by path', () => {
  const dir = repo('feat/x');
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'ok.py'), 'x = 1\n');
  git('add', 'ok.py');
  git('commit', '-qm', 'ok');
  fs.writeFileSync(path.join(dir, 'cfg.py'), `TOKEN = "hf_${'a'.repeat(34)}"\n`);
  assert.equal(run('git add cfg.py && git commit -m x', dir), BLOCKED);
  assert.equal(run('git add -A; git -C . commit -m x', dir), BLOCKED);
  assert.equal(run('git add ok.py && git commit -m x', dir), ALLOWED, 'an untouched secret nearby is not in this commit');
  fs.rmSync(path.join(dir, 'cfg.py'));
  fs.writeFileSync(path.join(dir, 'ok.py'), `TOKEN = "hf_${'a'.repeat(34)}"\n`);
  assert.equal(run('git commit -m x ok.py', dir), BLOCKED);
  assert.equal(run('git commit -am x', dir), BLOCKED);
  assert.equal(run('git commit -m x', dir), ALLOWED, 'nothing of it is staged');
});

test('the first push to an empty remote passes, later ones and forced ones do not', () => {
  const dir = repo('main');
  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'git-remote-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['init', '-q', '--bare', remote]);
  git('remote', 'add', 'origin', remote);
  assert.equal(run('git push -u origin main', dir), ALLOWED);
  assert.equal(run('git push --force origin main', dir), BLOCKED);
  git('push', '-q', 'origin', 'main');
  git('remote', 'add', 'upstream', remote);
  assert.equal(run('git push upstream main', dir), BLOCKED, 'a remote that was never fetched is not empty');
  assert.equal(run('git push gone main', dir), BLOCKED, 'a remote that cannot be read is not known to be empty');
});

test('merge check reads the pull request, repository and flags from the command', async () => {
  const { shellCommands } = await import('../lib/shell-commands.mjs');
  const targets = (line) => shellCommands(line, os.tmpdir()).map((c) => mergeTarget(c.words)).filter(Boolean);
  const pr = (o) => ({ admin: false, auto: false, target: null, repo: null, ...o });
  assert.deepEqual(targets('gh pr merge 12 --squash -R a/b'), [pr({ target: '12', repo: 'a/b' })]);
  assert.deepEqual(targets('gh pr -R a/b merge 12 2>&1'), [pr({ target: '12', repo: 'a/b' })]);
  assert.deepEqual(targets('cd x && gh pr merge --squash --subject "fix; 3" --repo=a/b --admin'), [pr({ admin: true, repo: 'a/b' })]);
  assert.deepEqual(targets('gh pr merge 1 && gh pr merge 2 \\\n --admin'), [pr({ target: '1' }), pr({ target: '2', admin: true })]);
  assert.deepEqual(targets('gh pr merge --auto --squash 2>&1 | tail'), [pr({ auto: true })]);
  assert.deepEqual(targets('gh pr view 12; grep -rn "gh pr merge" docs; gh pr create --body "gh pr merge 3"'), []);
  assert.deepEqual(targets('gh api -X PUT repos/a/b/pulls/$N/merge; gh api graphql -f query="mutation { mergePullRequest }"'), [{ api: true }, { api: true }]);
  assert.deepEqual(targets('gh api repos/a/b/pulls/3/comments'), []);
});

test('merge check passes only when every latest check is done and green', () => {
  const run = (name, conclusion, startedAt = '1', status = 'COMPLETED') => ({ name, conclusion, status, startedAt });
  assert.equal(mergeProblem([run('ci-ok', 'SUCCESS'), run('docs', 'SKIPPED')], { checks: true }), null);
  assert.match(mergeProblem([run('test', 'FAILURE'), run('ci-ok', 'SUCCESS')], { checks: true }), /failed: test/);
  assert.match(mergeProblem([run('test', '', '1', 'IN_PROGRESS')], { checks: true }), /not finished: test/);
  assert.match(mergeProblem([run('ci-ok', 'SKIPPED')], { checks: true }), /ci-ok gate did not pass/);
  assert.equal(mergeProblem([run('ci-ok', 'CANCELLED', '1'), run('ci-ok', 'SUCCESS', '2')], { checks: true }), null, 'a newer run replaces an older one');
  assert.match(mergeProblem([{ context: 'deploy', state: 'PENDING' }], { checks: true }), /not finished/);
  const job = (workflowName, conclusion, startedAt) => ({ ...run('test', conclusion, startedAt), workflowName });
  assert.match(mergeProblem([job('A', 'FAILURE', '1'), job('B', 'SUCCESS', '2')], { checks: true }), /failed: test/, 'same job name in two workflows');
  assert.match(mergeProblem([run('test', 'SUCCESS', '2'), run('test', '', '0001-01-01T00:00:00Z', 'QUEUED')], { checks: true }), /not finished/, 'a queued run has no start time');
  assert.match(mergeProblem([run('test', 'SUCCESS')], { checks: true, gate: true }), /ci-ok gate has not reported/);
  assert.match(mergeProblem([], { checks: true }), /nothing has tested it/);
  assert.equal(mergeProblem([], { checks: false }), null, 'a repository without workflows has nothing to wait for');
});

test('merging past the checks is blocked', () => {
  assert.equal(run('gh pr merge 3 --admin', repo('feat/x')), BLOCKED);
  assert.equal(run('gh api -X PUT repos/a/b/pulls/3/merge', repo('feat/x')), BLOCKED);
});
