// Reward panel (game.rewards.panel): the side sheet that hands over what a deed earned — a hammered brass frame
// around old paper on the right (~44 % of the screen), a ribbon across its top (red; black for a Top 10 captain), the
// gold engraved large with coins bursting from it and the sum's parts beneath, reputation (the nation's arms) and
// merit (star, X / merit of the next rank) — or renown and the Top 10 place —, a gilded band with a wax seal stamped
// only for a major event (promotion, badge, treasure map made whole), the finds as gold-haloed cards (specialist,
// item, map piece), the gold “Hoist the sails · Enter” button and “Open the ledger (L)”.
// Loaded with import() by src/ui/rewards.js at the first reward (this module and rewardPanel.css cost nothing before).
// Sizes: 'short' (an ordinary mission), 'normal' (promotion, badge, map made whole, loot), 'grand' (Top 10 captain,
// treasure dug up, a named captain's head). The world stays visible and frozen behind (game.frozen, like the other
// sheets); Enter / Escape close, L closes and opens the Ledger. Every figure comes from the batch's snapshots, taken
// when the events happened. prefers-reduced-motion: no slide, burst, stamp nor glow (rewardPanel.css).
import CSS from './rewardPanel.css?inline';   // injected at the first panel (the build merges imported CSS into the start-up sheet)
import { fmtInt, nationName } from '../core/i18n.js';
import { kc } from '../core/keys.js';
import { flagSVG } from './flags.js';
import { SPECIALISTS } from '../data/fortune.js';
import { itemName, itemEffect } from '../game/fortune.js';
import { BADGE_BY_ID } from '../data/badges.js';
import { SHIP_TYPES } from '../data/shipTypes.js';
import { ZONE_TIERS } from '../data/seaZones.js';
import { qtyLabel } from '../data/missions.js';
import { GOODS } from '../data/world.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ord = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmtInt(Math.abs(Math.round(v)))}`;
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
const fmtMul = v => `×${String(Math.round(v * 100) / 100)}`;
const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// ---- inline icons (no image files)
let uid = 0;
const ICON = {
  coin: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="#f1d488" stroke="#6e4f1a" stroke-width="4"/><circle cx="32" cy="32" r="18" fill="none" stroke="#b8862a" stroke-width="3"/><path d="M26 24h12M26 32h12M26 40h12" stroke="#6e4f1a" stroke-width="3"/></svg>',
  star: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l4 8 9 1-6.5 6 1.6 9L16 23l-8.1 4 1.6-9L3 12l9-1z" fill="#f1d488" stroke="#6e4f1a" stroke-width="2" stroke-linejoin="round"/></svg>',
  renown: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 25l3-14 8 7 8-7 3 14z" fill="#f1d488" stroke="#6e4f1a" stroke-width="2" stroke-linejoin="round"/><path d="M5 28h22" stroke="#6e4f1a" stroke-width="2.4" stroke-linecap="round"/></svg>',
  crown: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 23l3-12 7 6 7-6 3 12z" fill="none" stroke="#ffd9c8" stroke-width="2" stroke-linejoin="round"/></svg>',
  laurel: '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="#ffd9c8" stroke-width="1.8" stroke-linecap="round"><path d="M16 27Q7 24 6 13M16 27Q25 24 26 13M7.5 20L4.5 18.5M7 16L4 15M24.5 20L27.5 18.5M25 16L28 15"/><path d="M16 8l2 4.5 5 .4-3.8 3.2 1.2 4.9L16 18.3 11.6 21l1.2-4.9L9 12.9l5-.4z" fill="#ffd9c8" fill-opacity=".3"/></svg>',
  cross: '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="#ffd9c8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7l7 3 8-3 7 3v16l-7-3-8 3-7-3z"/><path d="M15 13l5 5M20 13l-5 5"/></svg>',
  map: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 6l8 3 8-3 8 3v17l-8-3-8 3-8-3z" fill="#ead7a8" stroke="#5a4128" stroke-width="2" stroke-linejoin="round"/><path d="M18 14l4 4M22 14l-4 4" stroke="#8e1b1b" stroke-width="2.5"/></svg>',
  gunner: '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="11" cy="21" r="6" fill="#3a3a3a" stroke="#111" stroke-width="2"/><path d="M14 18l12-10" stroke="#5a3a1a" stroke-width="5" stroke-linecap="round"/></svg>',
  hand: '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="10" r="5" fill="#e8c9a0" stroke="#5a4128" stroke-width="2"/><path d="M6 28c1-7 5-10 10-10s9 3 10 10z" fill="#7a4a2a" stroke="#3a2214" stroke-width="2" stroke-linejoin="round"/></svg>',
  sword: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 25L24 6l2.5-1-.9 2.6L8.8 26.5" fill="#d8d8d0" stroke="#3a3a3a" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 22l5 5" stroke="#8a6214" stroke-width="3" stroke-linecap="round"/></svg>',
  item: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 12h22v14H5z" fill="#8a5a2a" stroke="#3a2214" stroke-width="2"/><path d="M5 12c0-5 4-7 11-7s11 2 11 7" fill="#a86a32" stroke="#3a2214" stroke-width="2"/><path d="M14 16h4v5h-4z" fill="#f1d488" stroke="#6e4f1a" stroke-width="1.5"/></svg>',
};
function shield(nation) {
  const id = `rwsh${++uid}`, d = 'M6 5h20v12c0 6-10 11-10 11S6 23 6 17z';
  const flag = flagSVG(nation, { w: 48, h: 32, wave: false }).replace('<svg class="flag"', '<svg class="flag" x="-8" y="2"');
  return `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><g clip-path="url(#${id})">${flag}</g><path d="${d}" fill="none" stroke="#2a1c10" stroke-width="2"/></svg>`;
}
const specIcon = id => (id === 'gunner' ? ICON.gunner : ICON.hand);
const itemIcon = cat => (cat === 'sword' ? ICON.sword : ICON.item);

