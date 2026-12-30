// Ships of the second game's ship kit (tools/export-kit-ship.py writes public/data/ships/<type>.bin, one a type): loads them
// and hands shipModel.js the same parts a ship built here has (geometry at three levels, sails, planking skin, where
// things are).
//   kitShipState(type) -> 'ready' | 'coming' | 'none'   asks for her file the first time; 'none': no such file here (the
//                         single offline file has no data/ beside it, a failed download): shipModel.js builds her as before
//   kitShipPeek(type) -> the same, asking for nothing
//   loadKitShips(types) -> Promise, settled once each of them is there or known not to come (src/main.js, the first ships)
//   kitShipsSettled(types) -> the same, and every other file on its way
//   kitShipReady(type) -> true when nothing is to be waited for (asks for nothing)
//   kitPartSteps(type, faction) -> generator, a little work a step (art/builder.js buildClock): the parts of a ready ship
//   dropKitShip(type)     forgets what was read of her, once shipModel.js keeps no geometry of hers
// Her two paint looks are baked in the nation's colours into the vertex colours, as a ship built here is, so that
// ShipModel.setPaint recolours her the same way. Her crew stands where the kit's design puts it.
import * as THREE from 'three';
import { FACTION_PAINT, FACTION_TRIM } from '../art/configs.js';
import { PAINT_TAG, buildClock } from '../art/builder.js';
import { SHIP_TYPES } from '../../data/shipTypes.js';

const TYPES = { float16: Uint16Array, float32: Float32Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };

async function read(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let buffer = await r.arrayBuffer();
  if (new Uint8Array(buffer, 0, 1)[0] === 0x1f) buffer = await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  return { head, raw: ([at, size, kind]) => new TYPES[kind](buffer, 4 + length + at, size) };
}

const RETRY_MS = 20000;            // a file that did not come is asked for again after this long
const FILES = 1;                   // raised with every new export: the files are kept by browsers (vercel.json)
const _files = new Map();          // type -> { state: 'ready' | 'coming' | 'none', kit, at, promise }
const _parts = new Map();          // type -> the levels, sails and skin, read once for all nations
const HAS_FILES = typeof location !== 'undefined' && location.protocol !== 'file:' && typeof DecompressionStream !== 'undefined';

export function kitShipState(type) {
  if (!HAS_FILES || !SHIP_TYPES[type]) return 'none';
  let f = _files.get(type);
  if (!f || (f.state === 'none' && performance.now() - f.at > RETRY_MS)) {
    f = { state: 'coming', kit: null, at: 0, promise: null };
    f.promise = read(`./data/ships/${type}.bin?v=${FILES}`).then(
      (kit) => { f.kit = kit; f.state = 'ready'; },
      (e) => { console.warn('kit ship', type, e); f.state = 'none'; f.at = performance.now(); });
    _files.set(type, f);
  }
  return f.state;
}

// kitShipPeek(type) -> the same, but asks for nothing: a file nobody has asked for yet is 'coming'
export const kitShipPeek = (type) => (!HAS_FILES || !SHIP_TYPES[type] ? 'none' : _files.get(type)?.state ?? 'coming');

// kitShipReady(type) -> no waiting for this one: her file is read, or none is to come. Asks for nothing.
export const kitShipReady = (type) => !HAS_FILES || !!_files.get(type) && _files.get(type).state !== 'coming';

export const loadKitShips = (types) => Promise.all(types.map((type) => { kitShipState(type); return _files.get(type)?.promise; }));

// the same, and every other file on its way (the tests, which step the game faster than files come)
export const kitShipsSettled = (types = []) => loadKitShips([...new Set([...types, ..._files.keys()])]);

export function dropKitShip(type) { _files.delete(type); _parts.delete(type); }

const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const LUMA = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const CHUNK = 1 << 15;             // values worked between two looks at the clock

function attribute(g, name, array, size) { g.setAttribute(name, new THREE.BufferAttribute(array, size)); }

// fills an array of n values, value(i) each, put down whenever the frame's build time is spent
function* filled(n, value) {
  const out = new Float32Array(n);
  for (let i = 0; i < n;) {
    for (const end = Math.min(n, i + CHUNK); i < end; i++) out[i] = value(i);
    if (performance.now() >= buildClock.end) yield;
  }
  return out;
}

function* floats({ raw }, ref) {
  const a = raw(ref);
  if (ref[2] !== 'float16') return a.slice();   // a copy: her file is not kept in memory for it
  const half = THREE.DataUtils.fromHalfFloat;
  return yield* filled(a.length, (i) => half(a[i]));
}

// one level of the hull, everything but her colours, which are the nation's
function* level(kit, m) {
  const { raw } = kit, g = new THREE.BufferGeometry();
  const q = raw(m.position.data), { min, step } = m.position, normal = raw(m.normal);
  attribute(g, 'position', yield* filled(m.n * 3, (i) => min[i % 3] + q[i] * step[i % 3]), 3);
  attribute(g, 'normal', yield* filled(m.n * 3, (i) => normal[i] / 127), 3);   // floats, as every ship: moored hulls are merged together
  attribute(g, 'uv', yield* floats(kit, m.uv), 2);
  const surf = yield* floats(kit, m.surf), tag = raw(m.tag).slice();
  for (let i = 0; i < m.n; i++) if (tag[i]) surf[i * 4 + 3] = tag[i] === 1 ? PAINT_TAG.hull : PAINT_TAG.trim;
  attribute(g, 'aSurf', surf, 4);
  attribute(g, 'aBreak', raw(m.breaks).slice(), 1);
  attribute(g, 'aPiv', yield* floats(kit, m.pivot), 2);
  g.setIndex(new THREE.BufferAttribute(raw(m.index).slice(), 1));
  yield;
  g.computeBoundingSphere(); g.computeBoundingBox();
  return { g, color: yield* floats(kit, m.color), tag };
}

