// Automatic contrast check of the interface (UI audit 19/12/2026, lot F).
// For each scene (day, night, squall/fog, combat with the B prompt, port, chart M, journal J, title menu) every visible
// text of the interface is measured against its REAL background: a first capture gives the styles and boxes, a second
// one with every text made transparent gives the pixels under each box (sea, sky, parchment, plate). The WCAG ratio is
// taken against the 10th / 50th / 90th percentiles of the background luminance under the box and the worst of the three
// is kept. Threshold 4.5:1, or 3:1 for large text (>= 24 px, or >= 18.66 px bold), minus a small tolerance for the
// software rendering (TOL). The test also fails on any text under 12 px. Zero console errors.
// Usage: node tools/test-contrast.mjs [--only day,port] [--shots dir] [--prefix ui-A-] [--soft] [--report]
//   --report : print every failure but always exit 0 (used to count the cases before a change)
// Dev server: TOF_URL (see tools/_env.mjs). Background decoding is done in a blank page (canvas), no Python needed.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
  return a;
}, []));
const OUT = args.shots || null, PREFIX = args.prefix || 'contrast-';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const W = 1600, H = 900, TOL = 0.12, MIN_PX = 12;

// Wanted exceptions (selector path regex, optional scene, reason). Keep this list short and commented.
const ALLOW = [
  // the port and title wordmarks are painted with a gradient fill (background-clip: text): measured colour is meaningless
  { re: /\.port-title|\.title-word|h1\.logo/, why: 'gradient wordmark (background-clip: text), checked by eye' },
  // (the helm compass left this list in lot C: it grew to 128 px at least, its labels are 12 px or more)
];

const pushMsgs = `(() => { const t = window.__game.hud.toasts;
  t.push('Shots fired from the Santa Lucía: 3 hits on our hull', 'bad');
  t.push('A fair breeze from the south-east', 'info', {topic:'wind'});
  t.push('Sold 18 sugar for 540 gold', 'good');
  t.push('War! Spain declares war on England', 'major', {tone:'bad'});
})()`;
const showHint = `(() => { const h = window.__game.hud; try { h.hints.trigger?.('sail'); h.hints.trigger?.('fire'); } catch(e){} })()`;
const STATES = [
  { id: 'day', q: 'shot=hud&tod=11', ev: [pushMsgs, showHint] },
  { id: 'night', q: 'shot=hud&tod=23.5', ev: [pushMsgs, showHint] },
  { id: 'combat-board', q: 'shot=combat', ev: [pushMsgs, `(() => { const b = document.querySelector('.prompt.board'); if (!b) return; b.classList.remove('off'); const n=b.querySelector('.bname'); if(n) n.textContent='Santa Lucía'; const d=b.querySelector('.bdist'); if(d) d.textContent='38 m'; })()`] },
  { id: 'storm', q: 'shot=weather&tod=16', play: 3, ev: [`(() => { const g = window.__game, st = g.weatherZones?.zones.find(z => z.kind==='storm'); if (!st) return; if (g.player.position) { g.player.position.x = st.x; g.player.position.z = st.z; } if (g.player.x!==undefined){g.player.x=st.x; g.player.z=st.z;} })()`, pushMsgs] },
  { id: 'port', q: 'shot=port', ev: [] },
  { id: 'map', q: 'shot=hud&tod=11', keys: ['m'], ev: [] },
  { id: 'journal', q: 'shot=hud&tod=11', ev: [pushMsgs], keys: ['j'] },
  { id: 'menu', q: 'shot=hud&menu=1', ev: [] },
  // level-4 sheets (UI lot D: the reward panel's frame for the great events, defeats included)
  { id: 'shipwreck', q: 'shot=sailing', play: 2.5, ev: [`(() => { const g = window.__game, p = g.player; g.state.fleet = []; p.hull = 0; p.sinking = true; g.boarding._shipwreckScreen(p); })()`] },
  { id: 'prison', q: 'shot=sailing', play: 2.5, ev: [`(() => { const g = window.__game; g.boarding._captivityScreen(g.player, { faction: 'spain', _captain: { name: 'Don Test' }, alive: false }, { cause: 'struck' }); })()`] },
  { id: 'mutiny', q: 'shot=sailing', play: 2.5, ev: [`(() => window.__game.career.mutinyUI.open())()`] },
  { id: 'mutiny-outcome', q: 'shot=sailing', play: 2.5, ev: [`(() => { const m = window.__game.career.mutinyUI; m.open(); m._act('yield'); })()`] },
];
const only = args.only ? args.only.split(',') : null;

