// Bow-slam measurement (no rendering): how often and how hard ships slam, per ship type, sea and point of sail.
// Usage: node tools/measure-slam.mjs [--types cutter,threedecker] [--secs 180] [--seas fair,storm] [--rels 60,100,150]
//        [--scale 1]   game.timeScale-like factor: each frame steps 1/60 s × scale (4 = time compression)
//        [--dump file.json]   also write the per-frame series (bow rate, immersion, speed) of every run, for tuning
// Loads ?shot=ocean (open water), stops the render loop and, for every combination, puts one ship under full sail
// as the player, alone on the sea, and steps only the ocean, the effects, that ship and the camera for --secs of
// game time (no traffic, no weather cells: nothing else may fill the particle pool or slow the ship). Seas: fair (wind 9 m/s, sea state 0.35),
// fresh (12, 0.65), storm (22, 1.0) — the values the sky's weather presets use — or any `<wind m/s>:<sea state>`. --rels are headings in degrees off
// the wind's source (60 close-hauled, 100 beam reach, 150 broad reach).
// Reports per run: speed, slam events per minute (rising edges of ship.slam through 0.2 and 0.45), peak and the
// share of time above 0.1, the effects actually fired (spray bursts = one foam stamp each, their median strength,
// and the sound requests before the audio's own 5-9 s gap: counted by wrapping fx / audio, per minute of GAME
// time; burst/realMin = per minute of real time at --scale), the peak particle count, the raw bow immersion and rate, and the buoyancy springs' response: RMS and peak of pitch
// and roll against their targets, plus what a replica of the pitch spring would do with other damping ratios.
// Needs the dev server (TOF_URL). Sound is counted, not heard; nothing here measures frame rate.
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
import fs from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
  return a;
}, []));
const types = (args.types || 'cutter,brig,threedecker').split(',');
const seas = (args.seas || 'fair,storm').split(',');
const rels = (args.rels || '60,100,150').split(',').map(Number);
const secs = +(args.secs || 180), scale = +(args.scale || 1);

const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
await page.goto(`${BASE}?shot=ocean&nohud=1`, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000, polling: 250 });
await page.evaluate(() => {
  const g = window.__game; g.renderer.setAnimationLoop(null);
  for (const s of [...g.ships]) g.removeShip(s);
  g.__home = { x: g.camera.position.x, z: g.camera.position.z };
});

