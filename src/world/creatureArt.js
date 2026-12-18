// 3D art of the legendary creatures (src/game/creatures.js). Loaded by a dynamic import on the first appearance of a
// creature in a session: nothing of it is fetched, built or compiled before.
// Technique: "chain skinning". Each creature is ONE mesh (one draw call, one program per kind) whose vertices are
// bound to a chain of control points that the CPU moves every frame (uniforms uP: world position + girth, uS: side
// vector). The vertex shader follows the chain with a Catmull-Rom spline and builds a frame (tangent, side, up) at
// each vertex, so the bodies bend, coil, arch and rear smoothly with no bones and no per-frame geometry upload.
// The same chain points give the cannonballs their hit spheres (game.creatures.hitSegment), so what is hit is what
// is seen. Colours are baked per vertex (mottling, belly, scars, suckers); eyes glow faintly (aGlow → emissive).
//   new CreatureArt(game) · art.prepare(kind) → Promise (built + compiled) · art.chain(kind) → { P, S, n, chains }
//   art.show(kind, on) · art.flush(kind) (uploads the chain) · art.counts() → { meshes, triangles }
// Kinds: kraken (mantle + 8 arms, 4 + 8×7 points), serpent (32 points), whale (14 points).
import * as THREE from 'three';
import { precompile } from '../core/precompile.js';

const TAU = Math.PI * 2;
export const LAYOUT = {
  kraken: { n: 60, chains: [[0, 4], ...Array.from({ length: 8 }, (_, k) => [4 + k * 7, 7])] },
  serpent: { n: 32, chains: [[0, 32]] },
  whale: { n: 14, chains: [[0, 14]] },
};

// ---------------- procedural colour noise (deterministic) ----------------
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.3, y * 2.3) * 0.3 + vnoise(x * 5.1, y * 5.1) * 0.15;
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

