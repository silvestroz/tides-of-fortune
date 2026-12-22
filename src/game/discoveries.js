// Discoveries during crossings (game.discoveries): the lookout calls out places and things adrift, the compass and
// the sea chart point at them, the player chooses to make the detour or not. Tables and draw logic:
// src/data/discoveries.js; 3D pieces: src/world/discoveryArt.js; chart layer: drawMap() below (worldMap 'finds').
// Smoke (castaways' signal, cove fire, beacon) is drawn by the game's own smoke particles (game.fx.smokePS: soft,
// lit, carried by the wind; no draw call or program of its own); a column coming into view is born already standing.
// Rules:
//   rhythm      one call every DISCOVERY.gap s of calm sailing (mode 'sail', not in a fight — audio.combat, engaged
//               camera, hostile ship < 1,500 m —, not in a storm, prologue over, not frozen); a place that comes into
//               the lookout's range is called once DISCOVERY.minGap s have passed since the last call
//   range       DISCOVERY.sightR × fortune.fx.viewMul (spyglass levels 1 / 2: ×1.25 / ×1.5)
//   places      the career's own (drawPlaces from state.discoveries.seed), visited by sailing within
//               PLACE_KINDS[k].visitR of their anchorage (automatic: no key, no stop, the detour is the choice)
//   encounters  one at a time, 300–800 m off the course in deep open water; collected by sailing alongside
//               (ENCOUNTERS[k].reachR); lost when left far astern, after DISCOVERY.life s, or when the next call is due
//               while it lies abaft the beam
//   rewards     × ZONE_TIERS[tier].reward of the spot (gold, goods, provisions; men and map pieces unscaled)
// State (game.state.discoveries, optional, recreated by ensure() on 'game:loaded'; a new career draws a new seed):
//   { seed, found: { placeId: { y, m, d } }, sighted: { placeId: 1 }, counts: { kind: n }, gold, calls, n }
// API: places · place(id) · regions() → [{ id, name, total, found, pct }] · explored() → { total, found, pct }
//      · counts() → { kind: n } · marker → { x, z, kind, name, enc } | null · range() · force(kind) (tools)
//      · spawnEncounter(kind?) · drawMap(ctx, map) · warmup() · stats()
// Events: 'discovery:sighted' { kind, id, region, place, dist }, 'discovery:found' { kind, id, region, name, gold,
//   regionPct, pct, title, sub, icon }, 'encounter:resolved' { kind, region, tier, gold, goods, food, men, piece,
//   reveal, hull, title, sub, icon, celebrate }, 'encounter:lost' { kind }. Celebrated by src/ui/celebrations.js
//   (small level); the matching 'notify' carries echo so the news is told once (journal keeps it).
// Off in ?shot= scenes, except ?shot=discoveries and ?find=<kind> (forces a find as soon as the ship is at sea).
import { DISCOVERY, PLACE_KINDS, ENCOUNTERS, REGIONS, REGION_BY_ID, drawPlaces, encounterSpot, pickEncounter, encounterOutcome, placeReward, sideWords, lookoutLine } from '../data/discoveries.js';
import { ZONE_TIERS } from '../data/seaZones.js';
import { GOODS } from '../data/world.js';
import { HALF_WORLD } from '../core/constants.js';
import { mulberry32 } from '../core/rng.js';
import { fmtInt, MONTHS } from '../core/i18n.js';
import { holdUsed, holdCapacity } from './economy.js';
import { DiscoveryArt } from '../world/discoveryArt.js';

const NNBSP = ' ', TAU = Math.PI * 2;
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = n => NUM[n] ?? fmtInt(n);
// a point of a piece's model (local x, z, scale included) in the world, the piece turned by yaw about Y
const local = (x, z, yaw, lx, lz) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];
// smoke columns: h height (m), rise (m/s), every (s between puffs), s0 / s1 puff size at birth / death (m), a peak
// opacity, c0 / c1 colour at birth / death, emis fire glow of the fresh puffs, spread (m/s) sideways scatter
const SMOKE = {
  signal: { h: 46, rise: 3.4, every: 0.3, s0: 2.6, s1: 14, a: 0.72, c0: [0.2, 0.18, 0.16], c1: [0.52, 0.51, 0.5], emis: 2.2, spread: 0.9 },   // rags and tar
  camp: { h: 28, rise: 2.4, every: 0.35, s0: 2, s1: 12, a: 0.7, c0: [0.36, 0.34, 0.32], c1: [0.66, 0.65, 0.63], emis: 1.2, spread: 0.6 },
  beacon: { h: 50, rise: 3.6, every: 0.28, s0: 3.5, s1: 18, a: 0.78, c0: [0.2, 0.18, 0.16], c1: [0.5, 0.49, 0.48], emis: 2.5, spread: 0.9 },   // pitch
};
const SMOKE_DRAG = 0.35, SMOKE_WIND = 0.4, SMOKE_STEP = 0.2, SMOKE_ROOM = 0.8;   // no new puff once the pool is this full (room kept for gun smoke)
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// “2 casks of rum”, “a bale of tobacco”
function lot(good, n) {
  const G = GOODS[good]; if (!G) return `${n} ${good}`;
  return `${n === 1 ? 'a' : n} ${n === 1 ? G.unit : G.unitPl} of ${G.name.toLowerCase()}`;
}