// ribbon text of a governor's mission, by kind
const MISSION_RIBBON = { deliver: 'Dispatches Delivered', escort: 'Convoy Brought In', envoy: 'Letter Delivered', hunt: 'Hunt Accomplished',
  transport: 'Cargo Delivered', quarry: 'Bounty Claimed', scout: 'Report Made', rescue: 'Castaways Saved' };

// what the batch says, put in panel form: { size, ribbon, black, title, sub, gold, detail, rows, band, found, note, sound }
export function buildReward(items) {
  const all = k => items.filter(i => i.kind === k).map(i => i.data), one = k => all(k).at(-1);
  const mission = one('mission'), lord = one('lord'), treasure = one('treasure'), promote = one('promote');
  const TIER = { gold: 3, silver: 2, bronze: 1 }, badges = all('badge').sort((a, b) => (a.mock - b.mock) || (TIER[b.tier] || 0) - (TIER[a.tier] || 0));
  const pieces = one('piece'), box = all('strongbox').filter(b => !lord || b.id === lord.id).at(-1);
  const out = { rows: [], found: [], band: null, extra: [], note: '', gold: 0, detail: '', ribbon: '', black: false, title: '', sub: '' };

  // ---- headline: the Top 10 captain, else the treasure, else the mission, else the promotion alone
  if (lord) {
    const typ = SHIP_TYPES[lord.type]?.name || 'ship', pos = lord.fem ? 'her' : 'his';
    const verb = lord.how === 'sunk' ? 'sent to the bottom' : lord.how === 'struck' ? 'struck her colours' : 'boarded and taken';
    out.ribbon = `Top 10 Captain ${lord.how === 'sunk' ? 'Sunk' : lord.how === 'struck' ? 'Struck' : 'Taken'}!`; out.black = true;
    out.title = `${lord.name} “${lord.nick}”`;
    out.sub = `No. ${lord.rankAt || '?'} of the Top 10 · ${pos} ${typ.toLowerCase()} ${lord.ship} ${verb}`;
    const sbox = box?.gold || 0;
    out.gold = lord.bounty + sbox;
    out.detail = `Bounty ${fmtInt(lord.bounty)} (renown ${fmtInt(Math.round(lord.fameAt || 0))})${sbox ? ` + ${pos} strongbox ${fmtInt(sbox)}` : ''}`;
    renownRow(out, lord.fame, lord.place);
  } else if (treasure) {
    out.ribbon = 'Treasure Found!';
    out.title = treasure.island ? `The chest of ${treasure.island}` : 'The buried chest';
    out.sub = 'The four pieces of the map led us to it · a morning of digging';
    out.gold = treasure.gold; out.detail = `${fmtInt(treasure.gold)} in gold coin, iron-bound`;
    renownRow(out, treasure.fame, { from: null, to: treasure.place });
  }
  if (mission) {
    const m = mission.m, left = m.deadline != null ? m.deadline - mission.today : null;
    const spare = left == null || m.ready ? '' : left <= 0 ? 'on the last day' : left === 1 ? 'a day to spare' : `${words[left] || left} days to spare`;
    const subOf = {
      transport: () => `${qtyLabel(m.qty, m.good, GOODS)} from ${m.fromName}`,
      deliver: () => `Sealed dispatches from ${m.fromName}`, envoy: () => `A letter from ${m.fromName}`,
      escort: () => `A merchantman from ${m.fromName}, safe in port`,
      quarry: () => `${m.captain}, known as ${m.nick} · ${m.sub === 'smuggler' ? 'smuggler' : 'pirate'}, off ${m.place}`,
      hunt: () => `${m.count} ${m.target === 'pirate' ? (m.count > 1 ? 'pirates' : 'pirate') : `${nationName(m.target)} ${m.count > 1 ? 'ships' : 'ship'}`} taken or sunk`,
      scout: () => `${m.toName} scouted for ${m.fromName}`, rescue: () => `${m.men} men brought home to ${m.fromName}`,
    };
    const msub = [(subOf[m.kind] || (() => `For the governor of ${m.fromName}`))(), spare].filter(Boolean).join(' · ');
    const pay = payDetail(m, mission.jewel);
    if (!lord && !treasure) {
      out.ribbon = MISSION_RIBBON[m.kind] || 'Mission Accomplished';
      out.title = m.title; out.sub = msub; out.gold = m.reward || 0; out.detail = pay;
    } else {   // a mission handed in with the greater deed: one more line of gold
      out.gold += m.reward || 0;
      out.detail += ` · mission ${fmtInt(m.reward || 0)}`;
    }
    const r = mission.rep, mr = mission.merit;
    if (promote && promote.after) Object.assign(mr, { need: promote.after.need, next: promote.after.next });   // merit towards the rank after the new one
    out.rows.unshift({ icon: shield(r.nation), label: nationName(r.nation), value: signed(r.after - r.before), note: `now ${signed(r.after)}`, bar: { before: r.before, after: r.after }, cls: r.after < r.before ? 'bad' : '' },
      { icon: ICON.star, label: 'Merit', value: `+${fmtInt(mr.gain)}`, note: mr.need != null ? `${fmtInt(mr.now)} / ${fmtInt(mr.need)}` : `${fmtInt(mr.now)} · highest rank` });
    if (mr.need != null && mr.next && !promote) {
      const toGo = mr.need - mr.now;
      out.note = toGo > 0 ? `${cap(words[toGo] || fmtInt(toGo))} more merit to make ${mr.next}.` : `A governor awaits you: you have earned the rank of ${mr.next}.`;
    }
    if (m.kind === 'quarry' && !lord && !treasure) out.grandFromQuarry = true;
  }
  if (!out.ribbon && promote) {
    out.ribbon = 'Promotion'; out.title = `${promote.to} of ${nationName(promote.nation)}`;
    out.sub = 'Your commission, signed and sealed by the governor';
  }
  out.rows = out.rows.slice(0, 2);

  // ---- the gilded band: one major event, sealed in wax (promotion, then the map made whole, then a badge)
  if (promote) out.band = { icon: ICON.crown, eyebrow: `Promoted · ${nationName(promote.nation)}`, title: promote.from ? `${promote.from} → ${promote.to}` : promote.to,
    sub: promote.acres ? `${fmtInt(promote.acres)} acres granted${promote.near ? ` near ${promote.near}` : ''}` : '' };
  const whole = pieces && pieces.pieces >= 4;
  if (!out.band && whole) out.band = { icon: ICON.cross, eyebrow: 'Treasure revealed', title: 'The map is whole', sub: `A red cross${pieces.island ? ` on ${pieces.island}` : ''} · on the chart (${kc('KeyM')})` };
  const bq = badges.slice();
  if (!out.band && bq.length) { const b = bq.shift(); out.band = badgeBand(b); }
  for (const b of bq) out.extra.push(`${cap(b.tier)} badge: ${BADGE_BY_ID[b.id]?.name || b.id}`);

  // ---- found aboard: specialists, items, map pieces
  for (const h of all('hire')) { const s = SPECIALISTS[h.id]; if (s) out.found.push({ icon: specIcon(h.id), title: s.name, sub: s.effect }); }
  for (const it of all('item')) out.found.push({ icon: itemIcon(it.cat), title: itemName(it.cat, it.lvl), sub: itemEffect(it.cat, it.lvl) });
  if (pieces && !(whole && out.band?.title === 'The map is whole')) {
    const n = pieces.pieces;
    out.found.push({ icon: ICON.map, title: `Map piece ${n} / 4`, sub: n >= 4 ? `Treasure revealed${pieces.island ? `: ${pieces.island}` : ''}` : `${cap(words[4 - n])} more to the treasure` });
  }
  if (out.found.length > 4) { out.extra.unshift(`and ${out.found.length - 4} more found aboard (journal, ${kc('KeyJ')})`); out.found.length = 4; }
  out.foundHead = treasure && !lord ? 'In the chest' : 'Found aboard';

  out.size = lord || treasure || out.grandFromQuarry ? 'grand' : (promote || out.band || out.found.length) ? 'normal' : 'short';
  if (out.size === 'grand' && out.found.length > 2 && out.band) out.found.length = 2;   // keep the grand sheet on one screen
  if (out.size !== 'short') out.note = '';
  out.sound = out.size === 'short' ? 'medium' : 'large';
  return out;
}

