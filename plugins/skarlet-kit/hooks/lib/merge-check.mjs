// Whether a pull request may be merged, read from GitHub's check results. Used by git-guard, because GitHub enforces
// nothing on a private repository without a paid plan.

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const VALUE_FLAGS = new Set(['-R', '--repo', '-b', '--body', '-F', '--body-file', '-t', '--subject', '-A', '--author-email', '--match-head-commit']);

// What a `gh` command merges: { admin, auto, target, repo }, { api: true } for a merge through the API, or null.
export function mergeTarget(words) {
  if (words[0] !== 'gh') return null;
  if (words[1] === 'api') return words.some((w) => /\/merges?(?=$|[?\s"])|mergePullRequest|enablePullRequestAutoMerge/.test(w)) ? { api: true } : null;
  const out = { admin: false, auto: false, target: null, repo: null };
  const plain = [];
  for (let i = 1; i < words.length; i++) {
    const [flag, inline] = words[i].split(/=(.*)/s);
    if (flag === '--admin') out.admin = true;
    else if (flag === '--auto') out.auto = true;
    else if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? words[++i];
      if (flag === '-R' || flag === '--repo') out.repo = value;
    } else if (!flag.startsWith('-')) plain.push(words[i]);
  }
  if (words.includes('--help') || plain[0] !== 'pr' || plain[1] !== 'merge') return null;
  out.target = plain[2] ?? null;
  return out;
}

// Why the pull request is not ready, or null. `rollup` is statusCheckRollup from `gh pr view`; the second argument says whether
// the repository runs checks on pull requests, and whether `ci-ok` is one of them.
export function mergeProblem(rollup, { checks, gate = false }) {
  const latest = new Map();
  for (const c of rollup ?? []) {
    const name = c.name ?? c.context;
    // Reason: two workflows may each have a job called `test`, and a green one must not hide the red one.
    const id = `${c.workflowName ?? ''}/${name}`;
    const at = c.startedAt ?? c.createdAt ?? '';
    const done = c.status ? c.status === 'COMPLETED' : c.state !== 'PENDING' && c.state !== 'EXPECTED';
    const known = latest.get(id);
    // Reason: a queued run has no start time yet, so it counts as newer than any finished one.
    if (!known || !done || (known.done && at >= known.at)) latest.set(id, { name, at, done, result: c.conclusion || c.state });
  }
  if (!latest.size) return checks ? 'no check has reported on it, so nothing has tested it' : null;
  const names = (keep) => [...latest.values()].filter(keep).map((c) => c.name).slice(0, 6).join(', ');
  const failed = names((c) => c.done && !PASSED.has(c.result));
  if (failed) return `these checks failed: ${failed}`;
  const running = names((c) => !c.done);
  if (running) return `these checks have not finished: ${running}`;
  const ok = [...latest.values()].filter((c) => c.name === 'ci-ok');
  if (gate && !ok.length) return 'the ci-ok gate has not reported yet';
  if (ok.some((c) => c.result !== 'SUCCESS')) return 'the ci-ok gate did not pass';
  return null;
}
