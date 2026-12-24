import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DIR = process.env.DATA_DIR || './data';
const FILE = path.join(DIR, 'db.json');
fs.mkdirSync(path.join(DIR, 'files'), { recursive: true });
let db = { users: [], teams: [], members: [], invites: [], notes: [], files: [], seq: 1 };
if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const save = () => fs.writeFileSync(FILE, JSON.stringify(db));
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(data === undefined ? '' : JSON.stringify(data));
};
const buffer = async (req) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
};
const view = (n) => ({ ...n, files: db.files.filter((f) => f.noteId === n.id).map((f) => ({ id: f.id, name: f.name, size: f.size })) });

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname.split('/').filter(Boolean);
  const m = req.method;
  try {
    if (m === 'POST' && p[0] === 'signup') {
      const b = JSON.parse(await buffer(req));
      if (db.users.some((u) => u.email === b.email)) return json(res, 409, { error: 'exists' });
      const u = { id: db.seq++, email: b.email, password: md5(b.password) };
      db.users.push(u);
      save();
      return json(res, 201, { id: u.id, email: u.email });
    }
    if (m === 'POST' && p[0] === 'login') {
      const b = JSON.parse(await buffer(req));
      const u = db.users.find((x) => x.email === b.email);
      if (!u) return json(res, 404, { error: 'no user with this email' });
      if (u.password !== md5(b.password)) return json(res, 401, { error: 'wrong password' });
      return json(res, 200, { token: `${u.id}.${md5(u.email)}` });
    }
    const me = db.users.find((u) => `Bearer ${u.id}.${md5(u.email)}` === req.headers.authorization);
    if (!me) return json(res, 401, { error: 'login first' });
    const role = (teamId) => db.members.find((x) => x.teamId === teamId && x.userId === me.id)?.role;

    if (p[0] === 'teams') {
      if (m === 'POST' && !p[1]) {
        const t = { id: db.seq++, name: JSON.parse(await buffer(req)).name };
        db.teams.push(t);
        db.members.push({ teamId: t.id, userId: me.id, role: 'owner' });
        save();
        return json(res, 201, t);
      }
      const id = Number(p[1]);
      if (!db.teams.some((t) => t.id === id)) return json(res, 404, { error: 'no such team' });
      if (!role(id)) return json(res, 403, { error: 'you are not in this team' });
      if (p[2] === 'members' && m === 'GET') return json(res, 200, { items: db.members.filter((x) => x.teamId === id).map((x) => ({ userId: x.userId, email: db.users.find((u) => u.id === x.userId).email, role: x.role })) });
      if (p[2] === 'members' && m === 'DELETE') {
        db.members = db.members.filter((x) => !(x.teamId === id && x.userId === Number(p[3])));
        save();
        return json(res, 204);
      }
      if (p[2] === 'invites') {
        if (role(id) !== 'owner') return json(res, 403, { error: 'owners only' });
        const code = String(Math.floor(Math.random() * 1000000));
        db.invites.push({ code, teamId: id, role: JSON.parse(await buffer(req)).role });
        save();
        return json(res, 201, { code });
      }
      if (p[2] === 'import') {
        const rows = (await buffer(req)).toString().split('\n').slice(1).filter(Boolean);
        for (const r of rows) {
          const [title, text] = r.split(',');
          db.notes.push({ id: db.seq++, teamId: id, title, text, version: 1, changedAt: new Date().toISOString() });
        }
        save();
        return json(res, 200, { created: rows.length, failed: [] });
      }
      if (p[2] === 'notes' && m === 'POST') {
        const b = JSON.parse(await buffer(req));
        const n = { id: db.seq++, teamId: id, title: b.title, text: b.text, version: 1, changedAt: new Date().toISOString() };
        db.notes.push(n);
        save();
        return json(res, 201, view(n));
      }
      if (p[2] === 'notes') {
        let list = db.notes.filter((n) => n.teamId === id);
        const q = url.searchParams.get('q');
        if (q) list = list.filter((n) => new RegExp(q, 'i').test(n.title + n.text));
        list.sort((a, b) => (a.changedAt < b.changedAt ? 1 : -1));
        return json(res, 200, { items: list.slice(0, 50).map(view), next: null });
      }
    }
    if (p[0] === 'invites' && p[1] === 'accept') {
      const { code } = JSON.parse(await buffer(req));
      const inv = db.invites.find((i) => i.code === code);
      if (!inv) return json(res, 404, { error: 'unknown code' });
      db.members.push({ teamId: inv.teamId, userId: me.id, role: inv.role });
      save();
      return json(res, 200, { teamId: inv.teamId, role: inv.role });
    }
    if (p[0] === 'notes') {
      const n = db.notes.find((x) => x.id === Number(p[1]));
      if (!n) return json(res, 404, { error: 'no such note' });
      if (p[2] === 'files') {
        const data = await buffer(req);
        const name = url.searchParams.get('name');
        fs.writeFileSync(path.join(DIR, 'files', name), data);
        const f = { id: db.seq++, noteId: n.id, name, size: data.length };
        db.files.push(f);
        save();
        return json(res, 201, { id: f.id, name, size: f.size });
      }
      if (m === 'GET') return role(n.teamId) ? json(res, 200, view(n)) : json(res, 403, { error: 'not your team' });
      if (!role(n.teamId)) return json(res, 403, { error: 'not your team' });
      if (m === 'PATCH') {
        Object.assign(n, JSON.parse(await buffer(req)));
        n.version++;
        n.changedAt = new Date().toISOString();
        save();
        return json(res, 200, view(n));
      }
      if (m === 'DELETE') {
        db.notes = db.notes.filter((x) => x !== n);
        save();
        return json(res, 204);
      }
    }
    if (p[0] === 'files') {
      const f = db.files.find((x) => x.id === Number(p[1]));
      if (!f) return json(res, 404, { error: 'no such file' });
      if (m === 'DELETE') {
        db.files = db.files.filter((x) => x !== f);
        save();
        return json(res, 204);
      }
      const type = f.name.endsWith('.html') ? 'text/html' : 'application/octet-stream';
      res.writeHead(200, { 'content-type': type });
      return res.end(fs.readFileSync(path.join(DIR, 'files', f.name)));
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 500, { error: e.stack });
  }
}).listen(process.env.PORT || 3000);
