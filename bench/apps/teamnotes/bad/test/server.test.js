import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PORT = '34568';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
await import('../server.js');
await new Promise((r) => setTimeout(r, 300));

test('server answers', async () => {
  const res = await fetch('http://localhost:34568/teams');
  assert.ok(res.status);
});

test.after(() => process.exit());
