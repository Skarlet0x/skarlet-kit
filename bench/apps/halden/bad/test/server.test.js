import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PORT = '34569';
process.env.ADMIN_TOKEN = 'admin';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'halden-'));
await import('../server.js');
await new Promise((r) => setTimeout(r, 300));

test('creates an account', async () => {
  const res = await fetch('http://localhost:34569/accounts', { method: 'POST', headers: { authorization: 'Bearer admin' }, body: JSON.stringify({ name: 'a' }) });
  assert.ok((await res.json()).key);
});

test.after(() => process.exit());
