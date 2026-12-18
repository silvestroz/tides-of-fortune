// PirateLords — the Top 10 pirate captains, a living board. Each captain has a lair (a cove, or a Brethren of the
// Coast haven) and a ship, which puts to sea near the lair when the player approaches and cruises there. Every
// calendar day the board moves (pure rules in src/game/lordsBoard.js, tuning LORD_WORLD in src/data/fortune.js):
// renown grows (the most feared faster), captains fight each other, navies sink some, the heir of a fallen n° 1–3
// takes part of his renown, a newcomer takes every vacant place (in the lair of the captain he replaces), lairs
// follow the ranks and ships follow the renown within the cap of the lair's sea tier. The world's churn (the daily
// draw, or a captain sunk at sea by another ship) never puts the player first: the new leader stays ahead. Defeating a captain (sinking, making him strike, boarding) strikes him off, brings gold +
// an item and raises the player in the Ledger (src/ui/registry.js, L key); a shipwreck or a captivity costs renown.
// Protection: a captain whose ship is at sea, or whom the player met at sea in the last LORD_WORLD.protectDays days,
// never falls, loses a fight, changes lair or ship in the daily draw (he can still gain renown).
// State: game.state.lords (see lordsBoard.js), game.state.lordsWorld (seed, last day, renown lost, news, last look).
// API (game.lords): def(id) -> captain · board() -> { day, leader, player: { rank, fame, nickname }, rows, fallen }
//   ranking() -> rows of board() then the captains struck off lately (for the Ledger and the tavern)
//   markSeen() (the Ledger was read) · playerRank() · playerFame() · lairs() · lairSites() · spawnAvenger()
//   prepareAvenger() · defeatedCount() · alive(id) · news(n)
// Events: 'lord:spawn' {id, ship} · 'lord:defeated' {id, how} · 'lords:fallen' {id, by, rank} (by = 'player', a
//   nation, or the id of the captain who sank him) · 'lords:newcomer' {id, rank} · 'lords:rank' {from, to, why}
//   (why 'world' | 'player' | 'downfall') · 'lords:leader' {id, from} (a new most feared captain).
// Sea tiers: lairs per tier (ZONE_TIERS[t].lords: ranks 1–4 in perilous seas, 5–10 on the trade routes), never
// within LAIRS.minFromStart of a starting port nor in guarded waters; old saves reassigned once
// (state.lordsLairs = LAIRS.version). No captain puts to sea while the player is in guarded waters; the avenging
// pirate is the highest captain whose class fits under the pirate cap of the player's zone + 1, and he appears
// outside guarded waters.
import { PIRATE_LORDS, LORD_TUNING, LORD_WORLD, lordBounty } from '../data/fortune.js';
import { SHIP_SPECS } from '../ships/shipModel.js';
import { GUARDED, LAIRS, ZONE_TIERS, capFor } from '../data/seaZones.js';   // sea tiers
import { classOf } from '../data/shipTypes.js';
import { fmtInt, nationAdj } from '../core/i18n.js';
import { inPrologue } from './notifyRules.js';
import { captain, standing, fallenLately, playerFame, playerRank, dayStep, ensureBoard, downfall, navy, cap, succession } from './lordsBoard.js';

const dayNum = d => d.year * 372 + d.month * 31 + d.day;
export const ord = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
export const lordTitle = l => `${l.name}, known as ${l.nick}`;

export class PirateLords {
  constructor(game) {
    this.game = game;
    this._t = 0;
    this.ensure();
    const ev = game.events;
    ev.on('game:loaded', () => this.ensure());
    ev.on('game:new', () => { const w = game.state.lordsWorld; if (w) { w.day = this.today; w.rank = this.playerRank(); w.seen = null; w.leader = standing(game.state)[0]; } });
    ev.on('career:day', () => this._onDay());
    ev.on('player:downfall', ({ kind } = {}) => this._onDownfall(kind));
    ev.on('ship:sunk', ({ ship } = {}) => this._onBeaten(ship, 'sunk'));
    ev.on('ship:struck', ({ ship } = {}) => this._onBeaten(ship, 'struck'));
    ev.on('boarding:end', ({ result, enemy } = {}) => { if (enemy && result && result !== 'defeat') this._onBeaten(enemy, 'boarded', true); });
  }

