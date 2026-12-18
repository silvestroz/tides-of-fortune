// Legendary creatures at sea (game.creatures): a kraken, a sea serpent, a pale leviathan. Rare: about one encounter
// per 1–2 h of calm sailing (CREATURE.gap: 100 min of trade routes, 50 min of perilous seas, never in guarded waters
// nor within CREATURE.minGuard of them). Tables: src/data/creatures.js; art: src/world/creatureArt.js, imported on the
// first appearance only (nothing is fetched, built or compiled before).
// Rules:
//   rhythm    a hazard clock: each second of calm sailing (discoveries._calm: mode 'sail', no fight, no storm, prologue
//             over) in tier T adds 1 / gap[T] to state.acc; a creature comes when acc reaches an exponential draw
//             (state.need), not before CREATURE.first s of sailing in the career. One at a time; while one is about,
//             the lookout calls no other find.
//   behaviour stalk (under water, a wake heading for the ship) → surface (≤ 260 m) → fight: the kraken clings abeam
//             and sweeps the deck with its arms (men, rigging), the serpent circles and strikes (hull, a man or two),
//             the leviathan charges and rams (hull). Strikes never bring the hull under 12 % (a creature alone cannot
//             sink you). Every third of its life lost it dives (unhittable) and comes up on the other side; under
//             flee.at it may break off for good.
//   escape    every creature swims slower than a ship's cruising speed: beyond CREATURE.lostD (or after
//             CREATURE.life s) it loses the ship and sounds.
//   guns      the player's round / chain / grape hit it (combat._updateBallsInner → hitSegment), the guns auto-range on it
//             (combat.aimTarget → target). hp in round-shot hull damage.
//   reward    slain: gold × zone reward (ambergris, ink, scales…) + its trophy (state.creatures.trophies), a medium
//             celebration, the hidden badge Leviathan Slayer (counter 'creatures'); driven off: a third of the gold.
//             Every outcome is journaled and told in the taverns (living.rumours → rumour(port)).
// State (game.state.creatures): { acc, need, sea, met: {kind: n}, slain: {}, fled: {}, trophies: [{ kind, y, m, d }],
//   last: { kind, outcome, day } }
// API: active (the creature or null) · marker (compass / minimap, read by discoveries._mark) · target (aim proxy)
//   · spawn(kind, { near }) · hitSegment(x0..z1) → [x, y, z] | null · damage(n, point, ammo) · rumour(port, rnd)
//   · stats() · art (once loaded)
// Events: 'creature:sighted' { kind, dist }, 'creature:surfaced', 'creature:strike' { kind, hull, sails, men },
//   'creature:hit' { kind, hp }, 'creature:slain' { kind, gold, trophy, title, sub, icon }, 'creature:fled' { kind, gold },
//   'creature:lost' { kind }
// Tools: ?creature=kraken|serpent|whale (one at once, anywhere at sea) · ?shot=creature&kind=… (src/shots/creature.js).
import * as THREE from 'three';
import { CREATURE, CREATURES, pickCreature, creatureReward, creatureCry, creatureMyth, creatureDeed, CREATURE_TALK } from '../data/creatures.js';
import { ZONE_TIERS, PERILOUS } from '../data/seaZones.js';
import { sideWords } from '../data/discoveries.js';
import { fmtInt } from '../core/i18n.js';
import { HALF_WORLD } from '../core/constants.js';

