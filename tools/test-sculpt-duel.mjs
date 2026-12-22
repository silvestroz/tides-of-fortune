// Sculpted duellists (OLD=1: the drawn ones): a whole duel fought by the two AIs, a change of sword, the five nations, the
// tavern; no console error, no NaN in the joints, geometries released at the end.  node tools/test-sculpt-duel.mjs
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
const b = await chromium.launch(launchOpts([])), p = await b.newPage({ viewport: { width: 640, height: 360 } }), err = [];
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + m, x); if (!c) fails++; };
p.on('console', m => m.type() === 'error' && err.push(m.text())); p.on('pageerror', e => err.push(e.message));
await p.goto(`${BASE}${process.env.TOF_PAGE || ''}?shot=duel&frozen=1&quality=${process.env.Q || 'low'}${process.env.OLD ? '&captain=drawn' : ''}`, { timeout: 300000 });
await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000 });
const r = await p.evaluate(async () => {
  const g = window.__game, d = g.duel, out = {};
  d.prepareMax = 90000;   // software rendering: a frame takes seconds, and the files wait for it
  await d.loadSets(); for (const f of ['english', 'french', 'dutch', 'pirate', 'spanish']) await d.prepare(f);   // one by one, as in the game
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
// the real way in (?lazy=1: the port and its people are not loaded with the game): nothing fetched at sea, three files for a boarding; the drawn figures when the files are missing
for (const [name, cut] of [['boarding', false], ['boarding without the files', true]]) {
  const q = await b.newPage({ viewport: { width: 640, height: 360 } }), files = [];
  q.on('request', r => { const m = /captain-([a-z-]+)\.bin/.exec(r.url()); if (m) files.push(m[1]); }); q.on('pageerror', e => err.push(e.message));
  if (cut) await q.route(/captain-.*\.bin/, r => r.abort());
  await q.goto(`${BASE}${process.env.TOF_PAGE || ''}?shot=ocean&lazy=1&quality=${process.env.Q || 'low'}`, { timeout: 300000 });
  await q.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000 });
  const atSea = files.length;
  const got = await q.evaluate(async () => {
    const g = window.__game, c = g.combat; g.duel.prepareMax = 90000;
    g.player ||= g.spawnShip({ type: 'frigate', faction: 'english', isPlayer: true, x: 2600, z: 2600, heading: 0, sailSetting: 0, name: 'Merry Wren' }); g.player.crew = 100;
    const p = g.player.position, e = c.spawnAI({ type: 'brig', faction: 'dutch', role: 'patrol', x: p.x + 24, z: p.z, heading: 0, sailSetting: 0, name: 'Zeemeeuw', crew: 40 });
    g.frozen = false; c.strike?.(e); g.events.emit('combat:board', { attacker: g.player, defender: e });
    for (let i = 0; i < 1200 && !g.duel.active; i++) await new Promise(r => setTimeout(r, 100));
    return { active: g.duel.active, sculpted: g.duel._sculpted, foe: g.duel.figE?.o.sculpt ? 'sculpted' : 'drawn', men: g.duel.crowd?.map(m => +!!m.fig.o.sculpt).join('') };
  });
  ok(got.active && atSea === 0 && (cut ? !got.sculpted && !/1/.test(got.men) : got.sculpted && !/0/.test(got.men) && new Set(files).size === 3), name, JSON.stringify({ ...got, atSea, files }));
  await q.close();
}
ok(!err.length, 'no console errors', err.slice(0, 3).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close(); process.exit(fails ? 1 : 0);