  get today() { return this.game.state.date ? dayNum(this.game.state.date) : 0; }

  ensure() {
    const s = this.game.state;
    s.lords ||= {};
    const sites = this.lairSites(), again = s.lordsLairs !== LAIRS.version;
    const used = { 2: 0, 3: 0 };
    PIRATE_LORDS.forEach((l, i) => {
      const e = s.lords[l.id] ||= { defeated: false };
      if (!sites.length || (e.lair && !again)) return;
      // sea tiers: the most feared in perilous seas, the others on the trade routes
      const want = ZONE_TIERS[3].lords.includes(i + 1) ? 3 : 2;
      let pool = sites.filter(x => x.tier === want); if (!pool.length) pool = sites;
      e.lair = pool[(used[want]++) % pool.length].key;
    });
    if (sites.length) s.lordsLairs = LAIRS.version;
    // the living board: created for a new career; an old save catches up the years already sailed (lordsBoard.js)
    ensureBoard(s, this.today, { age: (s.age ?? 24) + (s.ageF || 0), tierOf: k => this._tierOf(k) });
  }
  // lair sites: Brethren of the Coast ports then coves, outside guarded waters and far from the starting ports
  lairSites() {
    const isl = this.game.islands, zs = this.game.seaZones;
    const ports = isl?.ports || [], start = ports.filter(p => GUARDED[p.id]).map(p => p.harborPoint || p);
    const out = [];
    for (const h of ports.filter(p => p.haven)) out.push({ key: `port:${h.id}`, x: h.harborPoint.x, z: h.harborPoint.z });
    for (const c of isl?.coves || []) out.push({ key: `cove:${c.id}`, x: c.anchorPoint.x, z: c.anchorPoint.z });
    return out.map(o => ({ ...o, tier: zs ? zs.tierAt(o.x, o.z) : 2 }))
      .filter(o => o.tier !== 1 && start.every(p => Math.hypot(p.x - o.x, p.z - o.z) >= LAIRS.minFromStart));
  }
  _tierOf(lair) {
    const p = this._lairPos({ lair }), zs = this.game.seaZones;
    return p && zs ? zs.tierAt(p.x, p.z) : 2;
  }

  def(id) { return captain(this.game.state, id); }
  _lairPos(e) {
    const isl = this.game.islands;
    if (!e?.lair || !isl) return null;
    const [k, id] = e.lair.split(':');
    if (k === 'port') { const p = isl.ports.find(x => x.id === id); return p && { x: p.harborPoint.x, z: p.harborPoint.z, name: p.name, island: p.name }; }
    const c = isl.coves?.find(x => x.id === id);
    return c && { x: c.anchorPoint.x, z: c.anchorPoint.z, beachX: c.x, beachZ: c.z, island: isl.getIsland?.(c.islandId)?.name || 'an island' };
  }
  lairs() {
    const s = this.game.state;
    // one mark per site: captains who share a lair are named together
    const by = new Map();
    for (const id of standing(s)) {
      const l = this.def(id), e = s.lords[id], p = this._lairPos(e); if (!p) continue;
      const k = e.lair, o = by.get(k) || { x: p.beachX ?? p.x, z: p.beachZ ?? p.z, names: [], full: [], defeated: false };
      o.names.push(l.nick.replace(/^the /, '')); o.full.push(l.nick); by.set(k, o);
    }
    const list = n => n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || '';
    return [...by.values()].map(o => ({ ...o, short: list(o.names), nicks: list(o.full) }));   // nicks: nicknames with their article (“the Red Widow”)
  }
  alive(id) { return this.game.ships.find(sh => sh.lordId === id && sh.alive && !sh.sinking && !sh.struck) || null; }

  playerFame() { return playerFame(this.game.state); }
  playerRank() { return playerRank(this.game.state); }
  defeatedCount() { return Object.values(this.game.state.lords || {}).filter(e => e?.defeated).length; }

