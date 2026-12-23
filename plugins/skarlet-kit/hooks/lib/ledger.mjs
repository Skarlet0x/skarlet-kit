// The session's work record: which files were edited and which test runs happened, in order.
// Used by test-gate (stop once when code changed after the last passing run) and git-guard (no untested push).

import fs from 'node:fs';
import path from 'node:path';
import { shellEdits } from './shell-edits.mjs';
import { append, read } from './state.mjs';

const CODE = /\.(py|pyx|pxd|js|jsx|mjs|cjs|ts|tsx|mts|cts|rs|c|h|cc|cpp|cxx|hpp|hh|hxx|kt|kts|java|go|swift|cs|rb|php|scala|dart|vue|svelte|sql)$/i;
const TEST_PATH = /(^|[\\/])(tests?|__tests__|spec|specs|e2e|androidTest|testFixtures)[\\/]|(^|[\\/])test_[^\\/]*\.py$|_test\.(py|go|rs)$|\.(test|spec|e2e)\.[cm]?[jt]sx?$|(Test|Tests|Spec)\.(kt|java)$|(^|[\\/])conftest\.py$/;

export function classify(file) {
  if (!file || !CODE.test(file)) return 'other';
  return TEST_PATH.test(file.replace(/\\/g, '/')) ? 'test' : 'code';
}

// Matches the command of a test run across the common runners. Reason: one list, shared with the tests.
export const TEST_COMMAND = /(?:^|[\s;&|(])(?:pytest|py\.test|python[\d.]*\s+-m\s+(?:pytest|unittest)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|e2e|test:\S+)\b|npm\s+t\b|bun\s+test|npx\s+(?:vitest|jest|playwright\s+test|mocha)|vitest|jest|mocha|playwright\s+test|node\s+--test|deno\s+test|cargo\s+(?:test|nextest)|go\s+test|ctest|(?:\.\/)?gradlew?(?:\.bat)?\s+(?:\S+\s+)*(?:test|check|\w*[Tt]est\w*)\b|mvn\s+(?:\S+\s+)*(?:test|verify)\b|dotnet\s+test|tox\b|nox\b|make\s+(?:test|check)\b|uv\s+run\s+(?:pytest|python\s+-m\s+pytest))/;

const FAILED = [
  /\b[1-9]\d*\s+(?:failed|failing|errors?)\b/i,
  /test result: FAILED/,
  /ℹ fail [1-9]/,
  /^FAILED\b/m,
  /\bBUILD FAILED\b/,
  /npm ERR! (?:Test failed|code ELIFECYCLE)/,
  /Tests?:\s+\d+ failed/,
  /\bFAIL\s+\S+\.(?:test|spec)\./,
];

export function testFailed(output) {
  return FAILED.some((re) => re.test(output || ''));
}

export function recordStart(sessionId) {
  append(sessionId, 'ledger', { k: 'start', t: Date.now() });
}

export function recordEdit(sessionId, file, agentId) {
  const c = classify(file);
  if (c === 'other') return;
  append(sessionId, 'ledger', { k: 'edit', f: file, c, a: agentId || null, t: Date.now() });
}

export function recordTest(sessionId, command, ok, agentId, cwd) {
  const cmd = String(command);
  append(sessionId, 'ledger', { k: 'test', ok: !!ok, cmd: cmd.slice(0, 120), only: namedTests(cmd, cwd), a: agentId || null, t: Date.now() });
}

const MAX_NAMED_TESTS = 20;
const MAX_TEST_BYTES = 256 * 1024;

