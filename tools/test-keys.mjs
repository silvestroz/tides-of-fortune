// Keyboard layouts, shortcuts and the wheel.
//   node part: keys.js mnemonic() / isKey() (Latin layouts by character, other scripts and IMEs by key position,
//   nothing with Ctrl / Cmd / Alt, AltGr allowed) and input.js wheelNotches() / wheelGate() (a mouse wheel's event =
//   one notch, a touchpad's small deltas = their share of a 100 px notch, at most 3 notches per frame).
//   browser part (--browser): a game at sea, real key events (key + code) — Russian M opens the chart, Greek L the
//   Ledger, an IME's 'Process' on J the Journal, Russian I the hold, Russian T speeds time up; Ctrl, Cmd and Alt do
//   nothing; the ',' of the AZERTY M key does nothing; the wheel zooms the camera and the chart by the same step as
//   ever for a mouse, by a fraction for a touchpad; Russian F enters the port.
// usage: node tools/test-keys.mjs [--browser]     (exit code 1 at the first failure)
globalThis.addEventListener ??= () => {};
const { mnemonic, isKey } = await import('../src/core/keys.js');
const { wheelNotches, wheelGate, WHEEL_CAP } = await import('../src/core/input.js');

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const ev = (o) => ({ ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, getModifierState: m => m === 'AltGraph' && !!o.altGr, ...o });

// ---------------------------------------------------------------- mnemonic commands
eq(mnemonic(ev({ code: 'KeyM', key: 'm' })), 'm', 'QWERTY M');
eq(mnemonic(ev({ code: 'KeyF', key: 'F', shiftKey: true })), 'f', 'Shift+F');
eq(mnemonic(ev({ code: 'Semicolon', key: 'm' })), 'm', 'AZERTY M (by character)');
eq(mnemonic(ev({ code: 'KeyM', key: ',' })), null, 'AZERTY “,” on the M key: no command');
eq(mnemonic(ev({ code: 'KeyY', key: 'f' })), 'f', 'Dvorak F (by character)');
eq(mnemonic(ev({ code: 'KeyQ', key: '\'' })), null, 'Dvorak “\'” on the Q key: no command');
eq(mnemonic(ev({ code: 'KeyM', key: 'ь' })), 'm', 'Russian: M key');
eq(mnemonic(ev({ code: 'KeyF', key: 'А', shiftKey: true })), 'f', 'Russian: Shift+F key');
eq(mnemonic(ev({ code: 'KeyL', key: 'λ' })), 'l', 'Greek: L key');
eq(mnemonic(ev({ code: 'KeyB', key: 'נ' })), 'b', 'Hebrew: B key');
eq(mnemonic(ev({ code: 'KeyJ', key: 'Process' })), 'j', 'IME composing: J key');
eq(mnemonic(ev({ code: 'KeyI', key: 'ı' })), 'i', 'Turkish dotless i');
eq(mnemonic(ev({ code: 'Digit2', key: 'é' })), null, 'AZERTY é: no command');
eq(mnemonic(ev({ code: 'Space', key: ' ' })), null, 'Space: no mnemonic');
for (const [m, o] of [['Ctrl', { ctrlKey: true }], ['Cmd', { metaKey: true }], ['Alt', { altKey: true }]]) {
  eq(mnemonic(ev({ code: 'KeyF', key: 'f', ...o })), null, `${m}+F: browser shortcut`);
  eq(mnemonic(ev({ code: 'KeyF', key: 'а', ...o })), null, `${m}+F (Russian): browser shortcut`);
}
eq(mnemonic(ev({ code: 'KeyM', key: 'µ', altKey: true })), null, 'macOS Option+M');
eq(mnemonic(ev({ code: 'KeyM', key: 'm', ctrlKey: true, altKey: true, altGr: true })), 'm', 'AltGr giving a letter: allowed');
eq(mnemonic(ev({ code: 'KeyE', key: '€', ctrlKey: true, altKey: true, altGr: true })), null, 'AltGr+E (€): no command');
ok(isKey(ev({ code: 'KeyM', key: 'ь' }), 'm') && isKey(ev({ code: 'KeyM', key: 'm' }), 'M'), 'isKey: Russian M and upper-case argument');
ok(!isKey(ev({ code: 'KeyL', key: 'l', ctrlKey: true }), 'l'), 'isKey: Ctrl+L refused');

