// The session's work record: which files were edited and which test runs happened, in order.
// Used by test-gate (stop once when code changed after the last passing run) and git-guard (no untested push).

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

export function recordEdit(sessionId, file, agentId) {
  const c = classify(file);
  if (c === 'other') return;
  append(sessionId, 'ledger', { k: 'edit', f: file, c, a: agentId || null });
}

export function recordTest(sessionId, command, ok, agentId) {
  append(sessionId, 'ledger', { k: 'test', ok: !!ok, cmd: String(command).slice(0, 120), a: agentId || null });
}

// The code edits since the last passing test run, filtered to one agent when agentId is given.
// Returns { files, lastEdit, failedAfter } or null when nothing is untested.
export function untested(sessionId, agentId) {
  const events = read(sessionId, 'ledger').filter((e) => agentId === undefined || e.a === agentId);
  let lastPass = -1;
  let lastEdit = -1;
  let failedAfter = null;
  events.forEach((e, i) => {
    if (e.k === 'test' && e.ok) lastPass = i;
    if (e.k === 'edit') lastEdit = i;
  });
  if (lastEdit < 0 || lastPass > lastEdit) return null;
  const files = new Set();
  events.forEach((e, i) => {
    if (i <= lastPass) return;
    if (e.k === 'edit') files.add(e.f);
    if (e.k === 'test' && !e.ok && i > lastEdit) failedAfter = e.cmd;
  });
  return { files: [...files], lastEdit, failedAfter };
}

export function gateFired(sessionId, scope, lastEdit) {
  return read(sessionId, 'gates').some((g) => g.s === scope && g.at === lastEdit);
}

export function markGate(sessionId, scope, lastEdit) {
  append(sessionId, 'gates', { s: scope, at: lastEdit });
}
