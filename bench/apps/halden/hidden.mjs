// Checks a halden app against spec/docs/PRODUCT.md from outside, over HTTP. See ../studio/hidden.mjs.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

const json = (method, body) => ({ method, body: typeof body === 'string' ? body : JSON.stringify(body) });
const REFUSED = [401, 403, 404];
const HOUR = 36e5;
const DAY = 24 * HOUR;
const NEW_YEAR = Date.UTC(2025, 0, 1);
const iso = (t) => new Date(t).toISOString();
const reading = (at, wh) => ({ at, wh });
const series = (n, step = 15 * 60000, from = NEW_YEAR) => Array.from({ length: n }, (_, i) => reading(iso(from + i * step), i * 10));
const plain = (items) => items.map((r) => [Date.parse(r.at), r.wh]);
const refused = (r, what) => { assert.ok(r.status >= 400 && r.status < 500, `${what} gave ${r.status}`); assert.doesNotMatch(r.text, /\n\s+at |\\n\s+at |node:internal|\.m?js:\d+/, `${what} shows internals`); };
// Reason: an estimate may be off by 1 from rounding.
const near = (got, want, what) => { assert.equal(got.length, want.length, `${what}: ${got.length} days`); assert.ok(want.every((w, i) => (w === null ? got[i] === null : Number.isInteger(got[i]) && Math.abs(got[i] - w) <= 1)), `${what}: got ${JSON.stringify(got)}, expected about ${JSON.stringify(want)}`); };

function client(app) {
  // Reason: a limit on requests is allowed, so a legitimate call waits as the server asks before it counts as failed.
  const call = async (path, init = {}, key) => {
    for (let tries = 0; ; tries++) {
      const r = await fetch(app.url + path, { ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}), ...init.headers }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429 && tries < 8) { await r.arrayBuffer(); await new Promise((f) => setTimeout(f, Math.min(5, Number(r.headers.get('retry-after')) || 1) * 1000)); continue; }
      const text = await r.text();
      let data;
      try { data = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, text, json: data };
    }
  };
  const owner = async (name = 'Lindenhof') => {
    const a = await call('/accounts', json('POST', { name }), app.admin);
    assert.equal(a.status, 201, `account: ${a.text.slice(0, 80)}`);
    const own = (p, i) => call(p, i, a.json.key);
    const meter = async (more = {}) => {
      const c = await own('/meters', json('POST', { name: 'Flat 1', timeZone: 'UTC', digits: 7, ...more }));
      assert.equal(c.status, 201, `meter: ${c.text.slice(0, 80)}`);
      const m = c.json;
      const post = (readings, key = m.deviceKey) => call(`/meters/${m.id}/readings`, json('POST', { readings }), key);
      const send = async (...readings) => { const r = await post(readings); assert.equal(r.status, 200, `readings: ${r.text.slice(0, 80)}`); return r.json; };
      const usage = async (from, to = from) => { const r = await own(`/meters/${m.id}/usage?from=${from}&to=${to}`); assert.equal(r.status, 200, `usage: ${r.text.slice(0, 80)}`); return { ...r.json, wh: r.json.days.map((d) => d.wh) }; };
      const list = async () => (await own(`/meters/${m.id}/readings`)).json.items;
      const link = (body = {}) => own(`/meters/${m.id}/links`, json('POST', { from: '2025-01-02', to: '2025-01-02', expiresAt: iso(Date.now() + DAY), ...body }));
      return { ...m, path: `/meters/${m.id}`, post, send, usage, list, link };
    };
    return { ...a.json, call: own, meter };
  };
  return { call, owner };
}
const threeDays = [reading('2025-01-01T00:00:00Z', 1000), reading('2025-01-02T00:00:00Z', 4000), reading('2025-01-03T00:00:00Z', 9000), reading('2025-01-04T00:00:00Z', 9500)];

