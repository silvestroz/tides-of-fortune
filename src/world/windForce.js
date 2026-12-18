// Wind force over the sea (pure, no DOM/three): how hard it blows, separate from where it blows (./windShift.js).
// Used by WeatherZones (game.windForce, game.wind.target) and by tools/sim-weather.mjs.
//   base   a smooth field over space (WIND_FORCE.cell m: neighbouring regions share their weather) carried downwind
//          and slowly reshaped over time (WIND_FORCE.morph s): mostly a working breeze, rare patches of flat calm,
//          some fresh-breeze areas
//   local  the weather cells add to it: a squall's lee freshens, a storm's ring blows a gale, its eye wall a storm,
//          its very centre falls calm (applied by WeatherZones.windAt)
// The sky (src/world/sky.js) eases game.wind.speed toward game.wind.target and draws the sea / clouds from it;
// ships read game.wind.speed as before (Ship._step: windF), so the arcade speed table is unchanged.
// API: baseWind(x, z, t, seed, windAngle) -> m/s ; forceOf(ms) -> { label, beaufort, text }
export const WIND_FORCE = {
  cell: 5200,            // m: size of a wind region (noise wavelength)
  advect: 4,             // m/s: the field drifts downwind (regions of wind travel with the weather)
  morph: 1100,           // s: time for the field to reshape on its own
  calmBelow: 0.06,       // share of the field that falls to light airs / flat calm (rare)
  freshAbove: 0.82,      // share above which the breeze freshens
  calm: [3.5, 6], breeze: [7, 11], fresh: [11, 14],   // m/s for each band of the field
  squall: 5,             // m/s added at the heart of a squall's lee
  stormRing: 19, stormWall: 23, stormCentre: 6,         // m/s in a storm (fast ring, eye wall, calm centre)
};

function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const sm = (f) => f * f * (3 - 2 * f);
function vnoise3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  const v = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, s);
  return L(L(L(v(0, 0, 0), v(1, 0, 0), xf), L(v(0, 1, 0), v(1, 1, 0), xf), yf),
           L(L(v(0, 0, 1), v(1, 0, 1), xf), L(v(0, 1, 1), v(1, 1, 1), xf), yf), zf);
}

// field value 0..1 (roughly uniform after the rank remap below)
export function windField(x, z, t, seed = 7, windAngle = 0) {
  const W = WIND_FORCE, ax = Math.sin(windAngle) * W.advect * t, az = -Math.cos(windAngle) * W.advect * t;
  const u = (x - ax) / W.cell, v = (z - az) / W.cell, w = t / W.morph;
  const n = 0.68 * vnoise3(u, v, w, seed) + 0.32 * vnoise3(u * 2.3 + 17, v * 2.3 - 9, w * 1.7, seed + 1);
  // the sum of value noises bunches around 0.5: stretch it so the bands' shares match calmBelow / freshAbove
  const c = Math.max(0, Math.min(1, (n - 0.5) * 2.4 + 0.5));
  return c;
}

export function baseWind(x, z, t, seed = 7, windAngle = 0) {
  const W = WIND_FORCE, f = windField(x, z, t, seed, windAngle), L = (r, [a, b]) => a + (b - a) * r;
  if (f < W.calmBelow) return L(f / W.calmBelow, W.calm);
  if (f > W.freshAbove) return L((f - W.freshAbove) / (1 - W.freshAbove), W.fresh);
  return L((f - W.calmBelow) / (W.freshAbove - W.calmBelow), W.breeze);
}

// m/s -> name the crew would use (Beaufort, rounded)
const BANDS = [[0.3, 0, 'flat calm'], [1.6, 1, 'light airs'], [3.4, 2, 'light breeze'], [5.5, 3, 'gentle breeze'], [8, 4, 'moderate breeze'],
  [10.8, 5, 'fresh breeze'], [13.9, 6, 'strong breeze'], [17.2, 7, 'near gale'], [20.8, 8, 'gale'], [24.5, 9, 'strong gale'], [Infinity, 10, 'storm']];
export function forceOf(ms) {
  const b = BANDS.find(([hi]) => ms < hi);
  const label = ms < 6.5 ? 'calm' : ms < 12 ? 'breeze' : ms < 17 ? 'fresh' : 'gale';
  return { label, beaufort: b[1], text: b[2] };
}
