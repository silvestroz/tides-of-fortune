// Ships of the second game's ship kit (tools/export-kit-ship.py writes public/data/ships/<type>.bin): loads them and hands
// shipModel.js the same parts a ship built here has (geometry at three levels, sails, planking skin, where things are).
// Her two paint looks are baked in the nation's colours into the vertex colours, as a ship built here is, so that
// ShipModel.setPaint recolours her the same way. Her crew stands where the kit's design puts it.
import * as THREE from 'three';
import { FACTION_PAINT, FACTION_TRIM } from '../art/configs.js';
import { PAINT_TAG } from '../art/builder.js';

const TYPES = { float16: Uint16Array, float32: Float32Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };

async function read(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let buffer = await r.arrayBuffer();
  if (new Uint8Array(buffer, 0, 1)[0] === 0x1f) buffer = await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const raw = ([at, size, kind]) => new TYPES[kind](buffer, 4 + length + at, size);
  const floats = (ref) => (ref[2] === 'float16' ? Float32Array.from(raw(ref), THREE.DataUtils.fromHalfFloat) : raw(ref));
  return { head, raw, floats };
}

const KIT_TYPES = ['sloop', 'schooner', 'brig', 'merchantman', 'frigate', 'galleon'];
const KIT = {};

// loadKitShips() -> Promise, before the game is built. A class whose file cannot be read (the single offline file has
// no data/ beside it) is built by shipModel.js as before.
export function loadKitShips(base = './data/ships/') {
  if (location.protocol === 'file:' || typeof DecompressionStream === 'undefined') return Promise.resolve();
  return Promise.all(KIT_TYPES.map(async (type) => {
    try { KIT[type] = await read(`${base}${type}.bin`); } catch (e) { console.warn('kit ship', type, e); }
  }));
}

export const isKitShip = (type) => type in KIT;

const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const LUMA = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function attribute(g, name, array, size, normalised) { g.setAttribute(name, new THREE.BufferAttribute(array, size, normalised)); }

// one level of the hull, everything but her colours, which are the nation's
function level({ raw, floats }, m) {
  const g = new THREE.BufferGeometry();
  const q = raw(m.position.data), position = new Float32Array(m.n * 3);
  for (let i = 0; i < position.length; i++) position[i] = m.position.min[i % 3] + q[i] * m.position.step[i % 3];
  attribute(g, 'position', position, 3);
  attribute(g, 'normal', Float32Array.from(raw(m.normal), (v) => v / 127), 3);   // floats, as every ship: moored hulls are merged together
  attribute(g, 'uv', floats(m.uv), 2);
  const surf = floats(m.surf), tag = raw(m.tag);
  for (let i = 0; i < m.n; i++) if (tag[i]) surf[i * 4 + 3] = tag[i] === 1 ? PAINT_TAG.hull : PAINT_TAG.trim;
  attribute(g, 'aSurf', surf, 4);
  attribute(g, 'aBreak', raw(m.breaks), 1);
  attribute(g, 'aPiv', floats(m.pivot), 2);
  g.setIndex(new THREE.BufferAttribute(raw(m.index), 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return { g, color: floats(m.color), tag };
}

// the same geometry with her paint looks in the nation's colours (the buffers of the rest are shared)
function painted({ g, color, tag }, baked, faction) {
  const to = [new THREE.Color(FACTION_PAINT[faction] || FACTION_PAINT.english), new THREE.Color(FACTION_TRIM[faction] || FACTION_TRIM.english)];
  const from = [baked.hull, baked.trim].map((c) => LUMA(c[0], c[1], c[2]));
  const out = Float32Array.from(color);
  for (let i = 0; i < tag.length; i++) {
    if (!tag[i]) continue;
    const k = tag[i] - 1, shade = LUMA(color[i * 3], color[i * 3 + 1], color[i * 3 + 2]) / from[k];
    out[i * 3] = to[k].r * shade; out[i * 3 + 1] = to[k].g * shade; out[i * 3 + 2] = to[k].b * shade;
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) geo.setAttribute(name, a);
  attribute(geo, 'color', out, 3);
  geo.setIndex(g.index);
  geo.boundingSphere = g.boundingSphere.clone(); geo.boundingBox = g.boundingBox.clone();
  return geo;
}

function sailGeometry({ raw, floats, head }) {
  const g = new THREE.BufferGeometry(), sizes = { position: 3, normal: 3, uv: 2, color: 3, aSail: 4, aDir: 3, aAnchor: 3, aTu: 3, aTv: 3, aPiv: 2, aBreak: 1 };
  for (const [name, size] of Object.entries(sizes)) attribute(g, name, floats(head.sails[name]), size);
  g.setIndex(new THREE.BufferAttribute(raw(head.sails.index), 1));
  g.computeBoundingSphere();
  return g;
}

function skinTexture({ raw, head }) {
  const t = new THREE.DataTexture(raw(head.skin.data), head.skin.width, head.skin.height, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  return t;
}

// her waterline as the foam skirt reads a HullShape: point(s, y, side) and the outward normal there
function waterline(rows) {
  const at = (s, y, side) => {
    const x = s * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(x)), f = x - i, o = y > 0.15 ? 2 : 0;
    const lerp = (k) => rows[i][k] + (rows[i + 1][k] - rows[i][k]) * f;
    return new THREE.Vector3(side * lerp(o), y, lerp(o + 1));
  };
  return {
    point: at,
    frame(s, y, side) {
      const d = at(Math.min(1, s + 0.01), y, side).sub(at(Math.max(0, s - 0.01), y, side));
      const n = new THREE.Vector3(d.z * side, 0, -d.x * side).normalize();
      return { n };
    },
  };
}

const shared = {};   // type -> the levels, sails and skin, read once for all nations

// kitParts(type, faction) -> { H, d, info, rig, hullGeo, hullGeoFar, hullGeoDist, sailGeo } as shipModel.js keeps them
export function kitParts(type, faction) {
  const kit = KIT[type], h = kit.head;
  const s = shared[type] ||= { near: level(kit, h.near), far: level(kit, h.far), distant: level(kit, h.distant), sails: sailGeometry(kit), skin: skinTexture(kit) };
  const ports = { port: [], starboard: [] };
  for (const [x, y, z] of h.ports) for (const [side, k] of [['port', -1], ['starboard', 1]]) ports[side].push({ pos: new THREE.Vector3(k * (x + 0.35), y, z), dir: new THREE.Vector3(k, 0, 0) });
  const info = {
    ports, skinTex: s.skin, skinRange: h.skinRange, deckHeight: h.deckHeight,
    sternLanterns: h.lamps.filter((l) => l[2] > h.aft).map(V), lights: h.lamps.filter((l) => l[2] <= h.aft).map(V),
    ensignStaff: V(h.ensignStaff), jackHoist: V(h.jack),
  };
  const pivots = Array.from({ length: 8 }, (_, i) => new THREE.Vector4(h.pivots[i][0], h.pivots[i][1], 0, 0));
  const rig = {
    tops: h.tops.map(V), pennants: h.trucks.map(V), pennantGone: h.pennantGone, pivots, swing: h.pivots.map((p) => [p[2], p[3]]),
    masts: [], fallIdx: -1, jbTip: V(h.bowsprit), sailGeo: s.sails,
  };
  return {
    H: waterline(h.waterline), d: { masts: h.tops, crew: h.spots.length, spots: h.spots }, info, rig,
    hullGeo: painted(s.near, h.paint, faction), hullGeoFar: painted(s.far, h.paint, faction), hullGeoDist: painted(s.distant, h.paint, faction),
    sailGeo: s.sails.clone(),
  };
}
