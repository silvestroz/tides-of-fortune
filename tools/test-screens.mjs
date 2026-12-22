// Layout at awkward window sizes: the menu sheets and the HUD at sea.
//   Menu (title screen, then in game over the pause): every sheet must fit the window or scroll inside itself, and
//   its row of buttons (.actions) must stay on screen and clickable (document.elementFromPoint on each button).
//   At sea: the port prompt (“Enter Port Royal (F)”) and a banner must not lie under the resource band; the key help
//   and the mission reminder (bottom right) must not overlap the helm bar.
// usage: node tools/test-screens.mjs [--sizes 1366x640,1280x600,1024x600,960x980,1920x1080] [--shots dir] [--json file]
//   --json writes every measured box (to compare two branches: nothing may move at 1920×1080)
// Exit code 1 on any failure. Uses the dev server (TOF_URL) and tools/_env.mjs.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const SIZES = arg('sizes', '1366x640,1280x600,1024x600,960x980,1920x1080').split(',').map(s => s.split('x').map(Number));
const SHOTS = arg('shots', null), JSON_OUT = arg('json', null);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
const page = await browser.newPage({ viewport: { width: SIZES[0][0], height: SIZES[0][1] }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error' && !/ReadPixels/.test(m.text())) errors.push(m.text().slice(0, 200)); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message.slice(0, 200)));
const ev = (fn, a) => page.evaluate(fn, a);
const failures = [], out = {};
const fail = m => { failures.push(m); console.log('FAIL', m); };

await page.goto(BASE + '?quality=low&dynres=0&telemetry=0&portraits=0', { timeout: 300000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 });
if (await ev(() => window.__error)) { console.log('STARTUP ERROR', await ev(() => window.__error)); process.exit(1); }
await ev(() => document.fonts?.ready);

// the open sheet: its box, whether it scrolls, and each action button (on screen and hit by a click at its centre)
const measureSheet = () => ev(() => {
  const W = innerWidth, H = innerHeight, sh = document.querySelector('.menu-layer .screen .sheet');
  if (!sh) return null;
  const r = sh.getBoundingClientRect(), box = b => [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
  const btns = [...sh.querySelectorAll('.actions .btn, .pause-menu .mi')].map(b => {
    const q = b.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2;
    const hit = cx >= 0 && cx < W && cy >= 0 && cy < H ? document.elementFromPoint(cx, cy) : null;
    return { text: b.textContent.trim().slice(0, 20), box: box(q), ok: !!hit && (hit === b || b.contains(hit)) };
  });
  const sc = el => !!el && el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY);
  return { cls: sh.className, box: box(r), fits: r.top >= -1 && r.bottom <= H + 1, scrolls: sc(sh) || sc(sh.querySelector('.sheet-body')), btns, hint: sh.querySelector('.enter-hint')?.textContent?.trim() || null };
});
const checkSheet = (tag, name, m) => {
  if (!m) { fail(`${tag} ${name}: no sheet`); return; }
  (out[tag] ||= {})[name] = m;
  console.log(`${tag} ${name.padEnd(16)} sheet ${JSON.stringify(m.box)} fits=${m.fits} scrolls=${m.scrolls} buttons ${m.btns.map(b => `${b.text}${b.ok ? '' : ' (HIDDEN)'}`).join(' | ')}`);
  if (!m.fits && !m.scrolls) fail(`${tag} ${name}: taller than the window and does not scroll`);
  for (const b of m.btns) if (!b.ok) fail(`${tag} ${name}: button “${b.text}” off screen or covered ${JSON.stringify(b.box)}`);
};
const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const resize = async (w, h) => { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); };

// ---- menu sheets from the title screen
for (const [w, h] of SIZES) {
  const tag = `${w}x${h}`;
  await resize(w, h);
  for (const s of ['captain', 'settings', 'controls', 'firststeps', 'honours', 'feed', 'share']) {
    await ev(s => { const m = window.__game.hud.menu; m.open('title'); m._go(s); }, s);
    await page.waitForTimeout(250);
    checkSheet(tag, s, await measureSheet());
    if (s === 'captain') {
      await shot(`${tag}-captain`);
      // the sheet scrolled to its top and to its bottom: the buttons stay put (sticky) and the hint is there
      const m = out[tag].captain;
      if (!m.hint || !/Enter/.test(m.hint)) fail(`${tag} captain: no “Press Enter to set sail” hint`);
      if (m.scrolls) {
        await ev(() => { for (const el of [document.querySelector('.captain-sheet'), document.querySelector('.captain-sheet .sheet-body')]) el.scrollTop = el.scrollHeight; });
        await page.waitForTimeout(150);
        checkSheet(tag, 'captain-bottom', await measureSheet());
        await shot(`${tag}-captain-scrolled`);
      }
    }
  }
}
await ev(() => { const m = window.__game.hud.menu; m.open('title'); m._go('captain'); m._start(); });
await page.waitForFunction(() => window.__game?.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 300000, polling: 300 });
await page.waitForTimeout(2500);

