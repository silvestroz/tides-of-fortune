// Discoveries during crossings: pure tables and functions (importable in node, no DOM, no three.js). The system that
// runs them is src/game/discoveries.js (game.discoveries); the 3D pieces are src/world/discoveryArt.js.
// Two families of finds, both called out by the lookout and marked on the compass and the sea chart:
//   places      wrecks on a reef, hidden coves, beacons on a headland, named rocks. Drawn once FOR EACH CAREER from
//               state.discoveries.seed (drawPlaces), so two careers never share their places and a reloaded career
//               keeps its own. Visited once (sail within PLACE_KINDS[k].visitR of the place's anchorage): written on
//               the world map, counted in its region's exploration percentage, a small reward.
//   encounters  things adrift met at sea, spawned 300–800 m off the player's course (encounterSpot): floating barrels,
//               castaways, a bottle, a smugglers' longboat, a drifting ship. Collected by sailing alongside
//               (ENCOUNTERS[k].reachR), one small outcome each (encounterOutcome).
// Tables:
//   DISCOVERY        rhythm, sighting range, spawn geometry, clearances (see the comments on each field)
//   PLACE_KINDS      per place kind: draw weight, terrain window of the site, anchorage search, visit radius, texts
//   REGIONS          the explored regions (island groups of the archipelago), places drawn in each, label point
//   ENCOUNTERS       per encounter kind: draw weight, reach radius, outcome ranges (gold and goods × the zone reward)
//   NAMES            original name parts of the places
// Functions:
//   regionOf(islands, x, z) → region id          nearest island (spine capsules / atoll ring), its REGIONS group
//   drawPlaces(seed, world) → [place]            world = { height(x, z), islands (world.js islands, with spine or
//                                                center/ringR), avoid: [{ x, z, r }], half }
//   encounterSpot(rnd, from, world) → { x, z } | null   a spot off the course of `from` = { x, z, heading, keel }
//   pickEncounter(rnd) → kind · encounterOutcome(kind, rnd, ctx) → outcome spec (applied by the system)
//   placeReward(kind, rnd, reward) → outcome spec · sideWords(rel) → 'starboard bow'… · lookoutLine(kind, rnd, side)
//   expectedValue(tier, { menValue, pieceValue }) → { perEncounter, perPlace, perHour } (balance check, test tool)
import { mulberry32 } from '../core/rng.js';

export const DISCOVERY = {
  // rhythm, in seconds of calm sailing (mode 'sail', no fight, no storm, prologue over): one sighting every
  // gap[0]–gap[1] s; a place passed within sight is called after minGap s since the last call; the first call
  // of a session comes after `first` s; when no spot fits, the director tries again after `retry` s
  gap: [60, 90], minGap: 35, first: 40, retry: 6,
  sightR: 900,            // m: lookout's range (× spyglass: fortune.fx.viewMul 1.25 / 1.5)
  placeMinD: 250,         // m: a place closer than this when it comes into sight is not called out (it is right there)
  showR: 2600,            // m: places drawn in 3D within this distance of the camera
  markR: 2600,            // m: a sighted place stays marked on the compass / chart within this distance
  lateral: [300, 800],    // m: an encounter lies this far off the course line…
  ahead: [250, 650],      // m: …and this far ahead (× spyglass)
  deep: 6,                // m: minimum depth of an encounter and of a place's anchorage (MISSIONS.deep)
  pathDeep: 3.5,          // m: depth kept along the straight line from the ship to an encounter (no reef between)
  life: 200,              // s: an encounter drifts away after this long
  lostK: 1.4,             // an encounter farther than lostK × sighting range is lost from sight (left astern)
  clear: { port: 1100, village: 750, cove: 650, place: 500, mission: 600, storm: 1.25 },   // m (storm: × radius)
};

// site window = terrain height (m, < 0 under water) where the piece stands; anchorMax = farthest anchorage (deep
// water the player reaches) from the site; visitR = radius around the anchorage that counts as a visit
export const PLACE_KINDS = {
  wreck:  { w: 0.34, site: [-2.6, -0.4], anchorMax: 240, visitR: 170, icon: 'wreck', label: 'Wreck', verb: 'Wreck charted' },
  cove:   { w: 0.22, site: [0.3, 2.2], anchorMax: 300, visitR: 190, icon: 'palm', label: 'Cove', verb: 'Cove charted' },
  beacon: { w: 0.22, site: [5, 40], coast: 140, anchorMax: 340, visitR: 220, icon: 'spyglass', label: 'Beacon', verb: 'Beacon charted' },
  rock:   { w: 0.2, site: [-1.2, 1.2], anchorMax: 240, visitR: 180, icon: 'spyglass', label: 'Rock', verb: 'Rock charted' },
};
export const PLACE_IDS = Object.keys(PLACE_KINDS);

