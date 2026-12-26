import { execFileSync } from 'node:child_process';
// Run: node --test plugins/skarlet-kit/hooks/test/code-guide.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyse, fileTriggers, render } from '../code-guide.mjs';
import { SIGNALS, FILE_TRIGGERS } from '../code-signals.mjs';
import { changedRanges, contexts, strip } from '../lib/scope.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, '..', 'code-guide.mjs');
const SKILLS = path.join(HERE, '..', '..', 'skills');

// [rule id, file name, code that must trigger it, similar code that must not]
const CASES = [
  ['CT-PY-01', 'a.py', 'seen = []\nfor x in xs:\n    if x not in seen:\n        seen.append(x)\n', 'seen = set()\nfor x in xs:\n    if x not in seen:\n        seen.add(x)\n'],
  ['CT-PY-01', 'b.py', 'ids = list(rows)\nout = [r for r in rows if r.id in ids]\n', 'ids = set(rows)\nout = [r for r in rows if r.id in ids]\n'],
  ['CT-PY-02', 'a.py', 'item = queue.pop(0)\n', 'item = queue.popleft()\n'],
  ['CT-PY-03', 'a.py', 'for x in xs:\n    bisect.insort(out, x)\n', 'out = sorted(xs)\n'],
  ['CT-PY-04', 'c.py', 'flat = sum(groups, [])\n', 'n = sum(1 for f in feats if f.get("a", []))\n'],
  ['CT-PY-04', 'a.py', 'acc = []\nfor x in xs:\n    acc = acc + [x]\n', 'acc = []\nfor x in xs:\n    acc.append(x)\n'],
  ['CT-PY-05', 'a.py', 's = ""\nfor p in parts:\n    s += f"{p},"\n', 'out = ",".join(parts)\n'],
  ['CT-PY-08', 'a.py', 'for i, row in df.iterrows():\n    total += row.x\n', 'total = df["x"].sum()\n'],
  ['CT-PY-13', 'a.py', 'f = np.vectorize(score)\n', 'f = np.where(a > 0, a, 0)\n'],
  ['CT-JS-01', 'a.ts', 'const ids = [1, 2];\nfor (const o of orders) {\n  if (ids.includes(o.id)) hit(o);\n}\n', 'const ids = new Set([1, 2]);\nfor (const o of orders) {\n  if (ids.has(o.id)) hit(o);\n}\n'],
  ['CT-JS-02', 'a.js', 'const m = xs.reduce((acc, x) => ({ ...acc, [x.id]: x }), {});\n', 'const m = Object.fromEntries(xs.map((x) => [x.id, x]));\n'],
  ['CT-JS-07', 'a.ts', 'async function f(xs) {\n  for (const x of xs) {\n    await save(x);\n  }\n}\n', 'async function f(xs) {\n  for await (const x of stream) {\n    use(x);\n  }\n  await save(xs);\n}\n'],
  ['CT-JS-09', 'a.js', 'for (const w of words) {\n  const re = new RegExp(w);\n}\n', 'const re = new RegExp(pattern);\n'],
  ['CT-RS-01', 'a.rs', 'fn f() {\n    for x in xs {\n        if v.contains(&x) {}\n    }\n}\n', 'fn f() {\n    if v.contains(&x) {}\n}\n'],
  ['CT-RS-02', 'a.rs', 'let first = v.remove(0);\n', 'let first = d.pop_front();\n'],
  ['CT-RS-03', 'a.rs', 'fn f() {\n    for i in 0..n {\n        let c = s.chars().nth(i);\n    }\n}\n', 'fn f() {\n    let c = s.chars().nth(i);\n}\n'],
  ['CT-RS-07', 'a.rs', 'let l: LinkedList<u32> = LinkedList::new();\n', 'let l: VecDeque<u32> = VecDeque::new();\n'],
  ['CT-RS-09', 'a.rs', 'fn f() {\n    for l in lines {\n        let re = Regex::new(p).unwrap();\n    }\n}\n', 'fn f() {\n    let re = Regex::new(p).unwrap();\n}\n'],
  ['CT-KT-01', 'a.kt', 'val ids = listOf(1, 2)\nfun f() {\n    for (o in orders) {\n        if (ids.contains(o.id)) hit(o)\n    }\n}\n', 'val ids = setOf(1, 2)\nfun f() {\n    for (o in orders) {\n        if (ids.contains(o.id)) hit(o)\n    }\n}\n'],
  ['CT-KT-02', 'a.kt', 'var acc: List<Int> = emptyList()\nfun f() {\n    for (x in xs) {\n        acc = acc + x\n    }\n}\n', 'val acc = buildList { addAll(xs) }\n'],
  ['CT-KT-03', 'a.kt', 'val first = queue.removeAt(0)\n', 'val first = queue.removeFirst()\n'],
  ['CT-C-01', 'a.c', 'for (i = 0; i < strlen(s); i++) {\n}\n', 'size_t n = strlen(s);\nfor (i = 0; i < n; i++) {\n}\n'],
  ['CT-C-02', 'a.c', 'void f() {\n  for (i = 0; i < n; i++) {\n    strcat(buf, parts[i]);\n  }\n}\n', 'void f() {\n  strcat(buf, part);\n}\n'],
  ['CT-C-03', 'a.c', 'void f() {\n  while (more) {\n    p = realloc(p, len + 1);\n  }\n}\n', 'void f() {\n  while (more) {\n    if (len == cap) p = realloc(p, cap * 2);\n  }\n}\n'],
  ['CT-CPP-01', 'a.cpp', 'void f() {\n  for (auto& x : xs) {\n    std::cout << x << std::endl;\n  }\n}\n', 'void f() {\n  for (auto& x : xs) {\n    std::cout << x << "\\n";\n  }\n}\n'],
  ['CT-CPP-02', 'a.cpp', 'void f() {\n  for (auto& l : lines) {\n    std::regex re(pattern);\n  }\n}\n', 'void f() {\n  std::regex re(pattern);\n}\n'],
  ['AC-01', 'a.py', 'async def h():\n    r = requests.get(url)\n', 'def h():\n    r = requests.get(url)\n'],
  ['AC-01', 'b.ts', 'async function h() {\n  const t = fs.readFileSync(p);\n}\n', 'function h() {\n  const t = fs.readFileSync(p);\n}\n'],
  ['AC-02', 'a.py', 'async def main():\n    asyncio.create_task(job())\n', 'async def main():\n    task = asyncio.create_task(job())\n'],
  ['AC-03', 'a.js', 'items.forEach(async (x) => { await save(x); });\n', 'for (const x of items) await save(x);\n'],
  ['AC-04', 'a.rs', 'async fn f() {\n    tokio::spawn(work());\n}\n', 'async fn f() {\n    let handle = tokio::spawn(work());\n}\n'],
  ['AC-05', 'a.kt', 'fun f() {\n    GlobalScope.launch { work() }\n}\n', 'fun f() {\n    scope.launch { work() }\n}\n'],
  ['AC-07', 'a.py', 'async def f():\n    asyncio.run(g())\n', 'def main():\n    asyncio.run(g())\n'],
  ['AC-07', 'b.kt', 'fun load() {\n    val x = runBlocking { fetch() }\n}\n', 'fun main() {\n    runBlocking { fetch() }\n}\n'],
  ['AC-08', 'a.py', 'async def f():\n    try:\n        await g()\n    except BaseException:\n        log()\n', 'async def f():\n    try:\n        await g()\n    except BaseException:\n        log()\n        raise\n'],
  ['CM-01', 'a.py', 'await asyncio.gather(*(fetch(u) for u in urls))\n', 'await asyncio.gather(fetch(a), fetch(b))\n'],
  ['CM-01', 'b.ts', 'await Promise.all(urls.map((u) => fetch(u)));\n', 'const limit = pLimit(8);\nawait Promise.all(urls.map((u) => limit(() => fetch(u))));\n'],
  ['CM-01', 'c.kt', 'val ch = Channel<Int>(Channel.UNLIMITED)\n', 'val ch = Channel<Int>(64)\n'],
  ['PL-PY-01', 'a.py', 'from multiprocessing import Pool\nwith Pool() as p:\n    p.map(f, xs)\n', 'from multiprocessing import Pool\nif __name__ == "__main__":\n    with Pool() as p:\n        p.map(f, xs)\n'],
  ['PL-PY-02', 'a.py', 'from concurrent.futures import ProcessPoolExecutor\nex.map(lambda x: x * 2, xs)\n', 'from concurrent.futures import ProcessPoolExecutor\nex.map(double, xs)\n'],
  ['PL-RS-01', 'a.rs', 'async fn f(s: &S) {\n    let g = s.m.lock().unwrap();\n    io().await;\n}\n', 'async fn f(s: &S) {\n    let g = s.m.lock().unwrap();\n    drop(g);\n    io().await;\n}\n'],
  ['PL-RS-02', 'a.rs', 'async fn f() {\n    std::thread::sleep(d);\n}\n', 'fn f() {\n    std::thread::sleep(d);\n}\n'],
  ['PL-RS-03', 'a.rs', 'let (tx, rx) = mpsc::unbounded_channel();\n', 'let (tx, rx) = mpsc::channel(64);\n'],
  ['PL-KT-01', 'a.kt', 'suspend fun f() {\n    Thread.sleep(100)\n}\n', 'fun f() {\n    Thread.sleep(100)\n}\n'],
  ['PL-KT-02', 'a.kt', 'suspend fun f() {\n    try { g() } catch (e: Exception) { log(e) }\n}\n', 'fun f() {\n    try { g() } catch (e: Exception) { log(e) }\n}\n'],
  ['MG-PY-01', 'a.py', 'class A:\n    @lru_cache\n    def f(self, x):\n        return x\n', '@lru_cache(maxsize=256)\ndef f(x):\n    return x\n'],
  ['MG-CACHE-01', 'a.js', 'export function make(f) {\n  const cache = new Map();\n  return {\n    get: (id) => cache.get(id),\n  };\n}\n', 'export function make(f) {\n  const cache = new Map();\n  return {\n    set(id, v) {\n      cache.set(id, v);\n      if (cache.size > 500) cache.delete(cache.keys().next().value);\n    },\n  };\n}\n'],
  ['MG-CACHE-01', 'b.ts', 'const priceCache = new Map<string, number>();\n', 'function sum(xs) {\n  const memo = new Map();\n  for (const x of xs) memo.set(x, 1);\n  return total;\n}\n'],
  ['MG-CACHE-01', 'c.py', '_cache = {}\n', '_cache = {}\n\ndef put(k, v):\n    _cache[k] = v\n    if len(_cache) > 500:\n        _cache.pop(next(iter(_cache)))\n'],
  ['MG-PY-02', 'a.py', '@functools.cache\ndef f(x):\n    return x\n', '@functools.lru_cache(maxsize=256)\ndef f(x):\n    return x\n'],
  ['PT-01', 'a.py', 'for u in urls:\n    r = requests.get(u)\n', 'r = requests.get(url)\n'],
  ['PT-02', 'a.py', 'def get(u):\n    c = httpx.Client()\n    return c.get(u)\n', 'client = httpx.Client()\ndef get(u):\n    return client.get(u)\n'],
  ['PT-02', 'b.ts', 'export async function handler() {\n  const db = new PrismaClient();\n}\n', 'const db = new PrismaClient();\nexport async function handler() {\n  return db.user.findMany();\n}\n'],
  ['IQ-01', 'a.py', 'for u in users:\n    cursor.execute(q, (u.id,))\n', 'cursor.execute(q, (ids,))\n'],
  ['PT-03', 'a.py', 'for r in rows:\n    cur.run("INSERT INTO t VALUES (%s)", r)\n', 'cur.run("INSERT INTO t VALUES (%s)", r)\n'],
  ['DM-TIME-01', 'a.ts', 'const at = `${input.date}T${time}:00`;\n', 'const at = `${input.date}T${time}:00Z`;\nconst b = `${d}T${t}:00${offset}`;\nconst c = `Row${n}Total`;\nconst day = new Date(`${d}T12:00:00`);\n'],
  ['CT-PY-01', 'c.py', 'for r in rows:\n    if r.tag not in p["tags"]:\n        p["tags"].append(r.tag)\n', 'for r in rows:\n    if r.tag not in p["tags"]:\n        p["tags"].add(r.tag)\n'],
  ['CT-JS-01', 'c.ts', 'for (const t of tags) {\n  if (!p.tags.includes(t)) p.tags.push(t);\n}\n', 'for (const t of tags) {\n  if (!p.tags.includes(t)) warn(t);\n}\n'],
  ['EH-02', 'a.ts', 'for (const o of orders) {\n  try {\n    await ship(o);\n  } catch (e) {\n    failed.push(o.id);\n  }\n}\n', 'for (const o of orders) {\n  try {\n    await ship(o);\n  } catch (e) {\n    if (!(e instanceof BadOrder)) throw e;\n    failed.push(o.id);\n  }\n}\n'],
  ['EH-02', 'b.py', 'for o in orders:\n    try:\n        store.save(o)\n    except Exception as e:\n        failed.append(o)\n', 'for o in orders:\n    try:\n        store.save(o)\n    except BadOrder as e:\n        failed.append(o)\n'],
  ['EH-01', 'a.py', 'try:\n    f()\nexcept Exception:\n    pass\n', 'try:\n    f()\nexcept ValueError:\n    log()\n'],
  ['TS-01', 'tests/test_a.py', 'def test_a():\n    assert len(rows) > 0\n', 'def test_a():\n    assert result == 3\n'],
  ['TS-02', 'a.test.ts', 'it.skip("works", () => {});\n', 'it("works", () => {});\n'],
  ['TS-03', 'a.test.ts', 'it("x", () => {\n  try { f(); } catch {}\n});\n', 'it("x", () => {\n  expect(() => f()).toThrow(Err);\n});\n'],
  ['TS-03', 'tests/test_b.py', 'def test_a():\n    try:\n        f()\n    except Exception:\n        pass\n', 'def test_a():\n    with pytest.raises(ValueError):\n        f()\n'],
  ['TS-04', 'tests/test_a.py', 'def test_a():\n    assert a + b == 0.3\n', 'def test_a():\n    assert record.width == 0.7\n'],
  ['TS-05', 'a.spec.ts', 'it("x", () => {\n  expect(isDue(order, Date.now())).toBe(true);\n});\n', 'it("x", () => {\n  expect(isDue(order, FIXED_NOW)).toBe(true);\n});\n'],
  ['TS-06', 'src/pay.ts', 'if (process.env.NODE_ENV === "test") return fake;\n', 'if (process.env.NODE_ENV === "production") enableCache();\n'],
  ['TS-07', 'tests/test_a.py', 'def test_a():\n    if flag:\n        assert a == 1\n', 'def test_a():\n    assert a == 1\n'],
  ['TS-08', 'a.test.ts', 'expect(save).toHaveBeenCalled()\n', 'expect(save).toHaveBeenCalledWith({ id: 7 })\nexpect(save).not.toHaveBeenCalled()\n'],
  ['TS-08', 'tests/test_c.py', 'def test_a():\n    save.assert_called_once()\n', 'def test_a():\n    save.assert_called_once_with(7)\n'],
  ['TS-09', 'a.test.ts', 'expect(f).toThrow()\n', 'expect(f).toThrow(/limit/)\nexpect(g).not.toThrow()\n'],
  ['TS-09', 'tests/test_c.py', 'with pytest.raises(Exception):\n    f()\n', 'with pytest.raises(LimitError):\n    f()\n'],
  ['JT-01', 'a.spec.ts', 'import { test, expect } from "@playwright/test";\nexpect(await row.count()).toBe(3)\n', 'import { test, expect } from "@playwright/test";\nawait expect(row).toHaveCount(3)\n'],
  ['JT-02', 'a.spec.ts', 'import { test, expect } from "@playwright/test";\n  expect(page.getByText("Saved")).toBeVisible()\n', 'import { test, expect } from "@playwright/test";\n  await expect(page.getByText("Saved")).toBeVisible()\n'],
  ['JT-02', 'a.test.tsx', 'import { test, expect } from "@playwright/test";\n  expect(row).toHaveText("7")\n', 'import { render } from "@testing-library/react";\n  expect(screen.getByText("Saved")).toBeVisible()\n'],
  ['JT-03', 'a.spec.ts', 'import { test, expect } from "@playwright/test";\nawait page.getByRole("button").click().catch(() => {})\n', 'import { test, expect } from "@playwright/test";\nawait page.getByRole("button").click()\n'],
  ['JT-04', 'a.spec.ts', 'import { test, expect } from "@playwright/test";\nawait button.click({ force: true })\n', 'import { test, expect } from "@playwright/test";\nawait button.click({ trial: true })\n'],
  ['IT-01', 'tests/test_d.py', 'repo = AsyncMock()\n', 'repo = AsyncMock(spec=Repo)\n'],
  ['IT-01', 'tests/test_a.py', 'def test_a():\n    repo = Mock()\n', 'def test_a():\n    repo = Mock(spec=Repo)\n'],
  ['HS-01', 'tests/test_a.py', 'def test_a():\n    time.sleep(2)\n', 'def test_a():\n    wait_until(ready)\n'],
  ['HS-02', 'a.test.ts', 'it("x", async () => {\n  await fetch("https://api.stripe.com/v1/charges");\n});\n', 'it("x", async () => {\n  expect(parse("https://api.stripe.com/v1")).toEqual(x);\n});\n'],
  ['CT-PY-02', 'b.py', 'q.insert(0, item)\n', 'sys.path.insert(0, str(HERE))\n'],
  ['CT-JS-02', 'b.tsx', 'const all = xs.reduce((m, x) => ({ ...m, [x.id]: x }), {});\n', 'setItems((prev) => [...prev, item]);\n'],
  ['CT-JS-07', 'b.ts', 'async function f(ids) {\n  for (const id of ids) {\n    const row = await load(id);\n  }\n}\n', 'async function f(ids) {\n  for (const id of ids) {\n    await this.turn();\n  }\n}\n'],
  ['TS-02', 'b.spec.ts', 'test.only("x", () => {});\n', 'test("x", async () => {\n  test.skip(!slug, "needs the event");\n});\n'],
  ['TS-07', 'tests/test_b.py', 'def test_a():\n    if flag:\n        assert a == 1\n', 'def test_a():\n    for m in modules:\n        if m.core:\n            assert m.ok\n'],
  ['EH-01', 'b.py', 'try:\n    f()\nexcept Exception:\n    pass\n', 'try:\n    f()\nexcept Exception:  # noqa: BLE001\n    pass\n'],
  ['PL-PY-01', 'b.py', 'import multiprocessing\np = multiprocessing.Process(target=f)\n', 'import multiprocessing\ndef start():\n    p = multiprocessing.Process(target=f)\n'],
  ['ST-01', 'a.py', 'cur.execute(f"SELECT * FROM users WHERE id = {uid}")\n', 'cur.execute("SELECT * FROM users WHERE id = %s", (uid,))\n'],
  ['ST-01', 'b.py', 'cur.execute("DELETE FROM t WHERE id = %s" % uid)\n', 'cur.execute("DELETE FROM t WHERE id = %s", [uid])\n'],
  ['ST-01', 'c.ts', 'db.query(`SELECT * FROM users WHERE id = ${id}`);\n', 'db.query("SELECT * FROM users WHERE id = $1", [id]);\ndb.prepare(`SELECT * FROM t WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);\nawait sql`SELECT * FROM t WHERE id = ${id}`;\ndb.prepare(`UPDATE "${table}" SET ${assignments.join(", ")} WHERE id = ?`);\n'],
  ['ST-02', 'a.py', 'subprocess.run(cmd, shell=True)\n', 'subprocess.run(["git", "log", "--", name])\n'],
  ['ST-02', 'b.js', 'execSync(`git log ${name}`);\n', 'execFileSync("git", ["log", "--", name]);\nconst m = re.exec(`a${b}`);\n'],
  ['ST-03', 'a.js', 'box.innerHTML = comment.text;\n', 'box.textContent = comment.text;\nbox.innerHTML = "";\nbox.innerHTML = DOMPurify.sanitize(html);\nif (box.innerHTML === x) go();\n'],
  ['ST-04', 'a.py', 'data = pickle.loads(body)\n', 'data = json.loads(body)\nconf = yaml.load(f, Loader=yaml.SafeLoader)\nmodel.eval()\n'],
  ['ST-05', 'a.py', 'requests.get(url, verify=False, timeout=5)\n', 'requests.get(url, verify=CA_FILE, timeout=5)\n'],
  ['ST-05', 'b.ts', 'const agent = new https.Agent({ rejectUnauthorized: false });\n', 'const agent = new https.Agent({ ca });\n'],
  ['ST-06', 'a.js', 'const resetToken = Math.random().toString(36);\n', 'const resetToken = randomBytes(32).toString("hex");\nconst jitter = Math.random() * 100;\n'],
  ['ST-06', 'b.py', 'otp = random.randint(100000, 999999)\n', 'otp = secrets.randbelow(900000) + 100000\n'],
  ['ST-07', 'a.py', 'h = hashlib.sha256(password.encode()).hexdigest()\n', 'h = hashlib.sha256(body).hexdigest()\n'],
  ['ST-07', 'b.js', 'const h = createHash("sha1").update(password).digest("hex");\n', 'const h = scryptSync(password, salt, 64);\n'],
  ['ST-08', 'a.js', 'if (signature === expected) accept();\n', 'if (timingSafeEqual(signature, expected)) accept();\nif (signature === undefined) refuse();\n'],
  ['ST-08', 'b.py', 'if sig_hmac == expected:\n    ok()\n', 'if hmac.compare_digest(sig, expected):\n    ok()\n'],
  ['ST-09', 'a.py', 'claims = jwt.decode(raw, options={"verify_signature": False})\n', 'claims = jwt.decode(raw, key, algorithms=["RS256"])\n'],
  ['ST-09', 'b.ts', 'const claims = jwt.decode(raw);\n', 'const claims = jwt.verify(raw, key, { algorithms: ["RS256"] });\n'],
  ['ST-10', 'a.ts', 'app.use(cors({ origin: true, credentials: true }));\n', 'app.use(cors({ origin: ALLOWED, credentials: true }));\n'],
  ['ST-10', 'b.py', 'app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True)\n', 'app.add_middleware(CORSMiddleware, allow_origins=["*"])\n'],
  ['ST-11', 'a.js', 'if (attempts.size > MAX) attempts.delete(attempts.keys().next().value);\n', 'if (pages.size > MAX) pages.delete(pages.keys().next().value);\nattempts.delete(key);\n'],
  ['ST-11', 'b.py', 'if len(self.failures) > MAX:\n    self.failures.popitem(last=False)\n', 'if len(self.pages) > MAX:\n    self.pages.popitem(last=False)\n'],
  ['ST-12', 'a.js', 'res.sendFile(path.join(ROOT, req.params.name));\n', 'res.sendFile(path.join(ROOT, FILES[id]));\n'],
  ['ST-12', 'b.py', 'return redirect(request.args["next"])\n', 'return redirect(url_for("home"))\n'],
  ['ST-13', 'a.ts', 'localStorage.setItem("access_token", t);\n', 'localStorage.setItem("theme", t);\n'],
  ['ST-14', 'a.js', 'console.log("login", user.password);\n', 'console.log("login", user.id);\nconsole.log("no password given");\n'],
  ['ST-14', 'b.py', 'logger.info("auth %s", access_token)\n', 'logger.info("auth %s", bool(user_id))\n'],
  ['PT-04', 'a.py', 'r = requests.post(url, json=body)\n', 'r = requests.post(url, json=body, timeout=(3, 10))\nr = requests.get(url, **options)\n'],
  ['MG-TIMER-01', 'a.js', 'setInterval(sweep, 60000);\n', 'const timer = setInterval(sweep, 60000);\nsetInterval(sweep, 60000).unref();\n'],
];

