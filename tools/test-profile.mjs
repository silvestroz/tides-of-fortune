// Test of the captain's profile (src/game/profile.js): node tools/test-profile.mjs [--browser] [--shots dir] [--soft]
// Node part (stub game, real Events bus): deeds counted on events, weights, archetypes (pure, blend, balanced,
// untried), old saves seeded once from the state, corrupt data cleaned, 'salvage:*' / 'creature:*' hooks, the radar
// SVG, the tavern talk.
// --browser: in the real game (dev server, TOF_URL): deeds played through real events, the Ledger section (radar +
// archetype), a tavern rumour, the end-of-career sheet and the roll of honour (and the title menu's Honours), a save
// reloaded keeps the counters; zero console errors. --shots dir: captures at 1600×900 and 1366×768.
import assert from 'node:assert';
const { Events } = await import('../src/core/events.js');
const { Profile, archetypeOf, summarise, cleanProfile, radarSvg } = await import('../src/game/profile.js');
const { PROFILE_AXIS_IDS, ARCHETYPES, PROFILE_TALK } = await import('../src/data/profile.js');

let n = 0, fails = 0;
const ok = (name, fn) => { try { fn(); n++; console.log('ok  ', name); } catch (e) { fails++; console.log('FAIL', name, '—', e.message); } };
const stub = (state = {}) => { const events = new Events(), log = []; events.onAny((k, d) => log.push([k, d])); const g = { state, events, log }; g.profile = new Profile(g); return g; };

ok('archetypes: every axis named, blends only of known axes, untried below the minimum, balanced when flat', () => {
  for (const id of PROFILE_AXIS_IDS) assert.ok(ARCHETYPES[id]?.name, id);
  for (const k of Object.keys(ARCHETYPES)) if (k.includes('+')) k.split('+').forEach(x => assert.ok(PROFILE_AXIS_IDS.includes(x), k));
  assert.strictEqual(archetypeOf({ gunnery: 3 }).key, 'untried');
  assert.strictEqual(archetypeOf({ trade: 20, gunnery: 2 }).name, 'Merchant Adventurer');
  assert.strictEqual(archetypeOf({ gunnery: 10, boarding: 9, trade: 2 }).name, 'Buccaneer');
  assert.strictEqual(archetypeOf({ explore: 10, salvage: 8, trade: 3 }).name, 'Treasure Seeker');
  assert.strictEqual(archetypeOf(Object.fromEntries(PROFILE_AXIS_IDS.map(id => [id, 5]))).key, 'balanced');
  assert.strictEqual(archetypeOf({ explore: 10, hunt: 9, trade: 1 }).key, 'explore');   // no blend named: the leader
});

ok('deeds on events: gunnery, boarding, towns, missions, trade (profit weighted), discoveries, treasures, lords', () => {
  const g = stub(), e = g.events;
  e.emit('game:new', {});
  e.emit('ship:sunk', { ship: {} }); e.emit('ship:struck', { ship: {} }); e.emit('ship:struck', { ship: { isPlayer: true } });
  e.emit('boarding:end', { result: 'captured' }); e.emit('boarding:end', { result: 'defeat' });
  e.emit('landbattle:end', { result: { winner: 'player' } }); e.emit('landbattle:end', { result: { winner: 'enemy' } });
  e.emit('career:mission', { status: 'done' }); e.emit('career:mission', { status: 'failed' });
  e.emit('trade', { side: 'sell', profit: 1500 }); e.emit('trade', { side: 'sell', profit: -10 }); e.emit('trade', { side: 'buy' }); e.emit('trade', { side: 'sell', profit: 99999 });
  e.emit('discovery:found', {}); e.emit('treasure:dug', {}); e.emit('lord:defeated', {});
  const p = g.state.profile.pts;
  assert.deepStrictEqual(p, { gunnery: 2, boarding: 4.5, missions: 2, trade: 4.5, explore: 4, hunt: 4 });
  assert.strictEqual(g.state.profile.n.sales, 2);
});

ok('hooks: salvage:* and creature:* from other systems, failures ignored, note() for direct use', () => {
  const g = stub(), e = g.events; e.emit('game:new', {});
  e.emit('salvage:done', { wreck: 'x' }); e.emit('salvage:looted', { points: 2 }); e.emit('salvage:start', {}); e.emit('salvage:done', { result: 'fail' });
  e.emit('creature:killed', {}); e.emit('creature:end', { result: 'victory' }); e.emit('creature:sighted', {}); e.emit('creature:end', { result: 'fled' });
  g.profile.note('explore', 1, 'x'); g.profile.note('nonsense', 5); g.profile.note('trade', -3);
  assert.deepStrictEqual(g.state.profile.pts, { salvage: 3, hunt: 4, explore: 1 });
});

