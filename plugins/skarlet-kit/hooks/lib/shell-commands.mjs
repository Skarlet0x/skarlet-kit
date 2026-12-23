// The commands inside a shell line, with the directory each one runs in. Shared by every hook that acts on `git` or `gh`.
// Reason: a pattern over the raw line reads quoted text as a command and misses `git -C <dir> push` or a second command.
// Boundary: this catches mistakes, not evasion. Aliases, scripts and values set elsewhere are not followed.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!', 'time', '{', '}']);
const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'timeout', 'xargs', 'builtin', 'winpty', 'start-process']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd']);
const CD = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl']);
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);

function toolName(word) {
  return word.replace(/\\/g, '/').split('/').pop().replace(/\.(?:exe|cmd)$/i, '').toLowerCase();
}

function resolveDir(base, raw) {
  let dir = raw.replace(/^(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE)(?=[\\/]|$)/i, () => os.homedir());
  // Compatibility: Git Bash writes C:\x as /c/x, which Node on Windows does not understand.
  if (process.platform === 'win32') dir = dir.replace(/^\/([a-zA-Z])(?=\/|$)/, '$1:/');
  const full = path.resolve(base, dir);
  // Boundary: a directory built from a variable cannot be known here, so the last known one stays.
  return fs.existsSync(full) ? full : base;
}