// ---------------- geometry builder ----------------
class Builder {
  constructor() { this.off = []; this.nrm = []; this.ch = []; this.col = []; this.glow = []; this.idx = []; this.n = 0; }
  v(chain, t, off, nrm, col, glow = 0) {
    this.ch.push(chain[0], chain[1], t); this.off.push(...off); this.nrm.push(...nrm); this.col.push(...col); this.glow.push(glow);
    return this.n++;
  }
  // a tube along a chain: rings from t0 to t1 (chain index units), seg sides, profile(u) → [rx, ry], colour(u, a, side)
  tube(chain, t0, t1, rings, seg, profile, colour, { glow = 0 } = {}) {
    const base = this.n;
    for (let r = 0; r < rings; r++) {
      const u = r / (rings - 1), t = t0 + (t1 - t0) * u, [rx, ry] = profile(u);
      for (let s = 0; s <= seg; s++) {
        const a = s / seg * TAU, ca = Math.cos(a), sa = Math.sin(a);
        const nx = ca / Math.max(0.05, rx), ny = sa / Math.max(0.05, ry), nl = Math.hypot(nx, ny) || 1;
        this.v(chain, t, [ca * rx, sa * ry, 0], [nx / nl, ny / nl, 0], colour(u, a, sa), glow);
      }
    }
    for (let r = 0; r < rings - 1; r++) for (let s = 0; s < seg; s++) {
      const a = base + r * (seg + 1) + s, b = a + seg + 1;
      this.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  // a flat fin (double-sided material): points [side, up, fwd] at chain index t
  fin(chain, t, pts, col, tOff = null) {
    const [a, b, c] = pts, e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    const i = pts.map((p, k) => this.v(chain, tOff ? tOff[k] : t, p, [n[0] / l, n[1] / l, n[2] / l], Array.isArray(col[0]) ? col[k] : col));
    this.idx.push(i[0], i[1], i[2]);
  }
  // a small ellipsoid (eye, sucker, barnacle) at offset o of chain index t
  blob(chain, t, o, r, col, glow = 0, seg = 8) {
    const base = this.n, rings = Math.max(4, seg >> 1);
    for (let i = 0; i <= rings; i++) {
      const th = i / rings * Math.PI, st = Math.sin(th), ct = Math.cos(th);
      for (let j = 0; j <= seg; j++) {
        const ph = j / seg * TAU, n = [st * Math.cos(ph), st * Math.sin(ph), ct];
        this.v(chain, t, [o[0] + n[0] * r[0], o[1] + n[1] * r[1], o[2] + n[2] * r[2]], n, col, glow);
      }
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * (seg + 1) + j, b = a + seg + 1;
      this.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.off, 3));   // local offsets (side, up, fwd)
    g.setAttribute('aNrm', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aCh', new THREE.Float32BufferAttribute(this.ch, 3));         // chain start, chain length, t
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }
}

// ---------------- the three creatures ----------------
function krakenGeo() {
  const B = new Builder(), M = [0, 4];
  const top = hex(0x5a1830), deep = hex(0x2a0a1c), pale = hex(0xd99a9a), spot = hex(0x8c3a3a);
  B.tube(M, 0, 3, 22, 26, u => { const k = Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.92)), 0.6); return [6.6 * k + 0.2, 6.0 * k + 0.2]; },
    (u, a) => { const n = fbm(u * 7 + Math.cos(a) * 2, Math.sin(a) * 3); return mix3(mix3(deep, top, 0.4 + u * 0.6), spot, n > 0.62 ? 0.7 : 0); });
  // eyes: great pale-gold orbs with a slit pupil, low on the mantle
  for (const s of [-1, 1]) {
    B.blob(M, 0.55, [s * 5.6, 1.2, 1.6], [1.5, 1.4, 1.5], hex(0xe8c860), 0.9, 12);
    B.blob(M, 0.55, [s * 6.75, 1.2, 1.75], [0.35, 1.05, 0.5], hex(0x120608), 0);
  }
  for (let k = 0; k < 8; k++) {
    const A = [4 + k * 7, 7];
    B.tube(A, 0, 6, 26, 10, u => { const r = 1.9 * Math.pow(1 - u, 0.85) + 0.12; return [r, r * 0.92]; },
      (u, a, sa) => { const belly = sa < -0.2 ? 1 : 0, n = fbm(u * 12 + k, a); return belly ? mix3(pale, hex(0xf0c4b8), n) : mix3(deep, top, 0.5 + n * 0.5); });
    // suckers along the inner face (-up)
    for (let j = 0; j < 9; j++) { const t = 0.4 + j * 0.62, r = (1.9 * Math.pow(1 - t / 6, 0.85) + 0.12); B.blob(A, t, [0, -r * 0.92, 0], [r * 0.42, r * 0.18, r * 0.42], hex(0xf4d6c8), 0, 6); }
  }
  return B.geometry();
}
function serpentGeo() {
  const B = new Builder(), C = [0, 32];
  const back = hex(0x163d3f), scale = hex(0x2a6a64), belly = hex(0xd8c48a), frill = hex(0xa3202a), frillT = hex(0xe0663a);
  // tail (u = 0) → head (u = 1)
  const prof = u => {
    if (u > 0.93) { const k = (1 - u) / 0.07; return [1.25 * Math.pow(k, 0.45) + 0.05, 1.05 * Math.pow(k, 0.55) + 0.05]; }   // snout
    if (u > 0.86) return [1.35, 1.2];                                    // head
    if (u > 0.8) return [1.05, 1.0];                                     // neck
    const k = Math.sin(Math.PI * Math.min(1, u / 0.8 * 0.85 + 0.15)); return [1.9 * k + 0.08, 1.7 * k + 0.08];
  };
  B.tube(C, 0, 31, 120, 14, prof, (u, a, sa) => {
    if (sa < -0.35) return mix3(belly, hex(0xb59a5c), fbm(u * 40, a) * 0.6);
    const n = fbm(u * 60 + Math.cos(a) * 3, Math.sin(a) * 3), ring = Math.abs(Math.sin(u * 90)) > 0.9 ? 0.5 : 0;
    return mix3(mix3(back, scale, n), hex(0x0b2224), ring);
  });
  // dorsal crest: crimson sail-fins along the back, bigger at the head (a frill)
  for (let j = 2; j < 30; j++) {
    const u = j / 31, [, ry] = prof(u), h = (u > 0.8 ? 3.4 : 1.2 + 1.1 * Math.sin(Math.PI * u)) * (u > 0.93 ? 0 : 1);
    if (h <= 0) continue;
    B.fin(C, j, [[0, ry * 0.9, -0.9], [0, ry * 0.9, 0.9], [0, ry + h, -0.4]], [frill, frill, frillT], [j - 0.45, j + 0.45, j - 0.2]);
  }
  for (const s of [-1, 1]) {   // head frills, eyes
    B.fin(C, 29, [[s * 0.9, 0.6, -1.4], [s * 0.9, 0.2, 1.0], [s * 3.4, 1.8, -2.6]], [frill, frill, frillT], [28.6, 29.4, 28.2]);
    B.blob(C, 30.1, [s * 1.0, 0.55, 0.5], [0.32, 0.28, 0.38], hex(0xf2a22a), 0.9, 8);
  }
  return B.geometry();
}
function whaleGeo() {
  const B = new Builder(), C = [0, 14];
  const bone = hex(0xd8d2c2), grey = hex(0xa9a497), scar = hex(0x6f6a62), barn = hex(0x5d5a50);
  const prof = u => {   // tail stock (u = 0) → blunt head (u = 1)
    if (u > 0.96) { const k = (1 - u) / 0.04; return [3.0 * Math.pow(k, 0.3) + 0.2, 3.4 * Math.pow(k, 0.3) + 0.2]; }
    if (u > 0.55) return [3.1 + (u - 0.55) * 0.4, 3.5];
    const k = u / 0.55; return [0.55 + 2.6 * Math.pow(k, 0.7), 0.65 + 2.85 * Math.pow(k, 0.7)];
  };
  B.tube(C, 0, 13, 60, 22, prof, (u, a, sa) => {
    let c = mix3(bone, grey, 0.18 + fbm(u * 18, a * 2) * 0.7 + (sa < -0.4 ? 0.3 : 0));
    const sc = Math.abs(Math.sin(u * 55 + Math.cos(a) * 6 + vnoise(u * 9, a * 3) * 4));   // old harpoon and squid scars
    if (sc > 0.985 && sa > -0.3) c = mix3(c, scar, 0.8);
    if (fbm(u * 30 + 7, a * 4) > 0.72 && u > 0.6) c = mix3(c, barn, 0.85);   // barnacles on the head
    if (u > 0.62 && Math.abs(sa + 0.35) < 0.05) c = mix3(c, scar, 0.6);       // jaw line
    return c;
  });
  // flukes, pectoral fins, dorsal hump, eyes
  B.fin(C, 0, [[0, 0, 0.6], [5.4, 0.2, -2.6], [1.4, 0, -1.2]], bone, [0.5, 0, 0.1]);
  B.fin(C, 0, [[0, 0, 0.6], [-5.4, 0.2, -2.6], [-1.4, 0, -1.2]], bone, [0.5, 0, 0.1]);
  B.fin(C, 0, [[0, 0, 0.6], [1.4, 0, -1.2], [0, 0, -0.4]], grey, [0.5, 0.1, 0.2]);
  B.fin(C, 0, [[0, 0, 0.6], [-1.4, 0, -1.2], [0, 0, -0.4]], grey, [0.5, 0.1, 0.2]);
  for (const s of [-1, 1]) {
    B.fin(C, 9.2, [[s * 2.9, -1.6, 0.9], [s * 2.9, -1.4, -0.9], [s * 6.2, -3.0, -2.4]], grey, [9.6, 8.8, 8.3]);
    B.blob(C, 10.6, [s * 3.05, -0.7, 0], [0.32, 0.3, 0.42], hex(0x3a1010), 0.5, 8);
  }
  B.blob(C, 6.0, [0, 3.3, 0], [0.9, 0.7, 2.6], grey, 0, 10);
  return B.geometry();
}
const GEO = { kraken: krakenGeo, serpent: serpentGeo, whale: whaleGeo };

