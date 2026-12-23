// Whether a pull request may be merged, read from GitHub's check results. Used by git-guard, because GitHub enforces
// nothing on a private repository without a paid plan.

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const VALUE_FLAGS = new Set(['-R', '--repo', '-b', '--body', '-F', '--body-file', '-t', '--subject', '-A', '--author-email', '--match-head-commit']);

// The pull request and repository named in a `gh pr merge` command: { admin, target, repo }; null for other commands.
export function mergeTarget(command) {
  const m = /\bgh\s+pr\s+merge\b([^|;&\n]*)/.exec(command);
  if (!m) return null;
  const words = (m[1].match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ''));
  const out = { admin: false, target: null, repo: null };
  for (let i = 0; i < words.length; i++) {
    const [flag, inline] = words[i].split(/=(.*)/s);
    if (flag === '--admin') out.admin = true;
    else if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? words[++i];
      if (flag === '-R' || flag === '--repo') out.repo = value;
    } else if (!flag.startsWith('-')) out.target ??= words[i];
  }
  return out;
}

// Why the pull request is not ready, or null. `rollup` is statusCheckRollup from `gh pr view`.
export function mergeProblem(rollup, hasWorkflows) {
  const latest = new Map();
  for (const c of rollup ?? []) {
    const name = c.name ?? c.context;
    const at = c.startedAt ?? c.createdAt ?? '';
    if (!latest.has(name) || at >= latest.get(name).at) latest.set(name, { at, done: c.status ? c.status === 'COMPLETED' : c.state !== 'PENDING' && c.state !== 'EXPECTED', result: c.conclusion || c.state });
  }
  if (!latest.size) return hasWorkflows ? 'no check has reported on it, so nothing has tested it' : null;
  const names = (keep) => [...latest].filter(([, c]) => keep(c)).map(([n]) => n).slice(0, 6).join(', ');
  const failed = names((c) => c.done && !PASSED.has(c.result));
  if (failed) return `these checks failed: ${failed}`;
  const running = names((c) => !c.done);
  if (running) return `these checks have not finished: ${running}`;
  if (latest.has('ci-ok') && latest.get('ci-ok').result !== 'SUCCESS') return 'the ci-ok gate did not pass';
  return null;
}
