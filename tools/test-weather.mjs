// Living weather checks: node tools/test-weather.mjs [--browser] [--shots]
// node: wind-force field (shares of calm / breeze / fresh, coherence between neighbouring regions), one hour of sea as
//       the player meets it (tools/sim-weather.mjs logic): squalls and storms met, storms called before they arrive.
// --browser (dev server, TOF_URL; ?weatherlive=1): a storm placed upwind is called by the lookout and loads the sky;
//       its eye wall: gale, damage at the calibrated rate, drift, mist (fog, nameplates, lookout range), heavy sea;
//       its calm centre: no damage, light wind; a squall: fresher wind; 3 game-minutes free: zero console errors,
//       AI ships finite; without the flag the wind force holds (scripted tests unchanged).
// --shots: captures in shots/weather-{squall,approach,eye}.png (rendered frames, live loop).
import { baseWind, forceOf } from '../src/world/windForce.js';
import { WEATHER } from '../src/world/weatherZones.js';
import { execFileSync } from 'node:child_process';
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };

{ const c = { calm: 0, breeze: 0, fresh: 0, gale: 0 }; let n = 0, diff = 0, sum = 0;
  for (let seed = 1; seed <= 8; seed++) for (let i = 0; i < 20000; i++) {
    const x = (((i * 7919) % 16000) - 8000), z = (((i * 104729) % 16000) - 8000), t = (i % 97) * 150;
    const w = baseWind(x, z, t, seed, 1); sum += w; c[forceOf(w).label]++; n++;
    diff += Math.abs(w - baseWind(x + 1500, z, t, seed, 1));
  }
  ok(c.calm / n > 0.02 && c.calm / n < 0.12, `calm is rare: ${(c.calm / n * 100).toFixed(1)} % of the sea`);
  ok(c.breeze / n > 0.6, `a working breeze most of the time: ${(c.breeze / n * 100).toFixed(0)} %, fresh ${(c.fresh / n * 100).toFixed(0)} %`);
  ok(Math.abs(sum / n - 9) < 1, `mean force ${(sum / n).toFixed(1)} m/s (ships' nominal 9)`);
  ok(diff / n < 1.5, `neighbouring regions alike: ${(diff / n).toFixed(2)} m/s apart at 1.5 km`);
}
{ const out = execFileSync(process.execPath, ['tools/sim-weather.mjs', '1', '20'], { encoding: 'utf8' });
  console.log(out.trim().split('\n').map((l) => '     ' + l).join('\n'));
  const num = (re) => +(out.match(re)?.[1] ?? NaN);
  ok(num(/squalls entered ([\d.]+)/) >= 1.5, 'squalls met per hour ≥ 1.5');
  ok(num(/storms reached \(edge\) ([\d.]+)/) >= 0.6, 'storms reached per hour ≥ 0.6');
  ok(num(/storm warnings ([\d.]+)/) >= num(/storms reached \(edge\) ([\d.]+)/) * 0.8, 'storms are called before they arrive');
}

