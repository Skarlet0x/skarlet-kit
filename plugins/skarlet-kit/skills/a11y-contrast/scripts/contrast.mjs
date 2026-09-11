#!/usr/bin/env node
/**
 * WCAG contrast ratio calculator.
 *
 * Self-validates against known pairs before reporting anything, because an
 * unvalidated color converter produces confident wrong numbers. White on black
 * must be exactly 21:1 and #767676 on white ~4.54:1.
 *
 *   node contrast.mjs "#767676" "#ffffff"
 *   node contrast.mjs --selftest
 *   node contrast.mjs --file src/index.css
 *   node contrast.mjs "oklch(0.7 0.02 260)" "#0b0f0e" --alpha 0.6
 */

import fs from 'node:fs';

// ---------- color parsing ----------

function srgbFromHex(hex) {
  const h = hex.trim().replace(/^#/, '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
}

function srgbFromRgbFn(str) {
  const m = str.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return m ? [+m[1] / 255, +m[2] / 255, +m[3] / 255] : null;
}

// OKLCH -> linear sRGB -> gamma sRGB (Björn Ottosson's oklab matrices)
function srgbFromOklch(str) {
  const m = str.match(/oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)/i);
  if (!m) return null;
  let L = m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
  const C = parseFloat(m[2]);
  const hDeg = parseFloat(m[3]);
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ ** 3, mm = m_ ** 3, s = s_ ** 3;

  const lin = [
    +4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  // linear -> gamma-encoded sRGB, clamped to gamut
  return lin.map((v) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(v, 0), 1 / 2.4) - 0.055;
    return Math.min(1, Math.max(0, c));
  });
}

// HSL, including the bare "0 0% 3%" triplet that shadcn/Tailwind themes use.
// Those bare values are the common case in real projects and are invisible to
// any parser that only looks for hsl(...).
function srgbFromHsl(str) {
  const s0 = str.trim().replace(/^hsla?\(/i, '').replace(/\)$/, '');
  const m = s0.match(/^\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/);
  if (!m) return null;
  const h = parseFloat(m[1]) / 360;
  const s = parseFloat(m[2]) / 100;
  const l = parseFloat(m[3]) / 100;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)];
}

export function parseColor(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  return srgbFromHex(s) ?? srgbFromRgbFn(s) ?? srgbFromOklch(s) ?? srgbFromHsl(s);
}

// ---------- contrast math ----------

function relativeLuminance([r, g, b]) {
  const lin = [r, g, b].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** Composite a translucent foreground over an opaque background. */
export function composite(fg, bg, alpha) {
  return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
}

export function contrastRatio(fg, bg) {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- self-test ----------

const CASES = [
  { name: 'white on black', fg: '#ffffff', bg: '#000000', expect: 21, tol: 0.01 },
  { name: '#767676 on white', fg: '#767676', bg: '#ffffff', expect: 4.54, tol: 0.02 },
  { name: 'black on white', fg: '#000000', bg: '#ffffff', expect: 21, tol: 0.01 },
  { name: '#949494 on white', fg: '#949494', bg: '#ffffff', expect: 3.03, tol: 0.02 },
  { name: 'hsl triplet white on black', fg: '0 0% 100%', bg: '0 0% 0%', expect: 21, tol: 0.01 },
];

export function selfTest() {
  const results = CASES.map((c) => {
    const got = contrastRatio(parseColor(c.fg), parseColor(c.bg));
    return { ...c, got, ok: Math.abs(got - c.expect) <= c.tol };
  });
  return { pass: results.every((r) => r.ok), results };
}

// ---------- reporting ----------

const THRESHOLDS = { body: 4.5, large: 3.0, nonText: 3.0, aaa: 7.0 };

function verdict(ratio) {
  const marks = [];
  marks.push(`body 4.5:1 ${ratio >= THRESHOLDS.body ? 'PASS' : 'FAIL'}`);
  marks.push(`large/non-text 3:1 ${ratio >= THRESHOLDS.large ? 'PASS' : 'FAIL'}`);
  if (ratio >= THRESHOLDS.aaa) marks.push('AAA 7:1 PASS');
  return marks.join('  ·  ');
}

function extractCssColors(text) {
  const out = [];
  const re = /(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6}|rgba?\([^)]*\)|oklch\([^)]*\)|hsla?\([^)]*\)|[\d.]+\s+[\d.]+%\s+[\d.]+%)/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push({ name: m[1], value: m[2] });
  return out;
}

// ---------- cli ----------

function main(argv) {
  const args = argv.slice(2);

  const st = selfTest();
  if (!st.pass) {
    console.error('SELF-TEST FAILED — the color conversion is wrong, so every other number would be too.\n');
    for (const r of st.results) {
      console.error(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: got ${r.got.toFixed(3)}, expected ${r.expect}`);
    }
    process.exit(2);
  }

  if (args.includes('--selftest')) {
    console.log('Self-test passed. Converter is trustworthy.\n');
    for (const r of st.results) console.log(`  ok   ${r.name}: ${r.got.toFixed(2)}:1`);
    return;
  }

  const fileIdx = args.indexOf('--file');
  if (fileIdx !== -1) {
    const path = args[fileIdx + 1];
    if (!path) { console.error('--file needs a path'); process.exit(1); }
    const text = fs.readFileSync(path, 'utf8');
    const vars = extractCssColors(text);
    if (!vars.length) { console.log(`No color variables found in ${path}`); return; }
    console.log(`Found ${vars.length} color variables in ${path}.`);
    console.log('Pass a background to check against, e.g.:\n');
    for (const v of vars.slice(0, 12)) {
      console.log(`  node contrast.mjs "${v.value}" "<background>"   # ${v.name}`);
    }
    if (vars.length > 12) console.log(`  ... and ${vars.length - 12} more`);
    console.log('\nNote: opacity modifiers (e.g. /60) never appear here — check those at the call site with --alpha.');
    return;
  }

  const positional = args.filter((a) => !a.startsWith('--'));
  const alphaIdx = args.indexOf('--alpha');
  const alpha = alphaIdx !== -1 ? parseFloat(args[alphaIdx + 1]) : 1;

  if (positional.length < 2) {
    console.log('Usage:\n  node contrast.mjs "<foreground>" "<background>" [--alpha 0.6]\n  node contrast.mjs --selftest\n  node contrast.mjs --file <path.css>\n\nAccepts hex, rgb(), and oklch().');
    process.exit(1);
  }

  const bg = parseColor(positional[1]);
  let fg = parseColor(positional[0]);
  if (!fg || !bg) { console.error('Could not parse a color. Use hex, rgb(), or oklch().'); process.exit(1); }
  if (alpha < 1) fg = composite(fg, bg, alpha);

  const ratio = contrastRatio(fg, bg);
  const label = alpha < 1 ? `${positional[0]} at ${alpha} alpha` : positional[0];
  console.log(`\n  ${label}  on  ${positional[1]}`);
  console.log(`  ${ratio.toFixed(2)}:1`);
  console.log(`  ${verdict(ratio)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('contrast.mjs')) {
  main(process.argv);
}
