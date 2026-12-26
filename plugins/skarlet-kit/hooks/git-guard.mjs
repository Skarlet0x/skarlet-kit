#!/usr/bin/env node
// Blocks git operations a checklist has repeatedly failed to catch: committing a credential, pushing straight to a
// protected branch, and pushing code this session changed that no passing test run or no review has covered since; and merging a pull request whose checks are not all green.
// Every pattern here is written so that this file does not match itself.

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { unreviewed, untested } from './lib/ledger.mjs';
import { mergeProblem, mergeTarget } from './lib/merge-check.mjs';
import { gitCalls, pushTarget, shellCommands } from './lib/shell-commands.mjs';
import { enabled } from './lib/state.mjs';

const BYPASS = 'SKARLET_KIT_SKIP_GIT_GUARD';
const ALLOW_MAIN_PUSH = 'SKARLET_KIT_ALLOW_MAIN_PUSH';
const ALLOW_UNTESTED_PUSH = 'SKARLET_KIT_ALLOW_UNTESTED_PUSH';
const MAX_NAMED = 5;
const MERGE_TIMEOUT_MS = 20000;
const REMOTE_TIMEOUT_MS = 15000;
const MAX_DIFF_BYTES = 64 * 1024 * 1024;
const MAX_NEW_FILE_BYTES = 1024 * 1024;
const MAX_NEW_FILES = 500;
const PROTECTED = /^(main|master)$/;

const SECRET_PATTERNS = [
  ['AWS access key id', /AKIA[0-9A-Z]{16}/],
  ['private key block', /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{36}/],
  ['Slack token', /xox[baprs]-[0-9A-Za-z-]{10,}/],
  ['Stripe live key', /(?:sk|rk)_live_[0-9A-Za-z]{16,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['Anthropic API key', /sk-ant-[0-9A-Za-z_-]{20,}/],
  ['OpenAI project key', /sk-proj-[0-9A-Za-z_-]{20,}/],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,40}\b/],
];

const ENV_FILE = /(^|\/)\.env(\.[A-Za-z0-9_-]+)?$/;
const ENV_SHAREABLE = /\.(example|sample|template|dist)$/;

function git(args, cwd, timeout) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout, maxBuffer: MAX_DIFF_BYTES, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'ignore'] });
}

function gh(args, cwd) {
  return execFileSync('gh', args, { cwd, encoding: 'utf8', timeout: MERGE_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] });
}

// A service-role JWT is found by decoding the payload, never by matching the
// literal string — so naming the claim in this file cannot trip the check.
function hasServiceRoleJwt(text) {
  const jwt = /eyJ[A-Za-z0-9_-]{8,}\.([A-Za-z0-9_-]{16,})\.[A-Za-z0-9_-]{8,}/g;
  for (const match of text.matchAll(jwt)) {
    try {
      const payload = Buffer.from(match[1], 'base64url').toString('utf8');
      if (/"role"\s*:\s*"service_role"/.test(payload)) return true;
    } catch {}
  }
  return false;
}

// What a `git add` earlier in the same line is about to stage: { diff, names }. Reason: this hook runs before the line does.
function aboutToStage(args, cwd) {
  const listed = git(['-c', 'core.quotePath=false', 'add', '--dry-run', ...args.filter((a) => !/^(?:-[pie]|--patch|--interactive|--edit)$/.test(a))], cwd);
  const root = git(['rev-parse', '--show-toplevel'], cwd).trim();
  const names = [...listed.matchAll(/^add '(.*)'$/gm)].map((m) => m[1]);
  if (!names.length) return { diff: '', names: '' };
  const fresh = git(['ls-files', '--others', '-z'], root).split('\0').filter((f) => names.includes(f)).slice(0, MAX_NEW_FILES);
  let diff = git(['diff', '--text', '--no-ext-diff'], root);
  for (const f of fresh) {
    const file = path.join(root, f);
    if (fs.statSync(file).size <= MAX_NEW_FILE_BYTES) diff += fs.readFileSync(file, 'utf8');
  }
  return { diff, names: names.join('\n') };
}