// explored regions: the island groups of the archipelago; `at` = where the chart writes the region's name and
// percentage (open water); `places` drawn per career
export const REGIONS = [
  { id: 'great', name: 'The Great Isles', places: 8, at: [-2300, -1700], islands: ['cuba', 'juventud', 'jamaica', 'hispaniola', 'tortuga', 'puertorico', 'navassa', 'rk_teeth'] },
  { id: 'banks', name: 'The Shoal Banks', places: 6, at: [700, -5300], islands: ['newprovidence', 'andros', 'exuma', 'eleuthera', 'caysal', 'alacranes'] },
  { id: 'windward', name: 'The Windward Isles', places: 7, at: [5200, 2300], islands: ['antigua', 'statia', 'guadeloupe', 'dominica', 'martinique', 'barbados', 'grenada', 'rk_pelican'] },
  { id: 'dry', name: 'The Dry Isles', places: 4, at: [2600, 4400], islands: ['aruba', 'curacao', 'bonaire'] },
  { id: 'main', name: 'The Mainland Shore', places: 5, at: [-1200, 6500], islands: ['main'] },
  { id: 'western', name: 'The Western Cays', places: 5, at: [-6500, 300], islands: ['grandcayman', 'cozumel', 'swan', 'providencia'] },
  { id: 'open', name: 'The Open Sea', places: 5, at: [-2000, 2900], islands: ['islaverde', 'serrana', 'roncador', 'rk_gulls', 'rk_sentinel', 'rk_morro'] },
];
export const REGION_BY_ID = Object.fromEntries(REGIONS.map(r => [r.id, r]));
const REGION_OF_ISLAND = Object.fromEntries(REGIONS.flatMap(r => r.islands.map(i => [i, r.id])));

// encounter outcomes (tier I; gold and goods × ZONE_TIERS[tier].reward, men and map pieces are not scaled)
export const ENCOUNTERS = {
  barrels:   { w: 0.30, reachR: 55, icon: 'net', label: 'Barrels adrift', goods: ['food', 'salt', 'timber', 'sugar', 'rum'], qty: [1, 2] },
  castaways: { w: 0.20, reachR: 60, icon: 'palm', label: 'Castaways', men: [1, 3] },
  bottle:    { w: 0.08, reachR: 45, icon: 'treasure', label: 'A bottle', piece: 0.15, gold: [10, 30] },
  smugglers: { w: 0.18, reachR: 70, icon: 'net', label: 'Smugglers’ longboat', goods: ['tobacco', 'rum', 'indigo'], qty: [1, 1], gold: [30, 50] },
  derelict:  { w: 0.24, reachR: 85, icon: 'wreck', label: 'Drifting hulk', gold: [15, 35], food: [1, 2], patch: 0.2, patchHull: 0.03 },
};
export const ENCOUNTER_IDS = Object.keys(ENCOUNTERS);

// places: one-off rewards (tier I, gold and provisions × the zone reward)
export const PLACE_REWARDS = {
  wreck: { gold: [40, 90] },
  cove: { food: [4, 8], morale: 2 },
  beacon: { reveal: 2 },          // the keeper marks the nearest uncharted places on your chart
  rock: { food: [1, 3] },         // seabirds' eggs
};

// original name parts (every career draws its own, without repeats)
export const NAMES = {
  wreck: ['Hopeful Ann', 'Silver Plover', 'Constant Mary', 'Two Brothers', 'Goodwife', 'Merry Lark', 'Saint Bride', 'Prudence',
    'Bonny Kate', 'Black Swan', 'Fortitude', 'Lady Grey', 'Morning Star', 'Swift Return', 'Patience', 'Grey Heron'],
  cove: ['Smuggler’s', 'Freshwater', 'Turtle-shell', 'Lantern', 'Quiet', 'Parrot', 'Mangrove', 'Hollow', 'Cutlass', 'Gull’s', 'Hermit', 'Driftwood'],
  coveTail: ['Cove', 'Creek', 'Inlet', 'Hole', 'Bight'],
  beacon: ['Saint Elmo', 'Widow’s', 'Cape Sorrow', 'Old Tom’s', 'Watchfire', 'Merrow', 'Grey Friar', 'Long Night', 'Pilot’s', 'Harbinger'],
  beaconTail: ['Light', 'Beacon', 'Fire'],
  rock: ['The Anvil', 'The Old Bishop', 'The Kettle', 'The Three Sisters', 'The Sleeping Dog', 'The Thimble', 'The Hangman',
    'The Organ Pipes', 'The Cradle', 'The Loaf', 'The Weeping Stone', 'The Gibbet', 'The Crooked Finger', 'The Hen and Chicks'],
};

