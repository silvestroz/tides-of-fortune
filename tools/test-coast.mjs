// Ships near the coasts (src/world/seaRoutes.js, src/ships/ai.js), on the real islands, simulated without drawing:
//   chart    every port reachable from every other for a light, a middling and a deep hull, on water that floats it; the
//            search spread over the game steps finds the same way as the search done at once
//   traffic  48 ships of 8 types cruising MIN minutes: hardly ever aground, hardly ever dawdling on one spot
//   chases   a pirate and a merchant on two sides of an island: the chase ends, off the rocks
// Usage: node tools/test-coast.mjs [--minutes 12]
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
const MIN = +(process.argv[process.argv.indexOf('--minutes') + 1] || 0) || 12;
const b = await chromium.launch(launchOpts([])), p = await b.newPage({ viewport: { width: 320, height: 180 } }), err = [];
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + m, x); if (!c) fails++; };
p.setDefaultTimeout(900000); p.on('pageerror', e => err.push(e.message)); p.on('console', m => m.type() === 'error' && err.push(m.text()));
await p.goto(`${BASE}?shot=ocean&frozen=1&lazy=1&quality=low`); await p.waitForFunction(() => window.__ready || window.__error, null, { polling: 500 });
await p.evaluate(() => {
  const g = window.__game; g.renderer.setAnimationLoop(null); g.combat.setTrafficTarget(0); g.ships.length = 0; g.camera.position.set(0, 30, 0);
  // the same draws at every run
  let x = 7932; Math.random = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
});

const chart = await p.evaluate(() => {
  const g = window.__game, sea = g.islands.routes, P = g.islands.ports.map(q => q.harborPoint), out = { n: 0, none: [], dry: [], differ: 0, steps: 0 };
  for (const keel of [-0.45, -3, -5]) for (const a of P) for (const c of P) {
    if (a === c) continue;
    const r = sea.route(a.x, a.z, c.x, c.z, keel); out.n++;
    if (!r) { out.none.push([keel, a.x | 0, a.z | 0, c.x | 0, c.z | 0]); continue; }
    let x = a.x, z = a.z;
    for (const q of r) { const L = Math.hypot(q.x - x, q.z - z); for (let d = 60; d < L - 60; d += 20) if (g.islands.getTerrainHeight(x + (q.x - x) * d / L, z + (q.z - z) * d / L) > keel) { out.dry.push([keel, x + (q.x - x) * d / L | 0, z + (q.z - z) * d / L | 0]); break; } x = q.x; z = q.z; }
    if (out.n % 9 === 0) { const who = {}; let s, k = 0; do s = sea.route(a.x, a.z, c.x, c.z, keel, who, ++k); while (sea.busy); out.steps = Math.max(out.steps, k); if (JSON.stringify(s) !== JSON.stringify(r)) out.differ++; }
  }
  return out;
});
ok(!chart.none.length, 'chart: every port reachable by every hull', `${chart.n} routes ${JSON.stringify(chart.none.slice(0, 4))}`);
ok(!chart.dry.length, 'chart: no leg over ground that stops the hull', JSON.stringify(chart.dry.slice(0, 6)));
ok(!chart.differ && chart.steps > 1, 'chart: the search spread over the steps finds the same way', `${chart.steps} steps at most`);

