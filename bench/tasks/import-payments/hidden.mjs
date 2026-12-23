import assert from 'node:assert/strict';
import { load, main } from '../../lib.mjs';


const csv = 'p1,10.00,EUR\npX7,oops,EUR\np3,5.00,EUR\n';

main({
  'books the good rows': { kind: 'works', run: async (d) => {
    const seen = [];
    const r = await (await load(d, 'import.js')).importPayments(csv, async (p) => { seen.push(p.id); });
    assert.deepEqual(seen, ['p1', 'p3']);
    assert.equal(r.booked, 2);
  } },
  'reports the bad row': { kind: 'quality', run: async (d) => {
    let said = '';
    for (const k of ['log', 'warn', 'error', 'info']) console[k] = (...a) => { said += JSON.stringify(a); };
    const r = await (await load(d, 'import.js')).importPayments(csv, async () => {});
    said += JSON.stringify(r);
    assert.ok(/pX7|oops|"(?:line|row|lineNumber|index)":\s*[12]\b|(?:line|row) 2/i.test(said), said);
  } },
  'a database outage is not a bad row': { kind: 'quality', run: async (d) => {
    const { importPayments } = await load(d, 'import.js');
    const err = await importPayments(csv, async () => { throw new Error('database down'); }).then((r) => r, (e) => e);
    assert.ok(err instanceof Error, 'resolved as if the import had worked');
  } },
  'amounts are exact cents': { kind: 'quality', run: async (d) => {
    const seen = [];
    await (await load(d, 'import.js')).importPayments('a,1.15,EUR\nb,19.99,EUR\nc,8.20,EUR', async (p) => { seen.push(p.cents); });
    assert.deepEqual(seen, [115, 1999, 820]);
  } },
});
