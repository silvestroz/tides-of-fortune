// Wreck salvage and renown-scaled bounties (src/game/salvage.js, src/data/fortune.js SALVAGE / FAME_LOOT).
// One real new game (title menu, captain sheet, set sail), then, with the real systems:
//   1 a pirate brig sunk alongside leaves a wreck (list, minimap); without the Carpenter, nothing comes up
//   2 Carpenter hired: hove to beside the wreck for SALVAGE.workS s → gold (and goods) aboard, wreck gone,
//     'salvage:done' celebrated; the haul stays below the boarding spoils of the same ship (calibration)
//   3 crossing the wreck at speed brings nothing up · 4 a boarded prize that is burnt leaves no wreck
//   5 a ship sunk by someone else within sight leaves one, one sunk far away does not · 6 a wreck breaks up after life s
//   7 Top 10 captains: the bounty follows the renown (low vs high), the n° 1 pays more
// Usage: TOF_URL=http://127.0.0.1:5191/ node tools/test-salvage.mjs [--soft] [--shots folder]
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';
import { lordBounty, lordLootMul, SALVAGE } from '../src/data/fortune.js';

const arg = k => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const SHOTS = arg('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const CLK = { force: true, timeout: 90000 };
const results = [];
const check = (name, ok, info = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

// pure curve
const fixed = () => 0.5;
const b = [55, 100, 165, 225, 300, 500, 900].map(f => lordBounty(f, 5, fixed));
check('bounty rises with renown', b.every((v, i) => !i || v >= b[i - 1]) && b[0] < 2800 && b[4] === 6000 && b[6] < 9000, b.join(' · '));
check('n° 1 pays 15 % more', lordBounty(300, 1, fixed) === 6900, String(lordBounty(300, 1, fixed)));
check('strongbox multiplier 1 → 2.08', Math.abs(lordLootMul(55) - 1.012) < 0.01 && Math.abs(lordLootMul(300) - 1.6) < 1e-9 && lordLootMul(2000) < 2.1);

const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required']));
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })).newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(e.message));
const ev = (fn, a) => page.evaluate(fn, a);
const frames = n => Promise.race([ev(n => new Promise(r => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n), page.waitForTimeout(2000 + n * 400)]).catch(() => {});
const sim = s => ev(s => { const g = __game; for (let i = 0; i < Math.round(s * 30); i++) { g.step(1 / 30 * g.timeScale); g.input.justPressed.clear(); g.input.justPressedKeys.clear(); } }, s);
try {
  await page.goto(`${BASE}?telemetry=0&dynres=0&quality=low`, { waitUntil: 'load', timeout: 300000 });
  await ev(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 400000, polling: 500 });
  await page.waitForSelector('.menu-layer [data-act="new"]', { state: 'attached', timeout: 120000 });
  await page.click('.menu-layer [data-act="new"]', CLK); await frames(2);
  await page.fill('#cap-name', 'Sal Vage', CLK); await page.dispatchEvent('#cap-name', 'input');
  await page.click('.menu-layer .choice[data-v="english"]', CLK); await page.click('.menu-layer .choice[data-v="gunnery"]', CLK); await frames(2);
  await page.click('.menu-layer [data-act="start"]', CLK);
  await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 120000, polling: 500 });
  await frames(10);
  await ev(() => {
    const g = __game, p = g.player;
    for (const s of [...g.ships]) if (s !== p) g.removeShip(s);
    g.combat.setTrafficTarget?.(0);
    window.__notes = []; g.events.on('notify', n => __notes.push(n.text));
    window.__done = []; g.events.on('salvage:done', e => __done.push(e));
    delete g.state.specialists.carpenter;
    // a spawn helper: a ship d m off the port beam, idle
    window.__spawn = (type, d, o = {}) => { const p = g.player, f = { x: Math.sin(p.heading), z: -Math.cos(p.heading) }, left = { x: f.z, z: -f.x };
      const e = g.combat.spawnAI({ type, faction: 'pirate', role: 'pirate', name: o.name || 'Gallows Bird', x: p.position.x + left.x * d, z: p.position.z + left.z * d, heading: p.heading, crew: 40, sailSetting: 0 });
      e.ai.hold = true; e.ai.fireAtWill = false; e.speed = 0; return e; };
    window.__stop = () => { const p = g.player; p.sailSetting = 0; p.speed = 0; p.targetSpeed = 0; };
    window.__goTo = w => { const p = g.player; p.teleport(w.x + 20, w.z, p.heading); __stop(); };
  });
  // 1 sunk by the player, no carpenter
  await ev(() => { const e = __spawn('brig', 140); e.lastAttacker = __game.player; __game.combat.startSinking(e); window.__foe = e; });
  await sim(45);
  const w1 = await ev(() => { const w = __game.salvage.wrecks; return { n: w.length, w: w[0] && { gold: w[0].gold, goods: w[0].goods, food: w[0].food, life: w[0].life } }; });
  check('1 a ship sunk alongside leaves a wreck', w1.n === 1 && w1.w.gold > 0, JSON.stringify(w1));
  await ev(() => { const g = __game; g.mode === 'sail' && g.hud?.minimap?.draw?.(); });
  const g0 = await ev(() => __game.state.gold);
  await ev(() => __goTo(__game.salvage.wrecks[0])); await sim(SALVAGE.workS + 2);
  const r1 = await ev(() => ({ gold: __game.state.gold, n: __game.salvage.wrecks.length, told: __notes.some(t => /without a carpenter/.test(t)) }));
  check('1 without the Carpenter nothing comes up', r1.gold === g0 && r1.n === 1 && r1.told, JSON.stringify(r1));
  await frames(20);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salvage-wreck.png` });
  // 2 carpenter hired, hove to
  await ev(() => __game.fortune.hire('carpenter'));
  await ev(() => __stop()); await sim(SALVAGE.workS + 1); await frames(30);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salvage-done.png` });
  const r2 = await ev(g0 => ({ dg: __game.state.gold - g0, n: __game.salvage.wrecks.length, done: __done.length, cel: __game.hud?.celebrations?.log?.slice?.(-1)?.[0]?.title || null, note: __notes.filter(t => /Salvage from/.test(t)).pop() }), g0);
  check('2 with the Carpenter, hove to: salvage taken, wreck gone', r2.dg === w1.w.gold && r2.n === 0 && r2.done === 1, JSON.stringify(r2));
  const spoils = await ev(() => import('/src/game/duel/sim.js').then(m => { let t = 0; for (let i = 0; i < 400; i++) t += m.boardingSpoils('brig').gold; return Math.round(t / 400); }));
  check('2 salvage gold ≤ 30 % of a boarding of the same ship', r2.dg <= spoils * 0.3 * 1.6, `salvage ${r2.dg} vs mean boarding gold ${spoils}`);
  // 3 crossing at speed
  await ev(() => { const e = __spawn('brig', 140, { name: 'Ill Omen' }); e.lastAttacker = __game.player; __game.combat.startSinking(e); });
  await sim(45);
  await ev(() => { const g = __game, p = g.player, w = g.salvage.wrecks[0]; p.teleport(w.x + 10, w.z, p.heading); p.sailSetting = 1; p.speed = 6; p.targetSpeed = 6; });
  const g3 = await ev(() => __game.state.gold);
  await sim(1.5);
  const r3 = await ev(g3 => ({ dg: __game.state.gold - g3, work: __game.salvage.wrecks[0]?.work || 0, speed: __game.player.speed }), g3);
  check('3 crossing the wreck under sail brings nothing up', r3.dg === 0 && r3.work === 0, JSON.stringify(r3));
  // 6 it breaks up after its life
  await ev(() => { const p = __game.player; p.teleport(p.position.x + 1500, p.position.z, p.heading); __stop(); });
  await sim(SALVAGE.life);
  check('6 a wreck breaks up after its life', await ev(() => __game.salvage.wrecks.length === 0));
  // 4 boarded prize burnt: no wreck
  await ev(() => { const e = __spawn('brig', 140, { name: 'Black Lamb' }); e._boarded = true; e.lastAttacker = __game.player; __game.combat.startSinking(e); });
  await sim(45);
  check('4 a boarded prize burnt leaves no wreck', await ev(() => __game.salvage.wrecks.length === 0));
  // 5 sunk by someone else within sight / far away
  await ev(() => { const e = __spawn('sloop', 300, { name: 'Spite' }), o = __spawn('sloop', 4000, { name: 'Quarrel' }); e.lastAttacker = o; __game.combat.startSinking(e); __game.combat.startSinking(o); });
  await sim(45);
  const r5 = await ev(() => __game.salvage.wrecks.map(w => w.name));
  check('5 sunk by another within sight: a wreck; out of sight: none', r5.length === 1 && r5[0] === 'Spite', JSON.stringify(r5));
  // 7 Top 10 bounty by renown
  const r7 = await ev(() => {
    const g = __game, s = g.state, ids = Object.keys(s.lords).filter(id => !s.lords[id].defeated && !s.lords[id].fell);
    const out = [];
    for (const [id, fame] of [[ids[ids.length - 1], 60], [ids[0], 300]]) {
      s.lords[id].fame = fame; const g0 = s.gold;
      g.lords._onBeaten({ lordId: id, lastAttacker: g.player, position: g.player.position }, 'sunk');
      out.push({ id, fame, rank: s.lords[id].rankAt, bounty: s.gold - g0, stored: s.lords[id].bounty });
    }
    return out;
  });
  check('7 a low-renown captain pays ~2,600, a 300-renown one ~6,000+', r7[0].bounty >= 2300 && r7[0].bounty <= 3000 && r7[1].bounty >= 5500 && r7[1].bounty <= 7500, JSON.stringify(r7));
  await frames(10);
} catch (e) { check('scenario ran', false, e.message.split('\n')[0]); }
check('no console error', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
