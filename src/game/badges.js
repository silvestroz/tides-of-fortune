// Badges (game.badges): achievement badges in three tiers that outlive careers, and the titles they unlock, worn as
// the captain's nickname. Tables: src/data/badges.js; medallions: src/ui/badgeArt.js; Ledger section:
// src/ui/registry.js; end-of-career screen: src/game/retirement.js; title menu “Honours”: src/ui/menu.js.
// Counting (no polling: every counter moves on an event, the derived ones are read from game.state then):
//   derived     prizes (state.captures), lords / kings (state.lords defeated, rankAt 1), missions done, treasures
//               found, rank (highest in state.rank), towns (state.landBattles.won), charted (discoveries.explored()),
//               place (best Top 10 place), fleet and fortune (highest values seen)
//   counted     flawless / duelsLost ('duel:end'), escapes ('sneak:end' escape success), storm, giant, galleon, wolf
//               (an enemy beaten: 'ship:sunk' / 'ship:struck' / 'boarding:end' when state.captures moves), mutinies
//               ('career:mutiny' duel won), profit ('trade' sales), rescued ('crew:rescued', castaways, rescue
//               missions), wrecks / prisons / marooned ('player:downfall'), struck (the player's 'ship:struck'),
//               retired / beggar ('career:retire')
// Store (localStorage BADGE_KEY, robust to absent / corrupt data and to a full storage — kept in memory then):
//   { v: 1, careers: { [careerId]: { n: { counter: value }, at } }, rest: { sum: {}, best: {} },
//     earned: { [badgeId]: { tier: 1..3, at, assist? } }, worn: badgeId | '' (none, chosen) | null (never chosen) }
//   A career's counters are mirrored into careers[id] (set, not added: reloading an older save never counts twice);
//   beyond BADGE_RULES.careersKept careers, the oldest are merged into `rest`. A badge once earned stays earned.
// State (optional, recreated by ensure() on 'game:loaded' / 'game:new'): state.badgeRun = { id, n: {}, seen, day,
//   dayWins, got: { badgeId: tier } (earned or raised in this career) } (seen: state.captures already looked at); state.nickname (the title worn, text, read by
//   the Top 10 board), state.nicknameOf (its badge id), state.nicknameChosen (the player chose, or carried a choice).
// Nickname: a new career wears the last title worn if still earned (none if “no nickname” was the last choice); with no
//   choice ever made, the first non-mocking title earned is worn automatically. A worn title follows its badge (silver
//   → gold). Titles are honorific only.
// Celebration: an award calls game.hud.celebrations.badge() once (several tiers at once: only the highest), in the
//   same moment as the event that caused it (the prize first, then the badge); it is journaled and saved at once.
//   Awards found on loading a save (deeds of an older version) are journaled in one line, not celebrated.
// Off (memory only, nothing stored) in ?shot= scenes unless ?badges=1.
// API: list() → [{ id, name, what, tier, tierName, hidden, sealed, mock, title, value, next, frac, progress, earnedAt }]
//   titles() → [{ id, title, mock }] · nickname() · wear(id | null) · counts() → { earned, total, bronze, silver, gold }
//   thisCareer() → [{ id, name, tier, tierName, title }] · value(counter) · store · debug: grant(id, tier?), reset() (the
//   store and this career's counters), set(counter, value) (tools only: window.__game.badges.debug)
// Events: 'badge:earned' { id, tier, title, hidden, mock } · 'nickname:changed' { id, title, from }
import { BADGES, BADGE_BY_ID, BADGE_TIERS, COUNTERS, BADGE_RULES } from '../data/badges.js';
import { RANKS } from './career.js';
import { classOf } from '../data/shipTypes.js';
import { fmtInt } from '../core/i18n.js';
import { badgeIcon } from '../ui/badgeArt.js';

export const BADGE_KEY = 'tof.badges';
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const num = v => (Number.isFinite(+v) ? +v : 0);
const ord = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const dayNum = d => (d ? d.year * 372 + d.month * 31 + d.day : 0);

