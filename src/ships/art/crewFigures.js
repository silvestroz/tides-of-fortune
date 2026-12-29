// The people on a ship's deck, each at a piece of work: captain, helmsman, officer with his glass, hands hauling,
// laying a gun, swabbing, splicing, carrying a cask, keeping a lookout. A figure is posed by where its feet and hands
// are: knees and elbows follow. API: CREW_POSES, figureGeometry(pose, variant) -> a cached indexed BufferGeometry
// (position, normal, color, aTint; aTint 1 = shirt, painted per man by the ship), feet at y = 0, facing +z, 1.75 m.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const SKIN = ['#b98058', '#9c6844', '#c9936a', '#6f4a30', '#a8754e'];
const HAIR = ['#2a1c12', '#4a3019', '#1a1410', '#6e4a26', '#8a8478'];
const BREECHES = ['#8c7a58', '#5b4a38', '#3d4650', '#a3936d', '#4c3b2c'];
const JACKET = ['#27384a', '#6e2a1e', '#4d3b26', '#33483c'];
const KERCHIEF = ['#8e2b1f', '#2b4a66', '#b08a3a', '#33302c'];
const LEATHER = '#1c1511', HAT = '#17130f', STRAW = '#b39a5e', LACE = '#c09a45', LINEN = '#d9d0bc';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const mix = (a, b, t) => a.clone().lerp(b, t);
const unit = v => v.clone().normalize();
const sum = (...terms) => terms.reduce((o, [v, k]) => o.addScaledVector(v, k), V());

// ---------------------------------------------------------------- shapes
function meshBuilder() {
  const pos = [], nrm = [], col = [], tint = [], idx = [];
  const c = new THREE.Color();
  return {
    // a sheet through rows[i][j]; normal(i, j) gives the side it looks to, faces are turned to agree
    grid(rows, normal, colour, shirt = 0) {
      const base = pos.length / 3, nu = rows.length, nv = rows[0].length, ns = [];
      c.set(colour);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const p = rows[i][j], n = unit(normal(i, j));
        pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); tint.push(shirt); ns.push(n);
      }
      const tri = (a, b, d) => {
        const pa = rows[(a / nv) | 0][a % nv], e1 = rows[(b / nv) | 0][b % nv].clone().sub(pa), e2 = rows[(d / nv) | 0][d % nv].clone().sub(pa);
        const face = e1.cross(e2);
        if (face.lengthSq() < 1e-12) return;
        if (face.dot(sum([ns[a], 1], [ns[b], 1], [ns[d], 1])) < 0) idx.push(base + a, base + d, base + b);
        else idx.push(base + a, base + b, base + d);
      };
      for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
        const a = i * nv + j;
        tri(a, a + nv, a + nv + 1); tri(a, a + nv + 1, a + 1);
      }
    },
    // a round section swept along a path, closed at both ends
    tube(path, radius, colour, sides = 6, shirt = 0) {
      const r = k => (Array.isArray(radius) ? radius[k] : radius);
      const rings = [], out = [];
      let side = null;
      for (let k = 0; k < path.length; k++) {
        const t = unit(path[Math.min(k + 1, path.length - 1)].clone().sub(path[Math.max(k - 1, 0)]));
        side = side || (Math.abs(t.y) < 0.9 ? UP.clone() : V(1, 0, 0));
        side = unit(side.clone().addScaledVector(t, -side.dot(t)));
        const over = V().crossVectors(t, side);
        const ns = Array.from({ length: sides + 1 }, (_, j) => { const a = j / sides * Math.PI * 2; return sum([side, Math.cos(a)], [over, Math.sin(a)]); });
        out.push(ns); rings.push(ns.map(n => path[k].clone().addScaledVector(n, r(k))));
      }
      this.grid(rings, (i, j) => out[i][j], colour, shirt);
      for (const [end, way] of [[0, -1], [path.length - 1, 1]]) {
        const t = unit(path[end].clone().sub(path[end - way])).multiplyScalar(1);
        this.grid([rings[end], rings[end].map(() => path[end])], () => t, colour, shirt);
      }
    },
    // an ellipsoid in the frame (x, y, z); `from` cuts it off below that share of its height (0 whole)
    ball(at, x, y, z, rx, ry, rz, colour, around = 9, up = 6, from = 0, shirt = 0) {
      const rows = [], out = [];
      for (let i = 0; i <= up; i++) {
        const el = -Math.PI / 2 + Math.PI * (from + (1 - from) * i / up);
        const ns = [], ps = [];
        for (let j = 0; j <= around; j++) {
          const a = j / around * Math.PI * 2, u = Math.cos(el) * Math.cos(a), v = Math.sin(el), w = Math.cos(el) * Math.sin(a);
          ps.push(sum([at, 1], [x, u * rx], [y, v * ry], [z, w * rz]));
          ns.push(sum([x, u / rx], [y, v / ry], [z, w / rz]));
        }
        rows.push(ps); out.push(ns);
      }
      this.grid(rows, (i, j) => out[i][j], colour, shirt);
    },
    // a profile of [radius, height] turned about `y`
    lathe(at, y, profile, colour, sides = 10) {
      const x = unit(V(1, 0, 0).addScaledVector(y, -y.x)), z = V().crossVectors(x, y);
      for (let k = 0; k < profile.length - 1; k++) {
        const [r0, h0] = profile[k], [r1, h1] = profile[k + 1];
        const radial = j => { const a = j / sides * Math.PI * 2; return sum([x, Math.cos(a)], [z, Math.sin(a)]); };
        const row = (r, h) => Array.from({ length: sides + 1 }, (_, j) => sum([at, 1], [y, h], [radial(j), r]));
        this.grid([row(r0, h0), row(r1, h1)], (i, j) => sum([radial(j), h1 - h0], [y, r0 - r1]), colour);
      }
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
      g.setIndex(idx); g.computeBoundingBox(); g.computeBoundingSphere();
      return g;
    },
  };
}

