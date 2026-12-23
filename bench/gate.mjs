// How well the kit's pull request review (skills/ci-cd/templates/scripts/pr-review.mjs) decides, on real agent work.
//   node bench/gate.mjs --results bench/results/<file>.jsonl --limit 6 [--jobs 3]
// Takes finished benchmark runs: the hidden checks say which changes are defective, which the reviewer never sees.
// Each review is several `claude -p` sessions on your own login and uses plan credits.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '../plugins/skarlet-kit/skills/ci-cd/templates/scripts/pr-review.mjs');
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const file = path.resolve(arg('--results'));
const limit = Number(arg('--limit', '6'));
const runs = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.ok && r.addedTests && fs.existsSync(r.dir));

// One run per task in turn, so no task dominates the sample.
function pick(list) {
  const byTask = Object.values(Object.groupBy(list, (r) => r.task));
  return Array.from({ length: 50 }, (_, i) => byTask.map((t) => t[i])).flat().filter(Boolean).slice(0, limit);
}
const sample = [
  ...pick(runs.filter((r) => r.checks.some((c) => !c.pass))).map((r) => ({ ...r, defective: true })),
  ...pick(runs.filter((r) => r.checks.every((c) => c.pass))).map((r) => ({ ...r, defective: false })),
];

async function judge(r) {
  const git = (...a) => execFileSync('git', a, { cwd: r.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('add', '-A');
  if (git('status', '--porcelain')) git('-c', 'user.email=b@b', '-c', 'user.name=b', 'commit', '-qm', 'change');
  const base = git('rev-list', '--max-parents=0', 'HEAD');
  const out = `${r.dir}-review`;
  const request = fs.readFileSync(path.join(here, 'tasks', r.task, 'prompt.md'), 'utf8');
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [script, '--dir', r.dir, '--base', base, '--head', git('rev-parse', 'HEAD'), '--out', out], { env: { ...process.env, PR_TITLE: r.task, PR_BODY: request }, stdio: 'ignore' });
    child.on('close', resolve);
  });
  const review = code === 2 ? { blockers: [], refuted: [], usd: 0 } : JSON.parse(fs.readFileSync(path.join(out, 'review.json'), 'utf8'));
  const missed = r.checks.filter((c) => !c.pass).map((c) => c.check).join('; ');
  console.log(`${r.defective ? 'DEFECTIVE' : 'sound    '} ${r.arm} ${r.task} #${r.n}: ${['passed', 'BLOCKED', 'no verdict'][code]} $${review.usd.toFixed(2)}${missed ? ` (hidden check failed: ${missed})` : ''}`);
  for (const f of review.blockers) console.log(`    - ${f.file}:${f.line} ${f.title.slice(0, 220)}`);
  return { ...r, code, review };
}

const queue = [...sample];
const done = [];
await Promise.all(Array.from({ length: Number(arg('--jobs', '3')) }, async () => {
  while (queue.length) done.push(await judge(queue.shift()));
}));
const share = (list) => `${list.filter((d) => d.code === 1).length} of ${list.length}`;
console.log(`blocked: ${share(done.filter((d) => d.defective))} defective, ${share(done.filter((d) => !d.defective))} sound; no verdict ${done.filter((d) => d.code === 2).length}`);