// ---------------- pure rules (node) ----------------
export const emptyStore = () => ({ v: 1, careers: {}, rest: { sum: {}, best: {} }, earned: {}, worn: null });
const better = (k, a, b) => {
  const C = COUNTERS[k];
  if (a == null) return b; if (b == null) return a;
  return C?.lower ? Math.min(a, b) : Math.max(a, b);
};
const cleanCounts = o => {
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (COUNTERS[k] && Number.isFinite(+v)) out[k] = +v;
  return out;
};
// a store read from storage, whatever it holds: anything unknown or malformed is dropped
export function parseStore(raw) {
  let d = raw;
  if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch { d = null; } }
  const s = emptyStore();
  if (!d || typeof d !== 'object') return s;
  if (d.careers && typeof d.careers === 'object') for (const [id, c] of Object.entries(d.careers)) if (c && typeof c === 'object') s.careers[id] = { n: cleanCounts(c.n), at: num(c.at) };
  s.rest.sum = cleanCounts(d.rest?.sum); s.rest.best = cleanCounts(d.rest?.best);
  if (d.earned && typeof d.earned === 'object') for (const [id, e] of Object.entries(d.earned)) {
    const b = BADGE_BY_ID[id], t = Math.round(num(e?.tier));
    if (!b || t < 1) continue;
    s.earned[id] = { tier: b.hidden ? hiddenTier(b) : Math.min(3, t), at: num(e.at), ...(e.assist ? { assist: true } : {}) };
  }
  s.worn = d.worn === '' ? '' : (typeof d.worn === 'string' && BADGE_BY_ID[d.worn]) ? d.worn : null;
  return s;
}
// a career's counters into the store (the oldest careers merged into `rest` beyond careersKept)
export function mirrorCareer(store, id, n, at = Date.now()) {
  if (!id) return;
  store.careers[id] = { n: cleanCounts(n), at };
  const ids = Object.keys(store.careers);
  if (ids.length <= BADGE_RULES.careersKept) return;
  ids.sort((a, b) => store.careers[a].at - store.careers[b].at);
  for (const old of ids.slice(0, ids.length - BADGE_RULES.careersKept)) {
    if (old === id) continue;
    for (const [k, v] of Object.entries(store.careers[old].n)) {
      if (COUNTERS[k].scope === 'sum') store.rest.sum[k] = (store.rest.sum[k] || 0) + v;
      else store.rest.best[k] = better(k, store.rest.best[k], v);
    }
    delete store.careers[old];
  }
}
// the value a badge reads: the sum of every career, or the best single career
export function counterValue(store, k) {
  const C = COUNTERS[k]; if (!C) return 0;
  const cs = Object.values(store.careers);
  if (C.scope === 'sum') return cs.reduce((a, c) => a + (c.n[k] || 0), store.rest.sum[k] || 0);
  let v = store.rest.best[k];
  for (const c of cs) if (c.n[k] != null) v = better(k, v, c.n[k]);
  return v ?? (C.lower ? C.none : 0);
}
const hiddenTier = b => BADGE_TIERS.indexOf(b.tier) + 1 || 1;
const meets = (k, v, t) => (COUNTERS[k]?.lower ? v <= t : v >= t);
// tier reached by a value: 0 none, 1 bronze, 2 silver, 3 gold (a hidden badge: 0 or its own tier)
export function tierFor(b, v) {
  if (b.hidden) return meets(b.counter, v, b.at[0]) ? hiddenTier(b) : 0;
  let t = 0;
  b.at.forEach((x, i) => { if (meets(b.counter, v, x)) t = i + 1; });
  return t;
}
// the title of a badge at a tier ('' below silver)
export function titleFor(b, tier) {
  if (!b || !tier) return '';
  if (b.hidden) return b.titles[0] || '';
  return tier >= 3 ? b.titles[1] : tier === 2 ? b.titles[0] : '';
}
// progress as the Ledger writes it
function fmtValue(k, v) {
  const u = COUNTERS[k]?.unit;
  if (u === 'pct') return `${Math.round(v)}%`;
  if (u === 'place') return v >= (COUNTERS[k].none || 99) ? 'not yet placed' : ord(v);
  if (u === 'rank') return RANKS[Math.max(0, Math.min(RANKS.length - 1, v))];
  return fmtInt(v);
}
export function progressOf(b, v, tier) {
  const k = b.counter, lower = COUNTERS[k]?.lower;
  if (b.hidden) return { next: null, frac: tier ? 1 : 0, text: tier ? b.what : 'A hidden badge' };
  const unit = COUNTERS[k]?.unit, named = unit === 'place' || unit === 'rank';   // “best place in the Top 10: 4th”
  if (tier >= 3) return { next: null, frac: 1, text: named ? `${b.what}: ${fmtValue(k, v)}` : `${fmtValue(k, v)} ${b.what}` };
  const nxt = b.at[tier], prev = tier ? b.at[tier - 1] : (lower ? COUNTERS[k].start : 0);
  const cur = lower ? Math.min(v, prev) : v;
  const frac = lower ? Math.max(0, Math.min(1, (prev - cur) / Math.max(1, prev - nxt))) : Math.max(0, Math.min(1, (cur - prev) / Math.max(1e-9, nxt - prev)));
  const text = unit === 'place' ? `${b.what}: ${fmtValue(k, v)} · next ${ord(nxt)}`
    : unit === 'rank' ? `${b.what}: ${fmtValue(k, v)} · next ${fmtValue(k, nxt)}`
    : `${fmtValue(k, v)} / ${fmtValue(k, nxt)} ${b.what}`;
  return { next: nxt, frac, text };
}