// Every simple command of the line in order, as { words, dir }. Quotes and redirections are removed from the words;
// `$(...)` becomes the word part `$()` and its commands are listed on their own.
export function shellCommands(line, cwd, powershell = false) {
  const src = String(line);
  const n = src.length;
  const out = [];
  let dir = cwd;
  let i = 0;
  // Values set in this line, such as `R=/repo; git -C "$R" push`.
  const vars = new Map();

  function run(raw) {
    const words = raw.map((w) => w.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => vars.get(a ?? b) ?? all));
    const set = /^(\w+)=(.*)$/s.exec(raw[0]) ?? (powershell && raw[1] === '=' && raw.length === 3 ? [, raw[0].slice(1), words[2]] : null);
    if (set && (raw.length === 1 || raw[1] === '=')) vars.set(set[1], set[2]);
    let at = 0;
    while (at < words.length && (KEYWORDS.has(words[at]) || /^\w+=/.test(words[at]) || (words[at].startsWith('$') && words[at + 1] === '=' && ++at))) at++;
    if (WRAPPERS.has(toolName(words[at] ?? ''))) {
      const tool = words.findIndex((w, k) => k > at && (SHELLS.has(toolName(w)) || toolName(w) === 'git' || toolName(w) === 'gh'));
      if (tool > 0) at = tool;
    }
    const cmd = words.slice(at);
    if (!cmd.length) return;
    const name = toolName(cmd[0]);
    if (CD.has(name)) {
      const target = cmd.slice(1).find((w) => !/^-\w/.test(w));
      if (target && target !== '-') dir = resolveDir(dir, target);
      return;
    }
    if (SHELLS.has(name) || name === 'eval') {
      const flag = name === 'eval' ? 0 : cmd.findIndex((w) => /^(?:-\w*c|-command|\/c)$/i.test(w));
      const windows = /^(?:pwsh|powershell|cmd)$/.test(name);
      const inner = flag < 0 ? '' : windows || name === 'eval' ? cmd.slice(flag + 1).join(' ') : cmd[flag + 1];
      if (inner) out.push(...shellCommands(inner, dir, windows));
      return;
    }
    out.push({ words: [name, ...cmd.slice(1)], dir });
  }

  function group(closer) {
    const outer = dir;
    list(closer);
    dir = outer;
  }

  function list(closer) {
    let words = [];
    let word = null;
    let quoted = false;
    let drop = false;
    let heredocs = [];
    const add = (s) => (word = (word ?? '') + s);
    const end = () => {
      if (word === null) return;
      if (drop) drop = false;
      else if (!quoted && (word === '{' || word === '}')) {
        if (words.length) run(words);
        words = [];
      } else words.push(word);
      word = null;
      quoted = false;
    };
    const flush = () => {
      end();
      if (words.length) run(words);
      words = [];
      drop = false;
    };
    while (i < n) {
      const c = src[i];
      const next = src[i + 1];
      if (c === closer) {
        i++;
        break;
      }
      if (c === (powershell ? '`' : '\\') && next !== undefined) {
        const newline = /^.\r?\n/.exec(src.slice(i, i + 3));
        // Reason: `C:\dir` reaches Git Bash too, so a backslash is an escape only before a character that needs one.
        if (newline) i += newline[0].length;
        else if (powershell || /[\s"'$\\;&|()<>*#`]/.test(next)) {
          add(next);
          i += 2;
        } else {
          add(c);
          i++;
        }
        continue;
      }
      const here = powershell && c === '@' && word === null ? /^@(["'])\r?\n/.exec(src.slice(i, i + 4)) : null;
      if (here) {
        const stop = src.indexOf(`\n${here[1]}@`, i);
        add(src.slice(i + here[0].length, stop < 0 ? n : stop));
        quoted = true;
        i = stop < 0 ? n : stop + 3;
      } else if (c === "'") {
        i++;
        add('');
        quoted = true;
        while (i < n && (src[i] !== "'" || (powershell && src[i + 1] === "'" && ++i))) add(src[i++]);
        i++;
      } else if (c === '"') {
        i++;
        add('');
        quoted = true;
        while (i < n && src[i] !== '"') {
          if (src[i] === (powershell ? '`' : '\\') && (powershell || /["\\$`\n]/.test(src[i + 1] ?? ''))) {
            if (src[i + 1] !== '\n') add(src[i + 1] ?? '');
            i += 2;
          } else if (src.startsWith('$(', i)) {
            i += 2;
            group(')');
            add('$()');
          } else add(src[i++]);
        }
        i++;
      } else if (src.startsWith('$(', i) || (!powershell && c === '`')) {
        i += c === '`' ? 1 : 2;
        group(c === '`' ? '`' : ')');
        add('$()');
      } else if (!powershell && src.startsWith('<<', i) && src[i + 2] !== '<') {
        const m = /^<<(-?)[ \t]*(["']?)([\w.-]+)\2/.exec(src.slice(i, i + 80));
        end();
        if (m) heredocs.push({ tag: m[3], tabs: !!m[1] });
        i += m ? m[0].length : 2;
      } else if (c === '<' || c === '>' || (c === '&' && next === '>')) {
        if (next === '(') {
          i += 2;
          group(')');
          continue;
        }
        if (word !== null && !quoted && /^(?:\d|\*)$/.test(word)) word = null;
        end();
        while (i < n && /[<>&|]/.test(src[i])) i++;
        drop = true;
      } else if (c === '(') {
        flush();
        i++;
        group(')');
      } else if (c === '\n') {
        flush();
        i++;
        for (const h of heredocs) {
          const rest = src.slice(i);
          const stop = new RegExp(`^${h.tabs ? '\\t*' : ''}${h.tag.replace(/[.-]/g, '\\$&')}\\r?$`, 'm').exec(rest);
          if (stop) i += stop.index + stop[0].length;
        }
        heredocs = [];
      } else if (/[;&|)]/.test(c)) {
        flush();
        i++;
      } else if (/\s/.test(c)) {
        end();
        i++;
      } else if (c === '#' && word === null) {
        while (i < n && src[i] !== '\n') i++;
      } else {
        add(c);
        i++;
      }
    }
    flush();
  }

  list();
  return out;
}

// The git calls of a line: { verb, args, dir }.
export function gitCalls(line, cwd, powershell) {
  const calls = [];
  for (const { words, dir: base } of shellCommands(line, cwd, powershell)) {
    if (words[0] !== 'git') continue;
    let dir = base;
    let at = 1;
    while (at < words.length && words[at].startsWith('-')) {
      if (words[at] === '-C') dir = resolveDir(dir, words[at + 1] ?? '.');
      at += GIT_VALUE_OPTIONS.has(words[at]) ? 2 : 1;
    }
    if (words[at]) calls.push({ verb: words[at], args: words.slice(at + 1), dir });
  }
  return calls;
}

const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--receive-pack', '--exec', '--repo']);

// What a `git push` updates: { remote, specs, deletes, tagsOnly, everything, force }.
export function pushTarget(args) {
  const plain = [];
  const out = { deletes: false, tags: false, everything: false, force: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (PUSH_VALUE_OPTIONS.has(a)) i++;
    else if (!a.startsWith('-')) plain.push(a);
    else if (a === '--tags') out.tags = true;
    else if (/^--(?:all|mirror|branches)$/.test(a)) out.everything = true;
    else if (a === '--delete' || /^-[a-zA-Z]*d/.test(a)) out.deletes = true;
    else if (a === '--force' || /^-[a-zA-Z]*f/.test(a)) out.force = true;
  }
  const specs = plain.slice(1);
  return { ...out, remote: plain[0] ?? 'origin', specs, tagsOnly: out.tags && !specs.length && !out.everything };
}
