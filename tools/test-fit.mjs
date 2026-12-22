// Text fit check of the interface (UI lot "fit", 19/12/2026). test-contrast measures the contrast and test-ui-zones the
// overlap BETWEEN zones; this one looks INSIDE the components, for every visible text of the interface:
//   overflow  the text's ink leaves its box (the nearest ancestor that clips or paints a background: plate, pill, card)
//             or the window; scrollWidth/Height > client size on a clipping box (text cut, unwanted ellipsis)
//   collide   two neighbouring texts, or a text and an icon / gauge / key cap / SVG shape, overlap by more than 1 px
//   orphan    a short title or label (≤ 8 words) that wraps and leaves one word alone on its last line
//   svg       SVG texts (helm compass): the label's unit (text + its plate) against the other labels and every shape of
//             the same SVG (point sampling with isPointInFill / isPointInStroke: a ring, the needle, the heading plate
//             crossing the unit; a shape that covers the whole unit is a background and is ignored)
//   canvas    the chart (minimap.js) publishes the boxes of its labels and markers (minimap.fit): label × marker,
//             label × label, label out of the chart's disc
// Scenes: those of test-contrast (day, night, combat with the B prompt, squall, port, chart M, journal J, title menu)
// plus the reward panel and the top band occupied (banner + three prompts). Sizes: 1280×720, 1366×768, 1600×900,
// 1920×1080, 1100×760. Annotated captures (red boxes) in --shots (default <tmp>/tof-fit), fit-<scene>-<size>.png.
// Usage: node tools/test-fit.mjs [--only day,port] [--sizes 1600x900] [--shots dir] [--report]
//   --report : print every case but always exit 0 (count before a change)
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE, launchOpts } from './_env.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
  return a;
}, []));
const OUT = args.shots === '0' ? null : (args.shots || path.join(os.tmpdir(), 'tof-fit'));
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const SIZES = (args.sizes || '1280x720,1366x768,1600x900,1920x1080,1100x760').split(',').map(s => s.split('x').map(Number));

// Wanted exceptions (path regex, kind regex, reason). Keep this list short and commented.
const ALLOW = [
  // the 3D scene's ship plates and world labels are level 0 (nameplates.js keeps them off the zones), not components
  { re: /nameplate|\.np-|world-label/, kind: /./, why: 'scene labels (level 0), placed by nameplates.js' },
];

const pushMsgs = `(() => { const t = window.__game.hud.toasts;
  t.push('Shots fired from the Santa Lucía: 3 hits on our hull', 'bad', { level: 1 });
  t.push('A fair breeze from the south-east', 'info', {topic:'wind'});
  t.push('Sold 18 sugar for 540 gold', 'good');
  t.push('War! Spain declares war on England', 'major', {tone:'bad'});
})()`;
const showHint = `(() => { const h = window.__game.hud; try { h.hints.trigger?.('sail'); h.hints.trigger?.('fire'); } catch(e){} })()`;
const board = `(() => { const b = document.querySelector('.prompt.board'); if (!b) return; b.classList.remove('off'); const n=b.querySelector('.bname'); if(n) n.textContent='Santa Lucía'; const d=b.querySelector('.bdist'); if(d) d.textContent='38 m'; })()`;
const prompts = `(() => { const h = window.__game.hud, g = window.__game;
  const b = h.$.bprompt; b.className = 'prompt board ready tof-parch'; h.$.bname.textContent = 'Santa Lucía'; h.$.bdist.textContent = 'ready';
  const f = h.$.prompt; f.className = 'prompt tof-parch'; h.$.pname.textContent = 'Santo Domingo'; h.$.pdist.textContent = '212 m'; h.$.pmis.textContent = '· hand over the dispatches';
  const v = g.landBattle?.prompt; if (v) { v.classList.remove('off'); v.innerHTML = '<span class="key">V</span><span>Attack <b>Santo Domingo</b></span>'; }
  h._promptSig = null; h._fitPrompts?.(); h.band?.layout?.(); })()`;