// ---------------- the system ----------------
export class Badges {
  constructor(game) {
    this.game = game;
    const sp = game.params;
    this.persist = !sp?.get?.('shot') || sp.get('badges') === '1';
    this.store = this._load();
    this.saveFailed = false;
    const ev = game.events;
    ev.on('game:new', () => this._newCareer());
    ev.on('game:loaded', () => { this.ensure().seen = this.game.state.captures || 0; this.evaluate({ quiet: true }); });
    // enemies beaten (career.js counts them first: state.captures moves once per ship)
    const kill = ship => this._onKill(ship);
    ev.on('ship:sunk', ({ ship } = {}) => kill(ship));
    ev.on('ship:struck', ({ ship } = {}) => { if (ship?.isPlayer) this._add('struck'); else kill(ship); });
    ev.on('boarding:end', ({ result, enemy } = {}) => { if (result && result !== 'defeat') kill(enemy); else this.evaluate(); });
    ev.on('duel:end', ({ result } = {}) => {
      if (result?.winner === 'player') { if (!(result.stats?.player?.taken > 0)) this._add('flawless'); else this.evaluate(); }
      else if (result?.winner === 'enemy') this._add('duelsLost');
    });
    ev.on('sneak:end', ({ kind, result } = {}) => { if (kind === 'escape' && result?.outcome === 'success') this._add('escapes'); });
    ev.on('career:mutiny', ({ choice, won } = {}) => { if (choice === 'duel' && won) this._add('mutinies'); });
    ev.on('trade', d => { if (d?.side === 'sell' && d.profit > 0) this._add('profit', d.profit); });
    ev.on('creature:slain', () => this._add('creatures'));
    ev.on('crew:rescued', ({ count } = {}) => { if (count > 0) this._add('rescued', count); });
    ev.on('encounter:resolved', ({ kind, men } = {}) => { if (kind === 'castaways' && men > 0) this._add('rescued', men); else this.evaluate(); });
    ev.on('career:mission', ({ mission: m, status } = {}) => {
      if (status !== 'done') return;
      if (m?.kind === 'rescue' && m.men > 0) this._add('rescued', m.men); else this.evaluate();
    });
    ev.on('player:downfall', ({ kind } = {}) => { const k = { shipwreck: 'wrecks', prison: 'prisons', marooned: 'marooned' }[kind]; if (k) this._add(k); });
    ev.on('career:retire', ({ total } = {}) => {
      const r = this.run; r.n.retired = Math.max(r.n.retired ?? 0, num(total));
      if (num(total) < BADGE_RULES.beggarBelow) r.n.beggar = 1;
      this.evaluate();
    });
    for (const e of ['career:promote', 'career:divide', 'career:day', 'treasure:dug', 'lord:defeated', 'lords:rank', 'landbattle:end', 'discovery:found', 'port:leave'])
      ev.on(e, () => this.evaluate());
    this.debug = {
      grant: (id, tier) => { const b = BADGE_BY_ID[id]; if (!b) return false; this._award(b, b.hidden ? hiddenTier(b) : Math.max(1, Math.min(3, tier || 1))); this._save(); return true; },
      reset: () => { this.store = emptyStore(); const r = this.run, st = game.state; r.n = {}; r.got = {}; st.nickname = ''; st.nicknameOf = null; st.nicknameChosen = false; this._save(); return true; },
      set: (k, v) => { if (!COUNTERS[k]) return false; this.run.n[k] = v; this.evaluate(); return true; },
    };
  }