// ---------------------------------------------------------------- wheel
const W = (deltaY, deltaMode = 0) => ({ deltaY, deltaMode });
eq(wheelNotches(W(100)), 1, 'Windows notch (100 px)');
eq(wheelNotches(W(-120)), -1, 'notch of 120 px');
eq(wheelNotches(W(53)), 1, 'Linux notch (53 px)');
eq(wheelNotches(W(3, 1)), 1, 'Firefox notch (3 lines)');
eq(wheelNotches(W(1, 2)), 1, 'page');
eq(wheelNotches(W(4.000244140625)), 1, 'macOS notch');
eq(wheelNotches(W(-12.000732421875)), -1, 'macOS accelerated notch');
ok(Math.abs(wheelNotches(W(2)) - 0.02) < 1e-9, 'touchpad 2 px = 0.02 notch');
eq(wheelNotches(W(0)), 0, 'no vertical delta');
{ const g = wheelGate(); let s = 0; for (let i = 0; i < 10; i++) s += g(W(100)); eq(s, WHEEL_CAP, `10 notches in one frame: ${WHEEL_CAP}`); }
{ const g = wheelGate(); let s = 0; for (let i = 0; i < 50; i++) s += g(W(4)); ok(Math.abs(s - 2) < 1e-9, `50 touchpad events of 4 px = 2 notches (${s})`); }
console.log(`node: ${n - fails}/${n} OK`);

