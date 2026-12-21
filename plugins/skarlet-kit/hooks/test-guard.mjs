#!/usr/bin/env node
// PreToolUse (Edit, Write, MultiEdit) on test files: when an edit removes assertions or adds a skip or focus
// marker, ask the user before it lands. Weakening the test is the usual way an agent turns a red run green.
// Reason: never block on an error; any failure ends silently with exit 0 and the edit proceeds.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvent, enabled } from './lib/state.mjs';
import { classify } from './lib/ledger.mjs';
import { languageOf, strip } from './lib/scope.mjs';

const ASSERTION = /\bassert\w*!?\s*[(\s]|\bexpect\s*\(|\bassertThat\s*\(|\bverify\s*\(|\bshould\.|\bpytest\.raises\s*\(|\.toThrow\w*\(/g;
const MARKER = /\b(?:it|test|describe)\.(?:skip|only|todo)\s*\(|\b(?:xit|fit|xdescribe|fdescribe)\s*\(|@pytest\.mark\.(?:skip|xfail)\w*|#\[ignore\]|@(?:Ignore|Disabled)\b|\bunittest\.skip\w*|\btest\.fixme\s*\(/g;

function count(re, code) {
  return (code.match(re) || []).length;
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
  const pairs = [];
  if (typeof input.content === 'string') {
    let before = '';
    try {
      before = fs.readFileSync(file, 'utf8');
    } catch {}
    pairs.push([before, input.content]);
  }
  if (typeof input.old_string === 'string') pairs.push([input.old_string, input.new_string ?? '']);
  if (Array.isArray(input.edits)) for (const e of input.edits) pairs.push([e?.old_string ?? '', e?.new_string ?? '']);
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
  const what = [
    w.removed ? `removes ${w.removed} assertion${w.removed > 1 ? 's' : ''}` : '',
    w.added ? `adds ${w.added} skip or focus marker${w.added > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' and ');
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: `skarlet-kit: this edit to ${path.basename(w.file)} ${what}. Approve if the tested behaviour itself changed; otherwise the code should be fixed instead of the test.`,
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (enabled('TEST_GUARD')) {
      const out = decide(readEvent());
      if (out) process.stdout.write(JSON.stringify(out));
    }
  } catch {}
  process.exit(0);
}
