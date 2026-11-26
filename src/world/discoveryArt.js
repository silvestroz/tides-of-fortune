// The 3D pieces of the discoveries (src/game/discoveries.js): places (wreck on a reef, hidden cove, beacon tower, named
// rock) and things adrift (barrels, castaways' raft, bottle, smugglers' longboat, drifting hulk), plus gulls circling
// over whatever floats so that it reads from afar.
// Rendering: one InstancedMesh per kind (stylised merged primitives with vertex colours, flat-shaded, weathered by
// height: weed, wet band, barnacles, guano), all sharing ONE material, compiled by warmup() through game.warmup().
// A mesh is hidden while it has no instance. Lit parts (beacon fire, lanterns, the raft's torch) carry a per-vertex
// glow that brightens at night. Their smoke is not drawn here: game.fx's smoke particles (src/game/discoveries.js).
// API: new DiscoveryArt(game) · begin() · put(kind, x, y, z, yaw, { pitch, roll, scale }) · end() · warmup()
//      · counts() (instances per kind, last frame) · KINDS (geometry builders and instance caps).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), TAU0 = Math.PI * 2;

// ---------- primitive helpers (built facing +Z, up +Y; colour per part; glow 0/1 per part) ----------
function part(g, color, glow = 0, jitter = 0, seed = 1) {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  if (!ng.attributes.normal) ng.computeVertexNormals();
  const n = ng.attributes.position.count, col = new Float32Array(n * 3), gl = new Float32Array(n), c = new THREE.Color(color), r = mulberry32(seed);
  for (let i = 0; i < n; i += 3) {   // one shade per face: painted, slightly uneven
    const k = 1 + (r() - 0.5) * jitter;
    for (let v = 0; v < 3; v++) { col[(i + v) * 3] = Math.min(1, c.r * k); col[(i + v) * 3 + 1] = Math.min(1, c.g * k); col[(i + v) * 3 + 2] = Math.min(1, c.b * k); gl[i + v] = glow; }
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.setAttribute('aGlow', new THREE.BufferAttribute(gl, 1));
  return ng;
}
const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z); return g; };
const cyl = (r0, r1, h, x = 0, y = 0, z = 0, seg = 8, rx = 0, rz = 0, ry = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.translate(0, h / 2, 0); g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z); return g; };
const ell = (rx, ry, rz, x = 0, y = 0, z = 0, seg = 8) => { const g = new THREE.SphereGeometry(1, seg, Math.max(5, seg * 0.6 | 0)); g.scale(rx, ry, rz); g.translate(x, y, z); return g; };
const cone = (r, h, x = 0, y = 0, z = 0, seg = 7) => { const g = new THREE.ConeGeometry(r, h, seg); g.translate(x, y + h / 2, z); return g; };
function sail(w, h, x, y, z, ry = 0, sag = 0.3, tatter = 0) {   // a cloth panel with a belly, optional ragged foot
  const g = new THREE.PlaneGeometry(w, h, 4, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5;
    p.setZ(i, Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * sag * w);
    if (tatter && v < 0.34) p.setY(i, p.getY(i) + Math.sin(u * 23) * tatter * h);
  }
  g.rotateY(ry); g.translate(x, y, z); return g;
}
// a hull's surface (origin amidships at y, bow +Z): semi-elliptic sections (phi −π/2 port gunwale … 0 keel … π/2
// starboard gunwale), tapered ends; stern keeps that share of the beam aft (a transom), aft raises the sides toward
// the stern (a quarterdeck's bulwarks). hullAt(u, phi) with u −1 stern … 1 bow → [x, y, z]
function hullAt(L, B, D, { y = 0, sheer = 0.25, stern = 0, aft = 0 } = {}) {
  return (u, phi) => {
    const c = Math.max(0.04, Math.cos(u * Math.PI / 2) ** 0.6), taper = u < 0 ? stern + (1 - stern) * c : c;
    const s = Math.sin(phi), raise = aft * s * s * Math.min(1, Math.max(0, (-u - 0.3) / 0.45));
    return [s * B / 2 * taper, y + D * (1 - Math.cos(phi) * (0.35 + 0.65 * taper)) + u * u * sheer * D + raise, u * L / 2];
  };
}
function hull(L, B, D, o = {}) {   // an open hull from hullAt(); with a transom (o.stern > 0) the stern is closed by a flat plate
  const seg = o.seg || 8, nu = seg * 2, nv = seg, pos = [], pt = hullAt(L, B, D, o);
  const at = (i, j) => pt(-1 + 2 * i / nu, -Math.PI / 2 + Math.PI * j / nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  if (o.stern) { const m = at(0, nv / 2), top = at(0, 0); const ctr = [0, (m[1] + top[1]) / 2, m[2]]; for (let j = 0; j < nv; j++) pos.push(...ctr, ...at(0, j + 1), ...at(0, j)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
// a round spar or rope from a to b (radius r, seg sides)
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _ry = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, seg = 4) {
  _ra.set(...a); _rb.set(...b).sub(_ra); const len = _rb.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true); g.translate(0, len / 2, 0);
  g.applyQuaternion(_q.setFromUnitVectors(_ry, _rb.normalize())); g.translate(_ra.x, _ra.y, _ra.z);
  return g;
}
// a smooth line along a hull (the gunwale, a wale): phi fixed, u from u0 to u1
function strake(pt, phi, r, u0 = -1, u1 = 0.97, n = 12) {
  const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(...pt(u0 + (u1 - u0) * i / 8, phi)));
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 3, false); return g;
}
// a flat deck inside a hull at height y, from u0 to u1, inset by k of the half-beam at the gunwale
function deck(pt, y, u0, u1, k = 0.9, n = 8) {
  const sh = new THREE.Shape(), side = [];
  for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n, [x, , z] = pt(u, Math.PI / 2); side.push([x * k, z]); }
  side.forEach(([x, z], i) => i ? sh.lineTo(x, -z) : sh.moveTo(x, -z));
  for (let i = n; i >= 0; i--) sh.lineTo(-side[i][0], -side[i][1]);
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g;
}
// a four-cornered sail (corners a, b, c, d in order) with a belly of sag metres along n
function quadSail(a, b, c, d, sag, n = [1, 0, 0]) {
  const g = new THREE.PlaneGeometry(1, 1, 3, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5, w = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * sag;
    for (let k = 0; k < 3; k++) p.setComponent(i, k, (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v + n[k] * w);
  }
  return g;
}
// repaint a part by height, vertex by vertex (a face across two bands blends softly): stops [[yFrom, colour], …] in
// ascending order; one shade per face
function bands(g, stops, jitter = 0.15, seed = 1) {
  const pos = g.attributes.position, col = g.attributes.color, r = mulberry32(seed);
  for (let i = 0; i < pos.count; i += 3) {
    const k = 1 + (r() - 0.5) * jitter;
    for (let v = 0; v < 3; v++) {
      const y = pos.getY(i + v); let c = stops[0][1];
      for (const [y0, cc] of stops) if (y >= y0) c = cc;
      _c.set(c).multiplyScalar(k); col.setXYZ(i + v, Math.min(1, _c.r), Math.min(1, _c.g), Math.min(1, _c.b));
    }
  }
  return g;
}
function merge(parts) { const m = mergeGeometries(parts); m.computeBoundingSphere(); return m; }   // keeps each part's normals
// a rough, noisy rock: a sphere whose vertices are pushed by a seeded noise
function crag(rx, ry, rz, x, y, z, seed, seg = 7) {
  const g = new THREE.IcosahedronGeometry(1, seg > 8 ? 3 : seg > 6 ? 2 : 1), p = g.attributes.position, r = mulberry32(seed);
  const k = Array.from({ length: 6 }, () => [r() * 6, r() * 6, r() * 6]);
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    let n = 0; for (const [a, b, c] of k) n += Math.sin(vx * 3.1 + a) * Math.sin(vy * 2.7 + b) * Math.sin(vz * 3.3 + c);
    const f = 1 + n * 0.11;
    p.setXYZ(i, vx * rx * f + x, vy * ry * f + y, vz * rz * f + z);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal'); const sm = mergeVertices(g); sm.computeVertexNormals(); return sm;   // smooth, painted rather than faceted
}

// palette (painted, slightly warm; readable against the blue-green sea)
const C = {
  wood: 0x6b4a2c, woodDk: 0x3e2a18, woodPale: 0xa07c50, plank: 0x8a6a42, tar: 0x2a2018, stone: 0xa8977a, stoneDk: 0x7d7262,
  basalt: 0x4c4640, basaltLt: 0x6e665a, guano: 0xe8e2d0, canvas: 0xd9ccaa, canvasDk: 0xb3a27a, rag: 0xb8302a, rag2: 0xe8dcc0,
  fire: 0xffa640, flame: 0xffd27a, glass: 0x3e7a52, cork: 0xb08a58, thatch: 0xc2a160, skin: 0xb07850, shirt: 0xe4dcc6, blue: 0x3c5a80,
  iron: 0x3a3632, gull: 0xf2f0ea, gullDk: 0x6a6e72,
};

// paint by height and slope after merging (local y = 0 at the waterline): weed and wet band below, barnacle specks
// just above, guano on the high flat tops (rocks), sun-bleached wood higher up (wrecks)
const _c = new THREE.Color(), _w = new THREE.Color();
function weather(g, { weed = 0x2e3a22, wet = 0.5, barnacle = 0.16, bleach = 0, guano = null, guanoY = 1e9, lichen = null, seed = 1 } = {}) {
  const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color, r = mulberry32(seed);
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3, ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3, rr = r();
    const glow = g.attributes.aGlow.getX(i); if (glow > 0) continue;
    for (let v = 0; v < 3; v++) {
      _c.setRGB(col.getX(i + v), col.getY(i + v), col.getZ(i + v));
      if (y < -0.15) _c.lerp(_w.set(weed), 0.75);                                             // weed below the waterline
      else if (y < 0.55) _c.multiplyScalar(wet).lerp(_w.set(weed), 0.35);                      // wet band
      else if (y < 1.3 && rr < barnacle) _c.lerp(_w.set(0xcfc8b4), 0.7);                       // barnacles
      else if (bleach && y > 1.3) _c.lerp(_w.set(0xb8a98c), bleach * Math.min(1, (y - 1.3) / 4));
      if (lichen && y > 1) { const px = pos.getX(i), pz = pos.getZ(i), n = Math.sin(px * 0.7 + y * 0.45) * Math.sin(pz * 0.8 - y * 0.3); if (n > 0.7) _c.lerp(_w.set(lichen), 0.25 * (n - 0.7) / 0.3); }
      if (guano && y > guanoY && ny > 0.45) _c.lerp(_w.set(guano), 0.85);
      col.setXYZ(i + v, _c.r, _c.g, _c.b);
    }
  }
  return g;
}

