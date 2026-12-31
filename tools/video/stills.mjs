// Takes the still pictures of the presentation: README (docs/refboard), link preview (docs/share/og-image.jpg), guide.
//   node tools/video/stills.mjs <folder> [name …] [--jobs 3]      (dev server running, TOF_URL as in tools/_env.mjs)
// Writes <folder>/<name>.png, 1600 x 900, on the real graphics card, keys shown as on a QWERTY keyboard.
// Then: node tools/video/stills.mjs --publish <folder>            writes the JPEGs of the README and the link preview
//       node tools/guide/make-images.mjs <folder>                 those of the guide (needs all its captures)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { BASE, launchOpts } from '../_env.mjs';

const args = process.argv.slice(2), ji = args.indexOf('--jobs'), jobs = ji >= 0 ? +args.splice(ji, 2)[1] : 3;
const README = { 'sailing-hud': '01-navire-chasse', sail: '03-voiles', port: '04-port-ambiance', 'duel-hud': '05-duel-personnages', 'combat-hud': '06-combat-naval' };
const NOHUD = '&nohud=1';

// name: [address, staging run in the page (g = game, step(n) plays n thirtieths of a second)]
const STILLS = {
  'sailing-hud': ['shot=sailing&tod=15.5', `purse(); g.cameraRig.chaseShot({ yaw: 0.8, pitch: -0.06, dist: 1.3 }); step(20)`],
  hud: ['shot=sailing&tod=16.5', `purse(); g.cameraRig.chaseShot({ yaw: -0.75, pitch: -0.08, dist: 1.3 }); step(20)`],
  sailing: ['shot=sailing&tod=16.5' + NOHUD, `g.cameraRig.setShotPath([{ position: [-42, 7, -22], lookAt: [0, 12, 0], fov: 46 }, { position: [-42, 7, -21], lookAt: [0, 12, 0], fov: 46 }], { duration: 9, relativeTo: g.player }); step(20)`],
  sail: ['shot=ships&view=sail&tod=15' + NOHUD, `const s = g.ships[0], h = s.heading, at = (r, y, f) => [s.position.x + Math.cos(h) * r + Math.sin(h) * f, y, s.position.z + Math.sin(h) * r - Math.cos(h) * f]; g.cameraRig.setShot({ position: at(-26, 3, 40), lookAt: at(0, 15, 2), fov: 52 }); step(20)`],
  port: ['shot=islands&view=port&tod=15' + NOHUD, ''],
  harbour: ['shot=islands&view=port&tod=16.8' + NOHUD, ''],
  'duel-hud': ['shot=duel&tod=17', ''],
  duel: ['shot=duel&tod=16.2', ''],
  'combat-hud': ['shot=combat&tod=16', `g.state.food = 60; g.state.name = 'Elias Thorne'; const r = g.cameraRig; r.orbitPitch = r._orbitPitchS = -0.1; r.zoom = r._zoomS = 1.12; r._snap = true; step(2)`],
  combat: ['shot=combat&view=cine&tod=16.4' + NOHUD, `const p = g.player.position; g.cameraRig.setShot({ position: [p.x - 46, 13, p.z + 52], lookAt: [p.x + 52, 11, p.z - 26], fov: 50 }); step(1)`],
  shipyard: ['shot=port&tab=shipyard', ''], market: ['shot=port&tab=market', ''], governor: ['shot=port&tab=governor', ''],
  og: ['shot=islands&view=port&tod=15' + NOHUD, `const o = g.islands.getPort('fortroyal'), s = o.seaward, l = o.lateral, q = o.quay, f = o.fort.side, P = (a, b, y) => [q.x + s.x * a + l.x * b, y, q.z + s.z * a + l.z * b];
    const v = g.spawnShip({ type: 'brig', faction: 'english', x: P(330, -10 * f)[0], z: P(330, -10 * f)[2], heading: 0, sailSetting: 1, name: 'Merry Wren' }), dx = l.x * -f * -0.75 + s.x * 0.66, dz = l.z * -f * -0.75 + s.z * 0.66; v.controller = null;
    v.heading = v.desiredHeading = Math.atan2(dx, -dz); g.wind.angle = v.heading + 1.1; g.wind.speed = 11; v.sailEff = 1; g.ocean.seaState = 0.3; for (let i = 0; i < 240; i++) { v.speed = Math.min(v.speed, 3.5); v.update(1 / 30, g.time); }
    const c = v.position, u = [s.x, s.z], w = [l.x * f, l.z * f]; g.cameraRig.setShot({ position: [c.x + u[0] * 76 + w[0] * 18, 15, c.z + u[1] * 76 + w[1] * 18], lookAt: [c.x - u[0] * 40 + w[0] * 60, 9, c.z - u[1] * 40 + w[1] * 60], fov: 46 }); for (let i = 0; i < 40; i++) { v.speed = 3.5; step(1); }`],
};