export class Discoveries {
  constructor(game) {
    this.game = game;
    const sp = game.params, shot = sp?.get?.('shot');
    this.forced = sp?.get?.('find') || null;
    this.allowed = !shot || shot === 'discoveries' || !!this.forced;
    this.art = new DiscoveryArt(game);
    this.enc = null; this.marker = null;
    this._frame = 0; this._rnd = mulberry32(97);
    this.sailT = 0; this._next = DISCOVERY.first; this._last = 0; this._foamT = 0; this.misses = 0;
    this._places = []; this._placesKey = null;
    this.ensure();
    game.events.on('game:loaded', () => { this.ensure(); this._reset(); });
    game.events.on('game:new', () => { this.game.state.discoveries = null; this.ensure(); this._reset(); });
  }

  // ---------------- state ----------------
  ensure() {
    const s = this.game.state, d = s.discoveries ||= {};
    if (!(d.seed >>> 0)) d.seed = (Math.floor(Math.random() * 4294967295) >>> 0) || 1;
    d.found ||= {}; d.sighted ||= {}; d.counts ||= {}; d.gold ||= 0; d.calls ||= 0; d.n ||= 0;
    return d;
  }
  get state() { return this.game.state.discoveries || this.ensure(); }
  _reset() { this.enc = null; this.marker = null; this.sailT = 0; this._next = DISCOVERY.first; this._last = 0; }
  get on() { return this.allowed; }

  // ---------------- the career's places ----------------
  get places() {
    const isl = this.game.islands, d = this.state;
    if (!isl?.world || !isl.ports?.length) return [];
    if (this._placesKey !== d.seed) {
      this._placesKey = d.seed;
      this._places = drawPlaces(d.seed, this._world());
      this._byId = new Map(this._places.map(p => [p.id, p]));
    }
    return this._places;
  }
  place(id) { this.places; return this._byId?.get(id) || null; }
  _world() {
    const isl = this.game.islands, C = DISCOVERY.clear, avoid = [];
    for (const p of isl.ports || []) { avoid.push({ x: p.x, z: p.z, r: C.port }); if (p.harborPoint) avoid.push({ x: p.harborPoint.x, z: p.harborPoint.z, r: C.port }); }
    for (const v of isl.villages || []) { avoid.push({ x: v.x, z: v.z, r: C.village }); if (v.harborPoint) avoid.push({ x: v.harborPoint.x, z: v.harborPoint.z, r: C.village }); }
    for (const c of isl.coves || []) { avoid.push({ x: c.x, z: c.z, r: C.cove }); if (c.anchorPoint) avoid.push({ x: c.anchorPoint.x, z: c.anchorPoint.z, r: C.cove }); }
    return { height: (x, z) => isl.getTerrainHeight(x, z), islands: isl.world.islands, avoid, half: HALF_WORLD };
  }
  regions() {
    const d = this.state, all = this.places;
    return REGIONS.map(R => {
      const mine = all.filter(p => p.region === R.id), found = mine.filter(p => d.found[p.id]).length;
      return { id: R.id, name: R.name, total: mine.length, found, pct: mine.length ? Math.round(found / mine.length * 100) : 0 };
    });
  }
  explored() {
    const d = this.state, all = this.places, found = all.filter(p => d.found[p.id]).length;
    return { total: all.length, found, pct: all.length ? Math.round(found / all.length * 100) : 0 };
  }
  counts() { return { ...this.state.counts }; }
  stats() { return { sailT: this.sailT, next: this._next, last: this._last, enc: this.enc ? { kind: this.enc.kind, x: this.enc.x, z: this.enc.z, t: this.enc.t } : null, marker: this.marker, calls: this.state.calls, misses: this.misses, art: this.art.counts() }; }
  range() { return DISCOVERY.sightR * (this.game.fortune?.fx?.viewMul ?? 1) * (this.game.weatherZones?.visibility ?? 1); }   // mist shortens it
  _tier(x, z) { return this.game.seaZones?.tierAt?.(x, z) ?? 2; }
  _reward(x, z) { return ZONE_TIERS[this._tier(x, z)]?.reward ?? 1; }
  _rng() { const d = this.state; d.n++; return mulberry32((d.seed ^ Math.imul(d.n, 2654435761)) >>> 0); }

