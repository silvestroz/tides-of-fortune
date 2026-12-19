// Circular parchment-chart minimap (north-up), drawn on a canvas inside an engraved brass bezel.
// Shows: the lookout's find (game.discoveries.marker: gold star, or a rim pointer when out of range), island coastlines (sampled from islands.getTerrainHeight when available, else circles), port markers
// with faction-tinted pennants, ships as faction-coloured hull glyphs, player ship, wind arrow, range rings.
// API: new Minimap(parentEl, game) ; minimap.draw() ; minimap.range (metres radius shown) ;
//      minimap.toggleExpanded() (M key: large chart with 3x range) ; minimap.expanded
// Sea tiers: boundary of the guarded waters dotted in green, perilous seas hatched in red; the legend under the
// minimap names the ship's sea tier (data-tier 1–3).
import { factionColor } from './flags.js';

const TAU = Math.PI * 2;

export class Minimap {
  constructor(parent, game) {
    this.game = game;
    this.range = 1200;
    this.el = document.createElement('div');
    this.el.className = 'chart';
    this.canvas = document.createElement('canvas');
    this.el.appendChild(this.canvas);
    const id = 'mm' + Math.floor(Math.random() * 1e6);
    this.el.insertAdjacentHTML('beforeend', `<svg class="bezel" viewBox="-110 -110 220 220">
      <defs><linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b5"/><stop offset="0.25" stop-color="#d9b55a"/><stop offset="0.5" stop-color="#7d5a1f"/><stop offset="0.72" stop-color="#d2ab55"/><stop offset="1" stop-color="#5e4210"/></linearGradient>
      <linearGradient id="${id}c" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1d488"/><stop offset="0.5" stop-color="#8a6424"/><stop offset="1" stop-color="#e9c97a"/></linearGradient>
      <mask id="${id}m"><rect x="-120" y="-120" width="240" height="240" fill="#fff"/><circle r="96" fill="#000"/></mask></defs>
      <g mask="url(#${id}m)"><circle r="108" fill="#1b0f06"/><circle r="106" fill="url(#${id}b)"/><circle r="101" fill="url(#${id}c)"/><circle r="97.5" fill="#2a1a08"/></g>
      ${Array.from({ length: 72 }, (_, i) => { const a = i * TAU / 72, r0 = 102.5, r1 = i % 18 === 0 ? 98 : 100; return `<line x1="${Math.sin(a) * r0}" y1="${-Math.cos(a) * r0}" x2="${Math.sin(a) * r1}" y2="${-Math.cos(a) * r1}" stroke="#3a2608" stroke-width="${i % 18 === 0 ? 1.2 : 0.5}"/>`; }).join('')}
      <g font-family="'IM Fell English SC', Georgia, serif" font-size="9" fill="#2a1a06" text-anchor="middle" dominant-baseline="central">
        <circle cx="0" cy="-103.5" r="11.5" fill="#7e1414" stroke="#3a0606" stroke-width="1"/><text x="0" y="-102.5" fill="#f6ead0" font-size="18">N</text>
      </g>
      <circle r="96" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="2"/>
    </svg><div class="legend"><span class="zn">Chart</span> · <span class="rng"></span></div>`);
    parent.appendChild(this.el);
    this.rngEl = this.el.querySelector('.rng');
    this.znEl = this.el.querySelector('.zn'); this.legendEl = this.el.querySelector('.legend');
    this._coast = new Map();     // island id -> {pts:[[x,z]...]}
    this._bg = null; this._size = 0;
    this.expanded = false; this.baseRange = this.range;
  }

  toggleExpanded(v = !this.expanded) {
    this.expanded = v;
    this.el.classList.toggle('big', v);
    this.range = v ? this.baseRange * 3.5 : this.baseRange;
    this._rect = null;
    // canvas size changes once the CSS transition settles
    setTimeout(() => this.draw(), 480);
  }

