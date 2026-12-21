// Lightweight per-line context for source code: is this line inside a loop, an async function, a test, a branch?
// No parser dependency: strings and comments are blanked, then Python is read by indentation and the
// brace languages by `{`/`}` with the text before each brace classifying the block.
// Boundary: a heuristic. It is right for ordinary formatting and is used only for advice, never to block.

const EXT = {
  py: 'py', pyi: 'py', pyx: 'py', pxd: 'py',
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
  rs: 'rs',
  kt: 'kt', kts: 'kt', java: 'kt',
  c: 'c', h: 'c',
  cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp',
};

export function languageOf(file) {
  const m = /\.([A-Za-z0-9]+)$/.exec(file || '');
  return m ? EXT[m[1].toLowerCase()] ?? null : null;
}

// Returns { code, text }: arrays of lines. `code` has string contents blanked and comments removed;
// `text` keeps strings (URLs, SQL) and drops comments. Both keep the line count of the input.
export function strip(source, lang) {
  return lang === 'py' ? stripPython(source) : stripBraces(source, lang);
}

function stripPython(src) {
  let code = '';
  let text = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const triple = src.startsWith(ch.repeat(3), i);
      const quote = triple ? ch.repeat(3) : ch;
      code += quote;
      text += quote;
      i += quote.length;
      while (i < n) {
        if (src[i] === '\\') {
          code += '  ';
          text += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (src.startsWith(quote, i)) break;
        if (!triple && src[i] === '\n') break;
        code += src[i] === '\n' ? '\n' : ' ';
        text += src[i];
        i++;
      }
      if (src.startsWith(quote, i)) {
        code += quote;
        text += quote;
        i += quote.length;
      }
      continue;
    }
    code += ch;
    text += ch;
    i++;
  }
  return { code: code.split('\n'), text: text.split('\n') };
}

function stripBraces(src, lang) {
  let code = '';
  let text = '';
  let i = 0;
  const n = src.length;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < n) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      const nl = blank(src.slice(i, stop)).replace(/ /g, '');
      code += nl;
      text += nl;
      i = stop;
      continue;
    }
    if (ch === "'" && lang === 'rs') {
      // Reason: in Rust `'a` is usually a lifetime; only `'x'` or `'\n'` is a char literal.
      const m = /^'(\\.[^']{0,8}|[^\\'\n])'/.exec(src.slice(i, i + 12));
      if (m) {
        code += "'" + blank(m[0].slice(1, -1)) + "'";
        text += m[0];
        i += m[0].length;
        continue;
      }
      code += ch;
      text += ch;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || (ch === '`' && lang === 'js')) {
      const triple = lang === 'kt' && src.startsWith('"""', i);
      const quote = triple ? '"""' : ch;
      const multiline = triple || ch === '`';
      code += quote;
      text += quote;
      i += quote.length;
      while (i < n) {
        if (src[i] === '\\' && !triple) {
          code += '  ';
          text += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (src.startsWith(quote, i)) break;
        if (!multiline && src[i] === '\n') break;
        code += src[i] === '\n' ? '\n' : ' ';
        text += src[i];
        i++;
      }
      if (src.startsWith(quote, i)) {
        code += quote;
        text += quote;
        i += quote.length;
      }
      continue;
    }
    code += ch;
    text += ch;
    i++;
  }
  return { code: code.split('\n'), text: text.split('\n') };
}

// A context: loop (runs per iteration of an enclosing loop in the same function), async (the nearest
// function is async), fn (inside any function), test (inside a test function), cond (inside a branch
// of the current function), stmtLoop (the innermost loop is a for/while statement, not a callback).
function derive(stack) {
  const ctx = { loop: false, stmtLoop: false, async: false, fn: false, test: false, cond: false };
  for (let j = stack.length - 1; j >= 0; j--) {
    const node = stack[j];
    if (node.loop && !ctx.loop) {
      ctx.loop = true;
      ctx.stmtLoop = !node.fn;
    }
    if (node.cond) ctx.cond = true;
    if (node.fn) break;
  }
  for (let j = stack.length - 1; j >= 0; j--) {
    if (stack[j].fn) {
      ctx.fn = true;
      ctx.async = !!stack[j].async;
      break;
    }
  }
  ctx.test = stack.some((node) => node.test);
  return ctx;
}