// the joint between a and b, limbs la and lb long, bent toward `toward`; returns [joint, reached end]
function bend(a, b, la, lb, toward) {
  const d = b.clone().sub(a), len = Math.max(0.05, Math.min(d.length(), (la + lb) * 0.995)), along = unit(d);
  const x = (la * la - lb * lb + len * len) / (2 * len);
  const side = unit(toward.clone().addScaledVector(along, -toward.dot(along)));
  return [sum([a, 1], [along, x], [side, Math.sqrt(Math.max(la * la - x * x, 0))]), a.clone().addScaledVector(along, len)];
}

// ---------------------------------------------------------------- the pieces of work
// Coordinates in a pose are the person's own [right, up, front].
export const CREW_POSES = {
  helm: { feet: [[-0.20, 0, 0.12], [0.18, 0, -0.10]], hands: [[-0.20, 1.34, 0.50], [0.26, 1.02, 0.44]], lean: [0.10, 0], look: [0.65, 0.05], dress: 'jacket', hat: 'tarpaulin' },
  captain: { feet: [[-0.15, 0, 0.04], [0.15, 0, -0.02]], hands: [[-0.07, 0.90, -0.20], [0.07, 0.92, -0.21]], look: [-0.35, 0.12], dress: 'captain', hat: 'tricorn', elbows: [[-1, -0.2, -0.6], [1, -0.2, -0.6]] },
  glass: { feet: [[-0.16, 0, 0.10], [0.15, 0, -0.12]], hands: [[-0.02, 1.58, 0.52], [0.07, 1.60, 0.24]], look: [0, 0.02], dress: 'officer', hat: 'tricorn', elbows: [[-0.8, -0.8, 0], [1, -0.5, 0]] },
  haul: { feet: [[-0.18, 0, 0.42], [0.16, 0, -0.18]], hands: [[-0.06, 1.25, 0.46], [0.07, 1.42, 0.34]], hips: [0, 0.80, -0.16], lean: [-0.30, 0], look: [0.1, 0.35] },
  lay: { feet: [[-0.24, 0, 0.20], [0.20, 0, -0.30]], hands: [[-0.10, 0.72, 0.42], [0.16, 0.66, 0.36]], hips: [0, 0.52, -0.10], lean: [0.42, 0], look: [0, -0.05], hat: 'kerchief' },
  swab: { feet: [[-0.18, 0, 0.18], [0.18, 0, -0.12]], hands: [[-0.10, 0.88, 0.34], [0.12, 1.16, 0.22]], lean: [0.34, 0], look: [0, -0.5], hat: 'straw' },
  boatswain: { feet: [[-0.17, 0, 0.05], [0.17, 0, 0]], hands: [[-0.42, 1.98, 0.30], [0.24, 0.92, 0.05]], look: [-0.2, 0.6], dress: 'jacket', hat: 'tarpaulin', elbows: [[-1, 0.2, 0], [1, -0.1, -0.5]] },
  splice: { feet: [[-0.16, 0, 0.40], [0.14, 0, 0.46]], hands: [[-0.07, 0.72, 0.30], [0.08, 0.74, 0.30]], hips: [0, 0.56, 0], lean: [0.22, 0], look: [0, -0.6], hat: 'cap' },
  carry: { feet: [[-0.12, 0, 0.26], [0.12, 0.03, -0.24]], hands: [[-0.36, 1.43, 0.24], [0.34, 0.86, -0.10]], lean: [0.08, 0], look: [0.2, 0], hat: 'none' },
  lookout: { feet: [[-0.15, 0, 0.08], [0.17, 0, -0.10]], hands: [[-0.34, 0.98, 0.26], [0.10, 1.69, 0.20]], look: [0, 0.02], hat: 'cap', elbows: [[-0.8, -0.6, 0], [1, 0.1, 0.2]] },
  idle: { feet: [[-0.14, 0, 0], [0.18, 0, -0.16]], hands: [[-0.20, 1.05, 0.40], [0.22, 1.05, 0.38]], hips: [0, 0.90, -0.02], lean: [0.34, 0], look: [-0.5, 0.1], hat: 'kerchief' },
};