// the lookout's cries (original): {side} = 'starboard bow'…, written in the journal with the distance
export const LOOKOUT = {
  wreck: ['A wreck on the reef, off the {side}!', 'Masts on the rocks, {side}! Some poor ship came to grief there.'],
  cove: ['An inlet on the {side}, captain, not on any chart!', 'A cove there, {side}: smoke rising behind the palms.'],
  beacon: ['A beacon on the headland, {side}!', 'A light-tower, {side}! Somebody keeps a fire there.'],
  rock: ['Rock off the {side}, a strange one!', 'A stack off the {side}, shaped like nothing I know.'],
  barrels: ['Barrels in the water, {side}!', 'Flotsam on the {side}: casks, by the look of them!'],
  castaways: ['A raft on the {side}, and men waving!', 'Castaways, {side}! They have seen us!'],
  bottle: ['Something glinting on the {side}… a bottle!', 'A bottle bobbing off the {side}, corked tight!'],
  smugglers: ['A longboat on the {side}, rowing hard and showing no colours!', 'Small boat, {side}: smugglers, I’d wager.'],
  derelict: ['A ship adrift on the {side}, no one at the helm!', 'Hulk on the {side}! Dismasted and drifting.'],
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rint = (rnd, [a, b]) => a + Math.floor(rnd() * (b - a + 1));
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
function weighted(rnd, table) {
  let sum = 0; for (const k in table) sum += table[k].w;
  let r = rnd() * sum;
  for (const k in table) { r -= table[k].w; if (r <= 0) return k; }
  return Object.keys(table).pop();
}

// distance from (x, z) to the shore of an island of world.js (spine of tapered capsules, or atoll ring)
export function islandDist(i, x, z) {
  if (i.spine?.length) {
    let d = Infinity;
    for (let k = 0; k < i.spine.length; k++) {
      const [ax, az, ar] = i.spine[k], [bx, bz, br] = i.spine[Math.min(k + 1, i.spine.length - 1)];
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
      const t = L2 > 0 ? clamp(((x - ax) * vx + (z - az) * vz) / L2, 0, 1) : 0;
      d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t) - (ar + (br - ar) * t));
    }
    return d;
  }
  const c = i.center || [i.x, i.z];
  return Math.abs(Math.hypot(x - c[0], z - c[1]) - (i.ringR || i.radius || 100)) - (i.ringW || 0);
}
export function regionOf(islands, x, z) {
  let best = null, bd = Infinity;
  for (const i of islands || []) { const d = islandDist(i, x, z); if (d < bd) { bd = d; best = i; } }
  return REGION_OF_ISLAND[best?.id] || 'open';
}

// nearest anchorage of a site: the first deep point along 16 rays, open to the sea beyond (no lagoon, no reef ring)
function anchorage(world, x, z, maxR, deep) {
  let best = null;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2, dx = Math.sin(a), dz = -Math.cos(a);
    for (let r = 30; r <= maxR; r += 15) {
      const ax = x + dx * r, az = z + dz * r;
      if (world.height(ax, az) > -deep) continue;
      let open = true;
      for (let s = 40; s <= 240 && open; s += 40) if (world.height(ax + dx * s, az + dz * s) > -deep * 0.6) open = false;
      if (open && (!best || r < best.r)) best = { x: ax, z: az, r, dx, dz };
      break;
    }
  }
  return best;
}

