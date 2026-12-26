// The session's work record: which files were edited and which test runs happened, in order.
// Used by test-gate (stop once when code changed after the last passing run) and git-guard (no untested push).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, shellEdits } from './shell-edits.mjs';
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

// Walks up instead of asking git, because this runs after every edit.
function inRepository(dir) {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return true;
    if (at === path.dirname(at)) return false;
  }
}

export function recordEdit(sessionId, file, agentId, cwd) {
  const c = classify(file);
  if (c === 'other') return;
  // Reason: a session working in a repository writes its throwaway scripts outside any; no test should cover those.
  if (cwd && inRepository(cwd) && !inRepository(path.dirname(path.resolve(cwd, file)))) return;
  append(sessionId, 'ledger', { k: 'edit', f: file, c, a: agentId || null, t: Date.now() });
}

export function recordTest(sessionId, command, ok, agentId, cwd) {
  const cmd = String(command);
  append(sessionId, 'ledger', { k: 'test', ok: !!ok, cmd: cmd.slice(0, 120), only: namedTests(cmd, cwd), a: agentId || null, t: Date.now() });
  if (ok && cwd) recordContents(sessionId, namedTests(cmd, cwd), cwd);
}

const MAX_CONTENTS = 50;
const MAX_CONTENT_BYTES = 1024 * 1024;

function contentOf(file) {
  try {
    if (fs.statSync(file).size > MAX_CONTENT_BYTES) return null;
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

// What the files this session changed held when a run passed. Reason: an agent that breaks its code to see a new test
// fail, then puts it back, writes the files again; the time says "changed", the content says "tested".
function recordContents(sessionId, only, cwd) {
  const events = read(sessionId, 'ledger');
  const start = firstStart(events);
  const files = new Map(events.filter((e) => e.k === 'edit').map((e) => [key(e.f), e.f]));
  if (start) for (const { file } of shellEdits(cwd, start, start)) if (classify(file) !== 'other') files.set(key(file), file);
  const held = {};
  for (const [k, f] of [...files].slice(-MAX_CONTENTS)) {
    const content = contentOf(f);
    if (content) held[k] = content;
  }
  // Reason: a file of its own, so that a long session fills this record and not the ledger the gates need.
  append(sessionId, 'passed', { only, held });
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

// One spelling per file. Reason: git and the tools name the same file differently (links, short names, letter case).
function key(file) {
  const full = path.resolve(file);
  let real = full;
  try {
    real = fs.realpathSync.native(full);
  } catch {
    try {
      real = path.join(fs.realpathSync.native(path.dirname(full)), path.basename(full));
    } catch {}
  }
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

function inside(file, root) {
  return !root || key(file).startsWith(root + path.sep);
}

// The repository a push concerns, as a key; null outside a repository, where every edit counts.
function rootKey(cwd) {
  const root = cwd ? repoRoot(cwd) : null;
  return root ? key(root) : null;
}

// Reason: a resumed session starts again, and what it changed before the break still counts.
function firstStart(events) {
  return events.find((e) => e.k === 'start')?.t ?? 0;
}

// The edited files no passing run has covered since, filtered to one agent when agentId is given. With `cwd`, files
// changed through the shell are added; with `push`, only files of the repository at `cwd` count.
// Returns { files, lastEdit, failedAfter } or null when nothing is untested.
export function untested(sessionId, agentId, cwd, push = false) {
  const events = read(sessionId, 'ledger').filter((e) => agentId === undefined || e.k === 'start' || e.a === agentId);
  const root = push ? rootKey(cwd) : null;
  const open = new Map();
  const editedAt = new Map();
  let lastEdit = -1;
  let failedAfter = null;
  events.forEach((e, i) => {
    if (e.k === 'edit' && inside(e.f, root)) {
      open.set(key(e.f), e.f);
      editedAt.set(key(e.f), e.t ?? 0);
      lastEdit = i;
      failedAfter = null;
    }
    if (e.k === 'test' && e.ok) {
      for (const [k, f] of open) if (covers(e, f)) open.delete(k);
      failedAfter = null;
    }
    if (e.k === 'test' && !e.ok) failedAfter = e.cmd;
  });
  const start = firstStart(events);
  if (cwd && start) {
    const passes = events.filter((e) => e.k === 'test' && e.ok);
    for (const { file, mtime } of shellEdits(cwd, start, start)) {
      if (classify(file) === 'other' || open.has(key(file))) continue;
      const passed = passes.findLast((e) => covers(e, file))?.t ?? 0;
      // Reason: a tool edit is recorded after the write, so a later file time means something else wrote it again.
      if (mtime <= Math.max(passed, editedAt.get(key(file)) ?? 0)) continue;
      open.set(key(file), file);
      lastEdit = Math.max(lastEdit, Math.round(mtime));
    }
  }
  const passed = open.size ? read(sessionId, 'passed') : [];
  for (const [k, f] of open) {
    const held = passed.findLast((p) => covers(p, f))?.held[k];
    if (held && held === contentOf(f)) open.delete(k);
  }
  return open.size ? { files: [...open.values()], lastEdit, failedAfter } : null;
}

const MAX_REVIEWED = 200;

// Code files changed through the shell are listed with the review, because only their file time is known later.
export function recordReview(sessionId, agentType, cwd) {
  const start = firstStart(read(sessionId, 'ledger'));
  const files = cwd && start ? shellEdits(cwd, start, start).map((e) => e.file).filter((f) => classify(f) === 'code').map(key) : [];
  append(sessionId, 'ledger', { k: 'review', by: String(agentType).slice(0, 80), f: files.slice(0, MAX_REVIEWED), t: Date.now() });
}

export function recordPush(sessionId, cwd) {
  append(sessionId, 'ledger', { k: 'push', r: rootKey(cwd), t: Date.now() });
}

// Code files changed since the last push of the repository at `cwd` that no review agent has looked at. A review covers
// the files first changed before it, so fixing its findings does not call for another one.
export function unreviewed(sessionId, cwd) {
  const events = read(sessionId, 'ledger');
  const root = rootKey(cwd);
  const open = new Map();
  const seen = new Set();
  let pushed = 0;
  for (const e of events) {
    if (e.k === 'edit' && e.c === 'code' && inside(e.f, root) && !seen.has(key(e.f))) {
      seen.add(key(e.f));
      open.set(key(e.f), e.f);
    }
    if (e.k === 'review') {
      open.clear();
      for (const f of e.f ?? []) seen.add(f);
    }
    if (e.k === 'push' && (!root || !e.r || e.r === root)) {
      open.clear();
      seen.clear();
      pushed = e.t;
    }
  }
  const start = firstStart(events);
  if (cwd && start) {
    for (const { file } of shellEdits(cwd, Math.max(start, pushed), start)) {
      if (classify(file) === 'code' && !seen.has(key(file))) open.set(key(file), file);
    }
  }
  return [...open.values()];
}

export function gateFired(sessionId, scope, lastEdit) {
  return read(sessionId, 'gates').some((g) => g.s === scope && g.at === lastEdit);
}

export function markGate(sessionId, scope, lastEdit) {
  append(sessionId, 'gates', { s: scope, at: lastEdit });
}