  // ---------------- gating ----------------
  _calm() {
    const g = this.game, p = g.player;
    if (!p || g.mode !== 'sail' || p.sinking) return false;
    if ((g.audio?.combat || 0) > 0.12 || g.cameraRig?.engaged) return false;
    if ((g.sky?.storm || 0) > 0.5 || /^storm/.test(p.weatherKind || '')) return false;
    if (g.hud?.hints?._inPrologue?.()) return false;
    if (g.creatures?.active) return false;   // a legendary creature about: no other call
    for (const s of g.ships) if (s !== p && !s.sinking && s.alive !== false && g.combat?.isHostile?.(p, s) && s.position.distanceTo(p.position) < 1500) return false;
    return true;
  }
  // a spot clear of ports, villages, coves (treasure and lairs), places, missions' meeting points, storms
  _okSpot(x, z) {
    const g = this.game, isl = g.islands, C = DISCOVERY.clear, far = (o, r) => !o || Math.hypot(o.x - x, o.z - z) >= r;
    for (const p of isl?.ports || []) if (!far(p.harborPoint || p, C.port) || !far(p, C.port)) return false;
    for (const v of isl?.villages || []) if (!far(v.harborPoint || v, C.village)) return false;
    for (const c of isl?.coves || []) if (!far(c.anchorPoint || c, C.cove)) return false;
    for (const p of this.places) if (!far({ x: p.ax, z: p.az }, C.place)) return false;
    for (const t of g.career?.missionTargets?.() || []) if (t.x != null && !far(t, C.mission + (t.r || 0))) return false;
    for (const w of g.weatherZones?.zones || []) if (w.kind === 'storm' && !far(w, w.r * C.storm)) return false;
    return true;
  }

  // ---------------- frame ----------------
  update(dt) {
    const g = this.game, p = g.player;
    this.art.begin();
    if (this.on && p) {
      if (g.mode === 'sail' && !g.frozen && dt > 0) {
        if (this.forced) this._force();
        this._visits(p);
        this._encounter(dt, p);
        if (this._calm()) { this.sailT += dt; this._direct(p); }
      }
      this._mark(p);
      this._draw(dt, p);
    }
    this.art.end();
  }
  warmup() { this.art.warmup(); }

  _direct(p) {
    const D = DISCOVERY, t = this.sailT, due = t >= this._next;
    if (this.enc) {   // one at a time; one left abaft the beam is given up when the next call is due
      if (!due || Math.abs(Math.atan2(Math.sin(this._bearing(p, this.enc) - p.heading), Math.cos(this._bearing(p, this.enc) - p.heading))) < 1.75) return;
      this._lose(this.enc);
    }
    if (due || t - this._last >= D.minGap) {
      const pl = this._placeInSight(p);
      if (pl) return this._sightPlace(pl, p);
    }
    if (!due) return;
    if (!this.spawnEncounter()) { this.misses++; this._next = t + D.retry; }
  }
  _called() { const D = DISCOVERY, r = Math.random(); this._last = this.sailT; this._next = this.sailT + D.gap[0] + r * (D.gap[1] - D.gap[0]); this.state.calls++; }

  _placeInSight(p) {
    const d = this.state, R = this.range(), P = p.position;
    let best = null, bd = Infinity;
    for (const pl of this.places) {
      if (d.found[pl.id] || d.sighted[pl.id]) continue;
      const dist = Math.hypot(pl.x - P.x, pl.z - P.z);
      if (dist > R || dist < DISCOVERY.placeMinD || dist >= bd) continue;
      if ((this.game.career?.missionTargets?.() || []).some(t => t.x != null && Math.hypot(t.x - pl.ax, t.z - pl.az) < DISCOVERY.clear.mission)) continue;
      best = pl; bd = dist;
    }
    return best;
  }
  _side(p, x, z) { return sideWords(Math.atan2(x - p.position.x, -(z - p.position.z)) - p.heading); }
  _cry(kind, p, x, z, name) {
    const r = Math.random, dist = Math.hypot(x - p.position.x, z - p.position.z);
    const line = lookoutLine(kind, r, this._side(p, x, z));
    this.game.events.emit('notify', { text: `Lookout: “${line}” ${name ? `${name}, ` : ''}${fmtInt(Math.round(dist / 10) * 10)}${NNBSP}m.`, kind: 'info', topic: 'info', key: 'lookout' });
    this.game.audio?.play?.('lookout', { position: p.position });
  }
  _sightPlace(pl, p) {
    this.state.sighted[pl.id] = 1;
    this._called();
    this._cry(pl.kind, p, pl.x, pl.z, null);
    this.game.events.emit('discovery:sighted', { kind: pl.kind, id: pl.id, region: pl.region, place: true, dist: Math.round(Math.hypot(pl.x - p.position.x, pl.z - p.position.z)) });
    return pl;
  }

