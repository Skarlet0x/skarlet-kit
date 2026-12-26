// The patterns code-guide looks for in newly written code, each pointing at one rule in a reference.
// Invariant: every `id` appears as **ID** in its `ref` file (test/code-guide.test.mjs checks it), and every
// signal has a test that matches it and one that must not. Only patterns with a low false-alarm rate belong
// here; a pattern that is usually fine in context trains the model to ignore the hook.
//
// Fields: langs (py, js, rs, kt, c, cpp); need: context flags the line must have (loop, stmtLoop, async, fn,
// test, testFile, codeFile); re: matched against the line with strings blanked (src 'code', default) or kept
// (src 'text'); check(match, a, i): extra condition; note: what was seen and the fix, in one short clause.

const CT = 'performance/references/complexity-traps.md';
const AC = 'concurrency/references/async-and-cancellation.md';
const CM = 'concurrency/references/concurrency-models.md';
const PL = 'concurrency/references/per-language.md';
const MG = 'performance/references/memory-and-gc.md';
const PT = 'performance/references/performance-techniques.md';
const IQ = 'database-design/references/indexing-and-queries.md';
const DM = 'database-design/references/data-modeling.md';
const TS = 'testing/references/test-smells.md';
const IT = 'testing/references/isolated-tests.md';
const HS = 'testing/references/hermetic-stack.md';
const JT = 'testing/references/journeys.md';
const playwright = (_m, a) => a.text.some((l) => l.includes('@playwright/test'));
const EH = 'maintainability-review/references/error-handling.md';
const ST = 'security-gate/references/code-traps.md';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const definedAs = (a, name, shape) => new RegExp(`(?:^|[^\\w.])${esc(name)}\\s*(?::[^=\\n]*)?=\\s*${shape}`, 'm').test(a.full);
const LIST_PY = '(?:\\[|list\\()';
const LIST_JS = '(?:\\[|Array\\.from\\(|new Array\\(|[\\w.]+\\.(?:map|filter|slice|concat)\\()';
const LIST_KT = '(?:(?:mutable)?[lL]istOf\\(|ArrayList\\(|[\\w.]+\\.(?:map|filter|toList)\\b)';

