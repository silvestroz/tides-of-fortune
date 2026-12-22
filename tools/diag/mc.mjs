import { chromium } from 'playwright'; import { launchOpts } from '../_env.mjs';
const b = await chromium.launch(launchOpts([])), p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.goto('http://127.0.0.1:5173/?quality=low&dynres=0&start=fortroyal', { timeout: 200000 }); await p.waitForFunction(() => window.__ready, null, { timeout: 300000 });
console.log(JSON.stringify(await p.evaluate(() => {
  const g = window.__game; localStorage.removeItem('tof.save.v1'); g.renderer.setAnimationLoop(null); g.hud?.menu?.close(); g.mode = 'sail'; g.frozen = false; const p = g.player, zs = g.seaZones, out = { z: [], c: [] };
  const step = n => { for (let i = 0; i < n; i++) g.step(1 / 30); }, clear = () => { for (const s of [...g.ships]) if (s !== p) g.combat._despawn(s); }; g.combat.setTrafficTarget(0);
  const fr = g.islands.getPort('fortroyal').harborPoint, edge = { x: fr.x - 1800, z: fr.z - 1800 };
  for (let k = 0; k < 60; k++) { clear(); p.teleport(edge.x, edge.z, -Math.PI / 2); const f = g.combat.spawnAI({ type: 'raider', faction: 'pirate', role: 'pirate', x: edge.x - 350, z: edge.z - 350, heading: Math.PI / 2, name: 'Essai' }); f.ai._scanT = 0; const h0 = f.hull; step(3);
    if (f.ai.target !== p) out.z.push({ k, t: f.ai.target?.name || null, state: f.ai.state, scanT: f.ai._scanT, crew: f.crew, pcrew: p.crew, ph: p.hull / p.hullMax, d: Math.hypot(f.position.x - p.position.x, f.position.z - p.position.z), forb: zs.forbids(f, p.position.x, p.position.z, p), fpos: [f.position.x - edge.x, f.position.z - edge.z], ppos: [p.position.x - edge.x, p.position.z - edge.z], host: g.combat.isHostile(f, p), hold: f.ai.hold, mode: g.mode, frozen: g.frozen, ships: g.ships.length }); }
  const s = g.state, lv = g.living; let n = 0;
  for (let k = 0; k < 40; k++) { s.convoys = []; lv.convoyShips.clear(); clear(); lv._planConvoys(); const c = s.convoys.find(x => x.status === 'planned'); if (!c) continue; c.known = true; n++;
    while (lv.today < c.depart + Math.ceil((c.arrive - c.depart) * 0.3)) g.career.advanceDays(1, false);
    const pos = lv.convoyPos(c); if (!pos) { out.c.push({ k, nopos: 1, today: lv.today, dep: c.depart, arr: c.arrive, st: c.status }); continue; } let px = pos.x + 1500, pz = pos.z, a = 0; for (; a < 16 && g.islands.isLand(px, pz, 60); a++) { px = pos.x + Math.cos(a) * 1500; pz = pos.z + Math.sin(a) * 1500; }
    p.teleport(px, pz, 0); lv._updateConvoys(); g.combat.shipCache({ finish: true }); lv._updateConvoys(); const sh = lv.convoyShips.get(c.id);
    if (!sh) out.c.push({ k, st: c.status, today: lv.today, dep: c.depart, arr: c.arrive, a, t: pos.t, land: g.islands.isLand(pos.x, pos.z, 80), d: Math.hypot(pos.x - p.position.x, pos.z - p.position.z), dreq: Math.hypot(pos.x - px, pos.z - pz), from: c.from, to: c.to, ready: lv._convoyReady(c, lv._convoyTypes(c, 2)) }); }
  out.n = n; return out; }))); await b.close();
