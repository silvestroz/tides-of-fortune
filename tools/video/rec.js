// In-page recorder of the presentation videos (injected by tools/video/shoot.mjs before the game loads).
// The game runs on a virtual clock, one tick per picture, so the film is smooth whatever the speed of the machine:
// performance.now, Date.now, setTimeout and requestAnimationFrame follow it, CSS animations too when the HUD is filmed.
// The sound is the game's own audio graph rendered in an OfflineAudioContext suspended once per picture.
// window.__rec: setup(), capture(key, frames, { pre, hud, windows, sheet }), audioOffline(seconds, { music, sfx }).
(() => {
  const W = 1920, H = 1080, FPS = 30, SR = 48000, Q = 128;
  const pn = performance.now.bind(performance), dn = Date.now.bind(Date), st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
  // same picture from one take to the next
  let seed = 20261231; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const vc = { on: false, p: 0, d: 0, t: 0, at: 0, id: 1e9, timers: new Map(), rafs: new Map() };
  // within a tick the clock creeps on with the real one: loops of the game that work until their few milliseconds are spent need it
  performance.now = () => vc.on ? vc.p + vc.t + Math.min(33, Math.max(0, pn() - vc.at)) : pn();
  Date.now = () => vc.on ? vc.d + vc.t : dn();
  window.setTimeout = (f, ms = 0, ...a) => { if (!vc.on) return st(f, ms, ...a); const id = ++vc.id; vc.timers.set(id, { at: vc.t + Math.max(0, +ms || 0), f: () => f(...a) }); return id; };
  window.clearTimeout = id => { if (!vc.timers.delete(id)) ct(id); };
  window.requestAnimationFrame = f => { if (!vc.on) return raf(f); const id = ++vc.id; vc.rafs.set(id, f); return id; };
  window.cancelAnimationFrame = id => { if (!vc.rafs.delete(id)) caf(id); };
  const sleep = ms => new Promise(r => st(r, ms));

  const R = window.__rec = { W, H, FPS, vc, f: 0, k: 0 };
  R.ready = async () => { const t0 = pn(); while (!window.__ready && !window.__error && pn() - t0 < 90000) await sleep(100); if (!window.__ready) throw new Error('game not ready: ' + window.__error); R.g = window.__game; };
  R.setup = () => { const g = R.g; g.renderer.setAnimationLoop(null); g.frozen = false; vc.p = pn(); vc.d = dn(); vc.t = 0; vc.at = pn(); vc.on = true; };
  const css = new Map();
  const stepCss = dt => {
    for (const a of document.getAnimations()) { if (a.playState === 'finished' || a.playState === 'idle') continue; if (!css.has(a)) { css.set(a, +a.currentTime || 0); a.pause(); }
      const t = css.get(a) + dt; css.set(a, t); const end = a.effect?.getComputedTiming().endTime ?? Infinity; if (t >= end) { css.delete(a); a.finish(); } else a.currentTime = t; }
  };
  R.tick = async (render = true, hud = false) => {
    const g = R.g, dt = 1 / FPS; vc.t += 1000 / FPS; vc.at = pn();
    for (const [id, x] of [...vc.timers]) if (x.at <= vc.t) { vc.timers.delete(id); x.f(); }
    R.before?.(R.k, dt);
    g.step(dt * g.timeScale);
    if (render) { g._inFrame = true; try { if (g.renderOverride) g.renderOverride(dt); else g.post.render(dt); } finally { g._inFrame = false; } }
    g.input.endFrame();
    R.after?.(R.k, dt);
    const q = [...vc.rafs.values()]; vc.rafs.clear(); for (const f of q) f(performance.now());
    if (hud) stepCss(1000 / FPS);
    if (R.off && g.audio.ctx === R.off) { try { g.audio._update(); } catch (e) { R.audioError = String(e); } }
    // promises of the game (boarding sequence) go on between two pictures
    await sleep(0);
    R.f++;
  };
  R.key = (code, ch) => { const i = R.g.input; i.justPressed.add(code); if (ch) i.justPressedKeys.add(ch); };
  R.hold = (code, on) => { const i = R.g.input; if (on) i.keys.add(code); else i.keys.delete(code); };

  R.audioOffline = (seconds, { music = 0, sfx = 1 } = {}) => {
    const a = R.g.audio; if (a.ctx) throw new Error('audio already started');
    const off = R.off = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * SR), sampleRate: SR });
    Object.defineProperty(off, 'state', { get: () => 'running' });
    const AC = window.AudioContext, si = window.setInterval; window.AudioContext = function () { return off; }; window.setInterval = () => 0;
    try { a.start(); } finally { window.AudioContext = AC; window.setInterval = si; }
    a.setVolumes({ master: 1, music, sfx });
  };
  const tAt = i => Math.ceil(((i + 1) / FPS) * SR / Q) * Q / SR;

  // `pre` pictures played but not kept, then `n` pictures; windows [[from, to), …]: only these are kept, sound included
  R.capture = async (key, n, { pre = 0, hud = false, video = true, windows = [[0, n]], sheet = 12, bitrate = 40e6 } = {}) => {
    const g = R.g, off = R.off, total = pre + n, chunks = []; let config = null, err = null, kept = 0;
    const keep = k => windows.some(([a, b]) => k >= a && k < b), N = windows.reduce((s, [a, b]) => s + b - a, 0);
    const enc = video ? new VideoEncoder({ output: (ch, meta) => { const dc = meta?.decoderConfig; if (dc && !config) { const d = dc.description; config = { codec: dc.codec, codedWidth: dc.codedWidth, codedHeight: dc.codedHeight, description: [...(d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength))] }; } const u = new Uint8Array(ch.byteLength); ch.copyTo(u); chunks.push({ type: ch.type, ts: ch.timestamp, u }); }, error: e => { err = e; } }) : null;
    enc?.configure({ codec: 'avc1.640033', width: W, height: H, bitrate, framerate: FPS, latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware' });
    const cols = 4, rows = Math.ceil(sheet / cols), tw = 480, th = 270, sh = video && sheet ? Object.assign(document.createElement('canvas'), { width: cols * tw, height: rows * th }) : null, sx = sh?.getContext('2d');
    let si = 0;
    const frame = async i => {
      const k = R.k = i - pre, on = video && k >= 0 && keep(k);
      await R.tick(video, hud);
      if (!on) return;
      let src = g.renderer.domElement, bmp = null;
      if (hud) { const b = await window.__shot(); src = bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b)).blob()); }
      const vf = new VideoFrame(src, { timestamp: Math.round(kept * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      if (sh && si < sheet && kept >= (si + 0.5) * N / sheet - 0.5) { const x = si % cols * tw, y = Math.floor(si / cols) * th; sx.drawImage(vf, x, y, tw, th); sx.fillStyle = '#ff0'; sx.font = '20px sans-serif'; sx.fillText(k, x + 6, y + 22); si++; }
      enc.encode(vf, { keyFrame: kept % 30 === 0 }); vf.close(); bmp?.close(); kept++;
      while (enc.encodeQueueSize > 4) await sleep(1);
      if (err) throw err;
    };
    let audio = null;
    if (off) {
      if (off.length / SR < total / FPS + 0.5) throw new Error('offline audio too short');
      let i = 0;
      const done = new Promise((res, rej) => { const on = async () => { try { await frame(i); i++; if (i < total) off.suspend(tAt(i)).then(on); else res(); off.resume(); } catch (e) { rej(e); off.resume(); } }; off.suspend(tAt(0)).then(on); });
      const ren = off.startRendering(); await done; const buf = await ren;
      audio = [0, 1].map(c => { const d = buf.getChannelData(c), o = new Float32Array(Math.round(N / FPS * SR)); let at = 0; for (const [a, b] of windows) { const s0 = Math.round(tAt(pre + a) * SR), len = Math.round((b - a) / FPS * SR); o.set(d.subarray(s0, Math.min(s0 + len, d.length)), at); at += len; } return o; });
    } else for (let i = 0; i < total; i++) await frame(i);
    if (enc) { await enc.flush(); enc.close(); }
    const head = new TextEncoder().encode(JSON.stringify({ key, frames: video ? N : 0, w: W, h: H, fps: FPS, config, chunks: chunks.map(c => [c.type === 'key' ? 1 : 0, c.ts, c.u.byteLength]), sr: SR, samples: audio ? audio[0].length : 0 }));
    const blob = new Blob([new Uint32Array([head.length]), head, ...chunks.map(c => c.u), ...(audio || [])]);
    await fetch(`${window.__store}/clip/${key}.clip`, { method: 'POST', body: blob });
    if (sh) await fetch(`${window.__store}/clip/${key}.jpg`, { method: 'POST', body: await new Promise(r => sh.toBlob(r, 'image/jpeg', 0.85)) });
    let peak = 0; if (audio) for (const d of audio) for (let j = 0; j < d.length; j += 7) peak = Math.max(peak, Math.abs(d[j]));
    return { key, frames: N, mb: +(blob.size / 1e6).toFixed(1), peak: +peak.toFixed(3), audioError: R.audioError };
  };
})();
