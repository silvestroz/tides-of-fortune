// Still screens (Game.stillView, src/core/game.js): nothing is drawn behind the chart (M); behind the Ledger (L), the
// hold (I), the journal (J) and the pause menu one picture is drawn, then none until the canvas is resized, the
// settings change, something else draws on the canvas or a picture (P) is asked for. Full-screen modes with their
// own render (port stages…) keep drawing under the pause menu. The refreshes that draw nothing are not frames for the
// pacer nor for the dynamic resolution. The page runs with the players' buffer setting (?keepbuffer=0: the canvas is
// not kept after it is shown), and screenshots check that the 3D view is never left black: behind a still screen
// and on leaving the chart, the picture on screen is the last one drawn.
// Frames are driven by hand (game.frame(ts) with an even 60 Hz clock), draws counted on the WebGL context.
// Usage: node tools/test-still.mjs [--soft]   (dev server: TOF_URL, see tools/_env.mjs)
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';

const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let fails = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ' — ' + detail : ''}`); if (!ok) fails++; };

await page.goto(BASE + '?keepbuffer=0', { timeout: 600000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000, polling: 500 });
await page.evaluate(() => { const m = __game.hud.menu; m._go('captain'); m._start(); });
await page.waitForFunction(() => __game.mode === 'sail', null, { timeout: 180000 });
await page.evaluate(() => {
  const g = __game; g.hud.hints._proAct?.('skip'); g.renderer.setAnimationLoop(null);
  const gl = g.renderer.getContext(); window.__dc = 0; window.__ts = performance.now();
  for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (gl[f]) { const o = gl[f].bind(gl); gl[f] = (...a) => { window.__dc++; return o(...a); }; }
});
// n refreshes of a 60 Hz display: how many drew something, the pacer's and the dynamic resolution's counters after
const frames = (n) => page.evaluate((n) => {
  const g = __game; let drawn = 0;
  for (let i = 0; i < n; i++) { const d0 = window.__dc; window.__ts += 1000 / 60; g.frame(window.__ts); if (window.__dc > d0) drawn++; }
  return { drawn, still: g.stillFrame, shown: g.pacer._shown, idle: g.pacer.idle, win: g.dynres._win.length, last: g.dynres._last };
}, n);
// mean brightness (0-255) of the page as shown (screenshot, so the compositor's picture, not the drawing buffer)
const bright = async () => {
  const b64 = (await page.screenshot({ timeout: 300000 })).toString('base64');
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height).data; let s = 0;
    for (let i = 0; i < d.length; i += 16) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 16) / 3;
  }, b64);
};

// ---- at sea: every refresh draws
let r = await frames(3);
check(r.drawn === 3 && !r.still && r.shown > 0, 'at sea: every refresh draws and counts for the pacer', `${r.drawn}/3, pacer frames ${r.shown}`);
const seaB = await bright();
check(seaB > 25, 'at sea: the view is not black', `brightness ${seaB.toFixed(1)}`);

// ---- chart: nothing drawn, not even a first picture
await page.evaluate(() => __game.worldMap.open());
r = await frames(4);
check(r.drawn === 0 && r.still, 'chart: nothing drawn', `${r.drawn}/4 drew`);
check(r.idle && r.shown === 0, 'chart: the pacer counts no frame (its counts wait for drawn ones)', `idle ${r.idle}, frames counted ${r.shown}`);
check(r.win === 0 && r.last === 0, 'chart: the dynamic resolution samples nothing', `window ${r.win}, last ${r.last}`);
await page.evaluate(() => __game.worldMap.close());
await page.waitForTimeout(600);   // the chart's fade out, no frame drawn meanwhile
let b = await bright();
check(Math.abs(b - seaB) < 12, 'chart closed, before any frame: the last picture is still on screen', `brightness ${b.toFixed(1)} (sea ${seaB.toFixed(1)})`);
r = await frames(2);
check(r.drawn === 2 && !r.idle, 'chart closed: drawing again', `${r.drawn}/2`);
check(r.shown > 0, 'chart closed: the pacer counts frames again', `frames counted ${r.shown}`);
// a resize under the chart clears the canvas: the first frame after it draws
await page.evaluate(() => __game.worldMap.open());
await frames(2);
await page.setViewportSize({ width: 1000, height: 560 }); await page.waitForTimeout(200);
r = await frames(2);
check(r.drawn === 0, 'chart, window resized: still nothing drawn', `${r.drawn}/2`);
await page.evaluate(() => __game.worldMap.close());
r = await frames(1);
await page.waitForTimeout(600);
b = await bright();
check(r.drawn === 1 && b > 25, 'chart closed after a resize: the first frame draws, no black view', `drew ${r.drawn}, brightness ${b.toFixed(1)}`);

// ---- Ledger: one picture, then none
await page.evaluate(() => __game.registry.open());
r = await frames(5);
check(r.drawn === 1 && r.still, 'Ledger: one picture, then nothing drawn', `${r.drawn}/5 drew`);
r = await frames(3);
check(r.shown === 0 && r.idle && r.win === 0, 'Ledger: undrawn refreshes are not frames for the pacer and the resolution', `pacer frames ${r.shown}, resolution window ${r.win}`);
// the sheet's opening is over when two pictures in a row are the same (a slow machine takes more than its 800 ms)
await page.waitForTimeout(800);
let ledgerStill = await bright();
for (let i = 0; i < 40; i++) { await page.waitForTimeout(400); const v = await bright(), same = Math.abs(v - ledgerStill) < 0.05; ledgerStill = v; if (same) break; }
await page.evaluate(() => { const g = __game; g._stillDrawn = ''; });   // force a fresh picture to compare with
r = await frames(1);
const ledgerFresh = await bright();
check(r.drawn === 1 && Math.abs(ledgerStill - ledgerFresh) < 2, 'Ledger: the picture left on screen is the one a fresh frame draws', `still ${ledgerStill.toFixed(2)}, fresh ${ledgerFresh.toFixed(2)}`);
await page.setViewportSize({ width: 960, height: 540 }); await page.waitForTimeout(200);
r = await frames(3);
check(r.drawn === 1, 'Ledger, window resized: drawn once more', `${r.drawn}/3`);
await page.evaluate(() => { const g = __game; g.renderer.setRenderTarget(null); g.renderer.render(g.scene, g.camera); });   // something else draws on the canvas
r = await frames(3);
check(r.drawn === 1, 'Ledger, another draw on the canvas: the picture is drawn again', `${r.drawn}/3`);
const grabbed = await page.evaluate(() => { const g = __game, p = g.photo, grab = p.grab; let n = 0; p.grab = () => { n++; p.pending = false; }; p.request(); window.__ts += 1000 / 60; const d0 = window.__dc; g.frame(window.__ts); p.grab = grab; return { n, drew: window.__dc > d0 }; });
check(grabbed.n === 1 && grabbed.drew, 'Ledger, a picture asked for: the frame draws and is grabbed', JSON.stringify(grabbed));
await page.evaluate(() => __game.registry.close());
r = await frames(2);
check(r.drawn === 2, 'Ledger closed: drawing again', `${r.drawn}/2`);

// ---- hold, journal
await page.evaluate(() => __game.hold.open());
r = await frames(4);
check(r.drawn === 1 && r.still, 'hold: one picture, then nothing drawn', `${r.drawn}/4 drew`);
await page.evaluate(() => __game.hold.close());
await page.evaluate(() => __game.hud.toasts.journal.open());
r = await frames(4);
check(r.drawn === 1 && r.still, 'journal: one picture, then nothing drawn', `${r.drawn}/4 drew`);
await page.evaluate(() => __game.hud.toasts.journal.close());
r = await frames(2);
check(r.drawn === 2, 'journal closed: drawing again', `${r.drawn}/2`);

// ---- pause menu: one picture; a settings change draws it again; moving through the menu does not
await page.evaluate(() => __game.hud.menu.open('pause'));
r = await frames(4);
check(r.drawn === 1 && r.still, 'pause: one picture, then nothing drawn', `${r.drawn}/4 drew`);
await page.evaluate(async () => { const { saveSettings } = await import('/src/ui/settings.js'); saveSettings(__game, { photoSign: __game.settings.photoSign }); });
r = await frames(3);
check(r.drawn === 1, 'pause, a setting changed: drawn once more', `${r.drawn}/3`);
await page.evaluate(() => { const m = __game.hud.menu; m._go('settings'); });
r = await frames(3);
check(r.drawn === 0, 'pause, Options opened: nothing drawn', `${r.drawn}/3`);
await page.evaluate(() => __game.hud.menu.back());
// a full-screen mode with its own render (port stage, land battle…) keeps drawing under the pause menu
const ov = await page.evaluate(() => { const g = __game; let n = 0; g.renderOverride = () => { n++; }; for (let i = 0; i < 3; i++) { window.__ts += 1000 / 60; g.frame(window.__ts); } g.renderOverride = null; return n; });
check(ov === 3, 'pause over a full-screen mode: its render goes on', `${ov}/3`);
await page.evaluate(() => __game.hud.menu.close());
r = await frames(2);
check(r.drawn === 2 && !r.still, 'pause closed: drawing again', `${r.drawn}/2`);

check(errors.length === 0, 'no console error', errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
