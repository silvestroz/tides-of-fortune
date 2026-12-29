// The published build (code split): what is fetched at start, and that each part fetched on demand arrives and works.
// Builds dist/ (npm run build, unless --nobuild), serves it like Vercel (_env.mjs serveDist), loads it with ?lazy (as a
// player gets it: no preload of the port under automation) and checks:
//   - at start only the page, the main code, three.js and the style sheet and the site's own fonts: no port, land or duel set
//   - the title left at once (its warm-ups not done): the code fetched on demand comes in idle time all the same
//     (port screen and sets, both town views, duel sets: game.preloadCode), before any port or town
//   - the port screen comes once; shipyard plans fetched; shipyard and tavern sets shown; leaving works
//   - sneaking shows its view and has the duel sets (tavern / rampart); the land battle shows its view
//   (the preload after the title's warm-ups and a release published meanwhile: tools/test-stale.mjs)
//   - towns: only those near the camera have their near LOD; finishNear() builds the others
// Zero console errors expected. Usage: node tools/test-split.mjs [--soft] [--nobuild]
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { launchOpts, serveDist } from './_env.mjs';

if (!process.argv.includes('--nobuild')) execSync('npm run build', { stdio: 'ignore' });
const { url, server } = await serveDist(5197);
const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], got = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
page.on('request', r => { const u = r.url(); if (u.startsWith(url)) got.push(u.slice(url.length).split('?')[0]); });
let fails = 0;
const check = (name, ok, note = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ' · ' + note : ''}`); };
const fetched = (re) => got.filter(u => re.test(u));
const ev = (fn, a) => page.evaluate(fn, a);
const until = (fn, a, ms = 300000) => page.waitForFunction(fn, a, { timeout: ms, polling: 200 });

await page.goto(url + '?quality=low&dynres=0&telemetry=0&lazy', { timeout: 300000 });
await until(() => window.__ready || window.__error, null, 900000);
check('ready', await ev(() => !!window.__ready && !window.__error), await ev(() => window.__error || ''));
const start = got.slice();
const boot = new Set(['', 'tides-of-fortune.html', ...[...(await (await fetch(url)).text()).matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map(m => m[1])]);
check('start: the page and what it names (main code, its modulepreloads, style, fonts), the brig of the title and the ships of the first traffic only', start.every(u => boot.has(u) || /^data\/ships\/\w+\.bin$/.test(u) || /^fonts\/[\w-]+\.woff2$/.test(u)), start.join(' '));
check('start: no port screen', !(await ev(() => !!__game.ports.screen)));
const towns = await ev(() => { const L = __game.islands.towns.list.filter(t => !t.port.village && t.port.townCenter); return { near: L.filter(t => t.near).length, all: L.length }; });
check('towns: near LOD only around the camera', towns.near >= 1 && towns.near < towns.all, `${towns.near}/${towns.all}`);

// out to sea, as a new captain (title menu: new game, set sail)
await page.click('.menu-layer [data-act="new"]', { force: true });
await page.click('.menu-layer [data-act="start"]', { force: true, timeout: 120000 });
await until(() => __game.mode === 'sail', null, 300000);

// the code fetched on demand: preloaded in idle time once the title is left
await until(() => __game._codeAsked && __game.ports._code && __game.landBattle._viewCode && __game.sneak._viewCode, null, 300000).catch(() => {});
await ev(() => Promise.all([__game.ports.code(), __game.landBattle.preload(), __game.sneak.preload(), __game.duel.loadSets()])).catch(() => {});
check('title left: the on-demand code preloaded at sea (port, both town views, duel sets)', fetched(/portScreen-.*\.js$/).length === 1 && fetched(/view-.*\.js$/).length === 2 && fetched(/duelSets-.*\.js$/).length === 1 && await ev(() => !__game.ports.isOpen && !__game.sneak.active && !__game.landBattle.active), fetched(/assets\//).filter(u => !start.includes(u)).join(' '));

// port: the screen, then the shipyard (plans) and the tavern
await ev(() => { const g = __game, p = g.islands.ports.find(q => q.faction === 'english' && !q.haven); g.ports.enter(p, undefined, { fate: 'disguise' }); });
await until(() => __game.ports.isOpen && __game.mode === 'port');
check('port: screen fetched once', fetched(/portScreen-.*\.js$/).length === 1 && fetched(/stage-.*\.js$/).length === 1, fetched(/assets\//).filter(u => !start.includes(u)).join(' '));
await ev(() => __game.ports.goto('shipyard', true));
await until(() => document.querySelector('.shipsil path'), null, 120000).catch(() => {});
check('port: shipyard plan drawn', await ev(() => !!document.querySelector('.shipsil path')) && fetched(/data\/ship-plans\.json$/).length === 1);
await ev(() => __game.ports.goto('tavern', true));
await page.waitForTimeout(1500);
check('port: tavern set shown', await ev(() => __game.ports.stage?.kind === 'tavern'), String(await ev(() => __game.ports.stage?.kind)));
await ev(() => __game.ports.leave());
check('port: left', await ev(() => __game.mode === 'sail' && !__game.ports.isOpen));

// sneaking: its view and the duel sets
await ev(() => { const g = __game, p = g.islands.ports.find(q => !q.haven); g.sneak.start({ kind: 'infiltrate', port: p }); });
await until(() => __game.mode === 'sneak' && __game.sneak.view, null, 600000);
await page.waitForTimeout(1000);
check('sneak: view shown, duel sets fetched once', fetched(/view-.*\.js$/).length >= 1 && fetched(/duelSets-.*\.js$/).length === 1, fetched(/assets\//).filter(u => !start.includes(u)).join(' '));
await ev(() => __game.sneak._end?.({ outcome: 'caught' }));
await until(() => __game.mode !== 'sneak', null, 120000).catch(() => {});

// land battle: its view
const nView = fetched(/view-.*\.js$/).length;
await ev(() => { const g = __game; if (g.ports.isOpen) g.ports.leave(); const p = g.islands.ports.find(q => !q.haven && q.faction !== 'english'); g.landBattle.start(p, { approach: 'land' }); });
await until(() => __game.mode === 'land' && __game.landBattle.view, null, 600000);
check('land battle: its view shown, fetched once', fetched(/view-.*\.js$/).length === nView + 1 || fetched(/view-.*\.js$/).length === 2);
await ev(() => __game.landBattle.forceEnd?.('defender'));
await page.waitForTimeout(2000);

// towns: the rest on demand
await ev(() => __game.islands.towns.finishNear(Infinity));
check('towns: finishNear builds them all', await ev(() => __game.islands.towns.list.every(t => t.near)));
check('no console errors', !errors.length, errors.slice(0, 5).join(' | '));
console.log(`${fails ? 'FAILED' : 'OK'} · fetched: ${got.filter(u => u).join(' ')}`);
await browser.close(); server.close();
process.exit(fails ? 1 : 0);
