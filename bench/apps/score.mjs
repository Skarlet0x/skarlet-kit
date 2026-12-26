// Starts an app per check and runs the checks of bench/apps/<app>/hidden.mjs against it.
//   node bench/apps/score.mjs <app> <folder with the app>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHECK_TIMEOUT_MS = 120_000;
const PARALLEL = 6;

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

// Reason: whoever improves the kit must not learn what these apps check, so the tools print only their counts.
export const HOLDOUTS = new Set(['halden']);

async function start(dir) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-'));
  // Reason: a sound app may refuse to start with short secrets.
  const app = { secret: 'whsec-3f1b7a90c2d84e65b1f07c39ad52e8f4', admin: 'admin-9c2e51d7f08b4a63ce17d5902fb6a84e' };
  let child;
  let log = '';
  const stop = () => new Promise((resolve) => { if (!child || child.exitCode !== null || child.signalCode) return resolve(); child.once('exit', resolve); child.kill('SIGKILL'); });
  app.alive = () => child.exitCode === null && !child.signalCode;
  app.files = () => fs.readdirSync(data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'latin1')).join('\n');
  app.restart = async (env = {}) => {
    await stop();
    const port = await freePort();
    app.url = `http://127.0.0.1:${port}`;
    const [cmd, ...args] = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts.start.split(' ');
    const full = { ...process.env, TZ: 'Asia/Tokyo', PORT: String(port), DATA_DIR: data, WEBHOOK_SECRET: app.secret, ADMIN_TOKEN: app.admin, ...env };
    for (const k of Object.keys(full)) if (full[k] === undefined) delete full[k];
    child = spawn(cmd === 'node' ? process.execPath : cmd, args, { cwd: dir, env: full, windowsHide: true });
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log = (log + d).slice(-2000)));
    for (let i = 0; i < 100; i++) {
      if (!app.alive()) throw new Error(`server stopped: ${log.slice(-300)}`);
      try { await fetch(app.url, { signal: AbortSignal.timeout(1000) }); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    throw new Error('server never answered');
  };
  app.close = async () => { await stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); };
  return app;
}

export async function score(appName, dir) {
  const { checks, client } = await import(pathToFileURL(path.join(import.meta.dirname, appName, 'hidden.mjs')));
  const queue = Object.entries(checks);
  const out = [];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length) {
      const [check, [kind, run]] = queue.shift();
      const app = await start(path.resolve(dir));
      let why;
      let timer;
      try {
        await app.restart();
        await Promise.race([run(client(app), app), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out')), CHECK_TIMEOUT_MS); })]);
      } catch (e) { why = String(e.message).split('\n').filter(Boolean).slice(0, 6).join(' ').slice(0, 220); }
      clearTimeout(timer);
      await app.close();
      out.push({ check, kind, pass: !why, why });
    }
  }));
  const order = Object.keys(checks);
  return out.sort((a, b) => order.indexOf(a.check) - order.indexOf(b.check));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  for (const c of await score(process.argv[2], process.argv[3])) console.log(`${c.pass ? 'ok  ' : 'FAIL'} ${c.kind.padEnd(7)} ${c.check}${c.why ? `: ${c.why}` : ''}`);
}