function person(m, rnd, spec) {
  const pick = list => list[Math.floor(rnd() * list.length)];
  const { feet, hands, hips = [0, 0.93, 0], lean = [0, 0], look = [0, 0], dress = 'sailor', knees, elbows } = spec;
  // facing +z, the person's right is -x
  const front = V(0, 0, 1), right = V(-1, 0, 0);
  const p = ([r, u, f]) => V(-r, u, f);
  const dir = ([r, u, f]) => V(-r, u, f);
  const officer = dress === 'captain' || dress === 'officer';
  const skin = pick(SKIN), hair = pick(HAIR);
  let coat = null, legs = pick(BREECHES), shirt = LINEN, tinted = dress === 'sailor' ? 1 : 0;
  if (officer) { coat = dress === 'captain' ? '#22344a' : '#5e2219'; legs = '#c2b593'; }
  else if (dress === 'jacket') coat = pick(JACKET);

  const hip = p(hips);
  const spine = unit(sum([UP, 1], [front, Math.tan(lean[0])], [right, Math.tan(lean[1])]));
  const across = unit(right.clone().addScaledVector(spine, -right.dot(spine)));
  let ahead = V().crossVectors(spine, across).negate();
  if (ahead.dot(front) < 0) ahead.negate();

  // legs: loose breeches, bare or stockinged shins, shoes
  [-1, 1].forEach((side, k) => {
    const foot = p(feet[k]).addScaledVector(UP, 0.085);
    const socket = hip.clone().addScaledVector(across, side * 0.095);
    const toward = knees ? dir(knees[k]) : sum([front, 1], [right, side * 0.15]);
    const [knee, ankle] = bend(socket, foot, 0.44, 0.43, unit(toward));
    const hem = mix(knee, ankle, officer ? 0.45 : 0.72);
    m.tube([socket.clone().addScaledVector(UP, 0.03), mix(socket, knee, 0.5), knee, hem], [0.105, 0.098, 0.080, 0.078], legs, 7);
    m.tube([mix(knee, ankle, 0.4), ankle], [0.052, 0.042], coat ? '#cfc6b0' : skin, 5);
    const toe = unit(sum([front, 1], [right, side * 0.25]));
    m.ball(sum([ankle, 1], [toe, 0.055], [UP, -0.045]), V().crossVectors(toe, UP), UP, toe, 0.050, 0.045, 0.125, LEATHER, 7, 4);
  });

  // trunk
  const chest = coat || shirt, cs = coat ? 0 : tinted;
  const rings = [[-0.10, 0.155, 0.118, 0], [0, 0.165, 0.125, 0], [0.12, 0.148, 0.108, 0.01], [0.30, 0.185, 0.125, 0.02], [0.43, 0.195, 0.118, 0], [0.50, 0.150, 0.092, -0.01], [0.545, 0.065, 0.062, -0.005]];
  const around = j => j / 10 * Math.PI * 2;
  const rows = rings.map(([h, rx, rz, off]) => Array.from({ length: 11 }, (_, j) => sum([hip, 1], [spine, h], [ahead, off + Math.sin(around(j)) * rz], [across, Math.cos(around(j)) * rx])));
  const radial = (i, j) => sum([across, Math.cos(around(j))], [ahead, Math.sin(around(j))]);
  m.grid(rows.slice(0, 3), radial, coat || legs);
  m.grid(rows.slice(2), radial, chest, cs);
  m.tube(Array.from({ length: 11 }, (_, j) => sum([hip, 1], [spine, 0.015], [across, Math.cos(around(j)) * 0.170], [ahead, Math.sin(around(j)) * 0.130])), 0.022, coat ? LEATHER : pick(KERCHIEF), 4);
  if (coat) {   // skirts, open before, and a line of lace down the front
    const long = dress === 'jacket' ? 0.20 : 0.52;
    const a = Array.from({ length: 13 }, (_, j) => Math.PI * 0.5 + 0.30 + j / 12 * (Math.PI * 2 - 0.60));
    const skirt = [[0.06, 0.172, 0.135], [0.06 - long * 0.5, 0.215, 0.19], [0.06 - long, 0.255, 0.225]];
    for (const [way, inset] of [[1, 0], [-1, -0.005]]) {
      const sheet = skirt.map(([h, rx, rz]) => a.map(t => sum([hip, 1], [spine, h], [across, Math.cos(t) * (rx + inset)], [ahead, Math.sin(t) * (rz + inset)])));
      m.grid(sheet, (i, j) => sum([across, way * Math.cos(a[j])], [ahead, way * Math.sin(a[j])]), coat);
    }
    if (dress !== 'jacket') m.tube([[0.02, 0.140], [0.15, 0.130], [0.30, 0.154], [0.43, 0.130]].map(([h, z]) => sum([hip, 1], [spine, h], [ahead, z])), 0.012, LACE, 4);
  }

  // neck, kerchief, head
  const neck = sum([hip, 1], [spine, 0.53]);
  const [yaw, nod] = look;
  const gaze = unit(sum([ahead, Math.cos(yaw) * Math.cos(nod)], [across, Math.sin(yaw) * Math.cos(nod)], [spine, Math.sin(nod)]));
  const head = sum([neck, 1], [spine, 0.185], [gaze, 0.025]);
  m.tube([sum([neck, 1], [spine, -0.02]), sum([head, 1], [spine, -0.05])], [0.058, 0.052], skin, 7);
  m.lathe(sum([neck, 1], [spine, 0.03]), spine, [[0.055, -0.035], [0.088, -0.012], [0.060, 0.028]], officer ? LINEN : pick(KERCHIEF), 8);
  const side = unit(V().crossVectors(gaze, spine)), crown = V().crossVectors(side, gaze), back = gaze.clone().negate();
  m.ball(head, side, crown, back, 0.082, 0.118, 0.100, skin);
  m.tube([sum([head, 1], [gaze, 0.085], [crown, 0.025]), sum([head, 1], [gaze, 0.122], [crown, -0.022])], [0.010, 0.020], skin, 5);
  m.ball(sum([head, 1], [crown, 0.022], [gaze, -0.022]), side, crown, back, 0.092, 0.112, 0.098, hair, 9, 4, 0.28);
  const hat = spec.hat || pick(['cap', 'cap', 'straw', 'kerchief', 'none', 'tarpaulin']);
  if (officer || rnd() < 0.4) m.tube([[-0.10, -0.03], [-0.125, -0.15], [-0.12, -0.28]].map(([g, c]) => sum([head, 1], [gaze, g], [crown, c])), [0.030, 0.020, 0.008], hair, 5);

  const hy = unit(sum([crown, 1], [gaze, -0.12])), top = sum([head, 1], [crown, 0.075], [gaze, -0.012]);
  if (hat === 'cap') {
    m.lathe(top, hy, [[0.098, -0.045], [0.106, -0.02], [0.100, 0.03], [0.070, 0.075], [0.004, 0.095]], pick(KERCHIEF));
  } else if (hat === 'kerchief') {
    const colour = pick(KERCHIEF);
    m.lathe(top, hy, [[0.096, -0.04], [0.102, -0.01], [0.088, 0.04], [0.004, 0.066]], colour);
    m.tube([sum([top, 1], [gaze, -0.095], [hy, -0.02]), sum([top, 1], [gaze, -0.125], [hy, -0.08]), sum([top, 1], [gaze, -0.12], [hy, -0.16])], [0.04, 0.035, 0.008], colour, 4);
  } else if (hat === 'straw' || hat === 'tarpaulin') {
    m.lathe(top, hy, [[0.10, -0.012], [0.215, -0.030], [0.215, -0.018], [0.104, 0], [0.094, 0.075], [0.004, 0.088]], hat === 'straw' ? STRAW : HAT, 12);
    m.lathe(top, hy, [[0.104, 0], [0.108, 0.012], [0.101, 0.026]], pick(KERCHIEF), 12);
  } else if (hat === 'tricorn') {
    m.lathe(top, hy, [[0.098, -0.02], [0.092, 0.05], [0.055, 0.085], [0.004, 0.09]], HAT);
    const hz = V().crossVectors(side, hy);
    const corner = j => { const a = j / 24 * Math.PI * 2, k = Math.abs(Math.cos(1.5 * (a + Math.PI / 2))); return [a, 0.125 + 0.115 * k ** 1.6, 0.105 - 0.085 * k ** 1.4]; };
    const radialHat = a => sum([side, Math.cos(a)], [hz, Math.sin(a)]);
    const inner = [], brim = [];
    for (let j = 0; j <= 24; j++) { const [a, r, lift] = corner(j); inner.push(sum([top, 1], [radialHat(a), 0.098], [hy, -0.02])); brim.push(sum([top, 1], [radialHat(a), r], [hy, -0.02 + lift])); }
    for (const way of [1, -1]) m.grid([inner, brim], (i, j) => sum([radialHat(corner(j)[0]), way], [hy, -0.6 * way]), HAT);
    m.tube(brim, 0.009, LACE, 3);
  }

  // arms: full sleeves, and hands
  [-1, 1].forEach((s, k) => {
    const shoulder = sum([hip, 1], [spine, 0.445], [across, s * 0.185]);
    const toward = elbows ? dir(elbows[k]) : sum([UP, -0.6], [front, -0.5], [right, s * 0.7]);
    const [elbow, wrist] = bend(shoulder, p(hands[k]), 0.30, 0.27, unit(toward));
    m.ball(shoulder, V(1, 0, 0), UP, V(0, 0, 1), 0.075, 0.072, 0.072, chest, 7, 4, 0, cs);
    m.tube([shoulder, mix(shoulder, elbow, 0.55), elbow, mix(elbow, wrist, coat ? 0.86 : 0.62)], [0.070, 0.066, 0.060, coat ? 0.066 : 0.056], chest, 7, cs);
    m.tube([mix(elbow, wrist, 0.55), wrist], [0.040, 0.032], coat ? LINEN : skin, 6);
    const hand = unit(wrist.clone().sub(elbow)), hx = unit(V().crossVectors(hand, Math.abs(hand.y) < 0.9 ? UP : V(1, 0, 0)));
    m.ball(wrist.clone().addScaledVector(hand, 0.04), hx, hand, V().crossVectors(hx, hand), 0.038, 0.060, 0.034, skin, 6, 4);
  });
  return p;
}