const browser = await chromium.launch(launchOpts());
if (args[0] === '--publish') {
  const dir = args[1], page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const uri = (f, t) => `data:${t};base64,${fs.readFileSync(f).toString('base64')}`;
  const save = async (html, w, h, out) => { await page.setViewportSize({ width: w, height: h }); await page.setContent(html); await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())])); await page.screenshot({ path: out, type: 'jpeg', quality: 88 }); console.log(out, Math.round(fs.statSync(out).size / 1024) + ' KB'); };
  for (const [k, f] of Object.entries(README)) await save(`<style>body{margin:0}img{display:block}</style><img src="${uri(path.join(dir, k + '.png'), 'image/png')}">`, 1600, 900, `docs/refboard/${f}.jpg`);
  await save(`<style>@font-face{font-family:F;src:url(${uri('public/fonts/im-fell-english-sc-latin-400-normal.woff2', 'font/woff2')})}
body{margin:0;width:1200px;height:630px;position:relative;overflow:hidden;font-family:F}img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
h1{position:absolute;left:44px;top:18px;margin:0;font-weight:400;font-size:136px;line-height:.93;background:linear-gradient(180deg,#fff5cf 0%,#f1d68a 40%,#b88a33 56%,#e9c97a 74%,#a67c2e 100%);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 4px 0 #3a2408) drop-shadow(0 6px 14px rgba(0,0,0,.75))}small{font-size:.5em;vertical-align:.32em;margin-left:.2em}
b{position:absolute;left:44px;top:300px;font-weight:400;font-size:46px;color:#2a1908;padding:12px 62px 18px;border-radius:14px;border:3px solid #3a2408;background:linear-gradient(180deg,#fbe7a6,#d9b55a 45%,#c0923a 60%,#e2bf68);box-shadow:0 6px 16px rgba(0,0,0,.5)}</style>
<img src="${uri(path.join(dir, 'og.png'), 'image/png')}"><h1>Tides<small>of</small><br>Fortune</h1><b>Play now</b>`, 1200, 630, 'docs/share/og-image.jpg');
  await browser.close(); process.exit(0);
}

const [dir, ...want] = args; if (!dir) { console.error('usage: node tools/video/stills.mjs <folder> [name …]'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' });
await context.addInitScript(() => { try { Object.defineProperty(navigator, 'keyboard', { value: undefined }); } catch {} });
let bad = 0;
const queue = want.length ? want : Object.keys(STILLS);
await Promise.all(Array.from({ length: jobs }, async () => {
  while (queue.length) {
    const name = queue.shift(), t0 = Date.now(), page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    try {
      const [q, run] = STILLS[name];
      await page.goto(`${BASE}?${q}&quality=ultra&dynres=0&telemetry=0&frozen=1`, { waitUntil: 'load', timeout: 90000 });
      await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 90000, polling: 250 });
      await page.evaluate(`(() => { const g = window.__game, step = n => { for (let i = 0; i < n; i++) g.step(1 / 30); }, purse = () => { g.state.food = 80; g.state.gold = 4385; g.state.name = 'Elias Thorne'; }; ${run} })()`);
      await page.waitForTimeout(3500);   // the HUD's own transitions
      await page.evaluate(() => new Promise(r => { let i = 0; const f = () => (++i >= 8 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
      await page.screenshot({ path: path.join(dir, name + '.png'), timeout: 60000 });
      console.log(name, ((Date.now() - t0) / 1000).toFixed(1) + ' s', [...new Set(errors)].slice(0, 3).join(' | '));
    } catch (e) { bad++; console.log(name, 'FAILED', e.message.split('\n')[0], errors.slice(0, 3).join(' | ')); }
    await page.close();
  }
}));
await browser.close(); process.exit(bad ? 1 : 0);
