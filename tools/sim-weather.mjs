// Weather as the player meets it (node, no browser): node tools/sim-weather.mjs [hours=1] [runs=20]
// Runs WeatherZones' logic (meshes stubbed) with a player sailing legs of 1.5-4 km at ~6 m/s across the map,
// the wind shifting (windShift.js), and reports per hour: squalls / storms met (entries), time under each, mean
// duration of a passage, sky time (clear / cloudy / storm), storm warnings given, wind force spread.
import { WeatherZones } from '../src/world/weatherZones.js';
import { HALF_WORLD } from '../src/core/constants.js';
import { mulberry32 } from '../src/core/rng.js';
WeatherZones.prototype._buildMeshes = function () {}; WeatherZones.prototype._updateMeshes = function () {};
globalThis.navigator ??= { webdriver: false };
const H = +(process.argv[2] || 1), RUNS = +(process.argv[3] || 20), dt = 0.25;
const tot = { squallIn: 0, stormIn: 0, eyeIn: 0, tSquall: 0, tEdge: 0, tEye: 0, sky: { clear: 0, cloudy: 0, storm: 0 }, warn: 0, warnLead: [], force: {}, hull: [] };
for (let run = 0; run < RUNS; run++) {
  const rnd = mulberry32(run * 7 + 3), notes = [];
  const sky = { autoAdvance: true, weather: 'clear', setWeather(w) { this.weather = w; } };
  const player = { isPlayer: true, alive: true, position: { x: 0, z: 0 }, hull: 100, hullMax: 100, sails: 1 };
  const g = { params: new URLSearchParams('seed=' + (run + 1)), wind: { angle: rnd() * 6.28, speed: 9 }, mode: 'sail', sky, player, ships: [player],
    events: { emit: (n, e) => notes.push({ t: T, ...e }), on() {} }, scene: {}, };
  let T = 0, seen = 0, tgt = null, prev = null, warnT = null; const wz = new WeatherZones(g);
  for (; T < H * 3600; T += dt) {
    const p = player.position;
    if (!tgt || Math.hypot(tgt.x - p.x, tgt.z - p.z) < 50) { const a = rnd() * 6.28, d = 1500 + rnd() * 2500, L = HALF_WORLD * 0.85;
      tgt = { x: Math.max(-L, Math.min(L, p.x + Math.sin(a) * d)), z: Math.max(-L, Math.min(L, p.z - Math.cos(a) * d)) }; }
    const dx = tgt.x - p.x, dz = tgt.z - p.z, d = Math.hypot(dx, dz), v = 6 * (player.weatherSpeedF ?? 1);
    p.x += dx / d * v * dt; p.z += dz / d * v * dt;
    wz.update(dt, T);
    if (g.wind.target != null) g.wind.speed += (g.wind.target - g.wind.speed) * (1 - Math.exp(-dt / 12));   // sky.js easing
    const k = player.weatherKind;
    if (k !== prev) { if (k === 'squall') tot.squallIn++; if (k === 'storm-edge' && prev !== 'storm-eye') tot.stormIn++; if (k === 'storm-eye') tot.eyeIn++;
      if (/^storm/.test(k || '') && warnT != null) { tot.warnLead.push(T - warnT); warnT = null; } prev = k; }
    if (k === 'squall') tot.tSquall += dt; if (k === 'storm-edge') tot.tEdge += dt; if (k === 'storm-eye') tot.tEye += dt;
    tot.sky[sky.weather] += dt;
    const f = g.windForce?.label; if (f) tot.force[f] = (tot.force[f] || 0) + dt;
    while (seen < notes.length) { if (notes[seen].key === 'storm-warn') { tot.warn++; warnT ??= T; } seen++; }
  }
  tot.hull.push(player.hull);
}
const h = H * RUNS, f = (x) => (x / h).toFixed(1), m = (x) => (x / h / 60).toFixed(1);
console.log(`${RUNS} runs × ${H} h (per hour of sailing):`);
console.log(`  squalls entered ${f(tot.squallIn)} · time under a squall ${m(tot.tSquall)} min · mean passage ${(tot.tSquall / Math.max(1, tot.squallIn)).toFixed(0)} s`);
console.log(`  storms reached (edge) ${f(tot.stormIn)} · eye entered ${f(tot.eyeIn)} · edge ${m(tot.tEdge)} min · eye ${m(tot.tEye)} min`);
console.log(`  sky: clear ${m(tot.sky.clear)} · cloudy ${m(tot.sky.cloudy)} · storm ${m(tot.sky.storm)} min`);
console.log(`  storm warnings ${f(tot.warn)} · lead before the edge ${tot.warnLead.length ? (tot.warnLead.reduce((a, b) => a + b, 0) / tot.warnLead.length).toFixed(0) + ' s' : '-'}`);
if (Object.keys(tot.force).length) console.log('  wind force: ' + Object.entries(tot.force).map(([k, v]) => `${k} ${(v / h / 36).toFixed(0)}%`).join(' · '));
console.log(`  hull at the end (no repairs, straight through): min ${Math.min(...tot.hull).toFixed(0)} %`);
