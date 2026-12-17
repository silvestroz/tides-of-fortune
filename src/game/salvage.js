// Wreck salvage (game.salvage): a ship that goes down within sight of the player (sunk by him or by anyone else)
// leaves a wreck on the spot for SALVAGE.life s of game time. Stopping beside it for SALVAGE.workS s with the
// Carpenter aboard brings up part of what she carried (tuning and calibration: src/data/fortune.js SALVAGE).
// Not for: the player's own ship, a boarded prize (her strongbox is already ours, burnt or not).
// Shown by casks bobbing on the spot (fx.flotsam, the wreck mesh already in the scene), a mark on the minimap
// (drawn by src/ui/minimap.js from `wrecks`), a message when she settles and when the work begins and ends.
// API: wrecks [{ id, x, z, name, t, life, work, gold, goods, food, lord }] · nearest() · force(ship) (tools)
// Events: 'salvage:wreck' { wreck } · 'salvage:done' { name, gold, goods, food, title, sub } (small celebration)
import { SALVAGE, SPECIALISTS, lordLootMul } from '../data/fortune.js';
import { boardingSpoils } from './duel/sim.js';
import { holdUsed, holdCapacity } from './economy.js';
import { GOODS } from '../data/world.js';
import { fmtInt, theShip } from '../core/i18n.js';

const lot = (good, n) => { const G = GOODS[good]; return G ? `${n === 1 ? 'a' : n} ${n === 1 ? G.unit : G.unitPl} of ${G.name.toLowerCase()}` : `${n} ${good}`; };

export class Salvage {
  constructor(game) {
    this.game = game;
    this.wrecks = [];
    this._id = 0;
    game.events.on('ship:sunk', ({ ship } = {}) => this._onSunk(ship));
    game.events.on('game:loaded', () => { this.wrecks.length = 0; });
  }

  // the loot is drawn when she goes down: what a boarding would have found, a share of it
  _onSunk(ship, forced = false) {
    const g = this.game, p = g.player;
    if (!ship || ship.isPlayer || ship._boarded || ship._plundered || ship._wreck || !p) return null;
    if (!forced && Math.hypot(ship.position.x - p.position.x, ship.position.z - p.position.z) > SALVAGE.sightR) return null;
    const r = Math.random, sp = boardingSpoils(ship.type, r, { crewEnemy: ship.crewMax || ship.crew || 40, role: ship.role });
    const fame = ship.lordId ? g.state.lords?.[ship.lordId]?.fame : 0;
    const share = SALVAGE.goldShare[0] + r() * (SALVAGE.goldShare[1] - SALVAGE.goldShare[0]);
    const gold = Math.round(sp.gold * share * (ship.lordId ? lordLootMul(fame) : 1) * (ship.treasure ? 2 : 1) / 10) * 10;
    const big = Object.entries(sp.cargo).filter(([k]) => k !== 'food').sort((a, b) => b[1] - a[1])[0];
    const goods = big ? { [big[0]]: Math.max(1, Math.round(big[1] * SALVAGE.goodsShare)) } : {};
    const food = Math.round((sp.cargo.food || 0) * SALVAGE.goodsShare);
    const w = { id: ++this._id, x: ship.position.x, z: ship.position.z, len: ship.length || 30, name: ship.name, type: ship.type,
      t: 0, life: SALVAGE.life, work: 0, gold, goods, food, lord: !!ship.lordId, told: false, barrels: 0 };
    ship._wreck = w;
    this.wrecks.push(w);
    if (this.wrecks.length > SALVAGE.max) this.wrecks.shift();
    const who = theShip(ship, true);
    const has = g.fortune?.has?.(SALVAGE.needs);
    g.events.emit('salvage:wreck', { wreck: w });
    g.events.emit('notify', { text: has
      ? `${who} settles on the bottom. Her wreck can be salvaged for a couple of minutes: heave to beside the floating casks.`
      : `${who} settles on the bottom. Her hold could be salvaged, had you a ${SPECIALISTS[SALVAGE.needs].name.toLowerCase()} aboard.`, kind: 'info', topic: 'gold' });
    return w;
  }
  force(ship) { return this._onSunk(ship, true); }

