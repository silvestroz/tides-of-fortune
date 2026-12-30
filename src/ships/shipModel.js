// buildShipModel(type, { faction, seed, name, sailSetting?, jack? }) -> ShipModel   (jack: false = no bow jack)
//   type: 'sloop' | 'schooner' | 'brig' | 'frigate' | 'galleon' | 'merchantman'
// ShipModel:
//   group        THREE.Group, origin at waterline centre, bow pointing -Z, +Y up
//   length, beam, draft   metres
//   cannonPorts  { port: [THREE.Object3D], starboard: [THREE.Object3D] }  muzzle anchors (local); port = left (-X), starboard = right (+X)
//   mastTops     [THREE.Object3D]   (for lookout cameras / smoke anchors)
//   update(dt, t, { sailSetting 0..1, windRel (radians, wind relative to bow), speed, damage {hull,sails} 0..1, heel })
//   setDamage({hull, sails})  visual damage (holes in sails, scorch)
//   setWear(w)            hull weathering 0 (fresh from the yard) .. 1 (years at sea), see src/data/hullWear.js
//   dispose()
// Extensions:
//   deckHeight            main-deck height above the waterline (model-local, midships)
//   rail                  heights of her cap rail over the waterline, evenly spaced from the bow to the stern, a ship of the
//                         kit only (undefined otherwise)
//   sink                  how far she sits below the averaged surface of the sea (m)
//   inside                what keeps the sea out of her (src/world/ocean/dryHulls.js), a ship of the kit only
//   cannonPorts[i]        each anchor sits just outside the muzzle; its local -Z... no: anchor.userData.dir = outward unit Vector3 (local);
//                         anchor.quaternion orients its local +Z along the barrel (outward)
//   sternLanterns         [THREE.Object3D] lantern centres (local)  ;  bowAnchor (Object3D at the bowsprit tip)
//   ensignAnchor          Object3D at the ensign staff top (for strike/surrender FX)
//   setFlag(faction)      repaint ensign/jack/pennants (e.g. a pirate running false colours then hoisting the black)
//   strikeFlag()          lowers the ensign (surrender); setFlag() re-hoists
//   setDuelMode(bool)     carved/gilded duel set dressing on (hides ship's boat, hatches, barrels)
//   setSailColor(hex)     re-tint canvas (e.g. black sails for a pirate flagship)
//   setPaint({ hull, trim, sails } | null)   the player's own colours (hex): paint band and trim recoloured in the hull
//                         shader (art/builder.js PAINT_TAG), sail cloth re-tinted; null = as built (the faction's).
//                         Nothing cached depends on it (geometry and skin stay per type|faction). model.paint = current
//   update() also accepts: luff 0..1 (from ship.js), rudder -1..1 (turns the rudder blade? — visual only, small)
//   Draw calls per ship: hull+spars+rigging (1), sails (1), flags (1), ensign staff (1), waterline foam (1),
//                         crew (1, batched, under 70 m), lantern glow points (1).
//   model.lod             level of detail drawn: 0 full model, 1 far (beyond LOD_FAR_M), 2 distant (beyond LOD_DIST_M:
//                         hull and rig in a quarter of the far triangles, the same sails; no staff, lantern glow at
//                         night only, foam skirt only when seen from above; sails and flags culled out of view)
//   model.lodFar          true while the hull draws its far or distant geometry (LOD_FAR_M / LOD_NEAR_M)
// Building ahead of time (a ship that appears out of sight must not cost a frame):
//   prepareShipGeometry(type, faction) -> bool   true once the geometry and skin of that ship are cached; otherwise
//                         queues their build, which stepShipBuilds(ms?) advances a little per frame
// getShipStaticParts(type, faction) -> cached raw geometry of a type (moored hulls, land scenes): copy what you keep
//   prepareShipParts(type, faction) -> bool   the same ahead of time for it (geometry only, no skin)
// The geometry cache is bounded: the geometry of live models is always kept, and at most GEO_IDLE_MAX others, the
// least recently used leaving first (their GPU buffers released).
//   shipGeometryCache({ trim?, finish?, resetSteps? }) -> { size, pinned, idle, max, bytes, keys, pending, builds, hits,
//                         evictions, stepMax, types }   the state of the cache (tools); trim: n = keep at most n geometries
//                         without a live model; finish: true = the builds asked ahead of time are finished now (scripted
//                         tests); stepMax = longest single build step run by stepShipBuilds (ms), reset by resetSteps
import * as THREE from 'three';
import { SHIP_DESIGNS, FACTION_PAINT, FACTION_TRIM } from './art/configs.js';
import { HullShape } from './art/hullShape.js';
import { GeoBuilder, buildClock } from './art/builder.js';
import { buildHullSteps } from './art/hull.js';
import { buildRigSteps } from './art/rig.js';
import { makeHullMaterial, makeSailMaterial, makeFlagMaterial, updateGlobals, GLOBAL, NIGHT_SHIP } from './art/materials.js';
import { buildFlagGeometry, makeCrewMaterial, getGlowMaterial, buildFoamGeometry, makeFoamMaterial } from './art/extras.js';
import { figureGeometry } from './art/crewFigures.js';
import { getFlagTex, EMBLEM_INDEX } from './art/textures.js';
import { mulberry32 } from './art/noise.js';
import { QUALITY } from '../core/constants.js';
import { buildDuelDressing } from './art/duelDeck.js';
import { kitShipState, kitShipPeek, kitPartSteps, dropKitShip } from './kit/kitShip.js';
import { SHIP_TYPES } from '../data/shipTypes.js';

export const SHIP_SPECS = {
  sloop:       { length: 18, beam: 5.5, draft: 2.2, guns: 8,  maxSpeed: 14, turn: 0.55, hull: 60,  crewMax: 75 },
  schooner:    { length: 24, beam: 6.5, draft: 2.6, guns: 10, maxSpeed: 13.5, turn: 0.48, hull: 80, crewMax: 90 },
  brig:        { length: 30, beam: 8,   draft: 3.2, guns: 14, maxSpeed: 12, turn: 0.40, hull: 120, crewMax: 120 },
  merchantman: { length: 32, beam: 9.5, draft: 3.8, guns: 8,  maxSpeed: 9.5, turn: 0.30, hull: 140, crewMax: 60 },
  frigate:     { length: 42, beam: 11,  draft: 4.5, guns: 28, maxSpeed: 11.5, turn: 0.30, hull: 220, crewMax: 220 },
  galleon:     { length: 48, beam: 13,  draft: 5.5, guns: 36, maxSpeed: 9,  turn: 0.22, hull: 300, crewMax: 300 },
};

