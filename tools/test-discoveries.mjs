// Scripted test of the discoveries during crossings (src/data/discoveries.js, src/game/discoveries.js,
// src/world/discoveryArt.js). Two parts:
//   node     the career's draw of places on the real terrain (heightfield baked in node): stable for one seed, different
//            for two; placement rules (site window, anchorage depth and distance, clearances from ports, villages,
//            coves, other places, world edge); encounter spots (depth, lateral offset, clear path); every outcome;
//            reward table and expected gold per hour at the target rhythm in each sea tier, against the missions
//   browser  a career started through the menu: gating (combat, storm, prologue); a place and every encounter kind
//            sighted, marked (compass, minimap), reached, rewarded, celebrated once, journaled, drawn on the world map
//            and counted in its region; save / load keeps the draw and what was found, a new career draws other
//            places; rhythm measured over a simulated stretch of sailing (calls ignored, then every call followed);
//            zero console errors
// Usage: node tools/test-discoveries.mjs [--node] [--shots folder] [--sizes 1600x900,1366x768] [--minutes 120]
//   --node    node part only (fast) · --shots-only  node part and captures, no career run · --tods day,dusk,night
//   --kinds wreck,barrels…  captures of these kinds only · --shots  also the captures of the showcase (?shot=discoveries): every kind at
//   sighting distance and close up, day / dusk / night, the compass and minimap marker, the world map
import fs from 'node:fs';
import { generateWorld, GOODS } from '../src/data/world.js';
import { WorldShape } from '../src/world/terrain/heightfield.js';
import { siteWorld } from '../src/world/terrain/siting.js';
import { DISCOVERY, PLACE_KINDS, ENCOUNTERS, ENCOUNTER_IDS, REGIONS, PLACE_REWARDS, drawPlaces, encounterSpot, encounterOutcome, placeReward, expectedValue, sideWords, lookoutLine } from '../src/data/discoveries.js';
import { ZONE_TIERS } from '../src/data/seaZones.js';
import { MISSIONS } from '../src/data/missions.js';
import { mulberry32 } from '../src/core/rng.js';

const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const NODE_ONLY = process.argv.includes('--node');
const SHOTS = arg('--shots');
const SIZES = (arg('--sizes') || '1600x900,1366x768').split(',').map(s => s.split('x').map(Number));
const MINUTES = +(arg('--minutes') || 120);
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

