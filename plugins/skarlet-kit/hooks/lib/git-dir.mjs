// The directory a git command in a shell line runs in: `git -C <dir>`, else the last `cd <dir>` before it, else cwd.
// Reason: agents work in worktrees and write `cd <worktree> && git commit`, while the event's cwd stays the session's.

import fs from 'node:fs';
import path from 'node:path';

const PATH = String.raw`(?:"([^"]+)"|'([^']+)'|([^\s;&|"']+))`;

function resolve(base, dir) {
  // Compatibility: Git Bash writes C:\x as /c/x, which Node on Windows does not understand.
  const native = process.platform === 'win32' ? dir.replace(/^\/([a-zA-Z])(?=\/|$)/, '$1:/') : dir;
  return path.resolve(base, native);
}

export function gitDir(command, cwd, verb = String.raw`\w+`) {
  const git = new RegExp(String.raw`\bgit\b((?:\s+-[cC]\s+${PATH})*)\s+(?:${verb})\b`).exec(command);
  if (!git) return cwd;
  let dir = cwd;
  for (const m of command.slice(0, git.index).matchAll(new RegExp(String.raw`(?:^|[;&|\n(]\s*)(?:cd|Set-Location|pushd)\s+${PATH}`, 'g'))) dir = resolve(dir, m[1] ?? m[2] ?? m[3]);
  for (const m of git[1].matchAll(new RegExp(String.raw`-C\s+${PATH}`, 'g'))) dir = resolve(dir, m[1] ?? m[2] ?? m[3]);
  // Boundary: a directory built from a variable cannot be known here.
  return fs.existsSync(dir) ? dir : cwd;
}