const TAU = Math.PI * 2, NNBSP = ' ';
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Creatures {
  constructor(game) {
    this.game = game;
    const sp = game.params, shot = sp?.get?.('shot');
    this.forced = sp?.get?.('creature') || null;
    this.allowed = !shot || shot === 'creature' || !!this.forced;
    this.active = null; this.marker = null; this.target = null; this.art = null; this._artP = null;
    this.spheres = []; this._retry = 0; this.frameMs = 0;
    this._proxy = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), beam: 8, alive: true, isCreature: true };
    this.ensure();
    game.events.on('game:loaded', () => { this.ensure(); this._clear(); });
    game.events.on('game:new', () => { this.game.state.creatures = null; this.ensure(); this._clear(); });
  }
  ensure() {
    const d = this.game.state.creatures ||= {};
    d.acc ||= 0; if (!(d.need > 0)) d.need = -Math.log(1 - Math.random() * 0.999); d.sea ||= 0;
    d.met ||= {}; d.slain ||= {}; d.fled ||= {}; d.trophies ||= []; d.last ||= null;
    return d;
  }
  get state() { return this.game.state.creatures || this.ensure(); }
  _clear() { this.active = null; this.marker = null; this.target = null; this.art?.hideAll(); }
  stats() {
    const c = this.active;
    return { acc: this.state.acc, need: this.state.need, sea: this.state.sea, loaded: !!this.art, art: this.art?.counts() || null, frameMs: this.frameMs,
      c: c ? { kind: c.kind, state: c.state, hp: Math.round(c.hp), hpMax: c.hpMax, x: c.x, z: c.z, rise: +c.rise.toFixed(2), d: Math.round(c.d), strikes: c.strikes, ready: c.ready } : null };
  }

  // ---------------- art (dynamic import, first appearance only) ----------------
  _loadArt(kind) {
    this._artP ||= import('../world/creatureArt.js').then(m => (this.art = new m.CreatureArt(this.game)));
    return this._artP.then(a => a.prepare(kind));
  }

  // ---------------- frame ----------------
  update(dt) {
    if (!this.allowed) return;
    const t0 = performance.now(), g = this.game, p = g.player;
    if (!p || g.mode !== 'sail') { if (this.active && g.mode !== 'sail') this._clear(); return; }
    if (g.frozen || !(dt > 0)) { if (this.active) this._pose(this.active, 0); return; }
    if (this.forced && !p.sinking) { const k = this.forced; this.forced = null; this.spawn(CREATURES[k] ? k : null, { anywhere: true }); }
    if (!this.active) this._clock(dt, p);
    const c = this.active;
    if (c) { this._behave(c, dt, p); if (this.active) this._pose(c, dt); }
    this.frameMs = performance.now() - t0;
  }
  _calm() { const D = this.game.discoveries; return D?._calm ? D._calm() : true; }
  _tier(x, z) { return this.game.seaZones?.tierAt?.(x, z) ?? 2; }
  _clock(dt, p) {
    if (!this._calm()) return;
    const d = this.state, tier = this._tier(p.position.x, p.position.z), gap = CREATURE.gap[tier];
    d.sea += dt;
    if (!Number.isFinite(gap)) return;
    d.acc += dt / gap;
    if (d.sea < CREATURE.first || d.acc < d.need) return;
    if ((this._retry -= dt) > 0) return;
    if (this.spawn()) { d.acc = 0; d.need = -Math.log(1 - Math.random() * 0.999); } else { this._retry = 10; this.misses = (this.misses || 0) + 1; }
  }
  // far enough from guarded waters: tier ≥ 2 at the spot and a ring around it
  _wild(x, z) {
    if (this._tier(x, z) < 2) return false;
    const r = CREATURE.minGuard;
    for (let k = 0; k < 8; k++) if (this._tier(x + Math.cos(k * TAU / 8) * r, z + Math.sin(k * TAU / 8) * r) < 2) return false;
    return true;
  }
  spawn(kind = null, { anywhere = false, d = null, off = null } = {}) {
    const g = this.game, p = g.player; if (!p || this.active) return null;
    const isl = g.islands, H = (x, z) => isl?.getTerrainHeight ? isl.getTerrainHeight(x, z) : -100;
    let spot = null;
    for (let i = 0; i < 16 && !spot; i++) {
      const side = Math.random() < 0.5 ? -1 : 1, a = p.heading + side * (off ?? (0.35 + Math.random() * 1.0));
      const r = d ?? (CREATURE.spawnD[0] + Math.random() * (CREATURE.spawnD[1] - CREATURE.spawnD[0]));
      const x = p.position.x + Math.sin(a) * r, z = p.position.z - Math.cos(a) * r;
      if (Math.abs(x) > HALF_WORLD - 300 || Math.abs(z) > HALF_WORLD - 300) continue;
      if (H(x, z) > -(anywhere && i > 8 ? 6 : CREATURE.deep)) continue;
      if (!anywhere && !this._wild(x, z)) continue;
      spot = { x, z };
    }
    if (!spot) return null;
    const tier = this._tier(spot.x, spot.z);
    kind = CREATURES[kind] ? kind : pickCreature(Math.max(2, tier));
    const K = CREATURES[kind], toShip = Math.atan2(p.position.x - spot.x, -(p.position.z - spot.z));
    const c = this.active = { kind, x: spot.x, z: spot.z, h: toShip, v: 0, y: -10, rise: 0, riseT: 0.2, state: 'stalk', t: 0, st: 0,
      hp: K.hp, hpMax: K.hp, strikeT: 4, strikeA: 0, flinch: 0, strikes: 0, dives: 0, fleeRolled: false, side: Math.random() < 0.5 ? -1 : 1,
      orbit: 0, seed: Math.random() * 100, trail: null, ready: false, d: Math.hypot(spot.x - p.position.x, spot.z - p.position.z), tier, foamT: 0, blowT: 3, pitch: 0, roll: 0, outcome: null };
    const st = this.state; st.met[kind] = (st.met[kind] || 0) + 1;
    this._loadArt(kind).then(() => { if (this.active === c) c.ready = true; }).catch(e => console.warn('creature art', e));
    const rel = Math.atan2(spot.x - p.position.x, -(spot.z - p.position.z)) - p.heading;
    g.events.emit('notify', { text: `Lookout: “${creatureCry(kind, Math.random, sideWords(rel))}” ${fmtInt(Math.round(c.d / 10) * 10)}${NNBSP}m.`, kind: 'bad', topic: 'combat', key: 'lookout' });
    g.audio?.play?.('lookout', { position: p.position });
    g.events.emit('creature:sighted', { kind, dist: Math.round(c.d) });
    return c;
  }

  // ---------------- behaviour ----------------
  _set(c, s) { c.state = s; c.st = 0; }
  _behave(c, dt, p) {
    const g = this.game, K = CREATURES[c.kind], P = p.position;
    c.t += dt; c.st += dt;
    const dx = P.x - c.x, dz = P.z - c.z, d = c.d = Math.hypot(dx, dz), toShip = Math.atan2(dx, -dz);
    c.strikeA = Math.max(0, c.strikeA - dt / 1.6); c.flinch = Math.max(0, c.flinch - dt * 2);
    let tx = P.x, tz = P.z, sp = K.speed, turn = c.kind === 'serpent' ? 0.9 : c.kind === 'whale' ? 0.35 : 0.6;
    const fwd = [Math.sin(p.heading), -Math.cos(p.heading)], right = [Math.cos(p.heading), Math.sin(p.heading)];
    // running away works: lost beyond lostD, or bored after life s
    if ((c.state === 'stalk' || c.state === 'fight' || c.state === 'dive') && (d > CREATURE.lostD || c.t > CREATURE.life)) {
      this._set(c, 'gone'); c.outcome = 'lost';
      g.events.emit('notify', { text: `${K.name} sounds and is gone. The lookout has lost it in the deep.`, kind: 'info', topic: 'combat' });
      g.events.emit('creature:lost', { kind: c.kind });
      this._remember(c.kind, 'lost');
    }
    switch (c.state) {
      case 'stalk':
        c.riseT = 0.25;
        if (d < 260) {
          this._set(c, 'fight'); c.riseT = 1;
          g.events.emit('notify', { text: `${K.name} breaks the surface${c.kind === 'kraken' ? ', arms thrashing' : c.kind === 'serpent' ? ', rearing high above the waves' : ', huge and scarred'}! Run out the guns, or crowd on sail.`, kind: 'bad', topic: 'combat' });
          g.events.emit('creature:surfaced', { kind: c.kind });
          g.fx?.splash?.(new THREE.Vector3(c.x, 0, c.z), 2.4); g.audio?.play?.('splash', { position: P });
        }
        sp *= 1.15;
        break;
      case 'fight': {
        c.riseT = 1;
        if (c.kind === 'kraken') {   // clings abeam, a little aft
          const s = c.side, r = (p.beam || 9) * 0.5 + 20;
          tx = P.x + right[0] * s * r - fwd[0] * 6; tz = P.z + right[1] * s * r - fwd[1] * 6;
          if (Math.hypot(tx - c.x, tz - c.z) < 6) sp = Math.hypot(p.velocity?.x || 0, p.velocity?.z || 0);
        } else if (c.kind === 'serpent') {   // circles the ship
          c.orbit += dt * 0.22 * c.side;
          const a = toShip + Math.PI + c.orbit * 0, R = 46;
          const oa = Math.atan2(c.x - P.x, -(c.z - P.z)) + 0.5 * c.side;
          tx = P.x + Math.sin(oa) * R; tz = P.z - Math.cos(oa) * R; void a;
        } else {   // the leviathan charges, passes, turns and comes again
          if (c.pass > 0) { c.pass -= dt; tx = c.x + Math.sin(c.h) * 50; tz = c.z - Math.cos(c.h) * 50; }
          else { const lead = Math.min(4, d / 6); tx = P.x + (p.velocity?.x || 0) * lead; tz = P.z + (p.velocity?.z || 0) * lead; sp *= d < 160 ? 1.35 : 1; }
        }
        if (d < K.reach && c.t > c.strikeT && c.rise > 0.8) this._strike(c, p);
        break;
      }
      case 'dive':
        c.riseT = 0; sp *= 1.3;
        { const s = c.side, r = (p.beam || 9) * 0.5 + 30; tx = P.x + right[0] * s * r; tz = P.z + right[1] * s * r; }
        if (c.st > K.dive) { this._set(c, 'fight'); c.riseT = 1; g.fx?.splash?.(new THREE.Vector3(c.x, 0, c.z), 2); }
        break;
      case 'gone':
        c.riseT = 0; sp *= 1.3; tx = c.x - dx; tz = c.z - dz;
        if (c.st > 9) { this._clear(); return; }
        break;
      case 'dead':
        c.riseT = c.st < 18 ? 0.55 : 0; sp = 0;
        if (c.st > 30) { this._clear(); return; }
        break;
    }
    // steering
    if (sp > 0) {
      const want = Math.atan2(tx - c.x, -(tz - c.z)), wob = c.kind === 'serpent' ? Math.sin(c.t * 1.3) * 0.5 : 0;
      c.h += clamp(wrap(want + wob - c.h), -turn * dt * (1 + (c.kind === 'serpent' ? 1 : 0)), turn * dt * (1 + (c.kind === 'serpent' ? 1 : 0)));
    }
    c.v += (sp - c.v) * Math.min(1, dt * 0.8);
    c.x += Math.sin(c.h) * c.v * dt; c.z -= Math.cos(c.h) * c.v * dt;
    // never into the shallows: turn away from land
    const isl = g.islands;
    if (isl?.getTerrainHeight && isl.getTerrainHeight(c.x + Math.sin(c.h) * 30, c.z - Math.cos(c.h) * 30) > -6) c.h += dt * 1.2;
    const wasUp = c.rise > 0.5;
    c.rise += (c.riseT - c.rise) * Math.min(1, dt * (c.riseT > c.rise ? 0.7 : 0.45));
    if (!wasUp && c.rise > 0.5 && c.state !== 'dead') { g.fx?.splash?.(new THREE.Vector3(c.x, 0, c.z), 2.2); }
    // aim proxy and marker
    const up = c.ready && c.rise > 0.55 && (c.state === 'fight' || c.state === 'stalk');
    if (up) { const pr = this._proxy; pr.position.set(c.x, 0, c.z); pr.velocity.set(Math.sin(c.h) * c.v, 0, -Math.cos(c.h) * c.v); this.target = pr; } else this.target = null;
    this.marker = c.state === 'dead' || c.state === 'gone' ? null : { x: c.x, z: c.z, kind: c.kind, name: K.label, enc: true, creature: true };
  }
  _strike(c, p) {
    const g = this.game, K = CREATURES[c.kind], S = K.strike, r = Math.random;
    c.strikeT = c.t + S.every * (0.85 + 0.3 * r()); c.strikeA = 1; c.strikes++;
    if (c.kind === 'whale') { c.pass = 7; }
    const floor = p.hullMax * 0.12, before = p.hull;
    p.hull = Math.max(Math.min(before, floor), p.hull - p.hullMax * S.hull * (0.8 + 0.4 * r()));
    const hull = before - p.hull;
    const sails = Math.min(p.sails, S.sails * (0.8 + 0.4 * r())); p.sails = Math.max(0.05, p.sails - sails);
    let men = S.men[0] + Math.floor(r() * (S.men[1] - S.men[0] + 1));
    men = Math.max(0, Math.min(men, (p.crew || 0) - 4));
    if (men > 0) { p.crew -= men; if (g.state) g.state.crew = p.crew; }
    g.cameraRig?.shake?.(c.kind === 'whale' ? 1 : 0.6);
    const pt = new THREE.Vector3(p.position.x + (c.x - p.position.x) * 0.35, 1, p.position.z + (c.z - p.position.z) * 0.35);
    g.fx?.splash?.(pt, c.kind === 'whale' ? 2.6 : 1.6); g.audio?.play?.('hit', { position: p.position }); g.audio?.play?.('splash', { position: p.position });
    const N = ['no', 'one', 'two', 'three', 'four'][men] || men, mm = men === 1 ? 'man' : 'men';
    const text = c.kind === 'kraken' ? (men ? `The kraken’s arms sweep the deck: ${N} ${mm} dragged over the side, and the shrouds torn!` : 'The kraken’s arms crash across the deck and tear at the rigging!')
      : c.kind === 'serpent' ? `The serpent rears and strikes the hull${men ? `, snatching ${N} ${mm} from the rail` : ''}!`
      : `The leviathan rams the ship! Planks stove in below the waterline${men ? `, and ${N} ${mm} thrown into the sea` : ''}.`;
    g.events.emit('notify', { text, kind: 'bad', topic: 'combat', key: 'creature-strike' });
    g.events.emit('creature:strike', { kind: c.kind, hull, sails, men });
  }
  _remember(kind, outcome) { this.state.last = { kind, outcome, day: this.game.living?.today ?? 0 }; }

  // ---------------- cannonballs ----------------
  get attackable() { const c = this.active; return !!(c && c.ready && c.rise > 0.55 && (c.state === 'fight' || c.state === 'stalk')); }
  // swept segment against the body's spheres; returns the point of impact or null
  hitSegment(x0, y0, z0, x1, y1, z1) {
    if (!this.attackable) return null;
    const c = this.active, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, L = Math.hypot(x1 - x0, z1 - z0);
    if (Math.hypot(mx - c.x, mz - c.z) > 80 + L) return null;
    const vx = x1 - x0, vy = y1 - y0, vz = z1 - z0, l2 = vx * vx + vy * vy + vz * vz || 1;
    for (const s of this.spheres) {
      const k = clamp(((s[0] - x0) * vx + (s[1] - y0) * vy + (s[2] - z0) * vz) / l2, 0, 1);
      const px = x0 + vx * k, py = y0 + vy * k, pz = z0 + vz * k;
      if ((px - s[0]) ** 2 + (py - s[1]) ** 2 + (pz - s[2]) ** 2 < s[3] * s[3]) return [px, py, pz];
    }
    return null;
  }
  damage(n, point, ammo = 'round') {
    const c = this.active; if (!c || !this.attackable) return false;
    const g = this.game, K = CREATURES[c.kind];
    const f0 = c.hp / c.hpMax;
    c.hp -= n * (ammo === 'grape' ? 0.55 : ammo === 'chain' ? 0.7 : 1); c.flinch = 1;
    const pt = point ? new THREE.Vector3(...point) : new THREE.Vector3(c.x, 1, c.z);
    g.fx?.splash?.(pt, 0.9); g.audio?.play?.('hit', { position: pt });
    g.events.emit('creature:hit', { kind: c.kind, hp: Math.max(0, c.hp) });
    if (c.hp <= 0) return this._slain(c), true;
    const f1 = c.hp / c.hpMax;
    if (!c.fleeRolled && f1 < K.flee.at) {
      c.fleeRolled = true;
      if (Math.random() < K.flee.chance) { this._fled(c); return true; }
    }
    if ((f0 > 0.66 && f1 <= 0.66) || (f0 > 0.33 && f1 <= 0.33)) { this._set(c, 'dive'); c.side = -c.side; c.dives++;
      g.events.emit('notify', { text: `${K.name} dives, trailing dark water. Watch the other side!`, kind: 'info', topic: 'combat', key: 'creature-dive' }); }
    return true;
  }
  _gold(c, slain) {
    const o = creatureReward(c.kind, Math.random, ZONE_TIERS[c.tier]?.reward ?? 1, slain), s = this.game.state;
    s.gold = (s.gold || 0) + o.gold; return o;
  }
  _fled(c) {
    const g = this.game, K = CREATURES[c.kind], o = this._gold(c, false), st = this.state;
    this._set(c, 'gone'); c.outcome = 'fled';
    st.fled[c.kind] = (st.fled[c.kind] || 0) + 1; this._remember(c.kind, 'fled');
    g.events.emit('notify', { text: `${K.name} has had enough: it sounds and flees, leaving the sea stained. Your men fish up what it shed: ${fmtInt(o.gold)} gold’s worth.`, kind: 'good', topic: 'combat' });
    g.events.emit('creature:fled', { kind: c.kind, gold: o.gold });
  }
  _slain(c) {
    const g = this.game, K = CREATURES[c.kind], o = this._gold(c, true), st = this.state, date = g.state.date || {};
    this._set(c, 'dead'); c.outcome = 'slain'; this.target = null; this.marker = null;
    st.slain[c.kind] = (st.slain[c.kind] || 0) + 1; st.trophies.push({ kind: c.kind, trophy: o.trophy, ...date }); this._remember(c.kind, 'slain');
    const title = `${K.label[0].toUpperCase()}${K.label.slice(1)} slain`;
    g.events.emit('creature:slain', { kind: c.kind, gold: o.gold, trophy: o.trophy, title, sub: `Trophy: ${o.trophy}`, icon: K.icon });
    g.events.emit('notify', { text: `${K.name} is slain! ${K.reward.prize}: ${fmtInt(o.gold)} gold. The ${o.trophy} goes up over your cabin door.`, kind: 'good', topic: 'combat', echo: 'creature:slain' });
  }

  // ---------------- tavern ----------------
  // one line: the player's last deed (within 60 days), else now and then a myth naming a perilous sea
  rumour(port, rnd) {
    const st = this.state, now = this.game.living?.today ?? 0;
    if (st.last && st.last.outcome !== 'lost' && now - st.last.day <= 60) {
      return { who: 'an old whaler', text: creatureDeed(rnd, { outcome: st.last.outcome, captain: this.game.state.captain?.name ? `Captain ${this.game.state.captain.name}` : 'your captain', what: `a ${CREATURES[st.last.kind].label}`, trophy: `the ${CREATURES[st.last.kind].reward.trophy}` }) };
    }
    if (rnd() < CREATURE_TALK.chance) { const P = PERILOUS[Math.floor(rnd() * PERILOUS.length)]; return { who: 'an old whaler', text: creatureMyth(rnd, `the ${P.name}`) }; }
    return null;
  }

  // ---------------- pose (CPU chain → art uniforms, hit spheres) ----------------
  _pose(c, dt) {
    const g = this.game, A = this.art;
    const wy = g.ocean?.getHeight?.(c.x, c.z) ?? 0, sub = (1 - c.rise) * 11, t = g.time + c.seed;
    const ch = A?.chain(c.kind), sph = this.spheres; sph.length = 0;
    const P = ch?.P || null, S = ch?.S || null;
    const fx = Math.sin(c.h), fz = -Math.cos(c.h);
    const put = (i, x, y, z, w = 1) => { if (P) P[i].set(x, y, z, w); };
    const side = (i, sx, sz) => { if (S) { const l = Math.hypot(sx, sz) || 1; S[i].set(sx / l, 0, sz / l); } };
    if (c.kind === 'whale') {
      const pt = c.state === 'dive' || c.state === 'gone' ? -0.28 : c.state === 'dead' ? 0 : c.strikeA > 0.5 ? 0.12 : 0;
      c.pitch += (pt - c.pitch) * Math.min(1, dt * 1.2);
      c.roll += ((c.state === 'dead' ? 2.6 : 0) - c.roll) * Math.min(1, dt * 0.4);
      const base = wy - 0.55 - sub,   // fix: rides higher (it read as a pale stripe at water level)
       dive = clamp(-c.pitch / 0.28, 0, 1) * (1 - c.rise * 0.3);
      for (let j = 0; j < 14; j++) {
        const u = j / 13, s = (j - 7) * 2.4, beat = (1 - u) ** 2 * 1.5 * Math.sin(t * 1.5 - u * 2.6) * (c.state === 'dead' ? 0 : 1);
        const sw = (1 - u) ** 2 * 0.7 * Math.sin(t * 0.7), x = c.x + fx * s - fz * sw, z = c.z + fz * s + fx * sw;
        const y = base + s * Math.sin(c.pitch) + beat + (1 - u) ** 3 * 7 * dive + u * u * 1.4 * c.rise;   // the blunt head lifts clear
        put(j, x, y, z, 1 + c.flinch * 0.04 * Math.sin(t * 30));
        const cr = Math.cos(c.roll), sr = Math.sin(c.roll); if (S) S[j].set(fz * cr, sr, -fx * cr);
        if (j >= 2) sph.push([x, y + 1, z, 3.6]);
      }
      if ((c.blowT -= dt) <= 0 && c.rise > 0.8 && c.state !== 'dead') { c.blowT = 8 + Math.random() * 4; g.fx?.splash?.(new THREE.Vector3(c.x + fx * 13, wy + 3.5, c.z + fz * 13), 1.1); g.audio?.play?.('whale:blow', { position: g.player.position }); }
    } else if (c.kind === 'serpent') {
      const tr = c.trail ||= [];
      const hx = c.x, hz = c.z;
      if (!tr.length) for (let k = 40; k >= 0; k--) tr.push([hx - fx * k * 2, hz - fz * k * 2]);
      const last = tr[tr.length - 1];
      if (Math.hypot(hx - last[0], hz - last[1]) > 0.6) { tr.push([hx, hz]); if (tr.length > 160) tr.shift(); }
      const rear = c.state === 'fight' ? 0.35 + 0.65 * Math.sin(Math.min(1, c.strikeA) * Math.PI) : c.state === 'dead' ? 0 : 0.1;
      // walk the trail back from the head
      let k = tr.length - 1, acc = 0, px = hx, pz = hz;
      for (let j = 31; j >= 0; j--) {
        const a = (31 - j) * 2.2;
        while (k > 0 && acc + Math.hypot(tr[k - 1][0] - px, tr[k - 1][1] - pz) < a) { acc += Math.hypot(tr[k - 1][0] - px, tr[k - 1][1] - pz); px = tr[k - 1][0]; pz = tr[k - 1][1]; k--; }
        let x = px, z = pz;
        if (k > 0) { const qx = tr[k - 1][0], qz = tr[k - 1][1], seg = Math.hypot(qx - px, qz - pz) || 1, f = Math.min(1, (a - acc) / seg); x = px + (qx - px) * f; z = pz + (qz - pz) * f; }
        else { x = px - fx * (a - acc); z = pz - fz * (a - acc); }
        const live = c.state === 'dead' ? 0.15 : 1;
        const hump = (1.5 * Math.sin(a * 0.16 - t * 2.4) + 0.2) * live * (a > 6 ? 1 : a / 6);
        const head = a < 12 ? rear * (1 - a / 12) ** 1.6 * 10 + 1.2 * (1 - a / 12) : 0;
        const y = wy - 0.9 - sub + hump * c.rise + head * c.rise;
        put(j, x, y, z, 1 + c.flinch * 0.06);
        if (j % 2 === 0 || j === 31) sph.push([x, y, z, j > 27 ? 2.4 : 2.2]);
      }
      for (let j = 0; j < 32; j++) { if (!P) break; const a = P[Math.max(0, j - 1)], b = P[Math.min(31, j + 1)]; side(j, b.z - a.z, -(b.x - a.x)); }
    } else {   // kraken
      const toX = g.player.position.x - c.x, toZ = g.player.position.z - c.z, tl = Math.hypot(toX, toZ) || 1, ux = toX / tl, uz = toZ / tl;
      const by = wy - 1 - sub * 1.2 + (c.state === 'dead' ? -1.5 : 0), pulse = 1 + 0.06 * Math.sin(t * 1.7) + c.flinch * 0.08;
      const tilt = 0.4;
      for (let i = 0; i < 4; i++) {
        const h = i * 4.6, x = c.x - ux * Math.sin(tilt) * h, z = c.z - uz * Math.sin(tilt) * h, y = by - 2 + Math.cos(tilt) * h;
        put(i, x, y, z, pulse); side(i, -uz, ux);
        if (i === 1 || i === 2) sph.push([x, y, z, 6.5]);
      }
      const s = c.strikeA, grab = s > 0 ? (s > 0.55 ? (1 - s) / 0.45 : s / 0.55) : 0;   // up then slam
      const live = c.state === 'dead' ? 0.1 : 1, bearing = Math.atan2(ux, -uz);
      for (let k = 0; k < 8; k++) {
        let az = k * TAU / 8 + 0.2 + Math.sin(t * 0.3 + k) * 0.1;
        const rel = wrap(az - bearing), near = Math.abs(rel) < 0.9;
        const reach = near && c.state === 'fight' && c.d < 70;
        if (reach) az -= rel * 0.6;
        const dx = Math.sin(az), dz = -Math.cos(az);
        let x = c.x + dx * 4.4, z = c.z + dz * 4.4, y = by - 1.5;
        const th0 = (reach ? 0.95 + 0.55 * grab - (s > 0 && s < 0.55 ? 1.3 * (1 - s / 0.55) : 0) : 0.7) * live + (live < 1 ? -0.3 : 0);
        const curl = reach ? 0.22 : 0.34, segL = reach ? Math.min(6.2, 3.6 + c.d / 20) : 4.0;
        const i0 = 4 + k * 7;
        for (let j = 0; j < 7; j++) {
          put(i0 + j, x, y, z, 1); side(i0 + j, dz, -dx);
          if (j >= 1 && j <= 5) sph.push([x, y, z, 1.9 * (1 - j / 7) + 0.6]);
          const th = th0 - curl * j + 0.2 * Math.sin(t * 1.6 + j * 0.8 + k * 1.3) * live;
          x += dx * Math.cos(th) * segL; z += dz * Math.cos(th) * segL; y += Math.sin(th) * segL;
        }
      }
    }
    // foam where the body cuts the water
    if ((c.foamT -= dt) <= 0 && c.rise > 0.15 && P) {
      c.foamT = 0.3;
      for (let k = 0; k < 4; k++) { const i = Math.floor(Math.random() * P.length), q = P[i]; if (Math.abs(q.y - wy) < 2.5) g.ocean?.addFoam?.(q.x, q.z, c.kind === 'whale' ? 7 : 4, 0.5); }
      if (c.rise < 0.4 && c.state !== 'dead') g.ocean?.addFoam?.(c.x, c.z, 8, 0.35);   // the wake of a shape under water
    }
    if (A) { A.show(c.kind, c.ready); }
  }
}
