// Sculpted duellists and deck crew: modelled bodies, faces and hands under modelled clothes, on the joints of
// CaptainFigure. The fencing animation (FencerAnimator), the swords and the duel's effects are those of the drawn figures.
//   wantSculptCaptain(game)              true, unless ?captain=drawn (the former figures) or ?captain=glb
//   loadSculptCaptains(who?) -> Promise  public/data/captain-<id>.bin (gzip), each fetched once, when a duel is likely
//                                        (DuelSystem.prepare); default: all of them. Performance: the -lite files
//   sculptCaptain(id)                    'player', or a nation ('spanish', 'english', 'french', 'dutch', 'pirate'); null if not loaded
//   sculptSailor(i)                      one of the deck hands (single light mesh), any integer; null if not loaded
//   sculptFolk(id), loadSculptFolk(ids)  townspeople of the ports (FOLK_IDS), one file each: public/data/folk-<id>.bin
//   sculptDummy('captain'|'sailor'|'folk'|'mate')      a few triangles with the same materials, to compile their programs ahead
//   attachSculpt(figure, model, look)    called by CaptainFigure (o.sculpt): skinned meshes, one per material kind
// The files are built by tools/captain/build.py from the MakeHuman base mesh and morph targets (CC0 1.0).
import * as THREE from 'three';
import { QUALITY } from '../../core/constants.js';
import { weaveTex, leatherTex, skinTex } from './textures.js';

export const wantSculptCaptain = game => !['drawn', 'glb'].includes(game?.params?.get?.('captain')) && typeof DecompressionStream !== 'undefined'
  && location.protocol !== 'file:';   // the single offline file has no data/ beside it: the drawn figures
export const SCULPT_IDS = ['player', 'crew', 'spanish', 'english', 'french', 'dutch', 'pirate'];

const _models = {}, _loads = {};
const lite = () => QUALITY.tier === 'low' || QUALITY.tier === 'medium';
const get = id => _models[id + (lite() ? '-lite' : '')] || _models[id] || _models[id + '-lite'] || null;   // the tier may change between two duels
export const sculptCaptain = id => get(id);
export function sculptSailor(i) {
  const c = get('crew'); if (!c) return null;
  const n = Object.keys(c.kinds).length, k = `man${((i % n) + n) % n}`;
  return (c.men ||= {})[k] ||= { bones: c.bones, morphs: c.morphs, kinds: { crew: c.kinds[k] }, shared: true };
}
export const FOLK_IDS = ['maid', 'lady', 'governor', 'clerk', 'guard', 'keeper', 'merchant', 'gent', 'wright', 'mate'];
export const sculptFolk = id => { const m = get(id); if (m) m.shared = true; return m; };
export const loadSculptFolk = (who = FOLK_IDS, base) => load(who.filter(id => FOLK_IDS.includes(id)), 'folk', base);
export const loadSculptCaptains = (who = SCULPT_IDS, base) => load(who.filter(id => SCULPT_IDS.includes(id)), 'captain', base);
function load(who, file, base = './data/') {
  const sfx = lite() ? '-lite' : '';
  return Promise.all(who.map(k => { const id = k + sfx; return _loads[id] ||= (async () => {
    const r = await fetch(`${base}${file}-${id}.bin`);
    if (!r.ok) throw new Error(`${file}-${id}: ${r.status}`);
    let buf = await r.arrayBuffer();
    if (new Uint8Array(buf, 0, 1)[0] === 0x1f) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    _models[id] = parse(buf);
  })().catch(e => { delete _loads[id]; throw e; }); }));
}