// a ship broken on a reef (origin at the waterline, bow +Z): keel and stem, ribs bared amidships and forward, the
// port planking torn off in ragged strakes, a mast still standing askew with its yard and torn canvas, a faded pennant
function wreckGeo() {
  const r = mulberry32(11), P = [], L = 24, B = 7.2;
  const half = z => B / 2 * Math.max(0.12, Math.cos(z / (L / 2) * Math.PI / 2) ** 0.55);   // half-beam along the hull
  // section of the hull: t = 0 at the keel … 1 at the gunwale (side sd = −1 port, +1 starboard)
  const sec = (z, t, sd) => { const w = half(z), a = t * Math.PI * 0.62; return [sd * w * Math.sin(a) / Math.sin(Math.PI * 0.62) * (t > 0.8 ? 1 - (t - 0.8) * 0.15 : 1), -1.9 + 1.7 * (1 - Math.cos(a)) + t * 2.6]; };
  const g = [];
  g.push(part(box(0.5, 0.7, L, 0, -1.9, 0), C.woodDk, 0, 0.2, 1));                                  // keel
  for (let k = 0; k < 6; k++) { const a = k / 5 * 1.25; g.push(part(box(0.45, 1.3, 0.5, 0, -1.6 + Math.sin(a) * 4.6, L / 2 - 0.4 + (1 - Math.cos(a)) * 1.8, a, 0, 0), C.woodDk, 0, 0.2, 2 + k)); }   // stem
  g.push(part(box(0.5, 6.2, 0.6, 0, 1.0, -L / 2 + 0.3, -0.12), C.woodDk, 0, 0.2, 9));               // sternpost
  for (let i = 0; i < 13; i++) {                                                                      // ribs (frames), some broken
    const z = -L / 2 + 1.6 + i * 1.7;
    for (const sd of [-1, 1]) {
      const top = sd < 0 ? 1 : 0.35 + r() * 0.65, pts = [];
      for (let k = 0; k <= 5; k++) { const [x, y] = sec(z, top * k / 5, sd); pts.push(new THREE.Vector3(x, y, z)); }
      g.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.14, 4, false), C.wood, 0, 0.25, 20 + i * 2 + (sd > 0)));
    }
  }
  // port planking: strakes laid on the frames, torn off at random, ragged ends (quads between two sections)
  const pos = [];
  for (let k = 0; k < 7; k++) {
    const t0 = k / 7, t1 = (k + 0.92) / 7, end = L / 2 - 1.2 - r() * (k * 1.6 + 1.5);
    for (let z = -L / 2 + 0.8; z < end; z += 1.7) {
      if (r() < 0.08 + k * 0.06) continue;
      const z1 = Math.min(end, z + 1.7), [a0, b0] = sec(z, t0, -1), [a1, b1] = sec(z1, t0, -1), [c0, d0] = sec(z, t1, -1), [c1, d1] = sec(z1, t1, -1);
      pos.push(a0, b0, z, a1, b1, z1, c1, d1, z1, a0, b0, z, c1, d1, z1, c0, d0, z);
    }
  }
  { const pl = new THREE.BufferGeometry(); pl.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.push(part(pl, C.plank, 0, 0.35, 70)); }
  for (let i = 0; i < 4; i++) g.push(part(box(B * 0.85 - i * 0.6, 0.3, 0.4, 0, 2.0, -6 + i * 3.4, 0, 0, (r() - 0.5) * 0.2), C.woodDk, 0, 0.2, 200 + i));   // deck beams
  g.push(part(box(B * 0.7, 0.35, 5.5, 0, 2.2, -8.6), C.plank, 0, 0.3, 210));                          // a scrap of quarterdeck
  const hullG = merge(g); hullG.rotateZ(0.26); hullG.rotateX(-0.07); hullG.translate(0, 1.2, 0); P.push(hullG);   // aground: the keel on the reef
  // the mast, standing askew, its yard hanging, torn canvas, a pennant at the truck
  const m = [];
  m.push(part(cyl(0.4, 0.26, 17, 0, 0, 0, 7), C.wood, 0, 0.15, 220));
  m.push(part(box(11, 0.32, 0.32, 0, 13.2, 0, 0, 0, 0.45), C.wood, 0, 0.15, 221));
  m.push(part(sail(7.5, 6.5, 1.2, 9.4, 0.25, 0, 0.18, 0.55), 0xc4b48e, 0, 0.45, 222));
  m.push(part(sail(2.6, 0.9, 1.3, 16.4, 0, 0, 0.1, 0.4), 0xa83a2c, 0, 0.2, 223));
  m.push(part(cyl(0.05, 0.05, 15, 0, 1.5, 4, 3, 0.85), C.tar, 0, 0.1, 224));                          // a stay still rigged
  const mast = merge(m); mast.rotateZ(-0.42); mast.rotateX(0.18); mast.translate(-1.2, 2.4, -1.5); P.push(mast);
  const stump = part(cyl(0.3, 0.24, 5.5, 0, 0, 0, 6), C.wood, 0, 0.15, 230); stump.rotateZ(0.5); stump.translate(0.8, 1.8, 6.5); P.push(stump);
  for (let i = 0; i < 6; i++) P.push(part(box(0.45, 0.22, 2.5 + r() * 3, -6 + r() * 12, 0.05, -13 + r() * 26, r() * 0.3, r() * 3, r() * 0.2), C.woodPale, 0, 0.3, 240 + i));   // planks adrift
  P.push(part(cyl(0.5, 0.5, 1.2, 4.6, -0.3, -4, 8, 1.4), C.wood, 0, 0.2, 250));                       // a cask
  return weather(merge(P), { bleach: 0.35, barnacle: 0.2, seed: 12 });
}
function coveGeo() {
  const P = [];
  // a ship's boat drawn up on the sand, keel up, and another on her side
  const sk = hull(7, 2.4, 1, { y: 0, sheer: 0.4, seg: 7 }); sk.rotateZ(Math.PI); sk.translate(-3.5, 1.05, 5);
  P.push(part(sk, 0x3d6a8a, 0, 0.2, 40));
  const sk2 = hull(6, 2.2, 0.9, { y: 0, sheer: 0.4, seg: 7 }); sk2.rotateZ(1.2); sk2.rotateY(0.6); sk2.translate(-7.5, 0.6, -1);
  P.push(part(sk2, 0xb0703a, 0, 0.2, 39));
  // a lean-to roofed with an old red-and-cream sail, on four posts
  for (const [x, z] of [[2, -2.5], [7, -2.5], [2, 2.5], [7, 2.5]]) P.push(part(cyl(0.14, 0.12, 3.2, x, 0, z, 5), C.woodDk, 0, 0.1, 41));
  { const aw = sail(6.4, 6.0, 0, 0, 0, 0, 0.1); aw.rotateX(-Math.PI / 2); aw.rotateZ(0.16); aw.translate(4.5, 3.3, 0); P.push(part(aw, 0xb8463a, 0, 0.25, 42)); }   // an old sail for a roof
  P.push(part(box(5.4, 2.2, 0.25, 4.5, 1.1, -2.7), C.woodPale, 0, 0.35, 43));   // a windbreak of driftwood
  // a tall mark-pole with a white pennant: seen from the sea; a cairn at its foot
  P.push(part(cone(1.8, 2, -1, 0, -4, 6), C.stoneDk, 0, 0.3, 44));
  P.push(part(cyl(0.14, 0.09, 13, -1, 1, -4, 5), C.woodPale, 0, 0.1, 45));
  P.push(part(sail(3.4, 1.6, -1 + 1.7, 12.6, -4, 0, 0.12, 0.25), C.rag2, 0, 0.2, 46));
  // campfire (embers glow at night; its smoke is drawn apart) and casks
  P.push(part(cone(0.8, 0.5, 0.8, 0, 6.5, 6), C.fire, 1, 0.2, 47));
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; P.push(part(box(0.25, 0.25, 0.25, 0.8 + Math.sin(a) * 1, 0.1, 6.5 + Math.cos(a) * 1), C.stoneDk, 0, 0.2, 48 + i)); }
  for (const [x, z] of [[-5, -1.5], [-4.1, -2.3], [-4.6, -0.5]]) P.push(part(cyl(0.5, 0.5, 1.1, x, 0, z, 8), C.wood, 0, 0.2, 53));
  return merge(P);
}
function beaconGeo() {
  const P = [];
  P.push(part(cyl(2.6, 1.8, 13, 0, 0, 0, 10), C.stone, 0, 0.18, 50));            // tapered stone tower
  for (let i = 0; i < 3; i++) P.push(part(cyl(2.66 - i * 0.28, 2.6 - i * 0.28, 0.35, 0, 3 + i * 3.4, 0, 10), C.stoneDk, 0, 0.1, 51 + i));   // string courses
  P.push(part(box(0.8, 1.6, 0.2, 0, 1, 2.45), C.woodDk, 0, 0.1, 55));            // door
  P.push(part(cyl(2.2, 2.4, 0.5, 0, 13, 0, 10), C.stoneDk, 0, 0.1, 56));          // gallery
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P.push(part(cyl(0.08, 0.08, 1.8, Math.sin(a) * 1.1, 13.5, Math.cos(a) * 1.1, 4), C.iron, 0, 0.1, 57 + i)); }
  P.push(part(cyl(1.2, 1.5, 0.6, 0, 15.2, 0, 8), C.iron, 0, 0.1, 64));            // fire basket
  P.push(part(cone(1.1, 2.6, 0, 15.6, 0, 7), C.fire, 1, 0.25, 65));               // flames
  P.push(part(cone(0.6, 1.8, 0, 16.4, 0, 6), C.flame, 1, 0.2, 66));
  // keeper's hut
  P.push(part(box(4, 2.4, 3.2, 5.2, 1.2, 1), C.stone, 0, 0.2, 67));
  P.push(part(box(4.6, 0.3, 2.3, 5.2, 2.85, 0.15, 0.55), C.thatch, 0, 0.3, 68)); P.push(part(box(4.6, 0.3, 2.3, 5.2, 2.85, 1.85, -0.55), C.thatch, 0, 0.3, 70));
  P.push(part(box(0.7, 0.6, 0.1, 5.2, 1.4, 2.65), C.fire, 1, 0.1, 69));          // window lit at night
  return merge(P);
}
// a sea arch and a needle (origin at the waterline): basalt with ochre lichen, wet weed band, guano on the tops
function rockGeo() {
  const P = [];
  P.push(part(crag(4.2, 12, 4, -5, 8, 0, 71, 9), C.basalt, 0, 0.1, 71));
  P.push(part(crag(3.6, 10.5, 3.8, 5, 7, 0.6, 72, 9), C.basalt, 0, 0.1, 72));
  P.push(part(crag(8.8, 3.4, 3.8, 0, 17.2, 0.2, 73, 9), C.basaltLt, 0, 0.1, 73));
  P.push(part(crag(2.3, 10, 2.3, 11.5, 6, -4, 74, 9), C.basalt, 0, 0.1, 74));
  P.push(part(crag(6, 2.4, 5, 0, -0.6, 6, 77, 9), C.basaltLt, 0, 0.1, 77));      // ledge awash
  P.push(part(crag(2.5, 1.6, 2.2, -9.5, -0.3, 4, 78, 7), C.basalt, 0, 0.1, 78));
  return weather(merge(P), { guano: 0xeee8d6, guanoY: 12, lichen: 0xa88a3a, barnacle: 0.1, seed: 79 });
}
function barrelsGeo() {
  const P = [], r = mulberry32(81);
  for (let i = 0; i < 6; i++) {
    const b = new THREE.CylinderGeometry(0.62, 0.62, 1.5, 9); const bulge = b.attributes.position;
    for (let k = 0; k < bulge.count; k++) { const y = bulge.getY(k), f = 1 + 0.18 * Math.cos(y / 0.75 * Math.PI / 2); bulge.setX(k, bulge.getX(k) * f); bulge.setZ(k, bulge.getZ(k) * f); }
    b.rotateZ(Math.PI / 2 + (r() - 0.5) * 0.6); b.rotateY(r() * Math.PI); b.translate((r() - 0.5) * 6, (r() - 0.5) * 0.3, (r() - 0.5) * 6);
    P.push(part(b, i % 2 ? C.woodPale : C.plank, 0, 0.25, 82 + i));
  }
  P.push(part(box(3.4, 0.2, 0.9, 1, 0, -2.6, 0, 0.6, 0.05), C.woodPale, 0, 0.3, 90));   // a loose plank
  return merge(P);
}
function raftGeo() {
  const P = [];
  for (let i = 0; i < 6; i++) P.push(part(cyl(0.32, 0.3, 6, -2.2 + i * 0.85, 0, -3, 6, Math.PI / 2), i % 2 ? C.woodPale : C.wood, 0, 0.2, 100 + i));
  P.push(part(cyl(0.1, 0.08, 6, 0, 0.2, -0.5, 5), C.woodDk, 0, 0.1, 110));                     // mast
  P.push(part(sail(2.6, 1.6, 1.3, 5.2, -0.5, 0, 0.1, 0.3), C.rag, 0, 0.2, 111));               // red rag: a distress flag
  // two castaways (one waving), one sitting
  const man = (x, z, wave, seed) => {
    P.push(part(cyl(0.22, 0.26, 1.0, x, 0.35, z, 6), C.shirt, 0, 0.2, seed));
    P.push(part(ell(0.17, 0.2, 0.17, x, 1.55, z, 6), C.skin, 0, 0.1, seed + 1));
    P.push(part(cyl(0.09, 0.09, 0.8, x - 0.2, 0.35, z, 4), C.blue, 0, 0.1, seed + 2));
    P.push(part(cyl(0.06, 0.06, 0.8, x + 0.25, 1.2, z, 4, 0, wave ? -2.6 : -0.3), C.skin, 0, 0.1, seed + 3));
  };
  man(-1, 0.8, true, 120); man(1.1, -1.2, true, 130);
  P.push(part(ell(0.3, 0.35, 0.3, -0.2, 0.55, -2.2, 6), C.shirt, 0, 0.2, 140)); P.push(part(ell(0.17, 0.2, 0.17, -0.2, 1.1, -2.2, 6), C.skin, 0, 0.1, 141));
  P.push(part(cyl(0.06, 0.05, 1.6, 1.8, 0.2, 1.6, 4, 0, 0.3), C.woodDk, 0, 0.1, 142));          // torch on a stick
  P.push(part(cone(0.45, 1.1, 1.35, 1.7, 1.6, 6), C.fire, 1, 0.2, 143));
  return merge(P);
}
function bottleGeo() {
  const P = [];
  const b = new THREE.LatheGeometry([[0, -0.45], [0.2, -0.43], [0.22, 0.1], [0.12, 0.25], [0.07, 0.4], [0.07, 0.5], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 9);
  b.rotateX(Math.PI / 2 - 0.25); b.scale(2.2, 2.2, 2.2);   // stylised: larger than life so it reads close by
  P.push(part(b, C.glass, 0.15, 0.2, 150));
  P.push(part(cyl(0.09, 0.09, 0.25, 0, 0.0, 1.05, 6, Math.PI / 2 - 0.25), C.cork, 0, 0.1, 151));
  P.push(part(ell(0.15, 0.15, 0.35, 0, 0.12, 0.1, 6), C.rag2, 0, 0.1, 152));   // the rolled paper inside, seen through the glass
  return merge(P);
}
// a smugglers' longboat under a dipping lug: tarred bottom, green strakes, pale gunwale, four men at the oars and a
// helmsman at the tiller, casks and a bale under a tarpaulin, a shuttered lantern (origin at the waterline, bow +Z)
function longboatGeo() {
  const P = [], o = { y: -0.5, sheer: 0.4, stern: 0.42, seg: 8 }, pt = hullAt(9, 2.6, 1.3, o), H = Math.PI / 2;
  P.push(bands(part(hull(9, 2.6, 1.3, o), C.tar, 0, 0, 160), [[-9, 0x2a2219], [0.08, 0x2f4a3c], [0.5, 0x3d5c48]], 0.18, 160));
  for (const sd of [-1, 1]) {
    P.push(part(strake(pt, sd * H, 0.07, -1, 0.96, 12), C.woodPale, 0, 0.1, 161));   // gunwale
    P.push(part(strake(pt, sd * 1.15, 0.06, -0.98, 0.9, 10), C.rag, 0, 0.1, 162));     // a red sheer strake
  }
  const ROW = [-2.6, -1.4, -0.2, 1.0];                                                                    // the rowers' thwarts
  for (let i = 0; i < 4; i++) { const z = ROW[i] - 0.15, w = pt(z / 4.5, H)[0] * 1.8; P.push(part(box(w, 0.1, 0.32, 0, 0.42, z), C.plank, 0, 0.2, 163 + i)); }
  // mast raked aft, yard, dipping lug in tanned red-brown canvas
  P.push(part(rod([0, 0.1, 2.2], [0, 6.2, 1.8], 0.08, 5), C.wood, 0, 0.1, 168));
  P.push(part(rod([0.12, 4.3, 3.5], [0.12, 6.9, -1.3], 0.06, 4), C.woodDk, 0, 0.1, 169));
  P.push(part(quadSail([0.15, 0.95, 3.9], [0.15, 0.9, -0.7], [0.15, 6.75, -1.05], [0.15, 4.45, 3.25], 0.55), 0x8e4a2a, 0, 0.18, 170));
  // men: shirt, head, hat or kerchief, arms out to the oar's loom; the oars through the gunwale into the sea
  const man = (x, z, shirt, hat, seed) => {
    P.push(part(cyl(0.21, 0.17, 0.7, x, 0.5, z, 6), shirt, 0, 0.2, seed));
    P.push(part(ell(0.15, 0.17, 0.15, x, 1.36, z, 6), C.skin, 0, 0.1, seed + 1));
    if (hat) { P.push(part(cyl(0.3, 0.3, 0.04, x, 1.45, z, 7), C.tar, 0, 0.1, seed + 2)); P.push(part(cyl(0.15, 0.12, 0.2, x, 1.47, z, 6), C.tar, 0, 0.1, seed + 3)); }
    else P.push(part(ell(0.16, 0.08, 0.16, x, 1.47, z, 6), C.rag, 0, 0.1, seed + 2));
  };
  for (let i = 0; i < 4; i++) {
    const z = ROW[i], sd = i % 2 ? 1 : -1, hw = pt(z / 4.5, H)[0];
    man(-sd * 0.25, z, i % 2 ? C.shirt : C.blue, i !== 2, 171 + i * 4);
    P.push(part(rod([-sd * 0.05, 0.95, z + 0.35], [sd * (hw + 0.05), 0.8, z + 0.1], 0.045, 4), C.woodPale, 0, 0.1, 190 + i));    // loom
    P.push(part(rod([sd * (hw + 0.05), 0.8, z + 0.1], [sd * 3.9, -0.25, z - 0.5], 0.045, 4), C.woodPale, 0, 0.1, 194 + i));      // blade side
    P.push(part(box(0.06, 0.45, 0.16, sd * 3.85, -0.2, z - 0.48, 0, 0, sd * 0.5), C.woodPale, 0, 0.1, 198 + i));
    for (const k of [-1, 1]) P.push(part(rod([-sd * 0.25 + k * 0.17, 1.12, z], [-sd * 0.02 + k * 0.08, 0.95, z + 0.38], 0.05, 4), C.skin, 0, 0.1, 202 + i));   // arms
  }
  man(0, -3.6, C.shirt, true, 210);                                                                       // helmsman
  P.push(part(rod([0, 0.8, -4.5], [0.3, 0.95, -3.4], 0.05, 4), C.woodDk, 0, 0.1, 215));                     // tiller
  for (let i = 0; i < 3; i++) P.push(part(cyl(0.27, 0.27, 0.62, -0.36 + (i % 2) * 0.72, 0.12, 2.75 + (i >> 1) * 0.65, 8), i % 2 ? C.woodPale : C.wood, 0, 0.2, 216 + i));   // casks
  P.push(part(ell(0.62, 0.38, 0.5, 0, 0.5, 1.95, 7), 0x4a4a3a, 0, 0.2, 220));                             // a bale under a tarpaulin
  P.push(part(rod([0, 0.6, -4.3], [0, 1.9, -4.5], 0.03, 3), C.iron, 0, 0.1, 221));
  P.push(part(box(0.28, 0.36, 0.28, 0, 2.05, -4.5), C.fire, 1, 0.1, 222));                                   // shuttered lantern
  return weather(merge(P), { barnacle: 0.05, seed: 223 });
}
// a ship found adrift: a weathered merchantman listing, her foremast gone over the side with its canvas trailing in
// the sea, the mainmast standing with a cockbilled yard and a torn course, gunports, shot holes, a lantern still lit
// aft (origin at the waterline, bow +Z)
function derelictGeo() {
  const P = [], o = { y: -1.6, sheer: 0.3, stern: 0.55, aft: 1.3, seg: 9 }, L = 26, pt = hullAt(L, 7, 4, o), H = Math.PI / 2, r = mulberry32(230);
  P.push(bands(part(hull(L, 7, 4, o), C.tar, 0, 0, 200), [[-9, 0x3a3826], [0.2, 0x2e251b], [1.5, 0x4a5c5a]], 0.22, 200));
  for (const sd of [-1, 1]) {
    P.push(part(strake(pt, sd * H, 0.16, -1, 0.97, 14), C.woodPale, 0, 0.15, 201));          // rail
    P.push(part(strake(pt, sd * 1.18, 0.22, -1, 0.95, 14), C.tar, 0, 0.1, 202));              // main wale
    P.push(part(strake(pt, sd * 1.3, 0.1, -0.99, 0.93, 14), 0xa8854a, 0, 0.1, 236));          // ochre band
    for (let i = 0; i < 5; i++) {                                                               // gunports, one lid hanging
      const u = -0.42 + i * 0.21, [x, y, z] = pt(u, sd * 1.35);
      P.push(part(box(0.14, 0.62, 0.75, x + sd * 0.04, y - 0.1, z), 0x1a140e, 0, 0.1, 203));
      if (i === 2 && sd > 0) P.push(part(box(0.1, 0.62, 0.75, x + 0.34, y - 0.6, z, 0, 0, -0.9), C.wood, 0, 0.1, 204));
    }
  }
  for (const [u, ph, w, h] of [[0.28, 1.25, 1.5, 1.0], [-0.12, 1.0, 1.0, 0.8], [0.55, -1.2, 1.1, 0.9]]) {   // shot holes, splintered
    const [x, y, z] = pt(u, ph), sd = Math.sign(ph);
    P.push(part(box(0.12, h, w, x + sd * 0.05, y, z, r() * 0.4, 0, 0), 0x140f0a, 0, 0.1, 205));
    P.push(part(box(0.1, 0.12, w * 1.3, x + sd * 0.1, y + h * 0.55, z, 0.25, 0, 0), C.woodPale, 0, 0.2, 206));
  }
  P.push(part(deck(pt, 1.75, -0.56, 0.92), C.plank, 0, 0.25, 207));                                     // main deck
  P.push(part(deck(pt, 3.5, -0.995, -0.54), C.plank, 0, 0.25, 208));                                     // quarterdeck
  { const [x] = pt(-0.55, H); P.push(part(box(x * 1.8, 1.8, 0.25, 0, 2.6, -0.55 * L / 2), C.woodDk, 0, 0.2, 209)); P.push(part(box(0.8, 1.3, 0.1, -1, 2.4, -0.55 * L / 2 + 0.15), 0x1a140e, 0, 0.1, 210)); }   // break of the quarterdeck, a door
  for (let i = 0; i < 3; i++) P.push(part(box(0.7, 0.8, 0.1, -1.3 + i * 1.3, 3.9, -L / 2 - 0.05), i === 1 ? 0x1a140e : 0x2a3438, 0, 0.1, 211));   // stern windows
  P.push(part(box(0.4, 4.4, 1.1, 0, 0.3, -L / 2 - 0.6), C.woodDk, 0, 0.2, 212));                         // rudder
  // mainmast: standing, its top platform, the lower yard cockbilled with a torn course; shrouds
  P.push(part(cyl(0.38, 0.28, 13.5, 0, 1.7, 0.5, 7), C.wood, 0, 0.15, 213));
  P.push(part(box(2.4, 0.22, 1.8, 0, 11.6, 0.5), C.woodDk, 0, 0.15, 214));
  { const y = [part(box(12, 0.3, 0.3, 0, 0, 0), C.wood, 0, 0.15, 215), part(sail(4.4, 4.9, -2.0, -2.5, 0.25, 0, 0.12, 0.8), 0xbfac86, 0, 0.4, 216),
      part(sail(3.6, 2.4, 2.4, -1.2, 0.25, 0, 0.1, 0.9), 0xb5a07a, 0, 0.4, 237)];   // the course split, half of it blown away
    const yd = merge(y); yd.rotateZ(0.32); yd.translate(0, 9.8, 0.75); P.push(yd); }
  P.push(part(sail(2.4, 0.8, 1.2, 14.6, 0.5, 0, 0.1, 0.4), 0x9a4a36, 0, 0.2, 217));                       // a faded pennant
  for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) { const [x, y, z] = pt(0.04 * (i - 1) + 0.04, sd * H); P.push(part(rod([x, y + 0.1, z - 1 + i], [sd * 0.4, 11.4, 0.5], 0.035, 3), C.tar, 0, 0.1, 218)); }
  // foremast snapped, splinters; the rest of it over the starboard side, canvas and rigging trailing in the sea
  P.push(part(cyl(0.34, 0.3, 3.2, 0, 1.7, 8, 7), C.wood, 0, 0.15, 219));
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU0; P.push(part(cone(0.12, 0.6 + r() * 0.5, Math.sin(a) * 0.18, 4.85, 8 + Math.cos(a) * 0.18, 4), C.woodPale, 0, 0.2, 220 + i)); }
  P.push(part(rod([3.2, 3.0, 8.4], [13.5, -0.2, 4.2], 0.3, 6), C.wood, 0, 0.15, 224));
  P.push(part(rod([7.5, 1.4, 6.7], [7.4, 0.2, 3.6], 0.22, 5), C.wood, 0, 0.15, 225));                     // a yard still bound to it
  { const c = sail(7, 5, 0, 0, 0, 0, 0.06, 0.35); c.rotateX(-Math.PI / 2 + 0.12); c.translate(9.2, 0.25, 4.1); P.push(part(c, C.canvasDk, 0, 0.35, 226)); }
  for (const [a, b] of [[[0.3, 4.6, 8], [6, 1.0, 6.4]], [[2.8, 2.6, 2], [9, 0.6, 4.8]], [[-2.8, 2.6, 6], [3.2, 2.8, 8.2]]]) P.push(part(rod(a, b, 0.035, 3), C.tar, 0, 0.1, 227));
  P.push(part(cyl(0.28, 0.24, 2.4, 0, 3.5, -10, 6), C.wood, 0, 0.15, 228));                               // mizzen stump
  P.push(part(rod([0, 2.8, 12.2], [0, 6.2, 17.5], 0.22, 6), C.wood, 0, 0.15, 229));                         // bowsprit
  { const j = sail(2.2, 3, 0, 0, 0, 0, 0.1, 0.4); j.rotateX(0.4); j.translate(0.1, 3.6, 15.4); P.push(part(j, C.rag2, 0, 0.3, 230)); }   // a rag of the jib
  for (let i = 0; i < 2; i++) P.push(part(cyl(0.45, 0.45, 1.1, -1.4 + i * 1.1, 1.75, 4 - i * 0.6, 8), C.wood, 0, 0.2, 231 + i));   // casks loose on deck
  P.push(part(rod([0, 3.5, -L / 2 + 0.2], [0, 5.6, -L / 2 - 0.4], 0.05, 3), C.iron, 0, 0.1, 233));
  P.push(part(ell(0.38, 0.5, 0.38, 0, 5.9, -L / 2 - 0.45, 6), C.fire, 1, 0.1, 234));                        // stern lantern still burning
  return weather(merge(P), { bleach: 0.3, barnacle: 0.14, seed: 235 });
}
function gullGeo() {
  const g = new THREE.BufferGeometry();
  const v = [0, 0, 0.5, -1.1, 0.25, -0.1, 0, 0.05, -0.2, 0, 0, 0.5, 0, 0.05, -0.2, 1.1, 0.25, -0.1, 0, 0, 0.5, 0, -0.08, -0.45, 0, 0.05, -0.2];
  const both = [...v]; for (let i = 0; i < v.length; i += 9) both.push(v[i], v[i + 1], v[i + 2], v[i + 6], v[i + 7], v[i + 8], v[i + 3], v[i + 4], v[i + 5]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(both, 3)); g.computeVertexNormals();
  return merge([part(g, C.gull, 0, 0.15, 220)]);
}

