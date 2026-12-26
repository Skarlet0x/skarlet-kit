#!/usr/bin/env node
// Fails a pull request that weakens its own safety net without saying so.
//   node pr-integrity.mjs <base sha> <head sha>      PR text in the PR_BODY environment variable
// Checks: code changed with no test changed; test files deleted; assertions removed; skips or focus markers added;
// lint or type suppressions added; gate files, house rules or test settings changed. Each needs a reason line in the PR text (see REASONS).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CODE = /\.(py|jsx?|mjs|cjs|tsx?|mts|rs|c|h|cc|cpp|hpp|kt|java|go|swift|cs|rb|php|vue|svelte|sql)$/i;
export const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|androidTest)\/|(^|\/)test_[^/]*\.py$|_test\.(py|go|rs)$|\.(test|spec|e2e)\.[cm]?[jt]sx?$|(Test|Tests|Spec)\.(kt|java)$|(^|\/)conftest\.py$/;
const SNAPSHOT = /\.snap$|(^|\/)(__snapshots__|goldens?|snapshots)\//;
const GATE = /^\.github\/|(^|\/)\.claude\/|(^|\/)(CLAUDE\.md|AGENTS\.md|\.gitattributes|\.gitleaksignore|\.semgrepignore|\.npmrc|\.nvmrc|\.?eslint[^/]*|ruff\.toml|biome\.jsonc?|tsconfig[^/]*\.json|vitest\.config\.\w+|jest\.config\.\w+|playwright\.config\.\w+|pytest\.ini|mypy\.ini|\.gitleaks\.toml|codecov\.ya?ml)$/;
const ASSERTION = /\bassert\w*(?:\.\w+)*!?\s*[(\s]|\bexpect\s*\(|\bverify\s*\(|\bpytest\.raises\s*\(/g;
const SKIP = /\b(?:it|test|describe)(?:\.\w+)*\.(?:skip|only|todo|fixme)\b|\bpytest\.skip\s*\(|\bt\.Skip(?:f|Now)?\s*\(|\b(?:xit|fit|xdescribe|fdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)|#\[ignore\]|@(?:Ignore|Disabled)\b|\bunittest\.skip/;
const SUPPRESS = /eslint-disable|@ts-(?:ignore|nocheck|expect-error)|#\s*type:\s*ignore|#\s*noqa|biome-ignore|\bNOLINT|#\[allow\(|@Suppress(?:Warnings)?\(|\bnosem(?:grep)?\b|gitleaks:allow/;

// Files that hold test and lint settings among other things: only a changed line about those counts.
const MIXED = /(^|\/)(pyproject\.toml|setup\.cfg|tox\.ini|Cargo\.toml|vite\.config\.\w+|build\.gradle(\.kts)?)$/;
const SETTING = /\b(pytest|testpaths|addopts|coverage|fail_under|mypy|ruff|lints?|select|ignore\w*|exclude\w*|include\w*|strict\w*|threshold\w*|useJUnitPlatform|test\s*[:=({])/i;
const PIN = /^\s*-?\s*uses:\s*([\w./-]+)@[0-9a-f]{40}\b/;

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
      const name = /^diff --git a\/.* b\/(.*)$/.exec(line)?.[1] ?? '';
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

// Scripts of package.json that were changed or removed. Adding one weakens nothing.
export function changedScripts(before, after) {
  const scripts = (text) => JSON.parse(text || '{}').scripts ?? {};
  const now = scripts(after);
  return Object.entries(scripts(before)).filter(([name, run]) => now[name] !== run).map(([name]) => name);
}

// A Dependabot update of pinned actions: the same actions, each at another full commit.
function onlyPins(f) {
  const names = (lines) => lines.filter((l) => l.trim()).map((l) => PIN.exec(l)?.[1]);
  const [was, is] = [names(f.removed), names(f.added)];
  return was.length > 0 && !was.includes(undefined) && was.sort().join() === is.sort().join();
}

// `scripts` maps a package.json to its changed scripts; `dependabot` is true when Dependabot wrote every commit.
export function findings(files, { scripts = {}, dependabot = false } = {}) {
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
  for (const f of files.filter((x) => GATE.test(x.file) && !(dependabot && onlyPins(x)))) add('gates', `${f.file} decides what the checks accept`);
  for (const f of files.filter((x) => MIXED.test(x.file) && [...x.added, ...x.removed].some((l) => SETTING.test(l)))) add('gates', `${f.file}: a test or lint setting changed`);
  for (const [file, names] of Object.entries(scripts)) if (names.length) add('gates', `${file}: script changed or removed: ${names.join(', ')}`);
  return out;
}

export function reasonFor(kind, body) {
  const line = new RegExp(`^[\\s>*-]*\\**${REASONS[kind]}\\**\\s*:\\**\\s*(.+)$`, 'im').exec(body || '')?.[1]?.trim() ?? '';
  return line.length >= MIN_REASON ? line : null;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base, head] = process.argv.slice(2);
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const range = `${base}...${head}`;
  // Reason: --text, because a .gitattributes in the pull request can declare its own files binary and hide them.
  const files = parseDiff(git('diff', '--text', '--no-textconv', '--no-ext-diff', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', '-U0', range));
  const names = git('diff', '--name-only', '--no-renames', '-z', range).split('\0').filter(Boolean);
  const unread = names.filter((n) => !files.some((f) => f.file === n));
  if (unread.length) {
    console.log(`Cannot read the change to: ${unread.join(', ')}. Rename the file to a plain name.`);
    process.exit(1);
  }
  const fork = git('merge-base', base, head).trim();
  const show = (rev, file) => {
    try {
      return git('show', `${rev}:${file}`);
    } catch {
      return '';
    }
  };
  const scripts = Object.fromEntries(names.filter((n) => /(^|\/)package\.json$/.test(n)).map((n) => [n, changedScripts(show(fork, n), show(head, n))]));
  const all = findings(files, { scripts, dependabot: process.env.DEPENDABOT_ONLY === 'true' });
  const open = all.filter((f) => !reasonFor(f.kind, process.env.PR_BODY));
  for (const f of all) console.log(`${open.includes(f) ? 'OPEN    ' : 'accepted'} [${f.kind}] ${f.text}`);
  console.log(`${files.length} files compared, ${all.length} findings, ${open.length} open`);
  for (const kind of new Set(open.map((f) => f.kind))) console.log(`Fix it, or add a line to the PR description: "${REASONS[kind]}: <why this is right, at least ${MIN_REASON} characters>"`);
  process.exit(open.length || !files.length ? 1 : 0);
}
