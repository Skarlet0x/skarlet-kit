#!/usr/bin/env node
// Shows whether the tests would notice a bug in this change. Two trials on the committed change:
//   1. The old code comes back under the new tests: they have to fail, or they do not test the change.
//   2. Small faults are planted in the changed lines, one at a time: each should turn the tests red.
//   node test-proof.mjs --base <sha or branch> --run "<unit test command>" [--mutants 24] [--seconds 600] [--out proof.md]
// Exit 0 = shown (or nothing to show), 1 = the tests pass with the old code, 2 = could not run. Planted faults that go
// unnoticed are listed and do not fail the run, because some change nothing that matters; the reviewer judges them.
// "Same behaviour: <why>" in PR_BODY accepts a refactoring, which leaves the tests green by design.
// Boundary: it edits files in place and puts them back, so it only starts on a clean checkout.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = /\.(py|jsx?|mjs|cjs|tsx?|mts|rs|c|h|cc|cpp|hpp|kt|java|go|swift|cs|rb|php)$/i;
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|androidTest|fixtures?|mocks?|seeds?)\/|(^|\/)test_[^/]*\.py$|_test\.(py|go|rs)$|\.(test|spec|e2e|config)\.[cm]?[jt]sx?$|(Test|Tests|Spec)\.(kt|java)$|(^|\/)conftest\.py$|^\.github\//;
// Faults here hurt most, so these lines are tried first.
const RISK = /auth|permission|role|owner|tenant|user_?id|token|limit|price|amount|total|balance|credit|quota|expire|paid|refund|round/i;
const MIN_REASON = 15;
const MIN_RUN_MS = 10_000;
const MAX_BYTES = 512 * 1024;

const SWAPS = [
  [/===/, '!=='], [/!==/, '==='], [/(?<![=!<>])==(?!=)/, '!='], [/!=(?!=)/, '=='],
  [/<=(?!>)/, '<'], [/(?<![=-])>=/, '>'], [/ < /, ' <= '], [/ > /, ' >= '],
  [/&&/, '||'], [/\|\|/, '&&'], [/ and /, ' or '], [/ or /, ' and '],
  [/\btrue\b/, 'false'], [/\bfalse\b/, 'true'], [/\bTrue\b/, 'False'], [/\bFalse\b/, 'True'],
  [/ \+ /, ' - '], [/ - /, ' + '], [/ \* /, ' / '], [/ \+= /, ' -= '], [/ -= /, ' += '],
  [/\bif \(!/, 'if ('], [/\bif not /, 'if '],
  [/(?<![\w.#-])([1-9]\d*)(?![\w.%-])/, (n) => String(Number(n) + 1)],
];
const CALL = /^(\s*)(?:await\s+)?[A-Za-z_$][\w.$]*\(.*\);?\s*$/;
const NOT_WORTH = /^\s*(?:\/\/|#|\*|\/\*|import\b|from\b|export \* |use\b|package\b|@)|\b(?:console\.|log(?:ger)?\.|print\()/;

// The line with the contents of strings and trailing comments blanked, at the same length.
function masked(line, python) {
  let s = line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (m) => m[0] + ' '.repeat(m.length - 2) + m[0]);
  s = s.replace(python ? /#.*$/ : /\/\/.*$/, (m) => ' '.repeat(m.length));
  return s;
}

// The faults worth planting in one line, strongest first, as whole replacement lines.
export function faults(line, file = 'a.js') {
  const python = file.endsWith('.py');
  if (NOT_WORTH.test(line)) return [];
  const m = masked(line, python);
  const out = [];
  for (const [re, to] of SWAPS) {
    const hit = re.exec(m);
    if (!hit) continue;
    const now = typeof to === 'function' ? to(hit[0]) : to;
    out.push(line.slice(0, hit.index) + now + line.slice(hit.index + hit[0].length));
  }
  const call = CALL.exec(m);
  if (call) out.push(`${call[1]}${python ? 'pass' : ';'}`);
  return out;
}

// Changed line numbers per file from `git diff -U0`.
export function addedLines(diff) {
  const out = new Map();
  let file = null;
  // Risk: inside a hunk an added line "++ b/x" looks like a file header, so the lines of a hunk are counted off.
  let left = 0;
  for (const line of diff.split('\n')) {
    if (left > 0) {
      if (/^[-+]/.test(line)) left--;
      continue;
    }
    if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6).trim() : null;
    const h = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!h) continue;
    const n = Number(h[3] ?? 1);
    left = Number(h[1] ?? 1) + n;
    if (!file) continue;
    for (let i = 0; i < n; i++) out.set(file, [...(out.get(file) ?? []), Number(h[2]) + i]);
  }
  return out;
}

// One fault per line before a second on any, risky lines first, then spread evenly over the change.
export function choose(lines, max) {
  const all = lines.map((l) => ({ ...l, faults: faults(l.text, l.file) })).filter((l) => l.faults.length);
  const spread = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]));
  const risky = all.filter((l) => RISK.test(l.text) || RISK.test(l.file));
  const rest = all.filter((l) => !risky.includes(l));
  const first = spread(risky, rest.length ? Math.ceil((max * 2) / 3) : max);
  const picked = [...first, ...spread(rest, max - first.length)].map((l) => ({ file: l.file, line: l.line, before: l.text, after: l.faults[0] }));
  for (const l of [...risky, ...rest]) for (const after of l.faults.slice(1)) if (picked.length < max) picked.push({ file: l.file, line: l.line, before: l.text, after });
  return picked;
}