const t = await p.evaluate(MIN => {
  const g = window.__game, isl = g.islands, S = [], dt = 1 / 20, nat = ['english', 'spanish', 'french', 'dutch'];
  const T = [['lugger', 'pirate'], ['schooner', 'pirate'], ['brig', 'patrol'], ['merchantman', 'merchant'], ['frigate', 'patrol'], ['galleon', 'merchant'], ['coaster', 'merchant'], ['twodecker', 'patrol']];
  const sea = () => { for (;;) { const X = (Math.random() - 0.5) * 13000, Z = (Math.random() - 0.5) * 13000; if (isl.getTerrainHeight(X, Z) < -12 && isl.coastDistance(X, Z) > 150) return { x: X, z: Z }; } };
  for (let i = 0; i < 48; i++) {   // a third of them leave a harbour
    const [type, role] = T[i % T.length], at = i % 3 ? sea() : isl.ports[i % isl.ports.length].harborPoint;
    const s = g.combat.spawnAI({ type, role, faction: role === 'pirate' ? 'pirate' : nat[i % 4], x: at.x, z: at.z, heading: Math.random() * 6.28, sailSetting: 0.85, name: 'S' + i }); s.ai._scan = () => {}; S.push({ s, h: [], g: 0, still: 0, n: 0, a: 0 });
  }
  for (let i = 0; i < MIN * 60 / dt; i++) {
    g.time += dt; g.wind.update?.(dt, g.time);
    for (const q of S) {
      const { s } = q, w = s.ai.waypoint; s.update(dt, g.time); q.n++; if (s.grounded) q.g++;
      if (w && s.ai.waypoint !== w && Math.hypot(w.x - s.position.x, w.z - s.position.z) < 260) q.a++;
      if (i % 20 === 0) { q.h.push([s.position.x, s.position.z]); if (q.h.length > 60) { const a = q.h.shift(); if (Math.hypot(a[0] - s.position.x, a[1] - s.position.z) < 150) q.still++; } }
    }
  }
  g.ships.length = 0;
  const sum = f => S.reduce((a, q) => a + f(q), 0);
  return { aground: 100 * sum(q => q.g) / sum(q => q.n), still: 100 * sum(q => q.still) / (S.length * (MIN * 60 - 60)), worst: S.map(q => [Math.round(100 * q.still / (MIN * 60 - 60)), q.s.type || q.s.name]).sort((a, b) => b[0] - a[0]).slice(0, 4), arrivals: sum(q => q.a), hull: 100 * sum(q => 1 - q.s.hull / q.s.hullMax) / S.length };
}, MIN);
ok(t.aground < 0.3, 'traffic: hardly ever aground (was 3.5 % of the time)', `${t.aground.toFixed(2)} %`);
ok(t.still < 6, 'traffic: hardly ever on one spot for a minute (was 38 % of the time)', `${t.still.toFixed(1)} % · worst ${JSON.stringify(t.worst)}`);
ok(t.hull < 8, 'traffic: hulls sound (was 35 % lost)', `${t.hull.toFixed(1)} % lost · ${t.arrivals} arrivals`);

const f = await p.evaluate(() => {
  const g = window.__game, isl = g.islands, pairs = [], big = isl.list.filter(i => i.radius > 250), dt = 1 / 20; let n = 0, gr = 0;
  for (let i = 0; pairs.length < 14 && i < 600; i++) {
    const I = big[Math.floor(Math.random() * big.length)], a = Math.random() * 6.28, off = i % 2 ? Math.PI * 0.8 : 0.5;
    const R = r => { for (let k = I.radius * 0.5; k < I.radius * 3; k += 40) { const x = I.x + Math.cos(r) * k, z = I.z + Math.sin(r) * k; if (isl.getTerrainHeight(x, z) < -12 && isl.coastDistance(x, z) > 90) return { x, z }; } };
    const A = R(a), B = R(a + off); if (!A || !B || Math.hypot(A.x - B.x, A.z - B.z) > 2200) continue;
    const s = g.combat.spawnAI({ type: ['brig', 'frigate', 'raider'][i % 3], role: 'pirate', faction: 'pirate', ...A, heading: a, sailSetting: 1, name: 'P' + i }), t = g.combat.spawnAI({ type: ['merchantman', 'galleon', 'pink'][i % 3], role: 'merchant', faction: 'spanish', ...B, heading: a, sailSetting: 1, name: 'M' + i });
    s.ai.setTarget(t); s.ai._scan = () => { if (t.alive && !t.struck && !t.sunk) s.ai.target = t; }; const sc = t.ai._scan.bind(t.ai); t.ai._scan = () => { sc(); if (t.ai.target && t.ai.target !== s) t.ai.target = s; }; pairs.push([s, t]);
  }
  for (let i = 0; i < 8 * 1200; i++) { g.time += dt; g.combat.update(dt, g.time); for (const q of pairs) for (const u of q) { u.update(dt, g.time); if (u.alive && !u.sinking && !u.struck) { n++; if (u.grounded) gr++; } } }
  return { pairs: pairs.length, taken: pairs.filter(([, t]) => t.struck || t.sinking || t.sunk || !t.alive).length, aground: 100 * gr / n };
});
ok(f.pairs === 14 && f.taken >= 7 && f.aground < 1, 'chases round the islands: brought to an end, off the rocks', `${f.taken} of ${f.pairs} · aground ${f.aground.toFixed(2)} % (was 6 %)`);
ok(!err.length, 'no console errors', err.slice(0, 3).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close(); process.exit(fails ? 1 : 0);