// ---- at sea: port prompt vs resource band, key hint vs helm bar; then the pause menu and its options
await ev(() => {   // in the roads of the nearest port, 250 m out, so the prompt shows; a mission reminder on show
  const g = window.__game, p = g.player; g.combat.setTrafficTarget(0); for (const s of [...g.ships]) if (s !== p) g.removeShip(s);   // nobody to fight: a fight hides the prompt
  const np = g.islands.nearestPort(p.position.x, p.position.z).port;
  p.teleport(np.harborPoint.x + np.seaward.x * 250, np.harborPoint.z + np.seaward.z * 250);
  p.speed = 0;
  const mb = g.hud.missions; mb.update = () => {};
  mb.el.innerHTML = '<div class="mb-h">Missions <span class="kc">L</span></div><div class="mb-row"><div class="mb-t"><b>Dispatches for Santiago de Cuba</b><span class="mb-w">6 days</span></div><div class="mb-o"><span class="mb-ot">Hand over the dispatches to the governor</span><span class="kc">F</span></div></div>';
  mb.el.classList.remove('off');
});
for (const [w, h] of SIZES) {
  const tag = `${w}x${h}`;
  await resize(w, h);
  await ev(() => {   // back in the roads, sails furled (the ship drifts out of the prompt's 400 m otherwise)
    const g = window.__game, p = g.player, np = g.islands.nearestPort(p.position.x, p.position.z).port;
    p.teleport(np.harborPoint.x + np.seaward.x * 250, np.harborPoint.z + np.seaward.z * 250); p.speed = 0; p.controller?.setSailStep?.(0, { quiet: true });
  });
  // a few frames (slow in software rendering): the prompt shown, the reminder faded in
  await page.waitForFunction(() => document.querySelector('#hud .prompt:not(.board):not(.off)') && getComputedStyle(document.querySelector('#hud .mission-brief')).opacity === '1', null, { timeout: 60000, polling: 200 }).catch(() => null);
  await ev(() => new Promise(r => { let i = 0; const f = () => (++i >= 5 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));   // laid out for this size
  await page.waitForTimeout(600);
  const m = await ev(() => {
    const q = s => document.querySelector(s), vis = el => el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && +getComputedStyle(el).opacity > 0.05;
    const box = el => { if (!vis(el)) return null; const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    const cross = (a, b) => !!a && !!b && a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    const prompt = box(q('#hud .prompt:not(.board):not(.off)')), band = box(q('.res-band')), hint = box(q('#hud .hint'));
    const goal = box(q('.goal-line:not(.off)')), brief = box(q('#hud .mission-brief:not(.off)'));
    const cells = [...document.querySelectorAll('.helm .bar .cell, .helm .compass-wrap')].map(box);
    return { prompt, band, goal, hint, brief, bar: box(q('.helm .bar')), promptUnderBand: cross(prompt, band), promptUnderGoal: cross(prompt, goal),
      hintOverBar: cells.some(c => cross(hint, c)), briefOverBar: cells.some(c => cross(brief, c)), briefOverHint: cross(brief, hint) };
  });
  (out[tag] ||= {}).sea = m;
  console.log(`${tag} sea              prompt ${JSON.stringify(m.prompt)} band ${JSON.stringify(m.band)} goal ${JSON.stringify(m.goal)} hint ${JSON.stringify(m.hint)} brief ${JSON.stringify(m.brief)} bar ${JSON.stringify(m.bar)}`);
  if (!m.prompt) fail(`${tag} sea: no port prompt in the roads`);
  if (m.promptUnderBand) fail(`${tag} sea: port prompt under the resource band`);
  if (m.promptUnderGoal) fail(`${tag} sea: port prompt under the goal line`);
  if (m.hintOverBar) fail(`${tag} sea: key hint over the helm bar`);
  if (!m.brief) fail(`${tag} sea: no mission reminder`);
  if (m.briefOverBar) fail(`${tag} sea: mission reminder over the helm bar`);
  if (m.briefOverHint) fail(`${tag} sea: mission reminder over the key hint`);
  await shot(`${tag}-sea`);
  // a banner (major news): under the goal line, never under the resource band
  await ev(() => { const g = window.__game; g.hud.toasts.keep = true; g.events.emit('notify', { text: 'War with Spain! Spanish ships will now attack you on sight.', kind: 'major', major: true }); });
  await page.waitForFunction(() => document.querySelector('#hud .banner.on'), null, { timeout: 60000, polling: 100 }).catch(() => null);
  await ev(() => Promise.all(document.querySelector('#hud .banner.on')?.getAnimations().map(a => a.finished.catch(() => {})) || []));   // its entrance is over
  await page.waitForTimeout(300);
  const b = await ev(() => {
    const el = document.querySelector('#hud .banner.on'), band = document.querySelector('.res-band');
    if (!el) return null;
    const r = el.getBoundingClientRect(), q = band.getBoundingClientRect(), pr = document.querySelector('#hud .prompt:not(.board):not(.off)')?.getBoundingClientRect();
    const cross = (a, c) => a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom;
    return { box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], underBand: cross(r, q), overPrompt: !!pr && cross(r, pr) };
  });
  console.log(`${tag} banner           ${JSON.stringify(b)}`);
  if (!b) fail(`${tag} sea: no banner`);
  else { if (b.underBand) fail(`${tag} sea: banner under the resource band`); if (b.overPrompt) fail(`${tag} sea: banner over the port prompt`); }
  await shot(`${tag}-sea-banner`);
  await ev(() => { const t = window.__game.hud.toasts; t.keep = false; t._bT = 0; });
  await page.waitForTimeout(700);
  await ev(() => window.__game.hud.menu.open('pause'));
  await page.waitForTimeout(250);
  checkSheet(tag, 'pause', await measureSheet());
  await ev(() => window.__game.hud.menu._go('settings'));
  await page.waitForTimeout(250);
  checkSheet(tag, 'pause-settings', await measureSheet());
  await ev(() => window.__game.hud.menu.close());
}

if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
if (errors.length) { fail(`console errors: ${errors.slice(0, 5).join(' | ')}`); }
await browser.close();
console.log(failures.length ? `\n${failures.length} FAILURE(S)` : '\nALL OK');
process.exit(failures.length ? 1 : 0);