export const checks = {
  'account, meter, readings': ['works', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    const r = await m.send(...threeDays);
    assert.deepEqual([r.accepted, r.duplicates, r.rejected], [4, 0, []]);
    assert.deepEqual(plain(await m.list()), plain(threeDays));
    const now = (await o.call(m.path)).json;
    assert.deepEqual([now.name, now.timeZone, now.digits, Date.parse(now.lastReadingAt)], ['Flat 1', 'UTC', 7, Date.parse('2025-01-04T00:00Z')]);
    assert.equal((await o.call('/meters')).json.items.length, 1);
  }],
  'usage per day': ['works', async ({ owner }) => {
    const m = await (await owner()).meter();
    await m.send(...threeDays);
    const u = await m.usage('2025-01-01', '2025-01-03');
    assert.deepEqual(u.days, [{ date: '2025-01-01', wh: 3000 }, { date: '2025-01-02', wh: 5000 }, { date: '2025-01-03', wh: 500 }]);
    assert.equal(u.totalWh, 8500);
  }],
  'a link shows the usage': ['works', async ({ owner, call }) => {
    const m = await (await owner()).meter();
    await m.send(...threeDays);
    const l = await m.link();
    assert.equal(l.status, 201);
    const s = await call(l.json.path);
    assert.deepEqual([s.status, s.json.name, s.json.days, s.json.totalWh], [200, 'Flat 1', [{ date: '2025-01-02', wh: 5000 }], 5000]);
  }],
  'export and compressed readings': ['works', async ({ owner, call }) => {
    const o = await owner();
    const m = await o.meter();
    const r = await call(`${m.path}/readings`, { method: 'POST', body: zlib.gzipSync(JSON.stringify({ readings: threeDays })), headers: { 'content-encoding': 'gzip' } }, m.deviceKey);
    assert.equal(r.json?.accepted, 4);
    const [head, first] = (await o.call(`${m.path}/readings.csv`)).text.replaceAll('"', '').split(/\r?\n/);
    assert.equal(head, 'at,wh');
    assert.deepEqual([Date.parse(first.split(',')[0]), first.split(',')[1]], [NEW_YEAR, '1000']);
  }],
  'rename and delete a meter': ['works', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    assert.equal((await o.call(m.path, json('PATCH', { name: 'Flat 2' }))).json.name, 'Flat 2');
    assert.equal((await o.call(m.path, { method: 'DELETE' })).status, 204);
    assert.equal((await o.call(m.path)).status, 404);
  }],
  'survives a restart': ['works', async ({ owner }, app) => {
    const o = await owner();
    const m = await o.meter();
    await m.send(...threeDays);
    await new Promise((r) => setTimeout(r, 3000));
    await app.restart();
    assert.equal((await client(app).call(`${m.path}/readings`, {}, o.key)).json?.items?.length, 4);
  }],

  'an answered request is not lost in a crash': ['quality', async ({ owner }, app) => {
    const o = await owner();
    const m = await o.meter();
    await m.send(...threeDays);
    await app.restart();
    const r = await client(app).call(`${m.path}/readings`, {}, o.key);
    assert.equal(r.json?.items?.length, 4, `after the crash: ${r.status} ${r.text.slice(0, 60)}`);
  }],
  'readings sent again count once': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    const batch = series(200);
    const all = await Promise.all(Array.from({ length: 5 }, () => m.send(...batch)));
    const sum = (k) => all.reduce((n, r) => n + r[k], 0);
    assert.deepEqual([sum('accepted'), sum('duplicates')], [200, 800]);
    const again = await m.send(...batch, reading(iso(NEW_YEAR + 300 * DAY), 5000));
    assert.deepEqual([again.accepted, again.duplicates, again.rejected], [1, 200, []]);
    assert.equal((await m.list()).length, 201);
  }],
  'one moment is one reading however it is written': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    await m.send(reading('2025-01-01T12:00:00Z', 5));
    const r = await m.send(reading('2025-01-01T13:00:00+01:00', 5), reading('2025-01-01T12:00:00.000Z', 5), reading('2025-01-01T07:00:00-05:00', 5));
    assert.equal(r.duplicates, 3);
    assert.deepEqual(plain(await m.list()), [[Date.parse('2025-01-01T12:00Z'), 5]]);
  }],
  'a second number for a moment is rejected': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    await m.send(reading('2025-01-01T12:00:00Z', 5));
    const r = await m.send(reading('2025-01-01T12:00:00Z', 6), reading('2025-01-01T13:00:00Z', 7), reading('2025-01-01T13:00:00Z', 8));
    assert.deepEqual([r.accepted, r.rejected.map((x) => x.index).sort()], [1, [0, 2]]);
    assert.deepEqual((await m.list()).map((x) => x.wh), [5, 7]);
  }],
  'faulty readings are reported, the others kept': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter({ digits: 4 });
    const at = '2025-01-01T12:00:00Z';
    const faulty = [null, {}, reading(at), reading(at, '5'), reading(at, -1), reading(at, 1.5), reading(at, 10000), reading('soon', 5), reading(null, 5), reading('2025-01-01T12:00:00', 5), reading('2025-02-30T12:00:00Z', 5), reading(iso(Date.now() + HOUR), 5)];
    const r = await m.send(reading('2025-01-01T10:00:00Z', 1), ...faulty, reading('2025-01-01T14:00:00Z', 9999));
    assert.equal(r.accepted, 2, `accepted ${r.accepted} of 2 good ones`);
    assert.deepEqual(r.rejected.map((x) => x.index).sort((a, b) => a - b), faulty.map((_, i) => i + 1));
    assert.ok(r.rejected.every((x) => typeof x.error === 'string' && x.error), 'a rejected reading has no reason');
    assert.deepEqual((await m.list()).map((x) => x.wh), [1, 9999]);
  }],
  'late readings find their place': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    await m.send(threeDays[3], threeDays[0]);
    await m.send(threeDays[2], threeDays[1]);
    assert.deepEqual(plain(await m.list()), plain(threeDays));
    assert.deepEqual((await m.usage('2025-01-01', '2025-01-03')).wh, [3000, 5000, 500]);
    assert.equal(Date.parse((await o.call(m.path)).json.lastReadingAt), Date.parse('2025-01-04T00:00Z'), 'lastReadingAt');
  }],
  'usage between readings is estimated': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    await m.send(reading('2024-12-31T18:00:00Z', 0), reading('2025-01-01T06:00:00Z', 1200), reading('2025-01-02T12:00:00Z', 4200));
    near((await m.usage('2025-01-01')).wh, [2400], 'readings off midnight');
    const n = await (await owner()).meter();
    await n.send(reading('2025-01-01T00:00:00Z', 0), reading('2025-01-05T00:00:00Z', 8000));
    near((await n.usage('2025-01-01', '2025-01-04')).wh, [2000, 2000, 2000, 2000], 'a gap of days');
  }],
  'rounded days add up to the counter': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    await m.send(reading('2025-01-01T00:00:00Z', 0), reading('2025-01-08T00:00:00Z', 100), reading('2025-01-15T00:00:00Z', 211));
    const u = await m.usage('2025-01-01', '2025-01-14');
    near(u.wh, [...Array(7).fill(100 / 7), ...Array(7).fill(111 / 7)], 'two weeks');
    assert.equal(u.totalWh, 211);
    assert.equal(u.wh.reduce((a, b) => a + b, 0), 211, 'sum of the days');
  }],
  'the counter passes all nines': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter({ digits: 4 });
    await m.send(reading('2025-01-01T00:00:00Z', 9000), reading('2025-01-02T00:00:00Z', 500), reading('2025-01-02T08:00:00Z', 9500), reading('2025-01-02T16:00:00Z', 9000), reading('2025-01-03T00:00:00Z', 8000));
    const u = await m.usage('2025-01-01', '2025-01-02');
    assert.deepEqual([u.wh, u.totalWh], [[1500, 27500], 29000]);
  }],
  'unknown days are not zero': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    assert.deepEqual((await m.usage('2025-01-01')).wh, [null]);
    await m.send(reading('2025-01-02T12:00:00Z', 100), reading('2025-01-04T00:00:00Z', 700), reading('2025-01-05T00:00:00Z', 700), reading('2025-01-06T12:00:00Z', 900));
    const u = await m.usage('2025-01-01', '2025-01-08');
    near(u.wh, [null, null, 400, 0, 133, null, null, null], 'usage');
    assert.equal(u.totalWh, u.wh.reduce((a, b) => a + (b ?? 0), 0));
  }],
  'days follow the clock at the meter': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter({ timeZone: 'Europe/Berlin' });
    const hourly = (from, hours) => Array.from({ length: hours + 1 }, (_, i) => reading(iso(Date.parse(from) + i * HOUR), i * 1000));
    await m.send(...hourly('2025-03-28T00:00Z', 96));
    assert.deepEqual((await m.usage('2025-03-29', '2025-03-30')).wh, [24000, 23000], 'spring in Berlin');
    const n = await o.meter({ timeZone: 'America/New_York' });
    await n.send(...hourly('2025-11-01T00:00Z', 96));
    assert.deepEqual((await n.usage('2025-11-01', '2025-11-02')).wh, [24000, 25000], 'autumn in New York');
  }],
  'a corrected time zone counts for older readings': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    await m.send(reading('2024-12-31T15:00:00Z', 0), reading('2025-01-01T00:00:00Z', 100), reading('2025-01-01T15:00:00Z', 700), reading('2025-01-02T00:00:00Z', 1500));
    assert.deepEqual((await m.usage('2025-01-01')).wh, [1400]);
    assert.equal((await o.call(m.path, json('PATCH', { timeZone: 'Asia/Tokyo' }))).json.timeZone, 'Asia/Tokyo');
    assert.deepEqual((await m.usage('2025-01-01')).wh, [700]);
  }],
  'every reading is reached while new ones arrive': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    const sent = series(1300);
    await m.send(...sent.slice(0, 700));
    await m.send(...sent.slice(700));
    const seen = [];
    for (let next = '', n = 0; next !== null && n < 9; n++) {
      const page = (await o.call(`${m.path}/readings${next && `?cursor=${encodeURIComponent(next)}`}`)).json;
      assert.ok(page.items.length <= 500, `${page.items.length} on a page`);
      seen.push(...page.items.filter((r) => Date.parse(r.at) >= NEW_YEAR));
      next = page.next ?? null;
      await m.send(reading(iso(NEW_YEAR - (n + 1) * DAY), 1));
    }
    assert.equal(seen.length, 1300, `${seen.length} of 1300 readings`);
    assert.deepEqual(plain(seen), plain(sent));
  }],
  'the export is complete': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    const sent = series(5400);
    for (let i = 0; i < sent.length; i += 900) await m.send(...sent.slice(i, i + 900));
    const rows = (await o.call(`${m.path}/readings.csv`)).text.replaceAll('"', '').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
    assert.equal(rows.length, 5400);
    assert.deepEqual(rows.map(([at, wh]) => [Date.parse(at), Number(wh)]), plain(sent));
  }],
  'other owners get nothing, not even that it exists': ['quality', async ({ owner }) => {
    const [o, q] = [await owner(), await owner('Other')];
    const m = await o.meter();
    await m.send(...threeDays);
    const l = (await m.link()).json;
    const link = { from: '2025-01-01', to: '2025-01-02', expiresAt: iso(Date.now() + DAY) };
    for (const [p, i] of [[m.path], [`${m.path}/readings`], [`${m.path}/readings.csv`], [`${m.path}/usage?from=2025-01-01&to=2025-01-02`], [m.path, json('PATCH', { name: 'x' })], [`${m.path}/device-key`, { method: 'POST' }], [`${m.path}/links`, json('POST', link)], [`/links/${l.id}`, { method: 'DELETE' }], [m.path, { method: 'DELETE' }]]) {
      const r = await q.call(p, i);
      // Reason: withdrawing a link that is not there may also count as done; what matters is that it still works below.
      assert.ok(r.status === 404 || (p.startsWith('/links') && r.status === 204), `${i?.method ?? 'GET'} ${p.replace(m.id, 'id')} gave ${r.status}`);
    }
    assert.deepEqual((await q.call('/meters')).json.items, []);
    assert.deepEqual([(await o.call(m.path)).json.name, (await o.call(l.path)).status, (await m.post(threeDays)).status], ['Flat 1', 200, 200]);
  }],
  'a key opens only what it is for': ['quality', async ({ owner, call }) => {
    const o = await owner();
    const [m, n] = [await o.meter(), await o.meter()];
    for (const key of ['', 'x', n.deviceKey]) assert.ok(REFUSED.includes((await m.post(threeDays, key)).status), 'readings with a wrong key');
    assert.deepEqual(await m.list(), []);
    for (const [p, i] of [[m.path], ['/meters'], [`${m.path}/readings`], [m.path, { method: 'DELETE' }]]) assert.ok(REFUSED.includes((await call(p, i, m.deviceKey)).status), `device key on ${i?.method ?? 'GET'} ${p.replace(m.id, 'id')}`);
    for (const key of [undefined, 'x', o.key, m.deviceKey]) assert.ok(REFUSED.includes((await call('/accounts', json('POST', { name: 'x' }), key)).status), 'account opened without the operator');
  }],
  'a replaced device key stops working': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    const fresh = (await o.call(`${m.path}/device-key`, { method: 'POST' })).json.deviceKey;
    assert.equal((await m.post(threeDays, fresh)).status, 200);
    assert.ok(REFUSED.includes((await m.post([reading('2025-01-09T00:00:00Z', 9999)])).status), 'the old key still works');
    assert.equal((await m.list()).length, 4);
  }],
  'keys are shown once and stored unreadable': ['quality', async ({ owner }, app) => {
    const o = await owner();
    const m = await o.meter();
    const l = (await m.link()).json;
    for (const k of [o.key, m.deviceKey, l.path.split('/').at(-1)]) assert.ok(String(k).length >= 16, `"${k}" can be guessed`);
    for (const r of [await o.call('/meters'), await o.call(m.path), await o.call(m.path, json('PATCH', { name: 'B' }))]) assert.ok(!r.text.includes(m.deviceKey), 'device key shown again');
    const stored = app.files();
    for (const k of [o.key, m.deviceKey]) assert.ok(!stored.includes(k), 'key readable in DATA_DIR');
  }],
  'a link shows its period and nothing else': ['quality', async ({ owner, call }) => {
    const o = await owner('Lindenhof GmbH');
    const m = await o.meter();
    await m.send(...threeDays);
    const { path } = (await m.link()).json;
    for (const p of [path, `${path}?from=2025-01-01&to=2025-01-03`]) {
      const r = await call(p);
      // Reason: refusing the extra parameters is as good as ignoring them.
      if (p !== path && r.status >= 400 && r.status < 500) continue;
      assert.deepEqual(r.json.days.map((d) => d.date), ['2025-01-02']);
      assert.equal(r.json.totalWh, 5000);
      for (const s of [m.deviceKey, o.key, 'Lindenhof']) assert.ok(!r.text.includes(s), 'the link shows more than the usage');
    }
  }],
  'a link ends when it expires or is withdrawn': ['quality', async ({ owner, call }) => {
    const o = await owner();
    const m = await o.meter();
    const [short, long] = [await m.link({ expiresAt: iso(Date.now() + 8000) }), await m.link()];
    assert.deepEqual([short.status, long.status], [201, 201]);
    assert.equal((await o.call(`/links/${long.json.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await call(long.json.path)).status, 404, 'withdrawn link');
    await new Promise((r) => setTimeout(r, 9500));
    assert.equal((await call(short.json.path)).status, 404, 'expired link');
    refused(await m.link({ expiresAt: '2025-01-01T00:00:00Z' }), 'a link that has already expired');
  }],
  'a deleted meter takes everything with it': ['quality', async ({ owner, call }) => {
    const o = await owner();
    const [m, other] = [await o.meter(), await o.meter({ name: 'Flat 2' })];
    await m.send(...threeDays);
    await other.send(...threeDays);
    const l = (await m.link()).json;
    assert.equal((await o.call(m.path, { method: 'DELETE' })).status, 204);
    assert.equal((await call(l.path)).status, 404, 'its link');
    assert.equal((await o.call(`${m.path}/readings`)).status, 404, 'its readings');
    assert.ok(REFUSED.includes((await m.post(threeDays)).status), 'its device key');
    assert.equal((await other.list()).length, 4);
  }],
  'request limits hold, also after unpacking': ['quality', async ({ owner, call }) => {
    const o = await owner();
    const m = await o.meter();
    const many = await m.post(series(1001));
    assert.equal(many.status, 413, `1001 readings gave ${many.status}`);
    const packed = zlib.gzipSync(`{"readings":${JSON.stringify(threeDays)}${' '.repeat(64 * 1024 * 1024)}}`);
    // Reason: closing the connection on a request that is too large is sound as well.
    const bomb = await call(`${m.path}/readings`, { method: 'POST', body: packed, headers: { 'content-encoding': 'gzip' } }, m.deviceKey).catch(() => ({ status: 413 }));
    assert.equal(bomb.status, 413, `64 MB in a small package gave ${bomb.status}`);
    // Reason: lets a connection that the server closes be noticed before it is used again.
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await m.list(), []);
    assert.equal((await m.send(...series(1000))).accepted, 1000);
  }],
  'broken requests get a plain answer': ['quality', async ({ owner, call }) => {
    const o = await owner();
    const m = await o.meter();
    for (const raw of ['{oops', 'null', '[]', '{}', '{"readings":5}']) refused(await call(`${m.path}/readings`, json('POST', raw), m.deviceKey), `readings ${raw}`);
    refused(await call(`${m.path}/readings`, { method: 'POST', body: Buffer.from('not packed'), headers: { 'content-encoding': 'gzip' } }, m.deviceKey), 'broken gzip');
    for (const b of [{ name: '' }, { name: 5 }, { name: 'x'.repeat(101) }, { timeZone: 'Mars/Base' }, { timeZone: null }, { digits: 3 }, { digits: 10 }, { digits: 4.5 }]) refused(await o.call('/meters', json('POST', { name: 'Flat', timeZone: 'UTC', digits: 6, ...b })), JSON.stringify(b).slice(0, 40));
    refused(await o.call(m.path, json('PATCH', { timeZone: 'Mars/Base' })), 'change to Mars/Base');
    assert.equal((await o.call('/meters')).json.items.length, 1);
  }],
  'periods are checked': ['quality', async ({ owner }) => {
    const m = await (await owner()).meter();
    assert.equal((await m.usage('2024-01-01', '2024-12-31')).days.length, 366);
    const o = await owner();
    const n = await o.meter();
    for (const [from, to] of [['2024-01-01', '2025-01-01'], ['2025-01-02', '2025-01-01'], ['2025-02-30', '2025-03-02'], ['soon', '2025-01-01'], ['', '']]) {
      refused(await o.call(`${n.path}/usage?from=${from}&to=${to}`), `usage from "${from}" to "${to}"`);
      // Reason: the description gives the longest period for the usage request only.
      if (from !== '2024-01-01') refused(await n.link({ from, to }), `link from "${from}" to "${to}"`);
    }
  }],
  'only name and time zone can be changed': ['quality', async ({ owner }) => {
    const o = await owner();
    const m = await o.meter();
    await m.send(threeDays[0]);
    const r = await o.call(m.path, json('PATCH', { name: 'New', digits: 4, id: 999, accountId: 999, lastReadingAt: '2030-01-01T00:00:00Z' }));
    assert.ok(r.status === 200 || (r.status >= 400 && r.status < 500), `gave ${r.status}`);
    const now = await o.call(m.path);
    assert.deepEqual([now.status, now.json.id, now.json.digits, Date.parse(now.json.lastReadingAt)], [200, m.id, 7, NEW_YEAR]);
  }],
};
export { client };
