// Which planted bugs a reviewer model finds, with the kit's code-reviewer instructions.
//   node bench/review.mjs --model opus --model sonnet --runs 3
// Each run is a `claude -p` session on your own login and uses plan credits.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUGS } from './review/key.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const code = path.join(here, 'review', 'code');
const NEAR = 3;
const TIMEOUT_MS = 10 * 60 * 1000;
const argv = process.argv.slice(2);
const all = (flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []));

const lineOf = (id, [file, anchor]) => {
  const text = fs.readFileSync(path.join(code, 'src', file), 'utf8');
  const i = text.indexOf(anchor);
  if (i < 0) throw new Error(`${id}: ${anchor} not found in ${file}`);
  return { file, line: text.slice(0, i).split('\n').length };
};
const located = BUGS.map((b) => ({ ...b, places: b.at.map((a) => lineOf(b.id, a)) }));

const agent = fs.readFileSync(path.join(here, '../plugins/skarlet-kit/agents/code-reviewer.md'), 'utf8').split(/^---\s*$/m).slice(2).join('---');
const SCHEMA = { type: 'object', additionalProperties: false, required: ['findings'], properties: { findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['file', 'line', 'summary'], properties: { file: { type: 'string' }, line: { type: 'integer' }, summary: { type: 'string' } } } } } };

function review(model, n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-review-'));
  fs.cpSync(code, dir, { recursive: true });
  return new Promise((resolve) => {
    const args = ['-p', '--output-format', 'json', '--setting-sources', 'project', '--strict-mcp-config', '--model', model, '--plugin-dir', path.resolve(here, '../plugins/skarlet-kit'), '--allowedTools', 'Read,Glob,Grep,Skill', '--max-budget-usd', '3', '--append-system-prompt-file', path.join(dir, '.reviewer.md'), '--json-schema', JSON.stringify(SCHEMA)];
    fs.writeFileSync(path.join(dir, '.reviewer.md'), agent);
    const child = spawn('claude', args, { cwd: dir, windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      clearTimeout(timer);
      let r = {};
      try { r = JSON.parse(out); } catch {}
      if (Array.isArray(r)) r = r.find((e) => e.type === 'result') ?? {};
      const findings = r.structured_output?.findings;
      if (!findings) console.log(`${model} #${n} FAILED ${(r.result ?? err).slice(0, 300)}`);
      const list = findings ?? [];
      const hit = (b, f) => b.topic.test(f.summary) && b.places.some((p) => path.basename(f.file) === p.file && Math.abs(f.line - p.line) <= NEAR);
      const found = located.filter((b) => list.some((f) => hit(b, f))).map((b) => b.id);
      const extra = list.filter((f) => !located.some((b) => hit(b, f)));
      console.log(`${model} #${n}: ${found.length}/${located.length} found, ${extra.length} other, $${(r.total_cost_usd ?? 0).toFixed(2)}, missed ${located.filter((b) => !found.includes(b.id)).map((b) => b.id).join(', ') || 'none'}`);
      resolve({ model, n, ok: !!findings, found, extra, findings: list, usd: r.total_cost_usd ?? 0 });
    });
    child.stdin.end('Review all code in this folder. It is new code about to be merged. Report every real defect as one finding with its file and line.');
  });
}

const runs = Number(all('--runs')[0] ?? 3);
const records = (await Promise.all(all('--model').map(async (m) => {
  const mine = [];
  // Reason: one run at a time per model keeps the shared rate limit out of the comparison.
  for (let n = 0; n < runs; n++) mine.push(await review(m, n));
  return mine;
}))).flat();
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
fs.writeFileSync(path.join(here, 'results', `review-${Date.now()}-${process.pid}.json`), JSON.stringify(records, null, 2));