function scanCommit(args, adds, cwd) {
  let diff = '';
  let names = '';
  try {
    diff = git(['diff', '--cached', '--text', '--no-ext-diff'], cwd);
    names = git(['diff', '--cached', '--name-only'], cwd);
    // `commit -a` and `commit <file>` sweep in tracked edits that were never staged.
    if (args.some((a) => /^-[a-zA-Z]*[aio]|^--(?:all|include|only)$/.test(a)) || args.includes('--') || args.some((a, i) => !a.startsWith('-') && !/^(?:-[a-zA-Z]*[mFCct]|--(?:message|file|author|date|template|reuse-message|reedit-message|fixup|squash|cleanup|trailer))$/.test(args[i - 1] ?? ''))) {
      diff += git(['diff', '--text', '--no-ext-diff'], cwd);
      names += git(['diff', '--name-only'], cwd);
    }
  } catch {
    return null;
  }
  for (const add of adds) {
    try {
      const staged = aboutToStage(add.args, add.dir);
      diff += staged.diff;
      names += `\n${staged.names}`;
    } catch {}
  }

  const findings = [];
  for (const [label, pattern] of SECRET_PATTERNS) {
    if (pattern.test(diff)) findings.push(`${label} in the staged diff`);
  }
  if (hasServiceRoleJwt(diff)) findings.push('service-role JWT in the staged diff — this key bypasses row-level security entirely');

  for (const name of names.split('\n').map((n) => n.trim()).filter(Boolean)) {
    if (ENV_FILE.test(name) && !ENV_SHAREABLE.test(name)) findings.push(`${name} is staged — env files hold real values`);
  }
  return findings.length ? findings : null;
}

function currentBranch(cwd) {
  try {
    return git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd).trim();
  } catch {
    return '';
  }
}