  // ---------------- state ----------------
  get run() { return this.game.state.badgeRun || this.ensure(); }
  ensure() {
    const st = this.game.state;
    const r = st.badgeRun ||= { id: newId(), n: {} };
    if (!r.id) r.id = newId();
    r.n = cleanCounts(r.n); r.got ||= {};
    st.nickname ??= ''; st.nicknameOf ??= null; st.nicknameChosen ??= false;
    // a worn title that is no longer earned (store reset) goes; one that rose with its badge follows it
    if (st.nicknameOf) {
      const t = this._titleOf(st.nicknameOf);
      if (!t) { st.nickname = ''; st.nicknameOf = null; } else st.nickname = t;
    }
    return r;
  }
  _newCareer() {
    const st = this.game.state;
    st.badgeRun = { id: newId(), n: {}, got: {}, seen: st.captures || 0 };
    st.nickname = ''; st.nicknameOf = null; st.nicknameChosen = false;
    const w = this.store.worn;
    if (w === '') st.nicknameChosen = true;
    else if (w && this._titleOf(w)) { st.nicknameOf = w; st.nickname = this._titleOf(w); st.nicknameChosen = true; }
    this.ensure();
  }

  // ---------------- counting ----------------
  _add(k, by = 1) { const r = this.run; r.n[k] = (r.n[k] || 0) + by; this.evaluate(); }
  _onKill(ship) {
    const g = this.game, st = g.state, r = this.run;
    const caps = st.captures || 0, prev = r.seen ?? caps - 1;   // a run made on the spot: this event is the new one
    if (!ship || ship.isPlayer || caps <= prev) { r.seen = caps; return this.evaluate(); }
    r.seen = caps;   // one counted enemy (career.js credits each ship once)
    const p = g.player;
    if (/^storm/.test(p?.weatherKind || '') || (g.sky?.storm || 0) > 0.5) r.n.storm = (r.n.storm || 0) + 1;
    if (ship.treasure) r.n.galleon = (r.n.galleon || 0) + 1;
    if (p && ship.type && p.type && classOf(ship.type) - classOf(p.type) >= BADGE_RULES.giantGap) r.n.giant = (r.n.giant || 0) + 1;
    const d = dayNum(st.date);
    r.dayWins = r.day === d ? (r.dayWins || 0) + 1 : 1; r.day = d;
    r.n.wolf = Math.max(r.n.wolf || 0, r.dayWins);
    this.evaluate();
  }
  // counters read from the state
  _derive() {
    const g = this.game, st = g.state, n = this.run.n;
    n.prizes = st.captures || 0;
    const lords = Object.values(st.lords || {}).filter(e => e?.defeated);
    n.lords = lords.length; n.kings = lords.filter(e => e.rankAt === 1).length;
    n.missions = (st.missions || []).filter(m => m.status === 'done').length;
    n.treasures = st.treasure?.found || 0;
    n.rank = Math.max(0, ...Object.values(st.rank || {}).map(num));
    n.towns = st.landBattles?.won || 0;
    n.fleet = Math.max(n.fleet || 0, (st.fleet || []).length);
    n.fortune = Math.max(n.fortune || 0, Math.round(num(st.savings) + num(st.gold)));
    const ex = g.discoveries?.explored?.();
    if (ex?.total) n.charted = Math.max(n.charted || 0, ex.pct);
    const pr = g.lords?.playerRank?.();
    if (pr > 0) n.place = Math.min(n.place ?? 99, pr);
  }
  value(k) { return counterValue(this.store, k); }

  // mirror the career, award what is due. quiet: no celebration (a save loaded)
  evaluate({ quiet = false } = {}) {
    this._derive();
    mirrorCareer(this.store, this.run.id, this.run.n);
    const fresh = [];
    for (const b of BADGES) {
      const t = tierFor(b, this.value(b.counter)), had = this.store.earned[b.id]?.tier || 0;
      if (t > had) fresh.push([b, t]);
    }
    for (const [b, t] of fresh) this._award(b, t, { quiet });
    if (quiet && fresh.length) this.game.events.emit('notify', { text: `Your past deeds are entered in the Ledger: ${fresh.length} badge${fresh.length > 1 ? 's' : ''} (L).`, kind: 'good', topic: 'rank' });
    this._save();
    return fresh.length;
  }

