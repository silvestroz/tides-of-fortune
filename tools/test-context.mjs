// Graphics lost (WebGL context lost, src/ui/contextLoss.js), at sea, through three.js forceContextLoss() /
// forceContextRestore():
//   1. lost then given back: the veil shows at once, the game is frozen (the ship does not move, no key reaches the
//      game), then the veil goes, the game runs again and draws; the WebGL warnings after the restore are counted;
//   2. lost for good: after 5 s the veil offers “Save and reload”; the button saves the game and reloads the page.
// usage: node tools/test-context.mjs [--shots dir]   (dev server: TOF_URL; exit code 1 at the first failure)
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const SHOTS = arg('shots');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0, n = 0;
const ok = (c, msg) => { n++; console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) fails++; };

const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [], gl = [];
page.on('console', m => {
  const t = m.text();
  if (/INVALID_OPERATION|CONTEXT_LOST|GL_INVALID/.test(t)) gl.push(t.slice(0, 160));
  else if (m.type() === 'error' && !/ReadPixels/.test(t)) errors.push(t.slice(0, 200));
});
page.on('pageerror', e => errors.push('[pageerror] ' + e.message.slice(0, 200)));
const ev = (fn, a) => page.evaluate(fn, a);
const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

await page.goto(BASE + '?quality=low&dynres=0&telemetry=0&portraits=0', { timeout: 300000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 });
await ev(() => { const m = window.__game.hud.menu; m._go('captain'); m._start(); });
await page.waitForFunction(() => window.__game?.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 300000, polling: 300 });
await ev(() => { const g = window.__game; g.hud.hints?._proAct?.('skip'); g.player.controller.setSailStep(2); });
await page.waitForTimeout(3000);
const pos = () => ev(() => { const p = window.__game.player.position; return [p.x, p.z]; });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---- 1. lost, then given back
await ev(() => window.__game.renderer.forceContextLoss());
await page.waitForFunction(() => window.__game.contextLoss?.open, null, { timeout: 10000, polling: 100 }).catch(() => null);
const s1 = await ev(() => ({ lost: window.__game.contextLoss?.lost, frozen: window.__game.frozen, veil: !!document.querySelector('.ctx-layer.show'), text: document.querySelector('.ctx-layer h2')?.textContent }));
ok(s1.lost && s1.veil && s1.frozen, `lost: veil “${s1.text}”, game frozen (${JSON.stringify(s1)})`);
const p0 = await pos();
await page.keyboard.press('KeyM');
await page.keyboard.press('KeyL');
await page.waitForTimeout(2500);
const p1 = await pos();
ok(dist(p0, p1) < 0.01, `frozen: the ship does not move (${dist(p0, p1).toFixed(3)} m)`);
const s2 = await ev(() => ({ mode: window.__game.mode, map: !!window.__game.worldMap?.isOpen, ledger: !!window.__game.registry?.isOpen }));
ok(s2.mode === 'sail' && !s2.map && !s2.ledger, `no key reaches the game (${JSON.stringify(s2)})`);
await shot('ctx-1-lost');
gl.length = 0;
await ev(() => window.__game.renderer.forceContextRestore());
await page.waitForFunction(() => window.__game.contextLoss?.restored >= 1, null, { timeout: 20000, polling: 100 }).catch(() => null);
const s3 = await ev(() => ({ restored: window.__game.contextLoss?.restored, frozen: window.__game.frozen, veil: !!document.querySelector('.ctx-layer.show'), lostNow: window.__game.renderer.getContext().isContextLost() }));
ok(s3.restored === 1 && !s3.veil && !s3.frozen && !s3.lostNow, `given back: veil gone, game running (${JSON.stringify(s3)})`);
let p2 = await pos(); const tSail = Date.now();   // a slow machine draws few frames: as long as it takes, 60 s at most
while (dist(p1, p2) <= 1 && Date.now() - tSail < 60000) { await page.waitForTimeout(500); p2 = await pos(); }
ok(dist(p1, p2) > 1, `the ship sails on (${dist(p1, p2).toFixed(1)} m)`);
const draws = await ev(() => { const r = window.__game.renderer; return { calls: r.info.render.calls, programs: r.info.programs?.length }; });
ok(draws.calls > 0 && draws.programs > 0, `the view is drawn again (${JSON.stringify(draws)})`);
// a port visit after the restore: scenes built before the loss are disposed and rebuilt
await ev(() => { const g = window.__game, p = g.player, np = g.islands.nearestPort(p.position.x, p.position.z).port; g.ports.enter(np, 'market'); });
await page.waitForFunction(() => window.__game.mode === 'port', null, { timeout: 120000, polling: 300 }).catch(() => null);
await page.waitForTimeout(3000);
await ev(() => window.__game.ports.leave?.() ?? window.__game.ports.close?.());
await page.waitForTimeout(3000);
await shot('ctx-2-restored');
console.log(`WebGL warnings after the restore (port visit included): ${gl.length}${gl.length ? ' · ' + [...new Set(gl)].slice(0, 4).join(' | ') : ''}`);

// ---- 2. lost for good: “Save and reload”
await ev(() => { window.__game.mode === 'port' && window.__game.ports.leave?.(); localStorage.removeItem('tof.save.v1'); window.__beforeReload = 1; });
await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 30000, polling: 200 }).catch(() => null);
await ev(() => { const r = window.__game.renderer; r.getContext().getExtension('WEBGL_lose_context').loseContext(); });
await page.waitForTimeout(1500);
const s4 = await ev(() => ({ btn: document.querySelector('.ctx-layer button')?.textContent || null }));
ok(!s4.btn, 'no button during the first seconds');
await page.waitForFunction(() => document.querySelector('.ctx-layer button'), null, { timeout: 15000, polling: 200 }).catch(() => null);
const s5 = await ev(() => ({ late: window.__game.contextLoss?.late, h: document.querySelector('.ctx-layer h2')?.textContent, btn: document.querySelector('.ctx-layer button')?.textContent }));
ok(s5.late && s5.btn === 'Save and reload', `after 5 s: “${s5.h}” · “${s5.btn}”`);
await shot('ctx-3-late');
const nav = page.waitForNavigation({ timeout: 30000 }).then(() => true).catch(() => false);
await page.click('.ctx-layer button');
ok(await nav, 'the button reloads the page');
const saved = await ev(() => !!localStorage.getItem('tof.save.v1') && !window.__beforeReload).catch(() => false);
ok(saved, 'the game was saved before the reload');

ok(!errors.length, `console errors: ${errors.slice(0, 4).join(' | ') || 'none'}`);
await browser.close();
console.log(fails ? `\n${fails} FAILURE(S) out of ${n}` : `\nALL OK (${n})`);
process.exit(fails ? 1 : 0);
