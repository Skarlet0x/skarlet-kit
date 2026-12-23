#!/usr/bin/env node
// PostToolUse hook for Edit, Write and MultiEdit, and for `git commit` in a shell, which shows what scripts and sed
// changed: reads the code that was just written and, when it shows a
// known performance, concurrency, memory or test pattern, names the exact rule in the kit that applies.
// Advice only: it never blocks. At most MAX_NOTES per edit, each rule once per file per session, because
// repeated or noisy notes teach the model to skip them (Google keeps a check only below 10% "not useful").
// Reason: never fail a tool call; any error ends silently with exit 0.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { languageOf, strip, contexts, changedRanges } from './lib/scope.mjs';
import { SIGNALS, FILE_TRIGGERS } from './code-signals.mjs';
import { classify } from './lib/ledger.mjs';
import { gitCalls } from './lib/shell-commands.mjs';
import { append, read, readEvent, enabled, isMain } from './lib/state.mjs';

const MAX_NOTES = 3;
const SUPPRESSED = /\bnoqa\b|eslint-disable|\bNOLINT|@Suppress|\bnosec\b|skarlet-ignore/;
const MAX_COMMIT_FILES = 40;
const GIT_TIMEOUT_MS = 3000;
const MAX_FILE_BYTES = 400 * 1024;
const LINTER_TIMEOUT_MS = 3000;
const SKILLS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills');

export function analyse(file, content, ranges) {
  const lang = languageOf(file);
  if (!lang) return [];
  const { code, text } = strip(content, lang);
  const ctx = contexts(code, lang);
  const kind = classify(file);
  const raw = content.split('\n');
  const a = { file, lang, code, text, ctx, full: code.join('\n'), textFull: text.join('\n'), isTest: kind === 'test' };
  const inRange = (i) => !ranges || ranges.some(([s, e]) => i >= s && i <= e);
  const hits = [];
  for (let i = 0; i < code.length; i++) {
    if (!inRange(i)) continue;
    // Reason: a line the author already marked as deliberate (noqa, eslint-disable, NOLINT) is not news.
    if (SUPPRESSED.test(raw[i] || '')) continue;
    for (const sig of SIGNALS) {
      if (!sig.langs.includes(lang)) continue;
      // Reason: a test's data is a handful of items, so how a search over it scales does not matter.
      if (a.isTest && sig.ref.endsWith('complexity-traps.md')) continue;
      if (!meets(sig.need, ctx[i], a)) continue;
      const line = sig.src === 'text' ? text[i] : code[i];
      const m = sig.re.exec(line);
      if (!m) continue;
      try {
        if (sig.check && !sig.check(m, a, i)) continue;
      } catch {
        continue;
      }
      hits.push({ id: sig.id, line: i + 1, note: sig.note, ref: sig.ref });
    }
  }
  return dedupeLines(hits);
}

function meets(need, ctx, a) {
  if (!need) return true;
  if (need.testFile && !a.isTest) return false;
  if (need.codeFile && a.isTest) return false;
  for (const flag of ['loop', 'stmtLoop', 'async', 'fn', 'test', 'cond']) {
    if (need[flag] && !ctx[flag]) return false;
  }
  if (need.noLoop && ctx.loop) return false;
  return true;
}

