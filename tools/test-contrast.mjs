// Automatic contrast check of the interface (UI audit 19/12/2026, lot F).
// For each scene (day, night, squall/fog, combat with the B prompt, port, chart M, journal J, title menu) every visible
// text of the interface is measured against its REAL background: a first capture gives the styles and boxes, a second
// one with every text made transparent gives the pixels under each box (sea, sky, parchment, plate). The WCAG ratio is
// taken against the 10th / 50th / 90th percentiles of the background luminance under the box and the worst of the three
// is kept. Threshold 4.5:1, or 3:1 for large text (>= 24 px, or >= 18.66 px bold), minus a small tolerance for the
// software rendering (TOL). The test also fails on any text under 12 px. Zero console errors.
// Port scenes (port lot, 19/12/2026): every location of the port screen by day and by night at 1366x768, a haven, a
// hostile port (the guard), the squadron at the shipyard, hover states, the fishing village sheet and the infiltration
// offer. They also check (in their scope): text under 13 px, an inactive state drawn by transparency (opacity < 1 on a
// text container, or a text colour with alpha), the keyboard focus ring of every button (visible, 3:1 against its
// surroundings) and the edge of every boxed button (3:1 between its box and what surrounds it, WCAG 1.4.11).
// Usage: node tools/test-contrast.mjs [--only day,port] [--group port] [--part 2/3] [--shots dir] [--prefix ui-A-] [--soft] [--report]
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
// port lot: scope = the layers whose buttons get the focus / edge / transparency checks
const PSCOPE = '.port-layer.show, .village-layer.show, .sn-screen.on';
const port = (id, q, extra = {}) => ({ id, q, vp: [1366, 768], minPx: 13, scope: PSCOPE, group: 'port', ev: [], ...extra });
for (const [tod, tn] of [[11, 'day'], [23, 'night']])
  for (const tab of ['harbour', 'market', 'tavern', 'shipyard', 'governor', 'bank']) STATES.push(port(`port-${tab}-${tn}`, `shot=port&tab=${tab}&tod=${tod}`));
STATES.push(
  port('port-shipyard-fleet', 'shot=port&tab=shipyard&tod=15&fleet=4'),
  port('port-haven', 'shot=port&port=tortuga&tab=governor&tod=20'),
  port('port-haven-tavern', 'shot=port&port=tortuga&tab=tavern&tod=9'),
  // a hostile port: the guard at the governor's door
  port('port-hostile', 'shot=port&tab=governor&tod=13', { ev: [`(() => { const g = window.__game, st = g.state; st.letters = {}; st.reputation.spanish = -90; st.reputation.english = -90; g.ports.screen.render(); })()`] }),
  // hover states (market row and price button, a parchment button, a location link)
  port('port-market-hover', 'shot=port&tab=market&tod=11', { hover: '.pcol-body .pb.sell:not(:disabled)' }),
  port('port-shipyard-hover', 'shot=port&tab=shipyard&tod=23', { hover: '.pcol-body .btn:not(:disabled)' }),
  port('port-harbour-hover', 'shot=port&tab=harbour&tod=11', { hover: '.bigmenu .bm' }),
  port('village', 'shot=village&view=ponton&tod=11'),
  port('village-night', 'shot=village&view=ponton&tod=22'),
  port('sneak-offer', 'shot=hud&tod=19', { ev: [`(() => { const g = window.__game, p = g.islands.getPort('havana'); g.sneak.offerPort(p, 'harbour'); })()`] }),
);
const only = args.only ? args.only.split(',') : null;
const group = args.group || null;
if (args.part) { const [k, n] = args.part.split('/').map(Number), l = STATES.filter((_, i) => i % n === k - 1); STATES.length = 0; STATES.push(...l); }   // a third of the scenes, for test-all.mjs

const browser = await chromium.launch(launchOpts());
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const decoder = await browser.newPage();
const errors = [], rows = [], ctlBad = [];

