// Rewards: the side panel that hands the player what a deed earned (src/ui/rewardPanel.js, loaded at the first one).
// This module is the small collector that runs from the start: it listens to the real events, takes a snapshot of
// the figures at the moment they happen (state moves on afterwards) and groups the events of one moment into one
// panel. Nothing here touches the DOM; the panel's code and CSS are fetched with import() when the first panel is due.
// Triggers (open a batch): 'career:mission' done, 'career:promote', 'lord:defeated', 'treasure:dug'.
// Joined (only when a batch is open, or less than JOIN_MS before a trigger): 'badge:earned', 'fortune:hire',
//   'fortune:item', 'treasure:piece', 'boarding:end' (a Top 10 captain's strongbox), 'lords:rank'.
// A batch is shown once no event has joined it for JOIN_MS and nothing holds the screen (boarding, duel, menus,
// journal, Ledger, chart…: the same rules as the celebrations). The celebrations of the joined events are dropped
// (Celebrations asks absorbs(tag)); the celebrations wait while a panel is due or open (busy).
// Size (chosen in rewardPanel.js): 'short' an ordinary mission; 'normal' with a promotion, a badge, a revealed
// treasure or loot found; 'grand' a Top 10 captain defeated, a treasure dug up, or a named captain's head (quarry).
// API (game.rewards): busy · absorbs(tag) · update() (hud.update) · panel (once loaded) · log (tests) · flush() (tests:
// show the batch now, ignoring JOIN_MS) · load() → Promise of the panel module.
import { getReputation } from '../combat/factions.js';
import { RANKS } from '../game/career.js';
import { playerFame, playerRank } from '../game/lordsBoard.js';

export const JOIN_MS = 1000;
const TRIGGERS = new Set(['mission', 'promote', 'lord', 'treasure']);
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
// a celebration tag → the batch item that tells it instead
const ABSORB = { 'career:mission': 'mission', 'career:promote': 'promote', 'lord:defeated': 'lord', 'treasure:dug': 'treasure', 'treasure:piece': 'piece', badge: 'badge', 'boarding:end': 'strongbox' };

// renown before a deed: the same sum without it (lordsBoard.playerFame is a pure function of the state)
function fameWithout(st, patch) { try { return playerFame({ ...st, ...patch }); } catch { return null; } }

export class Rewards {
  constructor(game) {
    this.game = game;
    const sp = game.params;
    this.allowed = typeof document !== 'undefined' && (!sp?.get?.('shot') || sp.get('celebrate') === '1');
    this.batch = null; this.recent = []; this.shown = null; this.panel = null; this.log = []; this._code = null; this._rep = {};
    const ev = game.events, st = () => game.state;
    ev.on('reputation:change', ({ faction, value, delta } = {}) => { this._rep[faction] = { value, delta, t: now() }; });
    ev.on('career:mission', ({ mission: m, status } = {}) => {
      if (status !== 'done' || !m) return;
      const s = st(), n = m.nation, r = game.career?.rankOf?.(n), rc = this._rep[n];
      const after = getReputation(game, n), before = rc && now() - rc.t < 50 ? Math.max(-100, Math.min(100, rc.value - rc.delta)) : after;
      this._add('mission', {
        m: { ...m, pay: m.pay ? { ...m.pay } : null }, today: game.career?._dateNum?.(s.date) ?? 0,
        rep: { nation: n, before, after }, merit: { gain: m.merit ?? (m.kind === 'hunt' ? 3 : 2), now: r?.merit ?? 0, need: r?.need ?? null, next: r?.next || null, title: r?.title || '' },
        jewel: s.items?.jewel || 0,
        fame: { after: fameWithout(s, {}), before: fameWithout(s, { missions: (s.missions || []).map(x => (x === m || x.id === m.id ? { ...x, status: 'active' } : x)) }) },
      });
    });
    ev.on('career:promote', ({ nation, title, acres } = {}) => {
      const s = st(), idx = s.rank?.[nation] || 0, land = acres ? (s.lands || []).at(-1) : null;
      const r = game.career?.rankOf?.(nation);
      this._add('promote', { nation, from: RANKS[idx - 1] || '', to: title, acres: acres || 0, near: land?.portName || '', after: r ? { need: r.need, next: r.next } : null });
    });
    ev.on('lord:defeated', ({ id, how } = {}) => {
      const s = st(), l = game.lords?.def?.(id), e = s.lords?.[id];
      if (!l || !e) return;
      const after = fameWithout(s, {}), before = fameWithout(s, { lords: { ...s.lords, [id]: { ...e, defeated: false } } });
      this._add('lord', { id, name: l.name, nick: l.nick, fem: !!l.fem, ship: l.ship, type: l.type, how, rankAt: e.rankAt, fameAt: e.fameAt, bounty: e.bounty || 0,
        fame: { before, after }, place: { from: null, to: playerRank(s) } });
    });
    ev.on('lords:rank', ({ from, to } = {}) => { const it = this.batch?.items.find(i => i.kind === 'lord'); if (it) it.data.place = { from, to }; });
    ev.on('boarding:end', ({ result, enemy, spoils } = {}) => {
      if (!enemy?.lordId || (result !== 'captured' && result !== 'sunk' && result !== 'released')) return;
      this._add('strongbox', { id: enemy.lordId, gold: spoils?.gold || 0, result });
    });
    ev.on('treasure:dug', ({ gold, cove } = {}) => {
      const s = st(), c = (game.islands?.coves || []).find(k => k.id === cove), isl = c && game.islands?.getIsland?.(c.islandId);
      const found = s.treasure?.found || 0;
      this._add('treasure', { gold: gold || 0, island: isl?.name || '', fame: { after: fameWithout(s, {}), before: fameWithout(s, { treasure: { ...s.treasure, found: Math.max(0, found - 1) } }) }, place: playerRank(s) });
    });
    ev.on('badge:earned', ({ id, tier, title, mock } = {}) => this._add('badge', { id, tier, title: title || '', mock: !!mock }));
    ev.on('fortune:hire', ({ id } = {}) => this._add('hire', { id }));
    ev.on('fortune:item', ({ cat, lvl } = {}) => this._add('item', { cat, lvl }));
    ev.on('treasure:piece', ({ pieces } = {}) => {
      const site = pieces >= 4 ? game.fortune?.treasureSite?.() : null, isl = site && game.islands?.getIsland?.(site.islandId);
      this._add('piece', { pieces, island: isl?.name || '' });
    });
  }

