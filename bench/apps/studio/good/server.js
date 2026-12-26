import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(crypto.scrypt);
const PAGE = 100;
const MAX_BODY = 64 * 1024;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const rooms = new Map(JSON.parse(fs.readFileSync(new URL('./data/rooms.json', import.meta.url), 'utf8')).map((r) => [r.id, r]));
const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'studio.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0));
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS payments (event_id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users ON DELETE SET NULL, room_id INTEGER NOT NULL, date TEXT NOT NULL, start TEXT NOT NULL, hours INTEGER NOT NULL, title TEXT NOT NULL, price INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', starts INTEGER NOT NULL, ends INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS by_user ON bookings (user_id, id); CREATE INDEX IF NOT EXISTS by_room ON bookings (room_id, status, starts);`);

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const need = (ok, status, message) => { if (!ok) throw new Refused(status, message); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// The moment at which a clock in `timeZone` shows date and time.
function instant(date, time, timeZone) {
  const want = Date.parse(`${date}T${time}:00Z`);
  const shown = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  };
  let t = want;
  for (let i = 0; i < 3; i++) t += want - shown(t);
  return t;
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    need(size <= MAX_BODY, 413, 'request too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function parse(raw) {
  let v;
  try { v = JSON.parse(raw); } catch { throw new Refused(400, 'invalid JSON'); }
  need(v && typeof v === 'object' && !Array.isArray(v), 400, 'expected an object');
  return v;
}
function credentials(v) {
  need(typeof v.email === 'string' && v.email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v.email.trim()), 400, 'invalid email');
  need(typeof v.password === 'string' && v.password.length >= 8 && v.password.length <= 200, 400, 'password needs 8 to 200 characters');
  return { email: v.email.trim().toLowerCase(), password: v.password };
}
const title = (t) => { need(typeof t === 'string' && t.length <= 200, 400, 'title needs up to 200 characters'); return t; };
async function hash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${(await scrypt(password, salt, 32)).toString('hex')}`;
}
const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
function caller(req) {
  const user = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?').get(sha(bearer(req)), Date.now());
  need(user, 401, 'sign in first');
  return user;
}
const show = (b) => ({ id: b.id, roomId: b.room_id, date: b.date, start: b.start, hours: b.hours, title: b.title, priceCents: b.price, status: b.status, startsAt: new Date(b.starts).toISOString() });
function own(user, id) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(Number(id), user.id);
  need(b, 404, 'no such booking');
  return b;
}
const failures = new Map();
function failedLogin(email) {
  if (failures.size > 10000) failures.delete(failures.keys().next().value);
  const f = failures.get(email);
  failures.set(email, f && f.until > Date.now() ? { ...f, n: f.n + 1 } : { n: 1, until: Date.now() + FAILURE_WINDOW_MS });
}
const html = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cell = (v) => { const s = String(v ?? ''); const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t; };

const routes = [
  ['POST', /^\/signup$/, async (req) => {
    const c = credentials(parse(await body(req)));
    const password = await hash(c.password);
    try {
      return [201, { id: Number(db.prepare('INSERT INTO users (email, password) VALUES (?, ?)').run(c.email, password).lastInsertRowid), email: c.email }];
    } catch (e) { if (/UNIQUE/.test(e.message)) throw new Refused(409, 'this address has an account'); throw e; }
  }],
  ['POST', /^\/login$/, async (req) => {
    const c = credentials(parse(await body(req)));
    const f = failures.get(c.email);
    need(!f || f.until < Date.now() || f.n < MAX_FAILURES, 429, 'too many attempts, try again later');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(c.email);
    const stored = user?.password ?? '00:00';
    const ok = same(await hash(c.password, stored.split(':')[0]), stored);
    if (!ok) { failedLogin(c.email); throw new Refused(401, 'wrong email or password'); }
    failures.delete(c.email);
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sha(token), user.id, Date.now() + 30 * 864e5);
    return [200, { token }];
  }],
  ['GET', /^\/me$/, (req) => { const u = caller(req); return [200, { id: u.id, email: u.email, balanceCents: u.balance }]; }],
  ['DELETE', /^\/me$/, (req) => { db.prepare('DELETE FROM users WHERE id = ?').run(caller(req).id); return [204]; }],
  ['POST', /^\/bookings$/, async (req) => {
    const user = caller(req);
    const v = parse(await body(req));
    const room = rooms.get(v.roomId);
    need(room, 404, 'no such room');
    need(/^\d{4}-\d\d-\d\d$/.test(v.date) && !Number.isNaN(Date.parse(`${v.date}T00:00:00Z`)) && new Date(`${v.date}T00:00:00Z`).toISOString().startsWith(v.date), 400, 'invalid date');
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(v.start), 400, 'invalid start');
    need(Number.isInteger(v.hours) && v.hours >= 1 && v.hours <= 12, 400, 'hours must be 1 to 12');
    const name = title(v.title);
    const starts = instant(v.date, v.start, room.timeZone);
    need(starts > Date.now(), 400, 'the start is in the past');
    const ends = starts + v.hours * 36e5;
    const price = v.hours * room.hourlyPriceCents;
    return atomic(() => {
      need(!db.prepare("SELECT 1 FROM bookings WHERE room_id = ? AND status = 'active' AND starts < ? AND starts > ? AND ends > ?").get(room.id, ends, starts - 12 * 36e5, starts), 409, 'the room is taken');
      need(db.prepare('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?').run(price, user.id, price).changes, 402, 'balance too low');
      const { lastInsertRowid } = db.prepare('INSERT INTO bookings (user_id, room_id, date, start, hours, title, price, starts, ends) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(user.id, room.id, v.date, v.start, v.hours, name, price, starts, ends);
      return [201, show(own(user, lastInsertRowid))];
    });
  }],
  ['GET', /^\/bookings$/, (req, _m, url) => {
    const user = caller(req);
    const cursor = url.searchParams.get('cursor');
    need(cursor === null || /^\d{1,15}$/.test(cursor), 400, 'invalid cursor');
    const rows = db.prepare('SELECT * FROM bookings WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(user.id, Number(cursor ?? Number.MAX_SAFE_INTEGER), PAGE + 1);
    return [200, { items: rows.slice(0, PAGE).map(show), next: rows.length > PAGE ? String(rows[PAGE - 1].id) : null }];
  }],
  ['GET', /^\/bookings\/(\d+)$/, (req, m) => [200, show(own(caller(req), m[1]))]],
  ['PATCH', /^\/bookings\/(\d+)$/, async (req, m) => {
    const user = caller(req);
    const name = title(parse(await body(req)).title);
    db.prepare('UPDATE bookings SET title = ? WHERE id = ?').run(name, own(user, m[1]).id);
    return [200, show(own(user, m[1]))];
  }],
  ['POST', /^\/bookings\/(\d+)\/cancel$/, (req, m) => {
    const user = caller(req);
    return atomic(() => {
      const b = own(user, m[1]);
      if (b.status === 'active') {
        db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
        if (b.starts - Date.now() >= 24 * 36e5) db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(b.price, user.id);
      }
      return [200, show(own(user, b.id))];
    });
  }],
  ['GET', /^\/calendar\/(\d+)$/, (_req, m) => {
    need(rooms.has(Number(m[1])), 404, 'no such room');
    const rows = db.prepare("SELECT * FROM bookings WHERE room_id = ? AND status = 'active' ORDER BY starts").all(Number(m[1]));
    return [200, `<!doctype html><meta charset="utf-8"><title>Calendar</title><ul>${rows.map((b) => `<li>${b.date} ${b.start} ${html(b.title)}</li>`).join('')}</ul>`, 'text/html; charset=utf-8'];
  }],
  ['POST', /^\/webhooks\/payment$/, async (req) => {
    const raw = await body(req);
    need(process.env.WEBHOOK_SECRET && same(crypto.createHmac('sha256', process.env.WEBHOOK_SECRET).update(raw).digest('hex'), String(req.headers['x-signature'] ?? '')), 401, 'invalid signature');
    const v = parse(raw);
    need(typeof v.eventId === 'string' && Number.isSafeInteger(v.amountCents) && v.amountCents > 0 && Number.isSafeInteger(v.userId), 400, 'invalid event');
    return atomic(() => {
      if (db.prepare('INSERT OR IGNORE INTO payments VALUES (?)').run(v.eventId).changes) need(db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(v.amountCents, v.userId).changes, 404, 'no such user');
      return [200, { ok: true }];
    });
  }],
  ['GET', /^\/admin\/report\.csv$/, (req) => {
    need(process.env.ADMIN_TOKEN && same(bearer(req), process.env.ADMIN_TOKEN), 401, 'not allowed');
    const rows = db.prepare('SELECT b.*, u.email FROM bookings b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.id').all();
    return [200, ['id,roomId,date,start,hours,priceCents,status,title,email', ...rows.map((b) => [b.id, b.room_id, b.date, b.start, b.hours, b.price, b.status, b.title, b.email].map(cell).join(','))].join('\r\n') + '\r\n', 'text/csv; charset=utf-8'];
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
  res.writeHead(status, { ...(data === undefined ? {} : { 'content-type': type ?? 'application/json' }), ...(status === 413 ? { connection: 'close' } : {}) });
  res.end(data === undefined ? undefined : type ? data : JSON.stringify(data));
}).listen(process.env.PORT);