const rows = [], dumped = [];
for (const sea of seas) for (const type of types) for (const rel of rels) {
  const r = await page.evaluate(({ type, sea, rel, secs, scale, dump }) => {
    const g = window.__game, SEA = { fair: [9, 0.35], fresh: [12, 0.65], storm: [22, 1] }[sea] || sea.split(':').map(Number);
    g.wind.speed = SEA[0]; g.ocean.seaState = SEA[1]; g.mode = 'sail'; g.timeScale = scale;
    const from = g.wind.angle + Math.PI, heading = from + rel * Math.PI / 180;
    const s = g.player = g.spawnShip({ type, faction: 'english', isPlayer: true, x: g.__home.x, z: g.__home.z, heading, sailSetting: 1, name: 'Probe' });
    s.sailEff = 1; g.cameraRig.follow(s);
    const n = { burst: 0, sound: 0, str: [] };
    const fxB = g.fx.bowSlam, play = g.audio.play;
    g.fx.bowSlam = function (ship, k) { if (!skip) { n.burst++; n.str.push(k); } return fxB.call(this, ship, k); };
    g.audio.play = function (name, ...a) { if (name === 'slam' && !skip) n.sound++; return play.call(this, name, ...a); };
    const dt = scale / 60, steps = Math.round(secs / dt), settle = Math.round(25 / dt);
    let skip = settle, live = 0, sp = 0, e2 = 0, e45 = 0, peak = 0, above = 0, was2 = false, was45 = false, maxPart = 0;
    const rate = [], imm = [], pk = [], spd = [];
    let pP = 0, pW = 0, rP = 0, rW = 0, mP = 0, mW = 0, mR = 0, mRW = 0, curPk = 0;
    const want = [];
    for (let i = 0; i < steps + settle; i++) {
      if (Math.hypot(s.position.x - g.__home.x, s.position.z - g.__home.z) > 1400) { s.teleport(g.__home.x, g.__home.z); skip = Math.round(5 / dt); }
      g.time += dt; g.ocean.update(dt, g.time); g.fx.update(dt, g.time); g.cameraRig.update?.(dt, g.time);
      s.update(dt, g.time); g.cameraRig.lateUpdate(dt);
      if (skip > 0) { skip--; was2 = was45 = false; continue; }   // settling, or just moved back home: not counted
      live++; sp += s.speed;
      const w = s._water, wp = Math.atan2(w[7] - w[8], w[3] * 2), wr = Math.atan2(w[10] - w[9], w[6] * 2) * 0.9;
      pP += s.bPitch ** 2; pW += wp ** 2; rP += s.bRoll ** 2; rW += wr ** 2;
      mP = Math.max(mP, Math.abs(s.bPitch)); mW = Math.max(mW, Math.abs(wp)); mR = Math.max(mR, Math.abs(s.bRoll)); mRW = Math.max(mRW, Math.abs(wr));
      want.push(wp);
      rate.push(s._bowRate); imm.push(s._bowImm); spd.push(s.speed);
      const v = s.slam; peak = Math.max(peak, v); if (v > 0.1) above++;
      if (v >= 0.2 && !was2) { e2++; was2 = true; curPk = 0; } if (v < 0.12) { if (was2) pk.push(curPk); was2 = false; }
      if (was2) curPk = Math.max(curPk, v);
      if (v >= 0.45 && !was45) { e45++; was45 = true; } if (v < 0.3) was45 = false;
      maxPart = Math.max(maxPart, g.fx.smokePS.count);
    }
    g.fx.bowSlam = fxB; g.audio.play = play;
    // replica of the pitch spring fed with the recorded target, for other damping ratios / frequencies
    const k = s.handling.stiffness, rep = {};
    for (const [name, kk, zeta] of [['k,0.30', k, 0.3], ['k,0.50', k, 0.5], ['k,0.60', k, 0.6], ['0.8k,0.60', k * 0.8, 0.6]]) {
      let x = 0, v = 0, sq = 0, mx = 0; const sub = Math.max(1, Math.ceil(dt * 30)), h = dt / sub;
      for (const t of want) { for (let j = 0; j < sub; j++) { v += (-kk * kk * (x - t) - 2 * zeta * kk * v) * h; x += v * h; } sq += x * x; mx = Math.max(mx, Math.abs(x)); }
      rep[name] = [Math.sqrt(sq / want.length), mx];
    }
    const q = (a, p) => { const b = Float64Array.from(a).sort(); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
    const min = live * dt / 60, deg = 180 / Math.PI, rms = v => Math.sqrt(v / live) * deg;
    const out = {
      sea, type, rel, lf: +(s.length * 0.42).toFixed(1), k, kn: +(sp / live * 1.94384).toFixed(1),
      'ev>=.2/min': +(e2 / min).toFixed(1), 'ev>=.45/min': +(e45 / min).toFixed(1), peak: +peak.toFixed(2),
      medPk: pk.length ? +q(pk, 0.5).toFixed(2) : 0, 't>.1 %': +(above / live * 100).toFixed(1),
      'burst/min': +(n.burst / min).toFixed(1), 'burst/realMin': +(n.burst / min * scale).toFixed(1), burstMed: n.str.length ? +q(n.str, 0.5).toFixed(2) : 0, burstMax: n.str.length ? +q(n.str, 1).toFixed(2) : 0, 'sndReq/min': +(n.sound / min).toFixed(1), maxPart,
      rate50: +q(rate.map(Math.abs), 0.5).toFixed(2), rate95: +q(rate, 0.95).toFixed(2), rate99: +q(rate, 0.99).toFixed(2), rateMax: +q(rate, 1).toFixed(2),
      imm95: +q(imm, 0.95).toFixed(2), immMax: +q(imm, 1).toFixed(2),
      pitchRms: +rms(pP).toFixed(2), wantRms: +rms(pW).toFixed(2), pitchMax: +(mP * deg).toFixed(1), wantMax: +(mW * deg).toFixed(1),
      rollRms: +rms(rP).toFixed(2), rollWantRms: +rms(rW).toFixed(2), rollMax: +(mR * deg).toFixed(1), rollWantMax: +(mRW * deg).toFixed(1),
      replica: Object.fromEntries(Object.entries(rep).map(([kx, [a, b]]) => [kx, `${(a * deg).toFixed(2)}/${(b * deg).toFixed(1)}`])),
    };
    if (dump) out.series = { dt, rate: rate.map(v => +v.toFixed(3)), imm: imm.map(v => +v.toFixed(3)), speed: spd.map(v => +v.toFixed(2)) };
    g.removeShip(s); g.player = null; g.timeScale = 1;
    return out;
  }, { type, sea, rel, secs, scale, dump: !!args.dump });
  if (args.dump) { dumped.push(r); }
  rows.push({ ...r, series: undefined });
}
if (args.dump) fs.writeFileSync(args.dump, JSON.stringify(dumped));
const cols = k => rows.map(r => Object.fromEntries(k.map(c => [c, r[c]])));
console.log(`\n== slam (scale ×${scale}, ${secs} s of game time per run) ==`);
console.table(cols(['sea', 'type', 'rel', 'lf', 'kn', 'ev>=.2/min', 'ev>=.45/min', 'peak', 'medPk', 't>.1 %', 'burst/min', 'burst/realMin', 'burstMed', 'burstMax', 'sndReq/min', 'maxPart']));
console.log('== raw bow immersion (m) and rate (m/s) ==');
console.table(cols(['sea', 'type', 'rel', 'rate50', 'rate95', 'rate99', 'rateMax', 'imm95', 'immMax']));
console.log('== springs: response vs target (degrees) ==');
console.table(cols(['sea', 'type', 'rel', 'k', 'pitchRms', 'wantRms', 'pitchMax', 'wantMax', 'rollRms', 'rollWantRms', 'rollMax', 'rollWantMax']));
console.log('== pitch spring replica: RMS/peak (degrees) for (natural frequency, damping ratio) ==');
console.table(rows.map(r => ({ sea: r.sea, type: r.type, rel: r.rel, ...r.replica })));
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].slice(0, 20).join('\n'));
await browser.close();