for (const s of STATES) for (let attempt = 0; attempt < 2; attempt++) try {
  if (only && !only.includes(s.id)) continue;
  if (group && s.group !== group) continue;
  const [VW, VH] = s.vp || [W, H];
  const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 }); page.setDefaultTimeout(180000);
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
  if (s.hover) { const h = page.locator(s.hover).first(); if (await h.count()) { await h.hover({ force: true }); await page.waitForTimeout(150); } else errors.push(`[${s.id}] hover target missing ${s.hover}`); }
  if (s.scope && !(await page.evaluate(sc => !!document.querySelector(sc), s.scope))) errors.push(`[${s.id}] scope missing (${s.scope})`);
  if (OUT) await page.screenshot({ path: `${OUT}/${PREFIX}${s.id}.png` });
  // port lot: transparency used as a state, focus rings and button edges (geometry now, colours after the background pass)
  const ctl = !s.scope ? { opq: [], btn: [] } : await page.evaluate(async (scope) => {
    const roots = [...document.querySelectorAll(scope)];
    const inScope = e => roots.some(r => r.contains(e));
    const path = el => { const p = []; for (let e = el; e && e.id !== 'ui' && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')); return p.join(' > '); };
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden'; };
    const opq = [];
    for (const r of roots) for (const e of [r, ...r.querySelectorAll('*')]) {
      if (!vis(e) || !e.textContent.trim() || e.closest('svg')) continue;
      const c = getComputedStyle(e);
      if (+c.opacity < 0.99 && !e.getAnimations().length) opq.push({ path: path(e), why: `opacity ${(+c.opacity).toFixed(2)}`, text: e.textContent.trim().slice(0, 30) });
      else if (/opacity\(|grayscale\(/.test(c.filter)) opq.push({ path: path(e), why: `filter ${c.filter}`, text: e.textContent.trim().slice(0, 30) });
      const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const a = (c.color.match(/[\d.]+/g) || []).map(Number);
      if (own && a.length > 3 && a[3] > 0.05 && a[3] < 0.9) opq.push({ path: path(e), why: `text colour alpha ${a[3]}`, text: e.textContent.trim().slice(0, 30) });
    }
    // buttons: one of each kind (class signature), focus ring after a keyboard interaction, boxed edge
    const seen = new Set(), btn = [];
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    for (const b of document.querySelectorAll('button, [role=button], a[href], [tabindex="0"]')) {
      if (!inScope(b) || !vis(b)) continue;
      const sig = b.tagName + '.' + [...b.classList].filter(c => !/^(sel|on|off|have|cur)$/.test(c)).sort().join('.') + (b.disabled ? ':dis' : '');
      if (seen.has(sig)) continue; seen.add(sig);
      const r = b.getBoundingClientRect(), c0 = getComputedStyle(b);
      const before = { o: c0.outlineStyle + c0.outlineWidth + c0.outlineColor, sh: c0.boxShadow, bg: c0.backgroundColor + c0.backgroundImage, bc: c0.borderColor };
      const bw = parseFloat(c0.borderTopWidth) || 0, ba = (c0.borderTopColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
      const boxed = (bw >= 1 && (ba.length < 4 || ba[3] > 0.3) && c0.borderTopStyle !== 'none') || c0.backgroundImage !== 'none' || ((c0.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number)[3] ?? 1) > 0.15 || c0.boxShadow !== 'none';
      let focus = null;
      if (!b.disabled) {
        b.focus({ preventScroll: true, focusVisible: true });
        await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
        const c = getComputedStyle(b), fv = b.matches(':focus-visible');
        const ow = c.outlineStyle !== 'none' ? parseFloat(c.outlineWidth) || 0 : 0;
        focus = { fv, ow, oc: c.outlineColor, off: parseFloat(c.outlineOffset) || 0,
          changed: (c.outlineStyle + c.outlineWidth + c.outlineColor) !== before.o || c.boxShadow !== before.sh || (c.backgroundColor + c.backgroundImage) !== before.bg || c.borderColor !== before.bc };
        b.blur();
      }
      btn.push({ path: path(b), text: b.textContent.trim().slice(0, 30), x: r.left, y: r.top, w: r.width, h: r.height, boxed, bc: bw >= 1 && c0.borderTopStyle !== 'none' ? c0.borderTopColor : null, bw, focus, dis: !!b.disabled });
    }
    return { opq, btn };
  }, s.scope);
  const els = await page.evaluate((scope) => {
    const out = [], roots = scope ? [...document.querySelectorAll(scope)] : null;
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
      if (roots && !roots.some(r => r.contains(el))) continue;
  // port scenes: only their own layers (the sea HUD has its own scenes)
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden') continue;
      // scrolled out of its list (under a panel's footer): not visible, not measured
      { let hid = false; const cy0 = (r.top + r.bottom) / 2; for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const ac = getComputedStyle(a); if (/(auto|scroll|hidden)/.test(ac.overflowY)) { const ar = a.getBoundingClientRect(); if (r.top < ar.top - 1 || r.bottom > ar.bottom + 1 || cy0 < ar.top) { hid = true; break; } } } if (hid) continue; }       let op = 1, clip = false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); op *= +c.opacity; if (c.display === 'none') op = 0; if ((c.backgroundClip || c.webkitBackgroundClip) === 'text' && e === el) clip = true; }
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
      // painted children (an icon, a swatch, a key cap) are not the background of this element's own text
      const holes = svg ? [] : [...el.children].map(k => { const kr = k.getBoundingClientRect(), kc = getComputedStyle(k);
        const ka = (kc.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
        const paints = k.tagName === 'svg' || k.tagName === 'IMG' || k.tagName === 'CANVAS' || kc.backgroundImage !== 'none' || (ka.length > 3 ? ka[3] > 0.2 : true) || kc.boxShadow !== 'none';
        return paints && kr.width > 1 ? { x: kr.left - 1, y: kr.top - 1, w: kr.width + 2, h: kr.height + 2 } : null; }).filter(Boolean);
      out.push({ text: own.slice(0, 50), path: path(el), ...bx, holes, color, fs, fw: cs.fontWeight, op: op * fop, clip });
    }
    for (const [e, v] of saved) e.style.pointerEvents = v;
    return out;
  }, s.scope || null);
  await page.addStyleTag({ content: '* { color: transparent !important; text-shadow: none !important; -webkit-text-stroke: 0 !important; caret-color: transparent !important; } svg text, svg tspan { fill: transparent !important; stroke: transparent !important; }' });
  await page.waitForTimeout(150);
  const bg = (await page.screenshot()).toString('base64');
  await page.close();
  const res = await decoder.evaluate(async ({ bg, els, btn }) => {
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
      const inHole = (xx, yy) => (e.holes || []).some(h => xx >= h.x && xx <= h.x + h.w && yy >= h.y && yy <= h.y + h.h);
      for (let xx = x0; xx < x1; xx += sx) for (let yy = y0; yy < y1; yy += sy) { if (inHole(xx, yy)) continue; const i = (yy * c.width + xx) * 4; px.push([L(d[i], d[i + 1], d[i + 2]), d[i], d[i + 1], d[i + 2]]); }
      if (px.length < 4) return null;
      px.sort((a, b) => a[0] - b[0]);
      const q = [0.1, 0.5, 0.9].map(p => { const b = px[Math.min(px.length - 1, (p * px.length) | 0)]; const f = [0, 1, 2].map(k => m[k] * fa + b[k + 1] * (1 - fa)); return cr(L(...f), b[0]); });
      return { ...e, med: q[1], worst: Math.min(...q) };
    }).filter(Boolean).concat([{ btnRes: btn.map(b => {
      // median colour of a ring of pixels at distance d outside the box (inside when d < 0)
      const ring = d => { const px = []; const x0 = b.x - d, y0 = b.y - d, x1 = b.x + b.w + d, y1 = b.y + b.h + d;
        // a point that falls on a neighbouring button is not the surroundings (a ring 4 px from the next price button)
        const other = (x, y) => btn.some(n => n !== b && x >= n.x - 1 && x <= n.x + n.w + 1 && y >= n.y - 1 && y <= n.y + n.h + 1 && !(n.x <= b.x && n.y <= b.y && n.x + n.w >= b.x + b.w && n.y + n.h >= b.y + b.h));
        const add = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= c.width || y >= c.height || (d > 0 && other(x, y))) return; const i = (y * c.width + x) * 4; px.push([L(d_[i], d_[i + 1], d_[i + 2]), d_[i], d_[i + 1], d_[i + 2]]); };
        for (let t = 0; t <= 1; t += 1 / 40) { add(x0 + (x1 - x0) * t, y0); add(x0 + (x1 - x0) * t, y1); add(x0, y0 + (y1 - y0) * t); add(x1, y0 + (y1 - y0) * t); }
        px.sort((a, b) => a[0] - b[0]); return px.length ? px : null; };
      const d_ = d;
      const out = ring(4), inn = ring(-3), rims = [ring(0), ring(-1)].filter(Boolean);
      const pct = (a, p) => a[Math.min(a.length - 1, (p * a.length) | 0)];
      const col = s => { const m = (s.match(/[\d.]+/g) || []).map(Number); return m; };
      const blendL = (m, bgpx) => { const a = m.length > 3 ? m[3] : 1; return L(...[0, 1, 2].map(k => m[k] * a + bgpx[k + 1] * (1 - a))); };
      let edge = null;
      if (out && inn && b.boxed) {
        // the box reads against its surroundings by its fill or by its border, whichever is stronger (median of each)
        const o = pct(out, 0.5), i = pct(inn, 0.5);
        edge = Math.max(cr(i[0], o[0]), ...rims.map(r => cr(pct(r, 0.5)[0], o[0])));
        if (b.bc && b.bw >= 1) edge = Math.max(edge, cr(blendL(col(b.bc), o), o[0]));
      }
      let ring_ = null;
      if (b.focus && b.focus.ow >= 1 && out) {
        const o2 = ring(b.focus.off + b.focus.ow + 2) || out; const lo = pct(o2, 0.1), hi = pct(o2, 0.9), mid = pct(o2, 0.5);
        const m = col(b.focus.oc);
        ring_ = Math.min(...[lo, mid, hi].map(p => cr(blendL(m, p), p[0])));
      }
      return { ...b, edge, ring: ring_ };
    }) }]);
  }, { bg, els, btn: ctl.btn });
  const btnRes = res.pop().btnRes;
  for (const b of btnRes) {
    if (b.boxed && b.edge !== null && b.edge < 3 - TOL && !b.dis && /(^|> )button[.\w-]*$/.test(b.path) && !/button\.(bm|ll)\b/.test(b.path)) ctlBad.push({ s: s.id, kind: 'EDGE', v: b.edge, path: b.path, text: b.text });
    if (b.focus) {
      if (!b.focus.changed || (!b.focus.ow && !b.focus.changed)) ctlBad.push({ s: s.id, kind: 'FOCUS', v: 0, path: b.path, text: b.text + ' (no visible focus)' });
      else if (b.focus.ow >= 1 && b.ring !== null && b.ring < 3 - TOL) ctlBad.push({ s: s.id, kind: 'FOCUS', v: b.ring, path: b.path, text: b.text + ' (ring contrast)' });
      else if (!b.focus.ow) ctlBad.push({ s: s.id, kind: 'FOCUS', v: 0, path: b.path, text: b.text + ' (no outline, only a subtle change)' });
    }
  }
  for (const o of ctl.opq) ctlBad.push({ s: s.id, kind: 'OPACITY', v: 0, path: o.path, text: `${o.text} — ${o.why}` });
  for (const r of res) {
    if (r.clip || /rgba\([^)]*,\s*0\)$/.test(r.color)) continue; // gradient-filled text (transparent colour)
    const big = r.fs >= 24 || (r.fs >= 18.66 && +r.fw >= 700);
    rows.push({ s: s.id, ...r, thr: big ? 3 : 4.5, minPx: s.minPx || MIN_PX });
  }
  log(s.id, els.length, 'boxes', res.length, 'texts');
  break;
} catch (x) {   // a crashed renderer (software WebGL under memory pressure): one more try, then it counts as an error
  if (attempt) errors.push(`[${s.id}] ${x.message.split('\n')[0]}`); else log('retry', s.id, x.message.split('\n')[0]);
}
await browser.close();