// what they have in their hands
const PROPS = {
  glass(m, p) {
    m.lathe(p([0.035, 1.645, 0.13]), unit(V(0, 0.02, 1)), [[0.004, 0], [0.022, 0], [0.022, 0.24], [0.028, 0.25], [0.028, 0.48], [0.036, 0.49], [0.036, 0.66], [0.004, 0.66]], '#9a7434', 8);
  },
  swab(m, p) {
    m.tube([p([0.17, 1.42, 0.12]), p([-0.22, 0.06, 0.62])], 0.018, '#a98455', 5);
    m.ball(p([-0.24, 0.05, 0.66]), V(1, 0, 0), UP, V(0, 0, 1), 0.15, 0.06, 0.15, '#a59a80', 9, 4);
  },
  carry(m, p) {
    m.lathe(p([-0.33, 1.62, -0.20]), V(0, 0, 1), [[0.004, 0], [0.12, 0], [0.155, 0.24], [0.12, 0.48], [0.004, 0.48]], '#8a5a30', 10);
  },
  haul(m, p) {   // the rope: up to the rigging before him, the tail on deck behind
    m.tube([p([0, 2.9, 1.25]), p([0.07, 1.42, 0.34]), p([-0.06, 1.25, 0.46]), p([0.1, 0.04, -0.3])], 0.022, '#8f7549', 4);
  },
};

const _cache = new Map();
export function figureGeometry(pose, variant = 0) {
  const key = pose + variant;
  let g = _cache.get(key);
  if (!g) {
    let h = 7 + variant * 131;
    for (const ch of pose) h = (h * 31 + ch.charCodeAt(0)) | 0;
    const m = meshBuilder(), p = person(m, mulberry32(h), CREW_POSES[pose]);
    PROPS[pose]?.(m, p);
    g = m.geometry();
    _cache.set(key, g);
  }
  return g;
}