  // a thing adrift off the course (kind: forced kind, else drawn by weight); null when no spot fits
  spawnEncounter(kind = null, { anyWhere = false } = {}) {
    const g = this.game, p = g.player; if (!p || this.enc) return null;
    const r = this._rng(), isl = g.islands;
    const world = { height: (x, z) => isl.getTerrainHeight(x, z), okSpot: anyWhere ? null : (x, z) => this._okSpot(x, z), half: HALF_WORLD };
    const spot = encounterSpot(r, { x: p.position.x, z: p.position.z, heading: p.heading, keel: p.keel }, world, g.fortune?.fx?.viewMul ?? 1);
    if (!spot) return null;
    kind = ENCOUNTERS[kind] ? kind : pickEncounter(r);
    const wa = g.wind?.angle ?? 0;
    this.enc = { kind, x: spot.x, z: spot.z, yaw: r() * TAU, t: 0, ph: r() * TAU, vx: Math.sin(wa) * 0.35, vz: -Math.cos(wa) * 0.35 };
    if (kind === 'smugglers') { this.enc.vx *= 3; this.enc.vz *= 3; this.enc.yaw = Math.atan2(this.enc.vx, -this.enc.vz); }
    this._called();
    this._cry(kind, p, spot.x, spot.z, null);
    g.events.emit('discovery:sighted', { kind, id: null, region: this._region(spot.x, spot.z), place: false, dist: Math.round(Math.hypot(spot.x - p.position.x, spot.z - p.position.z)) });
    return this.enc;
  }
  _region(x, z) {
    const isl = this.game.islands; if (!isl?.world) return 'open';
    let best = null, bd = Infinity;
    for (const pl of this.places) { const dd = Math.hypot(pl.x - x, pl.z - z); if (dd < bd) { bd = dd; best = pl; } }
    return best?.region || 'open';
  }

  // tools: ?find=<kind> (encounter kinds spawn at once; place kinds: the nearest place of that kind is called out)
  force(kind) {
    const p = this.game.player; if (!p) return null;
    if (ENCOUNTERS[kind]) { this.enc = null; return this.spawnEncounter(kind) || this.spawnEncounter(kind, { anyWhere: true }); }
    if (PLACE_KINDS[kind]) {
      const d = this.state, P = p.position;
      const pl = this.places.filter(q => q.kind === kind && !d.found[q.id]).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
      return pl ? this._sightPlace(pl, p) : null;
    }
    return null;
  }
  _force() { const k = this.forced; this.forced = null; if (k !== 'none') this.force(k); }

  // ---------------- visits and collection ----------------
  _visits(p) {
    const d = this.state, P = p.position;
    for (const pl of this.places) {
      if (d.found[pl.id]) continue;
      if (Math.abs(pl.ax - P.x) > 400 || Math.abs(pl.az - P.z) > 400) continue;
      if (Math.hypot(pl.ax - P.x, pl.az - P.z) <= PLACE_KINDS[pl.kind].visitR) this.visit(pl);
    }
  }
  visit(pl) {
    const g = this.game, s = g.state, d = this.state;
    if (!pl || d.found[pl.id]) return null;
    d.found[pl.id] = { ...(s.date || {}) }; d.sighted[pl.id] = 1;
    d.counts[pl.kind] = (d.counts[pl.kind] || 0) + 1;
    const o = placeReward(pl.kind, this._rng(), this._reward(pl.ax, pl.az));
    const got = this._apply(o), parts = [];
    let line = '';
    if (pl.kind === 'wreck') line = got.gold ? `Your boat crew prises a strongbox from the wreck: ${fmtInt(got.gold)} gold.` : 'Nothing left aboard but crabs and weed.';
    else if (pl.kind === 'cove') line = got.food ? `Fresh water and fruit ashore: ${num(got.food)} barrel${got.food > 1 ? 's' : ''} of provisions, and the men in better spirits.` : 'Fresh water ashore, and the men in better spirits; no room in the hold for more.';
    else if (pl.kind === 'beacon') line = got.reveal ? `The keeper marks ${num(got.reveal)} place${got.reveal > 1 ? 's' : ''} on your chart that no one else knows of.` : 'The keeper shares his rum and his stories; he knows no place you have not seen.';
    else if (pl.kind === 'rock') line = got.food ? `Seabirds’ eggs gathered on the ledges: ${num(got.food)} barrel${got.food > 1 ? 's' : ''} of provisions.` : 'Too steep to land; you take its bearings and sail on.';
    if (got.gold) parts.push(`+${fmtInt(got.gold)} gold`);
    if (got.food) parts.push(`+${got.food} provisions`);
    if (got.reveal) parts.push(`${got.reveal} place${got.reveal > 1 ? 's' : ''} marked`);
    d.gold += got.gold;
    const R = this.regions().find(r => r.id === pl.region), all = this.explored();
    const reg = REGION_BY_ID[pl.region]?.name || 'these waters';
    const text = `Charted: ${pl.name}. ${line} ${reg}: ${R?.pct ?? 0}% explored.`;
    const ev = { kind: pl.kind, id: pl.id, region: pl.region, name: pl.name, gold: got.gold, regionPct: R?.pct ?? 0, pct: all.pct,
      title: pl.name, sub: [`${reg} ${R?.pct ?? 0}%`, ...parts.filter(x => !/gold$/.test(x))].join(' · '), icon: PLACE_KINDS[pl.kind].icon };
    g.events.emit('discovery:found', ev);
    g.events.emit('notify', { text, kind: 'good', topic: 'treasure', echo: 'discovery:found' });
    return ev;
  }

