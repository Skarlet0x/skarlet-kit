#!/usr/bin/env node
// Fails a pull request that weakens its own safety net without saying so.
//   node pr-integrity.mjs <base sha> <head sha>      PR text in the PR_BODY environment variable
// Checks: code changed with no test changed; test files deleted; assertions removed; skips or focus markers added;
// lint or type suppressions added; gate files changed. Each needs a reason line in the PR text (see REASONS).

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = /\.(py|jsx?|mjs|cjs|tsx?|mts|rs|c|h|cc|cpp|hpp|kt|java|go|swift|cs|rb|php|vue|svelte|sql)$/i;
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|androidTest)\/|(^|\/)test_[^/]*\.py$|_test\.(py|go|rs)$|\.(test|spec|e2e)\.[cm]?[jt]sx?$|(Test|Tests|Spec)\.(kt|java)$|(^|\/)conftest\.py$/;
const SNAPSHOT = /\.snap$|(^|\/)(__snapshots__|goldens?|snapshots)\//;
const GATE = /^\.github\/|(^|\/)(\.?eslint[^/]*|ruff\.toml|biome\.jsonc?|tsconfig[^/]*\.json|vitest\.config\.\w+|jest\.config\.\w+|playwright\.config\.\w+|pytest\.ini|mypy\.ini|\.gitleaks\.toml|codecov\.ya?ml)$/;
const ASSERTION = /\bassert\w*(?:\.\w+)*!?\s*[(\s]|\bexpect\s*\(|\bverify\s*\(|\bpytest\.raises\s*\(/g;
const SKIP = /\b(?:it|test|describe)\.(?:skip|only|todo|fixme)\s*\(|\b(?:xit|fit|xdescribe|fdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)|#\[ignore\]|@(?:Ignore|Disabled)\b|\bunittest\.skip/;
const SUPPRESS = /eslint-disable|@ts-(?:ignore|nocheck|expect-error)|#\s*type:\s*ignore|#\s*noqa|biome-ignore|\bNOLINT|#\[allow\(|@Suppress(?:Warnings)?\(|nosemgrep|gitleaks:allow/;

// The line that accepts each finding, for example `Test changes: rounding moved to money.test.ts`.
const REASONS = { 'no-tests': 'No tests', tests: 'Test changes', suppressions: 'Suppressions', gates: 'Gate changes' };
const MIN_REASON = 15;

function count(re, lines) {
  return lines.reduce((n, l) => n + (l.match(re) || []).length, 0);
}

// Parses `git diff` output into { file, status, added, removed }.
export function parseDiff(text) {
  const files = [];
  let cur = null;
  let inHunk = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const name = / b\/(.*)$/.exec(line)?.[1] ?? '';
      cur = { file: name, status: 'changed', added: [], removed: [] };
      files.push(cur);
      inHunk = false;
    } else if (!cur) continue;
    else if (line.startsWith('@@')) inHunk = true;
    else if (!inHunk && line.startsWith('deleted file')) cur.status = 'deleted';
    else if (!inHunk && line.startsWith('new file')) cur.status = 'added';
    else if (inHunk && line.startsWith('+')) cur.added.push(line.slice(1));
    else if (inHunk && line.startsWith('-')) cur.removed.push(line.slice(1));
  }
  return files;
}

export function findings(files) {
  const out = [];
  const add = (kind, text) => out.push({ kind, text });
  const tests = files.filter((f) => TEST.test(f.file));
  const code = files.filter((f) => CODE.test(f.file) && !TEST.test(f.file) && !GATE.test(f.file) && f.status !== 'deleted' && f.added.some((l) => l.trim()));
  if (code.length && !tests.some((f) => f.status !== 'deleted' && f.added.length)) add('no-tests', `code changed and no test did: ${code.slice(0, 5).map((f) => f.file).join(', ')}`);
  for (const f of tests) {
    if (f.status === 'deleted') add('tests', `${f.file} deleted`);
    if (f.added.some((l) => SKIP.test(l))) add('tests', `${f.file}: skip or focus marker added`);
  }
  // Reason: summed over all test files, so moving a test from one file to another is not a removal.
  const lost = tests.reduce((n, f) => n + count(ASSERTION, f.removed) - count(ASSERTION, f.added), 0);
  if (lost > 0) add('tests', `${lost} more assertion${lost > 1 ? 's' : ''} removed than added`);
  for (const f of files.filter((x) => SNAPSHOT.test(x.file) && x.status !== 'added')) add('tests', `${f.file}: recorded output changed`);
  for (const f of files.filter((x) => CODE.test(x.file) && x.added.some((l) => SUPPRESS.test(l)))) add('suppressions', `${f.file}: a lint, type or scan warning is silenced`);
  for (const f of files.filter((x) => GATE.test(x.file))) add('gates', `${f.file} decides what this check accepts`);
  return out;
}

export function reasonFor(kind, body) {
  const line = new RegExp(`^[\\s>*-]*\\**${REASONS[kind]}\\**\\s*:\\**\\s*(.+)$`, 'im').exec(body || '')?.[1]?.trim() ?? '';
  return line.length >= MIN_REASON ? line : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  const diff = execFileSync('git', ['diff', '--no-ext-diff', '--no-renames', '-U0', `${base}...${head}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const files = parseDiff(diff);
  const all = findings(files);
  const open = all.filter((f) => !reasonFor(f.kind, process.env.PR_BODY));
  for (const f of all) console.log(`${open.includes(f) ? 'OPEN    ' : 'accepted'} [${f.kind}] ${f.text}`);
  console.log(`${files.length} files compared, ${all.length} findings, ${open.length} open`);
  for (const kind of new Set(open.map((f) => f.kind))) console.log(`Fix it, or add a line to the PR description: "${REASONS[kind]}: <why this is right, at least ${MIN_REASON} characters>"`);
  process.exit(open.length || !files.length ? 1 : 0);
}