function renownRow(out, fame, place) {
  if (!fame || fame.after == null) return;
  const gain = fame.before != null ? fame.after - fame.before : 0;
  const pl = place?.to ? (place.from && place.from !== place.to ? `Top 10: ${ord(place.from)} → ${ord(place.to)}` : place.to <= 10 ? `Top 10: ${ord(place.to)}` : `renown ${fmtInt(fame.after)}`) : `renown ${fmtInt(fame.after)}`;
  out.rows.push({ icon: ICON.renown, label: 'Renown', value: `+${fmtInt(gain)}`, note: pl });
}
function badgeBand(b) {
  const B = BADGE_BY_ID[b.id];
  return { icon: ICON.laurel, eyebrow: `Badge earned · ${cap(b.tier)}`, title: B?.name || 'A badge', sub: b.title ? `New title: “${cap(b.title)}”` : '' };
}
// the sum's parts, as career.js made it (offer: base + km × rate + cargo / rank bonus, × sea tier rounded to 10;
// at the hand-over × the jewel's bonus)
function payDetail(m, jewel) {
  const p = m.pay;
  if (!p) return `Agreed with the governor of ${m.fromName || 'the port'}`;
  const extra = (p.km ? p.kmGold ?? Math.round(p.km * p.perKm) : 0) + (p.bonus || 0) + (p.rank || 0);
  // in guarded waters (×1) the offer was only rounded to 10: the agreed part takes the difference, so the sum is exact
  const base = !p.zone || p.zone === 1 ? (p.agreed ?? m.reward) - extra : (p.base ?? p.pre ?? m.reward);
  const parts = [`${fmtInt(base)} agreed`];
  if (p.km) parts.push(`${String(p.km)} km × ${fmtInt(p.perKm)}`);
  if (p.bonus) parts.push(`${fmtInt(p.bonus)} cargo bonus`);
  if (p.rank) parts.push(`${fmtInt(p.rank)} rank bonus`);
  let s = parts.join(' + ');
  if (p.zone && p.zone !== 1) s += ` · ${fmtMul(p.zone)} ${(ZONE_TIERS[m.tier]?.name || 'sea tier').toLowerCase()}`;
  if (p.mul && p.mul !== 1) s += ` · ${fmtMul(p.mul)} ${jewel ? itemName('jewel', jewel).toLowerCase() : 'your charm'}`;
  return s;
}

