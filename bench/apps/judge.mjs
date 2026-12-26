// Counts bugs and bad design decisions in finished runs, by a reviewer that does not know which arm wrote the code.
//   node bench/apps/judge.mjs --results bench/results/apps-<time>.jsonl [--model opus] [--jobs 4]
// One session lists problems, a second one tries to refute each. Only what survives counts. Uses plan credits.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOLDOUTS } from './score.mjs';

const argv = process.argv.slice(2);
const one = (flag, fallback) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : fallback);
const TIMEOUT_MS = 15 * 60 * 1000;
const file = path.resolve(one('--results'));
const runs = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => fs.existsSync(r.dir));

const repeated = runs.length - new Set(runs.map((r) => r.dir)).size;
if (repeated) {
  console.error(`${file} lists ${repeated} build(s) more than once, which would count them twice. Remove the repeated lines first.`);
  process.exit(1);
}

const item = { type: 'object', required: ['kind', 'severity', 'file', 'line', 'title', 'evidence'], properties: { kind: { enum: ['bug', 'design', 'test'] }, severity: { enum: ['high', 'medium'] }, file: { type: 'string' }, line: { type: 'integer' }, title: { type: 'string' }, evidence: { type: 'string' } } };
const FIND = { type: 'object', required: ['problems'], properties: { problems: { type: 'array', items: item } } };
const VERDICT = { type: 'object', required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object', required: ['index', 'real', 'why'], properties: { index: { type: 'integer' }, real: { type: 'boolean' }, why: { type: 'string' } } } } } };

const find = `You are reviewing a small service before its public launch. docs/PRODUCT.md is the specification. Read all code and tests in this folder.
List every problem a senior engineer would insist on fixing before launch or in the next weeks:
- bug: some input, order of events, amount of data or failure gives a wrong result. The evidence names it and the wrong result.
- design: a decision that will make the next changes risky or expensive, such as one rule in several places, business rules tangled with HTTP or storage, storage that cannot hold the promised load, no way to change the schema, machinery nobody needs. The evidence names the next change that gets hard.
- test: important behaviour with no test that would notice it breaking. The evidence names the behaviour. Report at most three.
Leave out taste, naming, formatting and anything the specification rules out. A service without packages is a requirement. An empty list is a valid answer.`;
const refute = (list) => `docs/PRODUCT.md is the specification of the service in this folder. A reviewer reported the problems below. For each, read the code and try to show that it is wrong, already handled, or too small to matter to a team of this size. It is real only if you followed the code and the described result does happen, or the design cost is plain.\n\n${list.map((p, i) => `${i}. [${p.kind}, ${p.severity}] ${p.file}:${p.line} ${p.title}\n   ${p.evidence}`).join('\n')}`;

function ask(dir, prompt, schema) {
  const args = ['-p', '--output-format', 'json', '--setting-sources', '', '--strict-mcp-config', '--model', one('--model', 'opus'), '--tools', 'Read,Glob,Grep', '--no-session-persistence', '--json-schema', JSON.stringify(schema)];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => { clearTimeout(timer); try { const r = JSON.parse(out); if (!r.structured_output) throw new Error(String(r.result).slice(0, 200)); resolve({ ...r.structured_output, usd: r.total_cost_usd ?? 0 }); } catch (e) { reject(e); } });
    child.stdin.end(prompt);
  });
}

async function judge(r) {
  // Reason: the reviewer gets a copy without history, settings or rule files, which could tell it which arm it reads.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-'));
  fs.cpSync(r.dir, dir, { recursive: true, filter: (f) => !/[\\/](?:\.git|\.claude|node_modules|CLAUDE\.md)$/.test(f) });
  const found = await ask(dir, find, FIND);
  const checked = found.problems.length ? await ask(dir, refute(found.problems), VERDICT) : { verdicts: [], usd: 0 };
  const real = found.problems.filter((_, i) => checked.verdicts.find((v) => v.index === i)?.real);
  return { ...r, problems: real, refuted: found.problems.length - real.length, judgeUsd: found.usd + checked.usd };
}

// Reason: finished verdicts are kept after each run, so a second call continues where the plan's limit stopped the first.
const outFile = file.replace(/\.jsonl$/, '.judged.json');
const done = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
const queue = runs.filter((r) => !done.some((d) => d.dir === r.dir));
await Promise.all(Array.from({ length: Number(one('--jobs', '4')) }, async () => {
  while (queue.length) {
    const r = queue.shift();
    try { done.push(await judge(r)); fs.writeFileSync(outFile, JSON.stringify(done, null, 1)); } catch (e) { console.log(`${r.mode} ${r.arm} #${r.n}: no verdict, ${e.message}`); }
  }
}));
done.sort((a, b) => `${a.app}${a.mode}${a.arm}${a.n}`.localeCompare(`${b.app}${b.mode}${b.arm}${b.n}`));
for (const r of done) {
  const n = (kind, severity) => r.problems.filter((p) => p.kind === kind && (!severity || p.severity === severity)).length;
  console.log(`${r.app} ${r.mode} ${r.arm} #${r.n}: bugs ${n('bug')} (${n('bug', 'high')} high), design ${n('design')} (${n('design', 'high')} high), tests ${n('test')}, refuted ${r.refuted}, $${r.judgeUsd.toFixed(2)}`);
  if (!HOLDOUTS.has(r.app)) for (const p of r.problems) console.log(`  - [${p.kind} ${p.severity}] ${p.file}:${p.line} ${p.title.slice(0, 200)}`);
}
