// Compacts traced shipwright's draughts into public/data/ship-plans.json (fetched at port entry, see src/ui/port/shipPlans.js).
// Lossless: absolute integer coordinates become relative commands with minimal separators; every path is parsed back and
// its absolute points compared with the source (the script fails on any difference).
//   node tools/compact-ship-plans.mjs <source>
// <source>: a JSON file or an ES module exporting SHIP_PLANS, { type: [width, height, path data] } (the tracer's output).
// Then paste the printed SHIP_PLAN_SIZE line into src/ui/port/shipPlans.js if a size changed.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const src = process.argv[2];
if (!src) { console.error('usage: node tools/compact-ship-plans.mjs <source.json|source.js>'); process.exit(1); }
const SRC = src.endsWith('.json') ? JSON.parse(fs.readFileSync(src, 'utf8')) : (await import(pathToFileURL(path.resolve(src)).href)).SHIP_PLANS;

const ARGN = { M: 2, L: 2, C: 6, S: 4, Q: 4, T: 2, H: 1, V: 1, Z: 0 };
const parse = (d) => { const out = [], re = /([MLCSQTHVZmlcsqthvz])|(-?\d*\.?\d+)/g; let m, c = null, a = [];
  while ((m = re.exec(d))) { if (m[1]) { if (c) out.push([c, a]); c = m[1]; a = []; } else a.push(+m[2]); }
  if (c) out.push([c, a]); return out; };
// absolute segments, implicit repeats split (repeats after M are L)
const toAbs = (segs) => { const r = []; let x = 0, y = 0, sx = 0, sy = 0;
  for (const [c, a] of segs) { const C = c.toUpperCase(), rel = c !== C, n = ARGN[C];
    if (!n) { r.push(['Z']); x = sx; y = sy; continue; }
    for (let i = 0; i < a.length; i += n) { const g = a.slice(i, i + n), k = C === 'M' && i ? 'L' : C; let v;
      if (k === 'H') { v = [rel ? x + g[0] : g[0]]; x = v[0]; } else if (k === 'V') { v = [rel ? y + g[0] : g[0]]; y = v[0]; }
      else { v = g.map((q, j) => (rel ? q + (j % 2 ? y : x) : q)); x = v[n - 2]; y = v[n - 1]; }
      if (k === 'M') { sx = x; sy = y; }
      r.push([k, v]); } }
  return r; };
const toRel = (segs) => { let s = '', x = 0, y = 0, sx = 0, sy = 0, prev = '';
  for (const [k, a] of segs) {
    if (k === 'Z') { s += 'z'; x = sx; y = sy; prev = 'z'; continue; }
    const c = k.toLowerCase(), nums = k === 'H' ? [a[0] - x] : k === 'V' ? [a[0] - y] : a.map((q, j) => q - (j % 2 ? y : x));
    const rep = prev === c || (prev === 'm' && c === 'l');
    if (!rep) s += c;
    nums.forEach((q, j) => { s += q < 0 ? '-' + -q : (j === 0 && !rep ? '' : ' ') + q; });
    if (k === 'H') x = a[0]; else if (k === 'V') y = a[0]; else { x = a[a.length - 2]; y = a[a.length - 1]; }
    if (k === 'M') { sx = x; sy = y; }
    prev = c; }
  return s; };

const paths = {}, size = {};
for (const [t, [w, h, d]] of Object.entries(SRC)) {
  const A = toAbs(parse(d)), r = toRel(A);
  if (JSON.stringify(A) !== JSON.stringify(toAbs(parse(r)))) { console.error('round trip differs:', t); process.exit(1); }
  paths[t] = r; size[t] = [w, h];
}
const out = JSON.stringify(paths) + '\n', gz = (s) => zlib.gzipSync(s, { level: 9 }).length;
fs.mkdirSync('public/data', { recursive: true });
fs.writeFileSync('public/data/ship-plans.json', out);
const before = Object.values(SRC).map(p => p[2]).join('');
console.log(`${Object.keys(paths).length} types, paths ${before.length} -> ${out.length} bytes, gzip ${gz(before)} -> ${gz(out)}`);
console.log('SHIP_PLAN_SIZE = { ' + Object.entries(size).map(([k, [w, h]]) => `${k}: [${w}, ${h}]`).join(', ') + ' }');