function union(a, b) {
  const out = {};
  for (const k of Object.keys(a)) out[k] = a[k] || b[k];
  return out;
}

export function contexts(codeLines, lang) {
  return lang === 'py' ? pythonContexts(codeLines) : braceContexts(codeLines, lang);
}

function pythonHeader(line) {
  const t = line.trim();
  if (/^async\s+def\s/.test(t)) return { fn: true, async: true, test: /^async\s+def\s+test/.test(t) };
  if (/^def\s/.test(t)) return { fn: true, test: /^def\s+test/.test(t) };
  if (/^class\s+Test/.test(t)) return { test: true };
  if (/^(async\s+)?for\s/.test(t) || /^while\b/.test(t)) return { loop: true };
  if (/^(if|elif|else|match|case)\b/.test(t)) return { cond: true };
  return {};
}

function pythonContexts(lines) {
  const out = [];
  const stack = [];
  let depth = 0;
  let open = null;
  for (const line of lines) {
    const t = line.trim();
    const continuation = depth > 0;
    if (t && !continuation) {
      const indent = line.length - line.trimStart().length;
      while (stack.length && indent <= stack[stack.length - 1].indent) stack.pop();
      open = { indent, header: t };
    }
    let ctx = derive(stack);
    // Reason: `for x in xs: body` on one line, and comprehensions, run per item on this very line.
    if (/^(async\s+)?for\s.+:\s*\S/.test(t) || /[[({][^\])}]*\bfor\s+[\w\s,()*]+\s+in\s/.test(line)) {
      ctx = { ...ctx, loop: true, stmtLoop: true, inline: true };
    }
    out.push(ctx);
    for (const ch of line) {
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    }
    if (depth === 0 && open && /:\s*$/.test(line)) {
      const kind = pythonHeader(open.header);
      stack.push({ indent: open.indent, ...kind });
      open = null;
    } else if (depth === 0) {
      open = null;
    }
  }
  return out;
}