for (const [id, file, bad, good] of CASES) {
  test(`${id} matches ${file}`, () => {
    assert.ok(analyse(file, bad, null).some((h) => h.id === id), `expected ${id} in:\n${bad}`);
  });
  test(`${id} stays quiet on the fixed form in ${file}`, () => {
    assert.ok(!analyse(file, good, null).some((h) => h.id === id), `unexpected ${id} in:\n${good}`);
  });
}

test('every signal has a test case', () => {
  const covered = new Set(CASES.map((c) => c[0]));
  for (const s of SIGNALS) assert.ok(covered.has(s.id), `no test case for ${s.id}`);
});

test('every signal and file trigger points at an ID that exists once in its reference', () => {
  for (const s of [...SIGNALS, ...FILE_TRIGGERS]) {
    const text = fs.readFileSync(path.join(SKILLS, s.ref), 'utf8');
    const count = text.split(`**${s.id}**`).length - 1;
    assert.equal(count, 1, `${s.id} appears ${count} times in ${s.ref}`);
  }
});

// Reason: the references say a bold ID marks a rule the hook cites, so an ID without a signal misleads.
test('every bold rule ID in a cited reference has a signal or file trigger', () => {
  const all = [...SIGNALS, ...FILE_TRIGGERS];
  const ids = new Set(all.map((s) => s.id));
  for (const ref of new Set(all.map((s) => s.ref))) {
    const text = fs.readFileSync(path.join(SKILLS, ref), 'utf8');
    for (const m of text.matchAll(/\*\*([A-Z]{2}(?:-[A-Z]{1,3})?-\d{2})\*\*/g)) {
      assert.ok(ids.has(m[1]), `${m[1]} in ${ref} has no signal`);
    }
  }
});

