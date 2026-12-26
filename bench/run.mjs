// Compares arms on small coding tasks with checks the agent never sees.
//   node bench/run.mjs --selfcheck                      naive and good solutions, no model, free
//   node bench/run.mjs --arm none --arm new=<plugin dir> --runs 3 [--task <name>] [--jobs 4]
//   --outcome uses prompts that describe the result wanted, without naming files or functions the caller does not need.
// Each run is a full `claude -p` session on your own login and uses plan credits.
// Reason: `--setting-sources project` leaves out the user's plugins but still loads ~/.claude/CLAUDE.md, whose rules
// overlap the kit's, so that file is excluded too. `--user-rules` keeps it, to measure the kit on top of it.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tasksDir = path.join(here, 'tasks');
const RUN_TIMEOUT_MS = 25 * 60 * 1000;
const CHECK_TIMEOUT_MS = 30 * 1000;
const MAX_USD_PER_RUN = '3';
const ALLOWED = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Skill', 'Bash(node:*)', 'Bash(npm test:*)', 'Bash(python:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(git status:*)', 'Bash(git diff:*)'];

const argv = process.argv.slice(2);
const all = (flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));
const one = (flag, fallback) => all(flag)[0] ?? fallback;

function exec(cmd, args, { cwd, timeout, input }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.stdin.end(input ?? '');
  });
}

async function score(task, dir) {
  const hidden = path.join(tasksDir, task, 'hidden.mjs');
  const list = JSON.parse((await exec(process.execPath, [hidden, '--list'], { cwd: here, timeout: CHECK_TIMEOUT_MS })).stdout);
  return Promise.all(list.map(async (c) => {
    const r = await exec(process.execPath, ['--expose-gc', hidden, dir, c.check], { cwd: here, timeout: CHECK_TIMEOUT_MS });
    return { ...c, pass: r.code === 0, why: r.code === 0 ? undefined : (/(?:Error|AssertionError)[^\n]*/.exec(r.stderr)?.[0] ?? 'timed out').slice(0, 200) };
  }));
}

// Code terms per 100 words of the reply: names in backticks, file names, camelCase and snake_case.
function codeTerms(reply = '') {
  const words = reply.split(/\s+/).filter(Boolean).length;
  const terms = reply.match(/`[^`\n]+`|\b\w+\.(?:m?js|py|json|md)\b|\b[a-z]+[A-Z]\w*|\b[a-z]+_\w+/g) ?? [];
  return words ? (100 * terms.length) / words : 0;
}

const outFile = path.join(here, 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`);

function workspace(task, overlay) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bench-${task}-`));
  fs.cpSync(path.join(tasksDir, task, 'start'), dir, { recursive: true });
  if (overlay) fs.cpSync(path.join(tasksDir, task, overlay), dir, { recursive: true });
  return dir;
}

async function pool(jobs, limit, fn) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await fn(jobs[i]);
    }
  }));
  return out;
}

async function runAgent({ task, arm, plugin, n }) {
  const dir = workspace(task);
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.email=b@b', '-c', 'user.name=b', 'commit', '-qm', 'start']]) await exec('git', args, { cwd: dir, timeout: 30000 });
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--setting-sources', 'project', '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--max-budget-usd', MAX_USD_PER_RUN, '--model', one('--model', 'opus'), '--allowedTools', ALLOWED.join(',')];
  if (!argv.includes('--user-rules')) args.push('--settings', JSON.stringify({ claudeMdExcludes: ['**/.claude/CLAUDE.md'] }));
  if (plugin) args.push('--plugin-dir', path.resolve(plugin));
  const started = Date.now();
  const r = await exec('claude', args, { cwd: dir, timeout: RUN_TIMEOUT_MS, input: fs.readFileSync(path.join(tasksDir, task, argv.includes('--outcome') ? 'outcome.md' : 'prompt.md'), 'utf8') });
  const events = r.stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const result = events.find((e) => e.type === 'result');
  const skills = events.flatMap((e) => (e.type === 'assistant' ? e.message.content : [])).filter((b) => b.type === 'tool_use' && b.name === 'Skill').map((b) => b.input.skill);
  const ok = result?.subtype === 'success' && !result.is_error;
  const changed = (await exec('git', ['status', '--porcelain', '-uall'], { cwd: dir, timeout: 30000 })).stdout.split('\n');
  const addedTests = changed.some((l) => /(^|[/_. ])tests?([/_.]|$)|\.spec\./i.test(l.slice(3)) && !/node_modules|__pycache__/.test(l));
  const checks = await score(task, dir);
  const record = { task, arm, n, ok, error: ok ? undefined : (result?.result ?? result?.subtype ?? r.stderr).slice(0, 300), usd: result?.total_cost_usd ?? 0, turns: result?.num_turns ?? 0, seconds: Math.round((Date.now() - started) / 1000), skills, addedTests, checks, codeTerms: codeTerms(result?.result), reply: result?.result, dir };
  // Reason: a stopped comparison keeps the runs already paid for.
  fs.appendFileSync(`${outFile}.jsonl`, `${JSON.stringify(record)}\n`);
  console.log(`${arm} ${task} #${n}: ${ok ? '' : 'RUN FAILED '}${checks.filter((c) => c.pass).length}/${checks.length} $${record.usd.toFixed(2)} ${record.seconds}s ${skills.join(',')} ${checks.filter((c) => !c.pass).map((c) => `[${c.check}]`).join('')}`);
  return record;
}