// the same geometry with her paint looks in the nation's colours (the buffers of the rest are shared)
function* painted({ g, color, tag }, baked, faction) {
  const to = [new THREE.Color(FACTION_PAINT[faction] || FACTION_PAINT.english), new THREE.Color(FACTION_TRIM[faction] || FACTION_TRIM.english)].map((c) => [c.r, c.g, c.b]);
  const from = [baked.hull, baked.trim].map((c) => LUMA(c[0], c[1], c[2]));
  const out = yield* filled(color.length, (i) => {
    const v = Math.floor(i / 3), k = tag[v] - 1;
    return k < 0 ? color[i] : to[k][i % 3] * LUMA(color[v * 3], color[v * 3 + 1], color[v * 3 + 2]) / from[k];
  });
  const geo = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) geo.setAttribute(name, a);
  attribute(geo, 'color', out, 3);
  geo.setIndex(g.index);
  geo.boundingSphere = g.boundingSphere.clone(); geo.boundingBox = g.boundingBox.clone();
  return geo;
}

function* sailGeometry(kit) {
  const g = new THREE.BufferGeometry(), sizes = { position: 3, normal: 3, uv: 2, color: 3, aSail: 4, aDir: 3, aAnchor: 3, aTu: 3, aTv: 3, aPiv: 2, aBreak: 1 };
  for (const [name, size] of Object.entries(sizes)) attribute(g, name, yield* floats(kit, kit.head.sails[name]), size);
  g.setIndex(new THREE.BufferAttribute(kit.raw(kit.head.sails.index).slice(), 1));
  g.computeBoundingSphere();
  return g;
}

function skinTexture({ raw, head }) {
  const t = new THREE.DataTexture(raw(head.skin.data).slice(), head.skin.width, head.skin.height, THREE.RGBAFormat);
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

// what is the same for every nation, read once: two nations' builds may be in hand together, whichever goes on takes the
// one reading a step further
function* readParts(kit) {
  const h = kit.head;
  const s = { near: yield* level(kit, h.near), far: yield* level(kit, h.far), distant: yield* level(kit, h.distant), sails: yield* sailGeometry(kit), skin: skinTexture(kit),
    inside: { z: h.inside.z, half: h.beam / 2, data: kit.raw(h.inside.data).slice() } };
  s.rail = Float32Array.from({ length: 64 }, (_, i) => THREE.DataUtils.fromHalfFloat(s.inside.data[i * 2 + 1]));   // 64 columns of (half-breadth, cap rail), from the bow
  kit.raw = null;               // only her header is still wanted
  return s;
}

// kitPartSteps(type, faction) returns { H, d, info, rig, hullGeo, hullGeoFar, hullGeoDist, sailGeo } as shipModel.js keeps them
export function* kitPartSteps(type, faction) {
  const kit = _files.get(type).kit, h = kit.head;
  while (!_parts.has(type)) {
    const r = (kit.reading ||= readParts(kit)).next();
    if (r.done) { _parts.set(type, r.value); kit.reading = null; } else yield;
  }
  const s = _parts.get(type);
  const ports = { port: [], starboard: [] };
  for (const [x, y, z] of h.ports) for (const [side, k] of [['port', -1], ['starboard', 1]]) ports[side].push({ pos: new THREE.Vector3(k * (x + 0.35), y, z), dir: new THREE.Vector3(k, 0, 0) });
  const info = {
    ports, skinTex: s.skin, skinRange: h.skinRange, deckHeight: h.deckHeight,
    sternLanterns: h.lamps.filter((l) => l[2] > h.aft).map(V), lights: h.lamps.filter((l) => l[2] <= h.aft).map(V),
    ensign: { foot: V(h.ensign[0]), head: V(h.ensign[1]), clear: h.ensign[2] }, jackHoist: h.jack && V(h.jack),
    inside: s.inside, rail: s.rail,
  };
  const pivots = Array.from({ length: 8 }, (_, i) => new THREE.Vector4(h.pivots[i][0], h.pivots[i][1], 0, 0));
  const rig = {
    tops: h.tops.map(V), pennants: h.trucks.map(V), pennantGone: h.pennantGone, pivots, swing: h.pivots.map((p) => [p[2], p[3]]),
    masts: [], fallIdx: -1, jbTip: V(h.bowsprit), sailGeo: s.sails,
  };
  return {
    H: waterline(h.waterline), d: { masts: h.tops, crew: h.spots.length, spots: h.spots }, info, rig,
    hullGeo: yield* painted(s.near, h.paint, faction), hullGeoFar: yield* painted(s.far, h.paint, faction), hullGeoDist: yield* painted(s.distant, h.paint, faction),
    sailGeo: s.sails.clone(),
  };
}