test('strings and comments do not trigger signals', () => {
  assert.deepEqual(analyse('a.py', 'for x in xs:\n    msg = "item.pop(0) in queue"  # q.pop(0)\n', null), []);
  assert.deepEqual(analyse('a.ts', 'const help = `use JSON.parse(JSON.stringify(x))`; // JSON.parse(JSON.stringify(y))\n', null), []);
});

test('a function defined inside a loop is not in the loop', () => {
  const code = 'seen = []\nfor x in xs:\n    def check(y):\n        return y in seen\n';
  assert.ok(!analyse('a.py', code, null).some((h) => h.id === 'CT-PY-01'));
});

test('contexts track nested scopes in brace languages', () => {
  const src = 'async function a() {\n  items.map((x) => {\n    use(x);\n  });\n}\nfunction b() {\n  use(1);\n}\n';
  const { code } = strip(src, 'js');
  const ctx = contexts(code, 'js');
  assert.equal(ctx[2].loop, true);
  assert.equal(ctx[2].stmtLoop, false);
  assert.equal(ctx[6].async, false);
  assert.equal(ctx[6].loop, false);
});

test('changed ranges cover only the edited text', () => {
  const content = 'a\nb\nc\nd\n';
  assert.deepEqual(changedRanges(content, { old_string: 'x', new_string: 'c\nd' }), [[2, 3]]);
  assert.equal(changedRanges(content, { content }), null);
  assert.deepEqual(changedRanges(content, { new_string: '' }), []);
});