const reward = `(async () => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m._go('captain'); m._start();
  await new Promise(r => setTimeout(r, 1200));
  g.hud.hints._proAct?.('skip'); g.hud.hints.allowed = false; g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
  const c = g.career, s = g.state, nat = s.nationality || 'english', port = g.islands.ports.find(p => p.faction === nat && !p.haven);
  let mm = null; for (let k = 0; k < 200 && !mm; k++) { s.date = { ...s.date, day: 1 + k % 28, month: 1 + Math.floor(k / 28) % 12 }; mm = c.offerMissions(port).find(x => x.kind === 'transport'); }
  c.accept(mm); const am = s.missions.find(x => x.id === mm.id); am.deadline = c._dateNum(s.date) + 2; c._complete(am);
  g.step(0); g.hud.update(1 / 60); g.rewards.flush();
  for (let i = 0; i < 100 && !g.rewards.panel?.isOpen; i++) await new Promise(r => setTimeout(r, 100));
  g.step(0); g.hud.update(1 / 60); await new Promise(r => setTimeout(r, 1800)); })()`;
const bandBusy = `(() => { const g = window.__game, h = g.hud; h.toasts.push('War! Spain declares war on England', 'major', { tone: 'bad' });
  for (let i = 0; i < 4; i++) { g.step?.(0); h.update(0.3); h.celebrations?.advance?.(0.3); } })()`;

const STATES = [
  { id: 'day', q: 'shot=hud&tod=11', ev: [pushMsgs, showHint] },
  { id: 'night', q: 'shot=hud&tod=23.5', ev: [pushMsgs, showHint] },
  { id: 'combat-board', q: 'shot=combat', ev: [pushMsgs, board] },
  { id: 'storm', q: 'shot=weather&tod=16', play: 3, ev: [`(() => { const g = window.__game, st = g.weatherZones?.zones.find(z => z.kind==='storm'); if (!st) return; if (g.player.position) { g.player.position.x = st.x; g.player.position.z = st.z; } })()`, pushMsgs] },
  { id: 'port', q: 'shot=port', ev: [] },
  { id: 'map', q: 'shot=hud&tod=11', keys: ['m'], ev: [] },
  { id: 'journal', q: 'shot=hud&tod=11', ev: [pushMsgs], keys: ['j'] },
  { id: 'menu', q: 'shot=hud&menu=1', ev: [] },
  { id: 'reward', q: 'quality=low&dynres=0&portraits=0', live: true, ev: [reward] },
  { id: 'band', q: 'shot=hud&tod=11', ev: [bandBusy, prompts] },
];
const only = args.only ? args.only.split(',') : null;