// ================================================================ node part
console.log('=== node: draw, placement, outcomes, balance ===');
const world = generateWorld(1717), shape = new WorldShape(world, 1717), sites = siteWorld(shape, world);
shape.bake();
const height = (x, z) => shape.height(x, z);
const C = DISCOVERY.clear, avoid = [];
for (const p of sites.ports) avoid.push({ x: p.x, z: p.z, r: C.port, what: 'port' }, { x: p.harborPoint.x, z: p.harborPoint.z, r: C.port, what: 'port' });
for (const v of sites.villages) avoid.push({ x: v.x, z: v.z, r: C.village, what: 'village' }, { x: v.harborPoint.x, z: v.harborPoint.z, r: C.village, what: 'village' });
for (const c of sites.coves) avoid.push({ x: c.x, z: c.z, r: C.cove, what: 'cove' }, { x: c.anchorPoint.x, z: c.anchorPoint.z, r: C.cove, what: 'cove' });
const W = { height, islands: world.islands, avoid, half: 8000 };
const A1 = drawPlaces(1234567, W), A2 = drawPlaces(1234567, W), B = drawPlaces(7654321, W);
check('node: same seed, same places', JSON.stringify(A1) === JSON.stringify(A2), `${A1.length} places`);
const shared = A1.filter(p => B.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 60)).length, sameNames = A1.filter(p => B.some(q => q.name === p.name)).length;
check('node: another career, other places', shared <= A1.length * 0.15, `${shared} of ${A1.length} within 60 m of one of the other career's, ${sameNames} names in common`);
const want = REGIONS.reduce((s, r) => s + r.places, 0);
const short = REGIONS.map(R => [R.id, A1.filter(p => p.region === R.id).length, R.places]).filter(([, n, w]) => n < w);
check('node: places drawn in every region', A1.length >= want * 0.85 && REGIONS.every(R => A1.some(p => p.region === R.id)), `${A1.length} of ${want}${short.length ? ' · short: ' + short.map(([id, n, w]) => `${id} ${n}/${w}`).join(', ') : ''}`);
const allKinds = Object.keys(PLACE_KINDS).every(k => A1.some(p => p.kind === k));
check('node: every place kind drawn', allKinds, Object.keys(PLACE_KINDS).map(k => `${k} ${A1.filter(p => p.kind === k).length}`).join(' · '));
// placement rules, over several careers
let bad = [];
for (const seed of [1234567, 7654321, 42, 99991]) {
  const P = drawPlaces(seed, W);
  for (const p of P) {
    const K = PLACE_KINDS[p.kind], hs = height(p.x, p.z), ha = height(p.ax, p.az), da = Math.hypot(p.ax - p.x, p.az - p.z);
    if (hs < K.site[0] - 0.01 || hs > K.site[1] + 0.01) bad.push(`${p.id} site ${hs.toFixed(1)} m`);
    if (ha > -DISCOVERY.deep) bad.push(`${p.id} anchorage ${ha.toFixed(1)} m`);
    if (da > K.anchorMax + 1) bad.push(`${p.id} anchorage ${da.toFixed(0)} m from the site`);
    for (const o of avoid) if (Math.hypot(o.x - p.ax, o.z - p.az) < o.r - 1 || Math.hypot(o.x - p.x, o.z - p.z) < o.r - 1) { bad.push(`${p.id} near a ${o.what}`); break; }
    for (const q of P) if (q !== p && Math.hypot(q.ax - p.ax, q.az - p.az) < C.place - 1) { bad.push(`${p.id} near ${q.id}`); break; }
    if (Math.abs(p.ax) > 7700 || Math.abs(p.az) > 7700) bad.push(`${p.id} at the world's edge`);
  }
}
check('node: placement rules (site, anchorage ≥ 6 m deep and within reach, clearances, edge)', !bad.length, bad.slice(0, 6).join(' · ') || '4 careers');
// encounter spots: from random points in open water, along random headings
{
  const r = mulberry32(5), spots = [], fails = [];
  let tries = 0;
  while (spots.length < 300 && tries++ < 5000) {
    const x = (r() - 0.5) * 15000, z = (r() - 0.5) * 15000, heading = r() * Math.PI * 2;
    if (height(x, z) > -12) continue;
    const s = encounterSpot(r, { x, z, heading, keel: -3.4 }, { height, okSpot: (sx, sz) => avoid.every(o => Math.hypot(o.x - sx, o.z - sz) >= o.r), half: 8000 });
    if (!s) continue;
    spots.push(s);
    const fx = Math.sin(heading), fz = -Math.cos(heading), dx = s.x - x, dz = s.z - z, lat = Math.abs(dx * Math.cos(heading) + dz * Math.sin(heading)), ah = dx * fx + dz * fz;
    if (height(s.x, s.z) > -DISCOVERY.deep) fails.push('shallow');
    if (lat < DISCOVERY.lateral[0] - 1 || lat > DISCOVERY.lateral[1] + 1) fails.push(`lateral ${lat.toFixed(0)}`);
    if (ah < DISCOVERY.ahead[0] - 1) fails.push(`ahead ${ah.toFixed(0)}`);
    for (let k = 1; k <= 20; k++) if (height(x + dx * k / 20, z + dz * k / 20) > -2.5) { fails.push('reef on the way'); break; }
    if (!avoid.every(o => Math.hypot(o.x - s.x, o.z - s.z) >= o.r)) fails.push('clearance');
  }
  check('node: encounter spots off the course, deep, clear way', spots.length >= 250 && !fails.length, `${spots.length} spots · ${fails.slice(0, 5).join(', ') || 'all within the rules'}`);
}
// outcomes: every encounter kind, both branches of the bottle and of the smugglers
{
  const z = () => 0, one = () => 0.999;
  const o = Object.fromEntries(ENCOUNTER_IDS.map(k => [k, encounterOutcome(k, mulberry32(3), { reward: 1, mapOpen: true, uncharted: 2 })]));
  const piece = encounterOutcome('bottle', z, { mapOpen: true }), nopiece = encounterOutcome('bottle', one, { mapOpen: true, uncharted: 0 });
  const ok = (o.barrels.food > 0 || Object.keys(o.barrels.goods || {}).length) && o.castaways.men >= 1 && o.smugglers.goods && o.smugglers.altGold > 0
    && o.derelict.gold > 0 && piece.piece && !nopiece.piece && nopiece.gold > 0;
  check('node: every encounter has an outcome', ok, ENCOUNTER_IDS.map(k => `${k} ${JSON.stringify(Object.fromEntries(Object.entries(o[k]).filter(([kk, v]) => v && kk !== 'kind')))}`).join(' · '));
  const t3 = encounterOutcome('derelict', mulberry32(3), { reward: 1.6 }), t1 = encounterOutcome('derelict', mulberry32(3), { reward: 1 });
  check('node: rewards scale with the sea tier', t3.gold > t1.gold, `drifting hulk ${t1.gold} → ${t3.gold} gold`);
  check('node: lookout words', sideWords(0.6) === 'starboard bow' && sideWords(-1.6) === 'port beam' && sideWords(2.6) === 'starboard quarter' && /dead ahead/.test(lookoutLine('barrels', mulberry32(1), 'dead ahead')), `${lookoutLine('wreck', mulberry32(2), 'port bow')}`);
}
// balance: expected gold per hour against the missions
{
  const prices = Object.fromEntries(Object.entries(GOODS).map(([k, v]) => [k, v.basePrice]));
  console.log('\nReward table (tier I; gold and goods × the tier reward):');
  for (const [k, E] of Object.entries(ENCOUNTERS)) console.log(`  ${k.padEnd(10)} weight ${E.w}  ${JSON.stringify(Object.fromEntries(Object.entries(E).filter(([kk]) => !['w', 'icon', 'label', 'reachR'].includes(kk))))}`);
  for (const [k, R] of Object.entries(PLACE_REWARDS)) console.log(`  ${k.padEnd(10)} place   ${JSON.stringify(R)}`);
  const deliver = (600 + 1100) / 2, perHourMission = Math.round(deliver * 3600 / (7 * 60));
  console.log('\nExpected value (all calls followed, 15 % places, one call per 75 s; goods at base price, a man = 25 gold, a map piece = 450):');
  for (const t of [1, 2, 3]) {
    const ev = expectedValue(t, { reward: ZONE_TIERS[t].reward, prices });
    console.log(`  tier ${t} ×${ZONE_TIERS[t].reward}: ${ev.perEncounter} per encounter, ${ev.perPlace} per place, ≈ ${ev.perHour.toLocaleString('en')} gold / hour · a dispatch mission pays ${Math.round(deliver * ZONE_TIERS[t].reward)} (≈ ${Math.round(perHourMission * ZONE_TIERS[t].reward).toLocaleString('en')} / hour at one mission per 7 min)`);
  }
  const ev1 = expectedValue(1, { reward: 1, prices });
  check('node: discoveries pay less than missions', ev1.perHour < perHourMission * 0.6, `${ev1.perHour} vs ${perHourMission} gold / hour at tier I`);
  void MISSIONS;
}

