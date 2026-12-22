// Test of the badges and titles: node tools/test-badges.mjs [--browser] [--shots dir] [--soft]
// Node part (src/game/badges.js on a stub game, an in-memory localStorage): counters from simulated events, thresholds
// and tiers, only the highest of several tiers celebrated, hidden badges, persistence across careers (sums and bests),
// no double count when an older save is loaded, absent / corrupt / full storage, old saves without the fields, the
// nickname (automatic first title, choice, default of a new career, a worn title rising with its badge), the tavern
// lines that use it.
// --browser: in the real game (dev server, TOF_URL; --soft for software rendering): a badge earned from a real prize
// celebrated once with the seal of its tier, journaled; every tier's celebration; the Ledger section (few and many
// badges, nickname chooser); the nickname in the Ledger header, the Top 10, a tavern rumour, the end-of-career sheet
// and the roll of honour (and the title menu's Honours); zero console errors.
// --shots dir: captures at 1600×900 and 1366×768 (and the medallion contact sheet).
import assert from 'node:assert';

// ---------------- a storage that can be broken on purpose ----------------
const mem = new Map();
let full = false;
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { if (full) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } mem.set(k, String(v)); },
  removeItem: k => mem.delete(k),
};
const { Badges, BADGE_KEY, parseStore, tierFor, titleFor, progressOf, emptyStore, mirrorCareer, counterValue } = await import('../src/game/badges.js');
const { BADGES, BADGE_BY_ID, COUNTERS, BADGE_RULES, NICK_TALK } = await import('../src/data/badges.js');
const { BADGE_ART, badgeIcon } = await import('../src/ui/badgeArt.js');

let n = 0, fails = 0;
const ok = (name, fn) => { try { fn(); n++; console.log('ok  ', name); } catch (e) { fails++; console.log('FAIL', name, '—', e.message); } };

function stubGame(state = {}) {
  const handlers = {}, log = [];
  const events = { on: (k, f) => (handlers[k] ||= []).push(f), emit: (k, d) => { log.push([k, d]); for (const f of handlers[k] || []) f(d); } };
  state.date ||= { year: 1660, month: 6, day: 1 };
  state.name ||= 'Elias Thorne';
  const cel = { on: true, calls: [], badge(o) { this.calls.push(o); return true; } };
  const game = { state, events, log, params: new URLSearchParams(''), hud: { celebrations: cel }, player: { type: 'sloop', isPlayer: true }, sky: { storm: 0 },
    discoveries: { explored: () => ({ total: 40, found: game._found || 0, pct: Math.round((game._found || 0) / 40 * 100) }) },
    lords: { playerRank: () => game._rank || 11 } };
  game.badges = new Badges(game);
  game.cel = cel;
  // the career's own counting (career.js credits each ship beaten by the player once)
  game.kill = (ship = {}, how = 'sunk') => { if (!ship._c) { ship._c = 1; state.captures = (state.captures || 0) + 1; } events.emit(how === 'sunk' ? 'ship:sunk' : how === 'struck' ? 'ship:struck' : 'boarding:end', how === 'boarded' ? { result: 'captured', enemy: ship } : { ship }); };
  return game;
}
const fresh = () => { mem.clear(); full = false; };
const earned = g => Object.fromEntries(Object.entries(g.badges.store.earned).map(([k, v]) => [k, v.tier]));
const evs = (g, k) => g.log.filter(e => e[0] === k).map(e => e[1]);

ok('table: 23 badges in three tiers + 5 hidden, thresholds rising, a title at silver and gold, art for each', () => {
  assert.strictEqual(BADGES.length, 28);
  assert.strictEqual(BADGES.filter(b => b.hidden).length, 5);
  assert.strictEqual(new Set(BADGES.map(b => b.id)).size, BADGES.length);
  for (const b of BADGES) {
    assert.ok(COUNTERS[b.counter], `${b.id}: counter ${b.counter}`);
    assert.ok(BADGE_ART[b.id], `${b.id}: no art`);
    if (b.hidden) { assert.strictEqual(b.at.length, 1); assert.strictEqual(b.titles.length, 1); continue; }
    assert.strictEqual(b.at.length, 3); assert.strictEqual(b.titles.length, 2);
    const lower = COUNTERS[b.counter].lower;
    assert.ok(lower ? b.at[0] > b.at[1] && b.at[1] > b.at[2] : b.at[0] < b.at[1] && b.at[1] < b.at[2], `${b.id}: ${b.at}`);
  }
  const titles = BADGES.flatMap(b => b.titles);
  assert.strictEqual(new Set(titles).size, titles.length, 'titles unique');
  assert.ok(badgeIcon('broadside').startsWith('<svg'));
});