// ---------------------------------------------------------------- in-page analysis
function analyse() {
  const out = [], V = { w: innerWidth, h: innerHeight };
  const path = el => { const p = []; for (let e = el; e && e.id !== 'ui' && e !== document.body && p.length < 4; e = e.parentElement) p.unshift((e.tagName || '').toLowerCase() + (e.classList?.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')); return p.join(' > '); };
  const inter = (a, b) => { const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t); return w > 0 && h > 0 ? Math.min(w, h) : 0; };
  const R = r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  // ink box: the line box shrunk to the glyphs (ascender / descender space, side bearings)
  const ink = (r, fs) => { const v = Math.min(r.height * 0.2, fs * 0.22), h = Math.min(r.width * 0.04, fs * 0.08); return { l: r.left + h, r: r.right - h, t: r.top + v, b: r.bottom - v }; };
  const shown = el => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || +c.opacity < 0.05) return false; }
    const c = getComputedStyle(el); return c.visibility !== 'hidden';
  };
  const paintsBg = e => {
    const c = getComputedStyle(e), a = (c.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
    return (a.length > 3 ? a[3] >= 0.3 : a.length === 3) || (c.backgroundImage !== 'none' && !/^linear-gradient\(.*transparent/.test(c.backgroundImage)) || (c.borderStyle !== 'none' && parseFloat(c.borderWidth) > 0.5);
  };
  const clips = c => c.overflowX !== 'visible' || c.overflowY !== 'visible';
  const covered = (el, r) => {   // hidden under another layer (chart, modal): skip
    const cx = Math.min(V.w - 1, Math.max(0, (r.l + r.r) / 2)), cy = Math.min(V.h - 1, Math.max(0, (r.t + r.b) / 2));
    const hit = document.elementFromPoint(cx, cy); if (!hit) return false;
    if (hit === el || el.contains(hit) || hit.contains(el)) return false;
    if (hit.tagName === 'CANVAS' && !hit.closest('#ui')) return false;
    // a sibling in the same small component (icon next to its label) is a collision, not a cover
    let anc = el.parentElement; for (let i = 0; i < 4 && anc; i++, anc = anc.parentElement) if (anc.contains(hit)) return false;
    return true;
  };
  const roots = [...document.querySelectorAll('#ui, body > div:not(#ui)')];
  const inRoots = e => roots.some(r => r.contains(e));
  // ---- HTML texts
  const texts = [];
  for (const el of document.querySelectorAll('#ui *, body > div:not(#ui) *')) {
    if (el.closest('svg') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    const nodes = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
    if (!nodes.length || !shown(el)) continue;
    const cs = getComputedStyle(el), fs = parseFloat(cs.fontSize);
    const rects = [];
    for (const n of nodes) { const rg = document.createRange(); rg.selectNodeContents(n); for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1) rects.push(r); }
    if (!rects.length) continue;
    const u = rects.reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }), { l: 1e9, t: 1e9, r: -1e9, b: -1e9 });
    if (u.r < 0 || u.b < 0 || u.l > V.w || u.t > V.h) continue;
    const txt = nodes.map(n => n.textContent.trim()).join(' ').replace(/\s+/g, ' ');
    if (covered(el, u)) continue;
    texts.push({ el, txt, fs, rects, inks: rects.map(r => ink(r, fs)), u, cs });
  }
  const add = (kind, t, box, info, other) => out.push({ kind, text: (t.txt || t.text || '').slice(0, 48), path: t.el ? path(t.el) : t.path, box, info, other });
  for (const t of texts) {
    const { el, cs } = t;
    // 1. window
    for (const k of t.inks) if (k.l < -1 || k.t < -1 || k.r > V.w + 1 || k.b > V.h + 1) { add('overflow', t, k, 'out of the window'); break; }
    // 2. clipped by its own box (scroll size larger than the client size on a box that does not scroll)
    const scrollable = /auto|scroll/.test(cs.overflowY) || /auto|scroll/.test(cs.overflowX);
    if (clips(cs) && !scrollable && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2))
      add(cs.textOverflow === 'ellipsis' ? 'ellipsis' : 'clipped', t, R(el.getBoundingClientRect()), `scroll ${el.scrollWidth}×${el.scrollHeight} > ${el.clientWidth}×${el.clientHeight}`);
    // 3. ink out of the nearest box that clips or paints (itself excluded when it is the text's own pill: then its padding box)
    let box = null;
    for (let e = el; e && e !== document.body && inRoots(e); e = e.parentElement) {
      const c = getComputedStyle(e);
      if (/auto|scroll/.test(c.overflowY) && e !== el) break;   // inside a scrolling list: the list scrolls, fine
      if (clips(c) || paintsBg(e)) { const r = e.getBoundingClientRect(); if (r.width * r.height < V.w * V.h * 0.8) { box = { e, r: R(r) }; } break; }
    }
    if (box) {
      for (const k of t.inks) {
        const d = Math.max(box.r.l - k.l, k.r - box.r.r, box.r.t - k.t, k.b - box.r.b);
        if (d > 1) { add('overflow', t, k, `${d.toFixed(1)} px out of ${path(box.e).split(' > ').pop()}`); break; }
      }
    }
    // 4. orphan: a short label or title (≤ 8 words) on several lines, one word alone on the last one
    const words = t.txt.split(' ');
    if (words.length >= 2 && words.length <= 8 && t.rects.length >= 2) {
      const lines = []; for (const r of t.rects) { const l = lines.find(x => Math.abs(x.y - r.top) < t.fs * 0.5); if (l) { l.r.push(r); } else lines.push({ y: r.top, r: [r] }); }
      if (lines.length >= 2) {
        lines.sort((a, b) => a.y - b.y);
        const last = lines[lines.length - 1].r, rg = document.createRange();
        // words on the last line: text whose rect lies on that line
        let lastTxt = '';
        for (const n of [...el.childNodes].filter(n => n.nodeType === 3)) for (let i = 0; i < n.textContent.length; i++) {
          rg.setStart(n, i); rg.setEnd(n, i + 1); const r = rg.getBoundingClientRect();
          if (r.height && Math.abs(r.top - lines[lines.length - 1].y) < t.fs * 0.5) lastTxt += n.textContent[i];
        }
        if (lastTxt.trim() && !/\s/.test(lastTxt.trim())) add('orphan', t, R(last[0]), `“${lastTxt.trim()}” alone on line ${lines.length}`);
      }
    }
  }
  // 5. collisions text × text (different elements, neither inside the other)
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    let hit = 0, at = null;
    for (const x of a.inks) for (const y of b.inks) { const v = inter(x, y); if (v > hit) { hit = v; at = x; } }
    if (hit > 1) add('collide', a, at, `${hit.toFixed(1)} px into “${b.txt.slice(0, 24)}”`, R(b.u));
  }
  // 6. collisions text × graphic (icon, gauge, bar, key cap, svg): a graphic that does not contain the text
  const gsel = 'svg, img, canvas, .track, .rbar, .bar-fill, .kc, .key, .glyph svg, .ico, i.pips, .gauge .fill';
  const graphics = [...document.querySelectorAll(gsel)].filter(g => inRoots(g) && !g.closest('svg:not(:scope)') && shown(g)).map(g => ({ g, r: R(g.getBoundingClientRect()) }))
    .filter(x => x.r.r - x.r.l > 2 && x.r.b - x.r.t > 2 && (x.r.r - x.r.l) * (x.r.b - x.r.t) < V.w * V.h * 0.2)
    .filter(({ g, r }) => {   // a graphic hidden under another layer (the world map over the helm bar) is not seen
      const hit = document.elementFromPoint(Math.min(V.w - 1, Math.max(0, (r.l + r.r) / 2)), Math.min(V.h - 1, Math.max(0, (r.t + r.b) / 2)));
      return !hit || hit === g || g.contains(hit) || hit.contains(g) || (hit.tagName === 'CANVAS' && !hit.closest('#ui')) || hit.parentElement?.contains(g);
    });
  for (const t of texts) for (const { g, r } of graphics) {
    if (g.contains(t.el) || t.el.contains(g)) continue;
    if (g.tagName === 'CANVAS' && g.closest('.minimap, .chart')) continue;   // the chart's canvas has its own check (8)
    if (g.tagName === 'svg' && g.classList.contains('compass')) continue;     // the compass has its own check (7)
    let hit = 0, at = null; for (const k of t.inks) { const v = inter(k, r); if (v > hit) { hit = v; at = k; } }
    // a graphic behind the text that wholly holds it is a background (a plate drawn in SVG, a medallion)
    const holds = t.inks.every(k => k.l >= r.l && k.r <= r.r && k.t >= r.t && k.b <= r.b);
    if (hit > 1 && !holds) add('collide', t, at, `${hit.toFixed(1)} px into ${path(g).split(' > ').slice(-2).join(' > ')}`, r);
  }
  // 7. SVG texts: unit (text + its plate) against the other units and the shapes of the same SVG
  for (const svg of document.querySelectorAll('#ui svg, body > div:not(#ui) svg')) {
    const tx = [...svg.querySelectorAll('text')].filter(t => t.textContent.trim() && shown(t) && getComputedStyle(t).visibility !== 'hidden');
    if (!tx.length) continue;
    const sr = svg.getBoundingClientRect(); if (sr.width < 40) continue;   // icons with a letter
    const units = tx.map(t => {
      const g = t.parentElement, plate = g && g.tagName === 'g' && [...g.children].find(c => (c.tagName === 'rect' || c.tagName === 'circle') && c !== t && c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
      const own = plate ? [t, plate] : [t];
      const tr = t.getBoundingClientRect(), fs = parseFloat(getComputedStyle(t).fontSize) * Math.hypot(t.getScreenCTM().a, t.getScreenCTM().b);
      const k = ink(tr, fs);
      const pr = plate ? R(plate.getBoundingClientRect()) : null;
      return { el: t, txt: t.textContent.trim(), own, ink: k, plateEl: plate || null, unit: pr ? { l: Math.min(k.l, pr.l), t: Math.min(k.t, pr.t), r: Math.max(k.r, pr.r), b: Math.max(k.b, pr.b) } : k, plate: pr };
    });
    for (const u of units) if (u.plate) {   // the text must sit inside its plate
      const d = Math.max(u.plate.l - u.ink.l, u.ink.r - u.plate.r, u.plate.t - u.ink.t, u.ink.b - u.plate.b);
      if (d > 1) add('overflow', u, u.ink, `${d.toFixed(1)} px out of its plate`);
    }
    // unit × unit: by their real shapes (a round plate is not its box): a grid of one unit's points inside the other
    const inUnit = (u, x, y) => { if (u.plateEl) { const m = u.plateEl.getScreenCTM()?.inverse(); if (m && u.plateEl.isPointInFill(new DOMPoint(x, y).matrixTransform(m))) return true; }
      return x >= u.ink.l && x <= u.ink.r && y >= u.ink.t && y <= u.ink.b; };
    const grid = u => { const g = []; for (let a = 0; a <= 10; a++) for (let b = 0; b <= 6; b++) { const x = u.unit.l + (u.unit.r - u.unit.l) * a / 10, y = u.unit.t + (u.unit.b - u.unit.t) * b / 6; if (inUnit(u, x, y)) g.push([x, y]); } return g; };
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      const A = units[i], B = units[j]; if (inter(A.unit, B.unit) <= 1) continue;
      const n = grid(A).filter(([x, y]) => inUnit(B, x, y)).length + grid(B).filter(([x, y]) => inUnit(A, x, y)).length;
      if (n) add('collide', A, A.unit, `${n} pts into “${B.txt}”`, B.unit);
    }
    const shapes = [...svg.querySelectorAll('path, circle, rect, line, polygon, ellipse, polyline')].filter(s => !s.closest('defs, clipPath, mask, pattern, marker') && shown(s) && getComputedStyle(s).visibility !== 'hidden');
    for (const u of units) {
      const pts = [], N = 9, M = 6;
      const pinv = u.plateEl?.getScreenCTM()?.inverse();
      for (let a = 0; a < N; a++) for (let b = 0; b < M; b++) {
        const x = u.unit.l + 1 + (u.unit.r - u.unit.l - 2) * a / (N - 1), y = u.unit.t + 1 + (u.unit.b - u.unit.t - 2) * b / (M - 1);
        const inInk = x >= u.ink.l && x <= u.ink.r && y >= u.ink.t && y <= u.ink.b;
        if (pinv ? u.plateEl.isPointInFill(new DOMPoint(x, y).matrixTransform(pinv)) : inInk) pts.push([x, y]);   // a plated label: its plate (the text in it is checked above)
      }
      for (const s of shapes) {
        if (u.own.includes(s) || u.el.parentElement?.contains(s) && s.parentElement === u.el.parentElement) continue;
        const after0 = u.el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING;
        // a label on its own plate hides the drawing under it; only the structural lines under it count (data-fit)
        if (u.plateEl && !after0 && !s.closest('[data-fit]')) continue;
        const sb = s.getBoundingClientRect(); if (sb.right < u.unit.l || sb.left > u.unit.r || sb.bottom < u.unit.t || sb.top > u.unit.b) continue;
        const c = getComputedStyle(s), m = s.getScreenCTM(); if (!m) continue;
        const inv = m.inverse(), fillOn = c.fill !== 'none' && +c.fillOpacity > 0.15, strokeOn = c.stroke !== 'none' && parseFloat(c.strokeWidth) > 0 && +c.strokeOpacity > 0.15;
        let nIn = 0;
        for (const [x, y] of pts) {
          const p = new DOMPoint(x, y).matrixTransform(inv);
          if ((fillOn && s.isPointInFill(p)) || (strokeOn && s.isPointInStroke(p))) nIn++;
        }
        // a shape over the whole unit is its background (face, glass, band): only a partial cover is a crossing
        if (nIn > 0 && nIn < pts.length && !(fillOn && !strokeOn && nIn > pts.length * 0.97)) {
          const after = u.el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING;
          add('collide', u, u.unit, `${after ? 'under' : 'over'} ${s.tagName}${s.getAttribute('class') ? '.' + s.getAttribute('class') : ''} (${nIn}/${pts.length} pts)`, R(sb));
        }
      }
    }
  }
  // 8. the chart: label boxes published by minimap.js (CSS px, relative to the canvas)
  const mm = window.__game?.hud?.minimap || window.__game?.minimap;
  const cv = mm?.canvas;
  if (mm?.fit && cv && shown(cv)) {
    const cr = cv.getBoundingClientRect(), sc = cr.width / (cv.width || 1);
    const S = b => ({ l: cr.left + b.l * sc, t: cr.top + b.t * sc, r: cr.left + b.r * sc, b: cr.top + b.b * sc });
    const labs = mm.fit.labels.map(l => ({ ...l, B: S(l.box) })), marks = mm.fit.marks.map(m => ({ ...m, B: S(m.box) }));
    const rad = cr.width / 2, ccx = cr.left + rad, ccy = cr.top + rad;
    for (const l of labs) {
      const t = { text: l.text, path: 'minimap canvas' };
      for (const m of marks) { const v = inter(l.B, m.B); if (v > 1) add('collide', t, l.B, `${v.toFixed(1)} px into chart marker ${m.kind}`, m.B); }
      const far = Math.max(...[[l.B.l, l.B.t], [l.B.r, l.B.t], [l.B.l, l.B.b], [l.B.r, l.B.b]].map(([x, y]) => Math.hypot(x - ccx, y - ccy)));
      if (far > rad * 0.98) add('overflow', t, l.B, 'out of the chart disc');
    }
    for (let i = 0; i < labs.length; i++) for (let j = i + 1; j < labs.length; j++) { const v = inter(labs[i].B, labs[j].B); if (v > 1) add('collide', { text: labs[i].text, path: 'minimap canvas' }, labs[i].B, `${v.toFixed(1)} px into “${labs[j].text}”`, labs[j].B); }
  }
  return { issues: out, n: texts.length };
}