// the 21 derived types (src/data/shipTypes.js) reuse a base design scaled by `scale`, with small mods.
// spec.navDraft = gameplay draft (shoals); spec.draft stays the visual hull draft. spec.base = base design id.
function deriveDesign(bd, t) {
  const k = t.scale, a = t.art || {};
  const d = structuredClone(bd);
  d.fb *= k; d.paintFrom *= k; d.wales = d.wales.map(w => w * k);
  const cs = (a.castles ?? 1) * k;
  for (const c of Object.keys(d.castles)) if (d.castles[c]) d.castles[c] = { ...d.castles[c], h: d.castles[c].h * cs };
  d.ports = d.ports.map((r, i) => ({ ...r, ...(a.portRows?.[i] || {}), y: (a.portRows?.[i]?.y ?? r.y) * k, n: a.ports?.[i] ?? r.n }));
  // extra tiers of gunports (three-decker), same units as the base design (y scaled by k)
  if (a.addPorts) for (const r of a.addPorts) d.ports.push({ ...r, y: r.y * k });
  if (a.masts && a.masts < d.masts.length) d.masts = d.masts.slice(0, a.masts);
  if (a.mastH) d.masts = d.masts.map((m, i) => ({ ...m, h: m.h * (a.mastH[i] ?? 1) }));
  if (a.mastRig) d.masts = d.masts.map((m, i) => a.mastRig[i] ? { ...m, ...a.mastRig[i] } : m);
  if (a.mizzen === 'square') d.masts = d.masts.map((m, i) => i === 2 && m.rig === 'lateen' ? { ...m, rig: 'square', tiers: 2, yard: 0.72, spanker: true } : m);
  if (a.headsails != null) d.headsails = a.headsails;
  if (a.head) d.head = a.head;
  if (a.stern) d.stern = { ...d.stern, ...a.stern };
  if (a.crew) d.crew = a.crew;
  return d;
}
for (const [id, t] of Object.entries(SHIP_TYPES)) {
  const b = SHIP_SPECS[t.base];
  if (!SHIP_SPECS[id]) {
    SHIP_SPECS[id] = { length: +(b.length * t.scale).toFixed(1), beam: +(b.beam * t.scale).toFixed(2), draft: +(b.draft * t.scale).toFixed(2),
      guns: t.guns, maxSpeed: t.speed, turn: t.turn, hull: t.hull, crewMax: t.crew };
    SHIP_DESIGNS[id] = deriveDesign(SHIP_DESIGNS[t.base], t);
  }
  SHIP_SPECS[id].navDraft = t.draft; SHIP_SPECS[id].base = t.base;
}

// hull geometry LOD switch distances (metres, scaled by the camera's zoom): far beyond LOD_FAR_M, back to the
// full model under LOD_NEAR_M. The shader already flattens the hull's fine detail from 120 to 250 m (farF).
// Ultra spends its spare GPU budget here: full-detail hulls (guns, rails, beads, ratlines) stay up
// longer — QUALITY.shipLodFarM/shipLodNearM override the defaults when set (ultra only; read live, not frozen at
// import time, since QUALITY.tier is applied by Game after this module loads).
export const LOD_FAR_M = 250, LOD_NEAR_M = 220;
function lodFarM() { return QUALITY.shipLodFarM ?? LOD_FAR_M; }
function lodNearM() { return QUALITY.shipLodNearM ?? LOD_NEAR_M; }
// distant level: beyond LOD_DIST_M, back to the far level under LOD_DIST_BACK_M (QUALITY.shipLodDistM /
// shipLodDistBackM per tier). The distances are set for a 1080-line picture, where a metre is 1.1 pixel at 1 000 m and
// what the distant geometry leaves out (rails, port lids, deck furniture, stern carving: all under 1.5 m, most under
// 1 m) is a pixel or less; a taller picture pushes them out in proportion, up to twice.
export const LOD_DIST_M = 1000, LOD_DIST_BACK_M = 900;
const LAMP_REACH_DETAIL = 1.2;   // lantern light reach of detailed ships (QUALITY.shipDetail) over the standard one
function lodDistScale() { return Math.max(1, Math.min(2, window.innerHeight * (window.devicePixelRatio || 1) / 1080)); }
function lodDistM() { return (QUALITY.shipLodDistM ?? LOD_DIST_M) * lodDistScale(); }
function lodDistBackM() { return (QUALITY.shipLodDistBackM ?? LOD_DIST_BACK_M) * lodDistScale(); }

// ------------------------------------------------------------------ geometry cache (per type)
// Geometry depends only on type + paint colours (baked into vertex colours) -> cache by type|faction.
// A build is 30 to 100 ms of work (hull, rig, typed arrays) and the hull skin of a type as much again: written as
// generators (art/builder.js), run in one go by whoever needs the ship now, or a little per frame by
// stepShipBuilds() for the ships asked ahead of time with prepareShipGeometry().
// The cache is bounded (27 types x 5 paints = 135 geometries of 4 to 12 MB each otherwise, over a long session, and
// as much again on the GPU): an entry counts the live models drawn from it (refs) and is kept as long as there is
// one; of the others, the GEO_IDLE_MAX most recently used stay (Map order = use order, oldest first), the rest are
// disposed (trimGeoCache). 12 = a traffic population's worth of ships no longer afloat (about 100 MB: the nations of one
// type share all but their colours); a ship
// that left the cache is built again in the background, like a new one (a second or two before she appears).
const _geoCache = new Map();
const GEO_IDLE_MAX = 12;
const _geoStats = { builds: 0, hits: 0, evictions: 0, stepMax: 0 };
const _skins = new Map();        // type -> { paint: () => generator, gen, tex } hull planking texture, shared by the nations
const _jobs = new Map();         // type|faction -> build in hand (prepareSteps), oldest first
const SAIL_COLOR = '#f4ead6';
const BUILD_MS = 1.5;            // time the builds in hand may take per stepShipBuilds() call

// how far a hull sits below the averaged surface, so that the foam of her waterline reads (metres). The decks of the
// ship kit are lower: they are drawn with the water where it is on their planking
const SINK = 0.55, SINK_KIT = 0.2;
const WAITING = 'waiting';       // yielded by a build that waits for a file: stepShipBuilds() goes on with the next one