ok('old saves: seeded once from the state; corrupt data cleaned; a new career starts empty', () => {
  const st = { captures: 6, missions: [{ status: 'done' }, { status: 'active' }], treasure: { found: 1 }, lords: { a: { defeated: true } }, landBattles: { won: 1 } };
  const g = stub(st); g.events.emit('game:loaded', {});
  assert.deepStrictEqual(st.profile.pts, { gunnery: 6, missions: 2, explore: 3, hunt: 4, boarding: 3 });
  g.events.emit('game:loaded', {});   // reloaded: not seeded twice
  assert.strictEqual(st.profile.pts.gunnery, 6);
  assert.deepStrictEqual(cleanProfile({ pts: { gunnery: 'x', trade: 3, bogus: 9 }, n: 'no' }).pts, { trade: 3 });
  assert.deepStrictEqual(cleanProfile('garbage'), { v: 1, pts: {}, n: {} });
  g.events.emit('game:new', {}); assert.deepStrictEqual(st.profile.pts, {});
});

ok('archetype change announced once per change', () => {
  const g = stub(), e = g.events; e.emit('game:new', {});
  for (let i = 0; i < 8; i++) e.emit('ship:sunk', { ship: {} });
  for (let i = 0; i < 30; i++) e.emit('trade', { side: 'sell', profit: 4000 });
  const ch = g.log.filter(x => x[0] === 'profile:archetype').map(x => x[1].name);
  assert.deepStrictEqual(ch, ['Sea Wolf', 'Armed Trader', 'Merchant Adventurer']);
});

