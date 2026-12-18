// Wind direction distribution, old damped walk vs new shift model. node tools/sim-wind.mjs
import { mulberry32 } from '../src/core/rng.js';
import { createWindShift, stepWindShift } from '../src/world/windShift.js';
const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const DT = 1 / 60;
function oldModel(seed) { const r = mulberry32(seed); let v = 0;
  return (a) => { v += (r() * 2 - 1) * 0.0009 * DT; v *= 1 - 0.18 * DT; v = Math.max(-0.006, Math.min(0.006, v)); return wrap(a + v * DT); }; }
function newModel(seed) { const st = createWindShift(mulberry32(seed)), rs = mulberry32(seed + 9); let sq = 0, shifts = 0;
  const f = (a) => { sq -= DT; if (sq <= 0 && rs() < DT / 900) sq = 40;   // the player meets a squall ~4×/h, ~40 s under it
    const o = stepWindShift(st, DT, a, { squall: sq > 0 }); if (o.started) shifts++; return o.angle; };
  f.shifts = () => shifts; return f; }
function stats(mk, hours, runs = 40) {
  let sd = 0, quads = [0, 0, 0, 0], maxRate = 0, span = 0, allQ = 0, shifts = 0, steadyGood = 0;
  for (let k = 0; k < runs; k++) { const step = mk(1000 + k); let a = 0, prev = 0, unw = 0, s = 0, s2 = 0, n = 0; const q = [0, 0, 0, 0];
    let lo = 0, hi = 0; const N = hours * 3600 / DT, hist = [];
    for (let i = 0; i < N; i++) { a = step(a); const d = wrap(a - prev); prev = a; unw += d; maxRate = Math.max(maxRate, Math.abs(d) / DT);
      s += unw; s2 += unw * unw; n++; lo = Math.min(lo, unw); hi = Math.max(hi, unw);
      const from = ((a + Math.PI) * 180 / Math.PI + 360 + 45) % 360; q[Math.floor(from / 90)]++;
      if (i % 600 === 0) hist.push(unw); }
    sd += Math.sqrt(s2 / n - (s / n) ** 2); span += hi - lo; for (let j = 0; j < 4; j++) quads[j] += q[j] / n;
    if (q.every((c) => c / n > 0.05)) allQ++; if (step.shifts) shifts += step.shifts();
    // share of 2-min windows where the wind stays within ±15°
    let ok = 0, tot = 0; for (let j = 0; j + 12 < hist.length; j++) { tot++; let m = 0; for (let l = j; l <= j + 12; l++) m = Math.max(m, Math.abs(hist[l] - hist[j])); if (m < 15 * Math.PI / 180) ok++; }
    steadyGood += ok / tot; }
  const D = 180 / Math.PI;
  return { sdDeg: (sd / runs * D).toFixed(0), spanDeg: (span / runs * D).toFixed(0), quadrantsNESW: quads.map((x) => (x / runs * 100).toFixed(0) + '%').join(' '),
    runsAll4Quads: `${allQ}/${runs}`, maxRateDegS: (maxRate * D).toFixed(2), shiftsPerHour: (shifts / runs / hours).toFixed(1), steady2min: (steadyGood / runs * 100).toFixed(0) + '%' };
}
for (const h of [1, 4]) { console.log(`${h} h  old`, stats(oldModel, h)); console.log(`${h} h  new`, stats(newModel, h)); }

// mission trips: straight-line distance D toward a fixed point, best-VMG heading each second, speed V × polar.
// Compared with the deadline allowance MISSIONS.perDay (m per 240 s day).
import { polar } from '../src/ships/physics/sailPhysics.js';
import { MISSIONS } from '../src/data/missions.js';
function trip(mk, seed, bearing, D = 12000, V = 9) {
  const step = mk(seed); let a = 0, x = 0, z = 0, t = 0; const tx = Math.sin(bearing) * D, tz = -Math.cos(bearing) * D;
  while (Math.hypot(tx - x, tz - z) > 50 && t < 4 * 3600) {
    for (let i = 0; i < 60; i++) a = step(a);
    const b = Math.atan2(tx - x, -(tz - z)); let best = -1, bh = b;
    for (let d = -180; d < 180; d += 3) { const h = b + d * Math.PI / 180, off = Math.abs(wrap(h - (a + Math.PI)));
      const vmg = polar(off) * Math.cos(d * Math.PI / 180); if (vmg > best) { best = vmg; bh = h; } }
    const sp = V * polar(Math.abs(wrap(bh - (a + Math.PI)))); x += Math.sin(bh) * sp; z -= Math.cos(bh) * sp; t++; }
  return t / 240;
}
for (const [name, mk] of [['old', oldModel], ['new', newModel]]) {
  const days = []; for (let k = 0; k < 120; k++) days.push(trip(mk, 500 + k, (k / 120) * 2 * Math.PI)); days.sort((p, q) => p - q);
  const mean = days.reduce((p, q) => p + q, 0) / days.length;
  console.log(`trip 12 km @9 m/s ${name}: mean ${mean.toFixed(2)} d, p90 ${days[108].toFixed(2)} d, worst ${days.at(-1).toFixed(2)} d (allowance ${(12000 / MISSIONS.perDay + 1.5).toFixed(1)} d)`);
}