// ---------------------------------------------------------------- run
const browser = await chromium.launch(launchOpts());
const T0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0)}s]`, ...a);
const errors = [], all = [];
async function runScene(s) {
  const [W0, H0] = SIZES[0];
  const page = await browser.newPage({ viewport: { width: W0, height: H0 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(180000);
  let tag = `${s.id}-${W0}x${H0}`;
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] ${e.message}`));
  await page.goto(BASE + '?' + s.q + (s.play || s.live ? '' : '&frozen=1'), { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 500 });
  for (const e of s.ev) { try { await page.evaluate(e); } catch (x) { errors.push(`[${tag}] ev: ${x.message}`); } }
  await page.waitForTimeout(400);
  for (const k of s.keys || []) { await page.keyboard.press(k); await page.waitForTimeout(800); }
  await page.waitForTimeout((s.play || 1.2) * 1000);
  await page.evaluate(() => new Promise(r => { let i = 0; const f = () => (++i >= 6 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  await page.evaluate(() => window.__game?.renderer?.setAnimationLoop(null));
  for (const [W, H] of SIZES) {
    tag = `${s.id}-${W}x${H}`;
    await page.setViewportSize({ width: W, height: H });
    await page.waitForTimeout(500);
    // one HUD frame at the new size (layout reads: prompt rail, chart canvas), then the resting state
    await page.evaluate(() => { const g = window.__game; try { if (!g.rewards?.panel?.isOpen) { g.hud?.update?.(0.016); g.hud?.band?.layout?.(); } } catch {} try { g.hud?.minimap?.draw?.(); } catch {} });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => { document.getAnimations().forEach(a => { try { a.finish(); } catch { a.pause?.(); } });
      document.querySelectorAll('*').forEach(e => { e.style.transition = 'none'; }); });
    await page.evaluate(() => { try { window.__game?.hud?.minimap?.draw?.(); } catch {} });
    await page.waitForTimeout(100);
    const { issues, n } = await page.evaluate(analyse);
    const keep = issues.filter(i => !ALLOW.find(a => a.re.test(i.path || '') && a.kind.test(i.kind)));
    for (const i of keep) all.push({ scene: s.id, size: `${W}x${H}`, ...i });
    if (OUT) {
      await page.evaluate(list => {
        const lay = document.createElement('div'); lay.id = '__fit'; lay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
        for (const i of list) {
          const d = document.createElement('div'), b = i.box; if (!b) continue;
          d.style.cssText = `position:absolute;left:${b.l - 1}px;top:${b.t - 1}px;width:${b.r - b.l + 2}px;height:${b.b - b.t + 2}px;outline:2px solid #ff1a1a;background:rgba(255,0,0,0.12)`;
          lay.appendChild(d);
          if (i.other) { const o = document.createElement('div'), c = i.other; o.style.cssText = `position:absolute;left:${c.l}px;top:${c.t}px;width:${c.r - c.l}px;height:${c.b - c.t}px;outline:1px dashed #ff00ff`; lay.appendChild(o); }
        }
        document.body.appendChild(lay);
      }, keep);
      await page.screenshot({ path: `${OUT}/fit-${tag}.png` });
      await page.evaluate(() => document.getElementById('__fit')?.remove());
    }
    log(tag, `${n} texts, ${keep.length} cases`);
  }
  await page.close();
}
for (const s of STATES) {
  if (only && !only.includes(s.id)) continue;
  // a crashed page (memory, software rendering) is retried once, from the start of the scene
  for (let attempt = 0; attempt < 2; attempt++) {
    const n0 = all.length, e0 = errors.length;
    try { await runScene(s); break; } catch (x) {
      all.length = n0; errors.length = e0;
      if (attempt) errors.push(`[${s.id}] ${x.message.split('\n')[0]}`); else log(s.id, 'retry after', x.message.split('\n')[0]);
      for (const p of browser.contexts().flatMap(c => c.pages())) await p.close().catch(() => {});
    }
  }
}
await browser.close();

// one line per distinct case (same kind, path, text and info across sizes and scenes is listed once, with where)
const groups = new Map();
for (const i of all) {
  const k = `${i.kind}|${i.path}|${i.text}|${i.info.replace(/[\d.]+ px|\(\d+\/\d+ pts\)/g, '#')}`;
  if (!groups.has(k)) groups.set(k, { ...i, where: new Set() });
  groups.get(k).where.add(`${i.scene}@${i.size}`);
}
const list = [...groups.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
console.log(`\n${all.length} cases (${list.length} distinct)`);
for (const g of list) console.log(`  ${g.kind.toUpperCase().padEnd(8)} ${(g.path || '').slice(-60).padEnd(60)} | ${g.text.slice(0, 30).padEnd(30)} | ${g.info}  [${[...g.where].slice(0, 4).join(' ')}${g.where.size > 4 ? ` +${g.where.size - 4}` : ''}]`);
for (const e of errors.slice(0, 10)) console.log('  ERROR', e);
const ok = !all.length && !errors.length;
console.log(ok ? 'PASS fit' : 'FAIL fit');
process.exit(args.report || ok ? 0 : 1);
