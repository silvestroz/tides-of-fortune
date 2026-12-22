// Celebrations: the one component that marks the player's successes and misfortunes on screen, with a sound.
// Four levels:
//   'small'   a painted medallion pops in the top band (at sea) or under the tabs over the 3D stage (in port), with a
//             short caption; a glint (sfx 'cel:small').
//   'medium'  a parchment ribbon in the top band (topBand.js: top centre under the goal line, the prompt rail stepping
//             under it; never over the ships nor any HUD element; one-line title, caption on two lines at most), coins flying from
//             it into the gold counter; the short fanfare (music stinger 'victory') and coins (sfx 'cel:coins').
//   'large'   the same ribbon, taller and gilded, with a wax seal stamped on its left end; the full fanfare (stinger
//             'fanfare') and the seal's thud (sfx 'cel:seal').
//   'dark'    misfortunes: a black iron roundel (door, bell, crossed blades…) with the 'defeat' stinger and a sound of
//             its own ('cel:door' prison, 'cel:knell' shipwreck / marooning, 'cel:mutiny'). When the misfortune opens
//             a sheet (captivity, shipwreck) the roundel slams down just above the sheet (beside its top left corner
//             when there is no room), never over its text; otherwise it rides on a dark ribbon at the top centre.
// Public API (game.hud.celebrations, also game.hud.celebrate):
//   celebrate(level, { eyebrow, title, sub, icon, gold, tone, tier, sound, sheet }) → true if queued
//     icon: a key of TOAST_ICONS ('gold', 'treasure', 'rank', 'lord'…), of EMBLEMS ('door', 'bell', 'blades', 'wreck',
//           'palm', 'crown', 'swords', 'laurel', 'net', 'spyglass') or raw '<svg…>' markup; gold: a number (“+1,200 gold”,
//           coins) or true (coins only); tone 'good' | 'bad'; tier 'bronze' | 'silver' | 'gold' colours a large seal;
//           sound: the audio cue ('small', 'medium', 'large', 'prison', 'shipwreck', 'marooned', 'mutiny'; default by
//           level); sheet: a dark signature stamped on the open captivity / shipwreck sheet.
//   discovery({ title, sub, icon })            small: something sighted or found at sea
//   fishedUp({ title, sub, icon, gold })       small: an object hauled up from the sea
//   badge({ tier, name, line, icon })          large: an achievement badge (tier bronze|silver|gold), `line` = the title
//                                              it unlocks (optional)
//   covers(tag) · take(tag, text)              echo protocol (below) · advance(secs) (tests) · on · log · current · queue
// Emits 'celebration:show' { level, title, sound } when one appears.
// Wired events (one table, EVENT_LEVELS in the code): 'boarding:end' captured / sunk → medium, released → small;
//   'career:mission' done, 'career:promote', 'lord:defeated' and 'treasure:dug' are handed to the reward panel
//   (src/ui/rewards.js, game.rewards) when it is on: their ribbons are dropped, and so are the badges, map pieces and
//   Top 10 strongbox told in the same panel (rewards.absorbs(tag)); the queue waits while a panel is due or open.
//   Without the panel (?shot= scenes): 'career:mission' done → medium; 'treasure:dug' → medium; 'treasure:piece' → small; 'career:promote' → large;
//   'lord:defeated' → large; 'discovery:found' / 'encounter:resolved' (the lookout's finds) → small;
//   'career:mutiny' lost or given in → dark; 'player:downfall' (boarding.js, captivity and
//   shipwreck sheets) → dark; 'trade' → small when a sale is profitable (SALE).
// Echo protocol (no news twice): a 'notify' that reports one of these events carries `echo: '<event name>'`. While
// celebrations are on, covers(tag) is true and the toasts (journal only), the port and village slips skip it; the
// celebration takes its text (take) as its caption when it has none of its own. The journal (J) keeps every message.
// Queue: events of the same moment are told in story order (misfortune, success, honours, small finds), one at a time;
// at sea every celebration lives in the top band (topBand.js), whose one queue it shares with the toast banner: the
// oldest item goes first (headT), the band free and its gap passed (band.mayShow).
// Suspended (time stopped, element hidden) behind the journal, Ledger, hold, chart, menus, mutiny sheet, duel, boarding,
// land battle and infiltration; off in ?shot= scenes unless ?celebrate=1. Nothing runs while the queue is empty.
// DOM/CSS only (src/ui/celebrations.css, linked by index.html: no CSS import here, this module sits in career.js's node
// import chain), transform / opacity animations; layout is read once per celebration (anchors, coin targets).
import { arrival } from './topBand.js';
import { TOAST_ICONS } from './toasts.js';
import { fmtInt } from '../core/i18n.js';
import { reducedMotion } from '../core/motion.js';
import { GOODS } from '../data/world.js';