if (NODE_ONLY) finish([]);

// ================================================================ browser part
const { chromium } = await import('playwright');
const { BASE, launchOpts } = await import('./_env.mjs');
const browser = await chromium.launch(launchOpts(['--autoplay-policy=no-user-gesture-required']));
const errors = [];
const Q = 'quality=low&dynres=0&portraits=0';

async function open(q, W = 1366, H = 768) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[pageerror] ${e.message}`));
  await page.goto(`${BASE}?${q}`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 400000, polling: 250 });
  const err = await page.evaluate(() => window.__error);
  if (err) { console.log('STARTUP ERROR', err); process.exit(1); }
  return { ctx, page, ev: (fn, a) => page.evaluate(fn, a) };
}
async function newCareer(page) {
  await page.evaluate(() => { const g = window.__game; g.renderer.setAnimationLoop(null); localStorage.removeItem('tof.save.v1'); const m = g.hud.menu; m._go('captain'); m._start(); });
  await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 60000 });
}

console.log('\n=== browser: a career ===');
if (!process.argv.includes('--shots-only')) {
  const { ctx, page, ev } = await open(Q);
  await newCareer(page);
  // the HUD and celebrations stepped by hand; no traffic; prologue skipped (it is tested below by forcing its step)
  await ev(() => {
    const g = window.__game;
    g.hud.hints._proAct('skip');
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
    window.__step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.step(dt); g.hud.update(dt); g.hud.celebrations.advance(dt); g.input.endFrame(); } };
  });
  const info = await ev(() => { const D = window.__game.discoveries; return { seed: D.state.seed, n: D.places.length, regions: D.regions().map(r => `${r.id} ${r.total}`) }; });
  check('career: places drawn for this career', info.n >= 25, `seed ${info.seed} · ${info.n} places · ${info.regions.join(', ')}`);

  // gating: combat, storm, prologue → no sailing time counted, no call
  const gate = await ev(() => {
    const g = window.__game, D = g.discoveries, out = {};
    const run = () => { const t0 = D.sailT; window.__step(60, 0.1); return +(D.sailT - t0).toFixed(1); };
    out.calm = run();
    g.audio.combat = 0.6; out.combat = run(); g.audio.combat = 0;
    const cell = g.weatherZones.zones.find(w => w.kind === 'storm'), keep = { x: cell.x, z: cell.z, vx: cell.vx, vz: cell.vz };
    Object.assign(cell, { x: g.player.position.x, z: g.player.position.z, vx: 0, vz: 0 }); out.storm = run(); out.stormKind = g.player.weatherKind; Object.assign(cell, keep);
    const goals = g.hud.hints.goal(), step = goals?.step; if (goals) goals.step = 'p-sail'; out.prologue = run(); if (goals) goals.step = step;
    const h = g.spawnShip({ type: 'sloop', faction: 'pirate', x: g.player.position.x + 600, z: g.player.position.z, heading: 0 }); h.hostile = true;
    out.hostile = run(); g.removeShip(h);
    out.calls = D.state.calls;
    return out;
  });
  check('gating: sailing time counts in calm water only (fight, storm, prologue, hostile sail stop it)', gate.calm > 5 && gate.combat === 0 && gate.storm === 0 && gate.prologue === 0 && gate.hostile === 0, JSON.stringify(gate));

  // every encounter kind: called, marked, reached, rewarded, celebrated once, journaled
  for (const kind of ['barrels', 'castaways', 'bottle', 'smugglers', 'derelict']) {
    const r = await ev(kind => {
      const g = window.__game, D = g.discoveries, h = g.hud, s = g.state, p = g.player;
      for (let i = 0; i < 40; i++) { h.celebrations.advance(1); }   // clear any celebration in progress
      h.celebrations.queue.length = 0; h.celebrations.pending.length = 0;
      s.cargo = {}; s.food = 20; p.crew = Math.min(p.crew, (p.crewMax || 60) - 6); s.crew = p.crew; p.hull = p.hullMax * 0.8;
      const before = { gold: s.gold, crew: p.crew, food: s.food, hull: p.hull, cargo: JSON.stringify(s.cargo), pieces: s.treasure?.pieces || 0, sighted: Object.keys(D.state.sighted).length };
      D.enc = null; const e = D.force(kind);
      if (!e) return { ok: false, why: 'no spot' };
      const dist = Math.hypot(e.x - p.position.x, e.z - p.position.z);
      window.__step(1);
      const mark = D.marker && D.marker.enc && D.marker.kind === kind, fm = h.compass.findmark?.getAttribute('visibility');
      const art = D.art.counts()[kind], gulls = D.art.counts().gulls;
      const cry = h.toasts.log[0]?.text || '';
      let res = null; const off = g.events.on('encounter:resolved', d => { res = d; });
      p.teleport(e.x - 20, e.z, p.heading);
      window.__step(2);
      off?.();
      const cel = [h.celebrations.current, ...h.celebrations.queue, ...h.celebrations.pending].filter(Boolean).filter(c => c.tag === 'encounter:resolved' || c.tag === 'treasure:piece');
      const live = [...document.querySelectorAll('#hud .toasts .toast:not(.out)')].map(t => t.textContent);
      const jr = h.toasts.log.slice(0, 3).map(l => l.text);
      const after = { gold: s.gold, crew: p.crew, food: s.food, hull: p.hull, cargo: JSON.stringify(s.cargo), pieces: s.treasure?.pieces || 0, sighted: Object.keys(D.state.sighted).length };
      return { ok: true, dist: Math.round(dist), mark, fm, art, gulls, cry, res: res && { kind: res.kind, gold: res.gold, goods: res.goods, men: res.men, food: res.food, piece: res.piece, reveal: res.reveal, hull: res.hull, title: res.title, celebrate: res.celebrate },
        cel: cel.map(c => c.title), toastEcho: live.some(t => jr.slice(0, 1).some(j => t.includes(j.slice(0, 30)))), journal: jr[0], before, after, enc: !!D.enc, count: D.state.counts[kind] || 0 };
    }, kind);
    if (!r.ok) { check(`encounter ${kind}`, false, r.why); continue; }
    const changed = JSON.stringify(r.before) !== JSON.stringify(r.after);
    check(`encounter ${kind}: sighted ${r.dist} m off, marked (compass, minimap), drawn`, r.mark && r.fm === 'visible' && r.art === 1 && r.gulls > 0 && /^Lookout: /.test(r.cry), `${r.cry}`);
    check(`encounter ${kind}: reached, outcome applied, counted`, r.res?.kind === kind && changed && !r.enc && r.count >= 1, `${r.journal} · ${JSON.stringify(r.res)}`);
    check(`encounter ${kind}: celebrated once, told once (journal, no toast)`, r.cel.length === 1 && !r.toastEcho, `celebrations: ${r.cel.join(' | ') || 'none'}`);
  }

  // a place: called out, marked, visited, rewarded, celebrated, on the map, counted in its region; save / load
  const pl = await ev(() => {
    const g = window.__game, D = g.discoveries, h = g.hud, p = g.player;
    for (let i = 0; i < 40; i++) h.celebrations.advance(1);
    h.celebrations.queue.length = 0; h.celebrations.pending.length = 0;
    D.enc = null;
    // the places are drawn per career: the wreck standing farthest from any other place, so that no neighbour is
    // called out or marked instead of it
    const alone = x => Math.min(...D.places.filter(o => o !== x).map(o => Math.hypot(o.x - x.x, o.z - x.z)));
    const q = D.places.filter(x => x.kind === 'wreck' && !D.state.found[x.id]).sort((a, b) => alone(b) - alone(a))[0] || D.places[0];
    // sail towards it from 700 m out, along its anchorage line, the director running
    const ox = q.ax - q.x, oz = q.az - q.z, ol = Math.hypot(ox, oz) || 1;
    p.teleport(q.x + ox / ol * 700, q.z + oz / ol * 700, Math.atan2(-ox, oz));
    D.sailT = 0; D._last = -100; D._next = 1e9; D.state.sighted[q.id] = 0; delete D.state.sighted[q.id];
    window.__step(3, 0.1);
    const sighted = !!D.state.sighted[q.id], cry = h.toasts.log.find(l => /^Lookout: /.test(l.text))?.text, marker = D.marker?.id === q.id;
    const reg0 = D.regions().find(r => r.id === q.region);
    let found = null; const off = g.events.on('discovery:found', d => { found = d; });
    const gold0 = g.state.gold;
    p.teleport(q.ax, q.az, p.heading); window.__step(2);
    off?.();
    const reg1 = D.regions().find(r => r.id === q.region);
    const cel = [h.celebrations.current, ...h.celebrations.queue, ...h.celebrations.pending].filter(Boolean).filter(c => c.tag === 'discovery:found').map(c => c.title);
    const live = [...document.querySelectorAll('#hud .toasts .toast:not(.out)')].map(t => t.textContent);
    // world map: the place's name, its region's percentage
    g.worldMap.open(); g.worldMap.view.zoom = 1; g.worldMap.draw();
    const labels = g.worldMap._labels.map(l => l.text), hits = g.worldMap._hits.map(x => x.html);
    g.worldMap.close();
    return { id: q.id, name: q.name, sighted, cry, marker, found: found && { kind: found.kind, gold: found.gold, regionPct: found.regionPct }, gold: g.state.gold - gold0, reg0: reg0.found, reg1: reg1.found, pct: reg1.pct,
      cel, toast: live.some(t => t.includes('Charted')), journal: h.toasts.log[0]?.text, onMap: labels.includes(q.name), regionOnMap: labels.some(l => l.startsWith(`${reg1.pct}% explored`)), hit: hits.some(x => x.includes(q.name)), explored: D.explored() };
  });
  check('place: called out by the lookout when in range, marked', pl.sighted && pl.marker && /^Lookout: /.test(pl.cry || ''), `sighted ${pl.sighted}, marked ${pl.marker} · ${pl.cry}`);
  check('place: visited at its anchorage, rewarded, counted in its region', pl.found?.kind && pl.reg1 === pl.reg0 + 1 && pl.found.regionPct === pl.pct, `${pl.journal} · region ${pl.reg0} → ${pl.reg1} (${pl.pct} %) · overall ${pl.explored.pct} %`);
  check('place: celebrated once, told once', pl.cel.length === 1 && !pl.toast, pl.cel.join(' | '));
  check('place: written on the world map with its region\'s percentage', pl.onMap && pl.regionOnMap && pl.hit, `${pl.name}`);

  // save / load keeps the seed and what was found; a new career draws other places
  const sl = await ev(() => {
    const g = window.__game, D = g.discoveries;
    const before = { seed: D.state.seed, found: Object.keys(D.state.found).sort().join(','), first: D.places.slice(0, 3).map(p => p.id + p.name).join('|'), counts: JSON.stringify(D.state.counts) };
    const ok = g.ports.save?.() ?? false;
    D.state.seed = 1; D.state.found = {};   // garbage, replaced by the load
    const raw = JSON.parse(localStorage.getItem('tof.save.v1'));
    for (const k of Object.keys(g.state)) delete g.state[k];
    Object.assign(g.state, raw.state); g.events.emit('game:loaded', {});
    const after = { seed: D.state.seed, found: Object.keys(D.state.found).sort().join(','), first: D.places.slice(0, 3).map(p => p.id + p.name).join('|'), counts: JSON.stringify(D.state.counts) };
    // an old save without the field: recreated
    const old = { ...raw.state }; delete old.discoveries;
    for (const k of Object.keys(g.state)) delete g.state[k];
    Object.assign(g.state, old); g.events.emit('game:loaded', {});
    const oldOk = !!g.state.discoveries?.seed && g.discoveries.places.length > 20;
    for (const k of Object.keys(g.state)) delete g.state[k];
    Object.assign(g.state, raw.state); g.events.emit('game:loaded', {});
    return { ok, before, after, oldOk };
  });
  check('save / load: same seed, same places, same finds', sl.ok && JSON.stringify(sl.before) === JSON.stringify(sl.after), `seed ${sl.after.seed} · found ${sl.after.found}`);
  check('old save without discoveries: recreated', sl.oldOk);
  const nc = await ev(() => {
    const g = window.__game, D = g.discoveries, a = D.places.map(p => [p.x, p.z]), seed = D.state.seed;
    g.events.emit('game:new', {}); g.hud.hints._proAct('skip');
    const b = D.places.map(p => [p.x, p.z]);
    const same = a.filter(([x, z]) => b.some(([u, v]) => Math.hypot(u - x, v - z) < 60)).length;
    return { seed, seed2: D.state.seed, n: a.length, same, found: Object.keys(D.state.found).length };
  });
  check('a new career draws other places', nc.seed !== nc.seed2 && nc.same <= nc.n * 0.2 && nc.found === 0, `${nc.same} of ${nc.n} places shared`);

  // rhythm: a long stretch of sailing in open water (the ship moved by hand, the director running); calls ignored, then
  // every call followed (the ship detours to the mark)
  for (const follow of [false, true]) {
    const r = await ev(({ minutes, follow }) => {
      const g = window.__game, D = g.discoveries, p = g.player, isl = g.islands, s = g.state;
      D._reset(); D.enc = null; g.hud.hints.allowed = false;
      const calls = [], got = { gold: 0, men: 0, food: 0, goods: 0, pieces: 0, places: 0, encounters: 0 };
      let lost = 0; const miss0 = D.misses; const offs = [g.events.on('encounter:lost', () => lost++), g.events.on('discovery:sighted', () => { calls.push(D.sailT); }), g.events.on('encounter:resolved', d => { got.encounters++; got.men += d.men || 0; got.food += d.food || 0; got.pieces += d.piece ? 1 : 0; got.goods += Object.values(d.goods || {}).reduce((a, b) => a + b, 0); }),
        g.events.on('discovery:found', () => { got.places++; })];
      const gold0 = s.gold; let h = p.heading, x = p.position.x, z = p.position.z;
      const speed = 13, dt = 0.25, steps = minutes * 60 / dt, clear = (x, z, hh, d) => { for (let k = 1; k <= 6; k++) if (isl.getTerrainHeight(x + Math.sin(hh) * d * k / 6, z - Math.cos(hh) * d * k / 6) > -7) return false; return Math.abs(x + Math.sin(hh) * d) < 7400 && Math.abs(z - Math.cos(hh) * d) < 7400; };
      // the rhythm is that of the open sea, and the hand-made helmsman steers by the next 300 m only: caught turning on
      // the spot in a bay or against a shoal (less than a third of the way made good in 15 s), he is put back in open
      // water, 700 m clear all round
      const open = (X, Z) => { for (let k = 0; k < 16; k++) if (!clear(X, Z, k * Math.PI / 8, 700)) return false; return true; };
      let ox = x, oz = z, moved = 0;
      for (let i = 0; i < steps; i++) {
        if (i % 60 === 0 && i) {
          if (Math.hypot(x - ox, z - oz) < speed * 5) { for (let k = 0; k < 4000; k++) { const X = (Math.random() - 0.5) * 9000, Z = (Math.random() - 0.5) * 9000; if (open(X, Z)) { x = X; z = Z; moved++; break; } } }
          ox = x; oz = z;
        }
        if (i % 2400 === 0 && i) h = Math.random() * Math.PI * 2;   // a new course every 10 min: not two hours along one coast
        s.cargo = {}; s.food = 10; p.crew = Math.min(p.crew, (p.crewMax || 60) - 4); s.crew = p.crew;   // room aboard
        let want = h;
        const m = D.marker;
        if (follow && m) { const tg = m.enc ? m : (D.place(m.id) ? { x: D.place(m.id).ax, z: D.place(m.id).az } : m); want = Math.atan2(tg.x - x, -(tg.z - z)); }
        if (!clear(x, z, want, 300)) { let k = 1; while (k < 24 && !clear(x, z, want + k * 0.26, 300) && !clear(x, z, want - k * 0.26, 300)) k++; want = clear(x, z, want + k * 0.26, 300) ? want + k * 0.26 : want - k * 0.26; }
        h = want; x += Math.sin(h) * speed * dt; z -= Math.cos(h) * speed * dt;
        p.position.x = x; p.position.z = z; p.heading = h;
        g.time += dt; D.update(dt);
      }
      offs.forEach(o => o?.());
      const gaps = calls.slice(1).map((t, i) => t - calls[i]);
      return { moved, lost, misses: D.misses - miss0, calls: calls.length, mean: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0, min: Math.min(...gaps), max: Math.max(...gaps), sailT: D.sailT, gold: s.gold - gold0, got };
    }, { minutes: MINUTES, follow });
    const tag = follow ? 'every call followed' : 'calls ignored';
    console.log(`  rhythm (${tag}): ${r.calls} calls (${r.lost} lost, ${r.misses} spawn retries, ${r.moved} times put back in open water) in ${(r.sailT / 60).toFixed(0)} min of calm sailing, mean interval ${r.mean.toFixed(0)} s (min ${r.min.toFixed(0)}, max ${r.max.toFixed(0)}) · ${r.gold} gold, ${JSON.stringify(r.got)}`);
    check(`rhythm (${tag}): one call every 60–90 s on average`, r.mean >= 55 && r.mean <= 100, `mean ${r.mean.toFixed(0)} s over ${r.calls} calls`);
    if (follow) check('rhythm (every call followed): gold per hour below the missions\'', r.gold / (r.sailT / 3600) < 4000, `${Math.round(r.gold / (r.sailT / 3600))} gold / hour + ${r.got.men} men, ${r.got.food} provisions, ${r.got.goods} goods, ${r.got.pieces} map pieces`);
  }
  await ctx.close();
}

// ================================================================ captures
if (SHOTS) {
  fs.mkdirSync(SHOTS, { recursive: true });
  console.log(`\n=== captures → ${SHOTS} ===`);
  const kinds = (arg('--kinds') || 'wreck,cove,beacon,rock,barrels,castaways,bottle,smugglers,derelict').split(',');
  const TODS = { day: 11, dusk: 18.1, night: 21.5 }, tods = (arg('--tods') || 'day,dusk,night').split(',');
  const snap = async (page, file) => {
    await page.evaluate(() => { const g = window.__game; g.renderer.setAnimationLoop(null); for (let i = 0; i < 3; i++) { g.frame(); g.hud?.update(0); } });
    await page.screenshot({ path: `${SHOTS}/${file}` });
  };
  for (const [si, [Wd, Ht]] of SIZES.entries()) {
    for (const [tod, tag] of (si === 0 ? tods : tods.filter(t => t === 'day')).map(t => [TODS[t], t])) {
      const { ctx, page } = await open(`shot=discoveries&kind=wreck&tod=${tod}&frozen=1&quality=medium&dynres=0&portraits=0`, Wd, Ht);
      for (const k of kinds) for (const view of tag === 'day' ? ['sight', 'close'] : ['sight']) {
        await page.evaluate(([k, v]) => window.__game.stageDiscovery(k, v), [k, view]);
        await snap(page, `${Wd}x${Ht}-${tag}-${k}-${view}.png`);
      }
      if (tag === 'day') {
        // the marker on the compass and the minimap (crop of the bottom of the screen) and the large chart
        await page.evaluate(() => window.__game.stageDiscovery('barrels', 'sight'));
        await snap(page, `${Wd}x${Ht}-marker.png`);
        for (const [sel, nm] of [['#hud .compass-wrap', 'compass'], ['#hud .chart', 'minimap']]) {
          const r = await page.evaluate(sel => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && { x: b.left, y: b.top, width: b.width, height: b.height }; }, sel);
          if (r) await page.screenshot({ path: `${SHOTS}/${Wd}x${Ht}-marker-${nm}.png`, clip: r });
        }
        await page.evaluate(() => { const g = window.__game, D = g.discoveries; let i = 0; for (const p of D.places) { if (i++ % 3 === 0) D.state.found[p.id] = { year: 1660, month: 6, day: 1 + (i % 20) }; else if (i % 3 === 1) D.state.sighted[p.id] = 1; } g.worldMap.open(); g.worldMap.draw(); });
        await page.waitForTimeout(1500); await page.evaluate(() => window.__game.worldMap.draw());
        await page.screenshot({ path: `${SHOTS}/${Wd}x${Ht}-worldmap.png` });
        await page.evaluate(() => { const m = window.__game.worldMap; m.view.zoom = 2.4; m.view.cx = 3000; m.view.cz = 1500; m.draw(); });
        await page.screenshot({ path: `${SHOTS}/${Wd}x${Ht}-worldmap-zoom.png` });
      }
      await ctx.close();
      console.log(`  ${Wd}x${Ht} ${tag} done`);
    }
  }
}

await browser.close();
finish(errors);

function finish(errs) {
  check('zero console errors', !errs.length, errs.slice(0, 5).join(' | '));
  const f = results.filter(r => !r.ok);
  console.log(`\n${results.length - f.length}/${results.length} passed`);
  process.exit(f.length ? 1 : 0);
}