ok('tiers and titles: bronze without a title, silver then a grander gold title; hidden badges one tier', () => {
  const b = BADGE_BY_ID.broadside;
  assert.deepStrictEqual([0, 7, 8, 29, 30, 99, 100, 500].map(v => tierFor(b, v)), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.deepStrictEqual([0, 1, 2, 3].map(t => titleFor(b, t)), ['', '', 'the Terror of the Seas', 'the Scourge of the Main']);
  const f = BADGE_BY_ID.feared;   // a place: lower is better
  assert.deepStrictEqual([99, 11, 10, 6, 5, 2, 1].map(v => tierFor(f, v)), [0, 0, 1, 1, 2, 2, 3]);
  assert.strictEqual(tierFor(BADGE_BY_ID.giant, 1), 3); assert.strictEqual(tierFor(BADGE_BY_ID.silverfleet, 1), 2); assert.strictEqual(tierFor(BADGE_BY_ID.penniless, 1), 1);
  assert.strictEqual(titleFor(BADGE_BY_ID.seawolf, 2), 'the Sea Wolf');
  const p = progressOf(b, 12, 1);
  assert.ok(p.text.startsWith('12 / 30') && Math.abs(p.frac - 4 / 22) < 1e-9, p.text);
  assert.match(progressOf(f, 7, 1).text, /7th · next 5th/);
  assert.match(progressOf(BADGE_BY_ID.commission, 4, 1).text, /Major · next Admiral/);
});

ok('prizes: bronze at the 8th, celebrated once with its seal, journaled, saved; no title at bronze', () => {
  fresh();
  const g = stubGame();
  for (let i = 0; i < 7; i++) { if (i % 3 === 0) g.state.date.day++; g.kill({ type: 'sloop' }); }   // three a day at most
  assert.strictEqual(earned(g).broadside, undefined);
  g.kill({ type: 'sloop' });
  assert.strictEqual(earned(g).broadside, 1);
  assert.strictEqual(g.cel.calls.length, 1);
  assert.deepStrictEqual({ ...g.cel.calls[0], icon: !!g.cel.calls[0].icon }, { tier: 'bronze', name: 'Broadside Master', line: '', icon: true });
  assert.deepStrictEqual(evs(g, 'badge:earned').map(e => [e.id, e.tier]), [['broadside', 'bronze']]);
  assert.ok(evs(g, 'notify').some(e => (e.level === 1 || e.logOnly) && /Bronze badge: Broadside Master/.test(e.text)), 'journaled');
  assert.strictEqual(JSON.parse(mem.get(BADGE_KEY)).earned.broadside.tier, 1);
  g.kill({ type: 'sloop' });
  assert.strictEqual(g.cel.calls.length, 1, 'not celebrated again');
});

ok('several tiers at once: only the highest is celebrated; the first proud title is worn', () => {
  fresh();
  const g = stubGame({ captures: 29 });
  g.kill({ type: 'brig' });
  assert.strictEqual(earned(g).broadside, 2);
  assert.strictEqual(g.cel.calls.length, 1);
  assert.strictEqual(g.cel.calls[0].tier, 'silver'); assert.strictEqual(g.cel.calls[0].line, 'The Terror of the Seas');
  assert.strictEqual(g.state.nickname, 'the Terror of the Seas'); assert.strictEqual(g.state.nicknameOf, 'broadside');
  assert.deepStrictEqual(evs(g, 'nickname:changed').map(e => e.title), ['the Terror of the Seas']);
  // the worn title follows its badge to gold
  g.state.captures = 99; g.kill({ type: 'brig' });
  assert.strictEqual(g.state.nickname, 'the Scourge of the Main');
  assert.strictEqual(g.cel.calls.at(-1).tier, 'gold');
});

ok('counters from events: duels, escapes, mutiny, trade, rescues, misfortunes, colours struck', () => {
  fresh();
  const g = stubGame(), E = g.events.emit;
  E('duel:end', { result: { winner: 'player', stats: { player: { taken: 0 } } } });
  E('duel:end', { result: { winner: 'player', stats: { player: { taken: 2 } } } });
  E('duel:end', { result: { winner: 'enemy' } }); E('duel:end', { result: { winner: 'enemy' } });
  E('sneak:end', { kind: 'escape', result: { outcome: 'success' } }); E('sneak:end', { kind: 'infiltrate', result: { outcome: 'success' } }); E('sneak:end', { kind: 'escape', result: { outcome: 'caught' } });
  E('career:mutiny', { choice: 'duel', won: true }); E('career:mutiny', { choice: 'yield', won: false });
  E('trade', { side: 'sell', good: 'sugar', qty: 10, profit: 1800 }); E('trade', { side: 'sell', good: 'sugar', qty: 10, profit: 1300 }); E('trade', { side: 'buy', good: 'rum', qty: 5 }); E('trade', { side: 'sell', good: 'rum', qty: 2, profit: -50 });
  E('crew:rescued', { count: 6 }); E('encounter:resolved', { kind: 'castaways', men: 3 }); E('career:mission', { mission: { kind: 'rescue', men: 9 }, status: 'done' });
  E('player:downfall', { kind: 'shipwreck' }); E('player:downfall', { kind: 'prison' }); E('player:downfall', { kind: 'marooned' }); E('player:downfall', { kind: 'shipwreck' });
  E('ship:struck', { ship: { isPlayer: true } });
  const v = k => g.badges.value(k);
  assert.deepStrictEqual(['flawless', 'duelsLost', 'escapes', 'mutinies', 'profit', 'rescued', 'wrecks', 'prisons', 'marooned', 'struck'].map(v), [1, 2, 1, 1, 3100, 18, 2, 1, 1, 1]);
  const e = earned(g);
  assert.strictEqual(e.gaolbird, 1); assert.strictEqual(e.blackspot, 1); assert.strictEqual(e.merchant, 1); assert.strictEqual(e.rescuer, 1);
  assert.strictEqual(e.driftwood, 1); assert.strictEqual(e.pincushion, 1); assert.strictEqual(e.oldlag, undefined);
  assert.strictEqual(g.state.nickname, '', 'bronze: no title');
});

ok('mocking titles are never worn by themselves; the player can wear them', () => {
  fresh();
  const g = stubGame();
  for (let i = 0; i < 5; i++) g.events.emit('player:downfall', { kind: 'shipwreck' });
  assert.strictEqual(earned(g).driftwood, 2);
  assert.strictEqual(g.state.nickname, '');
  assert.strictEqual(g.cel.calls.at(-1).line, 'The Ever-Sinking');
  assert.ok(g.badges.titles().some(t => t.id === 'driftwood' && t.mock));
  assert.strictEqual(g.badges.wear('driftwood'), true);
  assert.strictEqual(g.state.nickname, 'the Ever-Sinking');
  assert.strictEqual(g.badges.wear('broadside'), false, 'a title not earned cannot be worn');
});

ok('derived counters: Top 10, missions, treasures, rank, towns, squadron, fortune, chart, place', () => {
  fresh();
  const g = stubGame(), s = g.state;
  s.lords = { a: { defeated: true, rankAt: 1 }, b: { defeated: true, rankAt: 4 }, c: { defeated: false } };
  s.missions = Array.from({ length: 5 }, () => ({ status: 'done' })).concat([{ status: 'failed' }]);
  s.treasure = { found: 1 }; s.rank = { english: 3, french: 6 }; s.landBattles = { won: 1, lost: 2 };
  s.fleet = [{}, {}, {}, {}]; s.savings = 30000; s.gold = 11000; g._found = 24; g._rank = 5;
  g.events.emit('career:day', {});
  const e = earned(g);
  assert.deepStrictEqual([e.lordbane, e.kingslayer, e.envoy, e.treasure, e.commission, e.sacker, e.commodore, e.coffers, e.chartmaker, e.feared], [1, 1, 1, 1, 2, 1, 2, 2, 2, 2]);
  // highest values are kept (the squadron sold, the gold spent, a place lost)
  s.fleet = []; s.savings = 0; s.gold = 0; g._rank = 9; g.events.emit('career:day', {});
  assert.deepStrictEqual([g.badges.value('fleet'), g.badges.value('fortune'), g.badges.value('place')], [4, 41000, 5]);
});

ok('hidden badges: treasure galleon, giant, four in one day, a beggar’s end', () => {
  fresh();
  const g = stubGame();
  g.kill({ type: 'galleon', treasure: true }, 'boarded');
  assert.strictEqual(earned(g).silverfleet, 2);
  g.player.type = 'sloop'; g.kill({ type: 'frigate' }, 'struck');
  assert.strictEqual(earned(g).giant, 3, 'a frigate beaten from a sloop');
  assert.strictEqual(earned(g).seawolf, undefined, 'two beaten today');
  g.kill({ type: 'sloop' }); g.state.date.day++; g.kill({ type: 'sloop' }); g.kill({ type: 'sloop' }); g.kill({ type: 'sloop' });
  assert.strictEqual(earned(g).seawolf, undefined, 'three today, one yesterday');
  g.kill({ type: 'sloop' });
  assert.strictEqual(earned(g).seawolf, 2, 'four beaten on the same day');
  assert.ok(g.cel.calls.some(c => c.name === 'Sea Wolf' && c.tier === 'silver' && c.line === 'The Sea Wolf'));
  g.events.emit('career:retire', { total: 12 });
  assert.strictEqual(earned(g).penniless, 1);
  assert.strictEqual(g.badges.value('retired'), 12);
  const L = g.badges.list();
  assert.ok(L.find(b => b.id === 'giant').sealed === false && L.find(b => b.id === 'storm').sealed === false);
  fresh();
  const h = stubGame();
  assert.ok(h.badges.list().filter(b => b.hidden).every(b => b.sealed), 'unearned hidden badges stay sealed');
});

ok('storm: an enemy beaten in a storm', () => {
  fresh();
  const g = stubGame();
  g.player.weatherKind = 'storm-edge'; g.kill({ type: 'brig' });
  g.player.weatherKind = null; g.sky.storm = 0.8; g.kill({ type: 'brig' });
  g.sky.storm = 0; g.kill({ type: 'brig' });
  assert.strictEqual(g.badges.value('storm'), 2); assert.strictEqual(earned(g).storm, 1);
});

ok('across careers: sums add up, bests do not; the nickname of a new career = the last worn', () => {
  fresh();
  const a = stubGame({ captures: 18, savings: 25000 });
  a.events.emit('career:day', {});
  assert.strictEqual(earned(a).broadside, 1); assert.strictEqual(earned(a).coffers, 1);
  // a second career: a new game in a fresh page (the store is read back from storage)
  const b = stubGame();
  b.events.emit('game:new', {});
  Object.assign(b.state, { captures: 14, savings: 22000 }); b.events.emit('career:day', {});
  assert.strictEqual(b.badges.value('prizes'), 32); assert.strictEqual(earned(b).broadside, 2, '18 + 14 prizes: silver');
  assert.strictEqual(b.badges.value('fortune'), 25000); assert.strictEqual(earned(b).coffers, 1, 'fortune: the best career only');
  assert.strictEqual(b.state.nickname, 'the Terror of the Seas', 'worn automatically');
  b.badges.wear('broadside');
  // a third career wears it from the start; “no nickname” is remembered too
  const c = stubGame(); c.events.emit('game:new', {});
  assert.strictEqual(c.state.nickname, 'the Terror of the Seas'); assert.strictEqual(c.state.nicknameChosen, true);
  c.badges.wear(null);
  const d = stubGame(); d.events.emit('game:new', {});
  assert.strictEqual(d.state.nickname, ''); assert.strictEqual(d.state.nicknameChosen, true);
  d.state.captures = 100; d.events.emit('career:day', {});
  assert.strictEqual(d.state.nickname, '', 'a chosen “no nickname” stays');
});

ok('an older save loaded again: its counters are set, never added twice', () => {
  fresh();
  const g = stubGame({ captures: 10 });
  g.events.emit('career:day', {});
  const run = JSON.parse(JSON.stringify(g.state.badgeRun));
  g.state.captures = 16; g.events.emit('career:day', {});
  assert.strictEqual(g.badges.value('prizes'), 16);
  // the player quits before the autosave: the save still says 10 prizes
  const h = stubGame(); Object.assign(h.state, { captures: 10, badgeRun: run }); h.events.emit('game:loaded', {});
  assert.strictEqual(h.badges.value('prizes'), 10);
  h.state.captures = 11; h.kill({ type: 'sloop' });
  assert.strictEqual(h.badges.value('prizes'), 12);
});

ok('old save without the fields: recreated, past deeds awarded quietly (one journal line, no celebration)', () => {
  fresh();
  const g = stubGame();
  const old = { name: 'Old Salt', captures: 34, missions: [{ status: 'done' }], date: { year: 1661, month: 2, day: 3 } };
  for (const k of Object.keys(g.state)) delete g.state[k];
  Object.assign(g.state, old);
  g.events.emit('game:loaded', {});
  assert.ok(g.state.badgeRun?.id); assert.strictEqual(g.state.nickname, 'the Terror of the Seas');
  assert.strictEqual(earned(g).broadside, 2);
  assert.strictEqual(g.cel.calls.length, 0);
  assert.strictEqual(evs(g, 'notify').filter(e => /past deeds/.test(e.text)).length, 1);
});

ok('absent, corrupt or malformed storage; a full storage', () => {
  fresh();
  mem.set(BADGE_KEY, '{"earned": {"broadside": {"tier": 2}, "nope": {"tier": 3}, "storm": {"tier": "x"}}, "careers": {"c1": {"n": {"prizes": 5, "bogus": 3, "rescued": "NaN"}, "at": 1}}, "worn": "zzz"}');
  let g = stubGame();
  assert.deepStrictEqual(earned(g), { broadside: 2 });
  assert.deepStrictEqual(g.badges.store.careers.c1.n, { prizes: 5 });
  assert.strictEqual(g.badges.store.worn, null);
  mem.set(BADGE_KEY, '{garbage' + 'x'.repeat(60));
  g = stubGame();
  assert.deepStrictEqual(g.badges.store, emptyStore());
  assert.ok(mem.get(BADGE_KEY + '.unreadable'), 'the unreadable store is kept aside once');
  assert.deepStrictEqual(parseStore(null), emptyStore()); assert.deepStrictEqual(parseStore('[1,2]'), emptyStore()); assert.deepStrictEqual(parseStore(42), emptyStore());
  // full: nothing thrown, the store lives on in memory and is written at the next change
  fresh(); g = stubGame(); full = true;
  for (let i = 0; i < 8; i++) g.kill({ type: 'sloop' });
  assert.strictEqual(earned(g).broadside, 1); assert.strictEqual(g.badges.saveFailed, true); assert.ok(!mem.has(BADGE_KEY));
  full = false; g.kill({ type: 'sloop' });
  assert.strictEqual(JSON.parse(mem.get(BADGE_KEY)).earned.broadside.tier, 1); assert.strictEqual(g.badges.saveFailed, false);
  // no storage at all (a ?shot= scene): memory only
  fresh(); const h = { ...stubGame() }; const s = stubGame(); s.params = new URLSearchParams('shot=port');
  const b2 = new Badges(Object.assign(s, { badges: null })); b2.debug.grant('storm', 3);
  assert.ok(!mem.has(BADGE_KEY), 'nothing written in a ?shot= scene');
});

ok('many careers: the oldest merged into `rest`, totals unchanged', () => {
  const st = emptyStore();
  for (let i = 0; i < BADGE_RULES.careersKept + 6; i++) mirrorCareer(st, `c${i}`, { prizes: 3, fortune: 1000 * i, place: 20 - i }, i);
  assert.strictEqual(Object.keys(st.careers).length, BADGE_RULES.careersKept);
  assert.strictEqual(counterValue(st, 'prizes'), 3 * (BADGE_RULES.careersKept + 6));
  assert.strictEqual(counterValue(st, 'fortune'), 1000 * (BADGE_RULES.careersKept + 5));
  assert.strictEqual(counterValue(st, 'place'), 20 - (BADGE_RULES.careersKept + 5));
});

ok('debug API: grant, set, reset (tools only)', () => {
  fresh();
  const g = stubGame();
  assert.ok(g.badges.debug.grant('kingslayer', 3)); assert.strictEqual(earned(g).kingslayer, 3);
  assert.strictEqual(g.state.nickname, 'the Crownbreaker');
  assert.ok(g.badges.debug.set('escapes', 3)); assert.strictEqual(earned(g).gaolbird, 2);
  g.badges.debug.reset(); g.events.emit('game:loaded', {});
  assert.deepStrictEqual(earned(g), {}); assert.strictEqual(g.state.nickname, '');
  assert.strictEqual(g.badges.counts().earned, 0);
});

ok('tavern talk: proud and mocking lines name the captain by his nickname', () => {
  const c = { nick: 'the Terror of the Seas', Nick: 'The Terror of the Seas', name: 'Captain Elias Thorne', prizes: 31, place: 4, far: 'Willemstad' };
  for (const f of [...NICK_TALK.proud, ...NICK_TALK.mock]) { const t = f(c); assert.ok(t.includes(c.nick) || t.includes(c.Nick), t); assert.ok(t.includes(c.name), t); assert.ok(!/  |undefined|NaN/.test(t), t); }
  assert.ok(NICK_TALK.chance > 0 && NICK_TALK.chance < 0.5);
});

console.log(`\n${n} ok, ${fails} échec(s)`);
if (fails) process.exit(1);

if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const fs = await import('node:fs');
  const shotsDir = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] : null; })();
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required']));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [], bad = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
  const chk = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) bad.push(msg); };
  const ev = (fn, a) => page.evaluate(fn, a);
  await page.goto(BASE + '?quality=low&dynres=0&portraits=0&start=portroyal', { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
  await ev(() => { localStorage.removeItem('tof.save.v1'); localStorage.removeItem('tof.badges'); localStorage.removeItem('tof.halloffame'); });
  // the Honours screen of the title menu, before any career
  await ev(() => { const m = window.__game.hud.menu; m._go('honours'); });
  chk(await ev(n => document.querySelectorAll('.honours-sheet .bdg-cell').length === n && /No career ended yet/.test(document.querySelector('.honours-sheet').textContent), BADGES.length), `Honours (title menu): ${BADGES.length} medallions, no career yet`);
  await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m.back(); m._go('captain'); m.sheet.name = 'Elias Thorne'; m._start(); });
  await page.waitForTimeout(1500);
  await ev(() => {
    const g = window.__game;
    g.hud.hints._proAct?.('skip'); if (g.hud.hints) g.hud.hints.allowed = false;
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
    g.state.gold = 2000; g.state.food = 999; g.state.morale = 90;
  });
  const step = (secs = 0.05) => ev(s => { const g = window.__game; g.step(0); g.hud.update(1 / 60); g.hud.celebrations.advance(s); g.input.endFrame(); }, secs);
  const still = () => ev(() => { const s = document.createElement('style'); s.dataset.bdgTest = '1'; s.textContent = '.cel, .cel *{animation:none!important}'; document.head.appendChild(s); });
  const settle = () => ev(() => document.querySelector('style[data-bdg-test]')?.remove());
  const render = () => ev(() => { const g = window.__game; g.hud.update(1 / 60); g.post?.render ? g.post.render(1 / 60) : g.renderer.render(g.scene, g.camera); });
  const shot = async (name, sizes = [[1600, 900], [1366, 768]], before) => {
    if (!shotsDir) return;
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(200);
      if (before) await before();
      await render();
      try { await page.screenshot({ path: `${shotsDir}/${name}-${w}x${h}.png`, timeout: 120000 }); } catch (e) { console.log(`(capture ${name} skipped: ${e.message.split('\n')[0]})`); }
    }
    await page.setViewportSize({ width: 1600, height: 900 });
  };
  const drain = async () => { for (let i = 0; i < 200 && await ev(() => { const c = window.__game.hud.celebrations; return !!(c.current || c.queue.length || c.pending.length); }); i++) await step(0.25); await step(0.5); };
  const waitShow = async () => { for (let i = 0; i < 40 && !(await ev(() => !!window.__game.hud.celebrations.current)); i++) await step(0.1); };

  // ---- a real prize that earns the bronze badge: the prize first, then the badge, once, with its seal ----
  await ev(() => { const g = window.__game; g.state.captures = 7; });
  await ev(() => {
    const g = window.__game, p = g.player;
    const e = window.__prize = g.combat.spawnAI({ type: 'merchantman', faction: 'spanish', role: 'merchant', x: p.position.x + 60, z: p.position.z + 60, heading: 0, name: 'Santa Clara' });
    e.lastAttacker = p;
    g.boarding.active = true; g.boarding._captureScreen(p, e, { winner: 'player', reason: 'wounds' });
  });
  await step(0.1);
  await ev(() => { const g = window.__game; g.boarding._resolveCapture(g.player, window.__prize, 'captured'); });
  const seen = [];
  for (let i = 0; i < 120; i++) {
    await step(0.2);
    const c = await ev(() => { const c = window.__game.hud.celebrations.current; return c ? { level: c.level, title: c.title, tier: c.tier || '', seal: !!c.el.querySelector('.cel-seal svg'), cls: c.el.className } : null; });
    if (c && !seen.some(s => s.title === c.title)) { seen.push(c); if (c.level === 'large' && shotsDir) { await still(); await shot('celebration-bronze', [[1600, 900], [1366, 768]]); await settle(); } }
    if (!c && seen.length >= 2 && !(await ev(() => window.__game.hud.celebrations.queue.length))) break;
  }
  const map = seen.findIndex(s => /treasure map/.test(s.title)); if (map >= 0) seen.splice(map, 1);   // the prize's chest may hold one (luck): not the subject here
  chk(seen.length === 2 && seen[0].level === 'medium' && seen[1].level === 'large' && seen[1].title === 'Broadside Master' && seen[1].tier === 'bronze' && /tier-bronze/.test(seen[1].cls) && seen[1].seal,
    `prise puis insigne de bronze, une fois chacun, sceau de bronze : ${seen.map(s => `${s.level} « ${s.title} » ${s.tier}`).join(' → ')}`);
  chk(await ev(() => window.__game.hud.toasts.log.some(l => /Bronze badge: Broadside Master/.test(l.text))), 'insigne inscrit au journal');
  chk(await ev(() => JSON.parse(localStorage.getItem('tof.badges')).earned.broadside.tier === 1), 'insigne enregistré (tof.badges)');
  // ---- silver and gold celebrations (one at a time), title line ----
  for (const [tier, id, val] of [['silver', 'storm', 5], ['gold', 'gaolbird', 8]]) {
    await drain();
    await ev(([id, val]) => window.__game.badges.debug.set(id === 'storm' ? 'storm' : 'escapes', val), [id, val]);
    await waitShow();
    const c = await ev(() => { const c = window.__game.hud.celebrations.current; return c && { tier: c.tier, title: c.title, sub: c.sub, cls: c.el.className }; });
    chk(c && c.tier === tier && new RegExp(`tier-${tier}`).test(c.cls) && /^New title: /.test(c.sub), `célébration ${tier} : ${c && `${c.title} · ${c.sub}`}`);
    if (shotsDir) { await still(); await shot(`celebration-${tier}`); await settle(); }
  }
  await drain();
  // the first proud title was worn automatically (silver Storm Rider)
  chk(await ev(() => window.__game.state.nickname === 'the Storm Rider'), `surnom porté d’office : ${await ev(() => window.__game.state.nickname)}`);
  // ---- the Ledger: few badges, then the chooser ----
  const key = k => ev(k => dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true })), k);
  const toBadges = () => ev(() => { const s = document.querySelector('.registry'); const t = document.querySelector('.registry .bdg-sec'); s.scrollTop = t.offsetTop - 40; });
  await key('l');
  const led = await ev(() => ({ head: document.querySelector('.registry .cap-line')?.textContent || '', cells: document.querySelectorAll('.registry .bdg-cell').length, earned: document.querySelectorAll('.registry .bdg-cell:not(.locked):not(.sealed)').length,
    sealed: document.querySelectorAll('.registry .bdg-cell.sealed').length, chips: [...document.querySelectorAll('.registry .nick-row .btn')].map(b => b.textContent),
    me: document.querySelector('.registry table.top10 tr.me')?.textContent || '', over: (() => { const s = document.querySelector('.registry'); return [...s.querySelectorAll('.bdg-cell')].some(c => c.getBoundingClientRect().right > s.getBoundingClientRect().right + 1); })() }));
  chk(led.head.includes('Captain Elias Thorne, the Storm Rider') && led.cells === BADGES.length && led.earned === 3 && led.sealed === BADGES.filter(b => b.hidden).length && !led.over, `Ledger : en-tête « ${led.head.split('Badges')[0]} », ${led.cells} cases, ${led.earned} gagnés, ${led.sealed} scellés`);
  chk(led.me.includes('the Storm Rider'), `Top 10 : « ${led.me.slice(0, 80)} »`);
  chk(led.chips.join('|') === 'No nickname|The Uncatchable|The Storm Rider', `choix du surnom : ${led.chips.join(' | ')}`);
  await shot('ledger-few', undefined, toBadges);
  // wear another title from the chooser
  await ev(() => document.querySelector('.registry .nick-row [data-nick="gaolbird"]').click());
  const after = await ev(() => ({ nick: window.__game.state.nickname, head: document.querySelector('.registry .cap-line').textContent, sel: document.querySelector('.registry .nick-row .btn.sel')?.dataset.nick, worn: JSON.parse(localStorage.getItem('tof.badges')).worn }));
  chk(after.nick === 'the Uncatchable' && after.head.includes('the Uncatchable') && after.sel === 'gaolbird' && after.worn === 'gaolbird', `surnom choisi dans le Ledger : ${after.nick}`);
  await shot('nickname-chooser', undefined, toBadges);
  await key('l');
  // ---- many badges ----
  await ev(() => { const d = window.__game.badges.debug; for (const [id, t] of [['broadside', 3], ['blade', 2], ['chartmaker', 1], ['lordbane', 2], ['kingslayer', 1], ['feared', 3], ['blackspot', 1], ['merchant', 2], ['envoy', 3], ['treasure', 2], ['commission', 2], ['commodore', 1], ['rescuer', 2], ['sacker', 1], ['coffers', 2], ['driftwood', 2], ['oldlag', 1], ['sandbank', 3], ['pincushion', 1], ['giant'], ['seawolf']]) d.grant(id, t); });
  await drain();
  await key('l');
  chk(await ev(() => document.querySelectorAll('.registry .bdg-cell:not(.locked):not(.sealed)').length >= 22 && document.querySelectorAll('.registry .nick-row .btn').length >= 17), 'Ledger : beaucoup d’insignes, beaucoup de titres');
  await shot('ledger-many', undefined, toBadges);
  await shot('ledger-top10', undefined, () => ev(() => { document.querySelector('.registry').scrollTop = 0; }));
  await key('l');
  // ---- the tavern: a rumour that names the captain by his nickname ----
  const rum = await ev(() => {
    const g = window.__game, port = g.islands.ports.find(p => p.id === 'portroyal'), out = [];
    for (let k = 0; k < 24; k++) out.push(...g.living.rumours(port, k).filter(r => r.nick).map(r => r.text));
    return { n: out.length, sample: out[0] || '' };
  });
  chk(rum.n >= 3 && rum.n <= 16 && /[Tt]he Uncatchable/.test(rum.sample), `rumeurs : ${rum.n}/24 visites parlent du capitaine — ${rum.sample}`);
  if (shotsDir) {
    await ev(() => { const g = window.__game, port = g.islands.ports.find(p => p.id === 'portroyal'); g.state.extraRumour = 0; for (let k = 0; k < 24; k++) { if (g.living.rumours(port, k).some(r => r.nick)) { g.state.extraRumour = k; break; } } g.ports.enter(port, 'tavern'); });
    await page.waitForTimeout(2500);
    for (let i = 0; i < 20 && !(await ev(() => !!document.querySelector('.card.board blockquote'))); i++) await page.waitForTimeout(500);
    await shot('tavern-rumour', undefined, () => ev(() => { const q = [...document.querySelectorAll('blockquote')].find(b => /Uncatchable/.test(b.textContent)); q?.scrollIntoView({ block: 'center' }); if (q) q.style.outline = '2px dashed #8e1b1b'; }));
    chk(await ev(() => [...document.querySelectorAll('blockquote')].some(b => /Uncatchable/.test(b.textContent))), 'taverne : la rumeur est affichée');
    await ev(() => { const g = window.__game; g.ports.screen.close?.(); g.ports.isOpen = false; g.ports.stage?.clear?.(); g.mode = 'sail'; g.hud.show(true); });
  }
  // ---- end of career: nickname, badges of this career, roll of honour ----
  await ev(() => { const g = window.__game; g.state.captures = 40; g.retirement.retire('voluntary'); });
  const end = await ev(() => { const s = document.querySelector('.retire-sheet'); return { sub: [...s.querySelectorAll('.sub')].map(x => x.textContent).join(' / '), strip: s.querySelectorAll('.bdg-strip .bdg-cell').length, hof: s.querySelector('ol.hof li.me')?.textContent || '' }; });
  chk(end.sub.includes('Captain Elias Thorne, the Uncatchable') && end.strip >= 20 && end.hof.includes('Elias Thorne, the Uncatchable'), `fin de carrière : ${end.strip} insignes, « ${end.hof} »`);
  chk(await ev(() => JSON.parse(localStorage.getItem('tof.halloffame'))[0].nick === 'the Uncatchable'), 'tableau d’honneur : surnom enregistré');
  await shot('end-screen');
  await shot('end-screen-roll', undefined, () => ev(() => { const s = document.querySelector('.retire-sheet'); s.scrollTop = s.scrollHeight; }));
  // ---- the title menu's Honours after the career ----
  await ev(() => { const g = window.__game; g.retirement.el.classList.remove('on'); g.hud.menu.open('title'); g.hud.menu._go('honours'); });
  chk(await ev(() => /Elias Thorne, the Uncatchable/.test(document.querySelector('.honours-sheet ol.hof')?.textContent || '')), 'Honours : la carrière et son surnom');
  await shot('honours');
  // ---- the medallion contact sheet, at their real size and enlarged ----
  if (shotsDir) {
    await ev(async () => {
      const art = await import('/src/ui/badgeArt.js');
      document.querySelector('.menu-layer')?.classList.remove('show');
      const L = window.__game.badges.list(), box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;z-index:99;overflow:hidden;padding:12px 18px;background:#ecdcb6;font-family:var(--txt);color:#2a1c10;font-size:13px';
      const m = (b, t) => art.medalHtml({ id: b.id, tier: t, tierName: ['', 'bronze', 'silver', 'gold'][t], mock: b.mock });
      box.innerHTML = '<div style="font-family:var(--sc);font-size:18px;margin-bottom:6px">Badge medallions: not earned, bronze, silver, gold at their real size (13 px), then enlarged</div>'
        + L.map(b => `<div style="display:inline-flex;align-items:center;gap:6px;width:32%;margin:2px 0"><span style="width:10.5em">${b.name}${b.hidden ? ' (hidden)' : ''}</span>${[0, 1, 2, 3].map(t => m(b, t)).join('')}<span style="font-size:24px">${m(b, 3)}</span></div>`).join('')
        + `<div style="margin-top:6px;display:flex;align-items:center;gap:8px">A hidden badge, sealed: ${art.medalHtml({ id: 'giant', sealed: true })}<span style="font-size:24px">${art.medalHtml({ id: 'giant', sealed: true })}</span></div>`;
      document.body.appendChild(box);
    });
    await page.screenshot({ path: `${shotsDir}/medallions-contact-sheet.png`, fullPage: false });
  }
  chk(errors.length === 0, `console : ${errors.length} erreur(s) ${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
  if (bad.length) { console.log(`\n${bad.length} échec(s)`); process.exit(1); }
  console.log('\nnavigateur OK');
}