  _encounter(dt, p) {
    const e = this.enc; if (!e) return;
    e.t += dt; e.x += e.vx * dt; e.z += e.vz * dt;
    const E = ENCOUNTERS[e.kind], dist = Math.hypot(e.x - p.position.x, e.z - p.position.z);
    if (dist <= E.reachR + (p.length || 30) * 0.35) return this._resolve(e, p);
    if (e.t > DISCOVERY.life || dist > this.range() * DISCOVERY.lostK) this._lose(e);
  }
  _lose(e) {
    this.enc = null;
    this.game.hud?.toasts?.record?.(`The lookout has lost sight of the ${ENCOUNTERS[e.kind].label.toLowerCase()}.`, 'info', 'info');
    this.game.events.emit('encounter:lost', { kind: e.kind });
  }
  _bearing(p, o) { return Math.atan2(o.x - p.position.x, -(o.z - p.position.z)); }
  _resolve(e, p) {
    const g = this.game, s = g.state, d = this.state, tier = this._tier(e.x, e.z);
    this.enc = null;
    const open = !(g.fortune?.treasureSite?.()) && (s.treasure?.pieces || 0) < 4;
    const uncharted = this.places.filter(q => !d.found[q.id] && !d.sighted[q.id]).length;
    const o = encounterOutcome(e.kind, this._rng(), { reward: ZONE_TIERS[tier]?.reward ?? 1, mapOpen: open, uncharted });
    const got = this._apply(o, { x: e.x, z: e.z });
    d.counts[e.kind] = (d.counts[e.kind] || 0) + 1;
    d.gold += got.gold;
    const E = ENCOUNTERS[e.kind];
    let text = '', title = E.label, sub = '', celebrate = true;
    const goods = Object.entries(got.goods || {}).filter(([, n]) => n > 0);
    if (e.kind === 'barrels') {
      title = 'Flotsam hauled aboard';
      if (goods.length) { text = `The casks are hauled aboard: ${lot(goods[0][0], goods[0][1])}.`; sub = lot(goods[0][0], goods[0][1]); }
      else if (got.food) { text = `The casks are hauled aboard: ${num(got.food)} barrel${got.food > 1 ? 's' : ''} of provisions, still sound.`; sub = `+${got.food} provisions`; }
      else { text = 'The hold is full to the hatches: you let the casks drift away.'; celebrate = false; }
    } else if (e.kind === 'castaways') {
      title = 'Castaways rescued';
      const n = o.men, j = got.men;
      text = n === 1 ? `A castaway is pulled from his raft, burnt by the sun. ${j ? 'He signs on with the crew.' : 'For want of a berth, he will go ashore at the next port.'}`
        : `${cap(num(n))} castaways are pulled from their raft, burnt by the sun. ${j === n ? 'They sign on with the crew.' : j ? `${cap(num(j))} sign${j === 1 ? 's' : ''} on with the crew; for want of berths, the others will go ashore at the next port.` : 'For want of berths, they will go ashore at the next port.'}`;
      sub = j ? `+${j} men` : 'No berths to spare';
    } else if (e.kind === 'bottle') {
      title = 'A message in a bottle';
      if (got.piece) { text = 'Inside the bottle, a scrap of an old chart, inked with a dotted line.'; celebrate = false; }   // the map piece has its own celebration
      else if (got.reveal) { const q = got.revealed?.[0]; text = `Inside the bottle, a sailor’s note: “${q?.name || 'a place'}”, and a rough bearing. Marked on your chart (M).`; sub = q?.name || ''; }
      else { text = `Inside the bottle, a letter never delivered, and ${fmtInt(got.gold)} gold wrapped in it.`; sub = 'A letter never delivered'; }
    } else if (e.kind === 'smugglers') {
      title = 'Smugglers paid for silence';
      if (goods.length) { text = `The smugglers toss up ${lot(goods[0][0], goods[0][1])} to buy your silence, and row off into the haze.`; sub = lot(goods[0][0], goods[0][1]); }
      else text = `No room in your hold: the smugglers pay ${fmtInt(got.gold)} gold instead, to buy your silence.`;
    } else if (e.kind === 'derelict') {
      title = 'Salvage from a hulk';
      text = `Not a soul aboard the hulk. Your men salvage ${fmtInt(got.gold)} gold${got.food ? ` and ${num(got.food)} barrel${got.food > 1 ? 's' : ''} of provisions` : ''}${got.hull ? ', and planks enough to patch the hull' : ''}.`;
      sub = [got.food ? `+${got.food} provisions` : '', got.hull ? 'hull patched' : ''].filter(Boolean).join(' · ');
    }
    const ev = { kind: e.kind, region: this._region(e.x, e.z), tier, gold: got.gold, goods: got.goods, food: got.food, men: got.men, piece: got.piece, reveal: got.reveal,
      hull: got.hull, title, sub, icon: E.icon, celebrate };
    g.events.emit('encounter:resolved', ev);
    g.events.emit('notify', { text, kind: celebrate ? 'good' : 'info', topic: e.kind === 'castaways' ? 'crew' : e.kind === 'bottle' ? 'treasure' : 'gold', ...(celebrate ? { echo: 'encounter:resolved' } : { level: got.piece ? 1 : 2 }) });
    if (got.piece) g.fortune?.addMapPiece?.(1, true);   // after our note: the piece is told by its own message and celebration
    return ev;
  }