export class RewardPanel {
  constructor(game) {
    this.game = game; this.isOpen = false; this.size = null; this.model = null;
    if (!document.getElementById('rw-style')) { const st = document.createElement('style'); st.id = 'rw-style'; st.textContent = CSS; document.head.appendChild(st); }
    const el = this.el = document.createElement('div');
    el.className = 'rw-layer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Reward');
    (game.uiRoot || document.body).appendChild(el);
    addEventListener('keydown', e => this._key(e), true);
    el.addEventListener('click', e => {
      const a = e.target.closest?.('[data-act]'); if (!a) return;
      e.preventDefault(); if (a.dataset.act === 'ledger') this.close(true); else this.close();
    });
  }

  open(items) {
    const g = this.game, r = this.model = buildReward(items);
    this.size = r.size;
    this.el.innerHTML = this._html(r);
    this.el.classList.add('on');
    this.isOpen = true; this._prevFrozen = g.frozen; g.frozen = true;
    g.audio?.celebrate?.(r.sound, { gold: r.gold > 0 });
    g.events?.emit?.('reward:show', { size: r.size, gold: r.gold });
    this.el.querySelector('.rw-go')?.focus?.({ preventScroll: true });
    return r;
  }
  close(ledger = false) {
    if (!this.isOpen) return;
    const g = this.game;
    this.isOpen = false; this.el.classList.remove('on'); this.el.innerHTML = '';
    g.frozen = !!this._prevFrozen;
    g.audio?.play?.('ui:back');
    g.events?.emit?.('reward:close', { size: this.size });
    if (ledger) g.registry?.open?.();
  }
  _key(e) {
    if (!this.isOpen) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.close(); return; }
    if (e.code === 'KeyL') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.close(true); return; }
    if (!/^F\d+$/.test(e.code) && !e.ctrlKey && !e.metaKey) e.stopImmediatePropagation();   // the frozen game takes no orders meanwhile
  }

  _html(r) {
    const row = w => `<div class="rw-row${w.cls ? ' ' + w.cls : ''}"><i class="rw-ri">${w.icon}</i><div><div class="rw-rl">${esc(w.label)}</div><div class="rw-rv">${esc(w.value)} <span>${esc(w.note)}</span></div>${w.bar ? repBar(w.bar) : ''}</div></div>`;
    const card = f => `<div class="rw-card"><i class="rw-ci">${f.icon}</i><div><div class="rw-ct">${esc(f.title)}</div><div class="rw-cs">${esc(f.sub)}</div></div></div>`;
    const coins = r.gold > 0 ? [[46, -140, -60, 16, 1, 0.6], [50, 130, -70, 14, 1.1, 0.65], [54, 170, 20, 12, 0.9, 0.7], [42, -170, 10, 12, 1, 0.75], [52, 60, -110, 13, 1.05, 0.62]]
      .map(([l, dx, dy, s, d, t]) => `<span class="rw-coin" style="left:${l}%;--dx:${dx};--dy:${dy};--s:${s};--d:${d}s;--t:${t}s"></span>`).join('') : '';
    const b = r.band;
    return `<div class="rw-frame rw-${r.size}${r.black ? ' black' : ''}"><div class="rw-paper">
      <div class="rw-ribbon">${esc(r.ribbon)}</div><div class="rw-gap"></div>
      <div class="rw-title">${esc(r.title)}</div>
      ${r.sub ? `<div class="rw-sub">${esc(r.sub)}</div>` : ''}
      ${r.gold > 0 ? `<div class="rw-gold"><i class="rw-gi">${ICON.coin}</i><div class="rw-amt">+${fmtInt(r.gold)}</div>${coins}</div>
      <div class="rw-calc">${esc(r.detail)}</div>` : ''}
      ${r.rows.length ? `<div class="rw-rows">${r.rows.map(row).join('')}</div>` : ''}
      ${b ? `<div class="rw-band"><div class="rw-seal">${b.icon}</div><div><div class="rw-be">${b.eyebrow}</div><div class="rw-bt">${esc(b.title)}</div>${b.sub ? `<div class="rw-bs">${b.sub}</div>` : ''}</div></div>` : ''}
      ${r.extra.length ? `<div class="rw-extra">${r.extra.map(x => `<span>${x}</span>`).join(' · ')}</div>` : ''}
      ${r.found.length ? `<div class="rw-fh">${esc(r.foundHead)}</div><div class="rw-cards">${r.found.map(card).join('')}</div>` : ''}
      ${r.note ? `<div class="rw-note">${esc(r.note)}</div>` : ''}
      <div class="rw-btns"><a href="#" class="rw-go" data-act="go">Hoist the sails · ${kc('Enter')}</a><a href="#" class="rw-led" data-act="ledger">Open the ledger (${kc('KeyL')})</a></div>
    </div></div>`;
  }
}
// reputation on the Hated – Honoured scale, before and after
function repBar({ before, after }) {
  const p = v => Math.max(0, Math.min(100, (v + 100) / 2)).toFixed(1);
  return `<div class="rw-rep" aria-hidden="true"><span>Hated</span><span class="rw-rt"><i class="mid"></i><i class="was" style="left:${p(before)}%"></i><b style="left:${p(after)}%"></b></span><span>Honoured</span></div>`;
}
