// Sculpted duellists (?captain=sculpt): a whole duel fought by the two AIs, a change of sword, the five nations, the
// tavern; no console error, no NaN in the joints, geometries released at the end.  node tools/test-sculpt-duel.mjs
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
const b = await chromium.launch(launchOpts([])), p = await b.newPage({ viewport: { width: 640, height: 360 } }), err = [];
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + m, x); if (!c) fails++; };
p.on('console', m => m.type() === 'error' && err.push(m.text())); p.on('pageerror', e => err.push(e.message));
await p.goto(`${BASE}${process.env.TOF_PAGE || ''}?shot=duel&frozen=1&quality=low${process.env.OLD ? '' : '&captain=sculpt'}`, { timeout: 120000 });
await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
const r = await p.evaluate(async () => {
  const g = window.__game, d = g.duel, out = {};
  await d.loadSets();
  const bad = f => Object.values(f.j).some(j => !Number.isFinite(j.quaternion.x + j.quaternion.w + j.position.y));
  const reach = [], render = () => g.renderer.render(g.scene, g.camera);
  const fight = (o, max) => {
    d.start({ intro: false, noInput: true, autoplay: true, seed: 11, crewPlayer: 60, crewEnemy: 60, ...o });
    d._freezeSim = false; g.frozen = false; const s = d.sim; s.aiEnabled = true; const ai2 = new (s.ai.constructor)(s, s.player, 0.6), states = new Set(); let nan = false, n = 0, gap = 0;
    while (d.active && !(d.endT > 1) && n < max) { ai2.update?.(1 / 30); g.step(1 / 30); states.add(s.player.state); states.add(s.enemy.state); nan ||= bad(d.figP) || bad(d.figE);
      if (n % 5 === 0) for (const f of [d.figP, d.figE]) { const v = f.grip.getWorldPosition(f.grip.position.clone()), w = (f.o.lefty ? f.j.lWrist : f.j.rWrist).getWorldPosition(f.grip.position.clone()); gap = Math.max(gap, v.distanceTo(w)); }
      n++; }
    return { sculpt: d.figP.meshes.length > 3 && !!d.figE.o.sculpt, crew: d.crowd.filter(c => c.fig.o.sculpt).length, over: s.over, frames: n, states: [...states], nan, gap: +gap.toFixed(3) };
  };
  const t0 = d.figP.o.blade; d._setPlayerBlade('rapier'); render(); out.swap = [t0, d.figP.o.blade, d.figP.meshes.length];
  d._teardown?.(); render(); out.nations = {};
  for (const f of ['english', 'french', 'dutch', 'pirate', 'spanish']) { out.nations[f] = fight({ opponent: { name: f, faction: f, difficulty: 0.6 } }, 900); render(); d._teardown(); render(); (out.mem ||= []).push(g.renderer.info.memory.geometries); }
  out.tavern = fight({ opponent: { name: 'Jack', faction: 'pirate', difficulty: 0.5 }, setting: { scene: 'tavern', faction: 'english' } }, 200); d._teardown(); render();
  return out;
}).catch(e => ({ crash: e.message }));
if (r.crash) ok(false, 'duel', r.crash); else {
  ok(r.swap[1] === 'rapier', 'change of sword', r.swap.join(' '));
  for (const [f, x] of Object.entries(r.nations)) ok(x.sculpt && !x.nan && x.crew >= 10 && x.gap < 0.12, f, JSON.stringify(x));
  ok(r.tavern.sculpt && !r.tavern.nan, 'tavern', JSON.stringify(r.tavern));
  // about 3 a duel stay with the drawn captains too (OLD=1 to compare; the stand-in ship of a duel without one)
  ok((r.mem.at(-1) - r.mem[0]) / (r.mem.length - 1) <= 4, 'no more geometries kept than with the drawn captains', r.mem.join(' '));
}
ok(!err.length, 'no console errors', err.slice(0, 3).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close(); process.exit(fails ? 1 : 0);