// a ship of the ship kit comes modelled: her parts are read, not built. She takes the place of the one built here for
// want of her file, if there was one (whose models keep it until they go: releaseGeo)
function* kitGeoSteps(type, faction) {
  const key = type + '|' + faction, parts = yield* kitPartSteps(type, faction);
  _skins.set(type, { paint: null, gen: null, tex: parts.info.skinTex });
  parts.sailGeo.boundingSphere.copy(parts.hullGeo.boundingSphere).radius += 4;
  const res = { ...parts, foamGeo: buildFoamGeometry(parts.H), kit: true, refs: 0 }, old = _geoCache.get(key);
  _geoCache.delete(key); _geoCache.set(key, res);
  if (old) releaseGeo(old);
  _geoStats.builds++;
  trimGeoCache();
  return res;
}

// `now`: whoever asks cannot wait; without her file at hand she is built here meanwhile (stopgap), and her file is
// asked for when her own model is wanted (model.outdated)
function* typeGeoSteps(type, faction, now = false) {
  while (!now && kitShipState(type) === 'coming') yield WAITING;
  const file = kitShipPeek(type);
  if (file === 'ready') return yield* kitGeoSteps(type, faction);
  const spec = SHIP_SPECS[type], d = SHIP_DESIGNS[type];
  const H = new HullShape(spec, d);
  const gb = new GeoBuilder();
  const rnd = mulberry32(type.length * 977 + 13);
  const colors = { paint: new THREE.Color(FACTION_PAINT[faction] || FACTION_PAINT.english), trim: new THREE.Color(FACTION_TRIM[faction] || FACTION_TRIM.english) };
  const info = yield* buildHullSteps(gb, H, d, colors, rnd);
  // one planking texture per type, painted for the first real ship (not for moored hulls)
  if (!_skins.has(type)) _skins.set(type, { paint: info.skinSteps, gen: null, tex: undefined });
  const skin = _skins.get(type);
  Object.defineProperty(info, 'skinTex', { enumerable: true, configurable: true, get: () => { while (!paintSkin(skin)); return skin.tex; } });
  const rig = yield* buildRigSteps(gb, H, d, info, mulberry32(type.length * 31 + 7), SAIL_COLOR);
  yield;
  const hullGeo = yield* gb.buildSteps();
  yield;
  // far LOD = same vertex buffers, index without fine detail and with a coarse skin (art/builder.js tags);
  // distant LOD = same vertex buffers again, index of what still shows a kilometre away
  const reindexed = (geo, index) => {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.boundingSphere = geo.boundingSphere.clone(); g.boundingBox = geo.boundingBox.clone();
    return g;
  };
  const hullGeoFar = reindexed(hullGeo, hullGeo.userData.farIndex);
  const hullGeoDist = reindexed(hullGeo, hullGeo.userData.distIndex);
  yield;
  // sails are only culled out of view at the distant level: a sphere round the whole rig, with room to billow
  rig.sailGeo.boundingSphere.copy(hullGeo.boundingSphere).radius += 4;
  const foamGeo = buildFoamGeometry(H);
  yield;
  const res = { H, d, info, rig, hullGeo, hullGeoFar, hullGeoDist, sailGeo: rig.sailGeo, foamGeo, refs: 0, stopgap: file === 'coming' };
  _geoCache.set(type + '|' + faction, res);
  _geoStats.builds++;
  trimGeoCache();
  return res;
}

// marks an entry as just used (last in the Map's order)
function touchGeo(key) {
  const res = _geoCache.get(key);
  if (res) { _geoCache.delete(key); _geoCache.set(key, res); }
  return res;
}

// frees a geometry that left the cache, once no live model draws it (model.dispose() asks again)
function releaseGeo(res) {
  res.gone = true;
  if (res.refs) return;
  // the three hull levels share their vertex buffers: disposing all three releases them once
  for (const g of [res.hullGeo, res.hullGeoFar, res.hullGeoDist, res.sailGeo, res.foamGeo]) g.dispose();
}

// drops the least recently used geometries that no live model draws, down to `max` of them; a geometry a build in
// hand still waits on (prepareSteps: skin being painted) is as good as in use
function trimGeoCache(max = GEO_IDLE_MAX) {
  let idle = 0;
  for (const [key, res] of _geoCache) if (!res.refs && !_jobs.has(key)) idle++;
  if (idle <= max) return;
  for (const [key, res] of _geoCache) {
    if (res.refs || _jobs.has(key)) continue;
    _geoCache.delete(key);
    releaseGeo(res);
    const type = key.split('|')[0];
    if (res.kit && ![..._geoCache.keys(), ..._jobs.keys()].some(k => k.startsWith(type + '|'))) { dropKitShip(type); _skins.get(type)?.tex?.dispose(); _skins.delete(type); }
    _geoStats.evictions++;
    if (--idle <= max) break;
  }
}

export function shipGeometryCache({ trim, finish, resetSteps } = {}) {
  if (finish) stepShipBuilds(Infinity);
  if (trim != null) trimGeoCache(Math.max(0, trim));
  let pinned = 0, bytes = 0;
  const size = g => { let n = g.index ? g.index.array.byteLength : 0; for (const a of Object.values(g.attributes)) n += a.array.byteLength; return n; };
  for (const res of _geoCache.values()) {
    if (res.refs) pinned++;
    bytes += size(res.hullGeo) + res.hullGeoFar.index.array.byteLength + res.hullGeoDist.index.array.byteLength + size(res.sailGeo) + size(res.foamGeo);
  }
  const out = { size: _geoCache.size, pinned, idle: _geoCache.size - pinned, max: GEO_IDLE_MAX, bytes, keys: [..._geoCache.keys()], pending: [..._jobs.keys()],
    ..._geoStats, types: Object.fromEntries(Object.keys(SHIP_SPECS).map(t => [t, SHIP_SPECS[t].base || t])) };
  if (resetSteps) _geoStats.stepMax = 0;
  return out;
}

// one step of a type's skin painting; true once the texture exists (null without a DOM)
function paintSkin(skin) {
  if (skin.tex !== undefined) return true;
  const r = (skin.gen ||= skin.paint()).next();
  if (r.done) { skin.tex = r.value; skin.gen = skin.paint = null; }
  return r.done;
}