function reason(body) {
  const line = /^[\s>*-]*\**Same behaviour\**\s*:\**\s*(.+)$/im.exec(body || '')?.[1]?.trim() ?? '';
  return line.length >= MIN_REASON ? line : null;
}

// Runs the command; resolves { ok, ms, slow }. A run past the limit counts as noticed: the fault made it hang.
function run(command, limit) {
  return new Promise((resolve) => {
    const from = Date.now();
    // Boundary: the command is the fixed text after --run in the workflow, never text of the pull request.
    // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
    const child = spawn(command, { shell: true, stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' });
    let slow = false;
    const timer = setTimeout(() => {
      slow = true;
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-child.pid, 'SIGKILL');
    }, limit);
    child.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0 && !slow, ms: Date.now() - from, slow });
    });
  });
}

export function report(r) {
  const lines = ['## Would the tests notice?', ''];
  if (r.nothing) return [...lines, r.nothing, ''].join('\n');
  if (r.old === 'red') lines.push('- With the old code back, the tests fail, as they should.');
  if (r.old === 'green') lines.push(r.reason ? `- The tests also pass with the old code. Accepted: ${r.reason}` : '- **The tests also pass with the old code, so none of them checks this change.** Add one that fails without it, or say why in the description: "Same behaviour: <why>".');
  const missed = r.tried.filter((t) => !t.noticed);
  if (r.tried.length) lines.push(`- ${r.tried.length - missed.length} of ${r.tried.length} planted faults were noticed${r.skipped ? ` (${r.skipped} more not tried, time was up)` : ''}.`);
  if (missed.length) lines.push('', 'Not noticed by any test:', '', '| Where | The code | Changed to |', '|---|---|---|', ...missed.map((t) => `| ${t.file}:${t.line} | ${cell(t.before)} | ${cell(t.after)} |`));
  return `${lines.join('\n')}\n`;
}

const cell = (s) => `\`${s.trim().slice(0, 120).replace(/`/g, "'").replace(/\|/g, '\\|')}\``;

