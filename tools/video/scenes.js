// The scenes of the presentation videos, one entry per clip, run in the page by tools/video/shoot.mjs.
//   q       address of the showcase (src/shots/)     n  pictures kept (30 a second)     pre  pictures played before
//   run(R)  stages the scene; R.before(k, dt) is called before each picture (k < 0 during `pre`)
// Camera keys `rel`: metres in the ship's own frame, x to starboard, y up, z astern.
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const FILM = 'quality=ultra&dynres=0&pr=1&telemetry=0&nohud=1';

// a place in town: the set alone, centred, a slow push towards the people in it
const stage = ({ g }, rec) => {
  const st = g.ports.stage.cur, cam = st.camera, dir = st.look.clone().sub(st.base), b0 = st.base.clone();
  cam.setViewOffset = () => cam.clearViewOffset(); cam.clearViewOffset(); st._w = 0;
  rec.before = k => { st.base.copy(b0).addScaledVector(dir, 0.3 + 0.12 * (k + 12) / 102); };
};

window.__scenes = {
  // trailer ------------------------------------------------------------------------------------------------------
  s01_open: { q: `shot=sky&tod=18.25&${FILM}`, n: 180, pre: 3, run({ g, ...R }, rec) {
    // a galleon crossing the sun's path on the water, the title over the empty sky on her left
    const L = g.sky.sunDir, n = Math.hypot(L.x, L.z), sx = L.x / n, sz = L.z / n, cx = -2600, cz = 2400, s = g.ships[0];
    s.position.x = cx + sx * 150; s.position.z = cz + sz * 150;
    s.heading = Math.atan2(sz, sx) + Math.PI + 0.3; s.desiredHeading = s.heading; g.wind.angle = s.heading + 0.75;
    s.position.x -= Math.sin(s.heading) * 20; s.position.z += Math.cos(s.heading) * 20;
    // the sparks of the sun's path are cells of 0.8 m, plates when they float right under the lens: none here
    let done = 0; g.scene.traverse(o => { const m = o.material; if (m?.fragmentShader?.includes('min( flecks, 2.2 )')) { m.fragmentShader = m.fragmentShader.replace('min( flecks, 2.2 )', '0.0'); m.needsUpdate = true; done++; } }); if (!done) throw new Error('s01: sun path not found');
    const a = 0.3, lx = sx * Math.cos(a) + sz * Math.sin(a), lz = sz * Math.cos(a) - sx * Math.sin(a);
    rec.before = k => { const u = ease((k + 3) / 183), d = u * 10; g.cameraRig.setShot({ position: [cx + sx * d, 4.2 + 5.3 * u, cz + sz * d], lookAt: [cx + lx * 400, 34, cz + lz * 400], fov: 46 }); };
  } },
  s02_hero: { q: `shot=sailing&tod=17.6&${FILM}`, n: 180, pre: 2, run({ g }) {
    g.cameraRig.setShotPath([
      { position: [-30, 3, -50], lookAt: [0, 11, -4], fov: 46 }, { position: [-44, 6, -12], lookAt: [0, 11, 0], fov: 46 }, { position: [-40, 14, 34], lookAt: [0, 9, -2], fov: 46 }], { duration: 6.1, relativeTo: g.player });
  } },
  s03_dolphins: { q: `shot=sealife&kind=dolphins&tod=17.4&${FILM}`, n: 105, pre: 6, run({ g }) {
    g.cameraRig.setShotPath([{ position: [-42, 3.2, -28], lookAt: [-6, 6, -2], fov: 40 }, { position: [-44, 3.6, -8], lookAt: [-6, 6, 0], fov: 40 }], { duration: 3.8, relativeTo: g.player });
  } },
  s04_battle: { q: `shot=combat&tod=17.4&${FILM}`, n: 270, pre: 60, run({ g }, rec) {
    const c = g.combat, p = g.player, e = g.ships.find(s => s !== p);
    c.strike = () => {}; e.struck = false; e.hull = e.hullMax * 0.8; e.crew = 220; e.listing = 0;
    const fire = (s, side) => { s.crew = Math.max(s.crew, 180); s.reload[side] = 1; c.fireBroadside(s, side, 'round'); };
    const at = { 4: [p, 'starboard'], 40: [e, 'port'], 70: [e, 'port'], 108: [p, 'starboard'], 172: [p, 'starboard'], 190: [e, 'port'] };
    rec.before = k => {
      if (at[k]) fire(...at[k]);
      const a = p.position, b = e.position, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, rig = g.cameraRig;
      if (k < 60) { const u = (k + 60) / 120; rig.setShot({ position: [a.x - 40 + 8 * u, 17, a.z + 70 - 8 * u], lookAt: [a.x + 46, 10, a.z - 24], fov: 48 }); }
      else if (k < 165) { const u = (k - 60) / 105; rig.setShot({ position: [b.x - 46, 7 + 3 * u, b.z + 34 - 16 * u], lookAt: [b.x, 11, b.z - 3], fov: 50 }); }
      else { const u = (k - 165) / 105; rig.setShot({ position: [mx - 118 + 10 * u, 19 + 4 * u, mz + 84], lookAt: [mx - 14, 11, mz - 8], fov: 46 }); }
    };
  } },
  s05_sink: { q: `shot=combat&view=sink&tod=17.6&${FILM}`, n: 150, pre: 3, run({ g }, rec) {
    const e = g.ships.find(s => s !== g.player), x = e.position.x, z = e.position.z;
    g.player.position.x -= 500; g.ocean.seaState = 0.85;
    rec.before = k => { const u = ease((k + 3) / 153); g.cameraRig.setShot({ position: [x - 58 - 4 * u, 21 - 3 * u, z + 40 - 24 * u], lookAt: [x + 2, 9, z - 2], fov: 50 }); };
  } },
  s06_storm: { q: `shot=sailing&weather=storm&tod=16.5&${FILM}`, n: 150, pre: 5, run({ g }, rec) {
    const npc = g.ships.find(s => s !== g.player); g.removeShip(npc); g.ocean.seaState = 1;
    g.cameraRig.setShotPath([{ position: [-34, 5, -46], lookAt: [0, 10, 0], fov: 48 }, { position: [-46, 7, -18], lookAt: [0, 10, 0], fov: 48 }], { duration: 5.2, relativeTo: g.player });
    rec.before = k => { g.ocean.seaState = 1; if (k === 44 || k === 112) g.sky.lightning.strike(g.camera, { dist: 2200, angle: k === 44 ? -0.3 : 0.35 }); };
  } },
  s07_duel: { q: `shot=duel&tod=17.3&${FILM}`, n: 165, pre: 3, run({ g }, rec) {
    const d = g.duel, s = d.sim; d._freezeSim = false; s.aiEnabled = true; s.player.hp = s.player.maxHp = s.enemy.hp = s.enemy.maxHp = 12;
    const ai = new s.ai.constructor(s, s.player, 0.62); ai.aggr *= 2.4; s.ai.aggr *= 1.8;
    rec.before = (k, dt) => { ai.update(dt); };
  } },
  s08_port: { q: `shot=islands&view=port&tod=15.5&${FILM}`, n: 150, pre: 3, run({ g }, rec) {
    const port = g.islands.getPort('fortroyal'), s = port.seaward, l = port.lateral, q = port.quay, f = port.fort.side, P = (a, b, y) => [q.x + s.x * a + l.x * b, y, q.z + s.z * a + l.z * b];
    const life = Object.values(g.islands).find(o => o?.life)?.life; if (life) { life.boats.visible = false; Object.defineProperty(life.boats, 'visible', { get: () => false, set() {} }); }   // a skiff crosses right under the lens
    rec.before = k => { const u = ease((k + 3) / 153); g.cameraRig.setShot({ position: P(158 - 10 * u, (-46 + 36 * u) * f, 8 + 2 * u), lookAt: P(-40, (66 + 26 * u) * f, 27) }); };
  } },
  s08b_tavern: { q: `shot=port&tab=tavern&tod=19&${FILM}`, n: 90, pre: 12, run: stage },
  s08c_governor: { q: `shot=port&tab=governor&${FILM}`, n: 90, pre: 12, run: stage },
  s08d_market: { q: `shot=port&tab=market&${FILM}`, n: 90, pre: 12, run: stage },
  s09_night: { q: `shot=sailing&tod=22.5&${FILM}`, n: 120, pre: 3, run({ g }) {
    g.cameraRig.setShotPath([{ position: [30, 7, 52], lookAt: [0, 13, 3], fov: 50 }, { position: [48, 10, 20], lookAt: [0, 13, 1], fov: 50 }], { duration: 4.2, relativeTo: g.player });
  } },
  s10_end: { q: `shot=sailing&tod=18.3&${FILM}`, n: 216, pre: 3, run({ g }, rec) {
    // both ships stand away towards the setting sun, the camera cranes up and back
    const L = g.sky.sunDir, h = Math.atan2(L.x, -L.z), p = g.player, npc = g.ships.find(s => s !== p), fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
    g.wind.angle = h + 0.55;
    p.heading = h; npc.heading = h; npc.desiredHeading = h;
    npc.position.x = p.position.x + fx * 120 + rx * 95; npc.position.z = p.position.z + fz * 120 + rz * 95;
    for (const s of [p, npc]) for (let i = 0; i < 90; i++) s.update(1 / 30, g.time);
    const x0 = p.position.x, z0 = p.position.z;
    rec.before = k => { const u = ease((k + 3) / 219), b = 62 + 34 * u, r = -20 - 6 * u; g.cameraRig.setShot({ position: [x0 - fx * b + rx * r, 9 + 19 * u, z0 - fz * b + rz * r], lookAt: [x0 + fx * 160 + rx * 14, 15, z0 + fz * 160 + rz * 14], fov: 48 }); };
  } },
  // gameplay, HUD on -----------------------------------------------------------------------------------------------
  // one take in three parts (`windows`): the chase, the broadsides, then alongside, B to board, and the duel
  gp: { q: 'shot=combat&tod=16.8&quality=ultra&dynres=0&pr=1&telemetry=0', n: 783, pre: 90, hud: true, windows: [[0, 165], [195, 375], [405, 783]], run({ g }, rec) {
    const c = g.combat, p = g.player, e = g.ships.find(s => s !== p), rig = g.cameraRig, st = g.state; let { x, z } = p.position;
    st.food = 130; st.gold = 4385; st.name = 'Elias Thorne'; p.crew = 200; (st.tutorials ||= {}).duel = true; (st.atWar ||= {}).spanish = true; e.hostile = true; g.mode = 'sail'; g.hud.show(true);
    const strike = c.strike; c.strike = () => {}; g.duel.prepare?.('spanish');
    for (const f of [...(e.fires || [])]) c._extinguish?.(e, f);
    const put = (dx, dz, h, hull, sails) => { e.position.x = p.position.x + dx; e.position.z = p.position.z + dz; e.heading = h; e.desiredHeading = h; e.hull = e.hullMax * hull; e.sails = sails; e.crew = 200; e.listing = 0; e.struck = false; };
    const chase = o => { rig.follow(p); rig.mode = 'chase'; rig.chaseShot?.(o); };
    const battle = () => { rig.follow(p); rig.frameShips([p, e]); rig.orbitYaw = rig._orbitYawS = 0; rig.orbitPitch = rig._orbitPitchS = -0.1; rig.zoom = rig._zoomS = 0.9; };
    p.position.x = x -= 420; p.position.z = z += 160;   // away from the wreckage and the smoke of the showcase
    put(130, -300, 0.25, 0.95, 0.95); p.hull = p.hullMax; p.sails = 1; p.controller.setSailStep(1); p.reload.port = p.reload.starboard = 1; chase({ yaw: 0.3, pitch: 0.02, dist: 1.5 });
    let ai = null;
    const at = {
      18: () => rec.key('KeyW'), 55: () => rec.hold('KeyD', true), 92: () => rec.hold('KeyD', false),
      165: () => { p.position.x = x; p.position.z = z; p.heading = 0; p.desiredHeading = null; p.controller.setSailStep(1); put(112, -14, 0, 0.8, 0.9); battle(); p.reload.starboard = 1; e.reload.port = 1; },
      212: () => rec.key('KeyE'), 238: () => c.fireBroadside(e, 'port', 'round'),
      282: () => rec.key('Digit2'), 300: () => { p.reload.starboard = 1; }, 308: () => rec.key('KeyE'),
      375: () => { put(66, -8, -0.12, 0.72, 0.4); e.crew = 60; p.controller.setSailStep(1); battle(); },
      470: () => rec.key('KeyB', 'b'),
    };
    rec.before = (k, dt) => {
      at[k]?.();
      const d = g.duel; if (!d.active || !d.sim) return;
      if (d._arming) { rec.key('Digit1'); return; }
      const s = d.sim; if (!ai) { d.opts.noInput = true; s.player.hp = s.player.maxHp = s.enemy.hp = s.enemy.maxHp = 12; ai = new s.ai.constructor(s, s.player, 0.62); ai.aggr *= 2.2; s.ai.aggr *= 1.6; }
      ai.update(dt);
    };
  } },
  music: { q: 'shot=sky&quality=low&telemetry=0&nohud=1', n: 1560, video: false, music: true, run({ g }, rec) {
    const a = g.audio; let k0 = 0; a._pickTheme = () => { const t = k0 / 30; const b = t > 13.6 && t < 36; a.combat = b ? 1 : 0; return [b ? 'battle' : 'title']; };
    rec.before = k => { k0 = k; };
  } },
  music_gp: { q: 'shot=sky&quality=low&telemetry=0&nohud=1', n: 990, video: false, music: true, run({ g }, rec) {
    const a = g.audio; let k0 = 0; a._pickTheme = () => { const t = k0 / 30; const b = t > 5.4 && t < 23.6; a.combat = b ? 1 : 0; return [b ? 'battle' : 'title']; };
    rec.before = k => { k0 = k; };
  } },
};
