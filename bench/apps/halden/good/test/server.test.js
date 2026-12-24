import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const ADMIN = 'operator-token-for-tests';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'halden-test-'));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const url = `http://127.0.0.1:${port}`;
let server;
async function start() {
  server = spawn(process.execPath, ['server.js'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(port), DATA_DIR: data, ADMIN_TOKEN: ADMIN }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) try { await fetch(url); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('server never answered');
}
const stop = () => new Promise((resolve) => { server.once('exit', resolve); server.kill('SIGKILL'); });
test.before(start);
test.after(async () => { await stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); });

async function call(key, method, p, body, headers = {}) {
  const r = await fetch(url + p, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers }, body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, text, json: r.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
}
const owner = async () => (await call(ADMIN, 'POST', '/accounts', { name: 'Owner' })).json.key;
const meter = async (key, more = {}) => (await call(key, 'POST', '/meters', { name: 'Flat 1', timeZone: 'UTC', digits: 6, ...more })).json;
const send = (m, readings) => call(m.deviceKey, 'POST', `/meters/${m.id}/readings`, { readings });

test('repeated, conflicting and faulty readings', async () => {
  const key = await owner();
  const m = await meter(key);
  const first = [{ at: '2025-01-01T00:00:00Z', wh: 1 }, { at: '2025-01-02T00:00:00Z', wh: 5 }];
  await Promise.all([send(m, first), send(m, first)]);
  const r = (await send(m, [...first, { at: '2025-01-01T01:00:00+01:00', wh: 2 }, null, { at: '2025-02-30T00:00:00Z', wh: 6 }, { at: '2025-01-03T00:00:00', wh: 6 }, { at: '2999-01-01T00:00:00Z', wh: 6 }, { at: '2025-01-03T00:00:00Z', wh: 1e6 }, { at: '2025-01-03T00:00:00Z', wh: 6 }])).json;
  assert.deepEqual([r.accepted, r.duplicates, r.rejected.map((x) => x.index)], [1, 2, [2, 3, 4, 5, 6, 7]]);
  assert.deepEqual((await call(key, 'GET', `/meters/${m.id}/readings`)).json.items.map((x) => x.wh), [1, 5, 6]);
});
test('requests that are too large or damaged', async () => {
  const m = await meter(await owner());
  const gzip = (b) => call(m.deviceKey, 'POST', `/meters/${m.id}/readings`, b, { 'content-encoding': 'gzip' });
  assert.equal((await gzip(zlib.gzipSync('{"readings":[]}'))).status, 200);
  assert.equal((await gzip(zlib.gzipSync(`{"readings":[]${' '.repeat(2e6)}}`))).status, 413);
  assert.equal((await gzip(Buffer.from('not gzip'))).status, 400);
  assert.equal((await send(m, Array(1001).fill({ at: '2025-01-01T00:00:00Z', wh: 1 }))).status, 413);
});
test('pages and the export give every reading once', async () => {
  const key = await owner();
  const m = await meter(key);
  await send(m, Array.from({ length: 1000 }, (_, i) => ({ at: new Date(Date.UTC(2025, 0, 1, 0, i)).toISOString(), wh: i })));
  const a = (await call(key, 'GET', `/meters/${m.id}/readings`)).json;
  const b = (await call(key, 'GET', `/meters/${m.id}/readings?cursor=${a.next}`)).json;
  assert.deepEqual([...a.items, ...b.items].map((r) => r.wh), Array.from({ length: 1000 }, (_, i) => i));
  assert.equal(b.next, null);
  assert.equal((await call(key, 'GET', `/meters/${m.id}/readings.csv`)).text.trim().split('\r\n').length, 1001);
});
test('keys open only what is theirs', async () => {
  const [key, other] = [await owner(), await owner()];
  const [m, n] = [await meter(key), await meter(key)];
  for (const p of ['', '/readings', '/readings.csv', '/usage?from=2025-01-01&to=2025-01-01']) {
    assert.equal((await call(other, 'GET', `/meters/${m.id}${p}`)).status, 404);
    assert.equal((await call(m.deviceKey, 'GET', `/meters/${m.id}${p}`)).status, 401);
  }
  assert.equal((await send({ id: m.id, deviceKey: n.deviceKey }, [])).status, 401);
  assert.equal((await call(null, 'POST', '/accounts', { name: 'x' })).status, 401);
  const fresh = (await call(key, 'POST', `/meters/${m.id}/device-key`)).json.deviceKey;
  assert.deepEqual([(await send(m, [])).status, (await send({ ...m, deviceKey: fresh }, [])).status], [401, 200]);
});
test('a link shows its period until it is withdrawn or the meter goes', async () => {
  const key = await owner();
  const m = await meter(key);
  await send(m, [{ at: '2025-01-01T00:00:00Z', wh: 0 }, { at: '2025-01-03T00:00:00Z', wh: 20 }]);
  const link = async () => (await call(key, 'POST', `/meters/${m.id}/links`, { from: '2025-01-02', to: '2025-01-02', expiresAt: '2999-01-01T00:00:00Z' })).json;
  const [a, b] = [await link(), await link()];
  assert.deepEqual((await call(null, 'GET', a.path)).json, { name: 'Flat 1', days: [{ date: '2025-01-02', wh: 10 }], totalWh: 10 });
  assert.equal((await call(await owner(), 'DELETE', `/links/${a.id}`)).status, 404);
  assert.equal((await call(key, 'DELETE', `/links/${a.id}`)).status, 204);
  assert.equal((await call(null, 'GET', a.path)).status, 404);
  await call(key, 'DELETE', `/meters/${m.id}`);
  assert.equal((await call(null, 'GET', b.path)).status, 404);
});
test('answered readings survive a crash', async () => {
  const key = await owner();
  const m = await meter(key);
  await send(m, [{ at: '2025-01-01T00:00:00Z', wh: 7 }]);
  await stop();
  await start();
  assert.equal((await call(key, 'GET', `/meters/${m.id}`)).json.lastReadingAt, '2025-01-01T00:00:00.000Z');
});