const allowed = r => ALLOW.find(a => a.re.test(r.path) && (!a.scene || a.scene === r.s));
const bad = rows.filter(r => r.worst < r.thr - TOL && !allowed(r));
const small = rows.filter(r => r.fs < r.minPx - 0.25 && !allowed(r));
const uniq = list => { const seen = new Set(); return list.filter(r => { const k = r.path + '|' + r.s.slice(0, 3); if (seen.has(k)) return false; seen.add(k); return true; }); };
const ub = uniq(bad.sort((a, b) => a.worst - b.worst)), us = uniq(small);
const uc = (() => { const seen = new Set(); return ctlBad.filter(r => { const k = r.kind + r.path + '|' + r.s.slice(0, 6); if (seen.has(k)) return false; seen.add(k); return true; }); })();
console.log(`\n${rows.length} texts measured, ${ub.length} distinct cases under the contrast threshold, ${us.length} under the size floor (12 px, 13 px in the port scenes), ${uc.length} control cases (focus / edge / transparency: ${['FOCUS', 'EDGE', 'OPACITY'].map(k => k + ' ' + uc.filter(r => r.kind === k).length).join(', ')})`);
for (const r of ub) console.log(`  CONTRAST ${r.s.padEnd(12)} ${r.worst.toFixed(2).padStart(5)} (med ${r.med.toFixed(2)}) need ${r.thr}  ${r.fs.toFixed(1)}px  ${r.path.slice(-70)} | ${r.text.slice(0, 30)}`);
for (const r of uc) console.log(`  ${r.kind.padEnd(8)} ${r.s.padEnd(12)} ${r.v ? r.v.toFixed(2).padStart(5) : '    -'}  ${r.path.slice(-70)} | ${r.text.slice(0, 50)}`);
for (const r of us) console.log(`  SIZE     ${r.s.padEnd(12)} ${r.fs.toFixed(1)}px  ${r.path.slice(-70)} | ${r.text.slice(0, 30)}`);
for (const e of errors.slice(0, 10)) console.log('  ERROR', e);
const ok = !ub.length && !us.length && !uc.length && !errors.length;
console.log(ok ? 'PASS contrast' : 'FAIL contrast');
process.exit(args.report || ok ? 0 : 1);