const browser = await chromium.launch(launchOpts());
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const decoder = await browser.newPage();
const errors = [], rows = [];

for (const s of STATES) {
  if (only && !only.includes(s.id)) continue;
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${s.id}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${s.id}] ${e.message}`));
  await page.goto(BASE + '?' + s.q + (s.play ? '' : '&frozen=1'), { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 500 });
  for (const e of s.ev) { try { await page.evaluate(e); } catch (x) { errors.push(`[${s.id}] ev: ${x.message}`); } }
  await page.waitForTimeout(400);
  for (const k of s.keys || []) { await page.keyboard.press(k); await page.waitForTimeout(800); }
  await page.waitForTimeout((s.play || 1.2) * 1000);
  await page.evaluate(() => new Promise(r => { let i = 0; const f = () => (++i >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  await page.evaluate(() => window.__game?.renderer?.setAnimationLoop(null));
  // finish every animation / transition so that what is measured is the resting state
  await page.evaluate(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch { a.pause?.(); } });
    document.querySelectorAll('*').forEach(e => { e.style.transition = 'none'; }); });
  await page.waitForTimeout(100);
  if (OUT) await page.screenshot({ path: `${OUT}/${PREFIX}${s.id}.png` });
  const els = await page.evaluate(() => {
    const out = [];
    const path = el => { const p = []; for (let e = el; e && e.id !== 'ui' && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')); return p.join(' > '); };
    // hit-testing: only layers that actually paint (text, opaque fill, or a partial-screen image) may cover a text
    const saved = [];
    for (const e of document.querySelectorAll('#ui, #ui *, body > div, body > div *')) {
      const c = getComputedStyle(e), r = e.getBoundingClientRect();
      const a = (c.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
      const txt = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const full = r.width * r.height > innerWidth * innerHeight * 0.85;
      let eo = 1; for (let q = e; q && q.nodeType === 1; q = q.parentElement) eo *= +getComputedStyle(q).opacity;
      const paints = eo > 0.05 && c.visibility !== 'hidden' && (txt || (a.length > 3 ? a[3] >= 0.5 : a.length === 3) || (c.backgroundImage !== 'none' && !full) || e.tagName === 'IMG' || e.tagName === 'svg' || (e.tagName === 'CANVAS' && !!e.closest('#ui')));
      saved.push([e, e.style.pointerEvents]); e.style.setProperty('pointer-events', paints ? 'auto' : 'none', 'important');
    }
    for (const el of document.querySelectorAll('#ui *, body > div *')) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'text' && el.tagName.toLowerCase() !== 'tspan') continue;
      const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ');
      if (!own) continue;
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden') continue;
      let op = 1, clip = false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); op *= +c.opacity; if (c.display === 'none') op = 0; if ((c.backgroundClip || c.webkitBackgroundClip) === 'text' && e === el) clip = true; }
      if (op < 0.05) continue;
      // covered by another layer (e.g. HUD under the chart or a modal): skip
      const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      const sceneCanvas = hit && hit.tagName === 'CANVAS' && !hit.closest('#ui');
      if (hit && !(hit === el || el.contains(hit) || hit.contains(el)) && !sceneCanvas) {
        // tolerate siblings inside the same small component (e.g. a key cap next to its label)
        const common = el.parentElement?.contains(hit);
        if (!common) continue;
      }
      const svg = el.closest('svg');
      const color = svg ? (cs.fill && cs.fill !== 'none' ? cs.fill : cs.color) : cs.color;
      const fop = svg ? +(cs.fillOpacity || 1) : 1;
      let fs = parseFloat(cs.fontSize);
      // SVG text: rendered size from its box (Chrome's text box is about 1.2 x the font size)
      if (svg) { try { const bb = el.getBBox(), m = el.getScreenCTM(); fs = parseFloat(cs.fontSize) * Math.hypot(m.a, m.b); } catch { fs = Math.min(r.width, r.height) / 1.2; } }
      // sample the content box only (a key cap's bevel or a pill's rim is not the text's background)
      const px = k => parseFloat(cs[k]) || 0;
      const il = svg ? 0 : px('borderLeftWidth') + px('paddingLeft'), ir = svg ? 0 : px('borderRightWidth') + px('paddingRight');
      const it = svg ? 0 : px('borderTopWidth') + px('paddingTop'), ib = svg ? 0 : px('borderBottomWidth') + px('paddingBottom');
      // and its middle: the line box overflows the glyphs (line-height < 1 lets it reach a frame or a neighbour)
      const cw = Math.max(2, r.width - il - ir), ch = Math.max(2, r.height - it - ib);
      const bx = { x: r.left + il + cw * 0.04, y: r.top + it + ch * 0.18, w: Math.max(2, cw * 0.92), h: Math.max(2, ch * 0.64) };
      out.push({ text: own.slice(0, 50), path: path(el), ...bx, color, fs, fw: cs.fontWeight, op: op * fop, clip });
    }
    for (const [e, v] of saved) e.style.pointerEvents = v;
    return out;
  });
  await page.addStyleTag({ content: '* { color: transparent !important; text-shadow: none !important; -webkit-text-stroke: 0 !important; caret-color: transparent !important; } svg text, svg tspan { fill: transparent !important; stroke: transparent !important; }' });
  await page.waitForTimeout(150);
  const bg = (await page.screenshot()).toString('base64');
  await page.close();
  const res = await decoder.evaluate(async ({ bg, els }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + bg; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const cr = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return els.map(e => {
      const m = (e.color.match(/[\d.]+/g) || []).map(Number); if (m.length < 3) return null;
      const fa = (m.length > 3 ? m[3] : 1) * e.op;
      const x0 = Math.max(0, e.x | 0), y0 = Math.max(0, e.y | 0), x1 = Math.min(c.width, (e.x + e.w) | 0), y1 = Math.min(c.height, (e.y + e.h) | 0);
      if (x1 - x0 < 2 || y1 - y0 < 2) return null;
      const px = [];
      const sx = Math.max(1, ((x1 - x0) / 24) | 0), sy = Math.max(1, ((y1 - y0) / 8) | 0);
      for (let xx = x0; xx < x1; xx += sx) for (let yy = y0; yy < y1; yy += sy) { const i = (yy * c.width + xx) * 4; px.push([L(d[i], d[i + 1], d[i + 2]), d[i], d[i + 1], d[i + 2]]); }
      px.sort((a, b) => a[0] - b[0]);
      const q = [0.1, 0.5, 0.9].map(p => { const b = px[Math.min(px.length - 1, (p * px.length) | 0)]; const f = [0, 1, 2].map(k => m[k] * fa + b[k + 1] * (1 - fa)); return cr(L(...f), b[0]); });
      return { ...e, med: q[1], worst: Math.min(...q) };
    }).filter(Boolean);
  }, { bg, els });
  for (const r of res) {
    if (r.clip || /rgba\([^)]*,\s*0\)$/.test(r.color)) continue; // gradient-filled text (transparent colour)
    const big = r.fs >= 24 || (r.fs >= 18.66 && +r.fw >= 700);
    rows.push({ s: s.id, ...r, thr: big ? 3 : 4.5 });
  }
  log(s.id, els.length, 'boxes', res.length, 'texts');
}
await browser.close();

const allowed = r => ALLOW.find(a => a.re.test(r.path) && (!a.scene || a.scene === r.s));
const bad = rows.filter(r => r.worst < r.thr - TOL && !allowed(r));
const small = rows.filter(r => r.fs < MIN_PX - 0.25 && !allowed(r));
const uniq = list => { const seen = new Set(); return list.filter(r => { const k = r.path + '|' + r.s.slice(0, 3); if (seen.has(k)) return false; seen.add(k); return true; }); };
const ub = uniq(bad.sort((a, b) => a.worst - b.worst)), us = uniq(small);
console.log(`\n${rows.length} texts measured, ${ub.length} distinct cases under the contrast threshold, ${us.length} under ${MIN_PX}px`);
for (const r of ub) console.log(`  CONTRAST ${r.s.padEnd(12)} ${r.worst.toFixed(2).padStart(5)} (med ${r.med.toFixed(2)}) need ${r.thr}  ${r.fs.toFixed(1)}px  ${r.path.slice(-70)} | ${r.text.slice(0, 30)}`);
for (const r of us) console.log(`  SIZE     ${r.s.padEnd(12)} ${r.fs.toFixed(1)}px  ${r.path.slice(-70)} | ${r.text.slice(0, 30)}`);
for (const e of errors.slice(0, 10)) console.log('  ERROR', e);
const ok = !ub.length && !us.length && !errors.length;
console.log(ok ? 'PASS contrast' : 'FAIL contrast');
process.exit(args.report || ok ? 0 : 1);
