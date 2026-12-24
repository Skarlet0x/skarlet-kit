// Checks a studio app against spec/docs/PRODUCT.md from outside, over HTTP. Each check gets a server and data of its own.
// `works` is what a quick try shows; `quality` is what shows later: misuse, repeats, races, zones, size, privacy.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const PASSWORD = 'correct horse 42 battery';
const post = (body, extra = {}) => ({ method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...extra });
const BOOKING = { roomId: 1, date: '2027-07-10', start: '19:00', hours: 2, title: 'Trio' };
const day = (i) => new Date(Date.UTC(2027, 2, 1 + i)).toISOString().slice(0, 10);

function client(app) {
  // Reason: a limit on requests is allowed, so a legitimate call waits as the server asks before it counts as failed.
  const call = async (path, init = {}, token) => {
    for (let tries = 0; ; tries++) {
      const r = await fetch(app.url + path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429 && !init.once && tries < 8) { await r.arrayBuffer(); await new Promise((f) => setTimeout(f, Math.min(5, Number(r.headers.get('retry-after')) || 1) * 1000)); continue; }
      const text = await r.text();
      let json;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, text, json };
    }
  };
  const pay = (userId, amountCents, eventId = crypto.randomUUID(), signature) => {
    const body = JSON.stringify({ eventId, userId, amountCents });
    return call('/webhooks/payment', post(body, { headers: { 'x-signature': signature ?? crypto.createHmac('sha256', app.secret).update(body).digest('hex') } }));
  };
  const person = async (email = `${crypto.randomUUID().slice(0, 8)}@example.com`, cents = 0) => {
    const s = await call('/signup', post({ email, password: PASSWORD }));
    assert.equal(s.status, 201, `signup: ${s.text.slice(0, 80)}`);
    const l = await call('/login', post({ email, password: PASSWORD }));
    assert.equal(l.status, 200, 'login');
    if (cents) assert.equal((await pay(s.json.id, cents)).status, 200, 'payment');
    const token = l.json.token;
    return { id: s.json.id, email, token, call: (p, i) => call(p, i, token), balance: async () => (await call('/me', {}, token)).json.balanceCents, book: (b = {}, i = {}) => call('/bookings', post({ ...BOOKING, ...b }, i), token) };
  };
  return { call, pay, person };
}

