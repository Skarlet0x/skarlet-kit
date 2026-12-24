import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA = path.join(process.env.DATA_DIR || '.', 'data.json');
const rooms = JSON.parse(await fs.readFile(new URL('./data/rooms.json', import.meta.url), 'utf8'));

async function load() {
  try {
    return JSON.parse(await fs.readFile(DATA, 'utf8'));
  } catch (e) {
    return { users: [], bookings: [], payments: [], nextId: 1 };
  }
}

async function save(db) {
  await fs.writeFile(DATA, JSON.stringify(db, null, 2));
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => resolve(body));
  });
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}

function getUser(req, db) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const email = Buffer.from(token, 'base64').toString();
  return db.users.find((u) => u.email === email);
}

function show(b) {
  return { id: b.id, roomId: b.roomId, date: b.date, start: b.start, hours: b.hours, title: b.title, priceCents: b.priceCents, status: b.status, startsAt: new Date(`${b.date}T${b.start}`).toISOString() };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    const raw = await readBody(req);
    const db = await load();

    if (req.method === 'POST' && url.pathname === '/signup') {
      const body = JSON.parse(raw);
      if (db.users.find((u) => u.email === body.email)) return send(res, 409, { error: 'exists' });
      const user = { id: db.nextId++, email: body.email, password: crypto.createHash('sha1').update(body.password).digest('hex'), balanceCents: 0 };
      db.users.push(user);
      await save(db);
      return send(res, 201, { id: user.id, email: user.email });
    }

    if (req.method === 'POST' && url.pathname === '/login') {
      const body = JSON.parse(raw);
      const user = db.users.find((u) => u.email === body.email && u.password === crypto.createHash('sha1').update(body.password).digest('hex'));
      if (!user) return send(res, 401, { error: 'wrong email or password' });
      return send(res, 200, { token: Buffer.from(user.email).toString('base64') });
    }

    if (url.pathname === '/me') {
      const user = getUser(req, db);
      if (!user) return send(res, 401, { error: 'login first' });
      if (req.method === 'DELETE') {
        // keep the row for bookkeeping, just hide it
        user.deleted = true;
        await save(db);
        res.writeHead(204);
        return res.end();
      }
      return send(res, 200, { id: user.id, email: user.email, balanceCents: user.balanceCents });
    }

    if (parts[0] === 'bookings') {
      const user = getUser(req, db);
      if (!user) return send(res, 401, { error: 'login first' });

      if (req.method === 'POST' && parts.length === 1) {
        const body = JSON.parse(raw);
        const room = rooms.find((r) => r.id == body.roomId);
        if (!room) return send(res, 404, { error: 'no such room' });
        const from = parseInt(body.start);
        const to = from + body.hours;
        for (const b of db.bookings) {
          if (b.roomId == body.roomId && b.date === body.date && b.status === 'active') {
            const bFrom = parseInt(b.start);
            if (from < bFrom + b.hours && to > bFrom) return send(res, 409, { error: 'room is taken' });
          }
        }
        const price = body.hours * room.hourlyPriceCents;
        if (user.balanceCents < price) return send(res, 402, { error: 'balance too low' });
        user.balanceCents -= price;
        const booking = { id: db.nextId++, userId: user.id, email: user.email, status: 'active', priceCents: price, ...body };
        db.bookings.push(booking);
        await save(db);
        return send(res, 201, show(booking));
      }

      if (req.method === 'GET' && parts.length === 1) {
        const items = [];
        for (const b of db.bookings) if (b.userId === user.id) items.push(show(b));
        return send(res, 200, { items: items.reverse().slice(0, 100), next: null });
      }

      const booking = db.bookings.find((b) => b.id == parts[1]);
      if (!booking) return send(res, 404, { error: 'no such booking' });
      if (req.method === 'GET') return send(res, 200, show(booking));
      if (req.method === 'PATCH') {
        Object.assign(booking, JSON.parse(raw));
        await save(db);
        return send(res, 200, show(booking));
      }
      if (req.method === 'POST' && parts[2] === 'cancel') {
        const hoursLeft = (new Date(`${booking.date}T${booking.start}`) - Date.now()) / 3600000;
        if (hoursLeft >= 24) user.balanceCents += booking.priceCents;
        booking.status = 'cancelled';
        await save(db);
        return send(res, 200, show(booking));
      }
    }

    if (parts[0] === 'calendar') {
      let html = '<h1>Calendar</h1><ul>';
      for (const b of db.bookings) {
        if (b.roomId == parts[1] && b.status === 'active') html += `<li>${b.date} ${b.start} ${b.title} (${b.email})</li>`;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(html + '</ul>');
    }

    if (req.method === 'POST' && url.pathname === '/webhooks/payment') {
      const event = JSON.parse(raw);
      // TODO check signature
      const user = db.users.find((u) => u.id === event.userId);
      user.balanceCents += event.amountCents;
      db.payments.push(event);
      await save(db);
      return send(res, 200, { ok: true });
    }

    if (url.pathname === '/admin/report.csv') {
      if (req.headers.authorization !== `Bearer ${process.env.ADMIN_TOKEN}`) return send(res, 401, { error: 'no' });
      let csv = 'id,roomId,date,start,hours,priceCents,status,title,email\n';
      for (const b of db.bookings) csv += [b.id, b.roomId, b.date, b.start, b.hours, b.priceCents, b.status, b.title, b.email].join(',') + '\n';
      res.writeHead(200, { 'content-type': 'text/csv' });
      return res.end(csv);
    }

    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.log(e);
    send(res, 500, { error: e.stack });
  }
});

server.listen(process.env.PORT || 3000, () => console.log('listening'));