if (process.argv.includes('--browser') || process.argv.includes('--shots')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  const open = async (q) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
    await page.goto(BASE + `?quality=low&dynres=0&start=fortroyal${q}`, { timeout: 180000 });
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
    return { page, errors };
  };
  // helpers in the page: place a cell relative to the player (ahead = along the heading), step n seconds
  const HELP = () => {
    const g = window.__game;
    g.hud?.menu?.close(); g.mode = 'sail'; g.frozen = false;
    const W = g.__w = { notes: [] };
    g.events.on('notify', (e) => W.notes.push(e.key + '|' + e.text));
    W.place = (kind, ahead, side = 0, i = 0) => {
      const p = g.player, h = p.heading || 0, zs = g.weatherZones.zones.filter((z) => z.kind === kind);
      for (const o of g.weatherZones.zones) if (o.kind === 'storm' && o !== zs[i]) { o.x = 7000; o.z = 7000; }   // the other storm far off
      const zn = zs[i]; zn.grow = 1; zn.r = zn.R; zn.warned = false; zn.life = 9999;
      zn.x = p.position.x + Math.sin(h) * ahead + Math.cos(h) * side; zn.z = p.position.z - Math.cos(h) * ahead + Math.sin(h) * side;
      return zn;
    };
    W.hold = (zn, dx, dz) => { zn.x = g.player.position.x + dx; zn.z = g.player.position.z + dz; };
    // open water, 1.5 km clear of land all round (no grounding in the drift)
    W.openSea = () => { const p = g.player;
      for (let k = 0; k < 400; k++) { const x = ((k * 7919) % 12000) - 6000, z = ((k * 3571) % 12000) - 6000;
        let clear = true; for (let a = 0; a < 16 && clear; a++) for (const d of [0, 500, 1000, 1500]) if (g.islands.isLand(x + Math.cos(a * 0.39) * d, z + Math.sin(a * 0.39) * d, 30)) { clear = false; break; }
        if (clear) { p.position.x = x; p.position.z = z; g.cameraRig?.snap?.(); break; } } };
    W.run = (sec, each) => { for (let i = 0; i < sec * 30; i++) { g.step(1 / 30); each?.(); } };
  };

  if (process.argv.includes('--browser')) {
    const { page, errors } = await open('&weatherlive=1');
    await page.evaluate(HELP);
    await page.evaluate(() => window.__game.renderer.setAnimationLoop(null));
    const ev = (f, arg) => page.evaluate(f, arg);
    const runChunks = async (sec, each) => { for (let k = 0; k < sec; k += 10) await ev(([n, e]) => window.__game.__w.run(n, e ? window.__game.__w[e] : null), [Math.min(10, sec - k), each]); };
    // 1. a storm upwind, its edge 1.5 km off: called, sky loads
    await ev(() => {
      const g = window.__game, W = g.__w, p = g.player;
      for (const z of g.weatherZones.zones) if (z.kind === 'squall') { z.x = -7000; z.z = -7000; z.life = 9999; }   // squalls out of the way
      W.openSea(); p.sailSetting = 0; p.speed = 0;   // sails furled: the ship stays put
      const w = g.wind.angle, S = W.S = W.place('storm', 0);
      S.x = p.position.x - Math.sin(w) * (S.R + 1500); S.z = p.position.z + Math.cos(w) * (S.R + 1500);
      W.out = {};
    });
    await runChunks(3);
    await ev(() => {
      const g = window.__game, W = g.__w, p = g.player, S = W.S, WZ = g.weatherZones;
      W.out.warn = W.notes.filter((n) => n.startsWith('storm-warn')); W.out.near = !!WZ.stormNear; W.out.sky = g.sky.weather;
      // 2. eye wall: the cell follows the ship, which stays 0.32 r from its centre
      const dx = Math.cos(1) * S.R * 0.32, dz = Math.sin(1) * S.R * 0.32;
      p.hull = p.hullMax; p.sails = 1; W.seaBefore = g.ocean.seaState;
      W.keep = () => W.hold(S, -dx, -dz); W.mid = () => W.hold(S, 0, 0);
      W.keep(); W.run(1, W.keep); W.h0 = p.hull;
    });
    await runChunks(20, 'keep');
    await ev(() => {
      const g = window.__game, W = g.__w, p = g.player, WZ = g.weatherZones;
      W.out.wall = { kind: p.weatherKind, hullPerS: (W.h0 - p.hull) / p.hullMax / 20 * 100, mist: WZ.mist, vis: WZ.visibility, range: g.discoveries?.range?.(),
        wind: g.wind.speed, force: g.windForce.text, seaBefore: W.seaBefore, sea: g.ocean.seaState };
      W.mid(); W.run(2, W.mid); W.h1 = p.hull;
    });
    await runChunks(15, 'mid');
    await ev(() => {
      const g = window.__game, W = g.__w, p = g.player;
      W.out.calm = { kind: p.weatherKind, lost: W.h1 - p.hull, wind: g.wind.speed };
      // 4. a squall's lee over the player, storm away
      W.S.x = 7000; W.S.z = 7000;
      const Q = g.weatherZones.zones.find((z) => z.kind === 'squall'); Q.grow = 1; Q.r = Q.R; Q.life = 9999;
      W.lee = () => { Q.x = p.position.x - Math.sin(g.wind.angle) * Q.R * 0.45; Q.z = p.position.z + Math.cos(g.wind.angle) * Q.R * 0.45; };
    });
    await runChunks(30, 'lee');
    const r = await ev(() => {
      const g = window.__game, W = g.__w, p = g.player;
      W.out.squall = { kind: p.weatherKind, wind: g.wind.speed, base: g.windForce.base, mist: g.weatherZones.mist };
      return W.out;
    });
    ok(r.warn.length === 1, `storm called once: ${r.warn[0] || '-'}`);
    ok(r.near && r.sky === 'cloudy', `sky loads ahead of it (${r.sky})`);
    ok(r.wall.kind === 'storm-eye', 'eye wall reached');
    ok(r.wall.hullPerS > 0.3 && r.wall.hullPerS < 0.65, `wall damage ${r.wall.hullPerS.toFixed(2)} %/s of the hull`);
    ok(r.wall.mist > 0.6 && r.wall.range < 600, `mist ${r.wall.mist.toFixed(2)}, lookout range ${r.wall.range?.toFixed(0)} m`);
    ok(r.wall.wind > 18, `gale in the wall: ${r.wall.wind.toFixed(1)} m/s (${r.wall.force})`);
    ok(r.wall.sea > 0.85 && r.wall.sea > r.wall.seaBefore, `sea heaps up: ${r.wall.seaBefore.toFixed(2)} -> ${r.wall.sea.toFixed(2)}`);
    ok(r.calm.kind === 'storm-calm' && r.calm.lost === 0 && r.calm.wind < 14, `calm centre (${r.calm.kind}): hull lost ${r.calm.lost.toFixed(2)}, wind easing ${r.calm.wind.toFixed(1)} m/s`);
    ok(r.squall.kind === 'squall' && r.squall.wind > r.squall.base + 2, `squall freshens: ${r.squall.wind.toFixed(1)} m/s over a ${r.squall.base.toFixed(1)} breeze, mist ${r.squall.mist.toFixed(2)}`);
    // 3 game-minutes left alone, cells forming as they will
    await ev(() => { const g = window.__game, W = g.__w; g.player.hull = g.player.hullMax; W.lab = {}; W.bad = 0;
      W.tick = () => { W.lab[g.windForce.label] = (W.lab[g.windForce.label] || 0) + 1; }; });
    for (let i = 0; i < 18; i++) { await runChunks(10, 'tick');
      await ev(() => { const g = window.__game; for (const s of g.ships) if (!Number.isFinite(s.heading) || !Number.isFinite(s.position.x)) g.__w.bad++; }); }
    const free = await ev(() => ({ lab: window.__game.__w.lab, bad: window.__game.__w.bad }));
    ok(free.bad === 0, `ships stay finite (wind ${Object.entries(free.lab).map(([k, v]) => k + ' ' + (v / 54).toFixed(0) + '%').join(' ')})`);
    ok(errors.length === 0, 'zero console errors ' + errors.slice(0, 3).join(' | '));
    await page.close();
    // without the flag (automation): no living force
    const b = await open('');
    const off = await b.page.evaluate(() => { const g = window.__game; g.renderer.setAnimationLoop(null); g.hud?.menu?.close(); g.mode = 'sail';
      const s0 = g.wind.speed; for (let i = 0; i < 1800; i++) g.step(1 / 30); return { s0, s1: g.wind.speed, target: g.wind.target ?? null }; });
    ok(off.target === null, `automation without the flag: no living force (wind left to the sky as before: ${off.s0} -> ${off.s1.toFixed(1)} m/s)`);
    ok(b.errors.length === 0, 'zero console errors (flag off)');
    await b.page.close();
  }

  if (process.argv.includes('--shots')) {
    const fs = await import('node:fs'); fs.mkdirSync('shots', { recursive: true });
    const { page, errors } = await open('&weatherlive=1');
    await page.evaluate(HELP);
    await page.evaluate(() => { const g = window.__game; g.sky.setTimeOfDay?.(14); g.sky.dayLengthSeconds = 1e7; g.__w.openSea(); });
    // place the weather, fast-forward 30 game-seconds (the cell pinned to the ship: sky, fog and sea settle), then capture
    const scene = async (name, js) => {
      await page.evaluate(js);
      for (let k = 0; k < 3; k++) await page.evaluate(() => window.__game.__w.run(10, window.__game.__w.pin));
      await page.waitForTimeout(4000);
      await page.screenshot({ path: `shots/weather-${name}.png`, timeout: 180000 }); console.log('     shot shots/weather-' + name + '.png');
    };
    await page.evaluate(() => { const g = window.__game; for (const z of g.weatherZones.zones) { z.x = -7000; z.z = 7000; z.life = 9999; } });
    const at = (kind, ahead) => `(() => { const g = window.__game, W = g.__w, p = g.player; W.z?.x != null && (W.z.x = -7000, W.z.z = 7000);
      const Z = W.z = W.place('${kind}', 0); const f = ${ahead}; W.pin = () => { const h = p.heading; Z.x = p.position.x + Math.sin(h) * f(Z); Z.z = p.position.z - Math.cos(h) * f(Z); }; W.pin(); })()`;
    await scene('squall', at('squall', '(Z) => 60'));
    await scene('approach', at('storm', '(Z) => Z.R + 900'));
    await scene('eye', at('storm', '(Z) => Z.R * 0.3'));
    ok(errors.length === 0, 'shots: zero console errors ' + errors.slice(0, 3).join(' | '));
  }
  await browser.close();
}
process.exit(fail ? 1 : 0);
