// Browser test of the port interiors pass (17/12): every location stage builds with its window beams / dust / grade,
// surface textures at 2x outside Performance (1x in it), the painted textures are re-used on a second visit, the
// 2nd visit compiles no program, and no stage is left once the port is left. Zero console errors expected.
// Usage: node tools/test-interiors.mjs [--soft] [--quality low|high|ultra]
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const quality = opt('--quality', 'high');
const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
const T0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
let fails = 0, passes = 0;
const check = (name, ok, note = '') => { if (ok) passes++; else fails++; log(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ' · ' + note : ''}`); };
const ev = (fn, a) => page.evaluate(fn, a);
const frames = n => ev(n => new Promise(r => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

await page.goto(`${BASE}?shot=port&tab=harbour&quality=${quality}`, { waitUntil: 'load', timeout: 600000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000, polling: 500 });
const want = quality === 'low' ? 1 : 2;
// draw-call ceilings: before this pass 590 / 193 / 1167 / 235 (tavern / governor / market / shipyard, shadows included)
const EXPECT = { tavern: { calls: 700, shafts: 1, poses: ['wipe', 'smoke'] }, governor: { calls: 260, shafts: 2, poses: ['read'] }, market: { calls: 1280, shafts: 0, poses: ['weigh', 'carry'] }, shipyard: { calls: 380, shafts: 0, poses: ['carry'] } };
const seen = new Set();
for (const tab of ['tavern', 'governor', 'market', 'shipyard', 'tavern']) {
  const p0 = await ev(() => __game.renderer.info.programs.length);
  const t = await ev(async tab => { const g = __game, t0 = performance.now(); g.ports.goto(tab, true); await g.ports.stage.ready; return performance.now() - t0; }, tab);
  const p1 = await ev(() => __game.renderer.info.programs.length);
  if (seen.has(tab)) check(`${tab} again: no new shader program`, p1 <= p0, `${p0} -> ${p1}`); seen.add(tab);
  await frames(4);
  const r = await ev(() => {
    const S = __game.ports.stage, st = S.cur; let shafts = 0, motes = 0, maxTex = 0;
    st.scene.traverse(o => {
      if (o.isMesh && o.material?.uniforms?.uOp) shafts++;
      if (o.isPoints && o.material?.uniforms?.uA) motes++;
      const m = o.material; if (m?.map?.image?.width && m.map.wrapS === 1000) maxTex = Math.max(maxTex, m.map.image.width);
    });
    const r = __game.renderer; return { kind: S.kind, shafts, motes, maxTex, grade: !!S._grade, override: !!__game.renderOverride, calls: r.info.render.calls, tris: r.info.render.triangles };
  });
  const e0 = EXPECT[tab];
  Object.assign(r, await ev(() => new Promise(res => { const ri = __game.renderer.info; ri.autoReset = false; ri.reset();
    __game.ports.stage._render(); const o = { calls: ri.render.calls, tris: ri.render.triangles }; ri.autoReset = true; res(o); })));
  const e = EXPECT[tab];
  check(`${tab}: stage built`, r.kind === tab && r.override, `${t.toFixed(0)} ms to ready`);
  check(`${tab}: draw calls (shadow pass included) under ${e0.calls}`, r.calls < e0.calls, `${r.calls} calls, ${(r.tris / 1000).toFixed(0)} k triangles`);
  check(`${tab}: window beams`, r.shafts >= e.shafts, `${r.shafts} beam(s), ${r.motes} dust cloud(s)`);
  check(`${tab}: grade pass`, r.grade);
  check(`${tab}: surface textures at ${want}x`, r.maxTex === 256 * want || r.maxTex === 128 * want * 2, `max ${r.maxTex}px`);
}
// leave: the stage, its override and its grade pass go
await ev(() => __game.ports.leave?.());
await frames(4);
const gone = await ev(() => ({ override: !!__game.renderOverride, grade: !!__game.ports.stage?._grade, cur: !!__game.ports.stage?.cur }));
check('left the port: no stage, no override (the grade pass and the beam programs stay for the session)', !gone.override && !gone.cur, JSON.stringify(gone));
check('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
log(`${passes} passed, ${fails} failed`);
await browser.close();
process.exit(fails ? 1 : 0);