// whether the geometry kept for this ship is hers for good: not the one built here while her file was on its way
const standsReady = (key) => _geoCache.has(key) && !_geoCache.get(key).stopgap;

function getTypeGeo(type, faction) {
  const key = type + '|' + faction;
  if (!standsReady(key)) {
    // a build in hand for this ship is finished now (its skin stays with stepShipBuilds or the first model), unless it
    // waits for her file: it is left to come, for the next one
    const waiting = kitShipPeek(type) === 'coming';
    if (!waiting || !_geoCache.has(key)) {
      const before = _geoCache.get(key), steps = !waiting && _jobs.get(key) || typeGeoSteps(type, faction, true);
      while (_geoCache.get(key) === before) steps.next();
    }
  } else _geoStats.hits++;
  return touchGeo(key);
}

// everything a model of this type and nation needs that is slow to make: geometry, then the skin of the type
function* prepareSteps(type, faction) {
  const key = type + '|' + faction;
  if (!standsReady(key)) yield* typeGeoSteps(type, faction);
  const skin = _skins.get(type);
  while (!paintSkin(skin)) yield;
}

// prepareShipGeometry(type, faction) -> true when buildShipModel(type, { faction }) will find its geometry and skin
// ready (a millisecond); otherwise the build is queued for stepShipBuilds() and the caller asks again later.
export function prepareShipGeometry(type, faction = 'english') {
  if (!SHIP_SPECS[type]) type = 'brig';
  const key = type + '|' + faction;
  // asking counts as a use: a ship waiting for the others of her convoy keeps her geometry meanwhile
  if (standsReady(key) && touchGeo(key) && _skins.get(type).tex !== undefined) return true;
  kitShipState(type);   // her file is asked for now, not when her turn comes
  if (!_jobs.has(key)) _jobs.set(key, prepareSteps(type, faction));
  return false;
}

// prepareShipParts(type, faction) -> true once getShipStaticParts(type, faction) finds its geometry ready; otherwise its
// build (geometry only: moored hulls and land scenes never use the skin) is queued for stepShipBuilds()
export function prepareShipParts(type, faction = 'english') {
  if (!SHIP_SPECS[type]) type = 'brig';
  const key = type + '|' + faction;
  if (standsReady(key) && touchGeo(key)) return true;
  kitShipState(type);   // her file is asked for now, not when her turn comes
  if (!_jobs.has(key)) _jobs.set(key, typeGeoSteps(type, faction));
  return false;
}

// stepShipBuilds(ms?) advances the queued builds for at most `ms` (once per frame, src/core/game.js)
export function stepShipBuilds(ms = BUILD_MS) {
  if (!_jobs.size) return;
  const t0 = performance.now();
  buildClock.end = t0 + ms;   // the builders' loops put the build down once it is spent (art/builder.js gb.due())
  try {
    for (const [key, job] of _jobs) {
      let r, t = performance.now();
      do {   // the longest single step is kept for the tools (shipGeometryCache().stepMax)
        r = job.next();
        const t1 = performance.now(); if (t1 - t > _geoStats.stepMax) _geoStats.stepMax = t1 - t; t = t1;
      } while (!r.done && r.value !== WAITING && t - t0 < ms);
      if (r.value === WAITING && !r.done) continue;
      if (!r.done) return;
      _jobs.delete(key);
      trimGeoCache();   // the build no longer holds its geometry
      if (performance.now() - t0 >= ms) return;
    }
  } finally { buildClock.end = Infinity; }
}

// who is at what, and where on her deck: the helmsman at the wheel, her captain and an officer by him, a lookout
// forward, gun layers at the rails, the other hands spread over the deck. A figure faces +z at yaw 0: yaw PI = forward.
const HANDS_WORK = ['haul', 'swab', 'lay', 'splice', 'idle', 'carry', 'boatswain'];
function crewSpots(H, d, info, rnd, n) {
  const spots = [];
  const place = (pose, s, side, yaw) => {
    if (d.masts.some(m => Math.abs(m.s - s) < 0.025)) s += 0.04;
    const y = H.deckLevel(s), hw = Math.max(0.3, H.hw(s, y) - 0.7);
    spots.push({ pose, p: new THREE.Vector3(side * hw, y, H.z(s, y)), yaw });
  };
  // a ship of the kit: where her design puts them (turn: from the bow, to starboard)
  if (d.spots) return d.spots.map(([pose, x, y, z, turn]) => ({ pose, p: new THREE.Vector3(x, y, z), yaw: Math.PI - turn }));
  const w = info.wheelPos;
  if (w) {
    spots.push({ pose: 'helm', p: w.clone().add(new THREE.Vector3(0, 0, 0.55)), yaw: Math.PI });
    spots.push({ pose: 'captain', p: w.clone().add(new THREE.Vector3(-1.2, 0, 0.3)), yaw: Math.PI + 0.15 });
    spots.push({ pose: 'glass', p: w.clone().add(new THREE.Vector3(1.3, 0, 0.9)), yaw: Math.PI - 1.1 });
  }
  if (n > 3) place('lookout', 0.13, rnd() < 0.5 ? -0.8 : 0.8, Math.PI);
  const first = Math.floor(rnd() * HANDS_WORK.length);
  for (let k = 0; spots.length < n; k++) {
    const pose = HANDS_WORK[(first + k) % HANDS_WORK.length], s = 0.16 + rnd() * 0.7;
    const side = rnd() < 0.5 ? -1 : 1;
    if (pose === 'lay') place(pose, s, side * 0.85, side * Math.PI / 2);                  // at a gun, facing out
    else place(pose, s, side * (0.15 + rnd() * 0.75), rnd() * Math.PI * 2);
  }
  return spots.slice(0, n);
}