// ---------------------------------------------------------------- in the game
if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/ReadPixels/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message.slice(0, 200)));
  await page.goto(BASE + '?quality=low&dynres=0&telemetry=0&portraits=0', { timeout: 300000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 });
  await page.evaluate(() => { const m = window.__game.hud.menu; m._go('captain'); m._start(); });
  await page.waitForFunction(() => window.__game?.mode === 'sail' && !window.__game.hud.menu.isOpen, null, { timeout: 300000, polling: 300 });
  // frozen loop: one step per key, as test-sailing does; no traffic (nothing to change the scene meanwhile)
  await page.evaluate(() => {
    const g = window.__game; g.renderer.setAnimationLoop(null);
    g.hud.hints?._proAct?.('skip');
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.combat._despawn?.(s);
  });
  // dispatched on the page's body, as a real key press: the game's capture listeners on window then run before its
  // other listeners (an event dispatched on window itself would reach them all at the target)
  const press = (o) => page.evaluate(o => {
    const g = window.__game, t = document.body;
    t.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }));
    g.step(1 / 30); g.input.endFrame();
    t.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...o }));
  }, o);
  const st = () => page.evaluate(() => { const g = window.__game; return { mode: g.mode, map: !!g.worldMap?.isOpen, ledger: !!g.registry?.isOpen, journal: !!g.hud.toasts.journal?.isOpen, hold: !!g.hold?.isOpen, tc: !!g.player.controller.timeCompression, ts: g.timeScale }; });
  const esc = () => press({ code: 'Escape', key: 'Escape' });
  const check = async (label, keyInit, field, want) => { await press(keyInit); const s = await st(); eq(s[field], want, `${label} → ${field}`); if (s.map || s.ledger || s.journal || s.hold) { await esc(); const s2 = await st(); ok(!s2.map && !s2.ledger && !s2.journal && !s2.hold && s2.mode === 'sail', `${label}: closed again with Escape (${JSON.stringify(s2)})`); } };
  const altGrOk = await page.evaluate(() => new KeyboardEvent('keydown', { modifierAltGraph: true }).getModifierState('AltGraph'));

  await check('Russian M (ь)', { code: 'KeyM', key: 'ь' }, 'map', true);
  await check('Latin M', { code: 'KeyM', key: 'm' }, 'map', true);
  await check('Ctrl+M', { code: 'KeyM', key: 'm', ctrlKey: true }, 'map', false);
  await check('Cmd+M', { code: 'KeyM', key: 'm', metaKey: true }, 'map', false);
  await check('Alt+M', { code: 'KeyM', key: 'm', altKey: true }, 'map', false);
  await check('AZERTY “,” (M key)', { code: 'KeyM', key: ',' }, 'map', false);
  await check('AZERTY M (Semicolon key)', { code: 'Semicolon', key: 'm' }, 'map', true);
  if (altGrOk) await check('AltGr+M giving “m”', { code: 'KeyM', key: 'm', ctrlKey: true, altKey: true, modifierAltGraph: true }, 'map', true);
  else console.log('(AltGr not settable on synthetic events here: skipped)');
  await check('Greek L (λ)', { code: 'KeyL', key: 'λ' }, 'ledger', true);
  await check('Ctrl+L', { code: 'KeyL', key: 'l', ctrlKey: true }, 'ledger', false);
  await check('IME Process on J', { code: 'KeyJ', key: 'Process' }, 'journal', true);
  await check('Russian I (ш)', { code: 'KeyI', key: 'ш' }, 'hold', true);
  await check('Ctrl+T', { code: 'KeyT', key: 't', ctrlKey: true }, 'tc', false);
  await check('Russian T (е)', { code: 'KeyT', key: 'е' }, 'tc', true);
  await check('Russian T again', { code: 'KeyT', key: 'е' }, 'tc', false);

  // wheel on the 3D view: zoom × 1.12 per notch, as ever for a mouse; a touchpad by its share
  const wheel = (sel, list) => page.evaluate(([sel, list]) => {
    const el = document.querySelector(sel), r = el.getBoundingClientRect();
    for (const [dy, mode] of list) el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: mode || 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
  }, [sel, list]);
  const zoomAfter = async list => {
    await page.evaluate(() => { window.__game.cameraRig.zoom = 1; });
    await wheel('#app canvas', list);
    return page.evaluate(() => { const g = window.__game; g.step(1 / 30); g.input.endFrame(); return g.cameraRig.zoom; });
  };
  const near = (a, b, msg) => ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);
  near(await zoomAfter([[100]]), 1.12, 'camera: one mouse notch');
  near(await zoomAfter([[-100]]), 1 / 1.12, 'camera: one mouse notch back');
  near(await zoomAfter([[3, 1]]), 1.12, 'camera: one Firefox notch (lines)');
  near(await zoomAfter([[4.000244140625]]), 1.12, 'camera: one macOS notch');
  near(await zoomAfter(Array(10).fill([3])), 1.12 ** 0.3, 'camera: touchpad, 10 events of 3 px');
  near(await zoomAfter(Array(8).fill([100])), 1.12 ** 3, 'camera: 8 notches in one frame, capped at 3');
  // the chart: × 1.22 per notch
  await press({ code: 'KeyM', key: 'm' });
  const sel = await page.evaluate(() => { const c = window.__game.worldMap.canvas; c.dataset.testWheel = '1'; return '[data-test-wheel]'; });
  const mapZ = async list => { await page.evaluate(() => { const m = window.__game.worldMap; m._zAnim = null; m.view.zoom = 2; }); await page.waitForTimeout(30); await wheel(sel, list); return page.evaluate(() => { const m = window.__game.worldMap; return m._zAnim?.target ?? m.view.zoom; }); };
  near(await mapZ([[-100]]), 2 * 1.22, 'chart: one mouse notch in');
  near(await mapZ(Array(10).fill([-2])), 2 * 1.22 ** 0.2, 'chart: touchpad, 10 events of 2 px');
  await esc();

  // F in Russian, in the roads of the start port: the port opens
  await page.evaluate(() => { const g = window.__game, p = g.player, np = g.islands.nearestPort(p.position.x, p.position.z).port; p.teleport(np.harborPoint.x + np.seaward.x * 200, np.harborPoint.z + np.seaward.z * 200); p.speed = 0; g.hud.update(1 / 30); });
  await press({ code: 'KeyF', key: 'а', ctrlKey: true });
  eq((await st()).mode, 'sail', 'Ctrl+F (Russian) in the roads: no port');
  await press({ code: 'KeyF', key: 'а' });
  await page.evaluate(() => window.__game.renderer.setAnimationLoop(ts => window.__game.frame(ts)));
  await page.waitForFunction(() => window.__game.mode === 'port', null, { timeout: 120000, polling: 300 }).catch(() => null);
  eq((await st()).mode, 'port', 'Russian F (а) in the roads: the port opens');
  ok(!errors.length, `console errors: ${errors.slice(0, 4).join(' | ')}`);
  await browser.close();
}
console.log(fails ? `\n${fails} FAILURE(S) out of ${n}` : `\nALL OK (${n})`);
process.exit(fails ? 1 : 0);