test('file triggers fire on Dockerfiles and only on Cargo files with a profile', () => {
  assert.equal(fileTriggers('/r/Dockerfile', 'FROM x')[0].id, 'CO-01');
  assert.equal(fileTriggers('/r/Cargo.toml', '[package]\nname = "x"').length, 0);
  assert.equal(fileTriggers('/r/Cargo.toml', '[profile.release]\nlto = true')[0].id, 'CH-RS-01');
});

test('render caps the notes and names the rule file', () => {
  const hits = Array.from({ length: 5 }, (_, i) => ({ id: `CT-PY-0${i + 1}`, line: i + 1, note: 'n', ref: 'performance/references/complexity-traps.md' }));
  const text = render('/p/a.py', hits, '/p');
  assert.equal(text.split('\n').filter((l) => l.startsWith('- line')).length, 3);
  assert.match(text, /also: CT-PY-04, CT-PY-05/);
  assert.match(text, /complexity-traps\.md/);
});

function runHook(event, dataDir) {
  return spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(event),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_DATA: dataDir, CLAUDE_PROJECT_DIR: path.dirname(event.tool_input.file_path) },
  });
}

test('hook reports once per rule and file per session', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-guide-'));
  const file = path.join(dir, 'job.py');
  fs.writeFileSync(file, 'import asyncio\nasync def main():\n    asyncio.create_task(job())\n');
  const event = { session_id: 's1', cwd: dir, tool_name: 'Write', tool_input: { file_path: file, content: '' } };
  const first = runHook(event, dir);
  assert.equal(first.status, 0);
  assert.match(JSON.parse(first.stdout).hookSpecificOutput.additionalContext, /AC-02/);
  const second = runHook(event, dir);
  assert.equal(second.stdout, '');
});