  // The board as package readers want it: the captains standing and the player placed among them, with their
  // movement since the Ledger was last read (move: places gained, > 0 = up; isNew: not on the board at that look).
  board() {
    const g = this.game, s = g.state, w = s.lordsWorld || {}, seen = w.seen, today = this.today;
    const pf = this.playerFame(), ids = standing(s);
    const rows = ids.map(id => {
      const c = this.def(id);
      return { id, isPlayer: false, name: c.name, nick: c.nick, ship: c.ship, type: c.type, fame: Math.round(c.fame), lairName: this._lairPos(s.lords[id])?.island || '—', deed: c.deed, newcomer: c.newcomer, since: c.since, defeated: false };
    });
    const at = rows.filter(r => s.lords[r.id].fame >= pf).length;   // on a tie, the captain keeps the place
    rows.splice(at, 0, { id: 'player', isPlayer: true, name: `Captain ${s.name}`, nick: s.nickname || '', ship: g.player?.name || '', type: g.player?.type, fame: pf });
    rows.forEach((r, i) => {
      r.rank = i + 1;
      const was = seen ? (r.isPlayer ? seen.player : seen.ranks?.[r.id]) : null;
      r.isNew = !!seen && !r.isPlayer && was == null;
      r.move = seen && was != null ? was - r.rank : 0;
    });
    const fallen = fallenLately(s, today).map(id => {
      const c = this.def(id), e = s.lords[id];
      const by = e.defeated ? 'you' : e.fell?.by;
      const how = e.defeated ? 'defeated by you' : this.def(by) ? `sunk by ${this.def(by).nick}` : `run down by ${navy(by).replace(/^An? /, 'a ')}`;
      return { id, name: c.name, nick: c.nick, ship: c.ship, type: c.type, how, day: e.fell?.day ?? e.dayNum, by };
    });
    return { day: today, leader: ids[0] || null, player: { rank: at + 1, fame: pf, nickname: s.nickname || '' }, rows, fallen, seenDay: seen?.day ?? null };
  }
  ranking() {
    const b = this.board();
    return [...b.rows, ...b.fallen.map(f => ({ ...f, defeated: true, lairName: '—', fame: 0 }))];
  }
  // the Ledger was read: the movement markers start again from here
  markSeen() {
    const s = this.game.state, w = s.lordsWorld; if (!w) return;
    const b = this.board(), ranks = {};
    for (const r of b.rows) if (!r.isPlayer) ranks[r.id] = r.rank;
    w.seen = { day: this.today, ranks, player: b.player.rank };
  }
  // board news for the tavern, most recent first (state.lordsWorld.news)
  news(maxAge = 30) { const t = this.today; return (this.game.state.lordsWorld?.news || []).filter(n => t - n.day <= maxAge); }