  // apply an outcome to the state, within the hold and the berths; returns what was actually given
  _apply(o) {
    const g = this.game, s = g.state, p = g.player, got = { gold: 0, goods: {}, food: 0, men: 0, piece: false, reveal: 0, hull: 0, revealed: [] };
    let room = Math.max(0, holdCapacity(g) - holdUsed(g));
    for (const [good, q] of Object.entries(o.goods || {})) {
      const b = GOODS[good]?.bulk || 1, n = Math.max(0, Math.min(q, Math.floor(room / b)));
      if (n > 0) { s.cargo ||= {}; s.cargo[good] = (s.cargo[good] || 0) + n; room -= n * b; got.goods[good] = n; }
    }
    if (o.altGold && !Object.keys(got.goods).length) got.gold += o.altGold;
    if (o.food) { const n = Math.max(0, Math.min(o.food, Math.floor(room))); s.food = (s.food || 0) + n; got.food = n; }
    got.gold += o.gold || 0;
    if (got.gold) s.gold = (s.gold || 0) + got.gold;
    if (o.men && p) { const j = Math.max(0, Math.min(o.men, Math.round((p.crewMax || p.crew) - p.crew))); if (j) { p.crew += j; s.crew = p.crew; } got.men = j; }
    if (o.morale) s.morale = Math.min(100, (s.morale ?? 70) + o.morale);
    if (o.hull && p) { const before = p.hull; p.hull = Math.min(p.hullMax, p.hull + p.hullMax * o.hull); got.hull = p.hull > before ? o.hull : 0; }
    if (o.piece) got.piece = true;
    if (o.reveal) {
      const d = this.state, P = p?.position || { x: 0, z: 0 };
      const open = this.places.filter(q => !d.found[q.id] && !d.sighted[q.id]).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
      for (const q of open.slice(0, o.reveal)) { d.sighted[q.id] = 1; got.revealed.push(q); }
      got.reveal = got.revealed.length;
    }
    return got;
  }

  // ---------------- marker (compass, minimap) ----------------
  _mark(p) {
    const cm = this.game.creatures?.marker; if (cm) { this.marker = cm; return; }   // a creature about: the compass points at it
    const e = this.enc;
    if (e) { this.marker = { x: e.x, z: e.z, kind: e.kind, name: ENCOUNTERS[e.kind].label, enc: true }; return; }
    const d = this.state, P = p.position;
    let best = null, bd = DISCOVERY.markR;
    for (const pl of this.places) {
      if (!d.sighted[pl.id] || d.found[pl.id]) continue;
      const dist = Math.hypot(pl.x - P.x, pl.z - P.z); if (dist < bd) { bd = dist; best = pl; }
    }
    this.marker = best ? { x: best.x, z: best.z, kind: best.kind, name: best.name, enc: false, id: best.id } : null;
  }

