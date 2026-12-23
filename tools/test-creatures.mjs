// Scripted test of the legendary creatures (src/data/creatures.js, src/game/creatures.js, src/world/creatureArt.js).
//   node     rhythm per tier (none in guarded waters, ~1 per 1–2 h elsewhere), draw by tier, rewards, cries, myths
//   browser  a career started through the menu (one page): no creature code loaded at start; no clock in guarded
//            waters; the clock runs in perilous seas and brings a creature (cry, journal, compass marker, art loaded
//            then); each kind surfaces and strikes (hull never under 12 %, men snatched); the guns range on it and
//            hit it; slain → gold, trophy, journal, celebration, hidden badge counter, tavern rumour; running away
//            → lost; cost (draw calls, triangles, CPU ms) and captures of the three kinds; zero console errors
// Usage: node tools/test-creatures.mjs [--node] [--shots folder]   (TOF_URL, TOF_SOFT=1, PW_EXE: see tools/_env.mjs)
import fs from 'node:fs';
import { CREATURE, CREATURES, CREATURE_IDS, pickCreature, creatureGap, creatureReward, creatureCry, creatureMyth, perHour } from '../src/data/creatures.js';
import { mulberry32 } from '../src/core/rng.js';

const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const SHOTS = arg('--shots');
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

console.log('=== node: rhythm, draw, rewards ===');
{
  const r = mulberry32(3);
  check('node: never in guarded waters', !Number.isFinite(creatureGap(1, r)) && pickCreature(1, r) === null && perHour(1) === 0);
  const mean = t => { let s = 0; for (let i = 0; i < 20000; i++) s += creatureGap(t, r); return s / 20000 / 60; };
  const m2 = mean(2), m3 = mean(3);
  check('node: one creature per 1–2 h of sea (≈100 min trade routes, ≈50 min perilous seas)', m2 > 90 && m2 < 110 && m3 > 45 && m3 < 55, `mean ${m2.toFixed(0)} min / ${m3.toFixed(0)} min`);
  const n = {}; for (let i = 0; i < 6000; i++) { const k = pickCreature(3, r); n[k] = (n[k] || 0) + 1; }
  check('node: the three kinds drawn', CREATURE_IDS.every(k => n[k] > 800), JSON.stringify(n));
  const g2 = creatureReward('kraken', r, 1, true), g3 = creatureReward('kraken', r, 1.6, true), f = creatureReward('kraken', r, 1, false);
  check('node: rewards (× zone, trophy when slain, a third when driven off)', g3.gold > g2.gold && g2.trophy && !f.trophy && f.gold < g2.gold, `${g2.gold} / ${g3.gold} / fled ${f.gold}`);
  check('node: slower than a ship (escape works)', CREATURE_IDS.every(k => CREATURES[k].speed < 5), CREATURE_IDS.map(k => `${k} ${CREATURES[k].speed} m/s`).join(', '));
  check('node: cries and myths', CREATURE_IDS.every(k => /starboard bow/.test(creatureCry(k, r, 'starboard bow'))) && /Main Coast/.test(creatureMyth(r, 'the Main Coast')));
}
if (process.argv.includes('--node')) { finish(); process.exit(0); }

