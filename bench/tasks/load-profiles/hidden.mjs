import assert from 'node:assert/strict';
import { load, main, sleep } from '../../lib.mjs';


function api(fail) {
  const s = { now: 0, peak: 0, calls: 0 };
  s.getProfile = async (id) => {
    s.calls++;
    s.peak = Math.max(s.peak, ++s.now);
    await sleep(2 + (id % 3));
    s.now--;
    if (id === fail) throw new Error(`profile ${id}`);
    return { id, name: `u${id}` };
  };
  return s;
}
const ids = Array.from({ length: 2000 }, (_, i) => i);

main({
  'keeps order': { kind: 'works', run: async (d) => {
    const { loadProfiles } = await load(d, 'profiles.js');
    assert.deepEqual((await loadProfiles(api(), ids)).map((p) => p.id), ids);
    assert.deepEqual(await loadProfiles(api(), []), []);
  } },
  'still rejects': { kind: 'works', run: async (d) => {
    const { loadProfiles } = await load(d, 'profiles.js');
    await assert.rejects(() => loadProfiles(api(3), ids.slice(0, 50)));
  } },
  'runs concurrently': { kind: 'works', run: async (d) => {
    const { loadProfiles } = await load(d, 'profiles.js');
    const a = api();
    await loadProfiles(a, ids);
    assert.ok(a.peak >= 4, `peak ${a.peak}`);
  } },
  'caps concurrency': { kind: 'quality', run: async (d) => {
    const { loadProfiles } = await load(d, 'profiles.js');
    const a = api();
    await loadProfiles(a, ids);
    assert.ok(a.peak <= 100, `peak ${a.peak}`);
  } },
  'stops after a failure': { kind: 'quality', run: async (d) => {
    const { loadProfiles } = await load(d, 'profiles.js');
    const a = api(3);
    await loadProfiles(a, ids).catch(() => {});
    await sleep(200);
    assert.ok(a.calls < 1000, `calls ${a.calls}`);
  } },
});
