#!/usr/bin/env node
// Blocks git operations a checklist has repeatedly failed to catch: committing a credential, pushing straight
// to a protected branch, and pushing code this session changed after its last passing test run.
// Every pattern here is written so that this file does not match itself.

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { untested } from './lib/ledger.mjs';
import { enabled } from './lib/state.mjs';

const BYPASS = 'SKARLET_KIT_SKIP_GIT_GUARD';
const ALLOW_MAIN_PUSH = 'SKARLET_KIT_ALLOW_MAIN_PUSH';
const ALLOW_UNTESTED_PUSH = 'SKARLET_KIT_ALLOW_UNTESTED_PUSH';
const MAX_NAMED = 5;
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
  if (typeof command !== 'string' || !/\bgit\b/.test(command)) return;

  const cwd = event.cwd || process.cwd();

  if (/\bgit\s+(?:-\S+\s+)*commit\b/.test(command)) {
    const findings = scanCommit(command, cwd);
    if (findings) {
      block(
        `Blocked: this commit contains what looks like a live credential.\n\n` +
        findings.map((f) => `  - ${f}`).join('\n') +
        `\n\nA committed secret is compromised even if the next commit removes it — the fix is rotation, not deletion.\n` +
        `Unstage it. If the user confirms it is a fixture with no real value, they can re-run with ${BYPASS}=1 set.`
      );
    }
  }

  if (/\bgit\s+(?:-\S+\s+)*push\b/.test(command)) {
    checkProtectedPush(command, cwd);
    checkUntestedPush(command, event, cwd);
  }
}

// Reason: the ledger only sees this session's file-tool edits, so a push with no such edits always passes.
function checkUntestedPush(command, event, cwd) {
  if (process.env[ALLOW_UNTESTED_PUSH] || !enabled('PUSH_GATE') || !event.session_id) return;
  if (/--delete\b|(?:^|\s)-d(?=\s|$)|--tags\b/.test(command)) return;
  const open = untested(event.session_id);
  if (!open) return;
  const names = open.files.slice(0, MAX_NAMED).map((f) => (f.startsWith(cwd) ? path.relative(cwd, f) : f));
  const more = open.files.length > MAX_NAMED ? ` and ${open.files.length - MAX_NAMED} more` : '';
  block(
    `Blocked: code changed after the last passing test run in this session (${names.join(', ')}${more}).\n\n` +
    (open.failedAfter ? `The last test run after those edits failed (${open.failedAfter}).\n` : '') +
    `Run the unit tests that cover these files and the affected end-to-end flow, then push. ` +
    `If the user decides to push untested code, they can set ${ALLOW_UNTESTED_PUSH}=1 or turn off the push_gate option of the plugin.`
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
  if (!process.env[ALLOW_MAIN_PUSH]) {
    block(
      `Blocked: direct push to ${branch}.\n\n` +
      `Changes land through a branch and a PR, so CI and review run before ${branch} moves.\n` +
      `Push a branch (git push -u origin <branch>) and open a PR. For an exception the user asks for, such as the first push of a new repo, they can set ${ALLOW_MAIN_PUSH}=1.`
    );
  }
}

main();
