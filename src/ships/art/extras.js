// Flags (ensign / jack / masthead pennants) geometry, crew figure geometry + crew material, lantern glow sprites.
// Waterline foam skirt: buildFoamGeometry(H), makeFoamMaterial() (userData.u: uSpeed and the hull's local sea
// surface). The wake astern is not part of the ship: it is foam of the sea itself (src/world/ocean/wakes.js).
import * as THREE from 'three';
import { GLOBAL, SEA_GLSL, NIGHT_SHIP, LAMP_VERT, LAMP_FRAG, LAMP_COL } from './materials.js';

// ---------------------------------------------------------------- flags
// hoists: [{ pos: Vector3, kind: 0 ensign | 1 pennant | 2 jack, L, H }]
export function buildFlagGeometry(hoists) {
  const pos = [], uv = [], aFlag = [], aKind = [], aGone = [], idx = [];   // aGone: sail damage at which the mast under the flag has fallen (2 = never)
  let n = 0;
  for (const h of hoists) {
    const NU = h.kind === 1 ? 12 : 14, NV = h.kind === 1 ? 1 : 6;
    const base = n;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU, v = j / NV;
      const down = h.lean ? v * h.H : 0;   // lean: how far fore or aft (and across) her staff goes for each metre down
      pos.push(h.pos.x + down * (h.lean?.x || 0), h.pos.y, h.pos.z + down * (h.lean?.z || 0));
      let Hh = h.H, vv = v;
      if (h.kind === 1) { Hh = h.H * (1 - 0.88 * u); }
      aFlag.push(u, vv, h.L, Hh);
      aKind.push(h.kind === 1 ? 1 : 0); aGone.push(h.gone ?? 2);
      if (h.kind === 1) uv.push(u, 0.296 - v * 0.29);
      else uv.push(u, 1 - v * 0.655);
      n++;
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a = base + j * (NU + 1) + i, b = a + 1, c = a + NU + 2, d = a + NU + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 0 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFlag', new THREE.Float32BufferAttribute(aFlag, 4));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(aKind, 1));
  g.setAttribute('aGone', new THREE.Float32BufferAttribute(aGone, 1));
  g.setIndex(idx);
  g.computeBoundingSphere(); g.boundingSphere.radius += 12;
  return g;
}

// ---------------------------------------------------------------- crew (figures: crewFigures.js)
// one material per ship (one shared program): the hull's uniforms `hu` carry her lanterns and her night fill, so that
// the men on deck are lit like the planks they stand on instead of being black shapes
export function makeCrewMaterial(hu) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLampA: hu.uLampA, uLampB: hu.uLampB, uLit: hu.uLit, uSea: hu.uSea, uNight: GLOBAL.uNight });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight; uniform float uSea;\n' + LAMP_FRAG)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float lp = lampPool(vLampA, uLampA.w, normal) + 0.8 * lampPool(vLampB, uLampB.w, normal);
  totalEmissiveRadiance += diffuseColor.rgb * uNight * uSea * (${LAMP_COL} * lp * 2.6 + vec3(0.10, 0.12, 0.17) * uLit); }`);
    sh.vertexShader = sh.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>
vLampA = (modelViewMatrix * vec4(uLampA.xyz, 1.0)).xyz - mvPosition.xyz;
vLampB = (modelViewMatrix * vec4(uLampB.xyz, 1.0)).xyz - mvPosition.xyz;`)
      .replace('#include <common>', '#include <common>\nattribute float aTint;' + LAMP_VERT)
      .replace('#include <color_vertex>', `
vColor = vec4(color, 1.0);
#ifdef USE_BATCHING_COLOR
  if (aTint > 0.5) vColor.rgb = getBatchingColor(getIndirectIndex(gl_DrawID)).rgb;
#endif`);
  };
  m.customProgramCacheKey = () => 'shipCrew_v4';
  return m;
}