async function main() {
  const arg = (name, other) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : other);
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const command = arg('--run');
  if (!command || !arg('--base')) throw new Error('needs --base and --run');
  process.chdir(git('rev-parse', '--show-toplevel').trim());
  // Reason: a run that is killed leaves the old code or a planted fault behind, and the next reader would take it for work.
  const marker = path.resolve(git('rev-parse', '--git-path', 'test-proof.json').trim());
  if (fs.existsSync(marker)) {
    const left = JSON.parse(fs.readFileSync(marker, 'utf8'));
    git('checkout', left.head, '--', ...left.files);
    git('reset', '-q', '--', ...left.files);
    fs.rmSync(marker);
    console.error(`An earlier run was cut off; put back: ${left.files.join(', ')}`);
  }
  if (git('status', '--porcelain', '--untracked-files=no').trim()) throw new Error('uncommitted changes: commit them first, because this edits files and puts back the committed ones');
  const base = git('merge-base', arg('--base'), 'HEAD').trim();
  const until = Date.now() + Number(arg('--seconds', 600)) * 1000;
  const wanted = (f) => CODE.test(f) && !TEST.test(f);
  const list = (filter) => git('diff', '--name-only', '--no-renames', `--diff-filter=${filter}`, '-z', base, 'HEAD').split('\0').filter((f) => f && wanted(f));
  const edited = list('M');
  const touched = [...edited, ...list('A')];
  const finish = (r, code) => {
    const text = report(r);
    if (arg('--out')) fs.writeFileSync(out, text);
    console.log(text);
    process.exitCode = code;
  };
  const out = path.resolve(arg('--out', 'proof.md'));
  if (!touched.length) return finish({ nothing: 'No product code changed.' }, 0);

  const kept = new Map(touched.map((f) => [f, fs.readFileSync(f)]));
  const restore = () => kept.forEach((bytes, f) => fs.writeFileSync(f, bytes));
  fs.writeFileSync(marker, JSON.stringify({ head: git('rev-parse', 'HEAD').trim(), files: touched }));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    restore();
    fs.rmSync(marker, { force: true });
    process.exit(130);
  });

  const good = await run(command, until - Date.now());
  if (!good.ok) fs.rmSync(marker);
  if (!good.ok) throw new Error(`the tests do not pass on the change itself (${good.slow ? 'time was up' : command})`);
  const limit = Math.max(MIN_RUN_MS, good.ms * 3);
  const r = { old: null, reason: reason(process.env.PR_BODY), tried: [], skipped: 0 };
  try {
    // Reason: a new file has no old version, and without it the tests fail on the import, which shows nothing.
    if (edited.length) {
      for (const f of edited) fs.writeFileSync(f, execFileSync('git', ['show', `${base}:${f}`], { maxBuffer: 256 * 1024 * 1024 }));
      r.old = (await run(command, limit)).ok ? 'green' : 'red';
      restore();
    }
    const lines = [];
    for (const [file, numbers] of addedLines(git('diff', '-U0', '--no-renames', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', base, 'HEAD'))) {
      if (!kept.has(file) || kept.get(file).length > MAX_BYTES) continue;
      const text = kept.get(file).toString('utf8').split('\n');
      for (const n of numbers) lines.push({ file, line: n, text: (text[n - 1] ?? '').replace(/\r$/, '') });
    }
    const plan = choose(lines, Number(arg('--mutants', 24)));
    for (const [i, t] of plan.entries()) {
      if (Date.now() + good.ms > until) {
        r.skipped = plan.length - i;
        break;
      }
      const text = kept.get(t.file).toString('utf8').split('\n');
      text[t.line - 1] = t.after + (text[t.line - 1].endsWith('\r') ? '\r' : '');
      fs.writeFileSync(t.file, text.join('\n'));
      r.tried.push({ ...t, noticed: !(await run(command, limit)).ok });
      fs.writeFileSync(t.file, kept.get(t.file));
    }
  } finally {
    restore();
    fs.rmSync(marker, { force: true });
  }
  finish(r, r.old === 'green' && !r.reason ? 1 : 0);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`Could not run: ${e.message}`);
    process.exitCode = 2;
  });
}
