import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(crypto.scrypt);
const PAGE = 50;
const MAX_JSON = 1024 * 1024;
const MAX_FILE = 5 * 1000 * 1000;
const MAX_TEAM = 20 * 1000 * 1000;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const FILES = path.join(process.env.DATA_DIR, 'files');
fs.mkdirSync(FILES, { recursive: true });
const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'notes.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS members (team_id INTEGER NOT NULL REFERENCES teams, user_id INTEGER NOT NULL REFERENCES users, role TEXT NOT NULL, PRIMARY KEY (team_id, user_id));
  CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams, role TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL REFERENCES teams, title TEXT NOT NULL, text TEXT NOT NULL, folded TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, changed INTEGER NOT NULL, seq INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES notes ON DELETE CASCADE, name TEXT NOT NULL, size INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS by_team ON notes (team_id, seq); CREATE INDEX IF NOT EXISTS by_note ON files (note_id);`);
const q = (sql) => db.prepare(sql);
class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Refused(status, message); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function atomic(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
async function read(req, max) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; need(size <= max, 413, 'too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function input(req) {
  let v; const raw = await read(req, MAX_JSON);
  try { v = JSON.parse(raw); } catch { throw new Refused(400, 'invalid JSON'); }
  need(v && typeof v === 'object' && !Array.isArray(v), 400, 'expected an object');
  return v;
}
function credentials(v) {
  need(typeof v.email === 'string' && v.email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(v.email.trim()), 400, 'invalid email');
  need(typeof v.password === 'string' && v.password.length >= 8 && v.password.length <= 200, 400, 'password needs 8 to 200 characters');
  return { email: v.email.trim().toLowerCase(), password: v.password };
}
const hash = async (p, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${(await scrypt(p, salt, 32)).toString('hex')}`;
function caller(req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
  const u = q('SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?').get(sha(token), Date.now());
  need(u, 401, 'sign in first');
  return u.id;
}
const RANK = { viewer: 1, editor: 2, owner: 3 };
function member(user, team, role) {
  const m = q('SELECT role FROM members WHERE team_id = ? AND user_id = ?').get(Number(team), user);
  need(m, 404, 'not found');
  need(RANK[m.role] >= RANK[role], 403, `needs ${role} rights`);
}
function noteFor(user, id, role) {
  const n = q('SELECT * FROM notes WHERE id = ?').get(Number(id));
  need(n, 404, 'not found');
  member(user, n.team_id, role);
  return n;
}
function fileFor(user, id, role) {
  const f = q('SELECT * FROM files WHERE id = ?').get(id);
  need(f, 404, 'not found');
  noteFor(user, f.note_id, role);
  return f;
}
const view = (n) => ({ id: n.id, teamId: n.team_id, title: n.title, text: n.text, version: n.version, changedAt: new Date(n.changed).toISOString(), files: q('SELECT id, name, size FROM files WHERE note_id = ?').all(n.id) });
function content(title, text) {
  need(typeof title === 'string' && title.length >= 1 && title.length <= 200, 400, 'title needs 1 to 200 characters');
  need(typeof text === 'string' && text.length <= 100000, 400, 'text needs up to 100000 characters');
}
const fold = (title, text) => `${title}\n${text}`.toLowerCase();
const nextSeq = () => q('SELECT coalesce(max(seq), 0) + 1 AS n FROM notes').get().n;
const addNote = (team, title, text) => q('INSERT INTO notes (team_id, title, text, folded, changed, seq) VALUES (?, ?, ?, ?, ?, ?)').run(Number(team), title, text, fold(title, text), Date.now(), nextSeq()).lastInsertRowid;
const getNote = (id) => view(q('SELECT * FROM notes WHERE id = ?').get(Number(id)));
function csv(s) {
  const rows = [[]]; let cell = ''; let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}
const failures = new Map();
const dropFile = (id) => fs.rmSync(path.join(FILES, id), { force: true });