// ---------------------------------------------------------------- lantern glow (additive sprites)
let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,230,170,1)'); g.addColorStop(0.18, 'rgba(255,190,110,0.55)'); g.addColorStop(0.5, 'rgba(255,140,60,0.12)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c); _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}
let _glowMat = null;
export function getGlowMaterial() {
  if (_glowMat) return _glowMat;
  _glowMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: glowTex() }, uNight: GLOBAL.uNight, uTime: GLOBAL.uTime, uGlowPx: { value: NIGHT_SHIP.glowPx } },
    vertexShader: /* glsl */`
      attribute float aSize; uniform float uNight; uniform float uTime; uniform float uGlowPx; varying float vA;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float flick = 0.9 + 0.1 * sin(uTime * 8.0 + position.x * 5.0);
        vA = (0.15 + 0.85 * uNight) * flick;
        gl_PointSize = max(aSize * (1.0 + 1.6 * uNight) * 900.0 / max(1.0, -mvPosition.z), uGlowPx * uNight);   // seen from afar or above: never under uGlowPx at night
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uTex; varying float vA;
      void main() { vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(t.rgb * t.a * vA * 2.2, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  return _glowMat;
}

// ---------------------------------------------------------------- waterline foam skirt (one transparent mesh)
// aF = (across: 0 at the hull .. 1 outer edge, bowness 0..1)
export function buildFoamGeometry(H) {
  const pos = [], aF = [], idx = [];
  const N = 64, y = 0.03;
  for (const side of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const s = Math.min(0.999, Math.max(0.001, i / N));
      const p = H.point(s, y, side);
      const f = H.frame(s, y, side);
      const nx = f.n.x, nz = f.n.z, nl = Math.hypot(nx, nz) || 1;
      const bow = Math.max(0, 1 - s / 0.25);
      const w = 0.7 + 1.6 * bow * bow + 0.4 * Math.max(0, (s - 0.85) / 0.15);
      const pin = H.point(s, 0.28, side);
      pos.push(pin.x - side * 0.02, 0.28, pin.z, p.x + (nx / nl) * w, -0.04, p.z + (nz / nl) * w);
      aF.push(0, bow, 1, bow);
    }
    for (let i = 0; i < N; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aF', new THREE.Float32BufferAttribute(aF, 2));
  g.setIndex(idx); g.computeBoundingSphere();
  return g;
}
export function makeFoamMaterial() {
  const m = new THREE.MeshBasicMaterial({ color: 0xf2f6f2, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  // uWP / uWQ / uWH: the hull's local sea surface (shipModel shares the hull's uniform objects): the skirt lies on the
  // wave, not on the ship's tilted frame.
  const u = { uSpeed: { value: 0 },
    uWP: { value: new THREE.Vector4(0, 0, 0, 1) }, uWQ: { value: new THREE.Vector4(0, -1, 1, 0) }, uWH: { value: new THREE.Vector4() } };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uTime: GLOBAL.uTime, uNight: GLOBAL.uNight });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 aF; varying vec2 vF; varying vec2 vFP;
${SEA_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vF = aF; vFP = position.xz;
{ // lay the foam on the sea: world height from the hull's local wave
  vec4 wq = modelMatrix * vec4(transformed, 1.0);
  wq.y = seaY(wq.xz) + mix(0.16, 0.04, step(0.5, aF.x));
  transformed = (inverse(modelMatrix) * wq).xyz;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uSpeed; uniform float uTime; uniform float uNight; varying vec2 vF; varying vec2 vFP;
float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + 1.0), f.x), f.y); }`)
      .replace('#include <alphatest_fragment>', `
float sp = clamp(uSpeed / 9.0, 0.0, 1.0);
float n = fn(vFP * 1.7 + vec2(0.0, uTime * 0.6)) * 0.6 + fn(vFP * 4.3 - vec2(uTime * 0.4, 0.0)) * 0.4;
// contact skirt: solid at the hull, breaking into lacy patches outward; thicker & livelier at the bow with speed
float edge = 1.0 - smoothstep(0.0, 1.0, vF.x);
float lace = smoothstep(0.35 + 0.4 * vF.x, 0.75 + 0.2 * vF.x, n + edge * 0.45);
float a = (edge * 0.55 + lace * 0.6) * (0.55 + 0.45 * vF.y * (0.4 + sp)) * (0.6 + 0.4 * sp);
a *= smoothstep(0.0, 0.08, vF.x) * 0.35 + 0.65;
diffuseColor.a *= clamp(a, 0.0, 0.9);
diffuseColor.rgb *= mix(1.0, 0.12, uNight) * (0.88 + 0.12 * n);
#include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'shipFoam_v5';
  return m;
}