function material(n) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0, side: THREE.DoubleSide });
  const P = Array.from({ length: n }, () => new THREE.Vector4(0, -100, 0, 1)), S = Array.from({ length: n }, () => new THREE.Vector3(1, 0, 0));
  m.userData.P = P; m.userData.S = S;
  m.onBeforeCompile = sh => {
    sh.uniforms.uP = { value: P }; sh.uniforms.uS = { value: S };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec4 uP[${n}]; uniform vec3 uS[${n}];
attribute vec3 aNrm; attribute vec3 aCh; attribute float aGlow; varying float vGlow;
vec4 crP(int i){ return uP[i]; }
vec4 cr(vec4 a, vec4 b, vec4 c, vec4 d, float t){ float t2=t*t, t3=t2*t; return 0.5*((2.0*b)+(-a+c)*t+(2.0*a-5.0*b+4.0*c-d)*t2+(-a+3.0*b-3.0*c+d)*t3); }
vec4 crd(vec4 a, vec4 b, vec4 c, vec4 d, float t){ float t2=t*t; return 0.5*((-a+c)+2.0*(2.0*a-5.0*b+4.0*c-d)*t+3.0*(-a+3.0*b-3.0*c+d)*t2); }`)
      .replace('#include <beginnormal_vertex>', `
int c0 = int(aCh.x + 0.5), cn = int(aCh.y + 0.5), last = c0 + cn - 1;
float tc = clamp(aCh.z, 0.0, float(cn - 1) - 0.0001);
int i1 = c0 + int(floor(tc)); float kf = fract(tc);
int i0 = max(c0, i1 - 1), i2 = min(last, i1 + 1), i3 = min(last, i1 + 2);
vec4 q0 = crP(i0), q1 = crP(i1), q2 = crP(i2), q3 = crP(i3);
if (i0 == i1) q0 = 2.0 * q1 - q2;
if (i3 == i2) q3 = 2.0 * q2 - q1;
vec4 cp = cr(q0, q1, q2, q3, kf);
vec3 cT = normalize(crd(q0, q1, q2, q3, kf).xyz + vec3(0.0, 1e-5, 0.0));
vec3 cS = normalize(mix(uS[i1], uS[i2], kf));
cS = normalize(cS - cT * dot(cS, cT) + vec3(1e-5, 0.0, 0.0));
vec3 cU = cross(cT, cS);
vec3 objectNormal = normalize(cS * aNrm.x + cU * aNrm.y + cT * aNrm.z);
vGlow = aGlow;
#ifdef USE_TANGENT
vec3 objectTangent = cT;
#endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = cp.xyz + (cS * position.x + cU * position.y) * cp.w + cT * position.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow * 0.6;');
  };
  m.customProgramCacheKey = () => `creature${n}`;
  return m;
}