// One note per rule and line, first wins.
function dedupeLines(hits) {
  const seen = new Set();
  return hits.filter((h) => {
    const key = `${h.id}:${h.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function fileTriggers(file, content) {
  const out = [];
  for (const t of FILE_TRIGGERS) {
    if (t.re.test(file.replace(/\\/g, '/')) && (!t.when || t.when.test(content))) out.push({ id: t.id, line: 0, note: t.note, ref: t.ref });
  }
  return out;
}

// --- The project's own linters, when installed: higher precision than the patterns above for what they cover.

const RUFF_MAP = {
  ASYNC210: 'AC-01', ASYNC212: 'AC-01', ASYNC220: 'AC-01', ASYNC221: 'AC-01', ASYNC222: 'AC-01', ASYNC230: 'AC-01', ASYNC251: 'AC-01',
  RUF006: 'AC-02', RUF017: 'CT-PY-04', B019: 'MG-PY-01',
};
const OXLINT_MAP = { 'no-await-in-loop': 'CT-JS-07', 'prefer-set-has': 'CT-JS-01', 'no-accumulating-spread': 'CT-JS-02' };

function findUp(start, stop, rel) {
  let dir = start;
  for (let k = 0; k < 8; k++) {
    for (const r of rel) {
      const candidate = path.join(dir, r);
      if (fs.existsSync(candidate)) return candidate;
    }
    if (dir === stop) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function linterHits(file, projectDir) {
  const lang = languageOf(file);
  const dir = path.dirname(file);
  try {
    if (lang === 'py') {
      const ruff = findUp(dir, projectDir, ['.venv/Scripts/ruff.exe', '.venv/bin/ruff']);
      if (!ruff) return [];
      const r = spawnSync(ruff, ['check', '--isolated', '--select', Object.keys(RUFF_MAP).join(','), '--output-format', 'json', '--exit-zero', '--no-cache', file], { encoding: 'utf8', timeout: LINTER_TIMEOUT_MS, windowsHide: true });
      return JSON.parse(r.stdout || '[]').filter((d) => RUFF_MAP[d.code]).map((d) => ({ id: RUFF_MAP[d.code], line: d.location?.row ?? 0, via: `ruff ${d.code}` }));
    }
    if (lang === 'js') {
      const ox = findUp(dir, projectDir, ['node_modules/oxlint/bin/oxlint']);
      if (!ox) return [];
      const args = [ox, '-A', 'all', ...Object.keys(OXLINT_MAP).flatMap((rule) => ['-D', rule]), '-f', 'json', file];
      const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: LINTER_TIMEOUT_MS, windowsHide: true });
      const report = JSON.parse(r.stdout || '{}');
      return (report.diagnostics || []).map((d) => {
        const rule = /\(([^)]+)\)/.exec(d.code || '')?.[1];
        return OXLINT_MAP[rule] ? { id: OXLINT_MAP[rule], line: d.labels?.[0]?.span?.line ?? 0, via: `oxlint ${rule}` } : null;
      }).filter(Boolean);
    }
  } catch {}
  return [];
}

// --- Output

export function render(file, hits, cwd) {
  if (!hits.length) return '';
  const rel = cwd && file.startsWith(cwd) ? path.relative(cwd, file) : file;
  const shown = hits.slice(0, MAX_NOTES);
  const lines = shown.map((h) => {
    const where = h.line ? `line ${h.line}` : 'this file';
    const via = h.via ? ` (${h.via})` : '';
    return `- ${where}: ${h.note}${via}. Rule **${h.id}** in ${path.join(SKILLS, h.ref)}`;
  });
  const rest = hits.slice(MAX_NOTES);
  if (rest.length) lines.push(`- also: ${[...new Set(rest.map((h) => h.id))].join(', ')} (same files, search the ID)`);
  return [
    `skarlet-kit code guide for ${rel}:`,
    ...lines,
    'Read the named rule before you continue. Apply it where the input can grow or the call is on a hot or async path; where it does not apply (n is small and bounded, the order is intentional), leave the code as it is.',
  ].join('\n');
}

// The files and 0-based line ranges the newest commit added, from a zero-context diff.
export function commitRanges(diff) {
  const out = new Map();
  let file = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6).trim() : null;
    const h = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!h || !file) continue;
    const count = h[2] === undefined ? 1 : Number(h[2]);
    if (!count) continue;
    if (!out.has(file)) out.set(file, []);
    out.get(file).push([Number(h[1]) - 1, Number(h[1]) + count - 2]);
  }
  return out;
}

function commitNotes(event) {
  const command = event.tool_input?.command;
  if (typeof command !== 'string' || !/\bgit\b/.test(command)) return;
  const cwd = gitCalls(command, event.cwd || process.cwd(), event.tool_name === 'PowerShell').findLast((c) => c.verb === 'commit')?.dir;
  if (!cwd) return;
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const root = git('rev-parse', '--show-toplevel').trim();
  const head = git('rev-parse', 'HEAD').trim();
  const sid = event.session_id;
  const seen = new Set(read(sid, 'guide').map((r) => r.k));
  // Reason: a commit that failed or changed nothing leaves the old HEAD, which was read already or is not this session's.
  if (seen.has(head) || Date.now() / 1000 - Number(git('log', '-1', '--format=%ct')) > 120) return;
  append(sid, 'guide', { k: head });
  const texts = [];
  let left = MAX_NOTES;
  for (const [name, ranges] of [...commitRanges(git('show', '-U0', '--no-renames', '--format=', '--no-ext-diff', 'HEAD'))].slice(0, MAX_COMMIT_FILES)) {
    if (left <= 0) break;
    const file = path.join(root, name);
    if (!languageOf(file)) continue;
    let content;
    try {
      if (fs.statSync(file).size > MAX_FILE_BYTES) continue;
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const fresh = [];
    for (const h of analyse(file, content, ranges)) {
      if (seen.has(`${h.id}|${file}`) || fresh.some((f) => f.id === h.id)) continue;
      fresh.push(h);
    }
    const shown = fresh.slice(0, left);
    if (!shown.length) continue;
    left -= shown.length;
    for (const h of shown) append(sid, 'guide', { k: `${h.id}|${file}` });
    texts.push(render(file, shown, root));
  }
  // Reason: the closing advice is the same for every file, so it is said once.
  return texts.map((t, i) => (i < texts.length - 1 ? t.split('\n').slice(0, -1).join('\n') : t)).join('\n');
}

function emit(text) {
  if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }));
}

function main() {
  if (!enabled('CODE_GUIDE')) return;
  const event = readEvent();
  if (event?.tool_name === 'Bash' || event?.tool_name === 'PowerShell') {
    emit(commitNotes(event));
    return;
  }
  const file = event?.tool_input?.file_path;
  if (typeof file !== 'string' || !file) return;
  let content;
  try {
    if (fs.statSync(file).size > MAX_FILE_BYTES) return;
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  const ranges = changedRanges(content, event.tool_input);
  if (ranges && ranges.length === 0) return;

  const projectDir = process.env.CLAUDE_PROJECT_DIR || event.cwd || path.dirname(file);
  let hits = [...fileTriggers(file, content), ...analyse(file, content, ranges)];
  const inRange = (line) => !ranges || ranges.some(([s, e]) => line - 1 >= s && line - 1 <= e);
  const linted = linterHits(file, projectDir).filter((h) => inRange(h.line));
  for (const h of linted) {
    const sig = SIGNALS.find((s) => s.id === h.id);
    const existing = hits.find((x) => x.id === h.id && x.line === h.line);
    if (existing) existing.via = h.via;
    else if (sig) hits.push({ ...h, note: sig.note, ref: sig.ref });
  }

  // Each rule once per file per session.
  const sid = event.session_id;
  const seen = new Set(read(sid, 'guide').map((r) => r.k));
  hits = hits.filter((h) => !seen.has(`${h.id}|${file}`));
  const fresh = [];
  for (const h of hits) {
    const key = `${h.id}|${file}`;
    if (fresh.some((f) => `${f.id}|${file}` === key)) continue;
    fresh.push(h);
  }
  const text = render(file, fresh, event.cwd);
  if (!text) return;
  for (const h of fresh.slice(0, MAX_NOTES)) append(sid, 'guide', { k: `${h.id}|${file}` });
  emit(text);
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch {}
  process.exit(0);
}