ok('radar: an SVG with one label per axis, a shape only with deeds', () => {
  const s = summarise({ gunnery: 4, trade: 8 }), svg = radarSvg(s);
  assert.ok(svg.startsWith('<svg') && (svg.match(/class="pr-lbl/g) || []).length === 7 && svg.includes('pr-shape'));
  assert.ok(!radarSvg(summarise({})).includes('pr-shape'));
  assert.ok(!/NaN|undefined/.test(svg));
});

ok('tavern talk: every line names the captain and the archetype or its line', () => {
  const c = { name: 'Captain Elias Thorne', arch: 'Explorer', AArch: 'An Explorer', line: 'goes where the charts are blank', top: 'exploration' };
  for (const f of PROFILE_TALK.lines) { const t = f(c); assert.ok(t.includes(c.name), t); assert.ok(t.includes('Explorer') || t.includes(c.line), t); assert.ok(!/undefined|NaN|  /.test(t), t); }
});

console.log(`\n${n} ok, ${fails} échec(s)`);
if (fails) process.exit(1);

if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const fs = await import('node:fs');
  const shotsDir = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] : null; })();
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [], bad = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
  const chk = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) bad.push(msg); };
  const ev = (fn, a) => page.evaluate(fn, a);
  await page.goto(BASE + '?quality=low&dynres=0&portraits=0&start=portroyal', { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
  await ev(() => { localStorage.removeItem('tof.save.v1'); localStorage.removeItem('tof.halloffame'); });
  await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m._go('captain'); m.sheet.name = 'Elias Thorne'; m._start(); });
  await page.waitForTimeout(1500);
  await ev(() => { const g = window.__game; g.hud.hints._proAct?.('skip'); if (g.hud.hints) g.hud.hints.allowed = false; g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s); });
  const render = () => ev(() => { const g = window.__game; g.hud.update(1 / 60); g.post?.render ? g.post.render(1 / 60) : g.renderer.render(g.scene, g.camera); });
  const shot = async (name, before) => {
    if (!shotsDir) return;
    for (const [w, h] of [[1600, 900], [1366, 768]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(200);
      if (before) await before();
      await render();
      try { await page.screenshot({ path: `${shotsDir}/${name}-${w}x${h}.png`, timeout: 120000 }); } catch (e) { console.log(`(capture ${name} skipped: ${e.message.split('\n')[0]})`); }
    }
  };
  chk(await ev(() => JSON.stringify(window.__game.state.profile?.pts) === '{}'), 'nouvelle carrière : profil vide');
  // a corsair's career, played through the game's own events (and a wreck / a sea beast from the hooks)
  await ev(() => {
    const e = window.__game.events;
    for (let i = 0; i < 6; i++) e.emit('boarding:end', { result: 'captured', enemy: null });
    for (let i = 0; i < 3; i++) e.emit('ship:sunk', { ship: { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 } } });   // stand-ins the HUD can place
    e.emit('landbattle:end', { result: { winner: 'player' } });
    e.emit('trade', { side: 'sell', profit: 1200 }); e.emit('career:mission', { status: 'done' });
    e.emit('salvage:done', {}); e.emit('creature:killed', {});
  });
  const sm = await ev(() => window.__game.profile.summary());
  chk(sm.arch.name === 'Corsair', `archétype : ${sm.arch.name} (${sm.shares.map(s => `${s.id} ${Math.round(s.share * 100)}%`).join(', ')})`);
  // the Ledger
  await ev(() => window.__game.registry.open());
  const led = await ev(() => { const s = document.querySelector('.pr-wrap'); return s ? { arch: s.querySelector('.pr-arch').textContent, svg: !!s.querySelector('svg.pr-radar .pr-shape'), bars: s.querySelectorAll('.pr-bars i').length } : null; });
  chk(led && led.arch === 'Corsair' && led.svg && led.bars === 7, `Registre : ${JSON.stringify(led)}`);
  await shot('ledger-profile', () => ev(() => document.querySelector('.pr-wrap')?.scrollIntoView({ block: 'center' })));
  await ev(() => window.__game.registry.close());
  // save and reload: the counters stay
  const saved = await ev(async () => { const g = window.__game, m = await import('/src/game/save.js'); const before = JSON.stringify(g.state.profile.pts); const w = m.saveGame(g, 'test'); g.state.profile = undefined; m.loadGame(g); return { w, same: JSON.stringify(g.state.profile.pts) === before }; });
  chk(saved.w && saved.same, `sauvegarde rechargée : profil conservé (${JSON.stringify(saved)})`);
  // the tavern
  const rum = await ev(() => { const g = window.__game, port = g.islands.ports.find(p => p.id === 'portroyal'), out = []; for (let k = 0; k < 24; k++) out.push(...g.living.rumours(port, k).filter(r => r.style).map(r => r.text)); return { n: out.length, sample: out[0] || '' }; });
  chk(rum.n >= 4 && rum.n <= 18 && /Corsair|cutlass/.test(rum.sample), `rumeurs : ${rum.n}/24 visites — ${rum.sample}`);
  if (shotsDir) {
    await ev(() => { const g = window.__game, port = g.islands.ports.find(p => p.id === 'portroyal'); for (let k = 0; k < 24; k++) if (g.living.rumours(port, k).some(r => r.style)) { g.state.extraRumour = k; break; } g.ports.enter(port, 'tavern'); });
    await page.waitForTimeout(2500);
    for (let i = 0; i < 20 && !(await ev(() => !!document.querySelector('.card.board blockquote'))); i++) await page.waitForTimeout(500);
    chk(await ev(() => [...document.querySelectorAll('blockquote')].some(b => /Corsair|cutlass/.test(b.textContent))), 'taverne : la rumeur est affichée');
    await shot('tavern-style', () => ev(() => { const q = [...document.querySelectorAll('blockquote')].find(b => /Corsair|cutlass/.test(b.textContent)); q?.scrollIntoView({ block: 'center' }); if (q) q.style.outline = '2px dashed #8e1b1b'; }));
    await ev(() => { const g = window.__game; g.ports.screen.close?.(); g.ports.isOpen = false; g.ports.stage?.clear?.(); g.mode = 'sail'; g.hud.show(true); });
  }
  // end of career
  await ev(() => window.__game.retirement.retire('voluntary'));
  const end = await ev(() => { const s = document.querySelector('.retire-sheet'); return { arch: s.querySelector('.pr-arch')?.textContent, svg: !!s.querySelector('svg.pr-radar'), hof: s.querySelector('ol.hof li.me')?.textContent || '' }; });
  chk(end.arch === 'Corsair' && end.svg && /Corsair/.test(end.hof), `fin de carrière : ${JSON.stringify(end)}`);
  chk(await ev(() => JSON.parse(localStorage.getItem('tof.halloffame'))[0].style === 'Corsair'), 'tableau d’honneur : style enregistré');
  await shot('end-screen-profile', () => ev(() => document.querySelector('.retire-sheet .pr-sec')?.scrollIntoView({ block: 'center' })));
  await ev(() => { const g = window.__game; g.retirement.el.classList.remove('on'); g.hud.menu.open('title'); g.hud.menu._go('honours'); });
  chk(await ev(() => /Corsair/.test(document.querySelector('.honours-sheet ol.hof')?.textContent || '')), 'Honours : le style de la carrière');
  await shot('honours-profile');
  chk(errors.length === 0, `console : ${errors.length} erreur(s) ${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
  if (bad.length) { console.log(`\n${bad.length} échec(s)`); process.exit(1); }
  console.log('\nnavigateur OK');
}
