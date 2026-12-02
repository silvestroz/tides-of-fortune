// Test of the save's safeguards (src/game/save.js, “New game” in src/ui/menu.js):
//   - pages without a career (?shot=sailing, ?menu=pause, ?nohud=1) never write the save: the autosave interval's
//     callback (caught at its setInterval) is run by hand, and the same call does write it in a career (control);
//   - “New game” over a saved voyage asks first (Enter and Escape keep it), not over an unreadable one;
//   - leaving the tab (hidden, closed) saves a calm voyage; a shipwreck and a prison sentence still end with a save;
//   - another tab's newer save: said once, never written over (storage event, and at write time); the same tab
//     reloaded continues and saves normally;
//   - storage full or blocked: the pause menu says why (never “Game saved.”), the title warns of blocked storage;
//   - an unreadable save is copied to tof.save.v1.bak and reported on the title; damaged vital fields (null date,
//     unknown ship type) are repaired at load.
// Zero console errors expected. Usage: node tools/test-save.mjs [--shots folder]   (dev server TOF_URL, --soft = SwiftShader)
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const KEY = 'tof.save.v1', Q = 'quality=low&dynres=0&telemetry=0';
const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
let fails = 0;
const T0 = Date.now(), log = m => console.log(`  [${Math.round((Date.now() - T0) / 1000)} s] ${m}`);
const check = (name, ok, note = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  · ' + note : ''}`); };
const errors = [];
const watch = (page, tag) => {
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] ${e.message}`));
};
const ready = page => page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 400000, polling: 500 });
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
// a career saved by a player (the same shape the game writes; another tab's id, an older time)
const realSave = (name, at = 1) => ({
  v: 2, at, tab: 'older-tab', timeOfDay: 10,
  state: { name, gold: 98765, crew: 60, food: 40, rank: {}, reputation: { english: 10 }, date: { year: 1671, month: 3, day: 9 }, fleet: [], cargo: {} },
  ship: { type: 'frigate', name: 'Real Ship', faction: 'english', x: 0, z: 0, heading: 0, hull: 300, sails: 1, crew: 60 },
  info: { name, date: { year: 1671, month: 3, day: 9 }, gold: 98765, port: 'Port Royal', ship: 'Real Ship' },
});
const stored = page => page.evaluate(k => { try { const r = localStorage.getItem(k); try { return JSON.parse(r); } catch { return { raw: r }; } } catch { return null; } }, KEY);
// the autosave: the callback of the page's one setInterval of AUTOSAVE_S (120 s), caught when the game sets it up,
// run by hand; its write waits for an idle slot (requestIdleCallback, 2 s at most)
const catchAutosave = () => { const si = window.setInterval; window.setInterval = function (fn, ms, ...a) { if (ms === 120000) (window.__autosave ||= []).push(fn); return si.call(this, fn, ms, ...a); }; };
const autosaveTick = page => page.evaluate(() => { for (const f of window.__autosave || []) f(); return new Promise(r => setTimeout(r, 2600)); });
const listen = page => page.evaluate(() => { const g = window.__game; window.__saves = []; window.__notes = []; g.events.on('game:saved', e => window.__saves.push(e.reason)); g.events.on('notify', e => window.__notes.push(e.text)); });

const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
await ctx.addInitScript(catchAutosave);
const seed = await ctx.newPage();   // a plain page of the site: storage set up between the game's pages
await seed.goto(`${BASE}README.md`);
const put = (v, k = KEY) => seed.evaluate(([k, v]) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)), [k, v]);

// ---------------------------------------------------------------- 1. pages without a career never write
for (const q of ['shot=sailing', 'menu=pause', 'nohud=1']) {
  await put(realSave('REAL CAREER'));
  const page = await ctx.newPage(); watch(page, q);
  log(`load ?${q}`);
  await page.goto(`${BASE}?${q}&${Q}`, { timeout: 300000 }); await ready(page);
  log('ready');
  const s0 = await page.evaluate(() => ({ live: !!window.__game.careerLive, mode: window.__game.mode, save: !!document.querySelector('.pause-menu [data-act="save"]'), pause: !!document.querySelector('.pause-menu'), timers: window.__autosave?.length }));
  check(`?${q}: the autosave interval is caught`, s0.timers === 1, String(s0.timers));
  if (q === 'menu=pause') check('?menu=pause: no career, the pause menu has no “Save”', s0.pause && !s0.save && !s0.live, JSON.stringify(s0));
  await autosaveTick(page); await autosaveTick(page);
  const d = await stored(page);
  check(`?${q}: autosave interval run twice, the saved career is intact`, d?.state?.name === 'REAL CAREER' && d.state.gold === 98765, `${s0.mode} · ${d?.state?.name}`);
  const direct = await page.evaluate(async () => { const S = await import('/src/game/save.js'), g = window.__game; return { ok: S.saveGame(g, 'manual'), why: g.saveRefusal }; });
  check(`?${q}: saveGame() refuses (${direct.why})`, direct.ok === false && direct.why === (q.startsWith('shot') ? 'showcase' : 'nocareer'));
  await page.close();
}

// ---------------------------------------------------------------- 2. a career: “New game” over a save, autosaves
await put(realSave('REAL CAREER'));
let page = await ctx.newPage(); watch(page, 'career');
await page.goto(`${BASE}?${Q}`, { timeout: 300000 }); await ready(page); await listen(page);
const scr = () => page.evaluate(() => window.__game.hud.menu.screen);
const cont = await page.evaluate(() => { const b = document.querySelector('.menu-layer [data-act="continue"]'); return { on: !b.disabled, note: b.querySelector('.note')?.textContent }; });
check('title: “Continue” offers the saved voyage', cont.on && /REAL CAREER · 9 Mar 1671 · Port Royal/.test(cont.note), cont.note);
await page.evaluate(() => document.querySelector('.menu-layer [data-act="new"]').click());
const ng = await page.evaluate(() => ({ s: window.__game.hud.menu.screen, lede: document.querySelector('.newgame-sheet .lede')?.textContent, txt: document.querySelector('.newgame-sheet .ng-txt')?.textContent }));
check('“New game” with a saved voyage: confirmation first, naming it', ng.s === 'newgame' && /REAL CAREER/.test(ng.lede) && /replace your saved voyage/.test(ng.txt), JSON.stringify(ng));
await shot(page, '1-new-game-confirm');
await page.keyboard.press('Enter');
check('… Enter keeps the voyage (back to the title)', await scr() === 'title');
await page.evaluate(() => document.querySelector('.menu-layer [data-act="new"]').click());
await page.keyboard.press('Escape');
check('… Escape keeps it too', await scr() === 'title');
await page.evaluate(() => document.querySelector('.menu-layer [data-act="new"]').click());
await page.evaluate(() => document.querySelector('.newgame-sheet [data-act="new-confirm"]').click());
check('… “Start a new voyage” opens the captain sheet, Back returns to the title', await scr() === 'captain' && await page.evaluate(() => window.__game.hud.menu.stack.join('>')) === 'title>captain');
check('… nothing written yet', (await stored(page))?.state?.name === 'REAL CAREER');
await page.evaluate(() => { const m = window.__game.hud.menu; m.sheet.name = 'Nora Newgame'; m._start(); });
await page.waitForFunction(() => window.__game.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 120000, polling: 250 });
await page.evaluate(() => { const g = window.__game; g.hud.hints?._proAct?.('skip'); g.combat.setTrafficTarget(0); for (const s of [...g.ships]) if (s !== g.player) g.combat._despawn(s); });
await autosaveTick(page);
let saves = await page.evaluate(() => window.__saves.slice());
let d = await stored(page);
check('career: the same autosave interval writes it (control)', saves.includes('auto') && d?.state?.name === 'Nora Newgame', saves.join(','));
const myTab = d?.tab;
check('… stamped with this tab and the time', typeof myTab === 'string' && myTab !== 'older-tab' && d.at > 1);
// leaving the tab: hidden, then closed
await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
await page.evaluate(() => { delete document.hidden; dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })); });
saves = await page.evaluate(() => window.__saves.slice());
check('hidden tab, then closed: the voyage is saved each time', saves.includes('hidden') && saves.includes('close'), saves.join(','));
await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); window.__saves.length = 0; });
await autosaveTick(page);
check('hidden tab: no autosave from the interval', (await page.evaluate(() => window.__saves.length)) === 0);
await page.evaluate(() => { delete document.hidden; });
// storage full: the pause menu says so
const pauseSave = async () => {
  await page.evaluate(() => { window.__notes.length = 0; window.__game.hud.menu.open('pause'); });
  const has = await page.evaluate(() => !!document.querySelector('.pause-menu [data-act="save"]'));
  await page.evaluate(() => document.querySelector('.pause-menu [data-act="save"]')?.click());
  const r = await page.evaluate(() => ({ note: window.__notes.at(-1) || '', label: document.querySelector('.pause-menu [data-act="save"]')?.textContent }));
  await page.evaluate(() => window.__game.hud.menu.close());
  return { has, ...r };
};
let ps = await pauseSave();
check('pause “Save” in a career: “Game saved.”', ps.has && ps.note === 'Game saved.' && ps.label === 'Saved ✓', JSON.stringify(ps));
await page.evaluate(() => { const o = Storage.prototype.setItem; window.__setItem = o; Storage.prototype.setItem = function (k, v) { if (k === 'tof.save.v1') throw new DOMException('full', 'QuotaExceededError'); return o.call(this, k, v); }; });
ps = await pauseSave();
check('storage full: the pause menu says so, not “Game saved.”', /storage is full/.test(ps.note) && ps.label === 'Save', JSON.stringify(ps));
await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
// shipwreck and prison end with a save, as before
const wreck = await page.evaluate(async () => {
  const g = window.__game, B = g.boarding, p = g.player, wait = ms => new Promise(r => setTimeout(r, ms));
  window.__saves.length = 0;
  p.hull = 0; p.sinking = true; B._shipwreckScreen(p); await wait(300);
  document.querySelector('.board-sheet button[data-c="ok"]')?.click(); await wait(300);
  B._captivityScreen(g.player, { faction: 'spanish', _captain: { name: 'the guard' }, alive: false }, { cause: 'struck', noEscape: true }); await wait(300);
  document.querySelector('.board-sheet button[data-c="ok"]')?.click(); await wait(300);
  return window.__saves.slice();
});
check('shipwreck, then prison: each ends with a save', wreck.includes('shipwreck') && wreck.includes('captivity'), wreck.join(','));

// ---------------------------------------------------------------- 3. another tab
const at = Date.now() + 5000;
await put({ ...realSave('OTHER TAB', at), tab: 'tab-b' });   // the other tab (the plain page) writes a newer save
await page.waitForFunction(() => window.__game.saveStale === true, null, { timeout: 10000, polling: 100 }).catch(() => {});
await page.waitForTimeout(400);
let st = await page.evaluate(() => ({ stale: window.__game.saveStale, notes: window.__notes.filter(t => /another tab/.test(t)).length, major: window.__game.hud.toasts.log.some(l => l.kind === 'major' && /being played in another tab/.test(l.text)) }));
check('another tab saved later: this tab is told at once (storage event), in one banner', st.stale && st.notes === 1 && st.major, JSON.stringify(st));
await shot(page, '2-other-tab');
ps = await pauseSave();
await autosaveTick(page);
await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
d = await stored(page);
check('… neither “Save”, the autosave nor closing writes over it', d?.state?.name === 'OTHER TAB' && /another tab/.test(ps.note), ps.note);
check('… the warning is not repeated (one banner, the “Save” answer apart)', (await page.evaluate(() => window.__game.hud.toasts.log.filter(l => l.kind === 'major' && /another tab/.test(l.text)).length)) === 1);

// the same tab reloaded: “Continue” takes the latest save, and saves go on
await page.reload({ timeout: 300000 }); await ready(page); await listen(page);
await page.evaluate(() => document.querySelector('.menu-layer [data-act="continue"]').click());
await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 60000, polling: 250 });
const re = await page.evaluate(() => { const g = window.__game; return { ok: g.ports.save(), name: g.state.name, tab: JSON.parse(localStorage.getItem('tof.save.v1')).tab }; });
check('same tab reloaded: “Continue”, then saves are written again', re.ok && re.name === 'OTHER TAB' && re.tab !== 'tab-b' && re.tab !== myTab, JSON.stringify(re));
// a newer save from elsewhere, seen only at write time (no storage event)
const at2 = Date.now() + 5000;
await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, { ...realSave('THIRD TAB', at2), tab: 'tab-c' }]);
const wt = await page.evaluate(() => { const g = window.__game; return { ok: g.ports.save(), why: g.saveRefusal, stale: g.saveStale }; });
await page.waitForTimeout(300);
const n3 = await page.evaluate(() => window.__notes.filter(t => /another tab/.test(t)).length);
check('… a newer save from another tab found at write time: refused, said once', !wt.ok && wt.why === 'othertab' && wt.stale && n3 === 1 && (await stored(page))?.state?.name === 'THIRD TAB', JSON.stringify({ ...wt, n3 }));

// ---------------------------------------------------------------- 4. damaged vital fields
const vit = await page.evaluate(async () => {
  const g = window.__game, S = await import('/src/game/save.js'), run = () => { try { for (let i = 0; i < 40; i++) g.step(1 / 30); g.post.render(1 / 30); return ''; } catch (e) { return e.message; } };
  const d = JSON.parse(localStorage.getItem('tof.save.v1'));
  d.state.date = null; d.ship.type = 'zeppelin'; d.state.fleet = [{ type: 'airship', name: 'Odd', hull: 1 }, null];
  localStorage.setItem('tof.save.v1', JSON.stringify(d));
  const ok = S.loadGame(g), err = run(), a = { ok, err, date: g.state.date, type: g.player.type, fleet: g.state.fleet.map(f => f.type) };
  localStorage.setItem('tof.save.v1', JSON.stringify({ ...d, state: {} }));   // a state with nothing in it
  const ok2 = S.loadGame(g), err2 = run();
  return { ...a, empty: { ok: ok2, err: err2, missions: Array.isArray(g.state.missions), name: g.state.name } };
});
check('save with a null date and unknown ship types: loads, frames run, date and types repaired', vit.ok && !vit.err && vit.date?.year === 1660 && vit.date.month === 6 && vit.type === 'brig' && vit.fleet.join() === 'brig', JSON.stringify(vit));
check('… and an empty state: loads, frames run, the career\'s fields recreated', vit.empty.ok && !vit.empty.err && vit.empty.missions && vit.empty.name === 'Captain', JSON.stringify(vit.empty));

// ---------------------------------------------------------------- 5. an unreadable save
const RAW = '{"v":2,"at":1,"state":{"name":"Trunc';
await page.evaluate(() => { window.__game.careerLive = false; });   // this page is replaced next: no save over the damaged one
await put(RAW); await seed.evaluate(k => localStorage.removeItem(k + '.bak'), KEY);
await page.reload({ timeout: 300000 }); await ready(page); await listen(page);
let t = await page.evaluate(() => ({ warn: document.querySelector('.main-menu .menu-warn')?.textContent || '', cont: document.querySelector('[data-act="continue"]').disabled, note: document.querySelector('[data-act="continue"] .note')?.textContent, bak: localStorage.getItem('tof.save.v1.bak') }));
check('unreadable save: reported on the title, copied to tof.save.v1.bak', /could not be read\. A copy has been put aside/.test(t.warn) && t.cont && /cannot be read/.test(t.note) && t.bak === RAW, JSON.stringify(t));
await shot(page, '3-unreadable');
await page.evaluate(() => document.querySelector('.menu-layer [data-act="new"]').click());
check('… “New game” goes straight to the captain sheet (nothing to continue)', await scr() === 'captain');
await page.evaluate(() => window.__game.hud.menu._start());
await page.waitForFunction(() => window.__game.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 120000, polling: 250 });
const nw = await page.evaluate(() => ({ ok: window.__game.ports.save(), bak: localStorage.getItem('tof.save.v1.bak') }));
d = await stored(page);
check('… the new voyage is saved, the copy stays', nw.ok && !!d?.state?.name && nw.bak === RAW);
await page.close();

// ---------------------------------------------------------------- 6. storage blocked by the browser
const bctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
await bctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } }); });
page = await bctx.newPage(); watch(page, 'blocked');
await page.goto(`${BASE}?${Q}`, { timeout: 300000 }); await ready(page); await listen(page);
t = await page.evaluate(() => ({ warn: document.querySelector('.main-menu .menu-warn')?.textContent || '', note: document.querySelector('[data-act="continue"] .note')?.textContent, err: window.__error || '' }));
check('storage blocked: the game starts, the title warns', !t.err && /blocks storage for this site/.test(t.warn) && /blocked/.test(t.note), JSON.stringify(t));
await shot(page, '4-blocked');
await page.evaluate(() => document.querySelector('.menu-layer [data-act="new"]').click());
await page.evaluate(() => window.__game.hud.menu._start());
await page.waitForFunction(() => window.__game.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 120000, polling: 250 });
ps = await pauseSave();
check('… pause “Save” says the browser blocks it, not “Game saved.”', ps.has && /blocks storage/.test(ps.note) && ps.label === 'Save', JSON.stringify(ps));
await page.close(); await bctx.close();

check('no console error', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