// the places of a career: deterministic for (seed, world)
export function drawPlaces(seed, world) {
  const rnd = mulberry32((seed >>> 0) ^ 0x5eed5eed), half = (world.half ?? 8000) - 350;
  const byId = Object.fromEntries((world.islands || []).map(i => [i.id, i]));
  const used = { wreck: new Set(), cove: new Set(), beacon: new Set(), rock: new Set() };
  const out = [], avoid = world.avoid || [];
  const far = (x, z) => avoid.every(o => Math.hypot(o.x - x, o.z - z) >= o.r) && out.every(p => Math.hypot(p.ax - x, p.az - z) >= DISCOVERY.clear.place);
  const nameFor = kind => {
    const pool = kind === 'wreck' ? NAMES.wreck : kind === 'rock' ? NAMES.rock : kind === 'cove' ? NAMES.cove : NAMES.beacon;
    let n = null;
    for (let t = 0; t < 30 && (!n || used[kind].has(n)); t++) {
      const base = pick(rnd, pool);
      n = kind === 'cove' ? `${base} ${pick(rnd, NAMES.coveTail)}` : kind === 'beacon' ? `${base} ${pick(rnd, NAMES.beaconTail)}` : base;
    }
    used[kind].add(n);
    return kind === 'wreck' ? `Wreck of the ${n}` : n;
  };
  for (const R of REGIONS) {
    const isl = R.islands.map(id => byId[id]).filter(Boolean);
    if (!isl.length) continue;
    const nodes = [];   // sampling nodes: spine points and atoll rings, weighted by size
    for (const i of isl) {
      if (i.spine?.length) for (const [x, z, r] of i.spine) nodes.push({ x, z, r, w: Math.sqrt(r) });
      else { const c = i.center || [i.x, i.z]; nodes.push({ x: c[0], z: c[1], r: (i.ringR || 200) + (i.ringW || 0), w: Math.sqrt(i.ringR || 200) * 1.2 }); }
    }
    const wsum = nodes.reduce((s, n) => s + n.w, 0);
    let made = 0, tries = 0;
    // every region gets each kind at least once when it has room for it, then kinds by weight
    const order = PLACE_IDS.slice().sort(() => rnd() - 0.5);
    while (made < R.places && tries++ < 8000) {
      const kind = made < order.length && tries < 1200 ? order[made] : weighted(rnd, PLACE_KINDS), K = PLACE_KINDS[kind];
      let r = rnd() * wsum, n = nodes[0];
      for (const nd of nodes) { r -= nd.w; if (r <= 0) { n = nd; break; } }
      const a = rnd() * Math.PI * 2, d = n.r * (0.55 + rnd() * 0.9) + rnd() * 380;
      const x = n.x + Math.sin(a) * d, z = n.z - Math.cos(a) * d;
      if (Math.abs(x) > half || Math.abs(z) > half) continue;
      const h = world.height(x, z);
      if (h < K.site[0] || h > K.site[1]) continue;
      if (K.coast) {   // a headland: the sea within `coast` metres
        let sea = false;
        for (let k = 0; k < 8 && !sea; k++) { const b = k / 8 * Math.PI * 2; if (world.height(x + Math.sin(b) * K.coast, z - Math.cos(b) * K.coast) < -1) sea = true; }
        if (!sea) continue;
      }
      const an = anchorage(world, x, z, K.anchorMax, DISCOVERY.deep);
      if (!an || Math.abs(an.x) > half || Math.abs(an.z) > half || !far(an.x, an.z) || !far(x, z)) continue;
      const id = `${R.id}-${kind}-${made}`;
      out.push({ id, kind, region: R.id, name: nameFor(kind), x, z, ax: an.x, az: an.z, yaw: Math.atan2(an.dx, -an.dz) + (rnd() - 0.5) * 0.8, seed: Math.floor(rnd() * 1e9) });
      made++;
    }
  }
  return out;
}

// a spot for an encounter: lateral offset off the course line, ahead of the ship, in deep open water, with deep
// water all the way from the ship. world = { height, okSpot(x, z) (clearances, storms), half }; from.keel ≤ 0
export function encounterSpot(rnd, from, world, view = 1) {
  const D = DISCOVERY, half = (world.half ?? 8000) - 300;
  const fx = Math.sin(from.heading), fz = -Math.cos(from.heading), rx = Math.cos(from.heading), rz = Math.sin(from.heading);
  const need = Math.max(D.deep, -(from.keel ?? -3) + 3);
  for (let t = 0; t < 30; t++) {
    const side = rnd() < 0.5 ? -1 : 1, lat = D.lateral[0] + rnd() * (D.lateral[1] - D.lateral[0]), ah = (D.ahead[0] + rnd() * (D.ahead[1] - D.ahead[0])) * view;
    const x = from.x + fx * ah + rx * side * lat, z = from.z + fz * ah + rz * side * lat;
    if (Math.abs(x) > half || Math.abs(z) > half) continue;
    if (world.height(x, z) > -need) continue;
    let ok = true;
    for (let k = 1; k <= 10 && ok; k++) { const u = k / 10; if (world.height(from.x + (x - from.x) * u, from.z + (z - from.z) * u) > -D.pathDeep) ok = false; }
    for (let k = 0; k < 6 && ok; k++) { const b = k / 6 * Math.PI * 2; if (world.height(x + Math.sin(b) * 90, z - Math.cos(b) * 90) > -need * 0.7) ok = false; }   // room to come alongside
    if (!ok || (world.okSpot && !world.okSpot(x, z))) continue;
    return { x, z, side, lat, ahead: ah };
  }
  return null;
}