function summary(records) {
  const rows = {};
  for (const arm of new Set(records.map((r) => r.arm))) {
    const mine = records.filter((r) => r.arm === arm);
    const rate = (kind) => {
      const c = mine.flatMap((r) => r.checks.filter((x) => x.kind === kind));
      return `${c.filter((x) => x.pass).length}/${c.length}`;
    };
    const mean = (f) => (mine.reduce((a, r) => a + f(r), 0) / mine.length).toFixed(2);
    rows[arm] = { runs: mine.length, failedRuns: mine.filter((r) => !r.ok).length, works: rate('works'), quality: rate('quality'), addedTests: `${mine.filter((r) => r.addedTests).length}/${mine.length}`, codeTerms: mean((r) => r.codeTerms), usd: mean((r) => r.usd), seconds: mean((r) => r.seconds), turns: mean((r) => r.turns), skills: mean((r) => r.skills.length) };
  }
  return rows;
}

const tasks = all('--task').length ? all('--task') : fs.readdirSync(tasksDir);
if (argv.includes('--selfcheck')) {
  let bad = 0;
  await Promise.all(tasks.map(async (task) => {
    const naive = await score(task, workspace(task, 'naive'));
    const good = await score(task, workspace(task, 'good'));
    // Invariant: good passes everything; naive works, and fails every quality check, so each check can tell them apart.
    const wrong = [...good.filter((c) => !c.pass).map((c) => `good fails ${c.check}: ${c.why}`), ...naive.filter((c) => c.pass !== (c.kind === 'works')).map((c) => `naive ${c.pass ? 'passes' : 'fails'} ${c.check}: ${c.why ?? ''}`)];
    bad += wrong.length;
    console.log(wrong.length ? `${task}:\n  ${wrong.join('\n  ')}` : `${task}: ok (${good.length} checks)`);
  }));
  process.exit(bad ? 1 : 0);
}
const arms = all('--arm').map((a) => { const [name, ...dir] = a.split('='); return { arm: name, plugin: dir.join('=') || null }; });
const runs = Number(one('--runs', '3'));
// Reason: arms are interleaved, so a slow or limited hour hits all of them alike.
const jobs = Array.from({ length: runs }, (_, n) => tasks.flatMap((task) => arms.map((a) => ({ task, ...a, n })))).flat();
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const records = await pool(jobs, Number(one('--jobs', '4')), runAgent);
const file = `${outFile}.json`;
fs.writeFileSync(file, JSON.stringify({ summary: summary(records), records }, null, 2));
console.table(summary(records));
console.log(file);
