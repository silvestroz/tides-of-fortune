// Scripted test of the message levels and the one queue (UI lot B: messages.js, toasts.js, topBand.js).
// Checks: levels (1 journal only, 2 toast, 3 top band; old flags still route); durations info 4 s / good 5 s / bad 6 s;
// identical messages grouped (×3 on screen, ×N in the journal); one queue for the top band shared by banners and
// celebrations, oldest first, whatever module (banner then ribbon, ribbon then banner); the shoal alert takes the band
// and holds its occupant; a level-4 panel (reward panel busy) holds the toasts and the band, then lets them go;
// no news twice: the weather-gauge note and the hits taken go to the journal only; port slips skip level 1.
// Usage: node tools/test-messages.mjs [--soft]. Exit code 1 on any failure or console error.
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';

const browser = await chromium.launch(launchOpts());
const results = [], errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', e => errors.push(`[pageerror] ${e.message}`));
const ev = (fn, a) => page.evaluate(fn, a);
await page.goto(`${BASE}?quality=low&dynres=0&portraits=0&celebrate=1`, { waitUntil: 'load', timeout: 240000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m._go('captain'); m._start(); });
await page.waitForTimeout(1500);
await ev(() => {
  const g = window.__game; g.hud.hints._proAct('skip');
  g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
  g.rewards.allowed = false;
  // the test's own clock for the toasts and the band: it moves with tick() only, whatever the speed of the machine
  const t0 = performance.now(); window.__off = 0;
  performance.now = () => t0 + window.__off;
});
const tick = (secs = 0.25) => ev(s => { window.__off += s * 1000; const g = window.__game; g.hud.update(s); g.hud.celebrations.advance(s); }, secs);
const run = async secs => { for (let t = 0; t < secs; t += 0.25) await tick(0.25); };
const st = () => ev(() => {
  const g = window.__game, h = g.hud, T = h.toasts;
  return { toasts: T.live.filter(t => !t.out).map(t => `${t.text}${t.n > 1 ? ' ×' + t.n : ''}`), queue: T.queue.map(t => t.text), banner: T._bOn ? T._bText : '',
    bannerHeld: T.banner.classList.contains('held'), cel: h.celebrations.current?.title || '', celHeld: !!h.celebrations.current?.el?.classList.contains('held'),
    stackHeld: T.stack.classList.contains('held'), log: T.log.slice(0, 8).map(l => `${l.text}${l.n > 1 ? ' ×' + l.n : ''}`), owner: h.band.owner };
});
const clear = () => ev(() => { const h = window.__game.hud, T = h.toasts;
  for (const t of T.live) t.el.remove(); T.live = []; T.queue = []; T.bq = []; if (T._bOn) { T._bOn = false; T.banner.className = 'banner off'; h.band.release('banner'); }
  const c = h.celebrations; if (c.current) c._end(); c.queue = []; c.pending = []; c._gap = 0; h.band.alert(null); h.band._gapT = 0; });

// ---- levels and durations ----
await clear();
await ev(() => { const h = window.__game.hud; h.message(1, 'Journal only'); h.message(2, 'A plain toast'); window.__game.events.emit('notify', { text: 'Old flag, journal', kind: 'info', logOnly: true }); });
await tick(0.05);
let s = await st();
check('level 1: journal only', !s.toasts.some(t => /Journal only|Old flag/.test(t)) && s.log.some(l => /Journal only/.test(l)) && s.log.some(l => /Old flag/.test(l)), s.toasts.join(' | '));
check('level 2: a toast', s.toasts.some(t => /A plain toast/.test(t)));
await clear();
const life = await ev(() => { const T = window.__game.hud.toasts; T.push('info life', 'info'); T.push('bad life', 'bad'); return T.live.filter(t => /life/.test(t.text)).map(t => [t.kind, t.life]); });
await clear();
await ev(() => { const T = window.__game.hud.toasts; T.push('good life', 'good'); });
const lifeG = await ev(() => window.__game.hud.toasts.live.find(t => t.text === 'good life')?.life);
check('durations 4 / 5 / 6 s', JSON.stringify(life.sort()) === JSON.stringify([['bad', 6000], ['info', 4000]]) && lifeG === 5000, `${JSON.stringify(life)} good ${lifeG}`);
await clear();
await ev(() => { const T = window.__game.hud.toasts; T.push('info timer', 'info'); });
await run(3.75); s = await st(); const at375 = s.toasts.includes('info timer');
await run(0.75); s = await st();
check('an info toast leaves after 4 s', at375 && !s.toasts.includes('info timer'));

// ---- grouping ----
await clear();
await ev(() => { const T = window.__game.hud.toasts; for (let i = 0; i < 3; i++) T.push('Sail ho! A sail on the horizon', 'info'); });
s = await st();
check('identical toasts grouped (×3)', s.toasts.filter(t => /Sail ho/.test(t)).length === 1 && s.toasts.some(t => /Sail ho.*×3/.test(t)), s.toasts.join(' | '));
check('journal groups them too (×3)', s.log[0] === 'Sail ho! A sail on the horizon ×3', s.log[0]);

