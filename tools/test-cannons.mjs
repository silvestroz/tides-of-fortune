// Cannon fire of the 27 ship types: as many gunports a side as half her guns, each at the muzzle of a gun drawn on her
// model, above the water, alike on both sides; every gun of a broadside goes off once, outward, with each kind of shot
// and never into her own hull; the guns that serve are spread along her when hands or guns are missing; a ship built
// before her file came takes her own model in the middle of a broadside (nothing thrown, lost or doubled; her fires,
// shot holes and struck colours go with her); a ship that has struck or sinks fires no more; four three-deckers
// firing both sides at once lose no gun; at 40 and 100 m the broadside strikes the hull of the ship aimed at; then
// battles of a minute between the types that are not base designs and the player.
// Usage: node tools/test-cannons.mjs [--table]     (dev server required, TOF_URL; TOF_SOFT=1 for software WebGL)
//        --table prints a line a type: ports, worst distance to a muzzle, height over the still sea, length of the ripple,
//        shots that strike a brig's and a frigate's hull. Exits 1 on failure.
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
const TABLE = process.argv.includes('--table');
let bad = 0;
const ok = (c, name, more = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? '  ' + more : ''}`); if (!c) bad++; };

const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
// the files of the ships that are not base designs wait until the page asks for them: their stand-ins are tested first
const BASE_SHIPS = ['sloop', 'schooner', 'brig', 'merchantman', 'frigate', 'galleon'], come = new Set(BASE_SHIPS), waiting = {};
await page.exposeFunction('__release', t => { come.add(t); for (const go of waiting[t] || []) go(); });
await page.route('**/data/ships/*.bin*', async r => {
  const t = /ships\/(\w+)\.bin/.exec(r.request().url())[1];
  if (!come.has(t)) await new Promise(go => (waiting[t] ||= []).push(go));
  await r.continue();
});
await page.goto(BASE + '?shot=overview&frozen=1&nohud=1&dynres=0&portraits=0', { timeout: 180000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
await page.evaluate(async () => {
  const g = window.__game, c = g.combat, T = window.T = {};
  g.renderer.setAnimationLoop(null);
  [T.kit, T.data, T.models, T.controls] = await Promise.all(['/src/ships/kit/kitShip.js', '/src/data/shipTypes.js', '/src/ships/shipModel.js', '/src/ships/playerController.js'].map(u => import(u)));
  let seed = 20261230; Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  T.guns = id => T.data.SHIP_TYPES[id].guns / 2;
  T.keep = new Set();                                    // the ships of the test: whatever the world sends besides leaves at once
  T.step = (n = 1) => { for (let i = 0; i < n; i++) { g.camera.position.set(2600, 40, 2600); for (const s of [...g.ships]) if (!T.keep.has(s)) g.removeShip(s); g.step(1 / 30); } };
  T.ship = (type, o = {}) => { const s = g.spawnShip({ type, faction: 'english', x: 2600, z: 2600, heading: 0.4, name: type, crew: 999, ...o }); T.keep.add(s); return s; };
  T.clear = () => { for (const s of [...g.ships]) g.removeShip(s); T.keep.clear(); while (c.b.n) c._killBall(0); c.q.n = 0; g.player = null; };
  T.sea = (wind, state) => { g.wind.speed = wind; g.ocean.seaState = state; };
  c.setTrafficTarget(0); c._updateTraffic = () => {}; c.noMagazine = true; g.wind.angle = 1.2; T.sea(9, 0.35); T.clear();
  // every gun as it goes off: the ship, the port, the balls born
  T.log = []; T.shots = []; const fire = c._fireGun;
  c._fireGun = function (ship, side, ...a) {
    const n0 = this.b.n, k0 = T.shots.length, B = this.b; fire.call(this, ship, side, ...a);
    const e = T.shots[k0]; if (!e) return;
    const out = [Math.cos(ship.heading) * side, Math.sin(ship.heading) * side]; let worst = 1;
    for (let i = n0; i < B.n; i++) { const x = B.vx[i] - ship.velocity.x, z = B.vz[i] - ship.velocity.z; worst = Math.min(worst, (x * out[0] + z * out[1]) / Math.hypot(x, z)); if (B.owner[i] !== ship) worst = -9; }
    const ports = ship.model.cannonPorts[side > 0 ? 'starboard' : 'port'], v = ship.position.clone(); let port = -1;
    let lift = 9;   // lifted over a crest, a ball leaves above her port
    ports.forEach((p, i) => { v.setFromMatrixPosition(p.matrixWorld); const up = e.y - v.y; if (Math.hypot(v.x - e.x, v.z - e.z) < 1e-3 && up > -1e-3 && up < lift) { lift = up; port = i; } });
    T.log.push({ ship, side: e.side, port, balls: B.n - n0, out: worst, t: g.time });
  };
  g.events.on('cannon:shot', e => T.shots.push({ side: e.side, x: e.position.x, y: e.position.y, z: e.position.z }));
  T.volley = (ship, side, ammo = 'round') => { T.log = []; T.shots = []; ship.reload[side] = 1; const sent = c.fireBroadside(ship, side, ammo); for (let i = 0; i < 130 && c.q.n; i++) T.step(); return { sent, log: T.log }; };
});

// ---- a ship built while her file was on its way takes her own model in the middle of a broadside
const swap = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, out = [], { kit, models } = T;
  for (const id of T.data.SHIP_IDS.filter(t => !T.data.BASE_IDS.includes(t))) {
    const s = T.ship(id, { faction: 'french' }), stand = s.model; T.step(10);
    const fire = c.igniteAt(s, s.position.x, s.position.y + 3, s.position.z, 1); g.fx.shotHole(s, s.position.clone().add({ x: 3, y: 1.5, z: 0 }));
    const waited = s.model === stand;
    await window.__release(id); while (kit.kitShipState(id) === 'coming') await new Promise(r => setTimeout(r, 10));
    let hold = true; const own = Object.getOwnPropertyDescriptor(stand, 'outdated').get; Object.defineProperty(stand, 'outdated', { configurable: true, get: () => !hold && own.call(stand) });
    while (!models.prepareShipGeometry(id, 'french')) models.stepShipBuilds(5);
    T.log = []; T.shots = []; s.reload.starboard = 1; c.fireBroadside(s, 'starboard', 'round'); const due = c.q.n; let thrown = '';
    for (let i = 0; i < 130 && !thrown; i++) { if (T.log.length >= Math.ceil(due / 3)) hold = false; try { T.step(); } catch (e) { thrown = e.message; } }
    hold = false; if (!thrown) T.step(2);
    const root = o => { while (o.parent) o = o.parent; return o; };
    const r = { id, waited, swapped: s.model !== stand, thrown, due, fired: T.log.length, left: c.q.n, ports: s.model.cannonPorts.starboard.length, want: T.guns(id), adrift: s.model !== stand && (fire.alive && root(fire.obj) !== g.scene || root(s._holeIM) !== g.scene) };
    out.push(r); T.clear();
  }
  return out;
});
const names = (list, f) => list.filter(f).map(r => r.id).join(', ');
ok(swap.every(r => r.waited && r.swapped), 'a ship takes her own model once her file is there', names(swap, r => !r.waited || !r.swapped));
ok(swap.every(r => !r.thrown), 'nothing is thrown when she takes it in the middle of a broadside', swap.filter(r => r.thrown).map(r => `${r.id}: ${r.thrown}`).join('; '));
ok(swap.every(r => r.fired === r.due && !r.left), 'nor is a gun lost', swap.filter(r => r.fired !== r.due).map(r => `${r.id} ${r.fired} of ${r.due}`).join(', '));
ok(swap.every(r => !r.adrift), 'her fires and shot holes go with her', names(swap, r => r.adrift));

// ---- ports: how many, where the muzzles are drawn, over the water, alike on both sides; every gun of a broadside
const types = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, out = [], heads = [0, 0.7, 1.9, Math.PI, -2.2, -0.9]; let turn = 0;
  for (const id of T.data.SHIP_IDS) {
    await T.kit.loadKitShips([id]);
    const want = T.guns(id), s = T.ship(id), { port, starboard } = s.model.cannonPorts, faults = [];
    const near = s.model.group.children[0].geometry, P = near.attributes.position.array, N = near.attributes.normal.array, C = near.attributes.color.array;
    // the face of a muzzle: iron, turned outward, a ring of vertices within a hand of each other
    const iron = []; for (let i = 0; i < P.length; i += 3) if (Math.abs(N[i]) > 0.8 && Math.max(C[i], C[i + 1], C[i + 2]) < 0.05) iron.push([P[i], P[i + 1], P[i + 2]]);
    let muzzle = 0;
    for (const [ports, k] of [[port, -1], [starboard, 1]]) for (const p of ports) {
      const a = p.position, close = iron.filter(v => v[0] * k > 0 && Math.hypot(v[1] - a.y, v[2] - a.z) < 0.42 && Math.abs(v[0] - a.x) < 0.8); let best = 9;
      for (const v of close) { const ring = close.filter(w => Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) < 0.26); if (ring.length < 8) continue; const m = [0, 1, 2].map(i => ring.reduce((t, w) => t + w[i], 0) / ring.length); best = Math.min(best, Math.hypot(m[0] - a.x, m[1] - a.y, m[2] - a.z)); }
      muzzle = Math.max(muzzle, best);
    }
    const mirror = port.every(p => starboard.some(q => Math.hypot(p.position.x + q.position.x, p.position.y - q.position.y, p.position.z - q.position.z) < 1e-3));
    let ripple = 0, over = 9, own = 0;
    for (const ammo of ['round', 'chain', 'grape']) for (const side of ['port', 'starboard']) {
      s.teleport(2600, 2600, heads[turn++ % heads.length]); s.sailSetting = 1; T.step(45); c.stats.hits = 0;
      const { log } = T.volley(s, side, ammo), pellets = ammo === 'grape' ? 4 : 1;
      if (log.length !== want || new Set(log.map(l => l.port)).size !== want || log.some(l => l.port < 0 || l.balls !== pellets || l.side !== side || !(l.out > 0.95))) faults.push(`${ammo} ${side}: ${log.length} fired of ${want}`);
      if (log.length) ripple = Math.max(ripple, log.at(-1).t - log[0].t);
      T.step(40); own += c.stats.hits; while (c.b.n) c._killBall(0);
    }
    for (const p of starboard) over = Math.min(over, p.position.y - s.model.sink);
    // short of hands, or guns overboard: that many go off, each port once, over the whole length of her
    for (const short of ['hands', 'guns']) for (const k of [0.25, 0.5, 0.75]) {
      const m = Math.max(1, Math.round(want * k)); s.crew = short === 'hands' ? m * 2 : 999; s.guns = short === 'guns' ? m * 2 : s.spec.guns; const { log } = T.volley(s, 'starboard');
      const z = log.map(l => starboard[l.port]?.position.z), all = starboard.map(p => p.position.z), L = Math.max(...all) - Math.min(...all);
      if (log.length !== m || new Set(log.map(l => l.port)).size !== m || m >= 4 && Math.max(...z) - Math.min(...z) < 0.6 * L) faults.push(`${short} for ${m} guns: ${log.length} fired`);
    }
    out.push({ id, want, port: port.length, starboard: starboard.length, muzzle, mirror, over, ripple, own, faults }); T.clear();
  }
  return out;
});
ok(types.every(t => t.port === t.want && t.starboard === t.want), 'half her guns in ports on each side', types.filter(t => t.port !== t.want || t.starboard !== t.want).map(t => `${t.id} ${t.port}/${t.starboard} for ${t.want}`).join(', '));
ok(types.every(t => t.muzzle < 0.4), 'every port is at the muzzle of a gun', types.reduce((a, t) => t.muzzle > a.muzzle ? t : a).id + ' ' + Math.max(...types.map(t => t.muzzle)).toFixed(2) + ' m at worst');
ok(types.every(t => t.mirror), 'both sides alike', names(types, t => !t.mirror));
ok(types.every(t => t.over > 0.6), 'over the still sea', types.reduce((a, t) => t.over < a.over ? t : a).id + ' ' + Math.min(...types.map(t => t.over)).toFixed(2) + ' m at worst');
ok(types.every(t => !t.faults.length), 'every gun goes off once, outward, whatever the shot, the heading and the hands', types.filter(t => t.faults.length).map(t => `${t.id}: ${t.faults[0]}`).join('; '));
ok(types.every(t => !t.own), 'no ship strikes herself', names(types, t => t.own));
ok(types.every(t => t.ripple < 3.6), 'the longest broadside', Math.max(...types.map(t => t.ripple)).toFixed(1) + ' s');

// ---- silent once struck or sinking, also when it comes in the middle of a broadside; the greatest fire there can be
const end = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, out = {}; await T.kit.loadKitShips(['threedecker']);
  for (const [k, act] of [['struck', s => c.strike(s)], ['sinking', s => c.startSinking(s)]]) {
    let s = T.ship('threedecker'); T.step(5); act(s); const r = T.volley(s, 'port'); out[k] = r.sent || r.log.length; T.clear();
    s = T.ship('threedecker'); T.step(5); T.log = []; T.shots = []; c.fireBroadside(s, 'port'); T.step(15); act(s); const n = T.log.length; T.step(110); out[k + 'Late'] = T.log.length - n; T.clear();
  }
  const four = [0, 1, 2, 3].map(i => T.ship('threedecker', { x: 2600 + i * 600 })); T.step(5); T.log = []; T.shots = [];
  for (const s of four) for (const side of ['port', 'starboard']) c.fireBroadside(s, side); T.step(130); out.four = T.log.length; T.clear();
  return out;
});
ok(!end.struck && !end.sinking, 'neither a struck nor a sinking ship fires');
ok(!end.struckLate && !end.sinkingLate, 'nor finishes the broadside she had begun', `${end.struckLate} guns after striking, ${end.sinkingLate} after`);
ok(end.four === 288, 'four three-deckers firing both sides together lose no gun', `${end.four} of 288`);

// ---- the broadside strikes: a brig and a frigate abeam, a slight sea and a fresh one (the sea, the ships and the guns alone)
const aim = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, out = {}, dt = 1 / 30, fx = g.fx; await T.kit.loadKitShips(T.data.SHIP_IDS); g.fx = null;
  let hull = 0, from = null; const off = g.events.on('cannon:hit', e => { if (e.attacker === from && e.part !== 'sails') hull++; });
  const step = () => { g.time += dt; g.ocean.update(dt, g.time); c.update(dt, g.time); for (const s of g.ships) s.update(dt, g.time); g.camera.position.set(g.ships[0].position.x, 60, g.ships[0].position.z); };
  for (const id of T.data.SHIP_IDS) for (const mark of ['brig', 'frigate']) {
    const a = from = T.ship(id), b = T.ship(mark, { faction: 'spanish', x: 2800 }); let balls = 0; hull = 0;
    for (let k = 0; k < 16 || balls < 120; k++) {
      const h = k * 1.1, side = k % 2 ? 'port' : 'starboard', sg = k % 2 ? -1 : 1, d = k % 4 < 2 ? 40 + (a.beam + b.beam) / 2 : 100; T.sea(...(k % 8 < 4 ? [9, 0.35] : [12, 0.65]));
      b.hull = b.hullMax = 1e6; b.sails = 1; a.hull = a.hullMax; a.crew = b.crew = 999; a.reload[side] = 1;
      a.teleport(2600 + k % 7 * 9, 2600, h); for (const s of [a, b]) s.speed = s.spec.maxSpeed * 0.3;
      const place = () => { b.position.x = a.position.x + Math.cos(h) * sg * d; b.position.z = a.position.z + Math.sin(h) * sg * d; b.heading = a.heading = h; };
      b.teleport(a.position.x + Math.cos(h) * sg * d, a.position.z + Math.sin(h) * sg * d, h); for (let i = 0; i < 40; i++) { place(); step(); } place();
      c.fireBroadside(a, side, 'round'); balls += c.q.n; for (let i = 0; i < 200 && (c.q.n || c.b.n); i++) step();
    }
    (out[id] ||= {})[mark] = hull / balls; T.clear();
  }
  g.fx = fx; off?.(); T.sea(9, 0.35); return out;
});
const mean = k => Object.values(aim).reduce((t, a) => t + a[k], 0) / Object.keys(aim).length, weak = k => Object.entries(aim).reduce((a, b) => b[1][k] < a[1][k] ? b : a);
for (const [k, all, each] of [['brig', 0.33, 0.17], ['frigate', 0.33, 0.17]])
  ok(mean(k) > all && weak(k)[1][k] > each, `at 40 and 100 m the shot strikes the hull of a ${k}`, `${(mean(k) * 100).toFixed(0)} % over the 27 types, ${weak(k)[0]} ${(weak(k)[1][k] * 100).toFixed(0)} % at least`);

// ---- a minute of battle, seven types at a time, the player among them
const war = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, rest = T.data.SHIP_IDS.filter(t => !T.data.BASE_IDS.includes(t)), fired = {}, out = { thrown: '', self: 0, onPlayer: 0 };
  await T.kit.loadKitShips(rest);
  g.events.on('cannon:fire', e => { fired[e.ship.type] = (fired[e.ship.type] || 0) + 1; });
  g.events.on('cannon:hit', e => { if (e.attacker === e.target) out.self++; if (e.target === g.player) out.onPlayer++; });
  for (let part = 0; part < 3; part++) {
    const p = g.player = T.ship('frigate', { isPlayer: true, name: 'Merry Wren', crew: 220 }); p.controller = new T.controls.PlayerController(g, p); p.hull = p.hullMax = 4000; g.cameraRig.follow(p);
    const fleet = rest.slice(part * 7, part * 7 + 7).map((type, i) => { const s = c.spawnAI({ type, faction: i % 2 ? 'english' : 'spanish', role: 'patrol', x: p.position.x + (i % 2 ? -60 : 190) + i * 12, z: p.position.z + (i - 3) * 110, heading: i % 2 ? 0 : Math.PI, sailSetting: 0.6, name: `${type} ${i}`, crew: T.data.SHIP_TYPES[type].crew }); s.ai.fearless = true; s.hull = s.hullMax *= 6; T.keep.add(s); return s; });
    fleet.forEach((s, i) => s.ai.setTarget(i % 2 ? fleet[i - 1] : i % 4 ? fleet[i + 1] || p : p));
    try { for (let i = 0; i < 1800; i++) { T.step(); if (i % 60 === 0) for (const side of ['port', 'starboard']) if (c.aimTarget(p, side)) c.fireBroadside(p, side); } } catch (e) { out.thrown ||= e.message; }
    T.clear();
  }
  out.silent = rest.filter(t => !fired[t]); return out;
});
ok(!war.thrown, 'three battles of a minute without an exception', war.thrown);
ok(war.silent.length < 4 && war.onPlayer > 0 && !war.self, 'the types fire, the player is hit, nobody hits herself', war.silent.length ? `never had a target: ${war.silent.join(', ')}` : '');
ok(!errors.length, 'no console error', [...new Set(errors)].join(' | '));
if (TABLE) console.table(Object.fromEntries(types.map(t => [t.id, { 'guns a side': t.want, port: t.port, starboard: t.starboard, 'muzzle m': +t.muzzle.toFixed(2), 'over the sea m': +t.over.toFixed(2), 'ripple s': +t.ripple.toFixed(2), 'brig %': Math.round(aim[t.id].brig * 100), 'frigate %': Math.round(aim[t.id].frigate * 100) }])));
console.log(bad ? `FAIL (${bad})` : 'PASS');
await browser.close();
process.exit(bad ? 1 : 0);
