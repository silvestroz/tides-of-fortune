// Test of the names the player types (captain, ship, squadron ships): markup in them never runs and never shows as
// markup. Taken from the captain sheet and read back from a save, < and > are removed (plainName, src/core/i18n.js;
// & ' " are kept: “Smith & Sons”, “La "Belle"”); every screen that shows a name also escapes it (a save edited by
// hand, a name built before the filter): pause menu, capture, prison and shipwreck sheets, tavern gossip, the
// squadron's transfer tooltips. A payload that ran would set window.__x / __y / __z. Zero console errors.
// Usage: node tools/test-names.mjs [--soft]   (dev server TOF_URL; one Chromium at a time)
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';

const results = [];
const check = (name, ok, info = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(`[console] ${m.text()}`); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
const ev = (fn, a) => page.evaluate(fn, a);
const ran = () => ev(() => [window.__x, window.__y, window.__z].some(v => v !== undefined));

try {
  await page.goto(`${BASE}?menu=captain&quality=low&dynres=0&portraits=0`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 500 });
  const err0 = await ev(() => window.__error);
  if (err0) throw new Error('startup: ' + err0);

  // ---- 1. the captain sheet: names typed by the player
  await page.fill('#cap-name', '<img src=x onerror=__x=1>');
  await page.fill('#ship-name', 'La "Belle" & <b>Co</b>');
  await page.click('[data-act="start"]');
  await page.waitForFunction(() => window.__game.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 120000, polling: 250 });
  await ev(() => { const g = window.__game; g.hud.hints._proAct?.('skip'); g.hud.hints.allowed = false; });
  const n1 = await ev(() => ({ cap: window.__game.state.name, ship: window.__game.player.name, st: window.__game.state.shipName }));
  check('captain sheet: < and > removed, & and quotes kept', n1.cap === 'img src=x onerror=__x=1' && n1.ship === 'La "Belle" & bCo/b' && n1.st === n1.ship, JSON.stringify(n1));
  await ev(() => window.__game.hud.showMenu('pause'));
  await page.waitForTimeout(600);
  const p1 = await ev(() => { const l = document.querySelector('.menu-layer .lede'); return { text: l?.textContent, tags: l?.querySelectorAll('*').length }; });
  check('pause menu: the names shown as typed, no element made of them', p1.text === `${n1.cap} · ${n1.ship}` && p1.tags === 0, JSON.stringify(p1));
  await ev(() => window.__game.hud.menu.close());

  // ---- 2. a save holding markup (edited by hand, or written before the filter): cleaned when loaded
  const ld = await ev(async () => {
    const g = window.__game, S = await import('/src/game/save.js');
    g.state.fleet = [{ type: 'sloop', name: 'Smith & Sons', hull: 1, sails: 1, crew: 8, cargo: {}, upgrades: {} }];
    S.saveGame(g, 'test');
    const d = JSON.parse(localStorage.getItem('tof.save.v1'));
    d.state.name = 'Jack <script>__x=1</script> O\'Hara'; d.state.shipName = d.ship.name = 'La "Belle" <svg onload=__y=1>';
    d.state.fleet[0].name = 'Smith & Sons <img src=x onerror=__z=1>';
    localStorage.setItem('tof.save.v1', JSON.stringify(d));
    const ok = S.loadGame(g);
    return { ok, cap: g.state.name, ship: g.player.name, st: g.state.shipName, fleet: g.state.fleet?.[0]?.name };
  });
  check('loaded save: < and > removed from captain, ship and squadron names, the rest kept', ld.ok && ld.cap === 'Jack script__x=1/script O\'Hara' && ld.ship === 'La "Belle" svg onload=__y=1' && ld.st === ld.ship && ld.fleet === 'Smith & Sons img src=x onerror=__z=1', JSON.stringify(ld));

  // ---- 3. every screen escapes what it shows, whatever the name holds
  const CAP = '<img src=x onerror=window.__x=1>', SHIP = 'La "Belle" <svg onload=window.__y=1>', FLEET = 'Smith & Sons "Belle" <i onmouseover=window.__z=1>';
  await ev(([c, s, f]) => {
    const g = window.__game;
    g.state.name = c; g.player.name = s;
    g.state.fleet = [{ type: 'sloop', name: f, hull: 1, sails: 1, crew: 8, cargo: {}, upgrades: {} }];
    const p = g.player;
    window.__foe = g.combat.spawnAI({ type: 'sloop', faction: 'pirate', role: 'pirate', x: p.position.x + 250, z: p.position.z, heading: 0, sailSetting: 0, name: 'Le Requin' });
  }, [CAP, SHIP, FLEET]);
  await ev(() => window.__game.hud.showMenu('pause'));
  await page.waitForTimeout(400);
  const p3 = await ev(() => { const l = document.querySelector('.menu-layer .lede'); return { text: l?.textContent, tags: l?.querySelectorAll('*').length }; });
  check('pause menu: markup in the names shown as text', p3.text === `${CAP} · ${SHIP}` && p3.tags === 0, JSON.stringify(p3));
  await ev(() => window.__game.hud.menu.close());

  const sheet = () => ev(() => { const s = document.querySelector('.board-screen'); return { text: s?.textContent.replace(/\s+/g, ' ') || '', bad: s?.querySelectorAll('img[src="x"], svg[onload], [onerror], [onload], [onmouseover]').length ?? -1 }; });
  const closeSheet = () => ev(() => { const b = window.__game.boarding; b.screen.classList.remove('on'); b.screen.innerHTML = ''; b.active = false; b._captive = false; b._pause(false); });
  await ev(() => { const g = window.__game; g.boarding._captureScreen(g.player, window.__foe, { winner: 'player', reason: 'pressed' }); });
  await page.waitForTimeout(400);
  let s = await sheet();
  check('capture sheet: the ship named as typed, nothing injected', s.text.includes(`strikes her colours to ${SHIP}.`) && s.bad === 0, s.text.slice(0, 160));
  await closeSheet();
  await ev(() => { const g = window.__game; g.boarding._captivityScreen(g.player, window.__foe, { cause: 'struck' }); });
  await page.waitForTimeout(400);
  s = await sheet();
  check('prison / marooned sheet: the ship named as typed, nothing injected', s.text.includes(`takes possession of ${SHIP}.`) && s.bad === 0, s.text.slice(0, 200));
  await closeSheet();
  await ev(() => { const g = window.__game; g.boarding._shipwreckScreen(g.player); });
  await page.waitForTimeout(400);
  s = await sheet();
  check('shipwreck sheet: the ship named as typed, nothing injected', s.text.includes(`${SHIP}, refloated`) && s.bad === 0, s.text.slice(0, 200));
  await closeSheet();
  check('no payload ran at sea', !(await ran()));

  // ---- 4. in port: tavern gossip naming the captain, the squadron's transfer tooltips
  await ev(() => {
    const g = window.__game, port = g.islands.ports.find(p => p.faction === g.player.faction && !p.haven) || g.islands.ports[0];
    g.removeShip?.(window.__foe);
    g.living.news(`${port.name} has been sacked by ${g.state.name}.`, 'town');
    g.ports.enter(port, 'tavern');
  });
  for (let i = 0; i < 60 && !(await ev(() => !!document.querySelector('.card.board blockquote'))); i++) await page.waitForTimeout(500);
  const tv = await ev(() => { const q = [...document.querySelectorAll('.card.board blockquote p')]; const hit = q.find(p => /sacked by/.test(p.textContent));
    return { text: hit?.textContent || '', tags: hit ? hit.querySelectorAll('*').length : -1, bad: document.querySelectorAll('.card.board img, .card.board [onerror]').length }; });
  check('tavern: gossip naming the captain shows the name as text', tv.text.endsWith(`sacked by ${CAP}.`) && tv.tags === 0 && tv.bad === 0, tv.text);
  await ev(() => { const g = window.__game; g.ports.goto('shipyard', true); g.ports.screen.xferSel = 0; g.ports.screen.render(); });
  for (let i = 0; i < 40 && !(await ev(() => !!document.querySelector('.fl-x'))); i++) await page.waitForTimeout(500);
  const fx = await ev(() => { const x = document.querySelector('.fl-x');
    return { titles: [...new Set([...(x?.querySelectorAll('button.fl-b[title]') || [])].map(b => b.title))], head: x?.querySelector('.fl-xh')?.textContent || '', bad: x ? x.querySelectorAll('[onmouseover], [onload], [onerror]').length : -1 }; });
  check('squadron transfer: tooltips and heading name the ship as typed (quotes included)', fx.titles.includes(`One to ${FLEET}`) && fx.titles.includes(`All to ${FLEET}`) && fx.head.includes(FLEET) && fx.head.includes(SHIP) && fx.bad === 0, JSON.stringify(fx));
  check('no payload ran in port', !(await ran()));
} catch (e) {
  check('run', false, String(e).split('\n')[0]);
} finally {
  check('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
}
const ok = results.every(Boolean);
console.log(`\n${results.filter(Boolean).length}/${results.length} ${ok ? 'OK' : 'FAILED'}`);
process.exit(ok ? 0 : 1);
