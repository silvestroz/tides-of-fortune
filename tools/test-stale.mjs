// The code fetched on demand and a release published during the session (game.preloadCode, src/ui/newVersion.js).
// Builds dist/ (npm run build, unless --nobuild), copies it to a temporary folder and serves the copy like Vercel
// (_env.mjs serveDist, ?lazy: as a player gets it), then:
//   1. every file there: the on-demand code (port screen and sets, town assault and sneaking views, duel sets) is
//      fetched in idle time at the title, after its warm-ups, without entering anything; none of it before ready;
//   2. a ?shot= showcase fetches no more of it than before (no town view, no duel sets);
//   3. a release published meanwhile (every on-demand file gone before the page asks for it): the sheet shows on the
//      title; at sea the port, the assault and the infiltration fail cleanly (sheet, voyage saved, the game running
//      again after “Not now”, no loading screen left, the fort's fire undone, Escape opens the pause menu) and an
//      escape from prison puts the prisoner back in the cell; with the new release in place, “Reload” reloads,
//      “Continue” picks the voyage up and the port opens.
// Zero console errors expected (the 404s of the missing files apart). Usage: node tools/test-stale.mjs [--nobuild]
// [--shots folder]   (--soft = SwiftShader; port of the served copy: TOF_DIST_PORT, default 5196)
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchOpts, serveDist } from './_env.mjs';