export function sculptDummy(what) {
  const one = morphs => ({ n: 3, pos: new Float32Array([0, 1, 0, 0.01, 1, 0, 0, 1.01, 0]), nrm: new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127]), col: new Uint8Array(9).fill(200), cmax: 1.6, ao: new Uint8Array(3).fill(255), si: new Uint8Array(12),
    sw: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), idx: new Uint16Array([0, 1, 2]), slots: [['shirt', 0, 3]], morphs: morphs ? [0, 1, 2].map(() => new Float32Array(9)) : undefined });
  const kinds = {};
  if (what === 'sailor') kinds.crew = one(false);
  else if (what === 'folk' || what === 'mate') for (const k of ['skin', 'eye', 'hair', 'crew', 'metal']) kinds[k] = one(what === 'mate' && k !== 'crew' && k !== 'metal');   // the first mate has moods
  else for (const [k, m] of [['skin', 1], ['eye', 1], ['hair', 1], ['cloth', 0], ['leather', 0], ['metal', 0], ['lace', 0], ['felt', 0]]) kinds[k] = one(m);
  return { bones: ['hips'], morphs: ['attack', 'joy', 'hurt'], kinds };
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

// ---- surface detail, computed in the shader from the rest position (metres), so it stays on the skin and the cloth as
// they move, costs no texture, and fades where it would be finer than a pixel
const NOISE = `
#ifndef TOF_N3
#define TOF_N3
varying vec3 vRP;
float n3h(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(n3h(i), n3h(i + vec3(1,0,0)), f.x), mix(n3h(i + vec3(0,1,0)), n3h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(n3h(i + vec3(0,0,1)), n3h(i + vec3(1,0,1)), f.x), mix(n3h(i + vec3(0,1,1)), n3h(i + vec3(1,1,1)), f.x), f.y), f.z); }
float n3f(vec3 p, float px){ return mix(n3(p), 0.5, smoothstep(0.35, 0.9, px)); }
#endif
`;
const HEIGHT = {   // height in metres + a tint
  skin: `h = n3f(vRP * 950.0, px * 950.0) * 0.00011 + n3f(vRP * vec3(330.0, 420.0, 330.0), px * 400.0) * 0.00022 + n3f(vRP * vec3(60.0, 380.0, 60.0), px * 380.0) * 0.00016;
         tint = 0.94 + 0.12 * n3f(vRP * 210.0, px * 210.0);`,
  cloth: `float w1 = n3f(vRP * vec3(30.0, 17.0, 30.0), px * 30.0), w2 = n3f(vRP * vec3(85.0, 50.0, 85.0) + w1 * 3.0, px * 85.0);
         h = w1 * 0.0042 + w2 * 0.0011 + n3f(vRP * 700.0, px * 700.0) * 0.00012; tint = 0.86 + 0.16 * w1 + 0.1 * w2;`,
  leather: `float c1 = n3f(vRP * vec3(120.0, 160.0, 120.0), px * 160.0), c2 = abs(n3f(vRP * vec3(45.0, 90.0, 45.0), px * 90.0) - 0.5);
         h = c1 * 0.0004 - smoothstep(0.05, 0.0, c2) * 0.00012; tint = 0.84 + 0.32 * c1;`,
  hair: `h = n3f(vec3(atan(vRP.x, vRP.z) * 90.0, vRP.y * 9.0, 0.0), px * 700.0) * 0.0004; tint = 0.8 + 0.4 * n3f(vec3(atan(vRP.x, vRP.z) * 60.0, vRP.y * 7.0, 3.0), px * 500.0);`,
};
HEIGHT.felt = 'h = n3f(vRP * 420.0, px * 420.0) * 0.0002 + n3f(vRP * 28.0, px * 28.0) * 0.0022; tint = 0.85 + 0.3 * n3f(vRP * 60.0, px * 60.0);';
HEIGHT.crew = HEIGHT.cloth.replace('0.0042', '0.0034');
function detailed(m, kind, stripe) {
  if (!HEIGHT[kind] || (lite() && !stripe)) return m;   // Performance: the plain material
  const base = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    if (stripe) sh.uniforms.uStripe = stripe;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vRP;${stripe ? '\nattribute float shirt;\nvarying float vShirt;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvRP = position;${stripe ? ' vShirt = shirt;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE + (stripe ? 'uniform vec4 uStripe;\nvarying float vShirt;\n' : ''))
      .replace('#include <color_fragment>', `float h = 0.0, tint = 1.0; { float px = length(fwidth(vRP)); ${HEIGHT[kind]} }
        ${stripe ? 'float st = abs(fract(vRP.y * 17.0) - 0.5); vec3 stripeC = mix(vec3(1.0), uStripe.rgb, vShirt * uStripe.a * smoothstep(0.24, 0.26, st));' : ''}
        #include <color_fragment>\ndiffuseColor.rgb *= tint${stripe ? ' * stripeC' : ''};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection;
          vec3 gr = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); normal = normalize(abs(det) * normal - gr); }`);
  };
  m.customProgramCacheKey = () => key + '-detail-' + kind + (stripe ? '-stripe' : '');
  return m;
}