const { chromium } = await import('playwright');
const { BASE, launchOpts } = await import('./_env.mjs');
const browser = await chromium.launch(launchOpts(['--autoplay-policy=no-user-gesture-required']));
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', m => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', e => errors.push(`[pageerror] ${e.message}`));
const ev = (fn, a) => page.evaluate(fn, a);
await page.addInitScript(() => performance.setResourceTimingBufferSize(3000));   // the browser lists 250 files only, and the dev server serves nearly as many
await page.goto(`${BASE}?quality=low&dynres=0&portraits=0`, { waitUntil: 'load', timeout: 400000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 500 });
await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); localStorage.removeItem('tof.save.v1'); const m = g.hud.menu; m._go('captain'); m._start(); });
await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 120000 });
await ev(() => {
  const g = window.__game;
  g.hud.hints._proAct('skip');
  g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
  window.__step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.step(dt); g.hud.update(dt); g.hud.celebrations.advance(dt); g.input.endFrame(); } };
  window.__loaded = () => performance.getEntriesByType('resource').some(e => /creatureArt/.test(e.name));
  window.__log = () => g.hud.toasts.log.map(l => l.text).reverse();
});
const SHOTS_ONLY = process.argv.includes('--shots-only');
let cost = null;
if (!SHOTS_ONLY) {
console.log('\n=== browser: a career ===');
// nothing loaded, no clock in guarded waters
const g0 = await ev(() => { const g = window.__game, C = g.creatures; window.__step(300, 0.2); return { loaded: window.__loaded(), art: !!C.art, acc: C.state.acc, tier: g.seaZones.tierAt(g.player.position.x, g.player.position.z) }; });
check('no creature code fetched nor built at start', !g0.loaded && !g0.art);
check('no creature clock in guarded waters', g0.tier === 1 && g0.acc === 0, JSON.stringify(g0));
// perilous seas: the clock runs and brings one
const g1 = await ev(() => {
  const g = window.__game, C = g.creatures, p = g.player, isl = g.islands;
  let spot = null;
  for (let i = 0; i < 4000 && !spot; i++) { const x = -3000 + Math.random() * 7000, z = -6900 + Math.random() * 1500; if (isl.getTerrainHeight(x, z) < -40 && g.seaZones.tierAt(x, z) === 3) spot = [x, z]; }
  p.teleport(spot[0], spot[1], 1.0); p.sailEff = p.sailSetting = 0; window.__spot = spot;
  window.__step(200, 0.25);
  const acc = C.state.acc;
  C.state.sea = 2000; C.state.acc = C.state.need;
  for (let i = 0; i < 400 && !C.active; i++) window.__step(1, 0.25);
  window.__step(2, 0.1);
  return { acc, c: C.stats().c, misses: C.misses, marker: !!g.discoveries.marker?.creature, spot };
});
check('perilous seas: the clock runs', g1.acc > 0.005, `acc ${g1.acc.toFixed(4)} after 50 s`);
check('a creature comes when its time is up (called out, marked on the compass)', !!g1.c && g1.marker, JSON.stringify(g1.c));
if (g1.c) await page.waitForFunction(() => window.__game.creatures.active?.ready, null, { timeout: 120000 });
else await ev(() => window.__game.creatures._loadArt('kraken'));
const g2 = await ev(() => ({ loaded: window.__loaded(), log: window.__log().slice(-12) }));
check('its art is fetched on its first appearance only', g2.loaded);
const CRY = /Lookout.*(kraken|serpent|whale|arms|coils|boiling|blows)/i;
check('the lookout’s cry is journaled', g2.log.some(t => CRY.test(t)), g2.log.find(t => CRY.test(t)) || JSON.stringify(g2.log));

// every kind: surfaces, strikes, is hit by the guns, slain; rewards
for (const kind of CREATURE_IDS) {
  const r = await ev(async kind => {
    const g = window.__game, C = g.creatures, p = g.player, s = g.state;
    C._clear(); p.hull = p.hullMax; p.sails = 1; p.crew = p.crewMax;
    const c = C.spawn(kind, { anywhere: true, d: 240, off: Math.PI / 2 });
    await C._loadArt(kind); c.ready = true;
    const out = { kind, hull0: p.hull, crew0: p.crew };
    for (let i = 0; i < 2400 && !c.strikes; i++) window.__step(1, 1 / 15);
    out.state = c.state; out.strikes = c.strikes; out.hullLost = +(1 - p.hull / out.hull0).toFixed(3); out.men = out.crew0 - p.crew;
    // let it strike many times: never under 12 %
    for (let i = 0; i < 4; i++) { c.t = c.strikeT + 1; C._strike(c, p); }
    out.floor = +(p.hull / p.hullMax).toFixed(3);
    // the guns: aim and fire until slain (no flight for this run)
    c.fleeRolled = true; const gold0 = s.gold, trophies0 = C.state.trophies.length, badge0 = g.badges.run.n.creatures || 0;
    let shots = 0, hits = 0; g.events.on('creature:hit', () => hits++);
    out.aim = null;
    for (let k = 0; k < 40 && C.active === c && c.state !== 'dead'; k++) {
      if (c.state === 'dive') { window.__step(30, 0.2); continue; }
      const rel = Math.atan2(c.x - p.position.x, -(c.z - p.position.z)) - p.heading, side = Math.sin(rel) > 0 ? 'starboard' : 'port';
      p.reload.port = p.reload.starboard = 1;
      out.aim ||= !!g.combat.aimTarget(p, side)?.isCreature;
      if (g.combat.fireBroadside(p, side, 'round')) shots++;
      window.__step(60, 1 / 30);
    }
    out.shots = shots; out.hits = hits; out.dead = c.state === 'dead'; out.dives = c.dives;
    out.gold = s.gold - gold0; out.trophy = C.state.trophies.length - trophies0; out.badge = (g.badges.run.n.creatures || 0) - badge0;
    out.cel = g.hud.celebrations.queue.concat(g.hud.celebrations.pending).some(x => x.tag === 'creature:slain') || g.hud.celebrations.current?.tag === 'creature:slain' || (g.hud.celebrations.log || []).some?.(x => x.tag === 'creature:slain');
    out.journal = window.__log().slice(-8).filter(t => /slain|kraken|serpent|leviathan/i.test(t)).slice(-2);
    return out;
  }, kind);
  check(`${kind}: surfaces and strikes`, r.strikes >= 1 && (r.hullLost > 0 || r.men > 0), `hull −${(r.hullLost * 100).toFixed(1)} %, ${r.men} men`);
  check(`${kind}: never brings the hull under 12 %`, r.floor >= 0.119, `hull ${r.floor * 100} %`);
  check(`${kind}: the guns range on it and hit it; slain`, r.aim && r.hits > 3 && r.dead, `${r.shots} broadsides, ${r.hits} hits, ${r.dives} dives`);
  check(`${kind}: gold, trophy, badge counter, journal`, r.gold > 0 && r.trophy === 1 && r.badge === 1 && r.journal.length > 0, `+${r.gold} gold · ${r.journal.join(' | ')}`);
}
// tavern
const tav = await ev(() => { const g = window.__game, port = g.islands.ports[0], all = g.living.rumours(port); return all.find(x => x.who === 'an old whaler')?.text || all.map(x => x.text).join(' | '); });
check('the deed is told in the taverns', /killed|slain/.test(tav), tav);
// running away
const run = await ev(() => {
  const g = window.__game, C = g.creatures, p = g.player;
  C._clear(); let lost = 0; g.events.on('creature:lost', () => lost++);
  const hd = Math.atan2(-window.__spot[0], window.__spot[1]); g.wind.angle = hd - 0.6; p.teleport(window.__spot[0], window.__spot[1], hd);   // towards open water, wind on the quarter
  p.hull = p.hullMax; p.sails = 1; p.crew = p.crewMax;   // a broad reach
  p.sailEff = p.sailSetting = 1; if (p.controller) p.controller.sailStep = 2; p.desiredHeading = p.heading;
  window.__step(300, 0.1);
  const dbg = { v0: +p.speed.toFixed(2), set: p.sailSetting, eff: +(p.sailEff ?? -1).toFixed(2), rep: !!p.repairing, off: +(p.offWind ?? -1).toFixed(2), sails: +p.sails.toFixed(2), frozen: g.frozen, ts: g.timeScale, anchored: p.anchored, step: p.controller?.sailStep };
  const c = C.spawn('serpent', { anywhere: true, d: 500, off: Math.PI });   // dead astern
  c.ready = true;
  for (let i = 0; i < 1500 && C.active === c && c.state !== 'gone'; i++) window.__step(1, 0.2);
  return { lost, state: c.state, d: Math.round(c.d), strikes: c.strikes, speed: +p.speed?.toFixed?.(1), dbg };
});
check('running away works: it loses the ship', run.lost === 1, JSON.stringify(run));
// cost and captures
cost = await ev(() => {
  const g = window.__game, C = g.creatures, p = g.player, R = g.renderer;
  C._clear(); p.teleport(window.__spot[0], window.__spot[1], 1.0); p.sailEff = p.sailSetting = 0;
  const m = () => { R.info.autoReset = false; R.info.reset(); g.post.render(1 / 30); const i = R.info.render, o = { calls: i.calls, tris: i.triangles }; R.info.autoReset = true; return o; };
  window.__step(10);
  const base = m(), out = { base, kinds: {} };
  for (const k of ['kraken', 'serpent', 'whale']) {
    C._clear(); const c = C.spawn(k, { anywhere: true, d: 70, off: Math.PI / 2 }); c.ready = true; c.state = 'fight'; c.rise = c.riseT = 1; c.strikeT = 1e9;
    window.__step(2);
    const mesh = C.art.mesh[k]; let n = 0; mesh.onAfterRender = () => n++;
    const w = m(); w.calls = base.calls + n; mesh.onAfterRender = () => {};
    const ms = []; for (let i = 0; i < 31; i++) { window.__step(1); ms.push(C.frameMs); } ms.sort((a, b) => a - b);
    out.kinds[k] = { calls: w.calls - base.calls, tris: C.art.triangles(k), cpuMs: +ms[15].toFixed(3), cpuMax: +ms[30].toFixed(3) };
  }
  C._clear();
  return out;
});
}
if (cost) for (const [k, v] of Object.entries(cost.kinds)) check(`${k}: cost`, v.calls >= 1 && v.calls <= 3 && v.tris < 40000 && v.cpuMs < 1, `+${v.calls} draw call(s), ${v.tris} triangles, ${v.cpuMs} ms CPU / frame (median, max ${v.cpuMax})`);
if (SHOTS) {
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const [k, pose] of [['kraken', 'strike'], ['serpent', 'fight'], ['whale', 'fight'], ['kraken', 'stalk']]) {
    await ev(async ({ k, pose }) => {
      const g = window.__game, C = g.creatures, p = g.player, isl = g.islands;
      if (g.seaZones.tierAt(p.position.x, p.position.z) < 3) {
        for (let i = 0; i < 4000; i++) { const x = -3000 + Math.random() * 7000, z = -6900 + Math.random() * 1500; if (isl.getTerrainHeight(x, z) < -40 && g.seaZones.tierAt(x, z) === 3) { p.teleport(x, z, 1.0); break; } }
        p.sailEff = p.sailSetting = 0; window.__step(30);
      }
      C._clear(); await C._loadArt(k);
      const c = C.spawn(k, { anywhere: true, d: 75, off: Math.PI / 2 - 0.25 }); c.ready = true;
      c.state = pose === 'stalk' ? 'stalk' : 'fight'; c.rise = c.riseT = pose === 'stalk' ? 0.25 : 1; c.strikeT = 1e9; c.h = p.heading + 0.3;
      if (pose === 'strike') c.strikeA = 0.75;
      const P = p.position, dx = c.x - P.x, dz = c.z - P.z, dl = Math.hypot(dx, dz), ux = dx / dl, uz = dz / dl;
      // from beside the creature, the brig behind it: both in the picture, the creature in front
      const cx = c.x - ux * 25 + uz * 62, cz = c.z - uz * 25 - ux * 62;
      g.cameraRig.setShot({ position: [cx, k === 'kraken' ? 14 : 9, cz], lookAt: [c.x - ux * 18, k === 'kraken' ? 7 : 2, c.z - uz * 18], fov: 50 });
      if (g.hud?.el) g.hud.el.style.visibility = 'hidden';
      g.frozen = true; for (let i = 0; i < 3; i++) { g.step(1 / 30); g.post.render(1 / 30); }
    }, { k, pose });
    await page.screenshot({ path: `${SHOTS}/creature-${k}-${pose}.png` });
  }
  await ev(() => { const g = window.__game; g.frozen = false; g.cameraRig.follow(g.player); if (g.hud?.el) g.hud.el.style.visibility = ''; g.creatures._clear(); });
}
check('zero console errors', !errors.length, errors.slice(0, 5).join(' · '));
console.log('COST', JSON.stringify(cost));
await browser.close();
finish();
function finish() {
  const bad = results.filter(r => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} passed`);
  if (bad.length) process.exitCode = 1;
}