  _award(b, tier, { quiet = false } = {}) {
    const g = this.game, st = g.state, r = this.run;
    const had = this.store.earned[b.id]?.tier || 0;
    if (tier <= had) return;
    this.store.earned[b.id] = { tier, at: Date.now(), ...(st.assist ? { assist: true } : {}) };
    r.got[b.id] = tier;
    const title = titleFor(b, tier), tierName = BADGE_TIERS[tier - 1];
    g.events.emit('badge:earned', { id: b.id, tier: tierName, title, hidden: !!b.hidden, mock: !!b.mock });
    // the title worn follows its badge; with no choice made yet, the first proud title is worn
    let worn = false;
    if (title && st.nicknameOf === b.id && st.nickname !== title) { this._setNick(b.id, title); worn = true; }
    else if (title && !b.mock && !st.nicknameChosen && !st.nicknameOf) { this._setNick(b.id, title); worn = true; }
    if (quiet) return;
    const cel = g.hud?.celebrations;
    const text = `${cap(tierName)} badge: ${b.name}.${title ? ` New title: ${cap(title)}${worn ? ', now your nickname' : ' (Ledger, L)'}.` : ''}`;
    g.events.emit('notify', { text, kind: b.mock ? 'info' : 'good', topic: 'rank', ...(cel?.on ? { logOnly: true } : {}) });
    cel?.badge?.({ tier: tierName, name: b.name, line: title ? cap(title) : '', icon: badgeIcon(b.id) });
  }

  // ---------------- titles and nickname ----------------
  _titleOf(id) { const b = BADGE_BY_ID[id]; return b ? titleFor(b, this.store.earned[id]?.tier || 0) : ''; }
  titles() { return BADGES.filter(b => this._titleOf(b.id)).map(b => ({ id: b.id, title: this._titleOf(b.id), mock: !!b.mock })); }
  nickname() { return this.game.state.nickname || ''; }
  _setNick(id, title) {
    const st = this.game.state, from = st.nickname || '';
    st.nicknameOf = id; st.nickname = title;
    this.game.events.emit('nickname:changed', { id, title, from });
  }
  // the player's choice (null / '' = no nickname); remembered for the next career
  wear(id) {
    const st = this.game.state;
    if (id && !this._titleOf(id)) return false;
    if ((id || null) === (st.nicknameOf || null) && st.nicknameChosen) return true;
    st.nicknameChosen = true;
    this.store.worn = id || '';
    if (id) this._setNick(id, this._titleOf(id));
    else if (st.nicknameOf || st.nickname) { const from = st.nickname; st.nickname = ''; st.nicknameOf = null; this.game.events.emit('nickname:changed', { id: null, title: '', from }); }
    this._save();
    return true;
  }

  // ---------------- read API ----------------
  list() {
    return BADGES.map(b => {
      const e = this.store.earned[b.id], tier = e?.tier || 0, v = this.value(b.counter), p = progressOf(b, v, tier);
      return { id: b.id, name: b.name, what: b.what, tier, tierName: tier ? BADGE_TIERS[tier - 1] : '', hidden: !!b.hidden, sealed: !!b.hidden && !tier, mock: !!b.mock,
        title: titleFor(b, tier), nextTitle: !b.hidden && tier < 2 ? b.titles[0] : !b.hidden && tier === 2 ? b.titles[1] : '', value: v, ...p, progress: p.text, earnedAt: e?.at || null, assist: !!e?.assist };
    });
  }
  counts() {
    const out = { earned: 0, total: BADGES.length, bronze: 0, silver: 0, gold: 0 };
    for (const [id, e] of Object.entries(this.store.earned)) { if (!BADGE_BY_ID[id]) continue; out.earned++; out[BADGE_TIERS[e.tier - 1]]++; }
    return out;
  }
  thisCareer() {
    const got = this.game.state.badgeRun?.got || {};
    return Object.entries(got).filter(([id]) => BADGE_BY_ID[id]).map(([id, t]) => ({ id, name: BADGE_BY_ID[id].name, tier: t, tierName: BADGE_TIERS[t - 1], title: titleFor(BADGE_BY_ID[id], t) }));
  }

  // ---------------- storage ----------------
  _ls() { try { return this.persist && typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }
  _load() {
    const ls = this._ls(); if (!ls) return emptyStore();
    let raw = null;
    try { raw = ls.getItem(BADGE_KEY); } catch { raw = null; }
    if (raw == null) return emptyStore();
    const s = parseStore(raw);
    if (raw && !Object.keys(s.earned).length && !Object.keys(s.careers).length && raw.length > 40) {
      try { ls.setItem(`${BADGE_KEY}.unreadable`, raw.slice(0, 20000)); } catch { /* full storage: dropped */ }   // kept once, for a look
    }
    return s;
  }
  _save() {
    const ls = this._ls(); if (!ls) return false;
    try { ls.setItem(BADGE_KEY, JSON.stringify(this.store)); this.saveFailed = false; return true; }
    catch { this.saveFailed = true; return false; }   // full storage: the store stays in memory, written at the next change
  }
}
function newId() { return `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`; }