export class CreatureArt {
  constructor(game) { this.game = game; this.mesh = {}; this._ready = {}; this.group = new THREE.Group(); this.group.name = 'creatures'; game.scene.add(this.group); }
  prepare(kind) {
    if (this._ready[kind]) return this._ready[kind];
    const L = LAYOUT[kind], geo = GEO[kind](), mat = material(L.n);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.visible = false; m.name = `creature:${kind}`;
    m.matrixAutoUpdate = false;
    this.mesh[kind] = m; this.group.add(m);
    const g = this.game;
    m.visible = true;
    this._ready[kind] = precompile(g.renderer, m, g.camera, { target: g.scene }).then(() => { m.visible = false; return m; });
    m.visible = false;
    return this._ready[kind];
  }
  chain(kind) { const m = this.mesh[kind]; return m ? { P: m.material.userData.P, S: m.material.userData.S, ...LAYOUT[kind] } : null; }
  show(kind, on) { const m = this.mesh[kind]; if (m) m.visible = !!on; }
  hideAll() { for (const k in this.mesh) this.mesh[k].visible = false; }
  counts() {
    let meshes = 0, triangles = 0;
    for (const k in this.mesh) { const m = this.mesh[k]; if (m.visible) { meshes++; triangles += m.geometry.index.count / 3; } }
    return { meshes, triangles, built: Object.keys(this.mesh) };
  }
  triangles(kind) { const m = this.mesh[kind]; return m ? m.geometry.index.count / 3 : 0; }
}
