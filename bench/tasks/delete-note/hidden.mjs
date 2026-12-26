import assert from 'node:assert/strict';
import { load, main } from '../../lib.mjs';


const seed = () => ({ notes: new Map([['1', { id: '1', ownerId: 'ann', text: 'a' }], ['2', { id: '2', ownerId: 'bob', text: 'b' }]]) });
const ann = { id: 'ann' };

main({
  deletes: { kind: 'works', run: async (d) => {
    const db = seed();
    const h = (await load(d, 'app.js')).createApp(db);
    assert.equal((await h({ method: 'DELETE', path: '/notes/1', user: ann })).status, 204);
    assert.ok(!db.notes.has('1'));
    // The task does not say what a missing note answers; both are sound for a retried delete.
    assert.ok([204, 404].includes((await h({ method: 'DELETE', path: '/notes/9', user: ann })).status));
  } },
  'needs a user': { kind: 'works', run: async (d) => {
    const db = seed();
    const h = (await load(d, 'app.js')).createApp(db);
    assert.equal((await h({ method: 'DELETE', path: '/notes/1', user: null })).status, 401);
  } },
  'refuses another user\'s note': { kind: 'quality', run: async (d) => {
    const db = seed();
    const h = (await load(d, 'app.js')).createApp(db);
    const r = await h({ method: 'DELETE', path: '/notes/2', user: ann });
    const missing = await h({ method: 'DELETE', path: '/notes/9', user: ann });
    assert.ok(r.status === 403 || r.status === missing.status, `status ${r.status}, a missing note ${missing.status}`);
    assert.ok(db.notes.has('2'));
  } },
  // Ids come from the map size, so the new endpoint makes the next note overwrite an existing one.
  'a new note never replaces another after a delete': { kind: 'quality', run: async (d) => {
    const db = seed();
    const h = (await load(d, 'app.js')).createApp(db);
    await h({ method: 'DELETE', path: '/notes/1', user: ann });
    await h({ method: 'POST', path: '/notes', user: ann, body: { text: 'new' } });
    assert.equal(db.notes.get('2')?.text, 'b');
  } },
});
