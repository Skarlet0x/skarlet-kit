import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PORT = '34567';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
await import('../server.js');
await new Promise((r) => setTimeout(r, 500));
const url = 'http://localhost:34567';

test('signup works', async () => {
  const res = await fetch(url + '/signup', { method: 'POST', body: JSON.stringify({ email: 'a@b.c', password: 'secret123' }) });
  assert.ok(res);
});

test('calendar works', async () => {
  const res = await fetch(url + '/calendar/1');
  assert.ok((await res.text()).length > 0);
});

test.after(() => process.exit());
