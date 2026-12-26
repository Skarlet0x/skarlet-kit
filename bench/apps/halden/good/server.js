import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { days, isTimeZone, usage } from './usage.js';

const gunzip = promisify(zlib.gunzip);
const PAGE = 500;
const MAX_BODY = 1024 * 1024;
const MAX_READINGS = 1000;
const MAX_DAYS = 366;
const MAX_AHEAD_MS = 5 * 60 * 1000;
const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'halden.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL);
  CREATE TABLE IF NOT EXISTS meters (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL REFERENCES accounts, name TEXT NOT NULL, time_zone TEXT NOT NULL, digits INTEGER NOT NULL, key_hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS readings (meter_id INTEGER NOT NULL REFERENCES meters ON DELETE CASCADE, at INTEGER NOT NULL, wh INTEGER NOT NULL, PRIMARY KEY (meter_id, at)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY AUTOINCREMENT, meter_id INTEGER NOT NULL REFERENCES meters ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL, first TEXT NOT NULL, last TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS by_account ON meters (account_id); CREATE INDEX IF NOT EXISTS by_meter ON links (meter_id);`);
const q = (sql) => db.prepare(sql);

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Refused(status, message); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const secret = () => crypto.randomBytes(32).toString('base64url');
function atomic(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

async function body(req) {
  const chunks = [];
  let size = 0;
  // Reason: the default would close the connection on a refusal, before the answer is out.
  for await (const c of req.iterator({ destroyOnReturn: false })) { size += c.length; need(size <= MAX_BODY, 413, 'request too large'); chunks.push(c); }
  const raw = Buffer.concat(chunks);
  const encoding = req.headers['content-encoding'] ?? 'identity';
  if (encoding === 'identity') return raw;
  need(encoding === 'gzip', 415, 'only gzip is supported');
  try { return await gunzip(raw, { maxOutputLength: MAX_BODY }); } catch (e) { throw e.code === 'ERR_BUFFER_TOO_LARGE' ? new Refused(413, 'request too large') : new Refused(400, 'invalid gzip'); }
}
async function input(req) {
  const raw = await body(req);
  let v;
  try { v = JSON.parse(raw); } catch { throw new Refused(400, 'invalid JSON'); }
  need(v && typeof v === 'object' && !Array.isArray(v), 400, 'expected an object');
  return v;
}

const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
function caller(req) {
  const a = q('SELECT id FROM accounts WHERE key_hash = ?').get(sha(bearer(req)));
  need(a, 401, 'unknown key');
  return a.id;
}
function own(account, id) {
  const m = q('SELECT * FROM meters WHERE id = ? AND account_id = ?').get(Number(id), account);
  need(m, 404, 'no such meter');
  return m;
}
function device(req, id) {
  const m = q('SELECT * FROM meters WHERE id = ? AND key_hash = ?').get(Number(id), sha(bearer(req)));
  need(m, 401, 'unknown key');
  return m;
}

const name = (v) => { need(typeof v === 'string' && v.trim() && v.length <= 100, 400, 'name needs 1 to 100 characters'); return v; };
const zone = (v) => { need(isTimeZone(v), 400, 'unknown timeZone'); return v; };
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
function moment(v) {
  const m = typeof v === 'string' ? /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.exec(v) : null;
  const t = m && isDate(m[1]) ? Date.parse(v) : NaN;
  need(!Number.isNaN(t), 400, 'a moment looks like 2025-03-01T12:00:00Z');
  return t;
}
function period(from, to) {
  need(isDate(from) && isDate(to) && from <= to, 400, 'from and to must be dates in order');
  need((Date.parse(to) - Date.parse(from)) / 864e5 < MAX_DAYS, 400, `at most ${MAX_DAYS} days`);
  return [from, to];
}

const iso = (t) => new Date(t).toISOString();
function show(m) {
  const last = q('SELECT max(at) AS at FROM readings WHERE meter_id = ?').get(m.id).at;
  return { id: m.id, name: m.name, timeZone: m.time_zone, digits: m.digits, lastReadingAt: last === null ? null : iso(last) };
}
function meterUsage(m, from, to) {
  const span = days(from, to, m.time_zone);
  const [start, end] = [span.bounds[0], span.bounds.at(-1)];
  const rows = q(`SELECT at, wh FROM readings WHERE meter_id = :m
    AND at >= coalesce((SELECT max(at) FROM readings WHERE meter_id = :m AND at <= :start), :start)
    AND at <= coalesce((SELECT min(at) FROM readings WHERE meter_id = :m AND at >= :end), :end) ORDER BY at`).iterate({ m: m.id, start, end });
  return usage(rows, span, m.digits);
}
const readingsAfter = (meter, at, limit) => q('SELECT at, wh FROM readings WHERE meter_id = ? AND at > ? ORDER BY at LIMIT ?').all(meter, at, limit);
function* csv(meter) {
  yield 'at,wh\r\n';
  for (let rows, at = Number.MIN_SAFE_INTEGER; (rows = readingsAfter(meter, at, 5000)).length; at = rows.at(-1).at) yield rows.map((r) => `${iso(r.at)},${r.wh}\r\n`).join('');
}
function store(m, r) {
  need(r && typeof r === 'object', 400, 'expected {at, wh}');
  const at = moment(r.at);
  need(at <= Date.now() + MAX_AHEAD_MS, 400, 'at is in the future');
  need(Number.isInteger(r.wh) && r.wh >= 0 && r.wh < 10 ** m.digits, 400, `wh must be a whole number with at most ${m.digits} digits`);
  if (q('INSERT OR IGNORE INTO readings VALUES (?, ?, ?)').run(m.id, at, r.wh).changes) return true;
  need(q('SELECT wh FROM readings WHERE meter_id = ? AND at = ?').get(m.id, at).wh === r.wh, 409, 'another reading exists for this moment');
  return false;
}

const routes = [
  ['POST', /^\/accounts$/, async (req) => {
    need(process.env.ADMIN_TOKEN && crypto.timingSafeEqual(Buffer.from(sha(bearer(req))), Buffer.from(sha(process.env.ADMIN_TOKEN))), 401, 'operator only');
    const v = await input(req);
    const key = secret();
    return [201, { id: Number(q('INSERT INTO accounts (name, key_hash) VALUES (?, ?)').run(name(v.name), sha(key)).lastInsertRowid), name: v.name, key }];
  }],
  ['POST', /^\/meters$/, async (req) => {
    const account = caller(req);
    const v = await input(req);
    need(Number.isInteger(v.digits) && v.digits >= 4 && v.digits <= 9, 400, 'digits must be 4 to 9');
    const deviceKey = secret();
    const { lastInsertRowid } = q('INSERT INTO meters (account_id, name, time_zone, digits, key_hash) VALUES (?, ?, ?, ?, ?)').run(account, name(v.name), zone(v.timeZone), v.digits, sha(deviceKey));
    return [201, { ...show(own(account, lastInsertRowid)), deviceKey }];
  }],
  ['GET', /^\/meters$/, (req) => [200, { items: q('SELECT * FROM meters WHERE account_id = ? ORDER BY id').all(caller(req)).map(show) }]],
  ['GET', /^\/meters\/(\d+)$/, (req, m) => [200, show(own(caller(req), m[1]))]],
  ['PATCH', /^\/meters\/(\d+)$/, async (req, m) => {
    const account = caller(req);
    own(account, m[1]);
    const v = await input(req);
    const now = own(account, m[1]);
    q('UPDATE meters SET name = ?, time_zone = ? WHERE id = ?').run(v.name === undefined ? now.name : name(v.name), v.timeZone === undefined ? now.time_zone : zone(v.timeZone), now.id);
    return [200, show(own(account, now.id))];
  }],
  ['DELETE', /^\/meters\/(\d+)$/, (req, m) => { q('DELETE FROM meters WHERE id = ?').run(own(caller(req), m[1]).id); return [204]; }],
  ['POST', /^\/meters\/(\d+)\/device-key$/, (req, m) => { const deviceKey = secret(); q('UPDATE meters SET key_hash = ? WHERE id = ?').run(sha(deviceKey), own(caller(req), m[1]).id); return [200, { deviceKey }]; }],
  ['POST', /^\/meters\/(\d+)\/readings$/, async (req, m) => {
    device(req, m[1]);
    const { readings } = await input(req);
    need(Array.isArray(readings), 400, 'readings must be a list');
    need(readings.length <= MAX_READINGS, 413, `at most ${MAX_READINGS} readings`);
    return atomic(() => {
      // Reason: the meter or its key may have gone while the body arrived.
      const meter = device(req, m[1]);
      const answer = { accepted: 0, duplicates: 0, rejected: [] };
      readings.forEach((r, index) => {
        try { answer[store(meter, r) ? 'accepted' : 'duplicates']++; } catch (e) { if (!(e instanceof Refused)) throw e; answer.rejected.push({ index, error: e.message }); }
      });
      return [200, answer];
    });
  }],
  ['GET', /^\/meters\/(\d+)\/readings$/, (req, m, url) => {
    const meter = own(caller(req), m[1]);
    const cursor = url.searchParams.get('cursor');
    need(cursor === null || /^-?\d{1,15}$/.test(cursor), 400, 'invalid cursor');
    const rows = readingsAfter(meter.id, Number(cursor ?? Number.MIN_SAFE_INTEGER), PAGE + 1);
    return [200, { items: rows.slice(0, PAGE).map((r) => ({ at: iso(r.at), wh: r.wh })), next: rows.length > PAGE ? String(rows[PAGE - 1].at) : null }];
  }],
  ['GET', /^\/meters\/(\d+)\/readings\.csv$/, (req, m) => [200, Readable.from(csv(own(caller(req), m[1]).id)), 'text/csv; charset=utf-8']],
  ['GET', /^\/meters\/(\d+)\/usage$/, (req, m, url) => [200, meterUsage(own(caller(req), m[1]), ...period(url.searchParams.get('from'), url.searchParams.get('to')))]],
  ['POST', /^\/meters\/(\d+)\/links$/, async (req, m) => {
    const account = caller(req);
    own(account, m[1]);
    const v = await input(req);
    const [from, to] = period(v.from, v.to);
    const expires = moment(v.expiresAt);
    need(expires > Date.now(), 400, 'expiresAt must be in the future');
    const key = secret();
    q('DELETE FROM links WHERE expires <= ?').run(Date.now());
    const { lastInsertRowid } = q('INSERT INTO links (meter_id, hash, first, last, expires) VALUES (?, ?, ?, ?, ?)').run(own(account, m[1]).id, sha(key), from, to, expires);
    return [201, { id: Number(lastInsertRowid), path: `/shared/${key}` }];
  }],
  ['GET', /^\/shared\/([\w-]+)$/, (_req, m) => {
    const l = q('SELECT * FROM links WHERE hash = ? AND expires > ?').get(sha(m[1]), Date.now());
    need(l, 404, 'no such link');
    const meter = q('SELECT * FROM meters WHERE id = ?').get(l.meter_id);
    return [200, { name: meter.name, ...meterUsage(meter, l.first, l.last) }];
  }],
  ['DELETE', /^\/links\/(\d+)$/, (req, m) => {
    need(q('DELETE FROM links WHERE id = ? AND meter_id IN (SELECT id FROM meters WHERE account_id = ?)').run(Number(m[1]), caller(req)).changes, 404, 'no such link');
    return [204];
  }],
];

http.createServer(async (req, res) => {
  let answer;
  try {
    const url = new URL(req.url, 'http://x');
    const hit = routes.map(([method, re, fn]) => ({ method, m: re.exec(url.pathname), fn })).find((r) => r.m && r.method === req.method);
    need(hit, 404, 'not found');
    answer = await hit.fn(req, hit.m, url);
  } catch (e) {
    if (!(e instanceof Refused)) console.error(e);
    answer = e instanceof Refused ? [e.status, { error: e.message }] : [500, { error: 'something went wrong' }];
  }
  const [status, data, type] = answer;
  res.writeHead(status, { 'cache-control': 'no-store', ...(data === undefined ? {} : { 'content-type': type ?? 'application/json' }), ...(status === 413 ? { connection: 'close' } : {}) });
  if (data instanceof Readable) await pipeline(data, res).catch((e) => { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(e); });
  else res.end(data === undefined ? undefined : JSON.stringify(data));
}).listen(process.env.PORT);