// The test files a command names, as absolute paths. Empty means the run was not limited to files.
export function namedTests(command, cwd) {
  const out = [];
  for (const raw of command.split(/[\s;&|]+/)) {
    const word = raw.replace(/^["']|["']$/g, '').split('::')[0];
    if (/[*?{]/.test(word) || classify(word) !== 'test') continue;
    out.push(path.resolve(cwd || '.', word));
  }
  // Reason: past the cap the list would be partial, so the run counts as unlimited.
  return out.length > MAX_NAMED_TESTS ? [] : out;
}

// Whether a passing run says anything about an edited file: it ran everything, it ran that file, or a test it
// named mentions the file's name (an import or a path). A test that cannot be read gets the benefit of the doubt.
function covers(run, file) {
  if (!run.only?.length) return true;
  const stem = path.basename(file.replace(/\\/g, '/')).replace(/\.[^.]+$/, '');
  return run.only.some((t) => {
    if (path.resolve(t) === path.resolve(file)) return true;
    if (path.basename(t).includes(stem)) return true;
    // Reason: these names say nothing about the module; its directory is what an import mentions.
    const name = /^(index|mod|lib|main|__init__)$/.test(stem) ? path.basename(path.dirname(file)) : stem;
    try {
      if (fs.statSync(t).size > MAX_TEST_BYTES) return true;
      return fs.readFileSync(t, 'utf8').includes(name);
    } catch {
      return true;
    }
  });
}

// The edited files no passing run has covered since, filtered to one agent when agentId is given. With `cwd`, files
// changed through the shell are added. Returns { files, lastEdit, failedAfter } or null when nothing is untested.
export function untested(sessionId, agentId, cwd) {
  const events = read(sessionId, 'ledger').filter((e) => agentId === undefined || e.k === 'start' || e.a === agentId);
  const open = new Set();
  let lastEdit = -1;
  let lastPass = 0;
  let start = 0;
  let failedAfter = null;
  events.forEach((e, i) => {
    if (e.k === 'start') start = e.t;
    if (e.k === 'edit') {
      open.add(e.f);
      lastEdit = i;
      failedAfter = null;
    }
    if (e.k === 'test' && e.ok) {
      for (const f of open) if (covers(e, f)) open.delete(f);
      lastPass = e.t ?? 0;
      failedAfter = null;
    }
    if (e.k === 'test' && !e.ok) failedAfter = e.cmd;
  });
  if (cwd && start) {
    const known = new Set(events.filter((e) => e.k === 'edit').map((e) => key(e.f)));
    for (const { file, mtime } of shellEdits(cwd, Math.max(start, lastPass), start)) {
      if (classify(file) === 'other' || known.has(key(file))) continue;
      open.add(file);
      lastEdit = Math.max(lastEdit, Math.round(mtime));
    }
  }
  return open.size ? { files: [...open], lastEdit, failedAfter } : null;
}

function key(file) {
  const full = path.resolve(file);
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

export function recordReview(sessionId, agentType) {
  append(sessionId, 'ledger', { k: 'review', by: String(agentType).slice(0, 80), t: Date.now() });
}

export function recordPush(sessionId) {
  append(sessionId, 'ledger', { k: 'push', t: Date.now() });
}

// Code files changed since the last push that no review agent has looked at. A review covers the files first changed
// before it, so fixing its findings does not call for another one.
export function unreviewed(sessionId, cwd) {
  const events = read(sessionId, 'ledger');
  const open = new Set();
  const seen = new Set();
  let start = 0;
  let pushed = 0;
  let reviewed = false;
  for (const e of events) {
    if (e.k === 'start') start = e.t;
    if (e.k === 'edit' && e.c === 'code' && !seen.has(key(e.f))) {
      seen.add(key(e.f));
      open.add(e.f);
    }
    if (e.k === 'review') {
      open.clear();
      reviewed = true;
    }
    if (e.k === 'push') {
      open.clear();
      seen.clear();
      reviewed = false;
      pushed = e.t;
    }
  }
  // Boundary: only the last change time of a shell edit is known, so one review covers all of them until the push.
  if (cwd && start && !reviewed) {
    for (const { file } of shellEdits(cwd, Math.max(start, pushed), start)) {
      if (classify(file) === 'code' && !seen.has(key(file))) open.add(file);
    }
  }
  return [...open];
}

export function gateFired(sessionId, scope, lastEdit) {
  return read(sessionId, 'gates').some((g) => g.s === scope && g.at === lastEdit);
}

export function markGate(sessionId, scope, lastEdit) {
  append(sessionId, 'gates', { s: scope, at: lastEdit });
}