  // ---------------- 3D ----------------
  _draw(dt, p) {
    const g = this.game, A = this.art, cam = g.camera.position, d = this.state, oc = g.ocean, t = g.time;
    const R2 = DISCOVERY.showR * DISCOVERY.showR;
    this._foamT -= dt;
    const foam = this._foamT <= 0; if (foam) this._foamT = 1.3;
    let gulls = 0;
    this._frame++;
    for (const pl of this.places) {
      const dx = pl.x - cam.x, dz = pl.z - cam.z, d2 = dx * dx + dz * dz; if (d2 > R2) continue;
      const h = g.islands.getTerrainHeight(pl.x, pl.z);
      const y = pl.kind === 'wreck' || pl.kind === 'rock' ? 0 : pl.kind === 'beacon' ? h - 0.6 : h - 0.1;   // wreck and rock: built from the waterline
      A.put(pl.kind, pl.x, y, pl.z, pl.yaw);
      if (foam && (pl.kind === 'wreck' || pl.kind === 'rock') && d2 < 900 * 900) {   // the sea breaking on it
        for (let k = 0; k < 3; k++) { const a = pl.yaw + k * 2.1 + t * 0.3; oc?.addFoam?.(pl.x + Math.sin(a) * 14, pl.z - Math.cos(a) * 14, pl.kind === 'rock' ? 12 : 9, 0.55); }
      }
      if (pl.kind === 'cove') { const [fx, fz] = local(pl.x, pl.z, pl.yaw, 0.8 * 1.6, 6.5 * 1.6); this._smoke(pl, fx, h + 1, fz, dt, 'camp'); }
      else if (pl.kind === 'beacon') this._smoke(pl, pl.x, h + 35, pl.z, dt, 'beacon');
      if (d.sighted[pl.id] && !d.found[pl.id] && gulls < 4) gulls += this._gulls(pl.x, pl.z, 22, pl.seed, 2);
    }
    const e = this.enc;
    if (e) {
      const wy = oc?.getHeight?.(e.x, e.z) ?? 0, ph = t * 1.1 + e.ph;
      const lift = { barrels: 0.1, castaways: 0.05, bottle: 0.2, smugglers: 0, derelict: -0.7 }[e.kind] ?? 0;   // the hulk waterlogged, low in the water
      const tilt = e.kind === 'derelict' ? 0.16 : 0;
      A.put(e.kind, e.x, wy + lift, e.z, e.yaw + Math.sin(ph * 0.3) * 0.08, { pitch: Math.sin(ph) * 0.06, roll: tilt + Math.cos(ph * 0.8) * 0.07 });
      if (foam) oc?.addFoam?.(e.x, e.z, e.kind === 'derelict' ? 9 : e.kind === 'bottle' ? 2.5 : 5, 0.45);
      if (e.kind === 'castaways') { const [fx, fz] = local(e.x, e.z, e.yaw, 1.35 * 1.4, 1.6 * 1.4); this._smoke(e, fx, wy + 3.2, fz, dt, 'signal'); }   // a signal fire of rags and tar: dark smoke
      this._gulls(e.x, e.z, e.kind === 'derelict' ? 18 : 13, e.ph * 1000, e.kind === 'bottle' ? 2 : 3);
    }
  }
  // a column of smoke from src (a place or the encounter): puffs every S.every s; a column that was not fed last frame
  // (just came into view) is laid down whole, each puff at its age
  _smoke(src, x, y, z, dt, kind) {
    const P = this.game.fx?.smokePS; if (!P) return;
    const S = SMOKE[kind], life = S.h / S.rise, fresh = src._smkF !== this._frame - 1;
    src._smkF = this._frame;
    if (fresh) { src._smkAcc = 0; for (let a = S.every * 0.5; a < life && P.count < P.capacity * SMOKE_ROOM; a += S.every) this._puff(P, S, x, y, z, a, life); return; }
    src._smkAcc = (src._smkAcc || 0) + dt;
    while (src._smkAcc >= S.every) { src._smkAcc -= S.every; if (P.count < P.capacity * SMOKE_ROOM) this._puff(P, S, x, y, z, src._smkAcc, life); }
  }
  // one puff born `age` s ago, integrated with the particle system's own rule (drag toward the wind, buoyancy) so
  // that it carries on seamlessly from there
  _puff(P, S, x, y, z, age, life) {
    const r = this._rnd, w = this.game.wind, ws = (w?.speed ?? 0) * 0.5 * SMOKE_WIND, wa = w?.angle ?? 0, wx = Math.sin(wa) * ws, wz = -Math.cos(wa) * ws;
    const accel = S.rise * SMOKE_DRAG;
    let px = x + (r() - 0.5) * 0.8, py = y, pz = z + (r() - 0.5) * 0.8;
    let vx = wx + (r() - 0.5) * 2 * S.spread, vy = S.rise * 1.5, vz = wz + (r() - 0.5) * 2 * S.spread;
    for (let t = 0; t < age; t += SMOKE_STEP) {
      const h = Math.min(SMOKE_STEP, age - t), k = Math.min(1, SMOKE_DRAG * h);
      vx += (wx - vx) * k; vz += (wz - vz) * k; vy += -vy * k + accel * h;
      px += vx * h; py += vy * h; pz += vz * h;
    }
    const p = P.p; p.reset();
    p.x = px; p.y = py; p.z = pz; p.vx = vx; p.vy = vy; p.vz = vz;
    p.drag = SMOKE_DRAG; p.wind = SMOKE_WIND; p.accel = accel;
    p.frame = 0; p.life = life * (0.85 + 0.3 * r());
    p.s0 = S.s0 * (0.8 + 0.4 * r()); p.s1 = S.s1 * (0.75 + 0.5 * r()); p.sizePow = 1.6;
    p.rot = r() * TAU; p.rotV = (r() - 0.5) * 0.3;
    const sh = 0.9 + 0.2 * r();
    p.r = S.c0[0] * sh; p.g = S.c0[1] * sh; p.b = S.c0[2] * sh; p.r1 = S.c1[0]; p.g1 = S.c1[1]; p.b1 = S.c1[2];
    p.a = S.a * (0.8 + 0.3 * r()); p.fadeIn = 0.05; p.fadePow = 1.2;
    p.emis = S.emis; p.emisPow = 10;
    const i = P.emit(); if (i >= 0) P.d.age[i] = Math.min(age, p.life * 0.98);
  }
  _gulls(x, z, h, seed, n) {
    const t = this.game.time, cam = this.game.camera.position, far = Math.max(1, Math.hypot(x - cam.x, z - cam.z) / 200);   // stylised: they stay readable specks far off
    for (let i = 0; i < n; i++) {
      const r = (8 + ((seed * 7 + i * 13) % 7)) * Math.min(2, far), sp = 0.45 + i * 0.08, a = t * sp + i * TAU / n + (seed % 10);
      const gx = x + Math.sin(a) * r, gz = z - Math.cos(a) * r;
      this.art.put('gulls', gx, h + Math.sin(t * 0.9 + i) * 1.5 + i * 1.2, gz, a + Math.PI / 2, { roll: -0.45 + Math.sin(t * 6 + i) * 0.3, scale: 1.25 * far });
    }
    return n;
  }

