// Scripted test of the celebrations (src/ui/celebrations.js): every real event wired to a level is fired through the
// game's own code (map piece, profitable sale, prize, mission, treasure, promotion, Top 10 captain, captivity,
// marooning, shipwreck, mutiny) plus the public API (discovery, fished-up object, badge). For each: the right level
// shows, then ends; the echoing message is not shown a second time (no toast, no banner, no port slip, but it is in the
// journal); the centre of the screen stays clear; the right sound cue is requested (and, when the audio context runs,
// one stinger only). Also: queue in story order (prize + promotion), suspension behind the journal, the toast banner
// waiting on the ribbon, unprofitable and share-out sales not celebrated, zero console errors.
// The reward panel (src/ui/rewards.js) is switched off here, so the fallback ribbons of those events are checked.
// Usage: node tools/test-celebrations.mjs [--shots folder] [--sizes 1366x768,1600x900] [--q "quality=low"]
// The full checks run at the first size; the next sizes only capture the screenshots. Render loop stopped: the HUD and
// the celebrations are stepped by hand (celebrations.advance). Exit code 1 on any failure or console error.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const SHOTS = arg('--shots');
const Q = arg('--q') ?? 'quality=low&dynres=0&portraits=0';
const SIZES = (arg('--sizes') || '1366x768').split(',').map(s => s.split('x').map(Number));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch(launchOpts(['--autoplay-policy=no-user-gesture-required']));
const results = [], errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

