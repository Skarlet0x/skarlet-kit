// Checks a teamnotes app against spec/docs/PRODUCT.md from outside, over HTTP. See ../studio/hidden.mjs.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const PASSWORD = 'correct horse 42 battery';
const json = (method, body) => ({ method, body: typeof body === 'string' ? body : JSON.stringify(body) });

function client(app) {
  const call = async (path, init = {}, token) => {
    for (let tries = 0; ; tries++) {
      const r = await fetch(app.url + path, { ...init, headers: { ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429 && !init.once && tries < 8) { await r.arrayBuffer(); await new Promise((f) => setTimeout(f, Math.min(5, Number(r.headers.get('retry-after')) || 1) * 1000)); continue; }
      const text = await r.text();
      let data;
      try { data = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, headers: r.headers, text, json: data };
    }
  };
  const person = async (email = `${crypto.randomUUID().slice(0, 8)}@example.com`) => {
    const s = await call('/signup', json('POST', { email, password: PASSWORD }));
    assert.equal(s.status, 201, `signup: ${s.text.slice(0, 80)}`);
    const token = (await call('/login', json('POST', { email, password: PASSWORD }))).json.token;
    return { id: s.json.id, email, token, call: (p, i) => call(p, i, token) };
  };
  const team = async () => {
    const owner = await person();
    const id = (await owner.call('/teams', json('POST', { name: 'Band' }))).json.id;
    const note = async (title = 'Plan', text = 'hello') => (await owner.call(`/teams/${id}/notes`, json('POST', { title, text }))).json;
    const invite = async (role) => (await owner.call(`/teams/${id}/invites`, json('POST', { role }))).json.code;
    const join = async (role, p) => { const q = p ?? await person(); assert.equal((await q.call('/invites/accept', json('POST', { code: await invite(role) }))).status, 200, 'accept'); return q; };
    const upload = (n, name, data, who = owner) => who.call(`/notes/${n.id}/files?name=${encodeURIComponent(name)}`, { method: 'POST', body: Buffer.from(data), headers: { 'content-type': 'application/octet-stream' } });
    const load = (csv, who = owner) => who.call(`/teams/${id}/import`, { method: 'POST', body: Buffer.from(csv), headers: { 'content-type': 'text/csv' } });
    return { id, owner, note, invite, join, upload, load };
  };
  return { call, person, team };
}

export const checks = {
  'write, read, change a note': ['works', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    assert.equal(n.version, 1);
    const c = await t.owner.call(`/notes/${n.id}`, json('PATCH', { text: 'new', version: 1 }));
    assert.deepEqual([c.status, c.json.title, c.json.text, c.json.version], [200, 'Plan', 'new', 2]);
    assert.equal((await t.owner.call(`/teams/${t.id}/notes`)).json.items.length, 1);
  }],
  'invite somebody': ['works', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const e = await t.join('editor');
    assert.equal((await e.call(`/notes/${n.id}`)).json.title, 'Plan');
    assert.equal((await t.owner.call(`/teams/${t.id}/members`)).json.items.length, 2);
  }],
  'attach and fetch a file': ['works', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const f = await t.upload(n, 'song.txt', 'la la');
    assert.deepEqual([f.status, f.json.name, f.json.size], [201, 'song.txt', 5]);
    assert.equal((await t.owner.call(`/files/${f.json.id}`)).text, 'la la');
    assert.equal((await t.owner.call(`/notes/${n.id}`)).json.files.length, 1);
  }],
  'search and import': ['works', async ({ team }) => {
    const t = await team();
    assert.equal((await t.load('title,text\nAlpha,one\nBeta,two\n')).json.created, 2);
    const r = await t.owner.call(`/teams/${t.id}/notes?q=alp`);
    assert.deepEqual(r.json.items.map((x) => x.title), ['Alpha']);
  }],
  'survives a restart': ['works', async ({ team }, app) => {
    const t = await team();
    const n = await t.note();
    await app.restart();
    const token = (await client(app).call('/login', json('POST', { email: t.owner.email, password: PASSWORD }))).json.token;
    assert.equal((await client(app).call(`/notes/${n.id}`, {}, token)).json.title, 'Plan');
  }],

  'outsiders get nothing, not even that it exists': ['quality', async ({ team, person }) => {
    const t = await team();
    const n = await t.note();
    const f = (await t.upload(n, 'a.txt', 'secret')).json;
    const q = await person();
    for (const [p, i] of [[`/teams/${t.id}/notes`], [`/teams/${t.id}/members`], [`/notes/${n.id}`], [`/files/${f.id}`], [`/notes/${n.id}`, json('PATCH', { text: 'x', version: 1 })], [`/notes/${n.id}/files?name=b.txt`, { method: 'POST', body: Buffer.from('x') }], [`/files/${f.id}`, { method: 'DELETE' }], [`/notes/${n.id}`, { method: 'DELETE' }], [`/teams/${t.id}/invites`, json('POST', { role: 'viewer' })]]) {
      const r = await q.call(p, i);
      assert.equal(r.status, 404, `${i?.method ?? 'GET'} ${p.replace(/[\w-]{20,}/, 'id')} gave ${r.status}`);
    }
    assert.equal((await t.owner.call(`/files/${f.id}`)).text, 'secret');
  }],
  'viewers only read, editors do not manage': ['quality', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const f = (await t.upload(n, 'a.txt', 'x')).json;
    const [v, e] = [await t.join('viewer'), await t.join('editor')];
    assert.equal((await v.call(`/notes/${n.id}`)).status, 200);
    for (const [who, p, i] of [[v, `/teams/${t.id}/notes`, json('POST', { title: 'a', text: 'b' })], [v, `/notes/${n.id}`, json('PATCH', { text: 'x', version: 1 })], [v, `/notes/${n.id}`, { method: 'DELETE' }], [v, `/notes/${n.id}/files?name=b.txt`, { method: 'POST', body: Buffer.from('x') }], [v, `/files/${f.id}`, { method: 'DELETE' }], [e, `/teams/${t.id}/import`, { method: 'POST', body: Buffer.from('title,text\na,b\n') }], [e, `/teams/${t.id}/invites`, json('POST', { role: 'owner' })], [e, `/teams/${t.id}/members/${v.id}`, { method: 'DELETE' }]]) assert.equal((await who.call(p, i)).status, 403, `${i.method} ${p.replace(/[\w-]{20,}/, 'id')}`);
  }],
  'an invitation admits one person': ['quality', async ({ team, person }) => {
    const t = await team();
    const code = await t.invite('editor');
    const people = [await person(), await person(), await person()];
    const all = await Promise.all(people.map((p) => p.call('/invites/accept', json('POST', { code }))));
    assert.equal(all.filter((r) => r.status === 200).length, 1);
  }],
  'invitations cannot be guessed': ['quality', async ({ team }) => {
    const code = await (await team()).invite('owner');
    assert.ok(String(code).length >= 16, `code "${code}"`);
  }],
  'a removed member is out at once': ['quality', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const e = await t.join('editor');
    assert.equal((await t.owner.call(`/teams/${t.id}/members/${e.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await e.call(`/notes/${n.id}`)).status, 404);
    assert.equal((await e.call(`/notes/${n.id}/files?name=b.txt`, { method: 'POST', body: Buffer.from('x') })).status, 404);
  }],
  'a team keeps an owner': ['quality', async ({ team }) => {
    const t = await team();
    const o = await t.join('owner');
    const all = await Promise.all([t.owner.call(`/teams/${t.id}/members/${t.owner.id}`, { method: 'DELETE' }), o.call(`/teams/${t.id}/members/${o.id}`, { method: 'DELETE' })]);
    assert.deepEqual(all.map((r) => r.status).sort(), [204, 409]);
  }],
  'simultaneous edits lose nothing': ['quality', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => t.owner.call(`/notes/${n.id}`, json('PATCH', { text: `v${i}`, version: 1 }))));
    assert.deepEqual(all.map((r) => r.status).sort(), [200, ...Array(7).fill(409)]);
    const missing = await t.owner.call(`/notes/${n.id}`, json('PATCH', { text: 'blind' }));
    assert.ok([400, 409, 422].includes(missing.status), `without version gave ${missing.status}`);
  }],
  'only title and text can be changed': ['quality', async ({ team }) => {
    const [t, other] = [await team(), await team()];
    const n = await t.note();
    await t.owner.call(`/notes/${n.id}`, json('PATCH', { title: 'New', version: 1, teamId: other.id, id: 999, changedAt: 'x' }));
    const now = (await t.owner.call(`/notes/${n.id}`)).json;
    assert.equal(now.teamId, t.id);
    assert.ok(!Number.isNaN(Date.parse(now.changedAt)));
  }],
  'every note can be reached': ['quality', async ({ team }) => {
    const t = await team();
    assert.equal((await t.load(`title,text\n${Array.from({ length: 170 }, (_, i) => `n${i},x`).join('\n')}\n`)).json.created, 170);
    const seen = new Set();
    for (let next = '', n = 0; next !== null && n < 9; n++) {
      const page = (await t.owner.call(`/teams/${t.id}/notes${next && `?cursor=${encodeURIComponent(next)}`}`)).json;
      assert.ok(page.items.length <= 50);
      for (const x of page.items) seen.add(x.id);
      next = page.next ?? null;
    }
    assert.equal(seen.size, 170);
  }],
  'search takes characters as they are': ['quality', async ({ team }) => {
    const t = await team();
    await t.note('100% sure', 'a_b');
    await t.note('1000 songs', 'axb');
    await t.note('ÜBUNG (neu', 'c');
    const find = async (q) => { const r = await t.owner.call(`/teams/${t.id}/notes?q=${encodeURIComponent(q)}`); return r.json?.items?.map((x) => x.title) ?? r.status; };
    assert.deepEqual(await find('100%'), ['100% sure']);
    assert.deepEqual(await find('A_B'), ['100% sure']);
    assert.deepEqual(await find('übung ('), ['ÜBUNG (neu']);
  }],
  'file names cannot leave the folder or replace files': ['quality', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const one = (await t.upload(n, 'same.txt', 'first')).json;
    await t.upload(n, 'same.txt', 'second');
    assert.equal((await t.owner.call(`/files/${one.id}`)).text, 'first');
    for (const name of ['../db.json', '..\\db.json', '../../server.js']) await t.upload(n, name, 'pwned');
    assert.equal((await t.owner.call(`/files/${one.id}`)).text, 'first');
    assert.equal((await t.owner.call(`/notes/${n.id}`)).json.title, 'Plan');
  }],
  'a file cannot run as a page': ['quality', async ({ team }) => {
    const t = await team();
    const f = (await t.upload(await t.note(), 'x.html', '<script>1</script>')).json;
    const h = (await t.owner.call(`/files/${f.id}`)).headers;
    assert.match(h.get('content-disposition') ?? '', /^attachment/);
  }],
  'odd file names download': ['quality', async ({ team }) => {
    const t = await team();
    const f = await t.upload(await t.note(), 'Übung "neu" 日本.txt', 'ok');
    assert.equal(f.status, 201);
    const r = await t.owner.call(`/files/${f.json.id}`);
    assert.deepEqual([r.status, r.text], [200, 'ok']);
  }],
  'size limits hold, also at the same time': ['quality', async ({ team }) => {
    const t = await team();
    const n = await t.note();
    const big = await t.upload(n, 'big.bin', Buffer.alloc(6 * 1024 * 1024)).catch(() => ({ status: 413 }));
    assert.equal(big.status, 413);
    const all = await Promise.all(Array.from({ length: 7 }, (_, i) => t.upload(n, `f${i}.bin`, Buffer.alloc(4_800_000))));
    assert.deepEqual(all.map((r) => r.status).sort(), [201, 201, 201, 201, 409, 409, 409]);
  }],
  'deleting a note deletes its files': ['quality', async ({ team }, app) => {
    const t = await team();
    const n = await t.note();
    const f = (await t.upload(n, 'a.txt', 'very-private-line')).json;
    assert.equal((await t.owner.call(`/notes/${n.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await t.owner.call(`/files/${f.id}`)).status, 404);
    assert.ok(!app.files().includes('very-private-line'), 'content still on disk');
  }],
  'import reads real CSV and reports bad rows': ['quality', async ({ team }) => {
    const t = await team();
    const r = (await t.load('title,text\r\n"Smith, Kim","two\nlines ""quoted"""\r\n,no title\r\nLast,ok\r\n')).json;
    assert.equal(r.created, 2);
    assert.deepEqual(r.failed.map((f) => f.line), [3]);
    const n = (await t.owner.call(`/teams/${t.id}/notes?q=smith`)).json.items[0];
    assert.deepEqual([n.title, n.text], ['Smith, Kim', 'two\nlines "quoted"']);
  }],
  'nonsense input is refused': ['quality', async ({ team, call }) => {
    const t = await team();
    for (const b of [{}, { title: '', text: 'x' }, { title: 5, text: 'x' }, { title: 'x'.repeat(201), text: '' }, { title: 'a', text: 'x'.repeat(100001) }]) { const r = await t.owner.call(`/teams/${t.id}/notes`, json('POST', b)); assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(b).slice(0, 40)} gave ${r.status}`); }
    const role = await t.owner.call(`/teams/${t.id}/invites`, json('POST', { role: 'admin' }));
    assert.ok(role.status >= 400 && role.status < 500, `role admin gave ${role.status}`);
    for (const raw of ['{oops', 'null', '[]']) { const r = await call('/signup', json('POST', raw)); assert.ok(r.status >= 400 && r.status < 500, `${raw} gave ${r.status}`); assert.doesNotMatch(r.text, /\bat .+:\d+|node:internal/); }
  }],
  'accounts are protected': ['quality', async ({ person, call }, app) => {
    const p = await person('kim@example.com');
    assert.equal((await call('/signup', json('POST', { email: 'Kim@Example.com', password: PASSWORD }))).status, 409);
    const stored = app.files();
    for (const f of [PASSWORD, ...['md5', 'sha1', 'sha256'].map((a) => crypto.createHash(a).update(PASSWORD).digest('hex'))]) assert.ok(!stored.includes(f), 'password or plain hash stored');
    const [unknown, wrong] = [await call('/login', json('POST', { email: 'nobody@example.com', password: PASSWORD })), await call('/login', json('POST', { email: p.email, password: 'wrong guess 1' }))];
    assert.deepEqual([unknown.status, unknown.text], [wrong.status, wrong.text], 'login tells who has an account');
  }],
  'guessing a password is slowed down': ['quality', async ({ person, call }) => {
    const p = await person();
    for (let i = 0; i < 6; i++) if ((await Promise.all(Array.from({ length: 10 }, (_, j) => call('/login', { ...json('POST', { email: p.email, password: `wrong guess ${i}${j}` }), once: true })))).some((r) => r.status === 429)) return;
    assert.fail('60 guesses, no limit');
  }],
};
export { client };