// Returns the protected branch a push would update, or null.
function protectedPushTarget(push, cwd) {
  if (push.everything) {
    const local = git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/main', 'refs/heads/master'], cwd).trim();
    return local.split('\n')[0] || null;
  }
  if (push.specs.length === 0) {
    // Reason: `--tags`/`--delete` with no refspec never updates the checked-out branch.
    if (push.tagsOnly || push.deletes) return null;
    const branch = currentBranch(cwd);
    return PROTECTED.test(branch) ? branch : null;
  }

  for (const spec of push.specs) {
    let target = spec.replace(/^\+/, '');
    if (target.includes(':')) target = target.split(':').pop();
    target = target.replace(/^refs\/heads\//, '');
    // Boundary: a branch name from a variable or a command is taken to be the checked-out one.
    if (target === 'HEAD' || target === '@' || target.includes('$')) target = currentBranch(cwd);
    if (PROTECTED.test(target)) return target;
  }
  return null;
}

function block(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.stderr.write(reason);
  process.exit(2);
}

function main() {
  if (process.env[BYPASS]) return;

  let event;
  try {
    event = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return;
  }

  const command = event?.tool_input?.command;
  if (typeof command !== 'string' || !/\b(?:git|gh)\b/.test(command)) return;

  const cwd = event.cwd || process.cwd();
  const powershell = event.tool_name === 'PowerShell';
  for (const { words, dir } of shellCommands(command, cwd, powershell)) checkMerge(words, dir);

  const calls = gitCalls(command, cwd, powershell);
  calls.forEach((call, i) => {
    if (call.verb === 'commit') checkCommit(call.args, calls.slice(0, i).filter((c) => c.verb === 'add' || c.verb === 'stage'), call.dir);
    if (call.verb !== 'push') return;
    const push = pushTarget(call.args);
    checkProtectedPush(push, call.dir);
    if (push.deletes || push.tagsOnly) return;
    checkUntestedPush(event, call.dir);
    checkUnreviewedPush(event, call.dir);
  });
}

function checkCommit(args, adds, cwd) {
  const findings = scanCommit(args, adds, cwd);
  if (!findings) return;
  block(
    `Blocked: this commit contains what looks like a live credential.\n\n` +
    findings.map((f) => `  - ${f}`).join('\n') +
    `\n\nA committed secret is compromised even if the next commit removes it — the fix is rotation, not deletion.\n` +
    `If it was ever pushed or shared, tell the user which service's key to replace, and where.\n` +
    `Unstage it. If the user confirms it is a fixture with no real value, they can re-run with ${BYPASS}=1 set.`
  );
}

// The workflows of the checkout: whether any runs on pull requests, and whether one defines the ci-ok gate.
function localWorkflows(cwd) {
  const dir = path.join(git(['rev-parse', '--show-toplevel'], cwd).trim(), '.github', 'workflows');
  const texts = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
  const onPull = texts.filter((t) => /\bpull_request\b/.test(t));
  return { checks: onPull.length > 0, gate: onPull.some((t) => /^\s+ci-ok:/m.test(t)) };
}

function readPullRequest(merge, cwd) {
  const repo = merge.repo ?? '{owner}/{repo}';
  const args = ['pr', 'view', ...(merge.target ? [merge.target] : []), ...(merge.repo ? ['-R', merge.repo] : []), '--json', 'statusCheckRollup,baseRefName'];
  const { statusCheckRollup, baseRefName } = JSON.parse(gh(args, cwd));
  if (merge.auto) {
    // Reason: with a required check on the branch, GitHub itself holds an automatic merge until everything is green.
    const rules = JSON.parse(gh(['api', `repos/${repo}/rules/branches/${baseRefName}`], cwd));
    if (rules.some((r) => r.type === 'required_status_checks')) return null;
  }
  const expects = merge.repo || /^https?:/.test(merge.target ?? '')
    ? { checks: statusCheckRollup.length > 0 || gh(['api', `repos/${repo}/actions/workflows`, '--jq', '.total_count'], cwd).trim() !== '0' }
    : localWorkflows(cwd);
  return mergeProblem(statusCheckRollup, expects);
}

function checkMerge(words, cwd) {
  if (!enabled('MERGE_GATE')) return;
  const merge = mergeTarget(words);
  if (!merge) return;
  if (merge.api) block('Blocked: merging through the API skips the check of the pull request. Use `gh pr merge`.');
  if (merge.admin) block('Blocked: `--admin` merges past the required checks. Fix what is red and merge normally.');
  let problem;
  try {
    problem = readPullRequest(merge, cwd);
  } catch {
    problem = 'its checks could not be read from GitHub (write the pull request number out, not as a variable)';
  }
  if (problem) block(`Blocked: this pull request is not ready to merge; ${problem}.\n\nRead the failing job or the review comment, fix the cause, push, and wait for every check. A check that never ran is not a pass.`);
}

// Whether the protected branch on the server has the review job, so every pull request is reviewed there.
// Reason: read from the remote branch, because a workflow that only exists in this push has reviewed nothing yet.
function reviewedOnServer(cwd) {
  for (const branch of ['origin/HEAD', 'origin/main', 'origin/master']) {
    try {
      const names = git(['grep', '--full-name', '-l', '-E', '^[^#]*pr-review\\.mjs', branch, '--', ':/.github/workflows'], cwd).split('\n');
      if (names.some((n) => n && /\bpull_request\b/.test(git(['show', n], cwd)))) return true;
    } catch {}
  }
  return false;
}

function checkUnreviewedPush(event, cwd) {
  if (!enabled('REVIEW_GATE') || !event.session_id) return;
  const files = unreviewed(event.session_id, cwd);
  if (!files.length || reviewedOnServer(cwd)) return;
  const names = files.slice(0, MAX_NAMED).map((f) => (f.startsWith(cwd) ? path.relative(cwd, f) : f));
  const more = files.length > MAX_NAMED ? ` and ${files.length - MAX_NAMED} more` : '';
  block(
    `Blocked: no review has looked at the code this session changed (${names.join(', ')}${more}).\n\n` +
    `Every change gets one independent review, and this repository has no review job on its pull requests. Run the skarlet-kit:code-reviewer agent on the change; ` +
    `it covers security too, so add skarlet-kit:security-auditor only for a large change to sign-in, permissions, payments, personal data or uploads. ` +
    `Fix what must be fixed, run the tests again, then push. If you are a subagent that cannot start agents, hand the branch back unpushed.`
  );
}

// The first push of a new repository has nothing to protect and no branch to open a PR against.
function firstPush(remote, cwd) {
  try {
    return git(['ls-remote', '--heads', remote], cwd, REMOTE_TIMEOUT_MS).trim() === '';
  } catch {
    return false;
  }
}

function checkUntestedPush(event, cwd) {
  if (process.env[ALLOW_UNTESTED_PUSH] || !enabled('PUSH_GATE') || !event.session_id) return;
  const open = untested(event.session_id, undefined, cwd, true);
  if (!open) return;
  const names = open.files.slice(0, MAX_NAMED).map((f) => (f.startsWith(cwd) ? path.relative(cwd, f) : f));
  const more = open.files.length > MAX_NAMED ? ` and ${open.files.length - MAX_NAMED} more` : '';
  block(
    `Blocked: code changed in this session and no passing test run has covered it since (${names.join(', ')}${more}).\n\n` +
    (open.failedAfter ? `The last test run after those edits failed (${open.failedAfter}).\n` : '') +
    `Run the unit tests that cover these files and the affected end-to-end flow, then push. ` +
    `If no test can cover the change, tell the user which behaviour is unchecked; only they can allow the push, by setting ${ALLOW_UNTESTED_PUSH}=1 or turn off the push_gate option of the plugin.`
  );
}

function checkProtectedPush(push, cwd) {
  const branch = protectedPushTarget(push, cwd);
  if (!branch) return;
  if (push.force || push.specs.some((s) => s.startsWith('+'))) {
    block(
      `Blocked: force-push to ${branch}.\n\n` +
      `This rewrites shared history: anyone who has pulled gets a conflicting tree, and commits that were only on the remote are lost.\n` +
      `Push a branch and open a PR instead. Bypassing with ${BYPASS}=1 is the user's decision, not the agent's.`
    );
  }
  if (!process.env[ALLOW_MAIN_PUSH] && !firstPush(push.remote, cwd)) {
    block(
      `Blocked: direct push to ${branch}.\n\n` +
      `Changes land through a branch and a PR, so CI and review run before ${branch} moves.\n` +
      `Push a branch (git push -u origin <branch>) and open a PR. If the user asked for an exception, they can set ${ALLOW_MAIN_PUSH}=1.`
    );
  }
}

main();
