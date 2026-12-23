#!/usr/bin/env node
// PreToolUse (Edit, Write, MultiEdit) on test files: when an edit removes assertions or adds a skip or focus
// marker, stop it once so the agent reconsiders; the same edit made again passes. Weakening the test is the usual way an agent turns a red run green.
// PostToolUse on the same tools: when an edit changes an expected value, uses a vaguer assertion or swallows a
// failure, tell the agent. Reason: those are often right (the spec changed), so they get a note and not a prompt.
// Reason: never block on an error; any failure ends silently with exit 0 and the edit proceeds.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { append, enabled, isMain, read, readEvent } from './lib/state.mjs';
import { classify } from './lib/ledger.mjs';
import { languageOf, strip } from './lib/scope.mjs';

const ASSERTION = /\bassert\w*(?:\.\w+)*!?\s*[(\s]|\bexpect\s*\(|\bassertThat\s*\(|\bverify\s*\(|\bshould\.|\bpytest\.raises\s*\(|\.toThrow\w*\(/g;
const MARKER = /\b(?:it|test|describe)(?:\.\w+)*\.(?:skip|only|todo)\b|\bpytest\.skip\s*\(|\b(?:xit|fit|xdescribe|fdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)\w*|#\[ignore\]|@(?:Ignore|Disabled)\b|\bunittest\.skip\w*|\btest\.fixme\s*\(/g;

function count(re, code) {
  return (code.match(re) || []).length;
}

// Assertions that pass for almost any value. `after` and not `before` means the check got weaker.
const VAGUE = /\.(?:toBeDefined|toBeTruthy|toBeFalsy|toBeNull|toBeInstanceOf)\(|\.not\.(?:toBeNull|toBeUndefined|toThrow)\(|\bexpect\.any(?:thing)?\(|\bis not None\b|\bassert(?:True|IsNotNone|IsInstance|NotNull)\b|\bassert\.ok\(|\bisinstance\(|^\s*assert\s+[\w.()[\]]+\s*$/;
const TOLERANCE = /toBeCloseTo|approx|assertAlmostEqual|isclose|allclose|closeTo|\bdelta\b|\btolerance\b/;
const SWALLOW = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept\b[^\n:]*:\s*(?:\n\s*)?pass\b|\bsuppress\(|\|\|\s*true\b/g;
const MAX_LISTED = 3;

function assertionLines(text, lang) {
  const { code, text: kept } = strip(text || '', lang);
  return kept.map((l) => l.trim()).filter((l, i) => count(ASSERTION, code[i]) > 0);
}

// What an assertion looks at: the text inside expect(...), or the left side of the comparison.
function subject(line) {
  const js = /\bexpect\s*\(((?:[^()]|\([^()]*\))*)\)/.exec(line);
  if (js) return js[1].trim();
  const call = /\b(?:assert\.\w+|self\.assert\w+|assert\w*!?)\s*\(\s*((?:[^(),]|\([^()]*\))+)/.exec(line);
  if (call) return call[1].trim();
  const py = /^assert\s+(.+?)(?:\s*(?:==|!=|<=|>=|<|>|\bis\b|\bin\b).*)?$/.exec(line);
  return py ? py[1].trim() : line;
}

// The assertions one edit changed while keeping their subject, as { before, after, how }.
export function softened(before, after, lang) {
  const b = assertionLines(before, lang);
  const a = assertionLines(after, lang);
  const gone = b.filter((l) => !a.includes(l));
  const fresh = a.filter((l) => !b.includes(l));
  const out = [];
  for (const old of gone) {
    const i = fresh.findIndex((l) => subject(l) === subject(old));
    if (i < 0) continue;
    const [next] = fresh.splice(i, 1);
    // Reason: the same assertion inside a new wrapper kept its expectation; SWALLOW judges the wrapper.
    if (next.includes(old)) continue;
    // Reason: a line that only got wrapped or gained a failure message expects the same thing.
    if (/[\\,([{]$/.test(next) || /[\\,([{]$/.test(old) || next.startsWith(`${old.replace(/\);?$/, '')},`)) continue;
    const how = VAGUE.test(next) && !VAGUE.test(old) ? 'vaguer check' : TOLERANCE.test(next) ? 'different tolerance' : 'different expectation';
    // Reason: replacing a vague check with an exact one makes the test stronger.
    if (VAGUE.test(old) && !VAGUE.test(next)) continue;
    out.push({ before: old, after: next, how });
  }
  return out;
}

function editPairs(input, original) {
  const pairs = [];
  if (typeof input.content === 'string') pairs.push([original() ?? '', input.content]);
  if (typeof input.old_string === 'string') pairs.push([input.old_string, input.new_string ?? '']);
  if (Array.isArray(input.edits)) for (const e of input.edits) pairs.push([e?.old_string ?? '', e?.new_string ?? '']);
  return pairs;
}

export function note(event) {
  const input = event?.tool_input ?? {};
  const file = input.file_path;
  if (typeof file !== 'string' || classify(file) !== 'test') return null;
  const lang = languageOf(file) || 'js';
  const changed = [];
  let swallowed = 0;
  // Reason: after a Write the old text is only in the tool's response.
  for (const [before, after] of editPairs(input, () => event.tool_response?.originalFile)) {
    if (!before) continue;
    changed.push(...softened(before, after, lang));
    swallowed += Math.max(0, count(SWALLOW, codeOf(after, lang)) - count(SWALLOW, codeOf(before, lang)));
  }
  if (!changed.length && !swallowed) return null;
  const short = (s) => (s.length > 90 ? `${s.slice(0, 87)}...` : s);
  const lines = changed.slice(0, MAX_LISTED).map((c) => `- ${c.how}: \`${short(c.before)}\` -> \`${short(c.after)}\``);
  if (changed.length > MAX_LISTED) lines.push(`- and ${changed.length - MAX_LISTED} more`);
  if (swallowed) lines.push(`- ${swallowed} new place${swallowed > 1 ? 's' : ''} where a failure is swallowed`);
  return [
    `skarlet-kit: this edit to ${path.basename(file)} changed what the test accepts.`,
    ...lines,
    'If the required behaviour changed, name that requirement in your reply. If the test was failing, fix the code and restore the expectation.',
  ].join('\n');
}

function codeOf(text, lang) {
  return strip(text || '', lang).code.join('\n');
}

// Returns { removed, added } across the edit: assertions removed and skip/focus markers added.
export function weakening(event) {
  const input = event?.tool_input ?? {};
  const file = input.file_path;
  if (typeof file !== 'string' || classify(file) !== 'test') return null;
  const lang = languageOf(file) || 'js';
  const pairs = editPairs(input, () => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  });
  let removed = 0;
  let added = 0;
  for (const [before, after] of pairs) {
    const b = codeOf(before, lang);
    const a = codeOf(after, lang);
    removed += Math.max(0, count(ASSERTION, b) - count(ASSERTION, a));
    added += Math.max(0, count(MARKER, a) - count(MARKER, b));
  }
  return removed || added ? { file, removed, added } : null;
}

export function decide(event) {
  const w = weakening(event);
  if (!w) return null;
  // Reason: a prompt would interrupt an autonomous run; the agent has the context to judge its own edit.
  const edit = createHash('sha256').update(JSON.stringify(event.tool_input)).digest('hex').slice(0, 16);
  if (read(event.session_id, 'guard').some((g) => g.h === edit)) return null;
  // Reason: when the first refusal cannot be remembered, the second try would be refused as well, and every one after it.
  if (!append(event.session_id, 'guard', { h: edit })) return null;
  const what = [
    w.removed ? `removes ${w.removed} assertion${w.removed > 1 ? 's' : ''}` : '',
    w.added ? `adds ${w.added} skip or focus marker${w.added > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' and ');
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `skarlet-kit: this edit to ${path.basename(w.file)} ${what}, so it was stopped once. If the test was failing, fix the code instead. If the required behaviour changed or the check now lives elsewhere, make the same edit again and state in your reply which behaviour is no longer checked, and why.`,
    },
  };
}

if (isMain(import.meta.url)) {
  try {
    if (enabled('TEST_GUARD')) {
      const event = readEvent();
      const text = event?.hook_event_name === 'PostToolUse' ? note(event) : null;
      const out = text
        ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }
        : event?.hook_event_name === 'PostToolUse' ? null : decide(event);
      if (out) process.stdout.write(JSON.stringify(out));
    }
  } catch {}
  process.exit(0);
}