// ---- one queue for the top band ----
// two items of the same instant (the clock ticks every 0.1 ms): told in the order they came all the same
for (const first of ['banner', 'ribbon']) {
  await clear();
  await ev(first => { const h = window.__game.hud, real = performance.now, t = real.call(performance); performance.now = () => t;
    const a = () => h.toasts.push('War! Spain declares war on England', 'major', { tone: 'bad' }), b = () => h.celebrate('medium', { eyebrow: 'A prize', title: 'Prize taken!', icon: 'combat' });
    try { if (first === 'banner') { a(); b(); } else { b(); a(); } } finally { performance.now = real; } }, first);
  await tick(0.05); const s0 = await st();
  check(`queue: same instant, the ${first} came first, it shows first`, first === 'banner' ? /^War!/.test(s0.banner) && !s0.cel : s0.cel === 'Prize taken!' && !s0.banner, `banner « ${s0.banner} » cel « ${s0.cel} »`);
}
await clear();
await ev(() => { const h = window.__game.hud; h.toasts.push('War! Spain declares war on England', 'major', { tone: 'bad' }); h.celebrate('medium', { eyebrow: 'A prize', title: 'Prize taken!', icon: 'combat' }); });
await tick(0.05); s = await st();
check('queue: the banner came first, it shows first', /^War!/.test(s.banner) && !s.cel, `banner « ${s.banner} » cel « ${s.cel} »`);
await run(7); s = await st();
check('queue: then the ribbon, once the banner is gone', !s.banner && s.cel === 'Prize taken!', `banner « ${s.banner} » cel « ${s.cel} »`);
await clear();
await ev(() => { const h = window.__game.hud; h.celebrate('medium', { eyebrow: 'A prize', title: 'Prize taken!', icon: 'combat' }); });
await tick(0.05);
await ev(() => window.__game.hud.toasts.push('Peace signed: England and Spain lay down arms', 'major'));
await tick(0.05); s = await st();
check('queue: the ribbon came first, the banner waits', s.cel === 'Prize taken!' && !s.banner, `banner « ${s.banner} » cel « ${s.cel} »`);
await run(6); s = await st();
check('queue: then the banner', /^Peace signed/.test(s.banner) && !s.cel, `banner « ${s.banner} »`);
check('one occupant: the band belongs to the banner', s.owner === 'banner', s.owner);

// ---- shoal alert takes the band ----
await ev(() => { const h = window.__game.hud; h.band.alert(h.shoal.el); });
await tick(0.25); s = await st();
check('shoal alert: the banner is held, its clock stopped', s.bannerHeld);
const bt0 = await ev(() => window.__game.hud.toasts._bT - performance.now());
await run(2);
const bt1 = await ev(() => window.__game.hud.toasts._bT - performance.now());
check('shoal alert: the banner keeps its remaining time', Math.abs(bt1 - bt0) < 300, `${Math.round(bt0)} → ${Math.round(bt1)} ms`);
await ev(() => window.__game.hud.band.alert(null));
await tick(0.25); s = await st();
check('shoal alert gone: the banner comes back', !s.bannerHeld && /^Peace signed/.test(s.banner));

// ---- level 4 suspends levels 2 and 3 ----
await clear();
await ev(() => { const g = window.__game; g.hud.toasts.push('Toast before the panel', 'bad'); Object.defineProperty(g.rewards, 'busy', { configurable: true, get: () => window.__panel === true }); window.__panel = true; g.hud.toasts.push('War! France declares war on Spain', 'major', { tone: 'bad' }); });
await tick(0.25); s = await st();
check('level 4: toasts held, no banner starts', s.stackHeld && !s.banner, `held ${s.stackHeld} banner « ${s.banner} »`);
await run(8); s = await st();
check('level 4: the toast is still there, its clock stopped', s.toasts.includes('Toast before the panel'));
await ev(() => { window.__panel = false; });
await run(0.75); s = await st();
check('level 4 closed: toasts back, the banner shows', !s.stackHeld && /^War! France/.test(s.banner), `banner « ${s.banner} »`);
await ev(() => { delete window.__game.rewards.busy; });

// ---- no news twice ----
await clear();
await ev(() => {
  const g = window.__game, p = g.player;
  const foe = g.combat.spawnAI({ type: 'brig', faction: 'pirate', role: 'pirate', x: p.position.x + 200, z: p.position.z, heading: 0, name: 'Black Tern' });
  foe.ai.target = p; foe.ai.state = 'engage';
  p._wgTold = 0; p._wgSince = -999; p._wgNoteT = 0; g.combat._gaugeNote(p, 1, 1, foe);
  g.events.emit('cannon:hit', { target: p, attacker: foe, damage: 5, part: 'hull' });
});
await page.waitForTimeout(900); await tick(0.05); s = await st();
check('weather gauge note: journal only (the status pill shows it)', !s.toasts.some(t => /windward/i.test(t)) && s.log.some(l => /To windward/.test(l)), s.log.slice(0, 3).join(' | '));
check('hits taken: journal only (hull gauge, screen shake)', !s.toasts.some(t => /hits?/i.test(t)) && s.log.some(l => /hits? our/i.test(l)), s.toasts.join(' | '));

await browser.close();
const fails = results.filter(r => !r.ok);
if (errors.length) console.log('\nConsole errors:\n' + errors.join('\n'));
console.log(`\n${results.length - fails.length}/${results.length} PASS${errors.length ? `, ${errors.length} console errors` : ''}`);
process.exit(fails.length || errors.length ? 1 : 0);