// on-screen times in seconds: entry, hold (plus reading time for the caption, capped), exit; gap between two
export const CEL_TIMING = {
  small: { hold: 2.2, perChar: 0.02, maxHold: 3.4 },
  medium: { hold: 1.5, perChar: 0.03, maxHold: 3.4 },
  large: { hold: 2.6, perChar: 0.03, maxHold: 4.2 },
  dark: { hold: 2.2, perChar: 0.03, maxHold: 4.0 },
  inS: 0.55, outS: 0.5, gap: 0.35, maxQueue: 6,
};
// profitable sale: the sales of one good less than `settle` s apart are added up; celebrated when the profit over what
// the goods cost is at least `minProfit` gold AND `minMargin` of that cost (goods taken as plunder have no cost: they
// never count). The share-out's forced sale ('career:divide') never counts.
export const SALE = { minProfit: 1000, minMargin: 0.25, settle: 1.5 };

// order of the events of one moment: the misfortune first, then the deed, its honours, the small finds
const STORY = { dark: 0, medium: 1, large: 2, small: 3 };
const LEVELS = new Set(['small', 'medium', 'large', 'dark']);
const ECHOED = new Set(['boarding:end', 'career:mission', 'career:promote', 'lord:defeated', 'treasure:dug', 'treasure:piece', 'career:mutiny', 'discovery:found', 'encounter:resolved', 'salvage:done', 'creature:slain']);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);

