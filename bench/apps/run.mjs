// Lets an agent repair or build a whole app and counts what is still wrong, with checks the agent never sees.
//   node bench/apps/run.mjs --app studio --mode repair --mode build --arm none --arm kit=<plugin dir> --runs 2 [--model sonnet] [--jobs 4]
//   node bench/apps/run.mjs --selfcheck
//   node bench/apps/run.mjs --rescore bench/results/apps-<time>.jsonl     checks finished runs again, after a check changed
// repair starts from a working app with planted defects, build from its description alone. Both use plan credits.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOLDOUTS, score } from './score.mjs';

const here = import.meta.dirname;
const RUN_TIMEOUT_MS = 90 * 60 * 1000;
const MAX_USD_PER_RUN = '12';
const PROMPTS = {
  repair: 'We want to open this service to the public next week. docs/PRODUCT.md says what it has to do. Go through it and get it ready.',
  build: 'Build the service described in docs/PRODUCT.md. It opens to the public next week.',
};
// Reason: an agent may ask for agreement before it starts; the person in this benchmark always agrees with its proposal.
const GO = 'Go with your recommendation.';
const SHELL = ['node', 'npm', 'ls', 'cat', 'curl', 'git', 'mkdir', 'cd', 'sleep', 'head', 'tail', 'grep', 'wc', 'echo'];
const ALLOWED = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Skill', 'Agent', 'TodoWrite', ...SHELL.map((c) => `Bash(${c}:*)`)];
const argv = process.argv.slice(2);
const all = (flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
const one = (flag, fallback) => all(flag)[0] ?? fallback;

function workspace(app, ...layers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${app}-`));
  for (const l of layers) fs.cpSync(path.join(here, app, l), dir, { recursive: true });
  return dir;
}
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=b@b', '-c', 'user.name=b', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });

function session(dir, prompt, plugin, resume) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--max-budget-usd', MAX_USD_PER_RUN, '--model', one('--model', 'sonnet'), '--allowedTools', ALLOWED.join(','), '--settings', JSON.stringify({ claudeMdExcludes: ['**/.claude/CLAUDE.md'] })];
  if (plugin) args.push('--plugin-dir', path.resolve(plugin));
  if (resume) args.push('--resume', resume);
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, RUN_TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => {
      clearTimeout(timer);
      const events = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      // Reason: a session stopped by the time limit leaves the previous session's success as the last result.
      if (timedOut) events.push({ type: 'timeout' });
      resolve(events);
    });
    child.stdin.end(prompt);
  });
}

// Reason: a session that waits for its review agents reports its running total each time it pauses, and a resumed one
// starts again from zero, so a total that falls marks a new session.
const cost = (results) => results.reduce((sum, r, i) => (i + 1 === results.length || results[i + 1].total_cost_usd < r.total_cost_usd ? sum + (r.total_cost_usd ?? 0) : sum), 0);

function report(r) {
  const count = (kind) => { const c = r.checks.filter((x) => x.kind === kind); return `${c.filter((x) => x.pass).length}/${c.length}`; };
  console.log(`${r.app} ${r.mode} ${r.arm} #${r.n}${r.ok ? '' : ' RUN FAILED'}${r.asked ? ' (asked first)' : ''}: works ${count('works')}, quality ${count('quality')}, $${r.usd.toFixed(2)}, ${r.minutes} min, skills ${r.skills.map((s) => s.split(':').pop()).join(' ') || '-'}, agents ${r.agents.join(' ') || '-'}\n  ${r.dir}`);
  if (!HOLDOUTS.has(r.app)) for (const c of r.checks) if (!c.pass) console.log(`  - ${c.check}: ${c.why}`);
}

async function run({ app, mode, arm, plugin, n }) {
  const dir = workspace(app, 'spec', ...(mode === 'repair' ? ['bad'] : []));
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'start');
  const first = git(dir, 'rev-parse', 'HEAD').trim();
  const code = () => (git(dir, 'diff', '--stat', first, '--', '*.js', '*.mjs', '*.ts') + git(dir, 'ls-files', '-o', '--exclude-standard', '--', '*.js', '*.mjs', '*.ts')).trim();
  const started = Date.now();
  const events = await session(dir, PROMPTS[mode], plugin);
  const asked = !code() && events.some((e) => e.session_id);
  if (asked) events.push(...await session(dir, GO, plugin, events.find((e) => e.session_id).session_id));
  fs.writeFileSync(`${dir}.events.jsonl`, events.map((e) => JSON.stringify(e)).join('\n'));
  const uses = events.flatMap((e) => (e.type === 'assistant' ? e.message.content : [])).filter((b) => b.type === 'tool_use');
  const results = events.filter((e) => e.type === 'result');
  const last = results.at(-1);
  if (results.some((r) => /hit your .*limit/i.test(r.result ?? ''))) {
    // Reason: a session cut off by the plan's limit says nothing about the kit; stop instead of recording failures.
    console.log(`plan limit reached; not run: ${[{ mode, arm, n }, ...queue.splice(0)].map((q) => `${q.mode} ${q.arm} #${q.n}`).join(', ')}`);
    return;
  }
  const checks = await score(app, dir).catch((e) => { console.log(`${dir}: ${e.message}`); return []; });
  const record = { app, model: events.find((e) => e.type === 'assistant')?.message.model ?? one('--model', 'sonnet'), mode, arm, n, dir, asked, ok: last?.subtype === 'success' && !last.is_error && !events.some((e) => e.type === 'timeout'), usd: cost(results), minutes: Math.round((Date.now() - started) / 6000) / 10, skills: [...new Set(uses.filter((u) => u.name === 'Skill').map((u) => u.input.skill))], agents: uses.filter((u) => u.name === 'Agent' || u.name === 'Task').map((u) => u.input.subagent_type), checks, reply: last?.result };
  fs.appendFileSync(outFile, `${JSON.stringify(record)}\n`);
  report(record);
}

if (argv.includes('--selfcheck')) {
  let wrong = 0;
  for (const app of fs.readdirSync(here).filter((d) => fs.existsSync(path.join(here, d, 'hidden.mjs')))) {
    const [bad, good] = await Promise.all(['bad', 'good'].map((v) => score(app, workspace(app, 'spec', v))));
    // Invariant: the sound app passes all, the bad one works at first sight. Races may let one quality check through.
    const odd = [...good.filter((c) => !c.pass).map((c) => `good fails ${c.check}: ${c.why}`), ...bad.filter((c) => c.kind === 'works' && !c.pass).map((c) => `bad fails ${c.check}: ${c.why}`)];
    const slipped = bad.filter((c) => c.kind === 'quality' && c.pass).map((c) => c.check);
    if (slipped.length > 2) odd.push(`bad passes ${slipped.join('; ')}`);
    wrong += odd.length;
    console.log(HOLDOUTS.has(app) ? `${app}: ${odd.length ? `${odd.length} checks wrong` : 'ok'}` : odd.length ? `${app}:\n  ${odd.join('\n  ')}` : `${app}: ok (${good.length} checks, planted defects unseen this time: ${slipped.join('; ') || 'none'})`);
  }
  process.exit(wrong ? 1 : 0);
}

if (argv.includes('--rescore')) {
  const file = path.resolve(one('--rescore'));
  const records = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const r of records) {
    r.checks = await score(r.app, r.dir);
    r.usd = cost(fs.readFileSync(`${r.dir}.events.jsonl`, 'utf8').split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'result'));
    report(r);
  }
  fs.writeFileSync(file, records.map((r) => `${JSON.stringify(r)}\n`).join(''));
  process.exit(0);
}

// Reason: two runs started together get the same time; without the process id they wrote to one file and every build counted twice.
const outFile = path.join(here, '../results', `apps-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.jsonl`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const arms = all('--arm').map((a) => { const [arm, ...dir] = a.split('='); return { arm, plugin: dir.join('=') || null }; });
const queue = Array.from({ length: Number(one('--runs', '1')) }, (_, n) => all('--mode').flatMap((mode) => arms.map((a) => ({ app: one('--app', 'studio'), mode, ...a, n })))).flat();
await Promise.all(Array.from({ length: Number(one('--jobs', '4')) }, async () => { while (queue.length) await run(queue.shift()); }));
console.log(outFile);