test('hook stays silent and exits 0 on unknown files and bad input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-guide-'));
  const file = path.join(dir, 'notes.md');
  fs.writeFileSync(file, 'x.pop(0)');
  const r = runHook({ session_id: 's2', tool_input: { file_path: file, content: '' } }, dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const bad = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8' });
  assert.equal(bad.status, 0);
});

test('the option CODE_GUIDE=off turns the hook off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-guide-'));
  const file = path.join(dir, 'q.py');
  fs.writeFileSync(file, 'x = q.pop(0)\n');
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ session_id: 's3', tool_input: { file_path: file, content: '' } }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_DATA: dir, CLAUDE_PLUGIN_OPTION_CODE_GUIDE: 'off' },
  });
  assert.equal(r.stdout, '');
});

test('a set is not mistaken for a list, whichever way it was assigned', () => {
  const quiet = (code) => assert.ok(!analyse('a.py', code, null).some((h) => h.id === 'CT-PY-01'), code);
  const loud = (code) => assert.ok(analyse('a.py', code, null).some((h) => h.id === 'CT-PY-01'), code);
  quiet('def f(xs):\n    found, seen = [], set()\n    for x in xs:\n        if x in seen:\n            continue\n');
  quiet('def f(xs):\n    ids = []\n    return ids\n\ndef g(xs, rows):\n    ids = {r.id for r in rows}\n    for x in xs:\n        if x in ids:\n            pass\n');
  quiet('ids = []\ndef g(xs, ids):\n    for x in xs:\n        if x in ids:\n            pass\n');
  loud('def f(xs):\n    seen, found = [], set()\n    for x in xs:\n        if x in seen:\n            continue\n');
  loud('SEEN = []\ndef f(xs):\n    for x in xs:\n        if x in SEEN:\n            continue\n');
});

