// Per-session state for the hooks: append-only JSON Lines files, one per session and purpose.
// Appends of one short line are safe when several hooks run in parallel; nothing is rewritten in place.
// Invariant: bounded. A file stops growing at MAX_BYTES, and files older than MAX_AGE_MS are pruned.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Reason: on Windows a program is looked up in the working directory first, so a repository could supply its own git.exe.
process.env.NoDefaultCurrentDirectoryInExePath = '1';

const MAX_BYTES = 512 * 1024;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_SCAN = 300;

export function dataDir() {
  return path.join(process.env.CLAUDE_PLUGIN_DATA || path.join(os.tmpdir(), 'skarlet-kit'), 'sessions');
}

function fileFor(sessionId, kind) {
  const id = String(sessionId || '').replace(/[^\w-]/g, '').slice(0, 80);
  return id ? path.join(dataDir(), `${id}.${kind}.jsonl`) : null;
}

function prune(dir) {
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(dir).slice(0, PRUNE_SCAN)) {
      const full = path.join(dir, name);
      try {
        if (now - fs.statSync(full).mtimeMs > MAX_AGE_MS) fs.unlinkSync(full);
      } catch {}
    }
  } catch {}
}

export function append(sessionId, kind, record) {
  const file = fileFor(sessionId, kind);
  if (!file) return false;
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      prune(dir);
    } else if (fs.statSync(file).size > MAX_BYTES) {
      return false;
    }
    fs.appendFileSync(file, JSON.stringify(record) + '\n');
    return true;
  } catch {
    return false;
  }
}

export function read(sessionId, kind) {
  const file = fileFor(sessionId, kind);
  if (!file) return [];
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

// Whether a module was started as the script. Reason: through a link, argv keeps the link and import.meta.url does not.
export function isMain(url) {
  try {
    return fs.realpathSync(process.argv[1]) === fileURLToPath(url);
  } catch {
    return false;
  }
}

// Reads the hook's JSON input from stdin; null when it is missing or malformed.
export function readEvent() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

// A plugin option set to off/false/0/no turns a hook off. Options arrive as environment variables.
export function enabled(option) {
  const value = process.env[`CLAUDE_PLUGIN_OPTION_${option}`] ?? process.env[`CLAUDE_PLUGIN_OPTION_${option.toLowerCase()}`];
  return !/^(off|false|0|no)$/i.test(String(value ?? '').trim());
}