  nearest() {
    const p = this.game.player; if (!p) return null;
    let best = null, bd = Infinity;
    for (const w of this.wrecks) { const d = Math.hypot(w.x - p.position.x, w.z - p.position.z); if (d < bd) { bd = d; best = w; } }
    return best ? { wreck: best, dist: bd } : null;
  }

  update(dt) {
    const W = this.wrecks; if (!W.length) return;
    const g = this.game, p = g.player;
    for (let i = W.length - 1; i >= 0; i--) {
      const w = W[i]; w.t += dt;
      if (w.t >= w.life) {
        W.splice(i, 1);
        if (w.work > 0) g.events.emit('notify', { text: `The wreck of the ${w.name} has broken up and slipped into the deep.`, kind: 'info' });
        continue;
      }
      // casks bobbing over her, renewed while she can be salvaged
      w.barrels -= dt;
      if (w.barrels <= 0) { w.barrels = SALVAGE.barrelsEvery; g.fx?.flotsam?.({ x: w.x, z: w.z }, 3, { len: 10, fx: 1, fz: 0 }); }
      if (!p || g.mode !== 'sail' || p.sinking || !p.alive) continue;
      const d = Math.hypot(w.x - p.position.x, w.z - p.position.z);
      if (d > SALVAGE.reachR + w.len * 0.5 + (p.length || 30) * 0.5) { if (w.work > 0 && w.work < SALVAGE.workS) w.work = 0; continue; }
      if (!g.fortune?.has?.(SALVAGE.needs)) {
        if (!w.told) { w.told = true; g.events.emit('notify', { text: `Your men peer down at the wreck, but without a ${SPECIALISTS[SALVAGE.needs].name.toLowerCase()} nobody knows where to cut into her hold.`, kind: 'bad' }); }
        continue;
      }
      if (Math.abs(p.speed) > SALVAGE.stopSpeed) {
        if (!w.told) { w.told = true; g.events.emit('notify', { text: 'Over the wreck: shorten sail and heave to, so the carpenter’s men can go down.', kind: 'info' }); }
        continue;
      }
      if (w.work === 0) g.events.emit('notify', { text: 'The carpenter’s men go down on lines with saws and crowbars…', kind: 'info' });
      w.work += dt;
      if (w.work >= SALVAGE.workS) { W.splice(i, 1); this._collect(w); }
    }
  }

  _collect(w) {
    const g = this.game, s = g.state, p = g.player;
    let room = Math.max(0, holdCapacity(g) - holdUsed(g));
    const got = {};
    for (const [good, q] of Object.entries(w.goods)) {
      const b = GOODS[good]?.bulk || 1, n = Math.max(0, Math.min(q, Math.floor(room / b)));
      if (n > 0) { s.cargo ||= {}; s.cargo[good] = (s.cargo[good] || 0) + n; room -= n * b; got[good] = n; }
    }
    const food = Math.max(0, Math.min(w.food, Math.floor(room)));
    if (food) s.food = (s.food || 0) + food;
    s.gold = (s.gold || 0) + w.gold;
    s.plunder = (s.plunder || 0) + Math.round(w.gold * 0.5);
    s.salvaged = (s.salvaged || 0) + 1;
    const parts = [`${fmtInt(w.gold)} gold`, ...Object.entries(got).map(([k, n]) => lot(k, n)), food ? `${food} barrel${food > 1 ? 's' : ''} of provisions` : ''].filter(Boolean);
    const text = `Salvage from the wreck of the ${w.name}: ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
    const ev = { name: w.name, gold: w.gold, goods: got, food, title: 'Salvage from a wreck', sub: `The ${w.name}` };
    g.events.emit('salvage:done', ev);
    g.events.emit('notify', { text, kind: 'good', topic: 'gold', echo: 'salvage:done' });
    return ev;
  }
}
