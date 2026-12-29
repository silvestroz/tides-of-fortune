// How a fight feels: every gun is heard with its own flash, hits roll the hull and make the crew duck, torn canvas,
// the three ways of sinking, the plunge, the magazine; then each battle sound rendered offline (level, no clipping
// of its own, silence at the end).
// Usage: node tools/test-impact.mjs [--shots dir] [--wav dir]     (dev server required; TOF_SOFT=1 for software WebGL)
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const shots = arg('shots'), wav = arg('wav');
for (const d of [shots, wav]) if (d) fs.mkdirSync(d, { recursive: true });
let bad = 0;
const ok = (c, name, more = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? '  ' + more : ''}`); if (!c) bad++; };

const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
await page.goto(BASE + '?shot=combat&frozen=1&dynres=0&portraits=0&quality=high', { timeout: 180000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
await page.evaluate(() => { const g = window.__game; g.renderer.setAnimationLoop(null); document.querySelector('#ui').style.visibility = 'hidden';
  window.__run = s => { for (let i = 0; i < Math.round(s * 30); i++) g.step(1 / 30); }; });
const snap = async (name, pos, look) => {
  if (!shots) return;
  await page.evaluate(([p, l]) => { const g = window.__game, t = window.__t.position; g.cameraRig.setShot({ position: [t.x + p[0], p[1], t.z + p[2]], lookAt: [t.x + l[0], l[1], t.z + l[2]] }); g.step(1 / 60); g.step(1 / 60); g.renderer.setAnimationLoop(null); g.frame(); }, [pos, look]);
  await page.screenshot({ path: `${shots}/${name}.png`, timeout: 0 });
};

// ---- a broadside: sound against flash, scraps, roll, ducking
const r = await page.evaluate(() => {
  const g = window.__game, c = g.combat, a = g.audio, p = g.player, e = g.ships.find(s => s !== p);
  window.__t = e; __run(3);
  const real = { play: a.play, ctx: a.ctx };
  a.ctx = { state: 'running', get currentTime() { return g.time; } };
  const heard = [], flash = [];
  a.play = (n, o) => { if (n === 'cannon' && o.own) heard.push(g.time); };
  const f0 = g.fx.cannonShot; g.fx.cannonShot = function (...x) { flash.push(g.time); return f0.apply(this, x); };
  p.reload.starboard = 1; c.fireBroadside(p, 'starboard', 'round'); let shake = 0;
  for (let i = 0; i < 90; i++) { g.step(1 / 30); shake = Math.max(shake, g.cameraRig._shake); }
  const pf = flash.length; g.fx.cannonShot = f0; a.play = real.play; a.ctx = real.ctx;
  // one hit on a quiet hull
  e.bRollVel = 0; const v0 = e.bRollVel; const x = e.position.x + Math.cos(e.heading) * e.beam * 0.5, z = e.position.z + Math.sin(e.heading) * e.beam * 0.5;
  c._applyHit(e, null, 'round', 1, x, e.position.y + 2, z, -100, 0, 1); const roll = e.bRollVel - v0;
  c._applyHit(e, null, 'chain', 2, x, e.position.y + 15, z, -80, 0, 1); const scraps = g.fx.sd.length;
  for (let i = 0; i < 40; i++) g.fx.canvasScraps(e.position, 1, 0, 5);
  g.step(1 / 30); const cap = g.fx.sd.length, drawn = g.fx.scraps.count; __run(15);
  return { heard, flash, pf, shake, roll, scraps, cap, drawn, left: g.fx.sd.length };
});
ok(r.heard.length > 0 && r.heard.length === r.pf, 'one boom per gun', `${r.heard.length} heard, ${r.pf} fired`);
ok(r.heard.every((t, i) => Math.abs(t - r.flash[i]) < 1e-6), 'each boom starts with its flash');
ok(r.shake > 0.15 && r.shake < 0.7, 'the broadside shakes the view moderately', r.shake.toFixed(2));
ok(r.roll > 0.003 && r.roll < 0.03, 'a hit to starboard rolls her to port', r.roll.toFixed(4));
ok(r.scraps >= 5, 'chain shot tears canvas away', r.scraps);
ok(r.cap <= 64 && r.drawn <= 64 && r.left === 0, 'scraps are pooled and all go', `${r.cap} at most, ${r.left} left`);

// ---- the men near a hit duck, then straighten up (crew drawn under 70 m only)
const duck = await page.evaluate(() => {
  const g = window.__game, p = g.player, q = p.position;
  g.cameraRig.setShot({ position: [q.x + 30, 14, q.z + 20], lookAt: [q.x, 4, q.z] });
  let crew = null; p.model.group.traverse(o => { if (o.isBatchedMesh && !crew) crew = o; });
  const low = () => { let n = 0; const M = crew.matrixWorld.clone(); for (let i = 0; i < crew.instanceCount; i++) { const a = crew.getMatrixAt(i, M).elements, k = 0; if (Math.hypot(a[k + 4], a[k + 5], a[k + 6]) < Math.hypot(a[k], a[k + 1], a[k + 2]) * 0.9) n++; } return n; };
  __run(3); const before = low(); p.model.startle(0, 1); g.step(1 / 30); const hit = low(); __run(3);
  return { before, hit, after: low(), n: crew.instanceCount };
});
ok(duck.before === 0 && duck.hit > 0 && duck.hit < duck.n && duck.after === 0, 'the men near a hit duck, then straighten up', `${duck.hit} of ${duck.n}`);

// ---- three ways of going down, then the magazine
for (const kind of ['founder', 'capsize', 'settle', 'magazine']) {
  await page.evaluate(kind => {
    const g = window.__game, c = g.combat; if (window.__t.alive && !window.__t.sunk) g.removeShip(window.__t);
    const p = g.player, e = window.__t = c.spawnAI({ type: 'galleon', faction: 'spanish', role: 'patrol', x: p.position.x + 160, z: p.position.z - 30, heading: 0.2, sailSetting: 0.3, name: 'San Telmo' });
    e.ai.setTarget(null); e.ai.fireAtWill = false; __run(1);
    window.__ev = { plunge: 0, blast: 0, sunk: 0 };
    window.__off?.forEach(f => f());
    window.__off = [['ship:plunge', 'plunge'], ['ship:explosion', 'blast'], ['ship:sunk', 'sunk']].map(([n, k]) => g.events.on(n, d => { if (d.ship === e) window.__ev[k]++; }));
    if (kind === 'magazine') { c.noMagazine = false; const R = Math.random; Math.random = () => 0.001; e.hull = e.hullMax * 0.3; c._applyHit(e, null, 'round', 1, e.position.x, e.position.y + 2, e.position.z, 100, 0, 1); Math.random = R; c.noMagazine = true; }
    else { e._listSide = 1; c.startSinking(e); e._sinkKind = kind; e._sinkStyle = 1; }
  }, kind);
  if (kind === 'magazine') { await page.evaluate(() => __run(0.5)); await snap('magazine', [-90, 16, 60], [0, 12, 0]); }
  const mid = await page.evaluate(() => { const e = window.__t; while (e.sinkT < e._sinkDur * 0.66) __run(1 / 30); return { roll: e._sinkRoll, pitch: e._sinkPitch }; });
  await snap(kind + '-mid', [-75, 14, 55], [0, 6, 0]);
  await page.evaluate(() => { const e = window.__t; while (!e._plunged) __run(1 / 30); __run(1.1); });
  await snap(kind + '-plunge', [-75, 14, 55], [0, 6, 0]);
  const ev = await page.evaluate(() => { const g = window.__game, e = window.__t; for (let i = 0; i < 600 && !e.sunk; i++) g.step(1 / 30); return { ...window.__ev, gone: !g.ships.includes(e) }; });
  ok(ev.plunge === 1 && ev.sunk === 1 && ev.gone, `${kind}: plunges once, sinks, is removed`, `roll ${mid.roll.toFixed(2)} pitch ${mid.pitch.toFixed(2)}`);
  if (kind === 'capsize') ok(Math.abs(mid.roll) > 0.9, 'capsize: onto her side');
  if (kind === 'settle') ok(Math.abs(mid.roll) < 0.25 && Math.abs(mid.pitch) < 0.2, 'settle: nearly upright');
  if (kind === 'magazine') ok(ev.blast >= 1, 'the magazine is announced to the sound', ev.blast);
}

// ---- the sounds, offline
const S = await page.evaluate(async () => {
  const g = window.__game, out = [];
  const list = [['cannon', { own: true, weight: 0.8, volume: 0.43 }], ['cannon-sloop', { weight: 0, volume: 0.8 }], ['hit', {}], ['hit-own', { own: true, volume: 1.2 }], ['hit:sails', {}], ['hit:crew', {}], ['pass', {}], ['blast', { volume: 1.3 }], ['spar', {}], ['groan', {}], ['sink', {}]];
  for (const [n, o] of list) {
    const ctx = new OfflineAudioContext(2, 44100 * 6, 44100), a = Object.create(g.audio);
    a.ctx = ctx; a.sfx = ctx.destination; a.reverbIn = ctx.createGain();
    a.noise = { white: a._noise('white', 4), pink: a._noise('pink', 6), brown: a._noise('brown', 6) };
    const cam = g.camera.position, name = n.replace('-own', '').replace('-sloop', '');
    a['_s_' + name.replace(':', '_')]({ position: { x: cam.x + 30, y: cam.y, z: cam.z + 20 }, volume: 1, delay: 0, own: false, ...o });
    const b = await ctx.startRendering(), d = b.getChannelData(0), e = b.getChannelData(1);
    let peak = 0, end = 0, loud = 0, win = 0; const W = 2205;
    for (let i = 0; i < d.length; i++) { const v = Math.max(Math.abs(d[i]), Math.abs(e[i])); peak = Math.max(peak, v); win += v * v; if (i % W === W - 1) { loud = Math.max(loud, Math.sqrt(win / W)); win = 0; } if (i > d.length - 4410) end = Math.max(end, v); }
    const pcm = new Int16Array(d.length); for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-1, Math.min(1, (d[i] + e[i]) / 2)) * 32767;
    let bin = ''; const u8 = new Uint8Array(pcm.buffer); for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
    out.push({ n, peak, loud, end, nan: d.some(Number.isNaN), pcm: btoa(bin) });
  }
  return out;
});
for (const s of S) {
  ok(!s.nan && s.peak > 0.08 && s.peak < 2.6 && s.end < 0.02, `sound ${s.n}`, `peak ${s.peak.toFixed(2)}, loudest 50 ms ${s.loud.toFixed(3)}, tail ${s.end.toFixed(4)}`);
  if (wav) { const p = Buffer.from(s.pcm, 'base64'), h = Buffer.alloc(44); h.write('RIFF'); h.writeUInt32LE(36 + p.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(88200, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(p.length, 40); fs.writeFileSync(`${wav}/${s.n.replace(':', '-')}.wav`, Buffer.concat([h, p])); }
}
ok(!errors.length, 'no console error', [...new Set(errors)].join(' | '));
console.log(bad ? `FAIL (${bad})` : 'PASS');
await browser.close();
process.exit(bad ? 1 : 0);
