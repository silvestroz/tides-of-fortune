// Sculpted duel captains (prototype, ?captain=sculpt): a modelled body, face and hands under modelled clothes, on the
// joints of CaptainFigure. The fencing animation (FencerAnimator), the sword and the duel's effects are unchanged.
//   wantSculptCaptain(game)              true for ?captain=sculpt
//   loadSculptCaptains() -> Promise      public/data/captain-{player,enemy}.bin, fetched once, only when a duel needs them
//   sculptCaptain('player'|'enemy')      the parsed model or null
//   attachSculpt(figure, model, look)    called by CaptainFigure (o.sculpt): skinned meshes, one per material kind
// The files are built by tools/captain/build.py from the MakeHuman base mesh and morph targets (CC0 1.0).
import * as THREE from 'three';
import { weaveTex, leatherTex, skinTex } from './textures.js';

export const wantSculptCaptain = game => game?.params?.get?.('captain') === 'sculpt';

const _models = {};
let _promise = null;
export const sculptCaptain = id => _models[id] || null;
export function loadSculptCaptains(base = './data/') {
  return _promise ||= Promise.all(['player', 'enemy'].map(async id => {
    const r = await fetch(`${base}captain-${id}.bin`);
    if (!r.ok) throw new Error(`captain-${id}: ${r.status}`);
    _models[id] = parse(await r.arrayBuffer());
  })).catch(e => { _promise = null; throw e; });
}

function parse(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0) !== 0x544f4643) throw new Error('captain file: bad header');   // 'TOFC'
  const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), o = 8 + hl;
  const at = (T, [p, n]) => new T(buf, o + p, n);
  const kinds = {};
  for (const [kind, k] of Object.entries(head.kinds)) {
    const q = at(Uint16Array, k.pos), pos = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) pos[i] = k.lo[i % 3] + q[i] / 65535 * (k.hi[i % 3] - k.lo[i % 3]);
    const morphs = k.morph?.map(([s, r]) => { const m = at(Int16Array, r), f = new Float32Array(m.length); for (let i = 0; i < f.length; i++) f[i] = m[i] / 32767 * s; return f; });
    kinds[kind] = { n: k.n, pos, nrm: at(Int8Array, k.nrm), col: at(Uint8Array, k.col), cmax: k.cmax, ao: at(Uint8Array, k.ao), si: at(Uint8Array, k.si), sw: at(Uint8Array, k.sw), idx: at(k.wide ? Uint32Array : Uint16Array, k.idx), slots: k.slots, morphs };
  }
  return { bones: head.bones, morphs: head.morphs, kinds };
}

const MAT = {
  skin: { roughness: 0.52, bump: 0.35 }, eye: { roughness: 0.12 }, hair: { roughness: 0.5, side: THREE.DoubleSide },
  cloth: { roughness: 0.84, side: THREE.DoubleSide, sheen: 1 }, lace: { roughness: 0.9, side: THREE.DoubleSide }, felt: { roughness: 0.93, side: THREE.DoubleSide },
  leather: { roughness: 0.42 }, metal: { roughness: 0.32, metalness: 0.9 },
};
const FIXED = { white: '#e6ded2', teeth: '#d9cdb4', sole: '#1a110b' };

export function attachSculpt(fig, model, o, painterly) {
  const c = k => new THREE.Color(k), col = {
    skin: c(o.skin || '#c98d62'), hair: c(o.hair || '#2b1d14'), brow: c(o.hair || '#2b1d14').multiplyScalar(0.7), shirt: c(o.shirt || '#ece3cf'), waistcoat: c(o.waistcoat || '#c9b382'),
    coat: c(o.coat || '#7a1e1e'), lapel: c(o.lapel || '#1f2a4a'), lining: c(o.lapel || '#1f2a4a').lerp(c('#8a7a64'), 0.25), breeches: c(o.breeches || '#cdbf9c'), trim: c(o.trim || '#d8b05a'),
    boot: c(o.boot || '#2c1a10'), belt: c('#3a2212'), sash: c(o.sash || '#7a1f22'), hat: c(o.hatColor || '#17110d'), bow: c('#141014'), plume: c(o.plume || '#efe8d8'),
  };
  for (const k in FIXED) col[k] = c(FIXED[k]);
  const bones = Object.values(fig.j), map = model.bones.map(b => bones.indexOf(fig.j[b]));
  fig._sculpt = [];
  for (const [kind, k] of Object.entries(model.kinds)) {
    const g = new THREE.BufferGeometry(), n = k.n;
    const cc = new Float32Array(n * 3), uv = new Float32Array(n * 2), si = new Uint8Array(n * 4);
    for (const [slot, b, m] of k.slots) {
      const t = col[slot];
      for (let i = b; i < b + m; i++) for (let a = 0; a < 3; a++) { const s = k.col[i * 3 + a] / 255; cc[i * 3 + a] = s * s * k.cmax * (a === 0 ? t.r : a === 1 ? t.g : t.b); }
    }
    for (let i = 0; i < n; i++) { const sideways = Math.abs(k.nrm[i * 3]) > Math.abs(k.nrm[i * 3 + 2]); uv[i * 2] = k.pos[i * 3 + (sideways ? 2 : 0)] * 3.5; uv[i * 2 + 1] = k.pos[i * 3 + 1] * 3.5; }
    for (let i = 0; i < si.length; i++) si[i] = map[k.si[i]];
    g.setAttribute('position', new THREE.BufferAttribute(k.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(k.nrm, 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('ao', new THREE.BufferAttribute(k.ao, 1, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(k.sw, 4, true));
    g.setIndex(new THREE.BufferAttribute(k.idx, 1));
    if (k.morphs) { g.morphTargetsRelative = true; g.morphAttributes.position = k.morphs.map(m => new THREE.BufferAttribute(m, 3)); }
    const { bump, sheen, ...p } = MAT[kind];
    Object.assign(p, { vertexColors: true, metalness: p.metalness || 0 });
    if (kind === 'skin') p.map = skinTex();
    if (kind === 'cloth' || kind === 'felt') p.map = weaveTex();
    if (kind === 'leather') p.map = leatherTex();
    if (sheen) Object.assign(p, { sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.13, 0.12, 0.11) });
    const mt = painterly(sheen ? new THREE.MeshPhysicalMaterial(p) : new THREE.MeshStandardMaterial(p), kind);
    const sm = new THREE.SkinnedMesh(g, mt);
    sm.castShadow = kind !== 'eye' && kind !== 'lace'; sm.receiveShadow = true; sm.frustumCulled = false;
    fig.group.add(sm); sm.bind(fig.skeleton, fig.group.matrixWorld);
    fig.meshes.push(sm); fig._flash.push(mt);
    if (k.morphs) fig._sculpt.push(sm);
  }
  fig._morphS = model.morphs.map(() => 0);
}

// attack / strain / hurt / joy: eased blend of the sculpted expressions ('attack', 'hurt')
const FACE = { neutral: [0, 0], attack: [1, 0], strain: [0.55, 0.15], hurt: [0.1, 1], joy: [0, 0] };
export function sculptExpression(fig, name, dt) {
  const T = FACE[name] || FACE.neutral, k = 1 - Math.exp(-(dt > 0 ? dt : 0.016) * 14), s = fig._morphS;
  for (let i = 0; i < s.length; i++) s[i] += (T[i] - s[i]) * k;
  for (const m of fig._sculpt) for (let i = 0; i < s.length; i++) m.morphTargetInfluences[i] = s[i];
}