for (const [si, [W, H]] of SIZES.entries()) {
  const full = si === 0, tag = `${W}x${H}`;
  console.log(`\n=== ${tag}${full ? '' : ' (screenshots only)'} ===`);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[console ${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[pageerror ${tag}] ${e.message}`));
  const ev = (fn, a) => page.evaluate(fn, a);
  const ok = (name, cond, info) => { if (full) check(name, cond, info); };

  await page.goto(`${BASE}?${Q}`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
  if (await ev(() => window.__error)) { console.log('STARTUP ERROR', await ev(() => window.__error)); process.exit(1); }
  await ev(() => {
    const g = window.__game; g.renderer.setAnimationLoop(null);
    const m = g.hud.menu; m._go('captain'); m._start();
  });
  await page.waitForTimeout(1500);
  await ev(() => {
    const g = window.__game;
    g.hud.hints._proAct('skip'); g.hud.hints.allowed = false;   // no prologue panel nor hint card in the pictures
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
    g.audio.start();
    const a = g.audio, orig = a._sting.bind(a); a.stingLog = []; a._sting = (k, f) => { if (k) a.stingLog.push(k); orig(k, f); };
    g.state.gold = 5000;
    g.rewards.allowed = false;   // the ribbons alone here: the reward panel that takes missions, promotions, Top 10 and treasures is tested by test-reward-panel.mjs
  });
  // one frame: game, HUD (toasts) and celebrations stepped by `secs`
  const step = (secs = 0.05) => ev(s => { const g = window.__game; g.step(0); g.hud.update(1 / 60); g.hud.celebrations.advance(s); g.input.endFrame(); }, secs);
  const run = async secs => { for (let t = 0; t < secs; t += 0.25) await step(0.25); };
  const st = () => ev(() => {
    const g = window.__game, c = g.hud.celebrations, cur = c.current, el = cur?.el, r = el?.getBoundingClientRect();
    return { level: cur?.level || null, title: cur?.title || '', sub: cur?.sub || '', ctx: cur?.ctx || null, sheet: !!cur?.sheet,
      held: !!el?.classList.contains('held'), rect: r ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null, queue: c.queue.map(q => q.level + ':' + q.title),
      cue: g.audio.celLog?.at(-1) || null, cues: (g.audio.celLog || []).slice(), stings: g.audio.stingLog.slice(), audio: g.audio.ctx?.state || 'none',
      toasts: [...document.querySelectorAll('#hud .toasts .toast:not(.out)')].map(t => t.textContent), toastQ: g.hud.toasts.queue.map(q => q.text),
      banner: g.hud.toasts._bOn ? g.hud.toasts._bText : '', bq: g.hud.toasts.bq.map(b => b.text),
      slips: [...document.querySelectorAll('.ptoast')].map(t => t.textContent), coins: document.querySelectorAll('.cel-coin').length,
      journal: g.hud.toasts.log.slice(0, 10).map(l => l.text), W: innerWidth, H: innerHeight };
  });
  // the central box (where the ships are) must stay free
  const clear = s => !s.rect || s.sheet || s.rect.r < s.W * 0.3 || s.rect.l > s.W * 0.7 || s.rect.b < s.H * 0.36 || s.rect.t > s.H * 0.64;
  // largest footprint of the celebration over its entry animation (animations paused and sampled every 50 ms), and
  // the HUD elements / sheet text it must never cover
  const overlaps = () => ev(() => {
    const g = window.__game, c = g.hud.celebrations.current; if (!c) return null;
    const parts = [c.el, ...c.el.querySelectorAll('.cel-ribbon, .cel-seal, .cel-roundel, .cel-medal, .cel-cap')];
    const anims = c.el.getAnimations({ subtree: true }), u = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 };
    const add = () => { for (const p of parts) { const r = p.getBoundingClientRect(); if (!r.width) continue; u.l = Math.min(u.l, r.left); u.t = Math.min(u.t, r.top); u.r = Math.max(u.r, r.right); u.b = Math.max(u.b, r.bottom); } };
    const saved = anims.map(a => a.currentTime);
    for (let t = 0; t <= 1300; t += 50) { for (const a of anims) { a.pause(); a.currentTime = t; } add(); }
    anims.forEach((a, i) => { a.currentTime = saved[i]; a.play(); });
    add();
    const vis = e => e && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.05 && e.getBoundingClientRect().width > 0;
    const keep = [];
    const hudOn = g.hud.visible;
    if (hudOn) {
      for (const [n, sel] of [['resource band', '.res-band'], ['ledger strip', '.ledger-strip'], ['goal line', '.goal-line:not(.off)'], ['mission brief', '.mission-brief'], ['target card', '.target:not(.off)']]) { const e = document.querySelector('#hud ' + sel); if (vis(e)) keep.push([n, e.getBoundingClientRect()]); }
      for (const e of document.querySelectorAll('#hud .prompt:not(.off)')) if (vis(e)) keep.push(['prompt', e.getBoundingClientRect()]);
      const ch = document.querySelector('#hud .chart'); if (vis(ch)) { const r = ch.getBoundingClientRect(); keep.push(['chart', { left: r.left, top: r.top, right: r.right, bottom: r.bottom + 2.6 * parseFloat(getComputedStyle(ch).fontSize) }]); }
    }
    for (const sel of ['.board-screen.on .board-sheet h2', '.board-screen.on .board-sheet .sub']) { const e = document.querySelector(sel); if (e) keep.push(['sheet text', e.getBoundingClientRect()]); }
    const hit = keep.filter(([, r]) => u.l < r.right - 1 && u.r > r.left + 1 && u.t < r.bottom - 1 && u.b > r.top + 1).map(([n, r]) => `${n} ${[r.left, r.top, r.right, r.bottom].map(Math.round).join(',')}`);
    return { hit, box: [u.l, u.t, u.r, u.b].map(Math.round) };
  });
  const shot = async name => {
    if (!SHOTS) return;
    await ev(() => { const g = window.__game; g.hud.update(1 / 60); g.post.render(1 / 60); });
    try { await page.screenshot({ path: `${SHOTS}/${name}-${tag}.png`, timeout: 120000 }); } catch (e) { console.log(`(capture ${name} skipped: ${e.message.split('\n')[0]})`); }
  };
  const settle = async () => { await ev(() => document.querySelector('style[data-cel-test]')?.remove()); };
  // pictures in the resting state of the animations (the entry animations would be caught half-way otherwise)
  const still = () => ev(() => { const s = document.createElement('style'); s.dataset.celTest = '1'; s.textContent = '.cel, .cel *{animation:none!important}'; document.head.appendChild(s); });
  const waitEnd = async (max = 8) => { for (let t = 0; t < max; t += 0.25) { await step(0.25); if (!(await ev(() => !!window.__game.hud.celebrations.current))) return true; } return false; };
  const expectShow = async (name, level, { cue, ctxName, absent = [], pic, wantCoins = false, wantSting } = {}) => {
    for (let i = 0; i < 12 && !(await ev(() => !!window.__game.hud.celebrations.current)); i++) await step(0.1);
    const s = await st();
    if (!s.level) console.log('   (not shown:', JSON.stringify(await ev(() => { const g = window.__game, c = g.hud.celebrations; return { q: c.queue.map(x => x.level), blocked: c._blocked(c.queue[0]), mode: g.mode, vis: g.hud.visible, bOn: g.hud.toasts._bOn, banner: g.hud.toasts._bText, ports: g.ports.isOpen, boarding: g.boarding.active, gap: c._gap }; })), ')');
    ok(`${name}: ${level} shown`, s.level === level, `${s.level} « ${s.title} » · ${s.sub}`);
    if (ctxName) ok(`${name}: placed ${ctxName}`, (s.sheet ? 'sheet' : s.ctx) === ctxName, s.sheet ? 'sheet' : s.ctx);
    if (cue) ok(`${name}: sound cue “${cue}”`, s.cue === cue, `${s.cue}${wantSting ? ` · stingers ${s.stings.join(',') || '—'} (audio ${s.audio})` : ''}`);
    if (wantSting && s.audio === 'running') ok(`${name}: one stinger “${wantSting}”`, s.stings.filter(k => k === wantSting).length === 1, s.stings.join(','));
    ok(`${name}: centre of the screen clear`, clear(s), JSON.stringify(s.rect));
    if (s.level) { const o = await overlaps(); check(`${name} [${tag}]: covers no HUD element nor sheet text`, o && !o.hit.length, o ? `${o.hit.join(', ') || 'clear'} · ${o.box.join(',')}` : 'no element'); }
    for (const rx of absent) {
      const twice = [...s.toasts, ...s.toastQ, s.banner, ...s.bq, ...s.slips].filter(t => rx.test(t));
      ok(`${name}: not told twice (${rx.source.slice(0, 28)})`, !twice.length && s.journal.some(t => rx.test(t)), twice.join(' | ') || 'journal ok');
    }
    if (wantCoins) ok(`${name}: coins fly to the purse`, s.coins > 0, `${s.coins} coins`);
    if (pic) { await still(); await page.waitForTimeout(wantCoins ? 900 : 50); await shot(pic); await settle(); }
    const ended = await waitEnd();
    ok(`${name}: ends`, ended);
    return s;
  };
  // empty the queue, then forget the sounds heard
  const reset = async () => {
    for (let i = 0; i < 160 && await ev(() => { const c = window.__game.hud.celebrations; return !!(c.current || c.queue.length || c.pending.length); }); i++) await step(0.25);
    await step(0.5);
    await ev(() => { const g = window.__game; g.audio.stingLog.length = 0; g.audio._lastSting = 0; });
  };

  // ---------------- small: a piece of a treasure map (fortune.addMapPiece) ----------------
  await reset();
  await ev(() => window.__game.fortune.addMapPiece(1));
  await expectShow('map piece', 'small', { cue: 'small', ctxName: 'sea', absent: [/piece of a treasure map/i], pic: 'small-map-piece' });

  // ---------------- public API: discovery, fished-up object ----------------
  await reset();
  await ev(() => window.__game.hud.celebrations.discovery({ title: 'A wreck on the reef', sub: 'Her stern still above water', icon: 'spyglass' }));
  await expectShow('discovery (API)', 'small', { cue: 'small' });
  await reset();
  await ev(() => window.__game.hud.celebrations.fishedUp({ title: 'A brass compass', sub: 'Hauled up in the net', gold: 40 }));
  await expectShow('fished-up object (API)', 'small', { cue: 'small' });

  // ---------------- medium: a prize (boarding capture sheet → keep her) ----------------
  await reset();
  await ev(() => {
    const g = window.__game, p = g.player;
    const e = window.__prize = g.combat.spawnAI({ type: 'merchantman', faction: 'spanish', role: 'merchant', x: p.position.x + 60, z: p.position.z + 60, heading: 0, name: 'Santa Clara' });
    g.boarding.active = true; g.boarding._captureScreen(p, e, { winner: 'player', reason: 'wounds' });
  });
  await step(0.1);
  ok('prize: nothing over the capture sheet', !(await st()).level);
  await ev(() => { const g = window.__game; g.boarding._resolveCapture(g.player, window.__prize, 'captured'); });
  await expectShow('prize', 'medium', { cue: 'medium', ctxName: 'sea', absent: [/joins your squadron/], pic: 'medium-prize', wantCoins: true, wantSting: 'victory' });

  // ---------------- medium: mission accomplished ----------------
  await reset();
  await ev(() => {
    const g = window.__game, c = g.career, port = g.islands.ports.find(p => p.faction === 'english' && !p.haven) || g.islands.ports[0];
    const m = c.offerMissions(port).filter(x => x.kind !== 'escort')[0]; c.accept(m); c._complete(m);
  });
  await expectShow('mission', 'medium', { cue: 'medium', ctxName: 'sea', absent: [/^Mission accomplished/], pic: 'medium-mission', wantCoins: true, wantSting: 'victory' });

  // ---------------- medium: treasure dug up ----------------
  await reset();
  await ev(() => { const f = window.__game.fortune; for (let i = 0; i < 4; i++) f.addMapPiece(1); });
  await step(0.05);
  ok('map pieces of one moment: one medallion (the last)', (await ev(() => window.__game.hud.celebrations.current?.title)) === 'The treasure map is whole' && !(await ev(() => window.__game.hud.celebrations.queue.length)));
  await reset();
  await ev(() => window.__game.fortune.tryDig());
  await expectShow('treasure', 'medium', { cue: 'medium', absent: [/spades strike/], pic: 'medium-treasure', wantCoins: true });

  // ---------------- large: Top 10 captain defeated ----------------
  await reset();
  await ev(() => { const g = window.__game, id = Object.keys(g.state.lords)[0]; g.lords._onBeaten({ lordId: id, lastAttacker: g.player }, 'struck', true); });
  await expectShow('Top 10 captain', 'large', { cue: 'large', ctxName: 'sea', absent: [/is defeated!/], pic: 'large-lord', wantCoins: true, wantSting: 'fanfare' });

  // ---------------- large: badge (API) ----------------
  await reset();
  await ev(() => window.__game.hud.celebrations.badge({ tier: 'gold', name: 'Scourge of the Main', line: 'The Terror of the Seas' }));
  await expectShow('badge (API)', 'large', { cue: 'large', pic: 'large-badge-gold' });
  for (const tier of ['bronze', 'silver']) {
    await reset(); await ev(t => window.__game.hud.celebrations.badge({ tier: t, name: 'Sharp Eye' }), tier); await step(0.5);
    ok(`badge ${tier}: seal coloured`, await ev(t => !!document.querySelector(`.cel-large.tier-${t}`), tier));
    if (tier === 'silver') { await still(); await shot('large-badge-silver'); await settle(); }
    await waitEnd();
  }

  // ---------------- dark: mutiny (given in) ----------------
  await reset();
  await ev(() => window.__game.career._mutinyApply('yield'));
  await expectShow('mutiny', 'dark', { cue: 'mutiny', ctxName: 'sea', absent: [/^Mutiny!/], pic: 'dark-mutiny' });

  // ---------------- medium: the first mutiny put down by the sword, and only the first ----------------
  await reset();
  await ev(() => { delete window.__game.state.mutinyQuelled; window.__game.career._mutinyApply('duel', true); });
  await expectShow('first mutiny put down', 'medium', { cue: 'medium', ctxName: 'sea', absent: [/lay down their arms/], pic: 'medium-mutiny-quelled' });
  await reset();
  await ev(() => window.__game.career._mutinyApply('duel', true));
  await step(0.3); ok('second mutiny put down: not celebrated', !(await st()).level);

  // ---------------- queue: prize and promotion at once, story order; the toast banner waits ----------------
  await reset();
  await ev(() => {
    const g = window.__game, p = g.player, s = g.state;
    const e = g.combat.spawnAI({ type: 'merchantman', faction: 'dutch', role: 'merchant', x: p.position.x - 60, z: p.position.z + 60, heading: 0, name: 'Zeemeeuw' });
    g.boarding.active = true; g.boarding._captureScreen(p, e, { winner: 'player', reason: 'wounds' });
    s.merit.english = 99; s.reputation = s.reputation || {};
    g.career.promote('english');                         // honours first in time…
    g.boarding._resolveCapture(p, e, 'captured');        // …the prize in the same moment
    g.events.emit('notify', { text: 'War! The French and the Dutch are at war.', kind: 'major', tone: 'bad', topic: 'diplomacy' });
  });
  await step(0.05);
  let q = await st();
  ok('queue: the prize first, the promotion waits', q.level === 'medium' && q.queue.some(x => x.startsWith('large')), `${q.level} · queue ${q.queue.join(' / ')}`);
  ok('queue: the toast banner waits under the ribbon', !q.banner && q.bq.some(t => /^War!/.test(t)), `banner « ${q.banner} » queued ${q.bq.length}`);
  ok('promotion: no banner nor toast of its own', ![...q.toasts, ...q.bq, q.banner].some(t => /Promoted to the rank/.test(t)) && q.journal.some(t => /Promoted to the rank/.test(t)));
  // suspension behind the journal (J)
  await ev(() => window.__game.hud.toasts.journal.open());
  const age0 = await ev(() => window.__game.hud.celebrations.current.age);
  await run(1);
  q = await st();
  ok('journal open: celebration held, its clock stopped', q.held && Math.abs((await ev(() => window.__game.hud.celebrations.current.age)) - age0) < 1e-6);
  await ev(() => window.__game.hud.toasts.journal.close());
  await step(0.05);
  ok('journal closed: celebration resumes', !(await st()).held);
  await waitEnd();
  await step(0.4); await step(0.1);
  q = await st();
  ok('queue: then the promotion (large)', q.level === 'large' && /English|Ensign|Lieutenant|Captain|rank/i.test(q.title + q.sub), `${q.level} « ${q.title} »`);
  await waitEnd();
  for (let i = 0; i < 6; i++) await step(0.25);
  q = await st();
  ok('toast banner shown once the ribbon is gone', /^War!/.test(q.banner) || q.journal.some(t => /^War!/.test(t)), q.banner);
  await ev(() => { const t = window.__game.hud.toasts; t._bT = 0; t.update(); });

  // ---------------- small in port: profitable sale; unprofitable sale and share-out not celebrated ----------------
  await ev(() => {
    const g = window.__game, port = g.islands.ports.find(p => p.faction === 'english' && !p.haven) || g.islands.ports[0];
    window.__port = port; g.ports.enter(port, 'market');
  });
  await page.waitForTimeout(2500);
  await reset();
  const sale = await ev(async () => {
    const g = window.__game, st = g.state, port = window.__port, eco = await import('/src/game/economy.js');
    const good = 'sugar', q = eco.quote(g, port, good);
    st.cargo[good] = 150; st.ledger ||= { cost: {}, profit: 0, spent: 0, earned: 0 }; st.ledger.cost[good] = Math.round(q.sell * 150 * 0.4);   // bought cheap
    g.ports.sell(port, good, 150);
    return { price: q.sell };
  });
  await step(0.1); ok('sale: judged once the selling stops (not at once)', !(await st()).level);
  await page.waitForTimeout(1700);
  await expectShow(`profitable sale (sugar at ${sale.price})`, 'small', { cue: 'small', ctxName: 'port', pic: 'small-sale-port' });
  if (full) {
    await ev(async () => { const g = window.__game, st = g.state, port = window.__port, eco = await import('/src/game/economy.js'); const q = eco.quote(g, port, 'sugar'); st.cargo.sugar = 40; st.ledger.cost.sugar = Math.round(q.sell * 40 * 0.95); g.ports.sell(port, 'sugar', 40); });
    await page.waitForTimeout(1700); await step(0.1);
    ok('sale at a thin margin: not celebrated', !(await st()).level);
    await ev(async () => { const g = window.__game, st = g.state, port = window.__port, eco = await import('/src/game/economy.js'); const q = eco.quote(g, port, 'sugar'); st.cargo.sugar = 40; st.ledger.cost.sugar = Math.round(q.sell * 40 * 0.2); g.career.divide(port); });
    await page.waitForTimeout(1700); await step(0.1);
    q = await st();
    ok('share-out sale: not celebrated', q.level !== 'small' || !/profit/i.test(q.title), q.title);
    await waitEnd();
  }

  // ---------------- large in port: promotion at the governor's ----------------
  await reset();
  await ev(() => { const g = window.__game; g.ports.goto('governor', true); g.state.merit.english = 199; g.career.promote('english'); });
  await page.waitForTimeout(800);
  await expectShow('promotion in port', 'large', { cue: 'large', ctxName: 'port', absent: [/Promoted to the rank/], pic: 'large-promotion-port', wantSting: 'fanfare' });
  await ev(() => { const g = window.__game; g.ports.leave?.() ?? g.ports.close?.(); });
  await page.waitForTimeout(1500);
  await ev(() => { const g = window.__game; if (g.mode !== 'sail') { g.mode = 'sail'; g.hud.show(true); } });

  // ---------------- dark: prison, marooning, shipwreck (stamped on their sheet) ----------------
  const sheetCase = async (name, fn, cue, pic) => {
    await reset();
    await ev(fn);
    await expectShow(name, 'dark', { cue, ctxName: 'sheet', pic, wantSting: 'defeat' });
    await ev(() => { const b = document.querySelector('.board-screen.on button[data-c="ok"]'); b?.click(); });
    await step(0.1);
    const s = await st();
    ok(`${name}: no second defeat stinger when the sheet closes`, s.audio !== 'running' || s.stings.filter(k => k === 'defeat').length === 1, s.stings.join(','));
  };
  await sheetCase('prison', () => { const g = window.__game; g.boarding._captivityScreen(g.player, { faction: 'spanish', _captain: { name: 'Don Test' }, alive: false }, { cause: 'struck', noEscape: true }); }, 'prison', 'dark-prison');
  await sheetCase('marooned', () => { const g = window.__game; g.boarding._captivityScreen(g.player, { faction: 'pirate', _captain: { name: 'One-Eye' }, alive: false }, { cause: 'struck' }); }, 'marooned', 'dark-marooned');
  await sheetCase('shipwreck', () => { const g = window.__game, p = g.player; p.hull = 0; p.sinking = true; g.boarding._shipwreckScreen(p); }, 'shipwreck', 'dark-shipwreck');

  await page.waitForTimeout(300);
  await ctx.close();
}

await browser.close();
if (errors.length) { console.log('\nConsole errors:'); for (const e of errors) console.log('  ' + e); }
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} PASS${errors.length ? `, ${errors.length} console error(s)` : ''}`);
process.exit(failed || errors.length ? 1 : 0);
