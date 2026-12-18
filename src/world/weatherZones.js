// Moving weather cells over the sea, separate from the global sky weather
// (src/world/sky/weather.js, ?weather=storm):
//   squall  white cumulus with a rain curtain; ships under its lee (downwind half, + a margin) get a speed boost
//   storm   large dark cell; a fast ring on its edge (strong wind) but the eye wall tears hull and canvas, slows
// Cells drift with game.wind and are re-seeded upwind when they leave the map.
// each cell also has a life (WEATHER.squallLife / stormLife, real seconds); once spent, it is re-seeded
// elsewhere out of the player's sight, so the weather map renews several times per calendar day (240 s). The sky's
// global weather (sky.setWeather) is directed from here: storm overhead -> 'storm', squall -> 'cloudy', otherwise a
// clear/cloudy cycle every WEATHER.skyCycle seconds (only with the auto-advancing sky, without ?weather=).
// API: game.weatherZones (system) · zones [{ kind, x, z, r, vx, vz }] · at(x, z) -> { kind, speedF, dmg } ·
//      ship.weatherSpeedF (written here, read in Ship._step) · ship.weatherKind ('squall'|'storm-edge'|'storm-eye'|null)
// Living weather (this.live: normal play; off with ?shot= / ?weather= and under automation unless ?weatherlive=1):
//   force      game.windForce { speed, base, label 'calm'|'breeze'|'fresh'|'gale', beaufort, text } and game.wind.target
//              (m/s at the player: the region's breeze from ./windForce.js, freshened by a squall, a gale in a storm's
//              ring, a storm in its eye wall, light airs in its calm centre); sky.js eases game.wind.speed and the sea to it
//   forming    a spent cell often forms again 3-5 km from the player (storms upwind, in the windiest region) and builds
//              up from a small cloud (zn.grow 0..1, zn.r = effective radius, zn.R = full radius)
//   warning    a storm whose edge comes within WEATHER.warnR (× 1.5 / × 2 with the barometer) is called once
//              ('notify' key 'storm-warn', event 'weather:storm-warning'), the sky loads (cloudy) ahead of it;
//              stormNear = the storm in warning range (hints: 'storm')
//   eye        the wall's damage grows toward its outer face and the ship is carried round the cell (stormDrift);
//              the centre (stormCalmR) is calm: kind 'storm-calm', no damage
//   visibility mist 0..1 / visibility (1 - 0.6 × mist) around the player: fog (sky.js), nameplates, lookout range
// Draw calls: 2 (instanced billboard puffs + instanced rain curtains). Map: worldMap draws `zones`.
import * as THREE from 'three';
import { HALF_WORLD, wrapAngle } from '../core/constants.js';
import { mulberry32 } from '../core/rng.js';
import { createWindShift, stepWindShift, windFromName } from './windShift.js';
import { baseWind, forceOf, WIND_FORCE } from './windForce.js';

export const WEATHER = {
  // wind shift: settings and model in ./windShift.js (WIND_SHIFT): steady spells of 3-7 min with a gentle wander,
  // then a clear-cut shift of 30-90° over 20-60 s (also brought by a squall), announced on the HUD.
  squalls: 7, storms: 2,
  squallR: [260, 420], stormR: [750, 1050],
  squallDrift: 9, stormDrift: 5,      // m/s
  squallBoost: 0.28,                   // +28 % top speed under a squall's lee
  stormEdgeBoost: 0.42,                // +42 % in the fast ring (0.55–1.05 r)
  stormEyeR: 0.42,                     // eye wall inside this fraction of r
  stormEyeSpeed: 0.8,                  // speed ×0.8 in the eye wall
  stormHullDmg: 0.006,                 // share of hullMax lost per second at the worst of the eye wall (0,6 %/s, below R repairs 2 %/s)
  stormSailDmg: 0.004,                 // sail integrity /s at the worst of the eye wall (R repairs 2,4 %/s)
  stormCalmR: 0.13,                    // the very centre of the eye (this fraction of r) falls calm: no damage, light airs
  stormDrift: 1.6,                     // m/s: the eye wall's winds push a ship round the cell (its spin), across her course
  stormFloor: 0.12,                    // the storm alone never takes a hull below 12 %
  squallLife: [110, 240], stormLife: [300, 600],   // s before a cell is renewed elsewhere
  renewAway: 2600,                     // only renewed when its edge is farther than this from the player (m)
  skyCycle: [45, 100],                 // s between two clear/cloudy draws of the sky (open sea)
  skyCloudy: 0.45,                     // chance of a cloudy sky at each draw
  // living weather (off in showcases and under automation unless ?weatherlive=1)
  grow: { squall: 45, storm: 150 },    // s for a renewed cell to build up from a small cloud to its full size
  nearRenew: { squall: 0.55, storm: 0.45 },   // chance a spent cell forms again within reach of the player (else anywhere)
  nearRing: { squall: [2900, 4600], storm: [3600, 5600] },   // m from the player (storms: on his upwind side, they drift to him)
  warnR: 2000,                         // m from a storm's edge at which the lookout calls it (barometer: × 1.5 / × 2, earlier)
  skyLoad: 1.1,                        // the sky loads (cloudy) when a storm's edge is within this × warnR
  mist: { squall: 0.45, 'storm-edge': 0.6, 'storm-eye': 0.9, 'storm-calm': 0.35 },   // visibility loss (0..1) under each
};
const PUFFS = { squall: 11, storm: 28 };
const ALT = { squall: [150, 210], storm: [170, 260] };

function puffTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), rnd = mulberry32(911);
  for (let i = 0; i < 26; i++) {
    const r = S * (0.12 + rnd() * 0.16), a = rnd() * Math.PI * 2, d = rnd() * S * 0.24;
    const cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d * 0.7;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    // firm-edged lobes (heaped cumulus) rather than airbrushed blobs
    g.addColorStop(0, 'rgba(255,255,255,0.7)'); g.addColorStop(0.62, 'rgba(255,255,255,0.5)'); g.addColorStop(0.85, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const PUFF_VS = /* glsl */`
  varying vec2 vUv; varying vec3 vCol; varying float vFade; varying float vShade;
  void main() {
    vUv = uv;
    vCol = instanceColor;
    vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float s = length(instanceMatrix[0].xyz);
    c.xy += position.xy * s;
    vShade = 0.72 + 0.28 * (position.y + 0.5);     // lit tops, grey bellies
    vFade = smoothstep(9000.0, 4500.0, -c.z) * smoothstep(20.0, 160.0, -c.z);
    gl_Position = projectionMatrix * c;
  }`;
const PUFF_FS = /* glsl */`
  uniform sampler2D uMap; uniform vec3 uTint; uniform float uLight;
  varying vec2 vUv; varying vec3 vCol; varying float vFade; varying float vShade;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    // the dimmer the light, the more the puff melts into the sky colour (no white blobs on a night horizon)
    vec3 col = mix(vCol * vShade * uLight, uTint, 0.28 + 0.6 * (1.0 - uLight));
    float a = t.a * vFade * 0.95;
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;
const RAIN_VS = /* glsl */`
  varying vec2 vUv; varying float vFade; varying float vDark; varying float vFacing;
  void main() {
    vUv = uv; vDark = instanceColor.r;
    vec4 c = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    // cylinder seen edge-on reads as a hard glassy band: fade the grazing walls (soft, veil-like curtain)
    vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
    vFacing = abs(dot(n, normalize(-c.xyz)));
    vFade = smoothstep(8000.0, 3500.0, -c.z);
    gl_Position = projectionMatrix * c;
  }`;
const RAIN_FS = /* glsl */`
  uniform float uTime; uniform vec3 uTint; uniform float uLight;
  varying vec2 vUv; varying float vFade; varying float vDark; varying float vFacing;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    // painterly rain veil: slanted, wind-blown smears of varying density (no regular columns), soft top and foot
    vec2 p = vec2(vUv.x * 46.0 + vUv.y * 2.2, vUv.y * 3.0);
    float big = vnoise(vec2(vUv.x * 7.0 + uTime * 0.03, vUv.y * 1.4 - uTime * 0.05));        // drifting sheets
    float mid = vnoise(p + vec2(0.0, uTime * 0.9));                                             // falling smears
    float fine = vnoise(vec2(p.x * 3.0, p.y * 0.6 + uTime * 2.2));                              // streak texture
    float dens = smoothstep(0.25, 0.85, big) * (0.55 + 0.45 * mid) * (0.75 + 0.25 * fine);
    float edge = smoothstep(0.05, 0.6, vFacing);
    float a = (0.05 + 0.11 * vDark) * dens * edge * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.62, vUv.y) * vFade;
    if (a < 0.003) discard;
    vec3 col = mix(vec3(0.70, 0.74, 0.79), vec3(0.26, 0.29, 0.34), vDark);
    gl_FragColor = vec4(mix(col, uTint, 0.3) * uLight, a);
    #include <colorspace_fragment>
  }`;

export class WeatherZones {
  constructor(game) {
    this.game = game;
    this.rnd = mulberry32((+game.params?.get?.('seed') || 7) * 131 + 17);
    this.rndLife = mulberry32((+game.params?.get?.('seed') || 7) * 977 + 5);   // own stream (cell layout unchanged)
    this.rndWind = mulberry32((+game.params?.get?.('seed') || 7) * 331 + 61);  // wind shift: own stream, doesn't touch cell layout
    this._wind = createWindShift(this.rndWind);   // wind shift state (./windShift.js)
    this._seed = (+game.params?.get?.('seed') || 7);
    const P = game.params?.get?.bind(game.params);
    // living weather (force, cells forming near the player, warnings): off in showcases / forced weather and under
    // automation (scripted tests rely on a steady world) unless ?weatherlive=1
    this.live = !(P?.('shot') || P?.('weather')) && (!(typeof navigator !== 'undefined' && navigator.webdriver) || !!P?.('weatherlive'));
    this.mist = 0;            // 0..1 visibility loss around the player (fog, labels, lookout); read by sky.js, nameplates, discoveries
    this.visibility = 1;      // 1 - 0.6 × mist
    game.windForce = { speed: 9, base: 9, label: 'breeze', beaufort: 5, text: 'fresh breeze' };
    this.zones = [];
    for (let i = 0; i < WEATHER.squalls; i++) this.zones.push(this._make('squall'));
    for (let i = 0; i < WEATHER.storms; i++) this.zones.push(this._make('storm'));
    this._buildMeshes();
    this._fx = 0; this._last = new Map();
  }

  _make(kind, x, z) {
    const R = kind === 'storm' ? WEATHER.stormR : WEATHER.squallR, rnd = this.rnd;
    const lim = HALF_WORLD * 0.85;
    const zn = { kind, R: R[0] + rnd() * (R[1] - R[0]), grow: 1, x: x ?? (rnd() * 2 - 1) * lim, z: z ?? (rnd() * 2 - 1) * lim,
      seed: Math.floor(rnd() * 1e6), spin: rnd() < 0.5 ? -1 : 1, wob: rnd() * 10 };
    zn.r = zn.R;
    zn.life = this._life(kind) * this.rndLife();   // staggered at start
    return zn;
  }
  _life(kind) { const L = kind === 'storm' ? WEATHER.stormLife : WEATHER.squallLife; return L[0] + this.rndLife() * (L[1] - L[0]); }
  // a spent cell dissolves out of sight and forms again somewhere else on the map
  // live weather: it forms out of sight but within reach (storms upwind, so they come down on the player and can be
  // seen building), grows from a small cloud, and storms prefer the windy regions (WIND_FORCE field)
  _renew(zn) {
    const p = this.game.player?.position, lim = HALF_WORLD * 0.85, r = this.rndLife, live = this.live;
    const near = live && p && r() < WEATHER.nearRenew[zn.kind], w = this.game.wind || { angle: 0 };
    let best = null, bw = -1;
    for (let k = 0; k < 8; k++) {
      let x, z;
      if (near) {
        const ring = WEATHER.nearRing[zn.kind], d = ring[0] + r() * (ring[1] - ring[0]);
        const a = zn.kind === 'storm' ? w.angle + Math.PI + (r() - 0.5) * 1.6 : r() * Math.PI * 2;   // storms upwind
        x = Math.max(-lim, Math.min(lim, p.x + Math.sin(a) * d)); z = Math.max(-lim, Math.min(lim, p.z - Math.cos(a) * d));
      } else { x = (r() * 2 - 1) * lim; z = (r() * 2 - 1) * lim; }
      if (p && Math.hypot(x - p.x, z - p.z) - zn.R <= WEATHER.renewAway) continue;
      const bwk = zn.kind === 'storm' && live ? baseWind(x, z, this._t || 0, this._seed, w.angle) : r();
      if (bwk > bw) { bw = bwk; best = [x, z]; }
      if (zn.kind !== 'storm' || !live) break;
    }
    if (best) { zn.x = best[0]; zn.z = best[1]; if (live) zn.grow = 0; }
    zn.life = this._life(zn.kind);
    zn.warned = false;
  }
  // a cell that drifted off the map comes back on the upwind edge
  _reseed(zn) {
    const w = this.game.wind || { angle: 0 };
    const dx = Math.sin(w.angle), dz = -Math.cos(w.angle), lim = HALF_WORLD * 0.9;
    const side = (this.rnd() * 2 - 1) * lim;
    zn.x = -dx * lim + -dz * side; zn.z = -dz * lim + dx * side;
    zn.x = Math.max(-lim, Math.min(lim, zn.x)); zn.z = Math.max(-lim, Math.min(lim, zn.z));
  }

  _buildMeshes() {
    const g = this.game;
    let nP = 0; for (const z of this.zones) nP += PUFFS[z.kind];
    const quad = new THREE.PlaneGeometry(1, 1);
    this.puffMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: puffTexture() }, uTint: { value: new THREE.Color(0.8, 0.82, 0.85) }, uLight: { value: 1 } },
      vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false,
    });
    this.puffs = new THREE.InstancedMesh(quad, this.puffMat, nP);
    this.puffs.frustumCulled = false; this.puffs.renderOrder = 2; this.puffs.name = 'weather:puffs';
    // puff layout per zone (local offsets), fixed
    this._puffLocal = [];
    const col = new THREE.Color();
    let k = 0;
    for (const zn of this.zones) {
      const r = mulberry32(zn.seed), n = PUFFS[zn.kind], A = ALT[zn.kind];
      for (let i = 0; i < n; i++, k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * zn.r * (zn.kind === 'storm' ? 0.85 : 0.6);
        const size = zn.r * (zn.kind === 'storm' ? 0.42 : 0.55) * (0.6 + r() * 0.6);
        this._puffLocal.push({ zn, ox: Math.cos(a) * d, oz: Math.sin(a) * d, y: A[0] + r() * (A[1] - A[0]) + (1 - d / zn.r) * 40, size });
        const v = zn.kind === 'storm' ? 0.34 + r() * 0.16 : 0.92 + r() * 0.08;
        this.puffs.setColorAt(k, col.setRGB(v, v * 1.01, v * 1.04));
      }
    }
    this.puffs.instanceColor.needsUpdate = true;
    g.scene.add(this.puffs);

    const cyl = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true); cyl.translate(0, 0.5, 0);
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTint: this.puffMat.uniforms.uTint, uLight: this.puffMat.uniforms.uLight },
      vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.rain = new THREE.InstancedMesh(cyl, this.rainMat, this.zones.length);
    this.rain.frustumCulled = false; this.rain.renderOrder = 1; this.rain.name = 'weather:rain';
    this.zones.forEach((zn, i) => this.rain.setColorAt(i, col.setRGB(zn.kind === 'storm' ? 1 : 0, 0, 0)));
    this.rain.instanceColor.needsUpdate = true;
    g.scene.add(this.rain);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  // effect of the weather at a point: speed multiplier, eye-wall damage (0..1), local wind (m/s, null = the region's)
  // and the cell that drives it (for the drift round a storm). Calm centre of a storm: kind 'storm-calm'.
  at(x, z) {
    const w = this.game.wind || { angle: 0 };
    const wx = Math.sin(w.angle), wz = -Math.cos(w.angle);
    let speedF = 1, kind = null, dmg = 0, wind = null, cell = null, depth = 0;
    for (const zn of this.zones) {
      const dx = x - zn.x, dz = z - zn.z, d2 = dx * dx + dz * dz;
      if (d2 > zn.r * zn.r * 2.6 || zn.grow < 0.35) continue;   // a cloud still building has no effect yet
      if (zn.kind === 'squall') {
        // the lee: a disc shifted downwind; boost fades toward its rim
        const lx = dx - wx * zn.r * 0.45, lz = dz - wz * zn.r * 0.45;
        const e = Math.sqrt(lx * lx + lz * lz) / (zn.r * 1.1);
        if (e < 1) { const q = Math.min(1, (1 - e) * 2.2), f = 1 + WEATHER.squallBoost * q;
          if (f > speedF && !/^storm/.test(kind || '')) { speedF = f; kind = 'squall'; depth = q; wind = WIND_FORCE.squall * q; cell = zn; } }
      } else {
        const e = Math.sqrt(d2) / zn.r;
        if (e < WEATHER.stormCalmR) { speedF = 1; kind = 'storm-calm'; dmg = 0; wind = WIND_FORCE.stormCentre; depth = 1; cell = zn; break; }
        if (e < WEATHER.stormEyeR) {
          // the wall bites hardest a little inside its outer face, easing toward the calm centre
          const u = (e - WEATHER.stormCalmR) / (WEATHER.stormEyeR - WEATHER.stormCalmR);
          speedF = Math.min(speedF, WEATHER.stormEyeSpeed); kind = 'storm-eye'; dmg = Math.min(1, 0.35 + 1.1 * u); wind = WIND_FORCE.stormWall; depth = 1; cell = zn; break;
        }
        if (e < 1.05) {
          const q = Math.min(1, (e - WEATHER.stormEyeR) / 0.15) * Math.min(1, (1.05 - e) / 0.12);
          const f = 1 + WEATHER.stormEdgeBoost * q;
          if (f >= speedF || kind === 'squall') { speedF = f; kind = 'storm-edge'; depth = q; wind = WIND_FORCE.stormRing * (0.55 + 0.45 * q); cell = zn; }
        }
      }
    }
    return { speedF, kind, dmg, wind, cell, depth };
  }

  update(dt, t) {
    const g = this.game;
    if (!(dt > 0)) return;
    const w = g.wind || { angle: 0, speed: 9 };
    const wx = Math.sin(w.angle), wz = -Math.cos(w.angle), lim = HALF_WORLD * 0.95;
    for (const zn of this.zones) {
      const v = zn.kind === 'storm' ? WEATHER.stormDrift : WEATHER.squallDrift;
      zn.wob += dt * 0.05;
      const cx = Math.sin(zn.wob) * 0.35, cz = Math.cos(zn.wob * 0.8) * 0.35;   // slow meander across the wind
      zn.vx = (wx + -wz * cx) * v; zn.vz = (wz + wx * cz) * v;
      zn.x += zn.vx * dt; zn.z += zn.vz * dt;
      if (Math.abs(zn.x) > lim || Math.abs(zn.z) > lim) this._reseed(zn);
      if (zn.grow < 1) zn.grow = Math.min(1, zn.grow + dt / WEATHER.grow[zn.kind]);
      zn.r = zn.R * (0.25 + 0.75 * zn.grow * zn.grow * (3 - 2 * zn.grow));
      zn.life -= dt;
      if (zn.life <= 0) {
        const pp = g.player?.position;
        if (!pp || Math.hypot(zn.x - pp.x, zn.z - pp.z) - zn.r > WEATHER.renewAway) this._renew(zn);
      }
    }
    this._t = (this._t || 0) + dt;
    this._skyDirector(dt);
    this._windShift(dt);
    // ship effects (every frame, cheap: ~9 cells × ~20 ships)
    for (const s of g.ships) {
      if (!s.alive || s.sinking) continue;
      const fx = this.at(s.position.x, s.position.z);
      s.weatherSpeedF = (s.weatherSpeedF ?? 1) + (fx.speedF - (s.weatherSpeedF ?? 1)) * Math.min(1, dt * 0.8);
      s.weatherKind = fx.kind;
      if (fx.dmg && g.mode === 'sail') {
        const floor = s.hullMax * WEATHER.stormFloor;
        const bk = (s.isPlayer ? (g.fortune?.fx.stormMul ?? 1) : 1) * fx.dmg;   // barometer, depth in the wall
        if (s.hull > floor) s.hull = Math.max(floor, s.hull - WEATHER.stormHullDmg * s.hullMax * bk * dt);
        s.sails = Math.max(0.2, s.sails - WEATHER.stormSailDmg * bk * dt);
        // the wall's winds carry the ship round the cell (its spin), across her course
        const zn = fx.cell, rx = s.position.x - zn.x, rz = s.position.z - zn.z, d = Math.hypot(rx, rz) || 1;
        if (this.live && s.position?.x != null) { s.position.x += -rz / d * zn.spin * WEATHER.stormDrift * dt; s.position.z += rx / d * zn.spin * WEATHER.stormDrift * dt; }
      }
      if (s.isPlayer) { this._notify(s, fx.kind); this._playerWeather(dt, s, fx); }
    }
    this._updateMeshes(t);
  }

  // the global sky follows the weather around the player, and changes on its own in open sea
  _skyDirector(dt) {
    const g = this.game, sky = g.sky, p = g.player?.position;
    if (!sky?.autoAdvance || !p || g.mode !== 'sail' || g.params?.get?.('weather')) return;
    this._skyT = (this._skyT ?? 0) - dt;
    if (this._skyT > 0) return;
    this._skyT = 1;
    this._baseT = (this._baseT ?? 0) - 1;
    if (this._baseT <= 0 || !this._base) {
      const C = WEATHER.skyCycle;
      this._baseT = C[0] + this.rndLife() * (C[1] - C[0]);
      this._base = this.rndLife() < WEATHER.skyCloudy ? 'cloudy' : 'clear';
    }
    let want = this._base;
    for (const zn of this.zones) {
      const d = Math.hypot(zn.x - p.x, zn.z - p.z) / zn.r;
      if (zn.kind === 'storm' && d < 1.5) { want = 'storm'; break; }
      if (zn.kind === 'storm' && this.live && (d - 1) * zn.r < WEATHER.warnR * WEATHER.skyLoad) want = 'cloudy';   // the sky loads ahead of it
      if (zn.kind === 'squall' && d < 1.3) want = 'cloudy';
    }
    if (want !== sky.weather) sky.setWeather(want);
  }

  // wind shift (./windShift.js): steady spells with a gentle wander, then clear-cut shifts of 30-90° over 20-60 s,
  // announced by the lookout; a squall reaching the player may bring one. No preferred direction in the long run.
  // Off outside normal sailing and in showcase scenes (`?shot=`, `?weather=`), which set game.wind.angle themselves,
  // and under automation (scripted tests rely on a fixed wind) unless `?windshift=1`.
  _windShift(dt) {
    const g = this.game, P = g.params?.get?.bind(g.params);
    if (!g.wind || g.mode !== 'sail' || P?.('shot') || P?.('weather') || (navigator.webdriver && !P?.('windshift'))) return;
    const o = stepWindShift(this._wind, Math.min(dt, 0.25), g.wind.angle, { squall: g.player?.weatherKind === 'squall' });
    g.wind.angle = o.angle;
    if (o.started) {
      const to = windFromName(o.angle + o.started.delta), verb = o.started.delta > 0 ? 'veering' : 'backing';
      g.events?.emit('notify', { text: `Wind's ${verb}! She'll come round to the ${to}.`, kind: 'info', topic: 'weather', key: 'wind-shift' });
    }
  }

  // around the player: wind force (game.windForce, game.wind.target for the sky), visibility (mist), storm warnings
  _playerWeather(dt, p, fx) {
    const g = this.game;
    // visibility: eased so a squall's curtain closes in over a few seconds
    const m = Math.max((WEATHER.mist[fx.kind] || 0) * (fx.kind === 'squall' || fx.kind === 'storm-edge' ? 0.4 + 0.6 * fx.depth : 1), (g.sky?.rainIntensity || 0) * 0.3);
    this.mist += (m - this.mist) * Math.min(1, dt * 0.35);
    this.visibility = 1 - 0.6 * this.mist;
    if (!this.live || g.mode !== 'sail') { if (this.live === false) g.wind.target = null; return; }
    // wind force: the region's breeze, freshened or replaced by the cell overhead
    const base = baseWind(p.position.x, p.position.z, this._t, this._seed, g.wind.angle);
    let ms = base;
    if (fx.kind === 'squall') ms = base + fx.wind;
    else if (fx.kind === 'storm-calm') ms = fx.wind;
    else if (fx.kind) ms = Math.max(base, fx.wind);
    const F = g.windForce, was = F.label;
    F.base = base; F.speed = ms; Object.assign(F, forceOf(g.wind.speed));
    g.wind.target = ms;
    // the crew remarks on a calm or a gale setting in (not under a cell, which has its own message)
    if (!fx.kind && F.label !== was && (F.label === 'calm' || F.label === 'gale') && (this._fT ?? -999) < this._t - 90) {
      this._fT = this._t;
      g.events?.emit('notify', { text: F.label === 'calm' ? 'The wind falls away: light airs, she barely makes way.' : 'The wind is rising to a gale!', kind: 'info', topic: 'weather', key: 'wind-force' });
    }
    // storms forming / coming: the lookout (or the barometer, earlier) calls them while there is time to choose
    const lvl = g.fortune?.fx?.stormMul == null ? 0 : g.fortune.fx.stormMul < 0.5 ? 2 : g.fortune.fx.stormMul < 1 ? 1 : 0;
    const warnR = WEATHER.warnR * [1, 1.5, 2][lvl];
    this.stormNear = null;
    for (const zn of this.zones) {
      if (zn.kind !== 'storm') continue;
      const dx = zn.x - p.position.x, dz = zn.z - p.position.z, d = Math.hypot(dx, dz), edge = d - zn.R;
      if (edge < warnR) this.stormNear = zn;
      if (zn.warned && edge > warnR + 1500) zn.warned = false;
      if (zn.warned || edge > warnR || edge < 0 || /^storm/.test(fx.kind || '')) continue;
      zn.warned = true;
      const from = windFromName(Math.atan2(dx, -dz) + Math.PI), dist = Math.round(Math.max(0, edge) / 100) * 100;
      const text = lvl ? `The barometer is falling: a storm ${zn.grow < 1 ? 'is building' : 'lies'} to the ${from}, ${dist.toLocaleString('en-GB')} m off.`
        : `Lookout: “Black sky to the ${from}! A storm's ${zn.grow < 1 ? 'brewing' : 'coming'}.”`;
      g.events?.emit('notify', { text, kind: 'bad', topic: 'weather', key: 'storm-warn' });
      g.events?.emit('weather:storm-warning', { x: zn.x, z: zn.z, edge, from });
    }
  }

  _notify(s, kind) {
    if (kind === this._pk) return;
    this._pk = kind;
    const msg = { squall: ['Squall to leeward: the breeze freshens!', 'good'], 'storm-edge': ['Edge of the storm: a fair wind, she flies!', 'good'], 'storm-eye': ['In the eye wall of the storm: the hull is suffering!', 'bad'], 'storm-calm': ['The eye of the storm: an eerie calm. Brace for the far wall!', 'info'] }[kind];
    if (msg && this.game.mode === 'sail') this.game.events?.emit('notify', { text: msg[0], kind: msg[1], topic: 'weather', key: 'weather' });
  }

  _updateMeshes(t) {
    const m = this._m, p = this._p, s = this._s, q = this._q;
    this._puffLocal.forEach((pl, i) => {
      const zn = pl.zn, a = t * 0.01 * zn.spin * (zn.kind === 'storm' ? 1.6 : 0.4);
      const ca = Math.cos(a), sa = Math.sin(a), k = zn.r / zn.R;   // a cell still building is smaller
      p.set(zn.x + (pl.ox * ca - pl.oz * sa) * k, pl.y, zn.z + (pl.ox * sa + pl.oz * ca) * k);
      s.setScalar(pl.size * (0.4 + 0.6 * k));
      this.puffs.setMatrixAt(i, m.compose(p, q, s));
    });
    this.puffs.instanceMatrix.needsUpdate = true;
    this.zones.forEach((zn, i) => {
      const rr = zn.r * (zn.kind === 'storm' ? 0.8 : 0.5);
      const w = this.game.wind || { angle: 0 };
      p.set(zn.x + Math.sin(w.angle) * zn.r * 0.15, -2, zn.z - Math.cos(w.angle) * zn.r * 0.15);
      s.set(rr, ALT[zn.kind][0] + 10, rr);
      this.rain.setMatrixAt(i, m.compose(p, q, s));
    });
    this.rain.instanceMatrix.needsUpdate = true;
    this.rainMat.uniforms.uTime.value = t;
    // tint toward the fog colour and dim at night (cheap: read the scene fog / sun if present)
    const fog = this.game.scene.fog?.color;
    if (fog) this.puffMat.uniforms.uTint.value.copy(fog);
    const sun = this.game.sky?.sunDir?.y ?? this.game.sky?.sunElevation;
    if (typeof sun === 'number') this.puffMat.uniforms.uLight.value = Math.max(0.12, Math.min(1, 0.45 + sun * 2));
    const show = this.game.mode !== 'port' && this.game.mode !== 'duel';
    this.puffs.visible = this.rain.visible = show;
  }
}