const SHOTS = process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
if (!process.argv.includes('--nobuild')) execSync('npm run build', { stdio: 'ignore' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tof-stale-'));
fs.cpSync('dist', path.join(tmp, 'dist'), { recursive: true });
const shotNames = new Set(fs.readdirSync('src/shots').map(f => f.replace(/\.js$/, '')));
process.chdir(tmp);   // serveDist serves ./dist
const A = 'dist/assets/', html = fs.readFileSync('dist/tides-of-fortune.html', 'utf8');
const initial = new Set([...html.matchAll(/assets\/([^"]+)/g)].map(m => m[1]));
// on demand: neither named by the page nor a showcase scene
const lazy = fs.readdirSync(A).filter(f => f.endsWith('.js') && !initial.has(f) && !shotNames.has(f.replace(/-[\w-]+\.js$/, '')));
const hide = () => lazy.forEach(f => fs.renameSync(A + f, A + f + '.gone'));
const restore = () => lazy.forEach(f => fs.existsSync(A + f + '.gone') && fs.renameSync(A + f + '.gone', A + f));
const { url, server } = await serveDist(+(process.env.TOF_DIST_PORT || 5196));
const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
let fails = 0;
const T0 = Date.now(), log = m => console.log(`  [${Math.round((Date.now() - T0) / 1000)} s] ${m}`);
const check = (name, ok, note = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  · ' + note : ''}`); };
const errors = [];
const Q = '?quality=low&dynres=0&telemetry=0&portraits=0&lazy';
const kinds = f => (/^portScreen-|^stage-/.test(f) ? 'port' : /^duelSets-/.test(f) ? 'duel sets' : /^view-/.test(f) ? 'town view' : null);
async function open(q, tag) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const got = [];
  page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource|dynamically imported module/.test(m.text())) errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] ${e.message}`));
  page.on('request', r => { const u = r.url(); if (u.startsWith(url + 'assets/')) got.push(u.slice(url.length + 7).split('?')[0]); });
  log(`load ${q}`);
  await page.goto(url + q, { timeout: 300000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 });
  log('ready');
  return { page, got, ev: (fn, a) => page.evaluate(fn, a) };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

try {
  // ------------------------------------------------------------------ 1. preload at the title
  {
    const { page, got, ev } = await open(Q, 'preload');
    const atReady = got.slice();
    check('nothing on demand fetched before ready', atReady.every(f => !lazy.includes(f)), atReady.filter(f => lazy.includes(f)).join(' '));
    let firstQ = null; const figures = [];
    page.on('request', r => { if (/data\/(captain|folk)-/.test(r.url())) figures.push(r.url().split('/').pop()); });
    page.on('request', r => { if (firstQ === null && lazy.some(f => r.url().endsWith('/' + f))) { firstQ = -1; ev(() => ({ q: __game._rareQ?.length ?? -1, mode: __game.mode })).then(v => { firstQ = v; }).catch(() => {}); } });
    await page.waitForFunction(() => window.__game?._codeAsked && window.__game.ports._code && window.__game.landBattle._viewCode && window.__game.sneak._viewCode, null, { timeout: 600000, polling: 500 });
    await ev(() => Promise.all([__game.ports.code(), __game.landBattle.preload(), __game.sneak.preload(), __game.duel.loadSets()]));
    const fetched = got.filter(f => lazy.includes(f)), what = new Set(fetched.map(kinds).filter(Boolean));
    const st = await ev(() => ({ mode: __game.mode, port: !!__game.ports.isOpen, sheet: !!document.querySelector('.update-layer.show') }));
    check('at the title, in idle time: port screen and sets, both town views, duel sets', what.size === 3 && fetched.filter(f => /^view-/.test(f)).length === 2 && st.mode === 'menu' && !st.port, [...what].join(', ') + ' · ' + fetched.join(' '));
    check('… after the title\'s warm-ups', firstQ && firstQ.q === 0, JSON.stringify(firstQ));
    check('… no sheet when everything is there', !st.sheet);
    check('… no duel figures: they wait for the player\'s own fight', !figures.length, figures.join(' '));
    await page.close();
  }
  // ------------------------------------------------------------------ 2. showcases: nothing more
  {
    const { page, got } = await open('?shot=sailing&quality=low&dynres=0&portraits=0', 'shot');
    await page.waitForTimeout(15000);
    const extra = got.filter(f => /^view-|^duelSets-/.test(f));
    check('?shot=sailing: no town view nor duel sets fetched', extra.length === 0, extra.join(' '));
    await page.close();
  }
  // ------------------------------------------------------------------ 3. a release published meanwhile
  hide();
  const { page, got, ev } = await open(Q, 'stale');
  const sheet = () => ev(() => { const el = document.querySelector('.update-layer'); return { on: el?.classList.contains('show'), txt: el?.querySelector('.nv-txt')?.textContent || '', frozen: __game.frozen }; });
  const notNow = () => ev(() => document.querySelector('.update-layer [data-act="later"]')?.click());
  await page.waitForFunction(() => document.querySelector('.update-layer.show'), null, { timeout: 600000, polling: 500 }).catch(() => {});
  let s = await sheet();
  check('title: the failed preload shows the sheet', s.on && /new version of the game is out\. Reload to play it/.test(s.txt) && s.frozen, s.txt);
  await shot(page, 'stale-1-title');
  await notNow();
  s = await sheet();
  check('… “Not now” closes it', !s.on);
  await ev(() => { const m = __game.hud.menu; m._go('captain'); m._start(); });
  await page.waitForFunction(() => __game.mode === 'sail' && !__game.hud.menu.isOpen, null, { timeout: 120000, polling: 300 });
  await ev(() => { const g = __game; g.hud.hints?._proAct?.('skip'); g.combat.setTrafficTarget(0); for (const x of [...g.ships]) if (x !== g.player) g.combat._despawn(x); });
  const n0 = got.length;
  // the port
  const pr = await ev(async () => {
    const g = __game, p = g.player, port = g.islands.ports.find(q => q.faction === p.faction && !q.haven) || g.islands.ports[0];
    p.teleport(port.harborPoint.x, port.harborPoint.z, p.heading);
    g.events.emit('port:enter', { port });
    await new Promise(r => setTimeout(r, 1500));
    return { open: g.ports.isOpen, waiting: !!g.ports._waiting, mode: g.mode };
  });
  s = await sheet();
  const saved = await ev(() => { try { return JSON.parse(localStorage.getItem('tof.save.v1'))?.state?.name; } catch { return null; } });
  check('port: no port screen, the sheet says the voyage is saved', !pr.open && !pr.waiting && pr.mode === 'sail' && s.on && /Your voyage is saved: reload to continue/.test(s.txt) && !!saved, JSON.stringify({ ...pr, txt: s.txt, saved }));
  await shot(page, 'stale-2-port');
  await notNow();
  check('… “Not now”: the game runs again', !(await sheet()).frozen);
  await page.waitForTimeout(4000);
  check('… and the sheet stays closed by the port (nothing tried again in the background)', !(await sheet()).on);
  // the assault, from the sea (the fort fires first)
  const lb = await ev(async () => {
    const g = __game, p = g.player, port = g.islands.ports.find(q => q.faction !== p.faction && !q.haven && q.faction !== 'pirate');
    const before = { hull: p.hull, crew: p.crew };
    g.landBattle.offer(port);
    document.querySelector('.lb-screen [data-act="sea"]').click();
    const t0 = performance.now();
    while (g.landBattle.active && performance.now() - t0 < 20000) await new Promise(r => setTimeout(r, 200));
    await new Promise(r => setTimeout(r, 1500));
    for (let i = 0; i < 100 && document.querySelector('.town-loader:not(.out)'); i++) await new Promise(r => setTimeout(r, 200));   // it leaves with the next frames
    return { active: g.landBattle.active, mode: g.mode, override: !!g.renderOverride, loader: !!document.querySelector('.town-loader:not(.out)'), hull: p.hull === before.hull, crew: p.crew === before.crew };
  });
  s = await sheet();
  check('assault: back at sea, no loading screen left, the fort\'s fire undone, sheet shown', !lb.active && lb.mode === 'sail' && !lb.override && !lb.loader && lb.hull && lb.crew && s.on, JSON.stringify(lb));
  await shot(page, 'stale-3-assault');
  await notNow();
  await page.keyboard.press('Escape');
  const esc = await ev(() => { const m = __game.hud.menu, o = m.isOpen && m.screen === 'pause'; m.close(); return { o, frozen: __game.frozen }; });
  check('… the game runs again, Escape opens the pause menu', esc.o && !esc.frozen, JSON.stringify(esc));
  // the infiltration
  const sn = await ev(async () => {
    const g = __game, port = g.islands.ports.find(q => q.faction !== g.player.faction && !q.haven && q.faction !== 'pirate');
    const r = await g.sneak.start({ kind: 'infiltrate', port });
    await new Promise(res => setTimeout(res, 1500));
    for (let i = 0; i < 100 && document.querySelector('.town-loader:not(.out)'); i++) await new Promise(res => setTimeout(res, 200));
    return { r, active: g.sneak.active, mode: g.mode, override: !!g.renderOverride, loader: !!document.querySelector('.town-loader:not(.out)') };
  });
  s = await sheet();
  check('infiltration: start() answers false, back at sea, sheet shown', sn.r === false && !sn.active && sn.mode === 'sail' && !sn.override && !sn.loader && s.on, JSON.stringify(sn));
  await notNow();
  check('… the game runs again', !(await sheet()).frozen);
  // an escape from prison
  await ev(() => { const g = __game; g.boarding._captivityScreen(g.player, { faction: g.islands.ports.find(q => q.faction !== g.player.faction && !q.haven && q.faction !== 'pirate').faction, _captain: { name: 'the guard' }, alive: false }, { cause: 'struck' }); });
  await page.waitForFunction(() => document.querySelector('.board-sheet button[data-c="escape"]'), null, { timeout: 15000, polling: 200 });
  await ev(() => document.querySelector('.board-sheet button[data-c="escape"]').click());
  await page.waitForFunction(() => !__game.sneak.active && document.querySelector('.update-layer.show'), null, { timeout: 30000, polling: 200 }).catch(() => {});
  s = await sheet();
  const cell = await ev(() => ({ on: !!document.querySelector('.board-screen.on .board-sheet button[data-c="escape"]'), sneak: __game.sneak.active }));
  check('escape from prison: back in the cell, the sheet says nothing could be saved', cell.on && !cell.sneak && s.on && /could not be saved just now/.test(s.txt), JSON.stringify({ ...cell, txt: s.txt }));
  await shot(page, 'stale-4-prison');
  // a missing file is asked for again when the player tries again (Chromium since 2026; older browsers keep the failure),
  // never in a loop: at most once a try, and two tries at most need the same file here
  const again = {}; for (const f of got.slice(n0)) if (lazy.includes(f)) again[f] = (again[f] || 0) + 1;
  check('missing files: asked for again only when the player tries again', Object.values(again).every(n => n <= 2), JSON.stringify(again));
  // the new release in place: reload, continue, the port opens
  restore();
  await Promise.all([page.waitForNavigation({ timeout: 300000 }), ev(() => document.querySelector('.update-layer [data-act="reload"]').click())]);
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 });
  await page.waitForFunction(() => !document.querySelector('[data-act="continue"]')?.disabled, null, { timeout: 60000, polling: 300 }).catch(() => {});
  await ev(() => document.querySelector('.menu-layer [data-act="continue"]').click());
  await page.waitForFunction(() => __game.mode === 'sail', null, { timeout: 60000, polling: 300 });
  const after = await ev(async () => {
    const g = __game, p = g.player, port = g.islands.ports.find(q => q.faction === p.faction && !q.haven) || g.islands.ports[0];
    p.teleport(port.harborPoint.x, port.harborPoint.z, p.heading);
    g.events.emit('port:enter', { port });
    const t0 = performance.now();
    while (!g.ports.isOpen && performance.now() - t0 < 120000) await new Promise(r => setTimeout(r, 300));
    return { open: g.ports.isOpen, sheet: !!document.querySelector('.update-layer.show') };
  });
  check('“Reload” with the new release in place: “Continue”, the port opens', after.open && !after.sheet, JSON.stringify(after));
  await page.close();
} finally {
  restore();
  check('no console error', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close(); server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