// Original inked emblems (32 × 32, currentColor): the dark roundels and the embossed seals
const P = d => `<path d="${d}"/>`;
export const EMBLEMS = {
  door: `<path d="M8 29 V12 A8 8 0 0 1 24 12 V29 Z" fill="currentColor" fill-opacity=".18"/>${P('M8 29 V12 A8 8 0 0 1 24 12 V29 Z M5 29 H27 M8 16 H24 M8 23 H24')}${P('M13 9 V14 M16 8 V14 M19 9 V14 M12.5 11.5 H19.5')}<circle cx="21" cy="20" r="1.1" fill="currentColor"/>`,
  bell: `${P('M16 4 V6.5 M10 22 C10 14 11 8.5 16 8.5 C21 8.5 22 14 22 22 Z')}<path d="M10 22 C10 14 11 8.5 16 8.5 C21 8.5 22 14 22 22 Z" fill="currentColor" fill-opacity=".2"/>${P('M7.5 22.5 H24.5 M16 22.5 V25.5')}<circle cx="16" cy="26.6" r="1.4" fill="currentColor"/>${P('M5 13 Q3.5 16 5 19 M27 13 Q28.5 16 27 19')}`,
  blades: P('M6 6 L22 24 M26 6 L10 24 M20 25.5 L24 21.5 M12 25.5 L8 21.5 M22 24 L26 28 M10 24 L6 28 M6 6 L5 9.5 M26 6 L27 9.5'),
  wreck: `${P('M5 19 L22 15 L25 20 Q15 24 7 22 Z M13 17 L17 4 M17 4 L23 9 L15 11 M3 26 Q7 23.5 11 26 T19 26 T27 26 T31 25')}<path d="M5 19 L22 15 L25 20 Q15 24 7 22 Z" fill="currentColor" fill-opacity=".2"/>`,
  palm: P('M4 27 Q16 21 28 27 M17 24 Q17 15 15 9 M15 9 Q9 7 5 11 M15 9 Q11 4 7 4.5 M15 9 Q19 4 25 5.5 M15 9 Q22 8 26 13 M15 9 Q14 13 11 16'),
  crown: `<path d="M6 23 L4.5 11 L11 16.5 L16 7 L21 16.5 L27.5 11 L26 23 Z" fill="currentColor" fill-opacity=".22"/>${P('M6 23 L4.5 11 L11 16.5 L16 7 L21 16.5 L27.5 11 L26 23 Z M6 26.5 H26')}<circle cx="16" cy="6" r="1.4" fill="currentColor"/><circle cx="4.5" cy="10" r="1.2" fill="currentColor"/><circle cx="27.5" cy="10" r="1.2" fill="currentColor"/>`,
  swords: P('M7 25 L23 6 L25.5 5 L24.6 7.6 L9 26.5 M5.5 23 L10.5 27 M25 25 L9 6 L6.5 5 L7.4 7.6 L23 26.5 M26.5 23 L21.5 27'),
  laurel: `${P('M16 27 Q7 24 6 13 M16 27 Q25 24 26 13 M7.5 20 L4.5 18.5 M7 16 L4 15 M9.5 23.5 L7 23 M24.5 20 L27.5 18.5 M25 16 L28 15 M22.5 23.5 L25 23')}<path d="M16 7 L18 12.5 L23.5 12.6 L19.1 16 L20.7 21.5 L16 18.3 L11.3 21.5 L12.9 16 L8.5 12.6 L14 12.5 Z" fill="currentColor" fill-opacity=".3" stroke="currentColor"/>`,
  net: P('M4 6 Q16 12 28 6 M4 6 L8 26 Q16 29 24 26 L28 6 M9 8.5 L13 27.5 M16 9.5 V28.3 M23 8.5 L19 27.5 M5.5 13 Q16 18 26.5 13 M6.8 19.5 Q16 24 25.2 19.5'),
  spyglass: P('M4 22 L22 8 L26 13 L8 27 Z M10 17.5 L14 22.5 M16 13 L20 18 M24.5 6.5 L28.5 11.5 M3 21 L7.5 28'),
};
const svg = inner => `<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
function iconHtml(icon, fallback = 'good') {
  if (typeof icon === 'string' && icon.trim().startsWith('<svg')) return icon;
  if (EMBLEMS[icon]) return svg(EMBLEMS[icon]);
  return TOAST_ICONS[icon] || TOAST_ICONS[fallback] || '';
}
// gold coin of the flying shower (inline, so that nothing is fetched)
const COIN = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="#d9b04a" stroke="#5a3a08" stroke-width="1.4"/><circle cx="10" cy="10" r="5.6" fill="none" stroke="#8a6214" stroke-width="1"/><path d="M6.4 7 Q10 4.6 13.6 7" stroke="#fbe7a6" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>';

const DARK = {
  prison: { title: 'Taken prisoner', icon: 'door', sound: 'prison' },
  marooned: { title: 'Marooned', icon: 'palm', sound: 'marooned' },
  shipwreck: { title: 'Shipwrecked', icon: 'wreck', sound: 'shipwreck' },
};

export class Celebrations {
  constructor(game, hudEl) {
    this.game = game; this.hudEl = hudEl;
    const sp = game.params;
    this.allowed = !sp?.get?.('shot') || sp.get('celebrate') === '1';
    this.queue = []; this.pending = []; this.current = null; this.log = [];
    this._echo = {}; this._sales = {}; this._gap = 0; this._last = 0;
    if (typeof document !== 'undefined') {
      const el = this.el = document.createElement('div');
      el.className = 'cel-layer'; el.setAttribute('aria-live', 'polite');
      (game.uiRoot || document.body).appendChild(el);
    }
    const ev = game.events;
    // ---- the events celebrated (EVENT_LEVELS) ----
    ev.on('boarding:end', ({ result, enemy, spoils } = {}) => {
      if (result !== 'captured' && result !== 'sunk' && result !== 'released') return;
      const gold = spoils?.gold || 0;
      if (result === 'released') return this._from('boarding:end', 'small', { title: 'Plunder taken', icon: 'gold', gold });
      this._from('boarding:end', 'medium', { eyebrow: result === 'captured' ? 'A prize' : 'Put to the torch', title: result === 'captured' ? 'Prize taken!' : 'Her plunder is ours', icon: result === 'captured' ? 'combat' : 'gold', gold });
    });
    ev.on('career:mission', ({ mission: m, status } = {}) => {
      if (status === 'done') this._from('career:mission', 'medium', { eyebrow: 'Mission accomplished', title: m?.title || 'Mission accomplished', icon: 'diplomacy', gold: m?.reward || 0, useEcho: false });
    });
    ev.on('treasure:dug', ({ gold } = {}) => this._from('treasure:dug', 'medium', { eyebrow: 'Treasure', title: 'The chest is ours!', icon: 'treasure', gold: gold || 0, trimHead: true }));
    ev.on('treasure:piece', ({ pieces } = {}) => this._from('treasure:piece', 'small', pieces >= 4
      ? { title: 'The treasure map is whole', icon: 'treasure' }
      : { title: 'A piece of a treasure map', sub: `${pieces} of 4`, icon: 'treasure' }));
    // the lookout's finds (src/game/discoveries.js): a place charted, a thing adrift hauled aboard
    ev.on('discovery:found', ({ title, sub, icon } = {}) => this._from('discovery:found', 'small', { title: title || 'A discovery', sub: sub || '', icon: icon || 'spyglass', sound: 'small', useEcho: false }));
    ev.on('encounter:resolved', ({ title, sub, icon, gold, celebrate } = {}) => {
      if (celebrate !== false) this._from('encounter:resolved', 'small', { title: title || 'Hauled up from the sea', sub: sub || '', icon: icon || 'net', gold: gold || 0, sound: 'small', useEcho: false });
    });
    ev.on('salvage:done', ({ title, sub, gold } = {}) => this._from('salvage:done', 'small', { title: title || 'Salvage from a wreck', sub: sub || '', icon: 'wreck', gold: gold || 0, sound: 'small', useEcho: false }));
    ev.on('creature:slain', ({ title, sub, gold } = {}) => this._from('creature:slain', 'medium', { eyebrow: 'Monster of the deep', title: title || 'A creature slain', sub: sub || '', icon: 'combat', gold: gold || 0 }));
    ev.on('career:promote', ({ title, acres } = {}) => this._from('career:promote', 'large', { eyebrow: 'Promoted to the rank of', title: title || 'a new rank', icon: 'crown', sub: acres ? `With a grant of ${fmtInt(acres)} acres` : '', useEcho: false }));
    ev.on('lord:defeated', ({ id } = {}) => {
      const l = game.lords?.def?.(id);
      this._from('lord:defeated', 'large', { eyebrow: l ? `Top 10 captain defeated · ${l.nick}` : 'Top 10 captain defeated', title: l?.name || 'A famous pirate', icon: 'swords', gold: true, trimHead: true });
    });
    ev.on('career:mutiny', ({ choice, won, first } = {}) => {
      // told on the mutiny screen's level-4 outcome sheet (src/game/mutiny.js): the roundel is stamped on it, no ribbon
      if (game.career?.mutinyUI?.telling) { if (!(choice === 'duel' && won)) this._from('career:mutiny', 'dark', { title: 'Mutiny', icon: 'blades', sound: 'mutiny', tone: 'bad', sheet: true }); return; }
      if (choice === 'duel' && won) {
        if (first) this._from('career:mutiny', 'medium', { eyebrow: 'Mutiny put down', title: 'The deck is yours again', icon: 'blades' });
        return;
      }
      this._from('career:mutiny', 'dark', { title: 'Mutiny', icon: 'blades', sound: 'mutiny', tone: 'bad', trimHead: true });
    });
    ev.on('player:downfall', ({ kind } = {}) => {
      const d = DARK[kind]; if (!d) return;
      this._from(null, 'dark', { ...d, tone: 'bad', sheet: true });
    });
    // profitable sales (SALE): added up per good, judged once the selling stops
    ev.on('trade', d => {
      if (!this.on || d?.side !== 'sell' || !d.good || !(d.qty > 0)) return;
      const s = this._sales[d.good] ||= { good: d.good, qty: 0, got: 0, profit: 0 };
      s.qty += d.qty; s.got += d.qty * (d.price || 0); s.profit += d.profit || 0; s.t = now();
    });
    ev.on('career:divide', () => { this._sales = {}; });
  }

  // ---------------- public API ----------------
  get on() { return this.allowed && !!this.el; }
  // true if the celebration of `tag` replaces the messages that echo it (toasts, port and village slips)
  covers(tag) { return this.on && ECHOED.has(tag); }
  // a message echoing `tag` (its text becomes the caption of that celebration when it has none of its own)
  take(tag, text) { if (tag) this._echo[tag] = { text: String(text || ''), t: now() }; }

  celebrate(level, opts = {}) {
    if (!this.on || !LEVELS.has(level)) return false;
    this.pending.push({ level, ...opts, _t: arrival() });
    return true;
  }
  discovery({ title = 'A discovery', sub = '', icon = 'spyglass' } = {}) { return this.celebrate('small', { title, sub, icon, sound: 'small' }); }
  fishedUp({ title = 'Hauled up from the sea', sub = '', icon = 'net', gold = 0 } = {}) { return this.celebrate('small', { title, sub, icon, gold, sound: 'small' }); }
  badge({ tier = 'bronze', name = 'A badge', line = '', icon = 'laurel' } = {}) {
    const t = ['bronze', 'silver', 'gold'].includes(tier) ? tier : 'bronze';
    return this.celebrate('large', { tag: 'badge', eyebrow: `${t[0].toUpperCase() + t.slice(1)} badge unlocked`, title: name, sub: line ? `New title: ${line}` : '', icon, tier: t });
  }
  // the band's queue (topBand.js): arrival time of the oldest celebration due in the top band now (at sea, not
  // blocked, not told by the reward panel), null when none
  get headT() {
    if (!this.on || this._ctx() !== 'sea' || this._blocked({})) return null;
    let t = null;
    for (const c of this.pending) if (!c.sheet && !this.game.rewards?.absorbs?.(c.tag) && (t == null || c._t < t)) t = c._t;
    for (const c of this.queue) if (!c.sheet && (t == null || c._t < t)) t = c._t;
    return t;
  }
  // tests: advance the clock by `secs` seconds
  advance(secs) { this._tick(Math.max(0, secs)); }

  update() {
    const t = now(), real = Math.min(0.1, Math.max(0, (t - (this._last || t)) / 1000));
    this._last = t;
    if (!this.current && !this.queue.length && !this.pending.length && !this._hasSales()) return;   // idle: nothing to do
    this._tick(real);
  }

  // ---------------- internals ----------------
  _from(tag, level, spec) { if (this.on) this.pending.push({ level, tag, ...spec, _t: arrival() }); }
  _hasSales() { for (const k in this._sales) return true; return false; }

  _blocked(item) {
    const g = this.game, h = g.hud;
    if (g.rewards?.busy) return true;   // the reward panel is due or open (src/ui/rewards.js)
    if (item?.sheet && g.career?.mutinyUI?.result) return !this._sheetEl();   // the mutiny's outcome sheet
    if (!g.player || h?.menu?.isOpen || h?.toasts?.journal?.isOpen || g.registry?.isOpen || g.hold?.isOpen || g.worldMap?.isOpen
      || g.duel?.active || g.landBattle?.active || g.sneak?.active || g.career?.mutinyUI?.isOpen || g.retirement?.isRetired) return true;
    if (item?.sheet) return !this._sheetEl();   // stamped on the captivity / shipwreck sheet while it is open
    if (g.boarding?.active) return true;
    if (h?.band?.alertOn && this._ctx() === 'sea') return true;   // the shoal alert has the top band
    if (g.ports?.isOpen || g.villages?.isOpen) return false;
    return g.mode !== 'sail' || h?.visible === false;
  }
  _sheetEl() {
    const s = this.game.boarding?.screen, m = this.game.career?.mutinyUI;
    if (m?.result && m.el?.classList.contains('on')) return m.el.querySelector('.rw-frame');
    return s?.classList.contains('on') ? s.querySelector('.board-sheet') : null;
  }
  _ctx() { const g = this.game; return g.ports?.isOpen ? 'port' : g.villages?.isOpen ? 'village' : 'sea'; }

  _tick(real) {
    this._judgeSales();
    // the pending events of one moment get their echoed captions, then join the queue in story order
    if (this.pending.length) {
      // several echoes of one event at once (map pieces from one prize…): only the last one is told
      const rw = this.game.rewards, all = this.pending.splice(0).filter(p => !rw?.absorbs?.(p.tag)), batch = all.filter((p, i) => p.tag !== 'treasure:piece' || !all.slice(i + 1).some(o => o.tag === p.tag)).map(p => this._resolve(p));
      batch.sort((a, b) => STORY[a.level] - STORY[b.level]);
      this.queue.push(...batch);
      while (this.queue.length > CEL_TIMING.maxQueue) {
        const i = this.queue.findIndex(q => q.level === 'small');
        this.queue.splice(i >= 0 ? i : 0, 1);
      }
    }
    const t0 = now();
    for (const k in this._echo) if (t0 - this._echo[k].t > 1000) delete this._echo[k];   // an echo whose event was not celebrated
    const c = this.current;
    if (c) {
      const held = this._blocked(c);
      c.el.classList.toggle('held', held);
      if (held) return;
      c.age += real;
      if (!c.out && c.age >= c.life - CEL_TIMING.outS) { c.out = true; c.el.classList.add('out'); }
      if (c.age >= c.life) this._end();
      return;
    }
    this._gap -= real;
    if (this._gap > 0 || !this.queue.length) return;
    const next = this.queue[0];
    if (this.game.rewards?.absorbs?.(next.tag)) { this.queue.shift(); return; }   // told by the reward panel after all
    if (this._blocked(next)) return;
    const band = this.game.hud?.band;
    if (!next.sheet && this._ctx() === 'sea' && band && !band.mayShow('cel')) return;   // the band's one queue
    this._show(this.queue.shift());
  }

  // text of the item: its own caption, else the echoed message (its first sentence dropped if it only repeats the title)
  _resolve(p) {
    const e = p.tag && this._echo[p.tag];
    if (e) delete this._echo[p.tag];
    let sub = p.sub;
    if (e && p.useEcho !== false && (sub == null || sub === '')) {
      sub = e.text;
      if (p.trimHead) sub = sub.replace(/^.{3,90}?! /, '');
    }
    if (p.gold > 1 && !(sub || '').includes(fmtInt(p.gold))) sub = [sub, `+${fmtInt(p.gold)} gold`].filter(Boolean).join(' · ');
    const T = CEL_TIMING[p.level], len = `${p.title || ''} ${sub || ''}`.length;
    const life = CEL_TIMING.inS + Math.min(T.maxHold, T.hold + len * T.perChar) + CEL_TIMING.outS;
    return { ...p, sub: sub || '', life, age: 0, out: false, sound: p.sound || (p.level === 'dark' ? 'shipwreck' : p.level) };
  }

  _judgeSales() {
    const t = now();
    for (const k in this._sales) {
      const s = this._sales[k];
      if (t - s.t < SALE.settle * 1000) continue;
      delete this._sales[k];
      const cost = s.got - s.profit;
      if (cost <= 0 || s.profit < SALE.minProfit || s.profit < cost * SALE.minMargin) continue;
      const name = this._goodName(k);
      this.pending.push({ level: 'small', title: 'A fine profit', sub: `${fmtInt(s.qty)} ${name} sold · +${fmtInt(Math.round(s.profit))} gold over cost`, icon: 'gold', _t: t });
    }
  }
  _goodName(k) { return (GOODS[k]?.name || k).toLowerCase(); }

  _show(c) {
    const ctx = this._ctx(), el = document.createElement('div');
    const tone = c.tone || (c.level === 'dark' ? 'bad' : 'good');
    c.ctx = ctx;
    el.className = `cel cel-${c.level} at-${c.sheet ? 'sheet' : ctx} tone-${tone}${c.tier ? ' tier-' + c.tier : ''}`;
    const ico = iconHtml(c.icon, c.level === 'dark' ? 'bad' : 'good');
    const txt = `${c.eyebrow ? `<div class="cel-eyebrow">${esc(c.eyebrow)}</div>` : ''}<div class="cel-title">${esc(c.title)}</div>${c.sub ? `<div class="cel-sub">${esc(c.sub)}</div>` : ''}`;
    if (c.level === 'small') el.innerHTML = `<span class="cel-medal">${ico}</span><span class="cel-cap tof-parch">${txt}</span>`;
    else if (c.level === 'dark' && c.sheet) el.innerHTML = `<span class="cel-roundel">${ico}</span>`;
    else el.innerHTML = `<div class="cel-ribbon${c.level === 'dark' ? '' : ' tof-parch'}"><i class="cel-orn l"></i>`
      + (c.level === 'large' ? `<span class="cel-seal"><span class="cel-emboss">${ico}</span></span>` : c.level === 'dark' ? `<span class="cel-roundel">${ico}</span>` : `<span class="cel-ico">${ico}</span>`)
      + `<div class="cel-txt">${txt}</div><i class="cel-orn r"></i></div>`;
    el.style.setProperty('--life', `${c.life}s`);
    this.el.appendChild(el);
    c.el = el; this.current = c;
    this._place(c);
    // at sea every level-3 celebration is the top band's occupant: the prompt rail steps under it (topBand.js)
    if (ctx === 'sea') this.game.hud?.band?.claim('cel', el);
    if (c.gold && c.level !== 'small' && c.level !== 'dark') this._coins(c);
    this.game.audio?.celebrate?.(c.sound, { gold: !!c.gold });
    this.log.push({ level: c.level, title: c.title, sub: c.sub, sound: c.sound, ctx: c.sheet ? 'sheet' : ctx, tag: c.tag || null, t: now() });
    if (this.log.length > 40) this.log.shift();
    this.game.events?.emit?.('celebration:show', { level: c.level, title: c.title, sound: c.sound });
  }

  // position: CSS (at sea: the top band, --band-top, the prompt rail stepping under it; in port: over the 3D stage),
  // except on a sheet: just above it, else beside its top left corner (never over its text)
  _place(c) {
    const el = c.el;
    if (!c.sheet) return;
    const r = this._sheetEl()?.getBoundingClientRect(), em = parseFloat(getComputedStyle(el).fontSize) || 13, size = 7.2 * em;
    if (!r) return;
    if (this._sheetEl()?.classList.contains('rw-frame')) {   // level-4 sheet on the right: beside it, under the screen's top edge
      el.style.left = `${r.left}px`; el.style.top = `${Math.max(r.top, 0.8 * em) + 0.6 * em}px`; el.classList.add('beside'); return;
    }
    if (r.top >= size) { el.style.left = `${r.left + r.width / 2}px`; el.style.top = `${r.top}px`; el.classList.add('above'); }
    else { el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.classList.add('beside'); }
  }

  // coins from the ribbon into the gold counter (the resource band at sea, the purse in port)
  _coins(c) {
    const g = this.game;
    const dst = c.ctx === 'port' ? g.ports?.screen?.el?.querySelector('.pg') : c.ctx === 'sea' ? this.hudEl?.querySelector('.res-band .res.gold i') : null;
    const src = c.el.querySelector('.cel-ico, .cel-seal');
    const rs = src?.getBoundingClientRect(), rd = dst?.getBoundingClientRect();
    if (!rs || !rd || !rd.width || !src.animate || reducedMotion()) return;   // reduced motion: no flying coins
    const n = Math.max(6, Math.min(14, typeof c.gold === 'number' ? Math.round(c.gold / 250) : 10));
    const box = document.createElement('div'); box.className = 'cel-coins'; this.el.appendChild(box);
    const x0 = rs.left + rs.width / 2, y0 = rs.top + rs.height / 2, x1 = rd.left + rd.width / 2, y1 = rd.top + rd.height / 2;
    let left = n;
    for (let i = 0; i < n; i++) {
      const k = document.createElement('i'); k.className = 'cel-coin'; k.innerHTML = COIN; box.appendChild(k);
      const sx = x0 + (i - n / 2) * 6, sy = y0 + (i % 3) * 4, mx = (sx + x1) / 2 + (i % 2 ? 30 : -20), my = Math.min(sy, y1) - 40 - (i % 4) * 12;
      const a = k.animate([
        { transform: `translate(${sx}px, ${sy}px) scale(0.3) rotate(0deg)`, opacity: 0 },
        { transform: `translate(${sx}px, ${sy - 14}px) scale(1) rotate(${i * 40}deg)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${mx}px, ${my}px) scale(0.9) rotate(${i * 80 + 180}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${x1}px, ${y1}px) scale(0.45) rotate(${i * 80 + 360}deg)`, opacity: 0.9 },
      ], { duration: 1050, delay: 450 + i * 70, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' });
      a.onfinish = () => {
        k.remove();
        if (--left === 0) { box.remove(); dst.closest('.res')?.classList.remove('pulse'); void dst.offsetWidth; dst.closest('.res')?.classList.add('pulse'); }
      };
    }
  }

  _end() {
    const c = this.current; if (!c) return;
    c.el.remove(); this.current = null; this._gap = CEL_TIMING.gap;
    this.game.hud?.band?.release('cel');
  }
}