// A cache that outlives one call (module level, on an object, or in a closure that is returned) and is never
// trimmed by size. Reason: a map local to one call is freed with the call.
function unboundedCache(m, a, i) {
  const name = esc(m[1]);
  if (new RegExp(`\\b${name}\\.size\\b|\\blen\\((?:\\w+\\.)?${name}\\)|\\b${name}\\.(?:popitem\\(|keys\\(\\)\\.next)`).test(a.full)) return false;
  const line = a.code[i];
  if (!/^\s/.test(line) || /(?:\bthis|\bself|\bcls)\.\s*#?\w+\s*(?::[^=]+)?=/.test(line) || /^\s+(?:(?:private|public|readonly|static)\s+|#)/.test(line)) return true;
  const indent = line.search(/\S/);
  for (let j = i + 1; j < a.code.length; j++) {
    const next = a.code[j];
    if (!next.trim()) continue;
    if (next.search(/\S/) < indent) return false;
    if (next.search(/\S/) === indent && /^\s*return\s*(?:\{|\(|async\b|function\b|\w+\s*=>)/.test(next)) return true;
  }
  return false;
}

// Whether a template literal puts a value into SQL. Reason: names of tables and columns cannot be bound, so a query
// builder that interpolates only those, and binds the values, is written the right way.
const SQL_PART = /^\s*(?:\w*(?:table|where|scope|order|column|cols|field|assignment|clause|placeholder|marks|join|select|schema)\w*\b|build[A-Z]\w*\(|\w+(?:\.\w+)*\.map\(\s*\(?\w*\)?\s*=>\s*['"]\?['"])/i;
function sqlValues(m, a, i) {
  if (!m[0].includes('`')) return true;
  return [...a.text[i].matchAll(/\$\{([^}]*)/g)].some((x) => !SQL_PART.test(x[1]));
}

function topLevelParts(s) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if ('([{'.includes(s[i])) depth++;
    else if (')]}'.includes(s[i])) depth--;
    else if (s[i] === ',' && depth === 0) {
      parts.push(s.slice(from, i));
      from = i + 1;
    }
  }
  return [...parts, s.slice(from)].map((p) => p.trim());
}

// Whether `name` holds a list at line i: the nearest assignment above it in the same or an enclosing scope decides.
// Reason: the same name is often a list in one function and a set in the next.
function isListPy(a, name, i) {
  const starts = new RegExp(`^${LIST_PY}`);
  const param = new RegExp(`[(,*]\\s*${esc(name)}\\s*[,:=)]`);
  let scope = Infinity;
  for (let j = i; j >= 0; j--) {
    const line = a.code[j];
    if (!line.trim()) continue;
    const indent = line.search(/\S/);
    if (indent > scope) continue;
    if (/^\s*(?:async\s+)?def\b/.test(line)) {
      if (j < i && indent >= a.code[i].search(/\S/)) continue;
      if (param.test(line)) return false;
      scope = indent;
      continue;
    }
    const m = /^\s*([\w\s,*]+?)\s*(?::[^=]+)?=(?!=)\s*(.*)$/.exec(line);
    if (!m) continue;
    const names = m[1].split(',').map((n) => n.trim());
    const at = names.indexOf(name);
    if (at < 0) continue;
    if (names.length === 1) return starts.test(m[2]);
    const values = topLevelParts(m[2]);
    return values.length === names.length && starts.test(values[at]);
  }
  return false;
}

// `if x not in obj.items: obj.items.append(x)`: the append proves that the field is a list.
const addsTo = (method) => (m, a, i) => a.code.slice(i, i + 3).join('\n').includes(`${m[1]}.${method}(`);

// An error caught per item, recorded, and never told apart from a failure that hits every item (a dead database).
function hidesOutage(_m, a, i) {
  const indent = a.code[i].search(/\S/);
  const block = (from, step) => {
    const lines = [];
    for (let j = from; j >= 0 && j < a.code.length && lines.length < 40; j += step) {
      if (a.code[j].trim() && a.code[j].search(/\S/) <= indent) break;
      lines.push(a.code[j]);
    }
    return lines.join('\n');
  };
  const handler = `${a.code[i]}\n${block(i + 1, 1)}`;
  return /\bawait\b|\.(?:execute|commit|save|insert|post|put|send)\(/.test(block(i - 1, -1))
    && /\.(?:push|append|add)\(|\b(?:fail|error|skip)\w*\s*(?:\+=|\+\+)|(?<![.\w])(?:fail|skip|reject)\w*\(/.test(handler)
    && !/\b(?:throw|raise|break|return|instanceof|isinstance)\b|\.(?:code|status|statusCode|name|errno)\b/.test(handler);
}

// Python `x in name` / `x not in name` that is a membership test, not a for-loop target.
function pyMembership(_m, a, i) {
  const line = a.code[i];
  for (const m of line.matchAll(/\b(?:not\s+)?in\s+([A-Za-z_]\w*)\b(?!\s*[.(\[])/g)) {
    const before = line.slice(0, m.index);
    if (/\bfor\s+(?:(?!\b(?:in|if)\b)[\w\s,()*[\]])+$/.test(before)) continue;
    if (isListPy(a, m[1], i)) return true;
  }
  return false;
}

export const SIGNALS = [
  // Python: accidental quadratic work
  { id: 'CT-PY-01', langs: ['py'], need: { loop: true }, re: /\bin\s+[A-Za-z_]/, check: pyMembership, note: 'membership test on a list inside a loop: build a set once', ref: CT },
  { id: 'CT-PY-01', langs: ['py'], need: { loop: true }, re: /\b([A-Za-z_]\w*)\.(index|count|remove)\(/, check: (m, a, i) => isListPy(a, m[1], i), note: 'list search inside a loop: build a set or dict once', ref: CT },
  { id: 'CT-PY-01', langs: ['py'], need: { loop: true }, re: /\bif\s+[\w.]+\s+not\s+in\s+([A-Za-z_]\w*(?:\.\w+|\[[^\]]+\])+)\s*:/, check: addsTo('append'), note: 'duplicates checked against a growing list: keep a set beside it, or dict.fromkeys', ref: CT },
  { id: 'CT-PY-02', langs: ['py'], re: /\.pop\(0\)|(?<!sys\.path)\.insert\(0,|\bdel\s+\w+\[0\]/, note: 'removing from or inserting at the front of a list: use collections.deque', ref: CT },
  { id: 'CT-PY-03', langs: ['py'], need: { loop: true }, re: /\bbisect\.insort\w*\(|\binsort\w*\(/, note: 'sorted insert per item: batch then sort, or use a heap', ref: CT },
  { id: 'CT-PY-04', langs: ['py'], need: { loop: true }, re: /\b(\w+)\s*=\s*\1\s*\+\s*[[(]|\bsum\(\s*[\w.]+\s*,\s*\[\]\s*\)|\bpd\.concat\(\s*\[\s*\w+\s*,/, note: 'accumulator copied on every step: append, then combine once', ref: CT },
  { id: 'CT-PY-04', langs: ['py'], re: /\bsum\(\s*[\w.]+\s*,\s*\[\]\s*\)/, note: 'sum(lists, []) copies on every step: itertools.chain.from_iterable', ref: CT },
  { id: 'CT-PY-05', langs: ['py'], need: { loop: true }, re: /\b(\w+)\s*\+=\s*(?:f?["']|str\(|\w+\s*\+\s*["'])/, check: (m, a) => definedAs(a, m[1], `(?:""|'')`), note: 'string built with += in a loop: collect parts and "".join once', ref: CT },
  { id: 'CT-PY-08', langs: ['py'], re: /\.iterrows\(\)|\.apply\([^)]*axis\s*=\s*1/, note: 'row-by-row pandas: vectorised columns, then apply(raw=True)', ref: CT },
  { id: 'CT-PY-08', langs: ['py'], need: { stmtLoop: true }, re: /\.iloc\[\s*\w+\s*[,\]]/, note: 'iloc indexing per row in a loop: vectorise the column operation', ref: CT },
  { id: 'CT-PY-13', langs: ['py'], re: /\bnp\.vectorize\(/, note: 'np.vectorize is a Python loop: use array operations or a ufunc', ref: CT },

  // JavaScript / TypeScript
  { id: 'CT-JS-01', langs: ['js'], need: { loop: true }, re: /\b([\w$]+)\.(includes|indexOf|lastIndexOf)\(/, check: (m, a, i) => (a.code[i][m.index - 1] !== '.' && definedAs(a, m[1], LIST_JS)) || new RegExp(`\\b${esc(m[1])}\\s*:\\s*[\\w<>]+\\[\\]`).test(a.full), note: 'array search inside a loop: build a Set or Map once', ref: CT },
  { id: 'CT-JS-01', langs: ['js'], need: { loop: true }, re: /!\s*([A-Za-z_$][\w$]*(?:\.[\w$]+|\[[^\]]+\])+)\.includes\(/, check: addsTo('push'), note: 'duplicates checked against a growing array: keep a Set beside it', ref: CT },
  { id: 'CT-JS-02', langs: ['js'], re: /\.\.\.(?:acc|accumulator)\b|\breduce(?:Right)?\(\s*\(\s*(\w+)[^)]*\)\s*=>.*\.\.\.\1\b/, note: 'spreading the reduce accumulator copies it every step: mutate a local accumulator', ref: CT },
  { id: 'CT-JS-07', langs: ['js'], need: { stmtLoop: true, codeFile: true }, re: /\bawait\s/, check: perItemAwait, note: 'await on each item inside a loop runs the calls one after another: bounded concurrency if they are independent', ref: CT },
  { id: 'CT-JS-09', langs: ['js'], need: { loop: true, codeFile: true }, re: /\bnew\s+RegExp\(/, note: 'regular expression built per iteration: build it once outside the loop', ref: CT },

  // Rust
  { id: 'CT-RS-01', langs: ['rs'], need: { loop: true }, re: /\.contains\(&|\.iter\(\)\.position\(/, note: 'linear search inside a loop: HashSet or HashMap built once', ref: CT },
  { id: 'CT-RS-02', langs: ['rs'], re: /\.remove\(0\)|\.insert\(0,/, note: 'front removal or insert on a Vec: VecDeque', ref: CT },
  { id: 'CT-RS-03', langs: ['rs'], need: { loop: true }, re: /\.chars\(\)\.(nth|count)\(/, note: 'chars() rescanned per iteration: iterate once with char_indices', ref: CT },
  { id: 'CT-RS-07', langs: ['rs'], re: /\bLinkedList\b/, note: 'LinkedList is almost always slower than Vec or VecDeque', ref: CT },
  { id: 'CT-RS-09', langs: ['rs'], need: { loop: true }, re: /\bRegex::new\(/, note: 'regex compiled per iteration: compile once (a static or passed in)', ref: CT },

  // Kotlin and Java
  { id: 'CT-KT-01', langs: ['kt'], need: { loop: true }, re: /\b(\w+)\.(contains|indexOf)\(/, check: (m, a) => definedAs(a, m[1], LIST_KT), note: 'list search inside a loop: toHashSet() or associateBy once', ref: CT },
  { id: 'CT-KT-02', langs: ['kt'], need: { loop: true }, re: /\b(\w+)\s*=\s*\1\s*\+\s/, check: (m, a) => new RegExp(`\\bvar\\s+${esc(m[1])}\\b[^\\n]*(List|listOf)`).test(a.full), note: 'read-only list copied on every +: buildList or a MutableList', ref: CT },
  { id: 'CT-KT-03', langs: ['kt'], re: /\.removeAt\(0\)/, note: 'removeAt(0) shifts the whole list: ArrayDeque', ref: CT },

  // C and C++
  { id: 'CT-C-01', langs: ['c', 'cpp'], re: /\bfor\s*\([^;]*;[^;]*<\s*strlen\(/, note: 'strlen in the loop condition rescans the string: hoist the length', ref: CT },
  { id: 'CT-C-02', langs: ['c', 'cpp'], need: { loop: true }, re: /\bstrcat\(/, note: 'strcat rescans from the start each time: keep an end pointer', ref: CT },
  { id: 'CT-C-03', langs: ['c', 'cpp'], need: { loop: true }, re: /\brealloc\([^,]+,[^)]*\+\s*1\s*\)/, note: 'realloc by one element per step: grow capacity geometrically', ref: CT },
  { id: 'CT-CPP-01', langs: ['cpp'], need: { loop: true }, re: /\bstd::endl\b/, note: 'std::endl flushes every line: use "\\n"', ref: CT },
  { id: 'CT-CPP-02', langs: ['cpp'], need: { loop: true }, re: /\bstd::regex\s+\w+\s*[({]|\bstd::regex\(/, note: 'std::regex constructed per iteration: construct once', ref: CT },

  // Async code: blocking calls on the event loop
  { id: 'AC-01', langs: ['py'], need: { async: true }, re: /\brequests\.(get|post|put|patch|delete|head|request)\(|\burllib\.request\.|\btime\.sleep\(|\bsubprocess\.(run|call|check_call|check_output)\(|(?:^|[^\w.])open\(|\bsqlite3\.connect\(|\bpsycopg2\.connect\(|\bpd\.read_\w+\(/, note: 'blocking call inside async def stalls every task: async client, or asyncio.to_thread', ref: AC },
  { id: 'AC-01', langs: ['js'], need: { async: true, codeFile: true }, re: /\b(readFileSync|writeFileSync|execSync|execFileSync|spawnSync|pbkdf2Sync|scryptSync|readdirSync)\(/, note: 'synchronous call inside an async function blocks the event loop: the promise version', ref: AC },
  { id: 'AC-02', langs: ['py'], re: /^\s*(?:asyncio\.)?(?:create_task|ensure_future)\(/, note: 'task created and not kept: hold a reference or use a TaskGroup', ref: AC },
  { id: 'AC-03', langs: ['js'], re: /\.forEach\(\s*async\b/, note: 'forEach(async ...) neither waits nor catches: for...of with await, or Promise.all with a cap', ref: AC },
  { id: 'AC-04', langs: ['rs'], re: /^\s*(?:tokio::)?(?:task::)?spawn\(/, note: 'spawned task handle dropped: keep it in a JoinSet so panics and shutdown are handled', ref: AC },
  { id: 'AC-05', langs: ['kt'], re: /\bGlobalScope\.(launch|async)\b|\blaunch\(\s*Job\(\)\s*\)/, note: 'coroutine detached from its scope: launch from the owning scope', ref: AC },
  { id: 'AC-07', langs: ['py'], need: { async: true }, re: /\basyncio\.run\(|\.run_until_complete\(/, note: 'starting an event loop inside a coroutine: await the coroutine instead', ref: AC },
  { id: 'AC-07', langs: ['kt'], need: { fn: true }, re: /\brunBlocking\b/, check: (_m, a, i) => !a.isTest && !/fun\s+main\b/.test(a.code.slice(Math.max(0, i - 3), i + 1).join(' ')), note: 'runBlocking outside main or tests blocks the thread: make the caller suspend', ref: AC },
  { id: 'AC-08', langs: ['py'], need: { async: true }, re: /^\s*except\s*(?::|BaseException\b|\(?\s*(?:asyncio\.)?CancelledError\b)/, check: (_m, a, i) => !/\braise\b/.test(a.code.slice(i, i + 4).join(' ')), note: 'cancellation caught and not re-raised: timeouts and task groups stop working', ref: AC },
  { id: 'CM-01', langs: ['py'], re: /\basyncio\.gather\(\s*\*\s*[([].*\bfor\b/, note: 'one task per item with no cap: Semaphore or a bounded worker pool', ref: CM },
  { id: 'CM-01', langs: ['js'], re: /\bPromise\.(all|allSettled)\(\s*[\w$.]+\.map\(.*\b(fetch|axios|invoke|request|query|from|upload|send)\w*\(/, check: (_m, a) => !/\b(pLimit|p-limit|limit\(|semaphore|Semaphore|pMap|p-map|concurrency)\b/.test(a.full), note: 'one request per item with no cap: limit concurrency (a small semaphore)', ref: CM },
  { id: 'CM-01', langs: ['kt'], re: /\bChannel\.UNLIMITED\b|Channel<[^>]+>\(\s*UNLIMITED\s*\)/, note: 'unbounded channel: bounded capacity, so a slow consumer slows the producer', ref: CM },

  // Per-language concurrency rules
  { id: 'PL-PY-01', langs: ['py'], re: /\b(?:multiprocessing\.)?(?:Pool|Process)\(|\bProcessPoolExecutor\(/, check: (_m, a, i) => !a.ctx[i].fn && !/__name__\s*==\s*["']__main__["']/.test(a.textFull) && /\bimport\s+multiprocessing|from\s+(?:multiprocessing|concurrent\.futures)\s+import/.test(a.full), note: 'process pool started at module level with no main guard: spawn and forkserver re-import the module', ref: PL },
  { id: 'PL-PY-02', langs: ['py'], re: /\.(map|submit|apply_async|imap\w*|starmap)\(\s*lambda\b/, check: (_m, a) => /ProcessPool|multiprocessing|Pool\(/.test(a.full), note: 'lambda sent to a process pool cannot be pickled: module-level function', ref: PL },
  { id: 'PL-RS-01', langs: ['rs'], need: { async: true }, re: /\blet\s+(?:mut\s+)?\w+\s*=\s*[\w.()]+\.(?:lock|read|write)\(\)\s*(?:\.unwrap\(\)|\.expect\([^)]*\)|\?)\s*;/, check: (_m, a, i) => awaitLaterInBlock(a, i), note: 'std lock guard alive across .await: drop it before awaiting, or an async mutex', ref: PL },
  { id: 'PL-RS-02', langs: ['rs'], need: { async: true }, re: /\bstd::thread::sleep\(|\bthread::sleep\(|\bstd::fs::|\breqwest::blocking::/, note: 'blocking call inside async fn stalls the runtime worker: tokio equivalent or spawn_blocking', ref: PL },
  { id: 'PL-RS-03', langs: ['rs'], re: /\bunbounded_channel\b|\bmpsc::channel\(\)/, note: 'unbounded channel: bounded channel(n) unless there is a stated reason', ref: PL },
  { id: 'PL-KT-01', langs: ['kt'], need: { async: true }, re: /\bThread\.sleep\(/, note: 'Thread.sleep in a coroutine blocks the thread and ignores cancellation: delay()', ref: PL },
  { id: 'PL-KT-02', langs: ['kt'], need: { async: true }, re: /\bcatch\s*\(\s*\w+\s*:\s*(?:Exception|Throwable)\s*\)|\brunCatching\s*\{/, note: 'catching everything in suspend code swallows cancellation: rethrow CancellationException', ref: PL },

  // Memory
  { id: 'MG-PY-01', langs: ['py'], re: /^\s*@(?:functools\.)?(?:lru_cache|cache)\b/, check: (_m, a, i) => /def\s+\w+\s*\(\s*self\b/.test(a.code.slice(i + 1, i + 4).join(' ')), note: 'lru_cache on a method keeps every instance alive: module-level function with explicit keys', ref: MG },
  { id: 'MG-PY-02', langs: ['py'], re: /^\s*@(?:functools\.)?(?:cache\b|lru_cache\(\s*maxsize\s*=\s*None)/, check: (_m, a, i) => !/def\s+\w+\s*\(\s*self\b/.test(a.code.slice(i + 1, i + 4).join(' ')), note: 'unbounded cache: set maxsize unless the key space is small and fixed', ref: MG },
  { id: 'MG-CACHE-01', langs: ['py', 'js'], need: { codeFile: true }, re: /(?:^|[\s.#])(\w*(?:cache|memo)\w*)\s*(?::[^=]+)?=\s*(?:new Map(?:<[^()]*>)?\(\s*\)|\{\s*\}|dict\(\s*\))\s*;?\s*$/i, check: unboundedCache, note: 'cache with no maximum size: cap the entries and evict the oldest (an expiry alone is not a bound)', ref: MG },

  // Round trips, clients and queries
  { id: 'PT-01', langs: ['py', 'js', 'kt'], need: { loop: true, codeFile: true }, re: /\b(?:requests|httpx|axios)\.(?:get|post|put|patch|delete)\(|(?:^|[^\w.])fetch\(/, check: (_m, a, i) => !/\b(page|cursor|offset|next|retry|attempt)\w*\b/i.test(a.code.slice(Math.max(0, i - 6), i + 1).join(' ')), note: 'network call per item: batch endpoint, or bounded concurrency', ref: PT },
  { id: 'PT-02', langs: ['py'], need: { fn: true }, re: /\b(?:httpx\.(?:Async)?Client|aiohttp\.ClientSession|requests\.Session|boto3\.client|boto3\.resource)\(/, check: (_m, a, i) => !/^\s*(?:async\s+)?with\b/.test(a.code[i]) || a.ctx[i].loop, note: 'client created per call: create it once and reuse its connection pool', ref: PT },
  { id: 'PT-02', langs: ['js'], need: { fn: true }, re: /\bnew\s+(?:PrismaClient|Pool|Redis|OpenAI|Anthropic|S3Client|MongoClient|Client)\(/, note: 'client created per call: create it once at module level and reuse it', ref: PT },
  { id: 'IQ-01', langs: ['py', 'js', 'kt', 'rs'], need: { loop: true }, re: /\b(?:cursor|cur|conn|connection|db|session|tx)\.(?:execute|executemany|query|fetchone|fetchall|fetchrow|fetchval|scalars?)\(|\.objects\.(?:get|filter)\(|\bawait\s+[\w.]+\.(?:findUnique|findFirst|findMany)\(|\.from\(\s*["'`]/, note: 'query per item (N+1): one query with IN, a join, or eager loading', ref: IQ },
  { id: 'PT-03', langs: ['py', 'js', 'kt', 'rs'], need: { loop: true }, src: 'text', re: /\b(?:execute|query|run|exec)\w*\(\s*(?:f|r)?["'`]\s*INSERT\s+INTO\b|\.objects\.create\(|\.save\(\)|\.(?:insert|create)\(\s*\{\s*data\b/i, note: 'one write per row: multi-row insert or bulk API', ref: PT },

  // Dates: `${date}T${time}:00` with neither Z nor an offset. A literal hour (T12:00:00) is the usual date-only idiom.
  { id: 'DM-TIME-01', langs: ['js'], need: { codeFile: true }, src: 'text', re: /`[^`]*\$\{[^}]+\}T\$\{[^}]+\}(?::(?:\$\{[^}]+\}|\d\d))*`/, note: 'date and time joined without a zone: the reader picks its own, so convert with the place\'s zone', ref: DM },

  // Errors
  { id: 'EH-01', langs: ['py'], re: /^\s*except(?:\s+(?:Exception|BaseException))?\s*(?:as\s+\w+)?\s*:/, check: (_m, a, i) => /:\s*(?:pass|return None|continue)\s*$/.test(a.code[i]) || /^\s*(?:pass|return None|continue)\s*$/.test(a.code[i + 1] || ''), note: 'broad except that discards the error: catch the expected type, then handle or re-raise', ref: EH },

  { id: 'EH-02', langs: ['js'], need: { stmtLoop: true, codeFile: true }, re: /\bcatch\s*(?:\([^)]*\))?\s*\{/, check: hidesOutage, note: 'a dead service is recorded like one bad item: skip only errors the item caused, let the rest stop the run', ref: EH },
  { id: 'EH-02', langs: ['py'], need: { stmtLoop: true, codeFile: true }, re: /^\s*except(?:\s+(?:Exception|BaseException))?\s*(?:as\s+\w+)?\s*:/, check: hidesOutage, note: 'a dead service is recorded like one bad item: skip only errors the item caused, let the rest stop the run', ref: EH },

  // Tests
  { id: 'TS-01', langs: ['py', 'js', 'kt', 'rs'], need: { testFile: true }, re: /\.toBeTruthy\(\)|\bassert\s+len\([^)]*\)\s*>\s*0\s*$|\bassertTrue\([^)]*==|expect\([^)]*\.length\)\.toBeGreaterThan\(0\)/, note: 'assertion that cannot catch a wrong value: assert the exact expected value', ref: TS },
  { id: 'TS-02', langs: ['py', 'js', 'kt', 'rs'], need: { testFile: true }, re: /\b(?:it|test|describe)\.(?:skip|only|todo)\(\s*(?:["'`]|\))|\b(?:it|test|describe)\.only\(|\b(?:xit|fit|xdescribe|fdescribe)\(|@pytest\.mark\.(?:skip|xfail)\b(?!if)|#\[ignore\]|@(?:Ignore|Disabled)\b|\bunittest\.skip\b(?!If|Unless)/, note: 'test skipped or focused: fix it, or quarantine with an owner and issue', ref: TS },
  { id: 'TS-03', langs: ['js', 'kt'], need: { testFile: true }, re: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/, note: 'error swallowed in a test: assert the documented error', ref: TS },
  { id: 'TS-03', langs: ['py'], need: { testFile: true }, re: /^\s*except\b[^:]*:\s*(?:pass)?\s*$/, check: (_m, a, i) => /\bpass\b/.test(a.code[i]) || /^\s*pass\s*$/.test(a.code[i + 1] || ''), note: 'error swallowed in a test: pytest.raises with the documented error', ref: TS },
  { id: 'TS-04', langs: ['py', 'js', 'kt'], need: { testFile: true }, re: /(?:==|\btoBe\(|\btoEqual\(|assertEquals\()\s*-?(\d+\.\d+)\b/, check: (m, a, i) => !Number.isInteger(parseFloat(m[1]) * 1024) && !/approx|toBeCloseTo|isclose|assertAlmostEqual|delta|tolerance|round\(/.test(a.code[i]) && computed(a.code[i].slice(0, m.index)), note: 'exact comparison with a decimal that binary floats cannot represent: tolerance (pytest.approx, toBeCloseTo)', ref: TS },
  { id: 'TS-05', langs: ['py', 'js', 'kt'], need: { testFile: true }, re: /(?:\bassert\b|expect\(|assertEquals\().*(?:\b(?:datetime|date)\.(?:now|today|utcnow)\(\)|\bDate\.now\(\)|new\s+Date\(\s*\)|\bLocalDate\.now\(\))/, note: 'real clock inside an assertion: inject the clock or pin the time', ref: TS },
  { id: 'TS-06', langs: ['py', 'js', 'kt'], need: { codeFile: true }, src: 'text', re: /\bif\b[^\n]*(?:\bTESTING\b|\bIS_TEST\b|NODE_ENV\s*===?\s*["']test["']|ENV\w*\s*==\s*["']test["'])/, note: 'product code branching on the test environment: inject the behaviour instead', ref: TS },
  { id: 'TS-07', langs: ['py', 'js', 'kt'], need: { test: true, cond: true, noLoop: true }, re: /^\s*assert\b|\bexpect\(|\bassert\w*\(/, note: 'assertion inside a branch hides which case ran: one test per case, or parametrise', ref: TS },
  { id: 'TS-08', langs: ['py', 'js'], need: { testFile: true }, re: /(?<!\.not)\.toHaveBeenCalled\(\s*\)|\.assert_called(?:_once)?\(\s*\)/, note: 'call checked without its arguments: name them, or assert the result', ref: TS },
  { id: 'TS-09', langs: ['py', 'js'], need: { testFile: true }, re: /\bpytest\.raises\(\s*(?:Exception|BaseException)\s*\)|(?<!\.not)\.toThrow(?:Error)?\(\s*\)/, note: 'any error passes, a typo included: name the error or its message', ref: TS },
  { id: 'JT-01', langs: ['js'], need: { testFile: true }, check: playwright, re: /\bexpect\(\s*await\s+[^;]*\.(?:count|isVisible|isHidden|isEnabled|isChecked|textContent|innerText|inputValue)\(\s*\)\s*\)/, note: 'reads the page once without waiting: await expect(locator).toHaveCount/toBeVisible/toHaveText', ref: JT },
  { id: 'JT-02', langs: ['js'], need: { testFile: true }, check: playwright, re: /^\s*expect(?:\.soft)?\(.*\)(?:\.not)?\.to(?:BeVisible|BeHidden|BeEnabled|BeDisabled|BeChecked|HaveText|ContainText|HaveCount|HaveValue|HaveURL|HaveTitle)\(/, note: 'page assertion without await: the test ends before it is decided', ref: JT },
  { id: 'JT-03', langs: ['js'], need: { testFile: true }, check: playwright, re: /\.(?:click|fill|check|press|waitFor|waitForResponse|waitForURL|waitForSelector|isVisible)\([^;]*\)\s*\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(?:\{\s*\}|null|undefined|false)\s*\)/, note: 'a failed step is swallowed: remove the catch, or decide the branch from the test data', ref: JT },
  { id: 'JT-04', langs: ['js'], need: { testFile: true }, check: playwright, re: /\.(?:click|check|uncheck|fill|tap|hover|dragTo|selectOption)\([^;]*\bforce:\s*true/, note: 'force presses what a person cannot: find what covers the element', ref: JT },
  { id: 'IT-01', langs: ['py'], need: { testFile: true }, re: /\b(?:Magic|Async)?Mock\(\s*\)/, note: 'bare Mock accepts any call: create_autospec or Mock(spec=...)', ref: IT },
  { id: 'HS-01', langs: ['py', 'js', 'kt', 'rs'], need: { testFile: true }, re: /\btime\.sleep\(|\bwaitForTimeout\(|\bThread\.sleep\(|\bsetTimeout\(\s*[\w$]+\s*,\s*\d{3,}|\bstd::thread::sleep\(/, note: 'fixed sleep in a test: wait for the condition, or control the clock', ref: HS },
  { id: 'HS-02', langs: ['py', 'js', 'kt', 'rs'], need: { testFile: true }, src: 'text', re: /\b(?:fetch|axios\.\w+|requests\.\w+|httpx\.\w+|page\.goto|http\.get|got|urlopen|reqwest::get)\(\s*["'`]https?:\/\/(?!localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|example\.(?:com|org|net)|[\w.-]*\.(?:test|example|invalid|localhost)\b)[\w.-]+/, note: 'test calls a real host: local stack, fake or recorded response', ref: HS },
  // Security. Reason: these are kept to forms that are wrong in nearly every program; judgement calls stay in the skill.
  { id: 'ST-01', langs: ['py', 'js'], need: { codeFile: true }, src: 'text', re: /\.(?:execute|executemany|query|raw|prepare|exec|all|get|run|\$queryRawUnsafe|\$executeRawUnsafe)\(\s*(?:f["']{1,3}[^"']*\b(?:select|insert|update|delete)\b[^;]*\{|`[^`]*\b(?:select|insert|update|delete)\b[^`]*\$\{|["'][^"']*\b(?:select|insert|update|delete)\b[^"']*["']\s*(?:\+|%\s*[\w(]|\.format\())/i, check: sqlValues, note: 'SQL put together from values: bind them as parameters; pick names of tables and columns from a fixed list', ref: ST },
  { id: 'ST-02', langs: ['py', 'js'], need: { codeFile: true }, src: 'text', re: /\bshell\s*=\s*True\b|\bos\.(?:system|popen)\(|\bexec(?:Sync)?\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+)/, check: (m, a, i) => !/\.exec\(/.test(a.text[i]) || /child_process|cp\.exec/.test(a.text[i]), note: 'a shell parses this text: pass the program and a list of arguments, without a shell', ref: ST },
  { id: 'ST-03', langs: ['js'], need: { codeFile: true }, src: 'text', re: /\bdangerouslySetInnerHTML\b|\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\.insertAdjacentHTML\(|\bdocument\.write\(/, check: (_m, a, i) => !/(?:innerHTML|outerHTML)\s*=\s*(?:''|""|``)|purify|saniti[sz]e|escape(?:Html|HTML)?\(/i.test(a.text[i]) && !/HTML\s*=\s*[A-Z][A-Z0-9_]+\s*;?\s*$/.test(a.text[i]), note: 'text becomes markup: textContent or framework rendering; if it has to be HTML, sanitise it here', ref: ST },
  { id: 'ST-04', langs: ['py', 'js'], need: { codeFile: true }, re: /\bpickle\.loads?\(|\bmarshal\.loads?\(|\byaml\.(?:load|unsafe_load|full_load)\(|(?<![\w.])eval\(|\bnew Function\(/, check: (_m, a, i) => !/SafeLoader|loads\(\s*pickle\.dumps/.test(a.code[i]), note: 'data can run as code here: JSON, yaml.safe_load, or a lookup table', ref: ST },
  { id: 'ST-05', langs: ['py', 'js', 'rs'], need: { codeFile: true }, re: /\bverify\s*=\s*False\b|\brejectUnauthorized\s*:\s*false\b|\bdanger_accept_invalid_certs\(\s*true\s*\)|\b_create_unverified_context\b|\bcheck_hostname\s*=\s*False\b/, note: 'certificate check switched off: anyone on the path can read and change this. Trust the missing CA instead', ref: ST },
  { id: 'ST-06', langs: ['py', 'js', 'kt'], need: { codeFile: true }, re: /\b\w*(?:token|secret|passw(?:or)?d|otp|nonce|sessionId|session_id|invite|resetCode|reset_code|apiKey|api_key)\w*\s*(?::\s*\w+\s*)?=(?!=).*(?:\bMath\.random\(|\brandom\.(?:random|randint|choices?|randrange|getrandbits|sample)\(|\bRandom\(\)|\bRandom\.next)/i, note: 'guessable random value used as a secret: crypto.randomBytes/randomUUID, secrets.token_urlsafe, SecureRandom', ref: ST },
  { id: 'ST-07', langs: ['py', 'js'], need: { codeFile: true }, src: 'text', re: /(?:\bhashlib\.(?:md5|sha1|sha256|sha512)\(|\bcreateHash\().*\bpass(?:word|wd|phrase)\w*/i, note: 'fast hash on a password: Argon2id, scrypt or bcrypt with a salt per password', ref: ST },
  { id: 'ST-08', langs: ['py', 'js'], need: { codeFile: true }, re: /\b(?!typeof)\w*(?:signature|hmac)\w*(?:\(\))?\s*(?:===?|!==?)\s*(?!null\b|undefined\b|None\b|typeof\b|true\b|false\b)[A-Za-z_]\w*/i, note: 'a signature compared with == leaks how much matched: timingSafeEqual or hmac.compare_digest', ref: ST },
  { id: 'ST-09', langs: ['py', 'js'], need: { codeFile: true }, src: 'text', re: /["']verify_signature["']\s*:\s*False|\balgorithms?\s*[:=]\s*\[?\s*["']none["']|\bjwt\.decode\(\s*[\w.]+\s*\)/i, note: 'this reads a token without checking who signed it: verify with a pinned algorithm and key', ref: ST },
  { id: 'ST-10', langs: ['py', 'js'], need: { codeFile: true }, src: 'text', re: /\ballow_origins\s*=\s*\[\s*["']\*["']|\borigin\s*:\s*true\b|Access-Control-Allow-Origin["']\s*[,:\]].*(?:req|request)\.(?:headers|header|get)\b/i, check: (m, a) => /credentials["']?\s*[,:=]\s*["']?true/i.test(a.textFull), note: 'every site may call this with the signed-in user\'s cookies: list the allowed origins', ref: ST },
  { id: 'ST-11', langs: ['js', 'py'], need: { codeFile: true }, re: /\b\w*(?:attempt|fail|hits|limit|bucket|throttl|strike|lockout)\w*\.(?:delete\(\s*(?:[\w.#]+\.keys\(\)\.next\(\)\.value|oldest\w*|first\w*)|popitem\(\s*last\s*=\s*False|pop\(\s*next\(\s*iter\()/i, note: 'a full limiter that drops its oldest counter can be reset by flooding it with new keys: count in a fixed array of cells picked by a keyed hash, which never fills up', ref: ST },
  { id: 'ST-12', langs: ['py', 'js'], need: { codeFile: true }, re: /\b(?:path\.(?:join|resolve)|os\.path\.join|sendFile|send_file|readFile(?:Sync)?|createReadStream|open|fetch|axios\.get|requests\.get|httpx\.get|redirect)\([^;]*\b(?:req|request|ctx)\.(?:params|query|body|args|form|GET|POST|query_params)\b/, note: 'a value from the request decides the file, address or redirect: look it up in a list, or resolve it and check that it stays inside', ref: ST },
  { id: 'ST-13', langs: ['js'], need: { codeFile: true }, src: 'text', re: /\b(?:localStorage|sessionStorage)\.setItem\(\s*["'`][^"'`]*(?:token|jwt|session|secret|refresh)/i, note: 'any script on the page can read this: keep the session in an HttpOnly cookie', ref: ST },
  { id: 'ST-14', langs: ['py', 'js'], need: { codeFile: true }, re: /\b(?:console\.\w+|print|log(?:ger|ging)?\.\w+)\([^;]*(?<![\w])(?:\w+\.)?(?:password|passwd|accessToken|access_token|refreshToken|refresh_token|apiKey|api_key|authorization|secretKey|secret_key)\b(?!\s*(?:\)\s*\?|\?|is\b|===?|!==?))/i, note: 'a secret goes into the log: log an id, or that it is present', ref: ST },
  // Latency and memory of calls out and of things that keep running.
  { id: 'PT-04', langs: ['py'], need: { codeFile: true }, re: /\brequests\.(?:get|post|put|patch|delete|head|request)\((?:[^()]|\([^()]*\))*\)/, check: (m) => !/\btimeout\s*=|\*\*/.test(m[0]), note: 'requests has no timeout of its own, so a silent server holds this caller for ever: timeout=(connect, read)', ref: PT },
  { id: 'MG-TIMER-01', langs: ['js'], need: { codeFile: true }, re: /^\s*(?:window\.|globalThis\.)?setInterval\(/, check: (_m, a, i) => !/\)\s*\.unref\(\)/.test(a.full.slice(a.code.slice(0, i).join('\n').length, a.code.slice(0, i + 25).join('\n').length)), note: 'interval started and its handle dropped, so nothing can end it: keep the handle and clear it where its owner ends', ref: MG },
];

// Test helper: is the value compared computed (arithmetic or an aggregate) rather than stored and read back?
// Reason: a float that was stored and read back compares exactly; rounding error comes from computing it.
function computed(left) {
  const side = left.replace(/^.*?(?:\bassert\b|expect\(|assertEquals\()/, '');
  return /[\w)\]]\s*[-+*/]\s*[\w(]|\b(?:sum|mean|average|avg|total|ratio|div|pct|percent)\w*\b/i.test(side);
}

// JavaScript helper: does the awaited call use the variable of the enclosing for...of / for...in loop?
// Reason: an await that does not depend on the item (polling, pagination, a turn of a state machine) is
// usually sequential on purpose.
function perItemAwait(_m, a, i) {
  if (/\bfor\s+await\b/.test(a.code[i])) return false;
  for (let j = i; j >= Math.max(0, i - 15); j--) {
    const m = /\bfor\s*\(\s*(?:const|let|var)\s+(\w+|\{[^}]*\}|\[[^\]]*\])\s+(?:of|in)\b/.exec(a.code[j]);
    if (!m) continue;
    const names = m[1].match(/\w+/g) || [];
    const awaited = a.code[i].slice(a.code[i].search(/\bawait\s/));
    return names.some((n) => new RegExp(`\\b${n}\\b`).test(awaited));
  }
  return false;
}

// Rust helper: does an `.await` follow in the same block before it closes?
function awaitLaterInBlock(a, i) {
  let depth = 0;
  for (let j = i + 1; j < Math.min(a.code.length, i + 40); j++) {
    const line = a.code[j];
    if (/\bdrop\(/.test(line)) return false;
    if (/\.await\b/.test(line) && depth >= 0) return true;
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth < 0) return false;
  }
  return false;
}

// File-level guidance, keyed by the path. Each is shown once per file per session.
export const FILE_TRIGGERS = [
  { id: 'CO-01', re: /(?:^|[\\/])(?:Dockerfile|Containerfile)(?:\.[\w-]+)?$|\.dockerfile$/i, note: 'Dockerfile: order, pinning, secrets, non-root user', ref: 'ci-cd/references/containers.md' },
  { id: 'CO-02', re: /(?:^|[\\/])(?:docker-)?compose(?:\.[\w-]+)*\.ya?ml$/i, note: 'compose file: healthchecks, loopback ports, volumes', ref: 'ci-cd/references/containers.md' },
  { id: 'CH-PY-02', re: /\.(pyx|pxd)$/i, note: 'Cython: annotate, typed memoryviews, noexcept, bounds checks', ref: 'performance/references/compiled-hot-paths.md' },
  { id: 'CH-RS-01', re: /(?:^|[\\/])Cargo\.toml$/, when: /\[profile\./, note: 'Cargo profile: measure each setting, panic=abort trade-off', ref: 'performance/references/compiled-hot-paths.md' },
  { id: 'CH-C-01', re: /(?:^|[\\/])CMakeLists\.txt$|\.cmake$/i, when: /CMAKE_BUILD_TYPE|march|ffast-math|Ofast|CMAKE_C(XX)?_FLAGS/, note: 'build flags: build type, -march=native, fast-math', ref: 'performance/references/compiled-hot-paths.md' },
  { id: 'CH-KT-01', re: /(?:^|[\\/])build\.gradle(?:\.kts)?$/, when: /minifyEnabled|isMinifyEnabled|proguard|externalNativeBuild|ndk/, note: 'Android build: R8 optimisation, Baseline Profile, NDK and 16 KB pages', ref: 'performance/references/compiled-hot-paths.md' },
  { id: 'SE-01', re: /(?:^|[\\/])(?:migrations?|alembic[\\/]versions|prisma[\\/]migrations|db[\\/]migrate)[\\/]/i, note: 'migration: expand, migrate, contract; online-safe operations', ref: 'database-design/references/schema-evolution.md' },
];
