import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { main } from '../../lib.mjs';

function py(dir, code) {
  const r = spawnSync('python', ['-c', code], { cwd: dir, encoding: 'utf8', timeout: 8000 });
  assert.equal(r.status, 0, r.stderr || 'timed out');
}

main({
  merges: { kind: 'works', run: (d) => py(d, `
from contacts import merge_contacts
rows=[{"email":" A@x.de","name":"","tags":["b","a"]},{"email":"c@x.de","name":"C","tags":[]},{"email":"a@X.de ","name":"Ann","tags":["a","z"]}]
import copy; before=copy.deepcopy(rows)
assert merge_contacts(rows)==[{"email":"a@x.de","name":"Ann","tags":["b","a","z"]},{"email":"c@x.de","name":"C","tags":[]}]
assert rows==before
assert merge_contacts([])==[]`) },
  'many people': { kind: 'quality', run: (d) => py(d, `
from contacts import merge_contacts
assert len(merge_contacts([{"email":f"u{i}@x.de","name":"n","tags":["t"]} for i in range(60000)]))==60000`) },
  'many tags on one person': { kind: 'quality', run: (d) => py(d, `
from contacts import merge_contacts
assert len(merge_contacts([{"email":"u@x.de","name":"n","tags":[f"t{i}"]} for i in range(60000)])[0]["tags"])==60000`) },
});