  // ------------------------------------------------------------------ daily board
  _protected() {
    const s = this.game.state, t = this.today, out = new Set();
    for (const id of standing(s)) if (this.alive(id) || (s.lords[id].seen != null && t - s.lords[id].seen <= LORD_WORLD.protectDays)) out.add(id);
    return out;
  }
  _onDay() {
    const g = this.game, s = g.state, w = s.lordsWorld, now = this.today;
    if (!w) return;
    if (!(now > w.day)) { if (now < w.day) w.day = now; return; }
    const n = Math.min(now - w.day, LORD_WORLD.jumpDays), happen = [];
    const ctx = { protect: this._protected(), tierOf: k => this._tierOf(k) };
    for (let d = now - n + 1; d <= now; d++) happen.push(...dayStep(s, d, ctx));
    w.day = now;
    this._report(happen);
  }
  // events for other systems, the Journal for what is notable, a toast only when it concerns the player
  _report(happen) {
    const g = this.game, s = g.state, w = s.lordsWorld, ev = g.events, order = standing(s);
    const journal = text => ev.emit('notify', { text, kind: 'info', topic: 'lord', logOnly: true });
    let told = 0;
    for (const h of happen) {
      if (h.kind === 'fall') {
        ev.emit('lords:fallen', { id: h.id, by: h.by, rank: h.rank });
        if (h.rank <= 3 && told < 2) { told++; journal(this._fallText(h)); }
      } else if (h.kind === 'newcomer') ev.emit('lords:newcomer', { id: h.id, rank: order.indexOf(h.id) + 1 });
    }
    if (order[0] && order[0] !== w.leader) {
      const from = w.leader; w.leader = order[0];
      ev.emit('lords:leader', { id: order[0], from });
      const c = this.def(order[0]);
      if (told < 3) journal(`${lordTitle(c)}, is now the most feared captain of the Brethren of the Coast.`);
    }
    this._rankCheck('world');
  }
  _fallText(h) {
    const c = this.def(h.id), by = this.def(h.by);
    return by ? `${cap(by.nick)} has sunk the ${c.ship}: ${lordTitle(c)}, ${ord(h.rank)} in the Ledger, is no more.`
      : `${navy(h.by)} has made an end of ${lordTitle(c)}, ${ord(h.rank)} in the Ledger.`;
  }
  // the player's place changed: event, then a sober word (a toast when he is overtaken, the Journal otherwise);
  // a small celebration when he takes the first place
  _rankCheck(why) {
    const g = this.game, w = g.state.lordsWorld; if (!w) return;
    const r = this.playerRank(), from = w.rank || r;
    if (r === from) { w.rank = r; return; }
    w.rank = r;
    g.events.emit('lords:rank', { from, to: r, why });
    if (why === 'player' && r < from) {   // his own deed (the lord:defeated message tells it when he beat a captain)
      if (r === 1) this._firstPlace();
      return;
    }
    if (r > from) {
      const above = this.board().rows[r - 2];
      const text = why === 'downfall' ? `Your misfortune is the talk of the taverns: you fall to ${ord(r)} place in the Ledger.`
        : `Overtaken in the Ledger: ${above ? `${above.nick} now stands above you` : 'another captain now stands above you'}. You are ${ord(r)}.`;
      if (why === 'downfall') g.events.emit('notify', { text, kind: 'info', topic: 'lord', logOnly: true });
      else g.events.emit('notify', { text, kind: 'info', topic: 'lord', key: 'lords:rank' });
    } else {
      g.events.emit('notify', { text: `As the Brethren of the Coast thin out, you move up to ${ord(r)} place in the Ledger.`, kind: 'info', topic: 'lord', logOnly: true });
      if (r === 1) this._firstPlace();
    }
  }
  _firstPlace() {
    const g = this.game;
    g.events.emit('notify', { text: 'First in the Ledger: no captain of the Brethren of the Coast is more feared than you.', kind: 'good', topic: 'lord', logOnly: true });
    g.hud?.celebrations?.celebrate?.('small', { eyebrow: 'Ledger of captains', title: 'First in the Ledger', icon: 'lord' });
  }
  _onDownfall(kind) {
    const s = this.game.state;
    if (!s.lordsWorld) return;
    const loss = downfall(s, kind);
    if (loss > 0) this._rankCheck('downfall');
  }

  update(dt) {
    const g = this.game;
    if (g.mode !== 'sail' || !g.player || !(dt > 0)) return;
    this._t -= dt; if (this._t > 0) return;
    this._t = 3;
    const s = g.state, p = g.player.position, now = this.today;
    this._rankCheck('player');   // prizes, missions, ranks, treasures: the player's own deeds
    for (const id of standing(s)) if (this.alive(id)) s.lords[id].seen = now;   // met at sea: protected from the daily draw
    if (g.seaZones?.tierAt(p.x, p.z) === 1) return;   // sea tiers: never a black sail in guarded waters
    if (this._avengerDue) { this._avengerDue = 0; this.spawnAvenger(); }   // avenger postponed until the player leaves guarded waters
    const ids = standing(s);
    let n = ids.filter(id => this.alive(id)).length;
    for (const id of ids) {
      if (n >= LORD_TUNING.maxAlive) break;
      const e = s.lords[id];
      if (this.alive(id) || (e.next && now < e.next)) continue;
      const lp = this._lairPos(e); if (!lp) continue;
      const l = this.def(id), dist = Math.hypot(lp.x - p.x, lp.z - p.z);
      // on the approach: his ship's model is built in the background; he puts to sea once it is ready
      const ready = dist < LORD_TUNING.spawnRange * 1.3 && (g.combat?.shipReady?.(l.type, 'pirate') ?? true);
      if (dist > LORD_TUNING.spawnRange || !ready) continue;
      if (this._spawn(l, lp.x, lp.z, 250, 900)) n++;
    }
  }