export function buildShipModel(type, opts = {}) {
  if (!SHIP_SPECS[type]) type = 'brig';
  const spec = SHIP_SPECS[type];
  let faction = opts.faction || 'english';
  const geoFaction = faction;   // the colours baked into the geometry (setPaint recolours relative to them)
  const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
  const rnd = mulberry32(seed | 0);
  const T = getTypeGeo(type, faction);
  const { H, d, info, rig } = T;
  T.refs++;   // kept in the geometry cache until model.dispose()
  let live = true;

  const group = new THREE.Group();
  group.name = 'ship:' + type;

  // hull material per ship (carries damage + yard bracing uniforms); program shared
  const hullMat = makeHullMaterial(info.skinTex, info.skinRange);
  const hull = new THREE.Mesh(T.hullGeo, hullMat);
  hull.castShadow = true; hull.receiveShadow = true;
  hull.customDepthMaterial = hullMat.userData.depth;
  group.add(hull);

  const sailMat = makeSailMaterial(SAIL_COLOR);
  sailMat.userData.u.uPiv.value = hullMat.userData.u.uPiv.value;     // shared bracing state
  const sails = new THREE.Mesh(T.sailGeo, sailMat);
  sails.castShadow = true; sails.receiveShadow = true;   // half-tone, holed and tattered like the cloth (sail depth material)
  sails.customDepthMaterial = sailMat.userData.depth;
  sails.frustumCulled = false;
  group.add(sails);

  // flags
  const hoists = [];
  // a flag at a masthead goes with its topmast (same thresholds as the spars of rig.js)
  const goneAt = p => { const i = rig.masts.findIndex(M => M.headG && Math.hypot(M.headG.x - p.x, M.headG.y - p.y, M.headG.z - p.z) < 1); return i < 0 ? 2 : i === rig.fallIdx ? 0.8 : 0.9; };
  const eL = (3.6 + spec.length * 0.16) * (faction === 'pirate' ? 1.12 : 1), eH = eL * 0.62;
  // the ensign, on a staff made fast inside the taffrail and leaning aft: as tall as the staff leaves her above the
  // taffrail and its lantern (clear), her hoist along the staff
  const staff0 = info.ensign || { foot: info.ensignStaff.clone().add(new THREE.Vector3(0, -0.6, 0)), head: info.ensignStaff.clone().add(new THREE.Vector3(0, 2.4 + spec.length * 0.05, 0.9)), clear: info.ensignStaff.y + 0.4 };
  const staffTop = staff0.head, staffAxis = staffTop.clone().sub(staff0.foot), ensH = staffTop.y - 0.12 - staff0.clear;
  hoists.push({ pos: staffTop.clone().addScaledVector(staffAxis, -0.12 / staffAxis.y), kind: 0, L: ensH / 0.62, H: ensH, lean: staffAxis.clone().divideScalar(-staffAxis.y) });
  rig.pennants.forEach((p, i) => hoists.push({ pos: p.clone().add(new THREE.Vector3(0, -0.05, 0)), kind: 1, L: 5 + spec.length * 0.18, H: 0.8 + spec.length * 0.014, gone: rig.pennantGone?.[i] ?? goneAt(p) }));
  // main-mast ensign for big ships (flag at a masthead)
  {
    const mi = Math.min(rig.pennants.length - 1, d.masts.length > 2 ? 1 : 0);
    const p = rig.pennants[mi];
    hoists[1 + mi] = { pos: p.clone().add(new THREE.Vector3(0, -0.1, 0)), kind: 0, L: eL * 0.72, H: eH * 0.72, gone: rig.pennantGone?.[mi] ?? goneAt(p) };
  }
  if (rig.jbTip && info.jackHoist && opts.jack !== false) hoists.push({ pos: info.jackHoist.clone(), kind: 0, L: eL * 0.45, H: eH * 0.45 });   // opts.jack false: no bow jack (shipyard)
  const flagGeo = buildFlagGeometry(hoists);
  const flagMat = makeFlagMaterial(getFlagTex(faction));
  flagMat.userData.u.uDrop.value = staffTop.y - staff0.clear;
  const flags = new THREE.Mesh(flagGeo, flagMat);
  flags.castShadow = false; flags.customDepthMaterial = flagMat.userData.depth; flags.frustumCulled = false;
  group.add(flags);
  // the flags are only culled at the distant level: a sphere that holds them whichever way they stream
  flagGeo.boundingSphere.copy(T.hullGeo.boundingSphere).radius += eL + 5 + spec.length * 0.18;
  // ensign staff (separate tiny line in hull geo would need cache split per type; build a thin cylinder mesh instead -> merged into flags group via shared material)
  const staffR = 0.04 + spec.length * 0.0009, staffGeo = new THREE.CylinderGeometry(staffR * 0.7, staffR, staffAxis.length(), 6);
  const staff = new THREE.Mesh(staffGeo, _getStaffMat());
  staff.position.copy(staff0.foot).addScaledVector(staffAxis, 0.5);
  staff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), staffAxis.clone().normalize());
  staff.castShadow = true;
  group.add(staff);
  group.userData.staffGeo = staffGeo;

  // waterline foam skirt (transparent, drawn after the sea)
  const foamMat = makeFoamMaterial();
  const foam = new THREE.Mesh(T.foamGeo, foamMat);
  foam.renderOrder = 2; foam.castShadow = false; foam.receiveShadow = false;
  group.add(foam);

  // crew: one batched mesh a ship, a posed figure a man
  const spots = crewSpots(H, d, info, rnd, d.crew);
  for (const sp of spots) sp.geo = figureGeometry(sp.pose, Math.floor(rnd() * 2));
  const geos = [...new Set(spots.map(sp => sp.geo))];
  const crew = new THREE.BatchedMesh(spots.length, geos.reduce((k, g) => k + g.attributes.position.count, 0), geos.reduce((k, g) => k + g.index.count, 0), makeCrewMaterial(hullMat.userData.u));
  crew.castShadow = true; crew.receiveShadow = true;
  crew.perObjectFrustumCulled = false; crew.sortObjects = false;   // the whole crew is culled with its ship
  const geoIds = new Map(geos.map(g => [g, crew.addGeometry(g)]));
  const shirtCols = ['#e9e1cc', '#d8cfb8', '#7a2a22', '#3a4d6e', '#c8b48a', '#efe9dc', '#5a6b3a', '#a54a2a'];
  const col = new THREE.Color();
  spots.forEach((sp, i) => {
    sp.id = crew.addInstance(geoIds.get(sp.geo));
    crew.setColorAt(sp.id, col.set(shirtCols[Math.floor(rnd() * shirtCols.length)]));
    sp.phase = rnd() * 10; sp.scale = 0.94 + rnd() * 0.1;
  });
  group.add(crew);
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  let crewT = 0;
  function poseCrew(t) {
    const cdt = Math.max(0, Math.min(0.1, t - crewT)); crewT = t;
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const ph = t + sp.phase;
      let yaw = sp.yaw, lean = 0;
      if (sp.pose === 'idle' || sp.pose === 'boatswain') { lean = Math.sin(ph * 0.7) * 0.04; yaw += Math.sin(ph * 0.23) * 0.2; }
      else if (sp.pose === 'haul') { lean = -Math.max(0, Math.sin(ph * 2.2)) * 0.16; }                        // heaving on the rope
      else if (sp.pose === 'swab' || sp.pose === 'splice' || sp.pose === 'lay') { lean = Math.sin(ph * 1.8) * 0.07; yaw += Math.sin(ph * 0.9) * 0.08; }
      else lean = Math.sin(ph * 0.5) * 0.015;                                                                  // at his post
      _s.setScalar(sp.scale);
      // startled by a hit close by: he ducks (knees and back) at once, then straightens up over a second or so
      if (sp.duck > 0) {
        const k = Math.min(1, sp.duck); sp.duck -= cdt * 0.9;
        lean += 0.55 * k; _s.y *= 1 - 0.3 * k;
      }
      _e.set(lean, yaw, 0, 'YXZ'); _q.setFromEuler(_e);
      _p.copy(sp.p);
      _m4.compose(_p, _q, _s);
      crew.setMatrixAt(sp.id, _m4);
    }
  }
  poseCrew(0);
  crew.computeBoundingSphere();

  // lantern glow points (stern lanterns + the deck lantern)
  const glowPos = [], glowSize = [];
  for (const l of info.sternLanterns) { glowPos.push(l.x, l.y, l.z); glowSize.push(0.9 + spec.length * 0.012); }
  for (const l of info.lights) { glowPos.push(l.x, l.y, l.z); glowSize.push(0.55 + spec.length * 0.006); }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
  glowGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(glowSize, 1));
  const glow = new THREE.Points(glowGeo, getGlowMaterial());
  glow.frustumCulled = false; glow.renderOrder = 5;
  group.add(glow);

  // anchors (API)
  const cannonPorts = { port: [], starboard: [] };
  const zAxis = new THREE.Vector3(0, 0, 1);
  for (const side of ['port', 'starboard']) for (const pp of info.ports[side]) {
    const o = new THREE.Object3D();
    o.position.copy(pp.pos);
    o.quaternion.setFromUnitVectors(zAxis, pp.dir);
    o.userData.dir = pp.dir.clone();
    o.name = 'muzzle';
    group.add(o); cannonPorts[side].push(o);
  }
  for (const side of ['port', 'starboard']) cannonPorts[side].sort((a, b) => a.position.z - b.position.z);
  const mastTops = rig.tops.map(p => { const o = new THREE.Object3D(); o.position.copy(p); o.name = 'masttop'; group.add(o); return o; });
  const sternLanterns = info.sternLanterns.map(p => { const o = new THREE.Object3D(); o.position.copy(p); group.add(o); return o; });
  const ensignAnchor = new THREE.Object3D(); ensignAnchor.position.copy(staffTop); group.add(ensignAnchor);
  const bowAnchor = new THREE.Object3D(); bowAnchor.position.copy(rig.jbTip || rig.bsTip); group.add(bowAnchor);

  // ---------------- state
  const FAC_SAIL = { english: '#b3262e', spanish: '#b0242a', french: '#2c55a0', dutch: '#d9701f', pirate: '#1a1515' };
  sailMat.userData.u.uFac.value.set(FAC_SAIL[faction] || '#b3262e');
  sailMat.userData.u.uEmbIdx.value = EMBLEM_INDEX[faction] ?? 0;
  const hu = hullMat.userData.u, su = sailMat.userData.u, fu = flagMat.userData.u;
  // the foam lies on the same local sea surface as the hull's waterline: share the uniform objects
  { const fo = foamMat.userData.u; fo.uWP = hu.uWP; fo.uWQ = hu.uWQ; fo.uWH = hu.uWH; }
  // lantern light pools at night: A = centre of the stern lanterns, B = deck lantern (w = reach in m)
  if (info.sternLanterns.length) {
    const c = new THREE.Vector3(); for (const l of info.sternLanterns) c.add(l); c.divideScalar(info.sternLanterns.length);
    hu.uLampA.value.set(c.x, c.y, c.z, 4.5 + spec.length * 0.09);
  }
  if (info.lights[0]) hu.uLampB.value.set(info.lights[0].x, info.lights[0].y, info.lights[0].z, 5 + spec.length * 0.08);
  su.uLampA.value = hu.uLampA.value; su.uLampB.value = hu.uLampB.value; su.uLit = hu.uLit;
  const lampBase = [hu.uLampA.value.w, hu.uLampB.value.w];
  // detailed ships (QUALITY.shipDetail): the lanterns reach a little farther and their flame flickers, as a pool
  // that breathes on hull and sails alike (the two materials share these vectors)
  const lampReach = QUALITY.shipDetail ? [hu.uLampA.value.w * LAMP_REACH_DETAIL, hu.uLampB.value.w * LAMP_REACH_DETAIL] : null;
  const lampPhase = (seed % 97) * 0.37;
  const piv = hu.uPiv.value;
  for (let i = 0; i < 8; i++) piv[i].copy(rig.pivots[i]);
  const st = { set: opts.sailSetting ?? 0.5, brace: 0, boom: 0, fill: 1, side: 1, luff: 0, strike: 0, strikeTarget: 0, flagYaw: 0, hullD: 0, sailD: 0, far: false, dist: false, flat: false };
  let damageOverride = null;

  const model = {
    group, length: spec.length, beam: spec.beam, draft: spec.draft,
    deckHeight: info.deckHeight,
    rail: info.rail,
    sink: T.kit ? SINK_KIT : SINK,
    inside: info.inside,
    cannonPorts, mastTops, sternLanterns, ensignAnchor, bowAnchor,
    type, faction,
    // built here for want of her file; outdated: true once her own model can take its place (asks for it: ship.js)
    standIn: !!T.stopgap,
    get outdated() { return !!T.stopgap && prepareShipGeometry(type, faction); },
    get lodFar() { return st.far; },
    get lod() { return st.dist ? 2 : st.far ? 1 : 0; },
    update(dt, t, o = {}) {
      updateGlobals(t);
      const snap = !st.init || dt === 0; st.init = true;
      const k = snap ? 1 : Math.min(1, dt * 2.5);
      const target = o.sailSetting ?? st.set;
      st.set += (target - st.set) * Math.min(1, dt * 1.2);
      if (dt === 0) st.set = target;
      // wind relative to bow: windRel = bearing wind comes FROM (0 = nose, +PI/2 starboard). Fallback: game wind.
      let wr = o.windRel;
      if (wr == null || !Number.isFinite(wr)) wr = Math.PI * 0.7;
      const off = Math.abs(wr);                      // 0 head-to-wind, PI dead astern
      const fromStbd = wr >= 0 ? 1 : -1;
      // yards brace round as the wind comes forward (max ~35 deg); fore-and-aft booms swing to leeward
      const braceT = -fromStbd * Math.max(0, Math.min(0.62, (Math.PI - off) * 0.42));
      const boomT = fromStbd * Math.max(0.12, Math.min(1.1, (off - 0.35) * 0.55));
      st.brace += (braceT - st.brace) * k * 0.5;
      st.boom += (boomT - st.boom) * k * 0.5;
      if (snap) { st.brace = braceT; st.boom = boomT; }
      // fill: square sails billow forward (toward -Z) when wind from aft half; aback when head to wind
      const luffIn = o.luff != null ? o.luff : Math.max(0, 1 - off / 0.7);
      st.luff += (luffIn - st.luff) * k;
      const fillT = (off > 1.0 ? 1 : off / 1.0) * (1 - st.luff * 0.9) - st.luff * 0.15;
      st.fill += (fillT - st.fill) * k;
      const sideT = -fromStbd * (1 - st.luff * 0.85);
      st.side += (sideT - st.side) * k;
      if (rig.swing) rig.swing.forEach(([brace, boom], i) => { piv[i].z = st.brace * brace + st.boom * boom; });
      else {
      for (let i = 0; i < 3; i++) { piv[2 * i].z = st.brace; }
      for (let i = 0; i < 4; i++) {
        const md = d.masts[i]; if (!md) continue;
        if (md.rig === 'square' && !md.spanker) piv[2 * i + 1].z = st.brace;
        else piv[2 * i + 1].z = md.rig === 'lateen' ? st.boom * 0.55 : st.boom;
      }
      if (d.masts[3]) piv[6].z = 0;  // headsail pivot
      piv[6].z = st.boom * 0.35;
      }
      su.uSet.value = st.set; su.uFill.value = st.fill; su.uSide.value = st.side; su.uLuff.value = st.luff;
      su.uGust.value = Math.min(1, (o.speed || 0) / 10);
      // flags stream downwind (in local frame); wind comes FROM wr, so flag points toward wr + PI
      const flyDir = wr + Math.PI;            // local heading of the fly
      let dy = flyDir - st.flagYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      st.flagYaw += snap ? dy : dy * k;
      // local yaw in flag shader: dirL = (sin yaw, 0, -cos yaw) with heading convention -> local heading
      fu.uYaw.value = st.flagYaw;
      fu.uWind.value = 1;
      st.strike += (st.strikeTarget - st.strike) * (snap ? 1 : Math.min(1, dt * 0.6));
      fu.uStrike.value = st.strike;
      { const sp = Math.abs(o.speed || 0); const fm = foamMat.userData.u.uSpeed; fm.value += (sp - fm.value) * (snap ? 1 : Math.min(1, dt * 1.5)); }
      const dmg = damageOverride || o.damage;
      if (dmg) this.setDamage(dmg);
      const cam = typeof window !== 'undefined' ? window.__game?.camera : null;
      const camR = cam ? cam.position.distanceTo(group.position) : 0;
      const camD = camR * (cam?.fov || 52) / 52;   // zoom-aware range
      crew.visible = !cam || camD < 70;
      // hull LOD with hysteresis (far: no guns, rails, beads, ratlines or running rigging; coarse skin).
      // Only for models in the world scene: port stages (shipyard) render their own camera -> always the full model.
      let root = group; while (root.parent) root = root.parent;
      const inWorld = !!cam && root === window.__game.scene;
      const far = inWorld && (st.far ? camD > lodNearM() : camD > lodFarM());
      // sea-only shading (day glass, gilding glints, lantern pools, flag folds): off on port stages and the duel deck
      hu.uSea.value = su.uSea.value = fu.uSea.value = inWorld && !hu.uDuel.value ? 1 : 0;
      // waterline: the local wave surface from the ship's buoyancy samples (flat y = 0 off the world sea)
      { const w = hu.uSea.value ? o.water : null;
        if (w) { hu.uWP.value.set(w[0], w[1], w[2], Math.max(1, w[3])); hu.uWQ.value.set(w[4], w[5], Math.max(0.5, w[6]), 0); hu.uWH.value.set(w[7], w[8], w[9], w[10]); }
        else { hu.uWP.value.set(0, 0, 0, 1); hu.uWH.value.set(0, 0, 0, 0); } }
      glowGeo.setDrawRange(0, hu.uSea.value ? Infinity : info.sternLanterns.length);   // deck lantern: sea only
      // night readability (NIGHT_SHIP): 1 for the player's ship and ships within `near` m of it, 0 beyond `far`
      let lit = 0;
      if (hu.uSea.value && GLOBAL.uNight.value > 0) {
        const pg = window.__game?.player?.model?.group;
        if (pg === group) lit = 1;
        else if (pg) { const dd = pg.position.distanceTo(group.position); lit = 1 - THREE.MathUtils.smoothstep(dd, NIGHT_SHIP.near, NIGHT_SHIP.far); }
      }
      hu.uLit.value = lit;
      if (hu.uSea.value && GLOBAL.uNight.value > 0) {
        const rk = 1 + NIGHT_SHIP.reach * lit;
        const f = lampReach ? (a) => 1 + 0.05 * Math.sin(t * 11 + a) + 0.035 * Math.sin(t * 23 + a * 2.3) + 0.03 * Math.sin(t * 5.3 + a * 0.7) : () => 1;
        hu.uLampA.value.w = (lampReach ? lampReach[0] : lampBase[0]) * f(lampPhase) * rk; hu.uLampB.value.w = (lampReach ? lampReach[1] : lampBase[1]) * f(lampPhase + 1.7) * rk;
      }
      // distant level with its own hysteresis: lighter hull geometry, the same sails, no ensign staff (a tenth of a
      // pixel wide), sails and flags culled against the view like the hull (their animation moves them a few pixels
      // at most at that range)
      const dist = far && (st.dist ? camD > lodDistBackM() : camD > lodDistM());
      if (far !== st.far || dist !== st.dist) {
        st.far = far; st.dist = dist;
        hull.geometry = dist ? T.hullGeoDist : far ? T.hullGeoFar : T.hullGeo;
        sails.frustumCulled = flags.frustumCulled = dist;
        staff.visible = !dist;
      }
      // distant level: the lantern glow is drawn at night only (by day it is under a pixel and nearly transparent),
      // the foam skirt only when seen from above (from near sea level it is under a pixel high)
      glow.visible = !dist || GLOBAL.uNight.value > 0.02;
      const above = camR > 0 ? (cam.position.y - group.position.y) / camR : 1;
      st.flat = dist && above < (st.flat ? 0.045 : 0.035);
      foam.visible = !st.flat;
      // sails are never frustum-culled (vertex-animated), so only ships near the camera (inside the ±90–150 m shadow
      // box around it) draw them into the shadow map
      sails.castShadow = !cam || camD < 170;
      if (crew.visible) poseCrew(t);
    },
    setDamage({ hull: h = 0, sails: s = 0 } = {}) {
      // spars that the shader hides at a damage threshold (rig.js aBreak 10.8 / 10.9 / 10.97) now break off
      // and fall: hand a falling-spar proxy to the FX when the sail damage crosses each threshold upward
      const prevS = hu.uSailDmg.value, ns = Math.max(0, Math.min(1, s));
      if (ns > prevS && !damageOverride?.silent) {
        const fxs = typeof window !== 'undefined' ? window.__game?.fx : null;
        if (fxs?.fallingSpar) rig.masts.forEach((M, i) => {
          if (!M.headL || !M.headG) return;
          const fall = i === rig.fallIdx;
          if (fall && prevS < 0.8 && ns >= 0.8) fxs.fallingSpar(group, M.headL, M.headG, M.r * 0.6);
          if (!fall && prevS < 0.9 && ns >= 0.9 && M.headT && M.headT !== M.headG) fxs.fallingSpar(group, M.headT, M.headG, M.r * 0.4);
          if (!fall && prevS < 0.97 && ns >= 0.97) fxs.fallingSpar(group, M.headL, M.headT || M.headG, M.r * 0.6);
        });
      }
      hu.uHullDmg.value = Math.max(0, Math.min(1, h));
      hu.uSailDmg.value = Math.max(0, Math.min(1, s));
      su.uSailDmg.value = fu.uSailDmg.value = hu.uSailDmg.value;
    },
    setFlag(f) {
      faction = f; model.faction = f;
      flagMat.map = getFlagTex(f); flagMat.needsUpdate = true; su.uFac.value.set(FAC_SAIL[f] || '#b3262e'); su.uEmbIdx.value = EMBLEM_INDEX[f] ?? 0;
      st.strikeTarget = 0;
    },
    strikeFlag() { st.strikeTarget = 1; },
    // a shot struck home at local z (bow = -z): the men within ~9 m of it duck
    startle(z, amount = 1) {
      if (!crew.visible) return;
      for (const sp of spots) { const d = Math.abs(sp.p.z - z); if (d < 9) sp.duck = Math.max(sp.duck || 0, amount * (1.5 - d / 9)); }
    },
    setSailColor(hex) { su.uColor.value.set(hex); },
    paint: null,
    setPaint(p) {
      if (!p) { hu.uPaintOn.value = 0; su.uColor.value.set(SAIL_COLOR); model.paint = null; return; }
      hu.uPaint0.value.set(FACTION_PAINT[geoFaction] || FACTION_PAINT.english); hu.uTrim0.value.set(FACTION_TRIM[geoFaction] || FACTION_TRIM.english);
      hu.uPaint1.value.set(p.hull || FACTION_PAINT[geoFaction] || FACTION_PAINT.english); hu.uTrim1.value.set(p.trim || FACTION_TRIM[geoFaction] || FACTION_TRIM.english);
      hu.uPaintOn.value = 1;
      su.uColor.value.set(p.sails || SAIL_COLOR);
      model.paint = { hull: p.hull, trim: p.trim, sails: p.sails || SAIL_COLOR };
    },
    // close-up deck dressing for the sword duel: hides boat/hatches/clutter, adds carved & gilded set dressing
    setDuelMode(on = true) {
      hu.uDuel.value = on ? 1 : 0;
      if (on && !model._duelDeck && !T.kit) { model._duelDeck = buildDuelDressing(H, d, info, null); group.add(model._duelDeck); }
      if (model._duelDeck) model._duelDeck.visible = !!on;
    },
    // override the damage that ship.js passes in (showcase / debugging)
    forceDamage(dmg) { damageOverride = dmg; if (dmg) model.setDamage(dmg); },
    setWear(w) { if (Number.isFinite(w)) hu.uWear.value = Math.max(0, Math.min(1, w)); },
    get wear() { return hu.uWear.value; },
    dispose() {
      hullMat.dispose(); hullMat.userData.depth.dispose();
      sailMat.dispose(); sailMat.userData.depth.dispose();
      flagMat.dispose(); flagMat.userData.depth.dispose(); foamMat.dispose();
      flagGeo.dispose(); glowGeo.dispose(); group.userData.staffGeo?.dispose();
      crew.material.dispose(); crew.dispose();
      model._duelDeck?.userData.dispose?.();
      if (live) { live = false; T.refs--; if (T.gone) releaseGeo(T); trimGeoCache(); }
    },
  };
  if (opts.paint) model.setPaint(opts.paint);
  model.update(0, 0, { sailSetting: st.set });
  return model;
}

let _staffMat = null;
function _getStaffMat() {
  if (!_staffMat) _staffMat = new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: 0.75 });
  return _staffMat;
}

// Moored / harbour LOD (used by src/world/towns/towns.js): raw cached geometry of a type, for static merged copies
// (sails are furled by the sail shader with uSet = 0; bracing pivots stay at rest).
export function getShipStaticParts(type, faction = 'english') {
  if (!SHIP_SPECS[type]) type = 'brig';
  const T = getTypeGeo(type, faction);
  return { sink: T.kit ? SINK_KIT : SINK, hullGeo: T.hullGeo, hullGeoFar: T.hullGeoFar, sailGeo: T.sailGeo, foamGeo: T.foamGeo, tops: T.rig.tops, pennants: T.rig.pennants, spec: SHIP_SPECS[type] };
}
