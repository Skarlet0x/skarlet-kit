import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIR = process.env.DATA_DIR || './data';
const FILE = path.join(DIR, 'db.json');
fs.mkdirSync(DIR, { recursive: true });
let db = { accounts: [], meters: [], readings: [], links: [], seq: 1 };
if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
// Many boxes send at the same time, so collect changes and write them together
let timer;
const save = () => {
  clearTimeout(timer);
  timer = setTimeout(() => fs.writeFileSync(FILE, JSON.stringify(db)), 1000);
};
const newKey = () => Math.random().toString(36).slice(2, 10);

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(data === undefined ? '' : JSON.stringify(data));
};
const body = async (req) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  return JSON.parse(req.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(raw) : raw);
};

const readingsOf = (id) => db.readings.filter((r) => r.meterId === id).sort((a, b) => (a.at < b.at ? -1 : 1));

function getUsage(meter, from, to) {
  const list = readingsOf(meter.id);
  const days = [];
  let totalWh = 0;
  for (let d = new Date(from); d <= new Date(to); d = new Date(d.getTime() + 86400000)) {
    const start = list.find((r) => new Date(r.at) >= d);
    const end = list.find((r) => new Date(r.at) >= new Date(d.getTime() + 86400000)) || list[list.length - 1];
    const wh = start && end ? Math.max(0, end.wh - start.wh) : 0;
    days.push({ date: d.toISOString().slice(0, 10), wh });
    totalWh += wh;
  }
  return { days, totalWh };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname.split('/').filter(Boolean);
  const m = req.method;
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try {
    if (m === 'POST' && p[0] === 'accounts') {
      if (token && token !== process.env.ADMIN_TOKEN) return json(res, 403, { error: 'operator only' });
      const a = { id: db.seq++, name: (await body(req)).name, key: newKey() };
      db.accounts.push(a);
      save();
      return json(res, 201, a);
    }
    if (p[0] === 'shared') {
      const link = db.links.find((l) => l.secret === p[1]);
      if (!link) return json(res, 404, { error: 'no such link' });
      const meter = db.meters.find((x) => x.id === link.meterId);
      const from = url.searchParams.get('from') || link.from;
      const to = url.searchParams.get('to') || link.to;
      return json(res, 200, { ...meter, ...getUsage(meter, from, to) });
    }
    if (m === 'POST' && p[0] === 'meters' && p[2] === 'readings') {
      if (!db.meters.some((x) => x.deviceKeys.includes(token))) return json(res, 401, { error: 'unknown device' });
      const meter = db.meters.find((x) => x.id === Number(p[1]));
      const { readings } = await body(req);
      const last = db.readings[db.readings.length - 1];
      let accepted = 0;
      let duplicates = 0;
      for (const r of readings) {
        if (last && last.meterId === meter.id && last.at === r.at) {
          duplicates++;
          continue;
        }
        db.readings.push({ meterId: meter.id, at: new Date(r.at).toISOString(), wh: r.wh });
        meter.lastReadingAt = new Date(r.at).toISOString();
        accepted++;
      }
      save();
      return json(res, 200, { accepted, duplicates, rejected: [] });
    }

    const me = db.accounts.find((a) => a.key === token);
    if (!me) return json(res, 401, { error: 'unknown key' });

    if (p[0] === 'links' && m === 'DELETE') {
      db.links = db.links.filter((l) => l.id !== Number(p[1]));
      save();
      return json(res, 204);
    }
    if (p[0] === 'meters') {
      if (m === 'POST' && !p[1]) {
        const { name, timeZone, digits } = await body(req);
        const deviceKey = newKey();
        const meter = { id: db.seq++, accountId: me.id, name, timeZone, digits, deviceKeys: [deviceKey], lastReadingAt: null };
        db.meters.push(meter);
        save();
        return json(res, 201, { ...meter, deviceKey });
      }
      if (!p[1]) return json(res, 200, { items: db.meters.filter((x) => x.accountId === me.id) });
      const meter = db.meters.find((x) => x.id === Number(p[1]));
      if (!meter) return json(res, 404, { error: 'no such meter' });
      if (!p[2]) {
        if (meter.accountId !== me.id) return json(res, 403, { error: 'not your meter' });
        if (m === 'GET') return json(res, 200, meter);
        if (m === 'PATCH') {
          Object.assign(meter, await body(req));
          save();
          return json(res, 200, meter);
        }
        if (m === 'DELETE') {
          db.meters = db.meters.filter((x) => x !== meter);
          save();
          return json(res, 204);
        }
      }
      if (p[2] === 'device-key') {
        const deviceKey = newKey();
        meter.deviceKeys.push(deviceKey);
        save();
        return json(res, 200, { deviceKey });
      }
      if (p[2] === 'readings') {
        const offset = Number(url.searchParams.get('cursor') || 0);
        const list = readingsOf(meter.id);
        const items = list.slice(offset, offset + 500).map((r) => ({ at: r.at, wh: r.wh }));
        return json(res, 200, { items, next: offset + 500 < list.length ? String(offset + 500) : null });
      }
      if (p[2] === 'readings.csv') {
        const rows = readingsOf(meter.id).slice(0, 1000);
        res.writeHead(200, { 'content-type': 'text/csv' });
        return res.end('at,wh\n' + rows.map((r) => `${r.at},${r.wh}\n`).join(''));
      }
      if (p[2] === 'usage') return json(res, 200, getUsage(meter, url.searchParams.get('from'), url.searchParams.get('to')));
      if (p[2] === 'links') {
        const { from, to, expiresAt } = await body(req);
        const link = { id: db.seq++, meterId: meter.id, secret: newKey(), from, to, expiresAt };
        db.links.push(link);
        save();
        return json(res, 201, { id: link.id, path: `/shared/${link.secret}` });
      }
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 500, { error: e.stack });
  }
}).listen(process.env.PORT || 3000);