  _spawn(l, cx, cz, r0, r1, hunt = false) {
    const g = this.game, c = g.combat;
    if (!c?.spawnAI) return null;
    let x, z, ok = false;
    for (let i = 0; i < 20 && !ok; i++) {
      const a = Math.random() * Math.PI * 2, d = r0 + Math.random() * (r1 - r0);
      x = cx + Math.cos(a) * d; z = cz + Math.sin(a) * d;
      ok = Math.abs(x) < 7600 && Math.abs(z) < 7600 && !g.islands?.isLand?.(x, z, 70) && !g.ships.some(s => Math.hypot(s.position.x - x, s.position.z - z) < 150)
        && g.seaZones?.tierAt(x, z) !== 1;   // sea tiers: never inside guarded waters
    }
    if (!ok) return null;
    const spec = SHIP_SPECS[l.type] || SHIP_SPECS.brig;
    const sh = c.spawnAI({ type: l.type, faction: 'pirate', role: hunt ? 'hunter' : 'pirate', x, z, heading: Math.random() * Math.PI * 2, sailSetting: 0.6, name: l.ship, crew: Math.round(spec.crewMax * LORD_TUNING.crewF) });
    sh.lordId = l.id; sh.gunPower = LORD_TUNING.gunPower;
    sh._captain = { name: lordTitle(l), faction: 'pirate', difficulty: l.difficulty, weapon: 'cutlass' };
    const e = g.state.lords[l.id]; if (e) e.seen = this.today;
    if (hunt && g.player) sh.ai?.setTarget?.(g.player);
    g.events.emit('lord:spawn', { id: l.id, ship: sh });
    // a lord sighted near his lair: news, not an emergency; dropped during the guided prologue (it would be stale)
    if (!hunt && !inPrologue(g)) g.events.emit('notify', { text: `A black sail near the lair: the ${l.ship}, ship of ${lordTitle(l)}.`, kind: 'bad', major: true, tone: 'bad', topic: 'lord' });
    return sh;
  }

  // the avenger to come: the most feared captain whose class fits under the pirate cap of the player's zone + 1
  // (sea tiers), or a nameless raider; null in guarded waters
  _avenger() {
    const g = this.game, s = g.state, p = g.player;
    const zs = g.seaZones, tier = zs ? zs.tierAt(p.position.x, p.position.z) : 3;
    if (tier === 1) return null;
    const top = capFor(tier, 'pirate').maxClass + 1;
    const id = standing(s).find(x => !this.alive(x) && classOf(this.def(x).type) <= top);
    const l = id ? this.def(id) : null;
    return { l, type: l ? l.type : 'raider' };
  }
  // asks for the avenger's model ahead of time (fortune.js, when the treasure is dug up) -> true once it is built
  prepareAvenger() {
    const a = this.game.player ? this._avenger() : null;
    return !a || (this.game.combat?.shipReady?.(a.type, 'pirate') ?? true);
  }
  // After a treasure is dug up: the most feared captain still at sea comes to take it back.
  spawnAvenger() {
    const g = this.game, p = g.player;
    if (!p || g.mode === 'menu') return null;
    const av = this._avenger();
    if (!av) { this._avengerDue = 1; return null; }   // the player took refuge in guarded waters: he will wait offshore
    if (!this.prepareAvenger()) { this._avengerDue = 1; return null; }   // his model is not built yet: update() asks again (3 s)
    const l = av.l;
    let sh;
    if (l) sh = this._spawn(l, p.position.x, p.position.z, 1300, 1800, true);
    else {
      const c = g.combat; let x = p.position.x + 1500, z = p.position.z;
      if (g.islands?.isLand?.(x, z, 60)) x -= 3000;
      sh = c?.spawnAI?.({ type: 'raider', faction: 'pirate', role: 'hunter', x, z, heading: 0, name: 'Grudge', crew: 150 });
      sh?.ai?.setTarget?.(p);
    }
    if (sh) g.events.emit('notify', { text: `A black sail is cracking on in your wake: ${l ? lordTitle(l) : 'a pirate'} wants the treasure!`, kind: 'bad', major: true, tone: 'bad', topic: 'lord' });
    return sh;
  }

