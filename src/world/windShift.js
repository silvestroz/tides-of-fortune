// Wind shift model (pure, no DOM/three): drives game.wind.angle at sea. Used by WeatherZones._windShift()
// and by tools/sim-wind.mjs (distribution measurements). Frame-rate independent.
//   steady  gentle wander: Ornstein-Uhlenbeck turning speed (std WIND_SHIFT.wanderStd rad/s, time constant
//           wanderTau s) -> a route can be planned, the wind moves only a few tens of degrees between shifts
//   shift   a clear-cut shift of shiftDeg (random sign: veer or back) eased over shiftDur s (smoothstep),
//           every steadyDur s, or earlier when a squall reaches the player (squallShift chance, after minGap s)
// No preferred direction: shifts are symmetric and add up to a random walk on the whole circle.
// API: createWindShift(rnd) -> state ; stepWindShift(st, dt, angle, { squall }) -> { angle, started? }
//      started = { delta } when a shift begins (the caller announces it)
export const WIND_SHIFT = {
  wanderStd: 0.002, wanderTau: 25,   // rad/s (~0.11°/s), s
  steadyDur: [180, 420],             // s of steady wind between two shifts
  shiftDeg: [30, 90],                // size of a shift
  shiftDur: [20, 60],                // s to complete it (scaled with its size)
  squallShift: 0.6, minGap: 60,      // a squall arriving over the player brings a shift (chance), not sooner than minGap s after the last
};

const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const lerp = (r, [a, b]) => a + (b - a) * r;

export function createWindShift(rnd) {
  return { rnd, mode: 'steady', vel: 0, t: lerp(rnd(), WIND_SHIFT.steadyDur) * 0.6, since: 0, wasSquall: false,
    delta: 0, dur: 0, el: 0, done: 0 };
}

function gauss(rnd) { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd()); }

export function stepWindShift(st, dt, angle, ctx = {}) {
  const S = WIND_SHIFT, r = st.rnd;
  let started = null;
  st.since += dt;
  // OU turning speed (exact discretisation: independent of dt)
  const k = Math.exp(-dt / S.wanderTau);
  st.vel = st.vel * k + S.wanderStd * Math.sqrt(1 - k * k) * gauss(r);
  angle += st.vel * dt * (st.mode === 'shift' ? 0.3 : 1);

  const squallNow = !!ctx.squall, squallIn = squallNow && !st.wasSquall;
  st.wasSquall = squallNow;
  if (st.mode === 'steady') {
    st.t -= dt;
    if (st.t <= 0 || (squallIn && st.since > S.minGap && r() < S.squallShift)) {
      const mag = lerp(r(), S.shiftDeg) * Math.PI / 180;
      st.delta = (r() < 0.5 ? -1 : 1) * mag;
      st.dur = lerp((mag * 180 / Math.PI - S.shiftDeg[0]) / (S.shiftDeg[1] - S.shiftDeg[0]) * 0.7 + r() * 0.3, S.shiftDur);
      st.el = 0; st.done = 0; st.mode = 'shift';
      started = { delta: st.delta, dur: st.dur };
    }
  }
  if (st.mode === 'shift') {
    st.el = Math.min(st.dur, st.el + dt);
    const x = st.el / st.dur, f = x * x * (3 - 2 * x);
    angle += st.delta * (f - st.done); st.done = f;
    if (x >= 1) { st.mode = 'steady'; st.t = lerp(r(), S.steadyDur); st.since = 0; }
  }
  return { angle: wrap(angle), started };
}

// 32-point name of where the wind comes FROM (angle = direction it blows TOWARD, 0 = north, clockwise)
const PTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function windFromName(angle) {
  const deg = ((((angle + Math.PI) * 180 / Math.PI) % 360) + 360) % 360;
  return PTS[Math.round(deg / 45) % 8];
}