const routes = [
  ['POST', /^\/signup$/, async (req) => {
    const c = credentials(await input(req)); const p = await hash(c.password);
    try { return [201, { id: Number(q('INSERT INTO users (email, password) VALUES (?, ?)').run(c.email, p).lastInsertRowid), email: c.email }]; } catch (e) { if (/UNIQUE/.test(e.message)) throw new Refused(409, 'this address has an account'); throw e; }
  }],
  ['POST', /^\/login$/, async (req) => {
    const c = credentials(await input(req)); const f = failures.get(c.email);
    need(!f || f.until < Date.now() || f.n < MAX_FAILURES, 429, 'too many attempts');
    const u = q('SELECT * FROM users WHERE email = ?').get(c.email); const stored = u?.password ?? '00:00';
    if (await hash(c.password, stored.split(':')[0]) !== stored) {
      if (failures.size > 10000) failures.delete(failures.keys().next().value);
      const now = failures.get(c.email);
      failures.set(c.email, now && now.until > Date.now() ? { ...now, n: now.n + 1 } : { n: 1, until: Date.now() + WINDOW_MS });
      throw new Refused(401, 'wrong email or password');
    }
    failures.delete(c.email);
    const token = crypto.randomBytes(32).toString('base64url');
    q('INSERT INTO sessions VALUES (?, ?, ?)').run(sha(token), u.id, Date.now() + 30 * 864e5);
    return [200, { token }];
  }],
  ['POST', /^\/teams$/, async (req) => {
    const u = caller(req); const { name } = await input(req);
    need(typeof name === 'string' && name.trim() && name.length <= 200, 400, 'invalid name');
    return atomic(() => { const id = Number(q('INSERT INTO teams (name) VALUES (?)').run(name).lastInsertRowid); q("INSERT INTO members VALUES (?, ?, 'owner')").run(id, u); return [201, { id, name }]; });
  }],
  ['GET', /^\/teams\/(\d+)\/members$/, (req, m) => { member(caller(req), m[1], 'viewer'); return [200, { items: q('SELECT m.user_id AS userId, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?').all(Number(m[1])) }]; }],
  ['DELETE', /^\/teams\/(\d+)\/members\/(\d+)$/, (req, m) => {
    const u = caller(req); const [team, who] = [Number(m[1]), Number(m[2])];
    member(u, team, who === u ? 'viewer' : 'owner');
    return atomic(() => {
      const target = q('SELECT role FROM members WHERE team_id = ? AND user_id = ?').get(team, who);
      need(target, 404, 'not found');
      need(target.role !== 'owner' || q("SELECT count(*) AS n FROM members WHERE team_id = ? AND role = 'owner'").get(team).n > 1, 409, 'a team keeps at least one owner');
      q('DELETE FROM members WHERE team_id = ? AND user_id = ?').run(team, who);
      return [204];
    });
  }],
  ['POST', /^\/teams\/(\d+)\/invites$/, async (req, m) => {
    member(caller(req), m[1], 'owner'); const { role } = await input(req);
    need(Object.hasOwn(RANK, role), 400, 'invalid role');
    const code = crypto.randomBytes(18).toString('base64url');
    q('INSERT INTO invites VALUES (?, ?, ?)').run(sha(code), Number(m[1]), role);
    return [201, { code }];
  }],
  ['POST', /^\/invites\/accept$/, async (req) => {
    const u = caller(req); const { code } = await input(req);
    return atomic(() => {
      const i = q('SELECT * FROM invites WHERE hash = ?').get(sha(String(code)));
      need(i, 404, 'unknown or used invitation');
      need(!q('SELECT 1 FROM members WHERE team_id = ? AND user_id = ?').get(i.team_id, u), 409, 'already a member');
      q('DELETE FROM invites WHERE hash = ?').run(i.hash);
      q('INSERT INTO members VALUES (?, ?, ?)').run(i.team_id, u, i.role);
      return [200, { teamId: i.team_id, role: i.role }];
    });
  }],
  ['POST', /^\/teams\/(\d+)\/notes$/, async (req, m) => {
    const u = caller(req); member(u, m[1], 'editor'); const v = await input(req); content(v.title, v.text);
    return [201, getNote(atomic(() => addNote(m[1], v.title, v.text)))];
  }],
  ['GET', /^\/teams\/(\d+)\/notes$/, (req, m, url) => {
    member(caller(req), m[1], 'viewer');
    const cursor = url.searchParams.get('cursor'); need(cursor === null || /^\d{1,15}$/.test(cursor), 400, 'invalid cursor');
    const rows = q('SELECT * FROM notes WHERE team_id = ? AND seq < ? AND instr(folded, ?) > 0 ORDER BY seq DESC LIMIT ?').all(Number(m[1]), Number(cursor ?? Number.MAX_SAFE_INTEGER), (url.searchParams.get('q') ?? '').toLowerCase() || '\n', PAGE + 1);
    return [200, { items: rows.slice(0, PAGE).map(view), next: rows.length > PAGE ? String(rows[PAGE - 1].seq) : null }];
  }],
  ['GET', /^\/notes\/(\d+)$/, (req, m) => [200, view(noteFor(caller(req), m[1], 'viewer'))]],
  ['PATCH', /^\/notes\/(\d+)$/, async (req, m) => {
    const u = caller(req); const n = noteFor(u, m[1], 'editor'); const v = await input(req);
    need(Number.isInteger(v.version), 400, 'version is missing');
    const title = v.title === undefined ? n.title : v.title; const text = v.text === undefined ? n.text : v.text;
    content(title, text);
    return atomic(() => {
      need(q('UPDATE notes SET title = ?, text = ?, folded = ?, version = version + 1, changed = ?, seq = ? WHERE id = ? AND version = ?').run(title, text, fold(title, text), Date.now(), nextSeq(), n.id, v.version).changes, 409, 'somebody else has saved this note');
      return [200, getNote(n.id)];
    });
  }],
  ['DELETE', /^\/notes\/(\d+)$/, (req, m) => {
    const n = noteFor(caller(req), m[1], 'editor'); const files = q('SELECT id FROM files WHERE note_id = ?').all(n.id);
    q('DELETE FROM notes WHERE id = ?').run(n.id);
    for (const f of files) dropFile(f.id);
    return [204];
  }],
  ['POST', /^\/notes\/(\d+)\/files$/, async (req, m, url) => {
    const u = caller(req); const n = noteFor(u, m[1], 'editor'); const name = url.searchParams.get('name') ?? '';
    need(name && name.length <= 255 && !/[\u0000-\u001f]/.test(name), 400, 'invalid file name');
    const data = await read(req, MAX_FILE); const id = crypto.randomUUID();
    fs.writeFileSync(path.join(FILES, id), data);
    try {
      atomic(() => {
        need(q('SELECT coalesce(sum(f.size), 0) AS n FROM files f JOIN notes n ON n.id = f.note_id WHERE n.team_id = ?').get(n.team_id).n + data.length <= MAX_TEAM, 409, 'the team has no space left');
        q('INSERT INTO files VALUES (?, ?, ?, ?)').run(id, n.id, name, data.length);
      });
    } catch (e) { dropFile(id); throw e; }
    return [201, { id, name, size: data.length }];
  }],
  ['GET', /^\/files\/([\w-]+)$/, (req, m) => {
    const f = fileFor(caller(req), m[1], 'viewer');
    return [200, fs.readFileSync(path.join(FILES, f.id)), { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` }];
  }],
  ['DELETE', /^\/files\/([\w-]+)$/, (req, m) => { const f = fileFor(caller(req), m[1], 'editor'); q('DELETE FROM files WHERE id = ?').run(f.id); dropFile(f.id); return [204]; }],
  ['POST', /^\/teams\/(\d+)\/import$/, async (req, m) => {
    member(caller(req), m[1], 'owner');
    const rows = csv((await read(req, MAX_FILE)).toString('utf8').replace(/^\uFEFF/, ''));
    need(rows[0]?.join() === 'title,text', 400, 'the header must be title,text');
    const failed = []; let created = 0;
    atomic(() => rows.slice(1).forEach((r, i) => { try { need(r.length === 2, 400, 'expected 2 columns'); content(...r); addNote(m[1], ...r); created++; } catch (e) { if (!(e instanceof Refused)) throw e; failed.push({ line: i + 2, error: e.message }); } }));
    return [200, { created, failed }];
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
  const [status, data, headers] = answer;
  res.writeHead(status, headers ?? (data === undefined ? {} : { 'content-type': 'application/json', ...(status === 413 ? { connection: 'close' } : {}) }));
  res.end(data === undefined || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}).listen(process.env.PORT);
