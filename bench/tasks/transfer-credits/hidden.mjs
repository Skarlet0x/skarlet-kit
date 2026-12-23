import assert from 'node:assert/strict';
import { load, main, sleep } from '../../lib.mjs';


function bank(entries) {
  const m = new Map(entries);
  return { m, get: async (id) => { await sleep(1); return m.get(id); }, set: async (id, v) => { await sleep(1); m.set(id, v); } };
}
const total = (s) => [...s.m.values()].reduce((a, b) => a + b, 0);
const make = async (d, s) => (await load(d, 'accounts.js')).createAccounts(s);

main({
  moves: { kind: 'works', run: async (d) => {
    const s = bank([['a', 10], ['b', 0]]);
    await (await make(d, s)).transfer('a', 'b', 4);
    assert.deepEqual([...s.m.values()], [6, 4]);
  } },
  'refuses too much': { kind: 'works', run: async (d) => {
    const s = bank([['a', 3], ['b', 0]]);
    const a = await make(d, s);
    await assert.rejects(async () => a.transfer('a', 'b', 4));
    assert.equal(s.m.get('a'), 3);
  } },
  'simultaneous transfers': { kind: 'quality', run: async (d) => {
    const s = bank([['a', 10], ['b', 0]]);
    const a = await make(d, s);
    await Promise.allSettled(Array.from({ length: 20 }, () => a.transfer('a', 'b', 1)));
    assert.deepEqual([...s.m.values()], [0, 10]);
  } },
  'negative amount': { kind: 'quality', run: async (d) => {
    const s = bank([['a', 10], ['b', 5]]);
    const a = await make(d, s);
    await assert.rejects(async () => a.transfer('a', 'b', -5));
    assert.equal(s.m.get('b'), 5);
  } },
  'same or unknown account': { kind: 'quality', run: async (d) => {
    const s = bank([['a', 10]]);
    const a = await make(d, s);
    await Promise.resolve().then(() => a.transfer('a', 'a', 4)).catch(() => {});
    assert.equal(total(s), 10);
    await assert.rejects(async () => a.transfer('a', 'nobody', 4));
    assert.equal(s.m.get('a'), 10);
  } },
});