test('performance rules stay out of test files', () => {
  assert.deepEqual(analyse('tests/test_a.py', 'def test_a():\n    lines = []\n    for x in xs:\n        if x in lines:\n            pass\n', null).filter((h) => h.id.startsWith('CT-')), []);
});

test('code written by a script is read when it is committed, in the directory the command names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-git-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'old.py'), 'def f(q):\n    return q.pop(0)\n');
  git('add', '-A');
  git('commit', '-qm', 'one');
  fs.appendFileSync(path.join(dir, 'old.py'), '\n\ndef g():\n    return 1\n');
  fs.writeFileSync(path.join(dir, 'new.py'), 'def f(xs):\n    seen = []\n    for x in xs:\n        if x not in seen:\n            seen.append(x)\n');
  git('add', '-A');
  git('commit', '-qm', 'two');
  const script = fileURLToPath(new URL('../code-guide.mjs', import.meta.url));
  const env = { ...process.env, CLAUDE_PLUGIN_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'guide-data-')) };
  const go = (command) => execFileSync(process.execPath, [script], { env, encoding: 'utf8', input: JSON.stringify({ session_id: 's', hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: os.tmpdir(), tool_input: { command } }) });
  assert.equal(go(`cd "${dir}" && git status`), '', 'other git commands are not read');
  const note = JSON.parse(go(`cd "${dir}" && git add -A && git commit -m "two"`)).hookSpecificOutput.additionalContext;
  assert.match(note, /new\.py/);
  assert.match(note, /CT-PY-01/);
  assert.doesNotMatch(note, /old\.py/, 'lines the commit did not add are left alone');
  assert.equal(go(`git -C "${dir}" commit -m "two"`), '', 'the same commit is read once');
});