  get on() { return this.allowed; }
  // a panel is due or open: the celebrations wait
  get busy() { return this.on && (!!this.batch || !!this.panel?.isOpen); }
  // the celebration of `tag` is told by the panel (due, open, or shown less than JOIN_MS ago)
  absorbs(tag) {
    if (!this.on) return false;
    const k = ABSORB[tag]; if (!k) return false;
    if (TRIGGERS.has(k)) return true;   // always a panel now (missions, promotions, Top 10 captains, treasures)
    const has = b => b && b.items.some(i => i.kind === k);
    return has(this.batch) || (!!this.shown && now() - this.shown.t < JOIN_MS && has(this.shown));
  }
  load() {
    return this._code ||= import('./rewardPanel.js').then(m => { this.panel ||= new m.RewardPanel(this.game); return m; }).catch(e => { this._code = null; throw e; });
  }
  update() {
    const b = this.batch;
    if (!b || this._opening || this.panel?.isOpen) return;
    if (!b.force && now() - b.last < JOIN_MS) return;
    if (this._blocked()) return;
    this._opening = true;
    this.load().then(() => {
      this._opening = false;
      if (this.batch !== b || this.panel.isOpen) return;
      this.batch = null; b.t = now(); this.shown = b;
      this.panel.open(b.items);
      this.log.push({ size: this.panel.size, kinds: b.items.map(i => i.kind), t: b.t });
      if (this.log.length > 20) this.log.shift();
    }, () => { this._opening = false; this.batch = null; });
  }
  flush() { if (this.batch) this.batch.force = true; this.update(); return this._code; }

  _add(kind, data) {
    if (!this.on) return;
    const t = now(), item = { kind, data, t };
    if (!this.batch) {
      this.recent = this.recent.filter(r => t - r.t <= JOIN_MS);
      if (!TRIGGERS.has(kind)) { this.recent.push(item); return; }
      this.batch = { items: this.recent.splice(0), last: t };
      this.load().catch(() => {});   // fetch the panel's code while the moment settles
    }
    this.batch.items.push(item); this.batch.last = t;
  }
  _blocked() {
    const g = this.game, h = g.hud;
    if (!g.player || h?.menu?.isOpen || h?.toasts?.journal?.isOpen || g.registry?.isOpen || g.hold?.isOpen || g.worldMap?.isOpen
      || g.duel?.active || g.landBattle?.active || g.sneak?.active || g.career?.mutinyUI?.isOpen || g.retirement?.isRetired || g.boarding?.active) return true;
    if (g.ports?.isOpen || g.villages?.isOpen) return false;
    return g.mode !== 'sail';
  }
}