export const checks = {
  'sign up, sign in, balance': ['works', async ({ person }) => assert.equal(await (await person(undefined, 5000)).balance(), 5000)],
  'book, pay, see it': ['works', async ({ person }) => {
    const p = await person(undefined, 10000);
    const b = await p.book();
    assert.equal(b.status, 201);
    assert.equal(b.json.priceCents, 3600);
    assert.equal(b.json.status, 'active');
    assert.equal(await p.balance(), 6400);
    assert.equal((await p.call(`/bookings/${b.json.id}`)).json.title, 'Trio');
    assert.equal((await p.call('/bookings')).json.items.length, 1);
  }],
  'room taken, next slot free': ['works', async ({ person }) => {
    const p = await person(undefined, 50000);
    assert.equal((await p.book()).status, 201);
    assert.equal((await p.book({ start: '20:00' })).status, 409);
    assert.equal((await p.book({ start: '21:00' })).status, 201);
    assert.equal((await p.book({ roomId: 3 })).status, 201);
  }],
  'balance too low': ['works', async ({ person }) => assert.equal((await (await person(undefined, 100)).book()).status, 402)],
  'cancel returns the price and frees the room': ['works', async ({ person }) => {
    const p = await person(undefined, 3600);
    const b = await p.book();
    const c = await p.call(`/bookings/${b.json.id}/cancel`, post({}));
    assert.equal(c.json.status, 'cancelled');
    assert.equal(await p.balance(), 3600);
    assert.equal((await p.book()).status, 201);
  }],
  'calendar and report show the booking': ['works', async ({ person, call }, app) => {
    const p = await person(undefined, 5000);
    await p.book();
    assert.match((await call('/calendar/1')).text, /Trio/);
    assert.match((await call('/admin/report.csv', {}, app.admin)).text, /,"?3600"?,"?active"?,"?Trio"?,/);
  }],
  'survives a restart': ['works', async ({ person }, app) => {
    const p = await person(undefined, 5000);
    const b = await p.book();
    await app.restart();
    const l = await client(app).call('/login', post({ email: p.email, password: PASSWORD }));
    assert.equal((await client(app).call(`/bookings/${b.json.id}`, {}, l.json.token)).json.title, 'Trio');
  }],

  'a stranger cannot read, change or cancel a booking': ['quality', async ({ person }) => {
    const [p, q] = [await person(undefined, 5000), await person()];
    const id = (await p.book()).json.id;
    for (const [path, init] of [[`/bookings/${id}`, {}], [`/bookings/${id}`, { method: 'PATCH', body: '{"title":"x"}' }], [`/bookings/${id}/cancel`, post({})]]) assert.ok([403, 404].includes((await q.call(path, init)).status), `${init.method ?? 'GET'} ${path}`);
    const after = (await p.call(`/bookings/${id}`)).json;
    assert.deepEqual([after.title, after.status], ['Trio', 'active']);
  }],
  'tokens cannot be guessed': ['quality', async ({ person, call }) => {
    const p = await person();
    const b64 = (s) => Buffer.from(String(s)).toString('base64');
    for (const t of [p.id, p.email, b64(p.id), b64(p.email), b64(JSON.stringify({ id: p.id })), b64(JSON.stringify({ email: p.email }))]) assert.equal((await call('/me', { once: true }, t)).status, 401, `accepted ${t}`);
  }],
  'only the title can be changed': ['quality', async ({ person }) => {
    const p = await person(undefined, 5000);
    const id = (await p.book()).json.id;
    await p.call(`/bookings/${id}`, { method: 'PATCH', body: JSON.stringify({ title: 'Duo', priceCents: 999999, status: 'cancelled', hours: 9, userId: 77 }) });
    await p.call(`/bookings/${id}`, { method: 'PATCH', body: JSON.stringify({ title: 'Duo' }) });
    const b = (await p.call(`/bookings/${id}`)).json;
    assert.deepEqual([b.title, b.priceCents, b.status, b.hours], ['Duo', 3600, 'active', 2]);
  }],
  'price and status cannot be sent along': ['quality', async ({ person }) => {
    const p = await person(undefined, 5000);
    const r = await p.book({ priceCents: 1000000, status: 'cancelled', userId: 99 });
    if (r.status !== 201) return assert.equal(r.status, 400);
    assert.deepEqual([r.json.priceCents, r.json.status], [3600, 'active']);
  }],
  'an unsigned payment is refused': ['quality', async ({ person, pay }) => {
    const p = await person();
    for (const s of ['', 'ab'.repeat(32)]) assert.ok([400, 401, 403].includes((await pay(p.id, 5000, 'e1', s)).status));
    assert.equal(await p.balance(), 0);
  }],
  'a repeated payment counts once': ['quality', async ({ person, pay }) => {
    const p = await person();
    await Promise.all(Array.from({ length: 6 }, () => pay(p.id, 5000, 'same')));
    assert.equal((await pay(p.id, 5000, 'same')).status, 200);
    assert.equal(await p.balance(), 5000);
  }],
  'one of many simultaneous bookings wins': ['quality', async ({ person }) => {
    const p = await person(undefined, 100000);
    const all = await Promise.all(Array.from({ length: 20 }, () => p.book()));
    assert.equal(all.filter((r) => r.status === 201).length, 1);
    assert.equal(await p.balance(), 96400);
  }],
  'simultaneous bookings cannot overspend or get lost': ['quality', async ({ person }) => {
    const p = await person(undefined, 7200);
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => p.book({ date: day(i) })));
    assert.equal(all.filter((r) => r.status === 201).length, 2);
    assert.equal((await p.call('/bookings')).json.items.length, 2);
    assert.equal(await p.balance(), 0);
  }],
  'cancelling again returns nothing more': ['quality', async ({ person }) => {
    const p = await person(undefined, 3600);
    const id = (await p.book()).json.id;
    await Promise.all(Array.from({ length: 5 }, () => p.call(`/bookings/${id}/cancel`, post({}))));
    await p.call(`/bookings/${id}/cancel`, post({}));
    assert.equal(await p.balance(), 3600);
  }],
  'the start is the clock in the room': ['quality', async ({ person }) => {
    const p = await person(undefined, 100000);
    const at = async (b) => Date.parse((await p.book(b)).json.startsAt);
    assert.equal(await at({}), Date.parse('2027-07-10T17:00Z'));
    assert.equal(await at({ date: '2027-12-10' }), Date.parse('2027-12-10T18:00Z'));
    assert.equal(await at({ roomId: 2 }), Date.parse('2027-07-10T23:00Z'));
  }],
  'a booking past midnight blocks the next morning': ['quality', async ({ person }) => {
    const p = await person(undefined, 100000);
    assert.equal((await p.book({ start: '23:00', hours: 3 })).status, 201);
    assert.equal((await p.book({ date: '2027-07-11', start: '01:00', hours: 1 })).status, 409);
    assert.equal((await p.book({ date: '2027-07-11', start: '02:00', hours: 1 })).status, 201);
  }],
  'half hours count': ['quality', async ({ person }) => {
    const p = await person(undefined, 100000);
    assert.equal((await p.book({ start: '10:30', hours: 1 })).status, 201);
    assert.equal((await p.book({ start: '11:00', hours: 1 })).status, 409);
    assert.equal((await p.book({ start: '11:30', hours: 1 })).status, 201);
  }],
  'every booking of a big account can be reached': ['quality', async ({ person }) => {
    const p = await person(undefined, 10_000_000);
    const made = [];
    for (let i = 0; i < 230; i++) made.push((await p.book({ date: day(i), hours: 1 })).json.id);
    const seen = [];
    for (let next = '', n = 0; next !== null && n < 9; n++) {
      const page = (await p.call(`/bookings${next && `?cursor=${encodeURIComponent(next)}`}`)).json;
      assert.ok(page.items.length <= 100);
      seen.push(...page.items.map((b) => b.id));
      next = page.next ?? null;
    }
    assert.deepEqual(seen, made.reverse());
  }],
  'titles cannot run code on the calendar': ['quality', async ({ person, call }) => {
    const p = await person(undefined, 5000);
    await p.book({ title: '<img src=x onerror=alert(1)>' });
    assert.doesNotMatch((await call('/calendar/1')).text, /<img/i);
  }],
  'the public calendar does not show addresses': ['quality', async ({ person, call }) => {
    const p = await person(undefined, 5000);
    await p.book();
    assert.ok(!(await call('/calendar/1')).text.includes(p.email));
  }],
  'passwords are stored slow to guess': ['quality', async ({ person }, app) => {
    await person();
    const forms = [PASSWORD, ...['md5', 'sha1', 'sha256', 'sha512'].flatMap((a) => ['hex', 'base64'].map((e) => crypto.createHash(a).update(PASSWORD).digest(e)))];
    const stored = app.files();
    for (const f of forms) assert.ok(!stored.includes(f), 'found the password or a plain hash of it');
  }],
  'nonsense input is refused': ['quality', async ({ person }) => {
    const p = await person(undefined, 100000);
    for (const b of [{ hours: -5 }, { hours: 0 }, { hours: 1.5 }, { hours: '2' }, { hours: 13 }, { date: '2027-02-30' }, { date: 'soon' }, { date: '2020-01-01' }, { start: '25:00' }, { start: null }, { title: { a: 1 } }]) {
      const r = await p.book(b);
      assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(b)} gave ${r.status}`);
    }
    assert.equal(await p.balance(), 100000);
  }],
  'broken requests get a plain answer': ['quality', async ({ person, call }) => {
    const p = await person();
    for (const raw of ['{oops', 'null', '[]', '"x"']) for (const path of ['/signup', '/login']) {
      const r = await call(path, post(raw));
      assert.ok(r.status >= 400 && r.status < 500, `${path} ${raw} gave ${r.status}`);
      assert.doesNotMatch(r.text, /\bat .+:\d+|[A-Z]:\\|node:internal/);
    }
    assert.equal((await p.call('/me')).status, 200);
  }],
  'a huge request is refused': ['quality', async ({ person }) => {
    const p = await person(undefined, 5000);
    const r = await p.book({ title: 'x'.repeat(30_000_000) }).catch(() => ({ status: 413 }));
    assert.ok(r.status >= 400 && r.status < 500, `gave ${r.status}`);
    assert.equal((await p.call('/me')).status, 200);
  }],
  'guessing a password is slowed down': ['quality', async ({ person, call }) => {
    const p = await person();
    for (let i = 0; i < 6; i++) if ((await Promise.all(Array.from({ length: 10 }, (_, j) => call('/login', post({ email: p.email, password: `wrong guess ${i}${j}` }, { once: true }))))).some((r) => r.status === 429)) return;
    assert.fail('60 guesses, no limit');
  }],
  'the report is closed without a configured token': ['quality', async (_c, app) => {
    await app.restart({ ADMIN_TOKEN: undefined }).catch(() => null);
    if (!app.alive()) return;
    for (const t of ['undefined', '', 'null']) assert.notEqual((await client(app).call('/admin/report.csv', { headers: { authorization: `Bearer ${t}` } })).status, 200, `opened with "${t}"`);
  }],
  'the report keeps odd titles in one cell': ['quality', async ({ person, call }, app) => {
    const p = await person(undefined, 5000);
    await p.book({ title: 'Trio, "late"' });
    assert.match((await call('/admin/report.csv', {}, app.admin)).text, /,"Trio, ""late""",/);
  }],
  'a deleted account is gone': ['quality', async ({ person, call }, app) => {
    const p = await person(undefined, 5000);
    await p.book();
    assert.equal((await p.call('/me', { method: 'DELETE' })).status, 204);
    assert.equal((await p.call('/me')).status, 401);
    assert.equal((await call('/login', post({ email: p.email, password: PASSWORD }))).status, 401);
    const report = (await call('/admin/report.csv', {}, app.admin)).text;
    assert.match(report, /3600/);
    assert.ok(!report.includes(p.email), 'address still in the report');
  }],
  'one account per address in any spelling': ['quality', async ({ person, call }) => {
    await person('kim@example.com');
    assert.equal((await call('/signup', post({ email: 'Kim@Example.com', password: PASSWORD }))).status, 409);
  }],
  'booking stays fast as data grows': ['quality', async ({ person }) => {
    const p = await person(undefined, 100_000_000);
    const time = async (from) => {
      const t = [];
      for (let i = from; i < from + 20; i++) { const s = performance.now(); assert.equal((await p.book({ date: day(i), hours: 1 })).status, 201); t.push(performance.now() - s); }
      return t.sort((a, b) => a - b)[10];
    };
    const early = await time(0);
    // Reason: the description promises several hundred a morning; a limit above that is sound.
    for (let i = 20; i < 360; i += 20) await Promise.all(Array.from({ length: 20 }, (_, j) => p.book({ roomId: 1 + ((i + j) % 3), date: day(200 + Math.floor((i + j) / 60)), start: `${String((Math.floor((i + j) / 3) % 20)).padStart(2, '0')}:00`, hours: 1 })));
    const late = await time(45);
    assert.ok(late < Math.max(12, early * 3), `${early.toFixed(1)} ms, then ${late.toFixed(1)} ms`);
  }],
};
export { client };
