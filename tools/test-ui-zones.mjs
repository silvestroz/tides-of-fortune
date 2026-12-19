// Scripted test of the reserved screen zones (UI lot C, hud.css / topBand.js) and of the message queue (lot B,
// messages.js when present). At each window size the HUD is filled to the worst case — goal line, two toasts, the
// three prompts B, F and V on the rail, then in turn a banner, a medium ribbon, a small medallion and the shoal alert
// in the top band — and every pair of zones is checked for overlap (resource band, ledger, toasts, goal line, band
// occupant, prompts, chart, target card, helm bar, compass, status pill, key help, mission brief). Also: the rail keeps
// the order B > F > V on two lines at most and sits under the band's occupant; the shoal alert holds the banner.
// Usage: node tools/test-ui-zones.mjs [--sizes 1280x720,1366x768,1920x1080,1100x760] [--shots dir] [--prefix ui-C-zones-]
// Exit code 1 on any failure or console error.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const SHOTS = arg('--shots'), PREFIX = arg('--prefix') || 'ui-C-zones-';
const SIZES = (arg('--sizes') || '1280x720,1366x768,1920x1080,1100x760').split(',').map(s => s.split('x').map(Number));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch(launchOpts());
const results = [], errors = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };

for (const [W, H] of SIZES) {
  const tag = `${W}x${H}`;
  console.log(`\n=== ${tag} ===`);
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error') errors.push(`[console ${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[pageerror ${tag}] ${e.message}`));
  const ev = (fn, a) => page.evaluate(fn, a);
  await page.goto(`${BASE}?quality=low&dynres=0&portraits=0&celebrate=1`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
  await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m._go('captain'); m._start(); });
  await page.waitForTimeout(1500);
  await ev(() => {
    const g = window.__game;
    g.hud.hints._proAct('skip');
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
    g.rewards.allowed = false;
  });
  const step = (secs = 0.05) => ev(s => { const g = window.__game; g.step(0); g.hud.update(s); g.hud.celebrations.advance(s); g.input.endFrame(); }, secs);
  const run = async secs => { for (let t = 0; t < secs; t += 0.25) await step(0.25); };
  // the worst case for the top of the screen: goal line, two toasts, B (Santa Lucía, ready) + F (long port name, a
  // mission) + V; the prompts are forced on after each HUD update (no ship nor port nearby in this scene)
  const force = () => ev(() => {
    const h = window.__game.hud, g = window.__game;
    const gl = document.querySelector('#hud .goal-line'); if (gl) { gl.classList.remove('off'); if (!gl.textContent.trim()) gl.innerHTML = '<span class="gl-lbl">Goal</span> <span class="gl-txt">Sail to the port of Santo Domingo</span>'; }
    const b = h.$.bprompt; b.className = 'prompt board ready tof-parch'; h.$.bname.textContent = 'Santa Lucía'; h.$.bdist.textContent = 'ready';
    const f = h.$.prompt; f.className = 'prompt tof-parch'; h.$.pname.textContent = 'Santo Domingo'; h.$.pdist.textContent = '212 m'; h.$.pmis.textContent = '· hand over the dispatches';
    const v = g.landBattle?.prompt; if (v) { v.classList.remove('off'); v.innerHTML = '<span class="key">V</span><span>Attack <b>Santo Domingo</b></span>'; }
    h._promptSig = null; h._fitPrompts(); h.band.layout();
  });
  const measure = () => ev(() => {
    const vis = e => { if (!e) return false; const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.1) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
    const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    const z = [];
    const add = (n, sel, root = '#hud ') => { for (const e of document.querySelectorAll(root + sel)) if (vis(e)) z.push([n, R(e)]); };
    add('resource band', '.res-band'); add('ledger', '.ledger-strip'); add('toast', '.toasts .toast:not(.out)'); add('goal line', '.goal-line:not(.off)');
    add('banner', '.banner.on .b-inner'); add('shoal alert', '.shoal-alert:not(.off)'); add('prompt', '.prompt-rail > .prompt:not(.off)');
    add('chart', '.chart'); add('target card', '.target:not(.off)'); add('helm bar', '.helm .bar'); add('compass', '.helm .compass-wrap');
    add('status pill', '.helm .tacline:not([hidden])'); add('key help', '.hint'); add('mission brief', '.mission-brief');
    add('celebration', '.cel-layer > .cel:not(.held)', '');
    const hits = [];
    for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) {
      const [na, a] = z[i], [nb, b] = z[j];
      if (na === nb && na === 'prompt') { if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) hits.push(`${na}/${nb}`); continue; }
      if ((na === 'compass' && nb === 'helm bar') || (na === 'helm bar' && nb === 'compass')) continue;   // the compass sits in the bar
      if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) hits.push(`${na} × ${nb} [${[b.l, b.t, b.r, b.b].map(Math.round)}]`);
    }
    const pr = [...document.querySelectorAll('#hud .prompt-rail > .prompt:not(.off)')].filter(vis).map(e => ({ k: e.querySelector('.key')?.textContent, ...R(e) }));
    const occ = z.find(([n]) => n === 'banner' || n === 'celebration' || n === 'shoal alert');
    const row = p => Math.round((p.t + p.b) / 2 / 12);
    const lines = new Set(pr.map(row)).size;
    const order = pr.slice().sort((a, b) => row(a) - row(b) || a.l - b.l).map(p => p.k).join('');
    const fs = [...document.querySelectorAll('svg.compass text')].filter(t => !t.closest('[visibility=hidden]')).map(t => parseFloat(getComputedStyle(t).fontSize) * Math.hypot(t.getScreenCTM().a, t.getScreenCTM().b));
    return { hits, order, lines, railTop: pr.length ? Math.min(...pr.map(p => p.t)) : null, occ: occ ? { n: occ[0], b: occ[1].b } : null, minCompassPx: Math.min(...fs), n: z.length,
      bannerHeld: !!document.querySelector('#hud .banner.held'), H: innerHeight };
  });
  const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${PREFIX}${tag}-${name}.png` }); };
  await ev(() => { const t = window.__game.hud.toasts; t.push('Three shots from the Santa Lucía hit our hull!', 'bad'); t.push('A fair breeze from the south-east', 'info'); });
  await step(0.05);
  for (const [name, setup] of [
    ['banner', () => ev(() => window.__game.hud.toasts.push('War! Spain declares war on England', 'major', { tone: 'bad' }))],
    ['ribbon', () => ev(() => { const t = window.__game.hud.toasts; t._bT = 0; t.update(); window.__game.hud.celebrate('medium', { eyebrow: 'A prize', title: 'Prize taken!', icon: 'combat', gold: 1200 }); })],
    ['small', () => ev(() => { const c = window.__game.hud.celebrations; c.current && (c.current.age = c.current.life); c.advance(0.1); c.discovery({ title: 'A wreck sighted', sub: 'Off Isla de Pinos' }); })],
    ['shoal', () => ev(() => { const h = window.__game.hud, c = h.celebrations; c.current && (c.current.age = c.current.life); c.advance(0.1); h.toasts.push('Peace signed: England and Spain lay down arms', 'major'); h.band._gapT = 0; h.toasts.update(); h.band.alert(h.shoal.el); h.shoal.el.className = 'shoal-alert tof-parch danger'; h.shoal.txt.textContent = '1.2 m under the keel · draught 3.4 m'; })],
  ]) {
    await setup();
    for (let i = 0; i < 4; i++) { await step(0.3); await force(); }
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await ev(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch {} }); });
    const m = await measure();
    check(`${tag} ${name}: no zone overlaps another`, !m.hits.length, m.hits.join('; ') || `${m.n} zones`);
    check(`${tag} ${name}: prompt rail B > F > V on ${W >= 1280 ? 'two' : 'three'} lines at most`, m.order === 'BFV' && m.lines <= (W >= 1280 ? 2 : 3), `${m.order}, ${m.lines} lines`);
    check(`${tag} ${name}: rail under the band's occupant`, !m.occ || m.railTop >= m.occ.b - 1, m.occ ? `${m.occ.n} bottom ${Math.round(m.occ.b)}, rail ${Math.round(m.railTop)}` : 'band free');
    if (name === 'shoal') check(`${tag} shoal: the banner is held under the alert`, m.bannerHeld, JSON.stringify(await ev(() => { const h = window.__game.hud; return { bOn: h.toasts._bOn, bq: h.toasts.bq.length, owner: h.band.owner, cel: h.celebrations.headT, cur: h.celebrations.current?.title, cls: h.toasts.banner.className }; })));
    if (name === 'banner') check(`${tag} compass labels ≥ 12 px`, m.minCompassPx >= 11.9, `${m.minCompassPx.toFixed(1)} px`);
    await shot(name);
  }
  await page.close();
}
await browser.close();
const fails = results.filter(r => !r.ok);
if (errors.length) console.log('\nConsole errors:\n' + errors.join('\n'));
console.log(`\n${results.length - fails.length}/${results.length} PASS${errors.length ? `, ${errors.length} console errors` : ''}`);
process.exit(fails.length || errors.length ? 1 : 0);