// scale: stylised, larger than life so that each reads at the lookout's distance (the dolphins do the same)
export const KINDS = {
  wreck: { geo: wreckGeo, max: 4, scale: 1.6 }, cove: { geo: coveGeo, max: 4, scale: 1.6 }, beacon: { geo: beaconGeo, max: 4, scale: 2.1 },
  rock: { geo: rockGeo, max: 4, scale: 1.4 }, barrels: { geo: barrelsGeo, max: 2, scale: 1.5 }, castaways: { geo: raftGeo, max: 2, scale: 1.4 },
  bottle: { geo: bottleGeo, max: 2, scale: 1.6 }, smugglers: { geo: longboatGeo, max: 2, scale: 1.3 }, derelict: { geo: derelictGeo, max: 2, scale: 1.3 },
  gulls: { geo: gullGeo, max: 8, scale: 1.4 },
};

export class DiscoveryArt {
  constructor(game) {
    this.game = game;
    const u = this.uniforms = { uNight: { value: 0 } };
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uNight = u.uNight;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; varying float vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.35 + 2.4 * uNight);');
    };
    mat.customProgramCacheKey = () => 'discovery-glow-1';
    this.mesh = {};
    for (const [k, d] of Object.entries(KINDS)) {
      const m = new THREE.InstancedMesh(d.geo(), mat, d.max);
      m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true;
      m.name = 'discovery-' + k;
      this.mesh[k] = m; game.scene.add(m);
    }
    this._last = {};
  }
  warmup() { for (const m of Object.values(this.mesh)) { m.count = 1; m.visible = true; m.setMatrixAt(0, _m.makeTranslation(0, -500, 0)); m.instanceMatrix.needsUpdate = true; } }
  begin() {
    for (const k in this.mesh) this.mesh[k].count = 0;
    const tod = this.game.sky?.timeOfDay ?? 12, night = tod < 6.3 || tod > 18.6 ? 1 : tod < 7 ? (7 - tod) / 0.7 : tod > 17.8 ? (tod - 17.8) / 0.8 : 0;
    this.uniforms.uNight.value = Math.min(1, Math.max(0, night));
  }
  put(kind, x, y, z, yaw = 0, { pitch = 0, roll = 0, scale = 1 } = {}) {
    const m = this.mesh[kind]; if (!m || m.count >= KINDS[kind].max) return;
    _e.set(pitch, yaw, roll); _q.setFromEuler(_e);
    const k = scale * (KINDS[kind].scale || 1);
    _m.compose(_p.set(x, y, z), _q, _s.set(k, k, k));
    m.setMatrixAt(m.count++, _m);
  }
  end() {
    for (const k in this.mesh) { const m = this.mesh[k]; m.visible = m.count > 0; if (m.count) m.instanceMatrix.needsUpdate = true; this._last[k] = m.count; }
  }
  counts() { return { ...this._last }; }
}