  _ensureSize() {
    // size cached (ResizeObserver, enlarging, window) — getBoundingClientRect on every draw (10 times a second)
    // forced a layout right after the HUD's writes
    if (!this._sizeWatch) {
      this._sizeWatch = true;
      const drop = () => { this._rect = null; };
      try { new ResizeObserver(drop).observe(this.canvas); } catch { /* without ResizeObserver: re-read on every resize */ }
      addEventListener('resize', drop);
    }
    const r = this._rect && this._rect.width ? this._rect : (this._rect = this.canvas.getBoundingClientRect());
    this._dpr = Math.min(2, devicePixelRatio || 1);
    const s = Math.max(64, Math.round(Math.min(r.width, r.height) * this._dpr));
    if (s !== this._size) {
      this._size = s; this.canvas.width = this.canvas.height = s; this._font = null;   // a new size resets the context
      this._bg = this._makeBackground(s);
    }
    return s;
  }

  _makeBackground(s) {
    const c = document.createElement('canvas'); c.width = c.height = s;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(s * 0.45, s * 0.4, s * 0.05, s / 2, s / 2, s * 0.55);
    g.addColorStop(0, '#efdfb6'); g.addColorStop(0.75, '#dcc391'); g.addColorStop(1, '#a98450');
    x.fillStyle = g; x.fillRect(0, 0, s, s);
    // blotches
    for (let i = 0; i < 40; i++) {
      const px = Math.random() * s, py = Math.random() * s, r = s * (0.03 + Math.random() * 0.12);
      const gg = x.createRadialGradient(px, py, 0, px, py, r);
      gg.addColorStop(0, `rgba(140,95,40,${0.04 + Math.random() * 0.06})`); gg.addColorStop(1, 'rgba(140,95,40,0)');
      x.fillStyle = gg; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    // grain
    const im = x.getImageData(0, 0, s, s);
    for (let i = 0; i < im.data.length; i += 4) { const n = (Math.random() - 0.5) * 16; im.data[i] += n; im.data[i + 1] += n; im.data[i + 2] += n * 0.8; }
    x.putImageData(im, 0, 0);
    return c;
  }

  // sea tiers (game.seaZones): guarded waters = dotted green circle and light wash, perilous seas = hatching
  _drawZones(ctx, s, R, k, cx, cz, W) {
    const zd = this.game.seaZones?.data; if (!zd) return;
    const lw = Math.max(1.2, s / 150), rng = this.range;
    ctx.save();
    for (const z of zd.perilous) {
      const path = new Path2D();
      if (z.rx != null) { const [x, y] = W(z.x, z.z); path.ellipse(x, y, z.rx * k, z.rz * k, 0, 0, Math.PI * 2); }
      else { if (z.x1 < cx - rng || z.x0 > cx + rng || z.z1 < cz - rng || z.z0 > cz + rng) continue; const [x0, y0] = W(z.x0, z.z0), [x1, y1] = W(z.x1, z.z1); path.rect(x0, y0, x1 - x0, y1 - y0); }
      ctx.save(); ctx.clip(path);
      ctx.fillStyle = 'rgba(160,60,30,0.10)'; ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(150,45,25,0.38)'; ctx.lineWidth = Math.max(1, s / 260);
      const gap = s / 26; ctx.beginPath();
      for (let d = -s; d < s * 2; d += gap) { ctx.moveTo(d, 0); ctx.lineTo(d - s, s); }
      ctx.stroke(); ctx.restore();
      ctx.setLineDash([s / 45, s / 70]); ctx.strokeStyle = 'rgba(140,40,20,0.75)'; ctx.lineWidth = lw; ctx.stroke(path); ctx.setLineDash([]);
    }
    for (const z of zd.guarded) {
      if (Math.hypot(z.x - cx, z.z - cz) > rng + z.r) continue;
      const [x, y] = W(z.x, z.z), r = z.r * k;
      ctx.fillStyle = 'rgba(120,170,110,0.13)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(30,85,45,0.85)'; ctx.lineWidth = lw * 1.15; ctx.setLineDash([s / 40, s / 60]);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // legend: the ship's sea tier
  _zoneLegend(cx, cz) {
    if (!this.game.seaZones?.data) return;
    const cur = this.game.seaZones.current || this.game.seaZones.at(cx, cz);
    const tag = cur.tier === 1 ? 'Guarded waters' : cur.tier === 3 ? 'Perilous seas' : 'Trade routes';
    if (this._zn !== tag) { this._zn = tag; this.znEl.textContent = tag; this.legendEl.dataset.tier = cur.tier; this.legendEl.title = cur.name; }
  }

  _coastFor(isl) {
    let c = this._coast.get(isl.id ?? isl.name);
    if (c) return c;
    const isls = this.game.islands, N = 48, pts = [];
    const R = isl.radius || 200;
    const hasTerrain = typeof isls?.getTerrainHeight === 'function';
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU, dx = Math.sin(a), dz = -Math.cos(a);
      let r = R;
      if (hasTerrain) {
        // march outwards from centre to find the shoreline (first point below sea level)
        let lo = 0, hi = R * 1.8, found = false;
        for (let k = 1; k <= 24; k++) {
          const t = hi * k / 24;
          if (isls.getTerrainHeight(isl.x + dx * t, isl.z + dz * t) < 0) { hi = t; lo = hi - R * 1.8 / 24; found = true; break; }
        }
        if (found) { for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (isls.getTerrainHeight(isl.x + dx * m, isl.z + dz * m) < 0) hi = m; else lo = m; } r = (lo + hi) / 2; }
      }
      pts.push([isl.x + dx * r, isl.z + dz * r]);
    }
    c = { pts };
    this._coast.set(isl.id ?? isl.name, c);
    return c;
  }

  draw() {
    const g = this.game, p = g.player;
    const s = this._ensureSize(); if (!s) return;
    const ctx = this.canvas.getContext('2d');
    // the wind label's font is set once and kept in the context's state (set outside save/restore): assigning a font
    // to a canvas in the page brings the page's styles up to date first, and after a HUD change (a banner) that was
    // a restyle of the whole HUD inside the frame, ten times a second it is the same string
    // labels (wind, ports, villages) are drawn as cached sprites (_sprite): no font is ever set on this context
    const marks = [], M = (kind, x, y, rx, ry = rx) => marks.push({ kind, l: x - rx, t: y - ry, r: x + rx, b: y + ry });
    const R = s / 2, k = R / this.range;
    const cx = p?.position?.x ?? 0, cz = p?.position?.z ?? 0;
    const W = (x, z) => [R + (x - cx) * k, R + (z - cz) * k];
    // the chart itself (paper, graticule, sea tiers, islands, ports, villages) is kept in its own canvas and redrawn
    // only when it has slid by most of a pixel (every second or so under sail) or after 10 s (a port changing hands); ships, wind and the
    // rest are drawn over it every time
    const now = performance.now(), key = s + '|' + this.range + '|' + (this.expanded ? 1 : 0);
    const st = this._st ||= document.createElement('canvas');
    if (this._stKey !== key || now - this._stAt > 10000 || Math.abs(cx - this._stX) * k > 0.75 || Math.abs(cz - this._stZ) * k > 0.75) {
      if (st.width !== s) st.width = st.height = s;
      this._stKey = key; this._stAt = now; this._stX = cx; this._stZ = cz;
      const sx = st.getContext('2d');
      sx.clearRect(0, 0, s, s); sx.drawImage(this._bg, 0, 0);
      this._drawChart(sx, s, R, k, cx, cz);
    }
    ctx.save();
    ctx.clearRect(0, 0, s, s);
    ctx.beginPath(); ctx.arc(R, R, R, 0, TAU); ctx.clip();
    ctx.drawImage(st, 0, 0);
    this._zoneLegend(cx, cz);

    // ships
    for (const sh of g.ships || []) {
      if (sh === p || sh.alive === false) continue;
      const [sx, sz] = W(sh.position.x, sh.position.z);
      if ((sx - R) ** 2 + (sz - R) ** 2 > (R * 0.96) ** 2) continue;
      const gs = s / (this.expanded ? 45 : 19);
      this._shipGlyph(ctx, sx, sz, sh.heading, gs, factionColor(sh.faction), sh.struck);
      M('ship', sx, sz, gs);
    }

    // locked/near target ring
    const tg = g.hud?.target;
    if (tg && tg.alive !== false) {
      const [tx, tz] = W(tg.position.x, tg.position.z);
      ctx.save(); ctx.strokeStyle = '#8e1b1b'; ctx.lineWidth = Math.max(1.5, s / 130); ctx.setLineDash([s / 50, s / 80]);
      ctx.beginPath(); ctx.arc(tx, tz, s / 13, 0, TAU); ctx.stroke(); ctx.restore();
      M('target ring', tx, tz, s / 13 + 1);
    }
    // player: course line + glyph
    if (p) {
      ctx.save(); ctx.setLineDash([s / 60, s / 90]); ctx.strokeStyle = 'rgba(142,27,27,0.75)'; ctx.lineWidth = Math.max(1, s / 260);
      ctx.beginPath(); ctx.moveTo(R, R); ctx.lineTo(R + Math.sin(p.heading) * R * 0.8, R - Math.cos(p.heading) * R * 0.8); ctx.stroke(); ctx.restore();
      const ps = s / (this.expanded ? 36 : 15);
      this._shipGlyph(ctx, R, R, p.heading, ps, '#f6ecd2', false, true);
      M('player', R, R, ps);
    }

    // wind arrow (upper-left quadrant, flows across the chart)
    const wa = g.wind?.angle ?? 0, ws = g.wind?.speed ?? 0;
    const ax = R - R * 0.5, ay = R - R * 0.48, L = s * 0.11;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(wa);
    ctx.strokeStyle = '#1f4a5a'; ctx.fillStyle = '#1f4a5a'; ctx.lineWidth = Math.max(1.4, s / 170); ctx.lineCap = 'round';
    for (const off of [-s / 70, s / 70]) { ctx.beginPath(); ctx.moveTo(off, L * 0.6); ctx.bezierCurveTo(off + s / 80, L * 0.2, off - s / 80, -L * 0.1, off, -L * 0.45); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, -L * 0.85); ctx.lineTo(-s / 36, -L * 0.35); ctx.lineTo(s / 36, -L * 0.35); ctx.closePath(); ctx.fill();
    ctx.restore();
    M('wind arrow', ax, ay, L * 0.85);

    // small printed compass rose (lower-left)
    {
      const rx = R - R * 0.48, ry = R + R * 0.5, rr = s * 0.075;
      ctx.save(); ctx.translate(rx, ry); ctx.globalAlpha = 0.75;
      ctx.strokeStyle = '#3a2814'; ctx.lineWidth = Math.max(0.8, s / 380);
      ctx.beginPath(); ctx.arc(0, 0, rr * 0.75, 0, TAU); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, L2 = i % 2 ? rr * 0.6 : rr, w = rr * (i % 2 ? 0.12 : 0.2);
        ctx.save(); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(w, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = i === 0 ? '#8e1b1b' : '#3a2814'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(-w, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = '#e9d8ae'; ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      M('compass rose', rx, ry, rr);
    }
    // the lookout's find (game.discoveries.marker): a gold star where it lies, or a pointer on the rim when beyond range
    const fm = g.discoveries?.marker;
    if (fm && p) {
      let [fx, fz] = W(fm.x, fm.z), out = false;
      const dx = fx - R, dz = fz - R, dl = Math.hypot(dx, dz), rim = R * 0.86;
      if (dl > rim) { fx = R + dx / dl * rim; fz = R + dz / dl * rim; out = true; }
      const u = s / (this.expanded ? 60 : 26);
      ctx.save(); ctx.translate(fx, fz); ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.4, s / 150); ctx.strokeStyle = '#2a1406'; ctx.fillStyle = '#f2c64a';
      ctx.beginPath();
      if (out) { ctx.rotate(Math.atan2(dx, -dz)); ctx.moveTo(0, -u * 1.5); ctx.lineTo(u, u * 0.6); ctx.lineTo(0, 0); ctx.lineTo(-u, u * 0.6); ctx.closePath(); }
      else for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? u * 0.45 : u * 1.25; ctx.lineTo(Math.sin(a) * rr, -Math.cos(a) * rr); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (!out) { ctx.setLineDash([u * 0.5, u * 0.4]); ctx.beginPath(); ctx.arc(0, 0, u * 2, 0, TAU); ctx.stroke(); }
      ctx.restore();
      M('find', fx, fz, out ? u * 1.5 : u * 2);
    }
    // wrecks that can still be salvaged (game.salvage.wrecks): a dark hull and mast, ringed while time remains
    const wr = g.salvage?.wrecks;
    if (wr?.length && p) {
      const u = s / (this.expanded ? 70 : 30);
      for (const w of wr) {
        const [wx, wz] = W(w.x, w.z);
        if (Math.hypot(wx - R, wz - R) > R * 0.9) continue;
        ctx.save(); ctx.translate(wx, wz); ctx.lineWidth = Math.max(1.2, s / 170); ctx.strokeStyle = '#2a1406'; ctx.fillStyle = '#6b4424';
        ctx.beginPath(); ctx.moveTo(-u * 1.3, 0); ctx.lineTo(u * 1.3, 0); ctx.lineTo(u * 0.8, u * 0.7); ctx.lineTo(-u * 0.8, u * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(u * 0.2, 0); ctx.lineTo(-u * 0.5, -u * 1.4); ctx.stroke();
        ctx.strokeStyle = '#f2c64a'; ctx.beginPath(); ctx.arc(0, u * 0.1, u * 2, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, 1 - w.t / w.life)); ctx.stroke();
        ctx.restore();
        M('wreck', wx, wz, u * 2);
      }
    }
    // labels: each tries its places in turn (under, over, right, left of its mark) and takes the first that touches no
    // marker, no other label and stays inside the disc; failing that, the one that overlaps least
    {
      const labels = [], fsW = Math.max(Math.round(12 * this._dpr), Math.round(s / 19));
      const pad = Math.max(2, s / 160);
      labels.push({ text: `${Math.round(ws * 1.944)} kn`, kind: 'wind', x: ax, y: ay, rx: L * 0.85, ry: L * 0.85, font: `italic ${fsW}px 'Spectral', Georgia, serif`, ink: 'rgba(24,58,72,1)' });
      for (const c of this._chartMarks || []) {
        const [mx, mz] = W(c.x, c.z);
        if ((mx - R) ** 2 + (mz - R) ** 2 > R * R) continue;
        if (c.kind !== 'island') marks.push({ kind: c.kind, l: mx + c.l, t: mz + c.t, r: mx + c.r, b: mz + c.b });
        if (c.text) labels.push({ text: c.text, kind: c.kind, x: mx + (c.l + c.r) / 2, y: mz + (c.t + c.b) / 2, rx: (c.r - c.l) / 2, ry: (c.b - c.t) / 2, font: c.font, ink: c.ink });
      }
      const placed = [], over = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      const inDisc = b => [[b.l, b.t], [b.r, b.t], [b.l, b.b], [b.r, b.b]].every(([x, y]) => (x - R) ** 2 + (y - R) ** 2 < (R * 0.95) ** 2);
      for (const lb of labels) {
        const sp = this._sprite(lb.text, lb.font, lb.ink), w = sp.width, h = sp.height;
        const cands = [[lb.x - w / 2, lb.y + lb.ry + pad], [lb.x - w / 2, lb.y - lb.ry - pad - h], [lb.x + lb.rx + pad, lb.y - h / 2], [lb.x - lb.rx - pad - w, lb.y - h / 2],
          [lb.x + lb.rx * 0.5, lb.y + lb.ry + pad], [lb.x - lb.rx * 0.5 - w, lb.y + lb.ry + pad], [lb.x + lb.rx * 0.5, lb.y - lb.ry - pad - h], [lb.x - lb.rx * 0.5 - w, lb.y - lb.ry - pad - h]];
        let best = null, bestCost = Infinity;
        for (const [x, y] of cands) {
          const b = { l: x, t: y, r: x + w, b: y + h };
          let cost = inDisc(b) ? 0 : w * h;
          for (const m of marks) cost += over(b, m);
          for (const q of placed) cost += over(b, q) * 2;
          if (cost < bestCost) { bestCost = cost; best = b; }
          if (!cost) break;
        }
        best.text = lb.text; placed.push(best);
        ctx.drawImage(sp, Math.round(best.l), Math.round(best.t));
      }
      // for tools/test-fit.mjs: label and marker boxes in canvas pixels
      this.fit = { labels: placed.map(b => ({ text: b.text, box: { l: b.l, t: b.t, r: b.r, b: b.b } })), marks: marks.map(m => ({ kind: m.kind, box: { l: m.l, t: m.t, r: m.r, b: m.b } })) };
    }
    // edge burn
    const vg = ctx.createRadialGradient(R, R, R * 0.7, R, R, R);
    vg.addColorStop(0, 'rgba(90,50,10,0)'); vg.addColorStop(1, 'rgba(90,50,10,0.45)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, s, s);
    ctx.restore();
    const lbl = this.range >= 1000 ? `${(this.range * 2 / 1852).toFixed(1)} miles` : `${this.range * 2} m`;   // sea tiers: the sea tier comes first, short legend
    if (this._lbl !== lbl) { this._lbl = lbl; this.rngEl.textContent = lbl; }
  }

  // static layer of draw(): everything that only moves with the ship's position
  _drawChart(ctx, s, R, k, cx, cz) {
    const g = this.game;
    const W = (x, z) => [R + (x - cx) * k, R + (z - cz) * k];
    // chart grid (fixed world graticule every 500 m)
    ctx.strokeStyle = 'rgba(90,60,30,0.22)'; ctx.lineWidth = Math.max(1, s / 400);
    const step = 500, x0 = Math.floor((cx - this.range) / step) * step, z0 = Math.floor((cz - this.range) / step) * step;
    ctx.beginPath();
    for (let x = x0; x <= cx + this.range; x += step) { const [sx] = W(x, 0); ctx.moveTo(sx, 0); ctx.lineTo(sx, s); }
    for (let z = z0; z <= cz + this.range; z += step) { const [, sz] = W(0, z); ctx.moveTo(0, sz); ctx.lineTo(s, sz); }
    ctx.stroke();
    // rhumb lines from centre
    ctx.strokeStyle = 'rgba(90,60,30,0.14)';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; ctx.moveTo(R, R); ctx.lineTo(R + Math.sin(a) * R, R - Math.cos(a) * R); }
    ctx.stroke();

    this._drawZones(ctx, s, R, k, cx, cz, W);

    // islands
    const list = g.islands?.list || [], islandNames = [];
    ctx.lineJoin = 'round';
    for (const isl of list) {
      const rr = (isl.radius || 200) * 1.8;
      if (Math.abs(isl.x - cx) > this.range + rr || Math.abs(isl.z - cz) > this.range + rr) continue;
      const { pts } = this._coastFor(isl);
      const path = new Path2D();
      pts.forEach(([x, z], i) => { const [sx, sz] = W(x, z); i ? path.lineTo(sx, sz) : path.moveTo(sx, sz); });
      path.closePath();
      // shallows: soft sea-green wash plus engraved offset coast lines (old-chart "water lining")
      ctx.save();
      ctx.strokeStyle = 'rgba(70,140,140,0.22)'; ctx.lineWidth = s / 28; ctx.stroke(path);
      ctx.strokeStyle = 'rgba(70,140,140,0.18)'; ctx.lineWidth = s / 16; ctx.stroke(path);
      ctx.strokeStyle = 'rgba(40,70,80,0.35)'; ctx.lineWidth = Math.max(0.8, s / 420);
      for (const sc of [1.06, 1.13, 1.22]) {
        const [icx, icz] = W(isl.x, isl.z);
        ctx.save(); ctx.translate(icx, icz); ctx.scale(sc, sc); ctx.translate(-icx, -icz);
        ctx.lineWidth = Math.max(0.6, s / 480) / sc; ctx.globalAlpha = 1.25 - sc; ctx.stroke(path); ctx.restore();
      }
      ctx.restore();
      ctx.fillStyle = '#c8b27a'; ctx.fill(path);
      ctx.save(); ctx.clip(path);
      const [icx, icz] = W(isl.x, isl.z);
      const gr = ctx.createRadialGradient(icx, icz, 0, icx, icz, (isl.radius || 200) * k);
      gr.addColorStop(0, 'rgba(95,120,60,0.75)'); gr.addColorStop(0.7, 'rgba(120,140,70,0.45)'); gr.addColorStop(1, 'rgba(200,170,100,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, s, s);
      // hachure strokes for relief
      ctx.strokeStyle = 'rgba(60,40,20,0.35)'; ctx.lineWidth = Math.max(0.8, s / 500);
      const rad = (isl.radius || 200) * k;
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; ctx.beginPath(); ctx.moveTo(icx + Math.sin(a) * rad * 0.18, icz - Math.cos(a) * rad * 0.18); ctx.lineTo(icx + Math.sin(a) * rad * 0.42, icz - Math.cos(a) * rad * 0.42); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = '#3a2814'; ctx.lineWidth = Math.max(1.2, s / 260); ctx.stroke(path);
      // name
      if (isl.name && this.expanded && (isl.radius || 200) * k > s * 0.03)
        islandNames.push({ kind: 'island', x: isl.x, z: isl.z + (isl.radius || 200) + 20 / k, l: 0, t: 0, r: 0, b: 0, text: isl.name, ink: 'rgba(42,28,16,0.95)',
          font: `italic ${Math.max(Math.round(13 * this._dpr), Math.round(s / 22))}px 'IM Fell English', Georgia, serif` });
    }

    // ports (their names are placed with the other labels in draw(), clear of the markers)
    const cm = this._chartMarks = islandNames;
    for (const port of g.islands?.ports || []) {
      const [sx, sz] = W(port.x, port.z);
      if ((sx - R) ** 2 + (sz - R) ** 2 > R * R) continue;
      const u = s / (this.expanded ? 120 : 55);
      ctx.fillStyle = '#efe4cf'; ctx.strokeStyle = '#2a1c10'; ctx.lineWidth = Math.max(1, s / 300);
      ctx.beginPath(); ctx.rect(sx - u * 1.4, sz - u * 0.6, u * 2.8, u * 1.8); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx - u * 1.6, sz - u * 0.6); ctx.lineTo(sx, sz - u * 1.8); ctx.lineTo(sx + u * 1.6, sz - u * 0.6); ctx.closePath();
      ctx.fillStyle = '#c0623a'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx, sz - u * 1.8); ctx.lineTo(sx, sz - u * 3.6); ctx.stroke();
      ctx.fillStyle = factionColor(port.faction);
      ctx.beginPath(); ctx.moveTo(sx, sz - u * 3.6); ctx.lineTo(sx + u * 1.8, sz - u * 3.1); ctx.lineTo(sx, sz - u * 2.6); ctx.closePath(); ctx.fill(); ctx.stroke();
      cm.push({ kind: 'port', x: port.x, z: port.z, l: -u * 1.7, t: -u * 3.7, r: u * 1.9, b: u * 1.3, text: port.name, ink: '#2a1c10',
        font: `${Math.max(Math.round(13 * this._dpr), Math.round(s / (this.expanded ? 34 : 15)))}px 'IM Fell English SC', Georgia, serif` });
    }

    // fishing villages: palm-roofed hut, no flag
    for (const v of g.islands?.villages || []) {
      const [sx, sz] = W(v.x, v.z);
      if ((sx - R) ** 2 + (sz - R) ** 2 > R * R) continue;
      const u = s / (this.expanded ? 140 : 70);
      ctx.fillStyle = '#c8a46a'; ctx.strokeStyle = '#2a1c10'; ctx.lineWidth = Math.max(1, s / 320);
      ctx.beginPath(); ctx.rect(sx - u * 1.1, sz - u * 0.2, u * 2.2, u * 1.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx - u * 1.6, sz - u * 0.2); ctx.lineTo(sx, sz - u * 1.7); ctx.lineTo(sx + u * 1.6, sz - u * 0.2); ctx.closePath();
      ctx.fillStyle = '#7a5a2a'; ctx.fill(); ctx.stroke();
      cm.push({ kind: 'village', x: v.x, z: v.z, l: -u * 1.7, t: -u * 1.8, r: u * 1.7, b: u * 1.2, text: v.name, ink: '#3a2a1a',
        font: `italic ${Math.max(Math.round(12 * this._dpr), Math.round(s / (this.expanded ? 38 : 17)))}px 'IM Fell English', Georgia, serif` });
    }
  }

  // a label on its parchment plate, drawn once into its own small canvas (out of the page: setting its font is cheap)
  _sprite(text, font, ink) {
    const key = font + '|' + ink + '|' + text, m = this._sprites ||= new Map();
    let c = m.get(key);
    if (c) return c;
    if (m.size > 48) m.clear();
    c = document.createElement('canvas');
    let x = c.getContext('2d'); x.font = font;
    const fs = parseFloat(font.match(/(\d+(?:\.\d+)?)px/)[1]), px = Math.round(fs * 0.35), py = Math.round(fs * 0.12);
    c.width = Math.ceil(x.measureText(text).width) + px * 2; c.height = Math.round(fs * 1.25) + py * 2;
    x = c.getContext('2d'); x.font = font;   // resizing resets the context
    const r = Math.min(c.height / 2, fs * 0.4);
    x.beginPath(); x.roundRect(0.5, 0.5, c.width - 1, c.height - 1, r);
    x.fillStyle = 'rgba(244,232,200,0.92)'; x.fill(); x.lineWidth = 1; x.strokeStyle = 'rgba(60,40,20,0.55)'; x.stroke();
    x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, c.width / 2, c.height / 2 + fs * 0.04);
    m.set(key, c);
    return c;
  }

  _shipGlyph(ctx, x, y, h, size, color, struck, player) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(h);
    ctx.beginPath();
    ctx.moveTo(0, -size); ctx.bezierCurveTo(size * 0.55, -size * 0.4, size * 0.5, size * 0.5, size * 0.32, size * 0.8);
    ctx.lineTo(-size * 0.32, size * 0.8); ctx.bezierCurveTo(-size * 0.5, size * 0.5, -size * 0.55, -size * 0.4, 0, -size);
    ctx.fillStyle = color; ctx.globalAlpha = struck ? 0.5 : 1; ctx.fill();
    ctx.lineWidth = Math.max(1, size / 5); ctx.strokeStyle = player ? '#8e1b1b' : '#1c120a'; ctx.stroke();
    if (player) { ctx.beginPath(); ctx.arc(0, 0, size * 0.18, 0, TAU); ctx.fillStyle = '#8e1b1b'; ctx.fill(); }
    ctx.restore();
  }
}