  // ---------------- world chart (src/ui/map/worldMap.js, layer 'finds') ----------------
  drawMap(ctx, map) {
    if (!this.on) return;
    const d = this.state, z = map.view?.zoom || 1;
    ctx.save();
    for (const pl of this.places) {
      const found = d.found[pl.id], seen = d.sighted[pl.id];
      if (!found && !seen) continue;
      const [x, y] = map.w2s(pl.x, pl.z), r = 5.5;
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#3a2412';
      ctx.fillStyle = found ? '#c9a24a' : 'rgba(240,226,190,0.9)';
      ctx.beginPath();   // a small four-pointed star: found filled with gold, reported but not visited left pale
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rr = k % 2 ? r * 0.42 : r; ctx.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (found) map.label(pl.name, x, y, { font: `italic 12px 'Spectral', Georgia, serif`, color: '#3a2412', prio: 4.2, gap: 8, pos: ['r', 'l', 'b', 't'] });
      else if (z > 1.6) map.label('reported', x, y, { font: `italic 11px 'Spectral', Georgia, serif`, color: '#6b4a2a', prio: 3.2, gap: 8, pos: ['r', 'l', 'b'] });
      const when = found?.year ? ` · charted ${found.day} ${MONTHS[((found.month || 1) - 1 + 12) % 12]} ${found.year}` : '';
      map.hit(x, y, 13, `<b>${esc(found ? pl.name : 'A place reported')}</b><span>${esc(PLACE_KINDS[pl.kind].label)}${esc(when)} · ${esc(REGION_BY_ID[pl.region]?.name || '')}${found ? '' : ' · not yet visited'}</span><em>${map._bearing?.(pl.x, pl.z) || ''}</em>`);
    }
    // regions: name and share explored, written in the open water of each
    for (const R of this.regions()) {
      const def = REGION_BY_ID[R.id]; if (!def?.at || !R.total) continue;
      const [x, y] = map.w2s(def.at[0], def.at[1]);
      map.label(def.name, x, y - 8, { font: `italic ${Math.round(13 + Math.min(4, (z - 1) * 2))}px 'IM Fell English', Georgia, serif`, color: '#4a3018', halo: 'rgba(240,226,190,0.8)', prio: 4.95, pos: ['c', 't'], gap: 0 });
      map.label(`${R.pct}% explored · ${R.found} of ${R.total}`, x, y + 9, { font: `italic 12px 'Spectral', Georgia, serif`, color: '#5a3a1c', halo: 'rgba(240,226,190,0.8)', prio: 4.9, pos: ['c', 'b'], gap: 0 });
      map.hit(x, y, 30, `<b>${esc(def.name)}</b><span>${R.found} of ${R.total} places charted (${R.pct}%)</span>`, true);
    }
    ctx.restore();
  }
}
