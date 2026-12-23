#!/usr/bin/env node
// Blocks git operations a checklist has repeatedly failed to catch: committing a credential, pushing straight to a
// protected branch, and pushing code this session changed that no passing test run or no review has covered since; and merging a pull request whose checks are not all green.
// Every pattern here is written so that this file does not match itself.

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { gitDir } from './lib/git-dir.mjs';
import { unreviewed, untested } from './lib/ledger.mjs';
import { mergeProblem, mergeTarget } from './lib/merge-check.mjs';
import { enabled } from './lib/state.mjs';

const BYPASS = 'SKARLET_KIT_SKIP_GIT_GUARD';
const ALLOW_MAIN_PUSH = 'SKARLET_KIT_ALLOW_MAIN_PUSH';
const ALLOW_UNTESTED_PUSH = 'SKARLET_KIT_ALLOW_UNTESTED_PUSH';
const MAX_NAMED = 5;
const MERGE_TIMEOUT_MS = 20000;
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

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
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

function scanCommit(command, cwd) {
  let diff = '';
  let names = '';
  try {
    diff = git(['diff', '--cached'], cwd);
    names = git(['diff', '--cached', '--name-only'], cwd);
    // `commit -a` sweeps in tracked edits that were never staged.
    if (/(?:^|\s)-[a-zA-Z]*a|--all\b/.test(command)) {
      diff += git(['diff'], cwd);
      names += git(['diff', '--name-only'], cwd);
    }
  } catch {
    return null;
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
function protectedPushTarget(command, cwd) {
  const args = command.slice(command.search(/\bpush\b/) + 4).split(/[|;&]/)[0];
  const words = args.split(/\s+/).filter((w) => w && !w.startsWith('-'));
  const refspecs = words.slice(1);

  if (refspecs.length === 0) {
    // Reason: `--tags`/`--delete` with no refspec never updates the checked-out branch.
    if (/(?:^|\s)(?:--tags|--delete|-d)(?=\s|$)/.test(args)) return null;
    const branch = currentBranch(cwd);
    return PROTECTED.test(branch) ? branch : null;
  }

  for (const spec of refspecs) {
    let target = spec.replace(/^\+/, '');
    if (target.includes(':')) target = target.split(':').pop();
    target = target.replace(/^refs\/heads\//, '');
    if (target === 'HEAD') target = currentBranch(cwd);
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
  checkMerge(command, gitDir(command, cwd, 'merge'));

  if (/\bgit\s+(?:-\S+\s+)*commit\b/.test(command)) {
    const findings = scanCommit(command, gitDir(command, cwd, 'commit'));
    if (findings) {
      block(
        `Blocked: this commit contains what looks like a live credential.\n\n` +
        findings.map((f) => `  - ${f}`).join('\n') +
        `\n\nA committed secret is compromised even if the next commit removes it — the fix is rotation, not deletion.\n` +
        `If it was ever pushed or shared, tell the user which service's key to replace, and where.\n` +
        `Unstage it. If the user confirms it is a fixture with no real value, they can re-run with ${BYPASS}=1 set.`
      );
    }
  }

  if (/\bgit\s+(?:-\S+\s+)*push\b/.test(command)) {
    const dir = gitDir(command, cwd, 'push');
    checkProtectedPush(command, dir);
    checkUntestedPush(command, event, dir);
    checkUnreviewedPush(command, event, dir);
  }
}

function checkMerge(command, cwd) {
  if (!enabled('MERGE_GATE')) return;
  if (/\bgh\s+api\b[^|;&\n]*\/pulls\/\d+\/merge\b/.test(command)) block('Blocked: merging through the API skips the check of the pull request. Use `gh pr merge`.');
  const merge = mergeTarget(command);
  if (!merge) return;
  if (merge.admin) block('Blocked: `--admin` merges past the required checks. Fix what is red and merge normally.');
  let problem;
  try {
    const args = ['pr', 'view', ...(merge.target ? [merge.target] : []), ...(merge.repo ? ['-R', merge.repo] : []), '--json', 'statusCheckRollup'];
    const { statusCheckRollup } = JSON.parse(gh(args, cwd));
    // Reason: a repository without workflows has no checks to wait for.
    const hasWorkflows = () => gh(['api', `repos/${merge.repo ?? '{owner}/{repo}'}/actions/workflows`, '--jq', '.total_count'], cwd).trim() !== '0';
    problem = mergeProblem(statusCheckRollup, statusCheckRollup.length > 0 || hasWorkflows());
  } catch {
    problem = 'its checks could not be read from GitHub';
  }
  if (problem) block(`Blocked: this pull request is not ready to merge; ${problem}.\n\nRead the failing job or the review comment, fix the cause, push, and wait for every check. A check that never ran is not a pass.`);
}

function checkUnreviewedPush(command, event, cwd) {
  if (!enabled('REVIEW_GATE') || !event.session_id) return;
  if (/--delete\b|(?:^|\s)-d(?=\s|$)|--tags\b/.test(command)) return;
  const files = unreviewed(event.session_id, cwd);
  if (!files.length) return;
  const names = files.slice(0, MAX_NAMED).map((f) => (f.startsWith(cwd) ? path.relative(cwd, f) : f));
  const more = files.length > MAX_NAMED ? ` and ${files.length - MAX_NAMED} more` : '';
  block(
    `Blocked: no review has looked at the code this session changed (${names.join(', ')}${more}).\n\n` +
    `Every change gets an independent review before it leaves this machine. Run the skarlet-kit:code-reviewer agent on the change, ` +
    `and skarlet-kit:security-auditor as well if it touches sign-in, permissions, payments, personal data or uploads. ` +
    `Fix what they find, run the tests again, then push. If you are a subagent that cannot start agents, hand the branch back unpushed.`
  );
}

// The first push of a new repository has nothing to protect and no branch to open a PR against.
function firstPush(command, cwd) {
  const words = command.slice(command.search(/\bpush\b/) + 4).split(/[|;&]/)[0].split(/\s+/).filter((w) => w && !w.startsWith('-'));
  const remote = words[0] || 'origin';
  try {
    git(['remote', 'get-url', remote], cwd);
    return git(['for-each-ref', '--count=1', `refs/remotes/${remote}`], cwd).trim() === '';
  } catch {
    return false;
  }
}

function checkUntestedPush(command, event, cwd) {
  if (process.env[ALLOW_UNTESTED_PUSH] || !enabled('PUSH_GATE') || !event.session_id) return;
  if (/--delete\b|(?:^|\s)-d(?=\s|$)|--tags\b/.test(command)) return;
  const open = untested(event.session_id, undefined, cwd);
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

function checkProtectedPush(command, cwd) {
  const branch = protectedPushTarget(command, cwd);
  if (!branch) return;
  const forced = /(?:^|\s)(?:--force(?!-with-lease)|-f)(?=\s|$)/.test(command);
  if (forced) {
    block(
      `Blocked: force-push to ${branch}.\n\n` +
      `This rewrites shared history: anyone who has pulled gets a conflicting tree, and commits that were only on the remote are lost.\n` +
      `Push a branch and open a PR instead. Bypassing with ${BYPASS}=1 is the user's decision, not the agent's.`
    );
  }
  if (!process.env[ALLOW_MAIN_PUSH] && !firstPush(command, cwd)) {
    block(
      `Blocked: direct push to ${branch}.\n\n` +
      `Changes land through a branch and a PR, so CI and review run before ${branch} moves.\n` +
      `Push a branch (git push -u origin <branch>) and open a PR. If the user asked for an exception, they can set ${ALLOW_MAIN_PUSH}=1.`
    );
  }
}

main();
