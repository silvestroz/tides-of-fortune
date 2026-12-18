// Wind shift checks: node tools/test-wind.mjs [--browser]
// node: no preferred direction over 4 h, shifts per hour, max turning speed, squall-brought shift, names.
// --browser (dev server, TOF_URL): 10 game-minutes at sea with ?windshift=1: the wind turns, shifts are announced,
// compass vane follows game.wind.angle, AI ships stay finite, zero console errors; without the flag the wind holds.
import { mulberry32 } from '../src/core/rng.js';
import { createWindShift, stepWindShift, windFromName, WIND_SHIFT } from '../src/world/windShift.js';
let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const D = 180 / Math.PI, quads = [0, 0, 0, 0]; let shifts = 0, maxRate = 0, n = 0;
for (let k = 0; k < 20; k++) {
  const st = createWindShift(mulberry32(k + 1)); let a = 0;
  for (let i = 0; i < 4 * 3600 * 30; i++) { const dt = i % 3 ? 1 / 30 : 1 / 20;   // uneven frames
    const o = stepWindShift(st, dt, a, {}); maxRate = Math.max(maxRate, Math.abs(Math.atan2(Math.sin(o.angle - a), Math.cos(o.angle - a))) / dt);
    if (o.started) { shifts++; const g = Math.abs(o.started.delta) * D; if (g < WIND_SHIFT.shiftDeg[0] - 0.01 || g > WIND_SHIFT.shiftDeg[1] + 0.01) ok(false, 'shift size ' + g); }
    a = o.angle; quads[Math.floor((((a + Math.PI) * D + 405) % 360) / 90)]++; n++; } }
ok(quads.every((q) => Math.abs(q / n - 0.25) < 0.04), 'no preferred direction over 4 h: ' + quads.map((q) => (q / n * 100).toFixed(0) + '%').join(' '));
ok(shifts / 80 > 6 && shifts / 80 < 16, `shifts per hour: ${(shifts / 80).toFixed(1)}`);
ok(maxRate * D < 4, `max turning speed ${(maxRate * D).toFixed(2)}°/s`);
const st = createWindShift(mulberry32(3)); st.since = 999; let got = false;
for (let i = 0; i < 20 && !got; i++) { st.wasSquall = false; got = !!stepWindShift(st, 0.1, 0, { squall: true }).started || st.mode === 'shift'; }
ok(got, 'a squall arriving brings a shift');
ok(windFromName(Math.PI) === 'north' && windFromName(-Math.PI / 2) === 'east', 'wind names (from)');
if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  for (const flag of [1, 0]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
    await page.goto(BASE + `?quality=low&dynres=0&start=fortroyal${flag ? '&windshift=1' : ''}`, { timeout: 180000 });
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
    await page.evaluate(() => {
      const g = window.__game; g.renderer.setAnimationLoop(null); g.hud?.menu?.close(); g.mode = 'sail'; g.frozen = false;
      const W = g.__w = { notes: [], unw: 0, prev: g.wind.angle, lo: 0, hi: 0, badAI: 0 };
      g.events.on('notify', (e) => { if (e.key === 'wind-shift') W.notes.push(e.text); });
    });
    for (let c = 0; c < 20; c++) await page.evaluate(() => {   // 20 × 30 s = 10 game-minutes
      const g = window.__game, W = g.__w;
      for (let i = 0; i < 900; i++) { g.step(1 / 30);
        const d = Math.atan2(Math.sin(g.wind.angle - W.prev), Math.cos(g.wind.angle - W.prev)); W.prev = g.wind.angle; W.unw += d; W.lo = Math.min(W.lo, W.unw); W.hi = Math.max(W.hi, W.unw); }
      for (const s of g.ships) if (!Number.isFinite(s.heading) || !Number.isFinite(s.position.x)) W.badAI++;
    });
    const r = await page.evaluate(() => {
      const g = window.__game, W = g.__w;
      g.hud?.update?.(0); const vane = document.querySelector('#ui .windmark')?.getAttribute('transform') || '';
      const p = g.player, want = (((g.wind.angle + Math.PI - (p.heading || 0)) * 180 / Math.PI) % 360 + 540) % 360 - 180;
      const got = +(vane.match(/rotate\(([-\d.]+)/)?.[1] ?? NaN), vaneOk = !vane || Math.abs(((got - want) % 360 + 540) % 360 - 180) < 2;
      return { span: (W.hi - W.lo) * 180 / Math.PI, notes: W.notes, badAI: W.badAI, vaneOk, vane: !!vane };
    });
    if (flag) {
      ok(r.span > 40, `windshift=1: wind span over 10 min ${r.span.toFixed(0)}°`);
      ok(r.notes.length >= 1, `shifts announced: ${r.notes.length} (${r.notes[0] || ''})`);
      ok(r.vaneOk, `compass vane follows the wind${r.vane ? '' : ' (vane not found, skipped)'}`);
      ok(r.badAI === 0, 'ships stay finite');
    } else ok(r.span < 0.01, `automation without the flag: wind holds (${r.span.toFixed(3)}°)`);
    ok(errors.length === 0, 'zero console errors ' + errors.slice(0, 3).join(' | '));
    await page.close();
  }
  await browser.close();
}
process.exit(fail ? 1 : 0);