export function pickEncounter(rnd) { return weighted(rnd, ENCOUNTERS); }

// outcome of an encounter (the system applies it): ctx = { reward, room (free hold units), berths (men the ship can
// still take), mapOpen (a treasure map piece can still be found), uncharted (places to reveal) }
export function encounterOutcome(kind, rnd, ctx = {}) {
  const E = ENCOUNTERS[kind], k = ctx.reward || 1, o = { kind, gold: 0, goods: null, food: 0, men: 0, piece: false, reveal: 0, hull: 0, morale: 0 };
  if (!E) return o;
  if (kind === 'barrels') {
    const good = pick(rnd, E.goods), qty = Math.max(1, Math.round(rint(rnd, E.qty) * k));
    if (good === 'food') o.food = qty; else o.goods = { [good]: qty };
  } else if (kind === 'castaways') {
    o.men = rint(rnd, E.men); o.morale = 1;
  } else if (kind === 'bottle') {
    if (ctx.mapOpen && rnd() < E.piece) o.piece = true;
    else if ((ctx.uncharted || 0) > 0 && rnd() < 0.5) o.reveal = 1;
    else o.gold = Math.round(rint(rnd, E.gold) * k);
  } else if (kind === 'smugglers') {
    o.goods = { [pick(rnd, E.goods)]: Math.max(1, Math.round(rint(rnd, E.qty) * k)) };
    o.altGold = Math.round(rint(rnd, E.gold) * k);   // paid instead when the hold has no room
  } else if (kind === 'derelict') {
    o.gold = Math.round(rint(rnd, E.gold) * k); o.food = Math.max(1, Math.round(rint(rnd, E.food) * k));
    if (rnd() < E.patch) o.hull = E.patchHull;
  }
  return o;
}

export function placeReward(kind, rnd, reward = 1) {
  const R = PLACE_REWARDS[kind] || {}, o = { kind, gold: 0, food: 0, reveal: R.reveal || 0, morale: R.morale || 0 };
  if (R.gold) o.gold = Math.round(rint(rnd, R.gold) * reward);
  if (R.food) o.food = Math.max(1, Math.round(rint(rnd, R.food) * reward));
  return o;
}

// relative bearing (rad, 0 = dead ahead, + = to starboard) → the lookout's words
export function sideWords(rel) {
  const a = Math.atan2(Math.sin(rel), Math.cos(rel)), s = a >= 0 ? 'starboard' : 'port', b = Math.abs(a);
  if (b < 0.2) return 'dead ahead';
  if (b > 2.95) return 'dead astern';
  return `${s} ${b < 1.05 ? 'bow' : b < 2.1 ? 'beam' : 'quarter'}`;
}
export function lookoutLine(kind, rnd, side) {
  const L = LOOKOUT[kind] || LOOKOUT.barrels, t = pick(rnd, L);
  return side === 'dead ahead' || side === 'dead astern' ? t.replace(/(on |off )?the \{side\}/, side).replace(/, {side}/, ', ' + side) : t.replace('{side}', side);
}

// expected value in gold (goods at their base price, men at the tavern bounty, a map piece at the traveller's
// price) of an encounter and of a place at tier `tier`, and per hour of sailing at the target rhythm with
// `placeShare` of the calls being places and every find collected
export function expectedValue(tier = 1, { reward = 1, prices = {}, menValue = 25, pieceValue = 450, placeShare = 0.15, rhythm = (DISCOVERY.gap[0] + DISCOVERY.gap[1]) / 2, n = 4000 } = {}) {
  const rnd = mulberry32(99 + tier), price = g => prices[g] ?? 30;
  const value = o => o.gold + (o.food || 0) * price('food') + (o.men || 0) * menValue + (o.piece ? pieceValue : 0)
    + Object.entries(o.goods || {}).reduce((s, [g, q]) => s + q * price(g), 0) + (o.hull ? 30 : 0);
  let enc = 0, pl = 0;
  for (let i = 0; i < n; i++) enc += value(encounterOutcome(pickEncounter(rnd), rnd, { reward, mapOpen: true, uncharted: 3 }));
  for (let i = 0; i < n; i++) pl += value(placeReward(weighted(rnd, PLACE_KINDS), rnd, reward));
  enc /= n; pl /= n;
  const perCall = enc * (1 - placeShare) + pl * placeShare;
  return { perEncounter: Math.round(enc), perPlace: Math.round(pl), perHour: Math.round(perCall * 3600 / rhythm) };
}