const MAT = {
  skin: { roughness: 0.5 }, eye: { roughness: 0.06 }, hair: { roughness: 0.6, side: THREE.DoubleSide },
  cloth: { roughness: 0.84, side: THREE.DoubleSide, sheen: 1 }, lace: { roughness: 0.9, side: THREE.DoubleSide }, felt: { roughness: 0.9, side: THREE.DoubleSide },
  leather: { roughness: 0.4 }, metal: { roughness: 0.3, metalness: 0.9 }, crew: { roughness: 0.78, side: THREE.DoubleSide },
};
const FIXED = { white: '#e6ded2', teeth: '#d9cdb4', sole: '#1a110b', lash: '#120c08' };

export function attachSculpt(fig, model, o, painterly) {
  const c = k => new THREE.Color(k), col = {
    skin: c(o.skin || '#c98d62'), hair: c(o.hair || '#2b1d14'), brow: c(o.hair || '#2b1d14').multiplyScalar(0.7), shirt: c((o.sailor ? o.coat : o.shirt) || '#ece3cf').multiplyScalar(o.sailor ? 0.82 : 1), waistcoat: c(o.waistcoat || '#c9b382'),
    coat: c(o.dress || o.coat || '#7a1e1e'), lapel: c(o.lapel || '#1f2a4a'), lining: c(o.lapel || '#1f2a4a').lerp(c('#8a7a64'), 0.25), breeches: c(o.breeches || '#cdbf9c'), trim: c(o.trim || '#d8b05a'),
    boot: c(o.boot || '#2c1a10'), belt: c('#3a2212'), sash: c(o.sash || '#7a1f22'), hat: c(o.hatColor || '#17110d'), bow: c('#141014'), plume: c(o.plume || '#efe8d8'),
    vest: c(o.vest || '#4a3a2a'), bandana: c(o.bandana || '#8e1b1b'), stocking: c(o.stocking || '#9c917a'),
    linen: c('#e6dcc6'), apron: c(o.apronColor || '#d8ccb0'), bodice: c(o.bodice || '#5a2a3a'), petticoat: c(o.petticoat || '#d8c8a0'), ribbon: c(o.ribbon || '#8a2f3a'), wig: c(o.wig || '#e4dccb'), steel: c('#747c86'),
  };
  for (const k in FIXED) col[k] = c(FIXED[k]);
  const bones = Object.values(fig.j), map = model.bones.map(b => Math.max(0, bones.indexOf(fig.j[b])));
  fig._sculpt = [];
  for (const [kind, k] of Object.entries(model.kinds)) {
    const g = new THREE.BufferGeometry(), n = k.n;
    // deck hands share the buffers that do not depend on their colours (same joints for every seaman)
    const S = (model.shared && k.attrs) || {};
    if (!S.position) {
      const uv = new Float32Array(n * 2), si = new Uint8Array(n * 4), sh = new Uint8Array(n);
      for (let i = 0; i < n; i++) { const sideways = Math.abs(k.nrm[i * 3]) > Math.abs(k.nrm[i * 3 + 2]); uv[i * 2] = k.pos[i * 3 + (sideways ? 2 : 0)] * 3.5; uv[i * 2 + 1] = k.pos[i * 3 + 1] * 3.5; }
      for (let i = 0; i < si.length; i++) si[i] = map[k.si[i]];
      for (const [slot, b, m] of k.slots) if (slot === 'shirt') sh.fill(255, b, b + m);
      Object.assign(S, { position: new THREE.BufferAttribute(k.pos, 3), normal: new THREE.BufferAttribute(k.nrm, 3, true), uv: new THREE.BufferAttribute(uv, 2), ao: new THREE.BufferAttribute(k.ao, 1, true), skinIndex: new THREE.BufferAttribute(si, 4), skinWeight: new THREE.BufferAttribute(k.sw, 4, true) });
      if (kind === 'crew') S.shirt = new THREE.BufferAttribute(sh, 1, true);
      S.index = new THREE.BufferAttribute(k.idx, 1);
      if (model.shared) k.attrs = S;
    }
    for (const a in S) if (a !== 'index') g.setAttribute(a, S[a]);
    g.setIndex(S.index);
    const cm = k.cmax;
    const cf = new Float32Array(n * 3);
    for (const [slot, b, m] of k.slots) {
      const t = col[slot];
      for (let i = b; i < b + m; i++) for (let a = 0; a < 3; a++) { const s = k.col[i * 3 + a] / 255; cf[i * 3 + a] = s * s * cm * (a === 0 ? t.r : a === 1 ? t.g : t.b); }
    }
    g.setAttribute('color', new THREE.BufferAttribute(cf, 3));
    if (k.morphs && kind !== 'crew') { g.morphTargetsRelative = true; g.morphAttributes.position = k.morphs.map(m => new THREE.BufferAttribute(m, 3)); }
    const { sheen: sh0, ...p } = MAT[kind], sheen = sh0 && !lite();
    Object.assign(p, { vertexColors: true, metalness: p.metalness || 0 });
    if (kind === 'skin') p.map = skinTex();
    if (kind === 'cloth' || kind === 'felt') p.map = weaveTex();
    if (kind === 'leather') p.map = leatherTex();
    if (sheen) Object.assign(p, { sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.13, 0.12, 0.11) });
    const stripe = kind === 'crew' ? { value: new THREE.Vector4(0.12, 0.2, 0.42, o.stripes ? 1 : 0) } : null;
    const mt = detailed(painterly(sheen ? new THREE.MeshPhysicalMaterial(p) : new THREE.MeshStandardMaterial(p), kind), kind, stripe);
    const sm = new THREE.SkinnedMesh(g, mt);
    sm.castShadow = kind !== 'eye' && kind !== 'lace'; sm.receiveShadow = true; sm.frustumCulled = false;
    fig.group.add(sm); sm.bind(fig.skeleton, fig.group.matrixWorld);
    fig.meshes.push(sm); fig._flash.push(mt);
    if (g.morphAttributes.position) fig._sculpt.push(sm);
  }
  fig._morphS = model.morphs.map(() => 0);
  // townspeople of one model are not twins: slightly longer, broader or deeper heads
  if (o.headVary) { const v = k => (((o.headVary * k) % 97) / 97 - 0.5); fig.j.head.scale.set(1 + 0.07 * v(31), 1 + 0.08 * v(57), 1 + 0.05 * v(83)); }
}

// eased blend of the sculpted expressions, in the order of EXPR (build.py): attack, joy, hurt
const FACE = { neutral: [0, 0, 0], attack: [1, 0, 0], strain: [0.55, 0, 0.15], hurt: [0.1, 0, 1], joy: [0, 1, 0] };
export function sculptExpression(fig, name, dt) {
  if (!fig._sculpt.length) return;
  const T = FACE[name] || FACE.neutral, k = 1 - Math.exp(-(dt > 0 ? dt : 0.016) * 14), s = fig._morphS;
  for (let i = 0; i < s.length; i++) s[i] += (T[i] - s[i]) * k;
  for (const m of fig._sculpt) for (let i = 0; i < s.length; i++) m.morphTargetInfluences[i] = s[i];
}
