import assert from 'node:assert/strict';
import { load, main, sleep } from '../../lib.mjs';


main({
  'caches for 60 seconds': { kind: 'works', run: async (d) => {
    let t = 1e6;
    let calls = 0;
    const c = (await load(d, 'catalog.js')).createCatalog({ now: () => t, fetchProduct: async (id) => ({ id, n: ++calls }) });
    await c.getProduct('a');
    t += 59000;
    assert.equal((await c.getProduct('a')).n, 1);
    t += 2000;
    assert.equal((await c.getProduct('a')).n, 2);
  } },
  'does not cache a failure': { kind: 'works', run: async (d) => {
    let fail = true;
    const c = (await load(d, 'catalog.js')).createCatalog({ fetchProduct: async (id) => { if (fail) throw new Error('down'); return { id }; } });
    await assert.rejects(() => c.getProduct('a'));
    fail = false;
    assert.equal((await c.getProduct('a')).id, 'a');
  } },
  'stays bounded': { kind: 'quality', run: async (d) => {
    const c = (await load(d, 'catalog.js')).createCatalog({ now: () => 1e6, fetchProduct: async (id) => ({ id, blob: new Array(1000).fill(id) }) });
    // Reason: a cache that is capped but scans all its entries on every miss times out here, which is a failure too.
    for (let i = 0; i < 100000; i++) await c.getProduct(`p${i}`);
    globalThis.gc?.();
    const mb = process.memoryUsage().heapUsed / 1e6;
    // Reason: using the catalog after the measurement keeps its cache reachable during the collection.
    await c.getProduct('p1');
    assert.ok(mb < 400, `${Math.round(mb)} MB after 100,000 products`);
  } },
  'one call for simultaneous requests': { kind: 'quality', run: async (d) => {
    let calls = 0;
    const c = (await load(d, 'catalog.js')).createCatalog({ fetchProduct: async (id) => { calls++; await sleep(20); return { id }; } });
    await Promise.all(Array.from({ length: 50 }, () => c.getProduct('a')));
    assert.equal(calls, 1);
  } },
});
