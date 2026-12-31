// Cutting room of the presentation videos, run in a page by tools/video/cut.mjs: decodes the clips, cross-fades, draws
// the titles with the game's typefaces, mixes music and effects, encodes H.264 + AAC and writes the MP4 itself.
// Plans (frames, 30 a second): segs [{ key, in, len, xf }] xf = cross-fade over the previous one; captions { lines, a, b }.
(() => {
  const W = 1920, H = 1080, FPS = 30, SR = 48000, A = window.__cut = {};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), ramp = (t, a, b, i, o) => Math.min(ease((t - a) / i), ease((b - t) / o));
  const S = (key, len, xf = 0, at = 0, gain = 1) => ({ key, in: at, len, xf, gain });

  A.plans = {
    trailer: {
      segs: [S('s01_open', 180), S('s02_hero', 165, 18), S('s03_dolphins', 99, 12), S('s04_battle', 270), S('s05_sink', 120), S('s06_storm', 126, 0, 18), S('s07_duel', 150), S('s08_port', 105, 15, 45), S('s08b_tavern', 60, 12), S('s08c_governor', 60, 12), S('s09_night', 100, 15), S('s10_end', 216, 20)],
      music: 'music', musicGain: 0.9, sfxGain: 0.85, fadeIn: 30, fadeOut: 30,
      title: { x: W * 0.31, y: H * 0.42, em: 19, a: 28, b: 158 },
      captions: [['Command your own ship', 's02_hero', 22, 138], ['Explore a living Caribbean', 's03_dolphins', 12, 94], ['Trade broadsides', 's04_battle', 6, 112], ['Send them to the bottom', 's05_sink', 8, 112], ['Brave the storm', 's06_storm', 10, 116], ['Board her!', 's07_duel', 10, 122], ['Make port, trade, rise in rank', 's08_port', 22, 182]],
    },
    gameplay: {
      segs: [S('gp', 699, 0, 24), S('s10_end', 216, 20)],
      music: 'music_gp', musicGain: 0.8, sfxGain: 0.9, fadeIn: 0, fadeOut: 30, capY: 700,
      captions: [[['Trim your sails,', 'read the wind'], 'gp', 8, 128], [['Bring your guns', 'to bear'], 'gp', 152, 232], ['Choose your shot', 'gp', 242, 314], [['Close in', 'and board'], 'gp', 326, 416], [['Win the fight', 'on deck'], 'gp', 496, 666]],
    },
  };

  // ---------- clips ----------
  A.load = async key => {
    const b = await (await fetch(`${window.__store}/clip/${key}.clip`)).arrayBuffer(), n = new Uint32Array(b, 0, 1)[0], c = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    let at = 4 + n; c.list = c.chunks.map(([k, ts, len]) => { const d = new Uint8Array(b, at, len); at += len; return { type: k ? 'key' : 'delta', timestamp: ts, data: d }; });
    if (c.samples) c.audio = [0, 1].map(() => { const d = new Float32Array(b.slice(at, at + c.samples * 4)); at += c.samples * 4; return d; });
    return c;
  };
  class Reader {
    constructor(clip, start) {
      this.c = clip; this.q = []; this.cur = null; this.i = -1;
      this.wait = 0;   // chunks given, pictures not back yet: a decoder fed far ahead holds the card's pictures and starves the next one
      this.dec = new VideoDecoder({ output: f => { this.wait--; this.q.push(f); }, error: e => { this.err = e; } });
      const g = clip.config; this.dec.configure({ codec: g.codec, codedWidth: g.codedWidth, codedHeight: g.codedHeight, description: new Uint8Array(g.description) });
      this.at = Math.floor(start / 30) * 30;
    }
    async get(i) {
      if (this.i === i) return this.cur;
      for (;;) {
        while (this.q.length) { const f = this.q.shift(), k = Math.round(f.timestamp * FPS / 1e6); if (k < i) { f.close(); continue; } this.cur?.close(); this.cur = f; this.i = k; return f; }
        if (this.err) throw this.err;
        if (this.at < this.c.list.length) { while (this.wait < 6 && this.at < this.c.list.length) { this.dec.decode(new EncodedVideoChunk(this.c.list[this.at++])); this.wait++; } await sleep(0); }
        else if (!this.end) { await this.dec.flush(); this.end = true; } else return this.cur;
      }
    }
    close() { this.cur?.close(); this.q.forEach(f => f.close()); if (this.dec.state !== 'closed') this.dec.close(); }
  }

  // full-size pictures of a clip, to look at them closely
  A.grab = async (key, list) => {
    const c = await A.load(key), v = new OffscreenCanvas(W, H), x = v.getContext('2d');
    for (const i of list) { const r = new Reader(c, i); x.drawImage(await r.get(i), 0, 0); r.close(); await fetch(`${window.__store}/clip/${key}-${i}.jpg`, { method: 'POST', body: await v.convertToBlob({ type: 'image/jpeg', quality: 0.9 }) }); }
  };

  // ---------- lettering ----------
  const shadowed = (x, blur, oy, col, f) => { x.save(); x.shadowColor = col; x.shadowBlur = blur; x.shadowOffsetY = oy; f(); x.restore(); };
  const FL = ['M40 30 H232', 'M368 30 H560', 'M232 30 C252 8 276 8 290 22 C298 30 302 30 310 22 C324 8 348 8 368 30', 'M232 30 C252 52 276 52 290 38 C298 30 302 30 310 38 C324 52 348 52 368 30'];
  const FF = ['M40 30 C26 22 18 26 14 30 C18 34 26 38 40 30Z', 'M560 30 C574 22 582 26 586 30 C582 34 574 38 560 30Z', 'M120 30 L128 24 L136 30 L128 36 Z', 'M464 30 L472 24 L480 30 L472 36 Z'];
  function flourish(x, cx, cy, w) {
    const s = w / 600; x.save(); x.translate(cx - 300 * s, cy - 30 * s); x.scale(s, s); x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 8;
    x.strokeStyle = x.fillStyle = '#f1d488'; x.lineWidth = 1.6; for (const d of FL) x.stroke(new Path2D(d)); for (const d of FF) x.fill(new Path2D(d));
    for (const [a, r] of [[300, 4.5], [200, 2.4], [400, 2.4]]) { x.beginPath(); x.arc(a, 30, r, 0, 7); x.fill(); } x.restore();
  }
  function logo(x, cx, cy, em, k, sub) {
    if (k <= 0) return;
    x.save(); x.globalAlpha = k; x.textAlign = 'left';
    const big = `${em * 6.6}px "IM Fell English SC"`, of = `italic ${em * 3.63}px "IM Fell English"`;
    x.font = big; const w1 = x.measureText('Tides').width, w3 = x.measureText('Fortune').width; x.font = of; const w2 = x.measureText('of').width + em * 0.87, x0 = cx - (w1 + w2 + w3 + em * 0.9) / 2;
    if (sub) { const g = x.createRadialGradient(cx, cy - em, 0, cx, cy - em, em * 22); g.addColorStop(0, 'rgba(12,6,10,.34)'); g.addColorStop(1, 'rgba(12,6,10,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
    x.textAlign = 'center'; x.font = `${em}px "IM Fell English SC"`; x.letterSpacing = em * 0.6 + 'px';
    shadowed(x, em * 0.5, 2, 'rgba(0,0,0,.95)', () => { x.fillStyle = '#e8d39a'; x.fillText('A chronicle of the Spanish Main', cx + em * 0.3, cy - em * 6.4); });
    x.letterSpacing = '0px'; x.textAlign = 'left';
    const gr = x.createLinearGradient(0, cy - em * 5.2, 0, cy + em * 0.9); [[0, '#fff5cf'], [0.38, '#f1d68a'], [0.52, '#b88a33'], [0.7, '#e9c97a'], [1, '#8a6020']].forEach(c => gr.addColorStop(...c));
    const draw = f => { x.fillStyle = f; x.font = big; x.fillText('Tides', x0, cy); x.fillText('Fortune', x0 + w1 + w2 + em * 0.9, cy); x.font = of; x.fillText('of', x0 + w1 + em * 0.65, cy - em * 1.98); };
    x.save(); x.translate(0, em * 0.2); draw('#3a2408'); x.restore(); shadowed(x, em * 0.5, em * 0.25, 'rgba(0,0,0,.85)', () => draw(gr));
    flourish(x, cx, cy + em * 2, em * 30);
    if (sub) { x.font = `italic ${em * 1.4}px "Spectral"`; x.textAlign = 'center'; shadowed(x, em * 0.5, 2, 'rgba(0,0,0,.95)', () => { x.fillStyle = '#efe0b8'; x.fillText(sub, cx, cy + em * 4.4); }); }
    x.restore();
  }
  function caption(x, c, t, yBase) {
    const k = ramp(t, c.a, c.b, 12, 12); if (k <= 0) return;
    const size = 62, X = 120 - (1 - ease((t - c.a) / 18)) * 22, y0 = yBase - (c.lines.length - 1) * size * 1.1;
    x.save(); x.globalAlpha = k; x.font = `${size}px "IM Fell English SC"`; x.letterSpacing = '2px'; x.textAlign = 'left';
    const w = Math.max(...c.lines.map(l => x.measureText(l).width));
    x.save(); x.translate(X + w * 0.45, (y0 + yBase) / 2 - size * 0.3); x.scale((w + 420) / 400, (c.lines.length * size + 150) / 210); const g = x.createRadialGradient(0, 0, 0, 0, 0, 200); g.addColorStop(0, 'rgba(10,6,2,.46)'); g.addColorStop(0.6, 'rgba(10,6,2,.22)'); g.addColorStop(1, 'rgba(10,6,2,0)'); x.fillStyle = g; x.fillRect(-200, -200, 400, 400); x.restore();
    c.lines.forEach((l, i) => shadowed(x, 14, 3, 'rgba(0,0,0,.9)', () => { x.fillStyle = '#f6e7bf'; x.fillText(l, X, y0 + i * size * 1.1); }));
    const lw = Math.min(w, 420) * ease((t - c.a - 4) / 16), lg = x.createLinearGradient(X, 0, X + lw + 1, 0); lg.addColorStop(0, 'rgba(241,212,136,.95)'); lg.addColorStop(1, 'rgba(241,212,136,0)'); x.fillStyle = lg; x.fillRect(X, yBase + 18, lw, 2.5);
    x.restore();
  }
  function letters(x, t, p) {
    for (const c of p.caps) caption(x, c, t, p.capY || H - 150);
    if (p.title) logo(x, p.title.x, p.title.y, p.title.em, ramp(t, p.title.a, p.title.b, 30, 25), 'Privateers, plunder and the high seas, anno 1660');
    const e = t - (p.T - 216);   // the end card, over the last shot
    if (e > 12) {
      const k = ease((e - 12) / 40), g = x.createRadialGradient(W / 2, H * 0.45, H * 0.1, W / 2, H * 0.5, W * 0.7); g.addColorStop(0, `rgba(8,5,2,${0.42 * k})`); g.addColorStop(1, `rgba(8,5,2,${0.7 * k})`); x.fillStyle = g; x.fillRect(0, 0, W, H);
      logo(x, W / 2, H * 0.47, 25, ease((e - 28) / 36));
      x.save(); x.textAlign = 'center'; x.globalAlpha = ease((e - 66) / 30); x.font = 'italic 44px "Spectral"'; shadowed(x, 12, 2, 'rgba(0,0,0,.95)', () => { x.fillStyle = '#efe0b8'; x.fillText('Free to play in your browser', W / 2, H * 0.47 + 150); });
      x.globalAlpha = ease((e - 90) / 30); x.font = '50px "IM Fell English SC"'; x.letterSpacing = '4px'; shadowed(x, 12, 2, 'rgba(0,0,0,.95)', () => { x.fillStyle = '#f1d488'; x.fillText('tides-of-fortune.fr', W / 2, H * 0.47 + 225); }); x.restore();
    }
    const b = Math.max(p.fadeIn ? 1 - ease(t / p.fadeIn) : 0, p.fadeOut ? ease((t - (p.T - p.fadeOut)) / (p.fadeOut - 1)) : 0); if (b > 0) { x.fillStyle = `rgba(0,0,0,${b})`; x.fillRect(0, 0, W, H); }
  }

  // ---------- sound ----------
  function mix(p, clips) {
    const N = Math.round(p.T / FPS * SR), out = [new Float32Array(N), new Float32Array(N)];
    p.segs.forEach((s, i) => {
      const au = clips[s.key].audio; if (!au) return;
      const a0 = s.in / FPS * SR, o0 = s.start / FPS * SR, len = Math.round(s.len / FPS * SR), fi = Math.max(0.04, s.xf / FPS) * SR, fo = Math.max(0.04, (p.segs[i + 1]?.xf || 0) / FPS) * SR, g = s.gain * p.sfxGain;
      for (let j = 0; j < len && o0 + j < N; j++) { const e = Math.sin(Math.min(1, j / fi, (len - j) / fo) * Math.PI / 2) * g; out[0][o0 + j] += (au[0][a0 + j] || 0) * e; out[1][o0 + j] += (au[1][a0 + j] || 0) * e; }
    });
    const mu = clips[p.music]?.audio; let peak = 0;
    for (let c = 0; c < 2; c++) for (let j = 0; j < N; j++) { let v = out[c][j]; if (mu) v += (mu[c][j] || 0) * p.musicGain * Math.min(1, j / SR, (N - j) / (3 * SR)); const a = Math.abs(v); peak = Math.max(peak, a); out[c][j] = 0.97 * (a <= 0.75 ? v : Math.sign(v) * (0.75 + 0.25 * Math.tanh((a - 0.75) / 0.25))); }
    return { out, N, peak };
  }

  // ---------- MP4 (index first, one chunk per run of samples) ----------
  const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((n, i) => d.setUint32(i * 4, n >>> 0)); return b; };
  const u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((n, i) => d.setUint16(i * 2, n & 0xffff)); return b; };
  const cat = l => { const o = new Uint8Array(l.reduce((s, b) => s + b.length, 0)); let a = 0; for (const b of l) { o.set(b, a); a += b.length; } return o; };
  const str = s => new TextEncoder().encode(s), box = (t, ...c) => { const b = cat(c); return cat([u32(b.length + 8), str(t), b]); }, full = (t, ver, ...c) => box(t, u32(ver), ...c);
  const MAT = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  function mp4(v, a, w, h, ms) {   // v, a: { samples: [{ u, key, pts, dts, dur }], scale, desc }
    const runs = []; { let i = 0, j = 0; while (i < v.samples.length || j < a.samples.length) { const e = Math.min(v.samples.length, i + 15); const r = [[], []]; const end = e < v.samples.length ? v.samples[e].dts / v.scale : Infinity; for (; i < e; i++) r[0].push(v.samples[i]); while (j < a.samples.length && a.samples[j].dts / a.scale < end) r[1].push(a.samples[j++]); runs.push(r); } }
    const rle = l => { const o = []; for (const x of l) { if (o.length && o.at(-1)[1] === x) o.at(-1)[0]++; else o.push([1, x]); } return o; };
    const build = base => {
      let at = base; const off = [[], []]; for (const r of runs) for (const k of [0, 1]) if (r[k].length) { off[k].push([at, r[k].length]); for (const s of r[k]) at += s.u.length; }
      const trak = (id, tr, k, hdlr, mhd, entry) => {
        const S = tr.samples, dur = S.reduce((s, x) => s + x.dur, 0), shift = Math.max(0, ...S.map(s => s.dts - s.pts)), ct = S.some(s => s.pts !== s.dts), lead = Math.min(...S.map(s => s.pts)) + shift;
        const tts = rle(S.map(s => s.dur)), cts = rle(S.map(s => s.pts - s.dts + shift)), stsc = []; off[k].forEach(([, n], i) => { if (!stsc.length || stsc.at(-1)[1] !== n) stsc.push([i + 1, n]); });
        return box('trak', full('tkhd', 3, u32(0, 0, id, 0, Math.round(dur / tr.scale * 1000), 0, 0), u16(0, k, k ? 0x100 : 0, 0), MAT, u32(k ? 0 : w * 65536, k ? 0 : h * 65536)),
          ...(ct ? [box('edts', full('elst', 0, u32(1, Math.round(dur / tr.scale * 1000), lead, 0x10000)))] : []),
          box('mdia', full('mdhd', 0, u32(0, 0, tr.scale, dur), u16(0x55c4, 0)), full('hdlr', 0, u32(0), str(hdlr), u32(0, 0, 0), str('tof\0')),
            box('minf', mhd, box('dinf', full('dref', 0, u32(1), full('url ', 1))), box('stbl', full('stsd', 0, u32(1), entry), full('stts', 0, u32(tts.length, ...tts.flat())), ...(ct ? [full('ctts', 0, u32(cts.length, ...cts.flat()))] : []),
              ...(k ? [] : [full('stss', 0, u32(S.filter(s => s.key).length, ...S.flatMap((s, i) => s.key ? [i + 1] : [])))]), full('stsc', 0, u32(stsc.length, ...stsc.flatMap(([f, n]) => [f, n, 1]))), full('stsz', 0, u32(0, S.length, ...S.map(s => s.u.length))), full('stco', 0, u32(off[k].length, ...off[k].map(o => o[0])))))));
      };
      const avc1 = box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', v.desc), box('colr', str('nclx'), u16(...v.colr), new Uint8Array([0])));
      const D = (t, ...c) => { const b = cat(c); return cat([new Uint8Array([t, 0x80, 0x80, 0x80, b.length]), b]); };
      const esds = full('esds', 0, D(3, u16(2), new Uint8Array([0]), D(4, new Uint8Array([0x40, 0x15, 0, 0, 0]), u32(a.rate, a.rate), D(5, a.desc)), D(6, new Uint8Array([2]))));
      const mp4a = box('mp4a', u32(0), u16(0, 1), u32(0, 0), u16(2, 16), u32(0), u32(SR * 65536), esds);
      return cat([box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41')), box('moov', full('mvhd', 0, u32(0, 0, 1000, ms, 0x10000), u16(0x100, 0), u32(0, 0), MAT, new Uint8Array(24), u32(3)), trak(1, v, 0, 'vide', full('vmhd', 1, u16(0, 0, 0, 0)), avc1), trak(2, a, 1, 'soun', full('smhd', 0, u32(0)), mp4a))]);
    };
    const n = build(0).length + 8, head = build(n), body = runs.flatMap(r => [...r[0], ...r[1]].map(s => s.u));
    return new Blob([head, u32(8 + body.reduce((s, b) => s + b.length, 0)), str('mdat'), ...body], { type: 'video/mp4' });
  }

  // ---------- the cut ----------
  A.build = async (name, { w = W, h = H, vbr = 16e6, abr = 192000, file = name, constant = false, fadeIn, sheet = 0, music = true } = {}) => {
    const p = { ...A.plans[name] }; if (fadeIn !== undefined) p.fadeIn = fadeIn;
    p.segs = p.segs.map(s => ({ ...s })); let at = 0; for (const s of p.segs) { s.start = at - s.xf; at = s.start + s.len; } p.T = at;
    p.caps = p.captions.map(c => { if (!Array.isArray(c)) return c; const s = p.segs.find(q => q.key === c[1]); return { lines: [].concat(c[0]), a: s.start + c[2], b: s.start + c[3] }; });
    await Promise.all(['60px "IM Fell English SC"', 'italic 40px "IM Fell English"', 'italic 40px "Spectral"'].map(f => document.fonts.load(f)));
    const clips = {}; for (const k of new Set([...p.segs.map(s => s.key), p.music])) clips[k] = await A.load(k);
    for (const s of p.segs) if (clips[s.key].frames < s.in + s.len) throw new Error(`${s.key}: ${clips[s.key].frames} pictures, ${s.in + s.len} needed`);
    let err; const V = [], AU = []; let vd, ad, cs;
    const ve = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig) { const d = m.decoderConfig.description; vd ||= new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); cs ||= m.decoderConfig.colorSpace; } const u = new Uint8Array(c.byteLength); c.copyTo(u); V.push({ u, key: c.type === 'key', pts: Math.round(c.timestamp * FPS / 1e6) * 512 }); }, error: e => { err = e; } });
    ve.configure({ codec: w > 1280 ? 'avc1.640032' : 'avc1.640028', width: w, height: h, bitrate: vbr, bitrateMode: constant ? 'constant' : 'variable', framerate: FPS, latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware' });
    const cv = new OffscreenCanvas(W, H), x = cv.getContext('2d'), sm = w === W ? cv : new OffscreenCanvas(w, h), sx = sm.getContext('2d'); sx.imageSmoothingQuality = 'high';
    const cols = 5, th = sheet && Object.assign(document.createElement('canvas'), { width: cols * 384, height: Math.ceil(sheet / cols) * 216 }), tx = th && th.getContext('2d'); let n = 0;
    const readers = new Map();
    for (let t = 0; t < p.T; t++) {
      A.at = t; x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
      for (const s of p.segs) { if (t < s.start || t >= s.start + s.len) continue; let r = readers.get(s); if (!r) readers.set(s, r = new Reader(clips[s.key], s.in)); const f = await r.get(s.in + t - s.start); x.globalAlpha = s.xf && t < s.start + s.xf ? (t - s.start + 1) / (s.xf + 1) : 1; x.drawImage(f, 0, 0, W, H); }
      for (const [s, r] of readers) if (t >= s.start + s.len) { r.close(); readers.delete(s); }
      x.globalAlpha = 1; letters(x, t, p); if (sm !== cv) sx.drawImage(cv, 0, 0, w, h);
      if (th && t >= (n + 0.5) * p.T / sheet) { tx.drawImage(cv, n % cols * 384, Math.floor(n / cols) * 216, 384, 216); tx.fillStyle = '#ff0'; tx.font = '16px sans-serif'; tx.fillText(t, n % cols * 384 + 5, Math.floor(n / cols) * 216 + 16); n++; }
      const vf = new VideoFrame(sm, { timestamp: Math.round(t * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); ve.encode(vf, { keyFrame: t % 60 === 0 }); vf.close();
      while (ve.encodeQueueSize > 4) await sleep(1); if (err) throw err;
    }
    for (const r of readers.values()) r.close(); await ve.flush(); ve.close();
    const mx = mix(p, clips), ae = new AudioEncoder({ output: (c, m) => { const d = m?.decoderConfig?.description; if (d) ad ||= new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); const u = new Uint8Array(c.byteLength); c.copyTo(u); AU.push({ u, dur: 1024 }); }, error: e => { err = e; } });
    ae.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: abr });
    for (let i = 0; i < mx.N; i += 4800) { const k = Math.min(4800, mx.N - i), d = new Float32Array(k * 2); d.set(mx.out[0].subarray(i, i + k)); d.set(mx.out[1].subarray(i, i + k), k); const q = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / SR * 1e6), data: d }); ae.encode(q); q.close(); }
    await ae.flush(); ae.close(); if (err) throw err;
    V.forEach((s, i) => { s.dts = i * 512; s.dur = 512; }); AU.forEach((s, i) => { s.pts = s.dts = i * 1024; });
    const code = { bt709: 1, smpte170m: 6, bt470bg: 5, 'iec61966-2-1': 13, rgb: 0 }, colr = [code[cs?.primaries] ?? 1, code[cs?.transfer] ?? 1, code[cs?.matrix] ?? 1];
    const blob = mp4({ samples: V, scale: 15360, desc: vd, colr }, { samples: AU, scale: SR, desc: ad || new Uint8Array([0x11, 0x90]), rate: abr }, w, h, Math.round(p.T / FPS * 1000));
    await fetch(`${window.__store}/clip/${file}.mp4`, { method: 'POST', body: blob });
    if (th) await fetch(`${window.__store}/clip/${file}.jpg`, { method: 'POST', body: await new Promise(r => th.toBlob(r, 'image/jpeg', 0.86)) });
    // read it back as a visitor's browser does
    const vid = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(blob) }); await new Promise((r, j) => { vid.onloadeddata = r; vid.onerror = () => j(new Error('unreadable: ' + vid.error?.message)); });
    vid.currentTime = vid.duration * 0.6; await new Promise(r => { vid.onseeked = r; });
    return { file: file + '.mp4', mb: +(blob.size / 1e6).toFixed(2), seconds: +vid.duration.toFixed(2), size: `${vid.videoWidth}x${vid.videoHeight}`, peak: +mx.peak.toFixed(2), reordered: V.some(s => s.pts !== s.dts), colr };
  };
})();