const LOOP_CALLBACK = /\.(forEach|map|flatMap|filter|reduce|reduceRight|some|every|find|findIndex|findLast|sort|toSorted|for_each|filter_map|flat_map|fold|try_for_each|forEachIndexed|mapIndexed|mapNotNull|onEach|associate\w*|groupBy|sumOf|count|any|all|none|first|firstOrNull|retain)\s*\(?\s*(?:async\s*)?(?:move\s*)?(?:\([^()]*\)|\|[^|]*\||[\w$]+)?\s*(?:=>|->)?\s*(?:function\s*[\w$]*\s*\([^()]*\))?\s*$/;

function braceHeader(raw, lang) {
  const head = raw.slice(-300).replace(/\s+/g, ' ').trim();
  // Invariant: the caller resets the header at braces and at semicolons outside parentheses.
  const last = head;
  const node = {};
  if (/(?:^|[^\w$.])(for|while)\s*\((?:[^()]|\([^()]*\))*\)\s*$/.test(last) || /(?:^|\s)do\s*$/.test(last)) node.loop = true;
  if (lang === 'rs' && (/(?:^|\s)(for\s+.+\s+in\s+.+|while\s+.+|loop)\s*$/.test(last))) node.loop = true;
  if (LOOP_CALLBACK.test(last) || /\brepeat\s*\([^)]*\)\s*$/.test(last)) {
    node.loop = true;
    node.fn = true;
  }
  if (/\b(if|else|switch|when|match)\b[^{]*$/.test(last) && !node.loop) node.cond = true;

  if (lang === 'js') {
    if (/\bfunction\b[^{]*$/.test(last) || /=>\s*$/.test(last)) node.fn = true;
    if (/^(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*\*?\s*[\w$]+\s*\([^()]*\)\s*(?::\s*[^{]+)?$/.test(last) &&
        !/^(if|for|while|switch|catch|with|return|else)\b/.test(last)) node.fn = true;
    if (node.fn && /\basync\b/.test(last)) node.async = true;
    if (/(?:^|[^\w$.])(it|test)(?:\.\w+)*\s*\(.+(=>|function\s*\([^()]*\))\s*$/.test(last)) {
      node.fn = true;
      node.test = true;
    }
  } else if (lang === 'rs') {
    if (/\bfn\s+\w+/.test(last) || /\|[^|]*\|\s*$/.test(last)) node.fn = true;
    if (/\basync\s+fn\b/.test(last) || /\basync\s*(move\s*)?$/.test(last)) {
      node.fn = true;
      node.async = true;
    }
    if (/#\[(?:\w+::)?test\b[^\]]*\]/.test(head.slice(head.lastIndexOf('}') + 1)) && /\bfn\s+\w+/.test(last)) node.test = true;
  } else if (lang === 'kt') {
    if (/\bfun\b[^{]*$/.test(last)) node.fn = true;
    if (/\bsuspend\s+fun\b/.test(last)) {
      node.fn = true;
      node.async = true;
    }
    if (/\b(launch|async|runBlocking|withContext|coroutineScope|supervisorScope|flow|channelFlow|runTest)\b\s*(\([^{}]*\))?\s*$/.test(last)) {
      node.fn = true;
      node.async = true;
    }
    if (/@Test\b/.test(head.slice(head.lastIndexOf('}') + 1)) && /\b(fun|void)\b/.test(last)) node.test = true;
    if (/\b(public|private|protected|static|void|final)\b[^=]*\)\s*(throws [\w, .]+)?$/.test(last)) node.fn = true;
  } else {
    // C and C++: a function body follows `name(args)` with optional qualifiers; a lambda follows `](args)`.
    if (/[\w>:~]\s*\([^()]*\)\s*(?:const|noexcept|override|final|mutable|->\s*[\w:<>*& ]+|\s)*$/.test(last) &&
        !/^(if|for|while|switch|catch|return|else|do)\b/.test(last) && !/\b(if|for|while|switch)\s*\(/.test(last)) node.fn = true;
  }
  return node;
}

function braceContexts(lines, lang) {
  const out = [];
  const stack = [];
  let header = '';
  let parens = 0;
  for (const line of lines) {
    let ctx = derive(stack);
    for (const ch of line) {
      if (ch === '(') parens++;
      else if (ch === ')') parens = Math.max(0, parens - 1);
      if (ch === '{') {
        stack.push(braceHeader(header, lang));
        ctx = union(ctx, derive(stack));
        header = '';
      } else if (ch === '}') {
        stack.pop();
        header = '';
      } else if (ch === ';' && parens === 0) {
        header = '';
      } else {
        header += ch;
      }
    }
    header += '\n';
    if (header.length > 600) header = header.slice(-300);
    out.push(ctx);
  }
  return out;
}

// Returns the 0-based line ranges [start, end] that a change touches. Null means "the whole file".
export function changedRanges(content, input) {
  if (typeof input?.content === 'string') return null;
  const pieces = [];
  if (typeof input?.new_string === 'string') pieces.push(input.new_string);
  if (Array.isArray(input?.edits)) for (const e of input.edits) if (typeof e?.new_string === 'string') pieces.push(e.new_string);
  const ranges = [];
  for (const piece of pieces) {
    if (!piece.trim()) continue;
    let from = 0;
    for (let k = 0; k < 20; k++) {
      const at = content.indexOf(piece, from);
      if (at < 0) break;
      const start = content.slice(0, at).split('\n').length - 1;
      ranges.push([start, start + piece.split('\n').length - 1]);
      from = at + piece.length;
      if (!input.replace_all) break;
    }
  }
  return ranges;
}