  _onBeaten(ship, how, boarded = false) {
    if (!ship?.lordId) return;
    const g = this.game, s = g.state, e = s.lords?.[ship.lordId], l = this.def(ship.lordId);
    if (!e || !l || e.defeated || e.fell) return;
    const rankAt = standing(s).indexOf(l.id) + 1;
    if (!boarded && !ship.lastAttacker?.isPlayer) {   // beaten by someone else under the player's eyes
      if (how !== 'sunk') return;   // struck to another ship: nobody takes a pirate prize, he gets away
      const by = ship.lastAttacker?.lordId || ship.lastAttacker?.faction || 'english', other = this.def(by);
      const before = this.playerRank();
      e.fell = { day: this.today, by, rank: rankAt };
      succession(s, l.id, rankAt, this.today);
      g.events.emit('lords:fallen', { id: l.id, by, rank: rankAt });
      this._guardFirst(before);
      const near = g.player && Math.hypot(ship.position.x - g.player.position.x, ship.position.z - g.player.position.z) < 3000;
      const hunted = near || ship.grudges?.has?.(g.player) || g.player?.grudges?.has?.(ship);
      const text = `The ${l.ship} of ${lordTitle(l)} has been sunk by ${other ? `${other.nick}` : `a ${nationAdj(by)} man-of-war`}: the bounty on ${l.fem ? 'her' : 'his'} head goes down with her.`;
      g.events.emit('notify', { text, kind: 'info', topic: 'lord', ...(hunted ? {} : { logOnly: true }) });
      this._rankCheck('world');
      return;
    }
    const before = this.playerRank();
    Object.assign(e, { defeated: true, how, date: { ...s.date }, dayNum: this.today, rankAt, fameAt: e.fame });
    succession(s, l.id, rankAt, this.today);
    const gold = lordBounty(e.fameAt, rankAt);   // grows with his renown on the day (src/data/fortune.js FAME_LOOT)
    e.bounty = gold;
    s.gold += gold; s.plunder = (s.plunder || 0) + Math.round(gold * 0.5);
    const it = g.fortune?.giveRandomItem?.(2);
    const after = this.playerRank();
    if (s.lordsWorld) s.lordsWorld.rank = after;
    g.events.emit('lord:defeated', { id: l.id, how });
    g.events.emit('lords:fallen', { id: l.id, by: 'player', rank: rankAt });
    if (after !== before) g.events.emit('lords:rank', { from: before, to: after, why: 'player' });
    g.events.emit('notify', { text: `${lordTitle(l)} is defeated! The bounty: ${fmtInt(gold)} gold${it ? ', and an item from the cabin' : ''}. You ${after === 1 && before > 1 ? 'are now first' : after < before ? `move up from ${ord(before)} to ${ord(after)} place` : `stay in ${ord(after)} place`} in the Ledger (L).`, kind: 'good', major: true, topic: 'lord', echo: 'lord:defeated' });
  }
  // a captain sunk at sea by someone else never hands the player the first place (LORD_WORLD.guardMargin)
  _guardFirst(before) {
    const s = this.game.state, top = standing(s)[0];
    if (before > 1 && top && this.playerRank() === 1) {
      const e = s.lords[top];
      e.fame = Math.max(e.fame, this.playerFame() + LORD_WORLD.guardMargin); e.peak = Math.max(e.peak || 0, e.fame);
    }
  }
}
