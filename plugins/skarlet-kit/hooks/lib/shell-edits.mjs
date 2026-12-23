// Files changed outside the file tools (sed, scripts, generators), found from git when a gate asks.
// Boundary: git does not say who changed a file, so an edit the user makes during the session counts too.
// Reason: asked at stop and push only, so ordinary shell commands pay nothing.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import './state.mjs';

const TIMEOUT_MS = 3000;
const MAX_FILES = 500;

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] });
}

// The top folder of the repository `dir` is in, or null outside one.
export function repoRoot(dir) {
  try {
    return git(['rev-parse', '--show-toplevel'], dir).trim() || null;
  } catch {
    return null;
  }
}

// Uncommitted files, and files in local commits made since `start`, whose content was written after `since`.
export function shellEdits(cwd, since, start) {
  try {
    const root = git(['rev-parse', '--show-toplevel'], cwd).trim();
    const names = new Set([
      ...git(['diff', '--name-only', '-z', 'HEAD'], root).split('\0'),
      ...git(['ls-files', '--others', '--exclude-standard', '-z'], root).split('\0'),
      // Reason: commits already on a remote came from a pull, not from this session.
      ...git(['log', 'HEAD', `--since=${new Date(start).toISOString()}`, '--name-only', '--format=', '-z', '--not', '--remotes'], root).split(/[\0\n]/),
    ]);
    const out = [];
    for (const name of [...names].filter(Boolean).slice(0, MAX_FILES)) {
      const file = path.join(root, name);
      try {
        const mtime = fs.statSync(file).mtimeMs;
        if (mtime > since) out.push({ file, mtime });
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}
