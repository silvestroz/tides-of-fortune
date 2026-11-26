// LordsBoard — the living Top 10, as pure functions over game.state (importable in node: tools/sim-top10.mjs,
// tools/test-lords.mjs). The game system that drives it once per calendar day and tells the player is
// src/game/pirateLords.js; tuning and name pools are in src/data/fortune.js (LORD_WORLD, LORD_LADDER, LORD_NAMES,
// PLAYER_FAME).
// State:
//   state.lords[id]   one entry per captain ever on the board: { fame, peak, type, lair, since, deed: { day, text },
//                     gen?: { name, nick, ship, fem } (newcomers), defeated, how, date, rankAt, fameAt (beaten by the
//                     player), fell?: { day, by, rank } (struck off by the world), next, seen (day last met at sea) }
//   state.lordsWorld  { v, seed, day, serial, adj, news: [{ day, text, id }], seen: { day, ranks: {id: rank},
//                     player } | null, rank, leader }
// API: ensureBoard(st, today, { age }) · captain(st, id) · standing(st) · fallenLately(st, today) · playerFame(st)
//   playerRank(st) · dayStep(st, day, ctx) -> happenings · succession(st, id, rank, day) · downfall(st, kind) · shipFor(peak, tier) · difficultyOf(e)
//   Happenings: { kind: 'fight'|'fall'|'heir'|'newcomer'|'ship'|'lair'|'guard', id, … , text? } (texts for the
//   tavern are also pushed to state.lordsWorld.news).
import { PIRATE_LORDS, LORD_WORLD as W, LORD_LADDER, LORD_MAX_CLASS, LORD_NAMES, PLAYER_FAME } from '../data/fortune.js';
import { ZONE_TIERS } from '../data/seaZones.js';
import { classOf } from '../data/shipTypes.js';
import { mulberry32, hashString } from '../core/rng.js';
import { nationAdj, shipType } from '../core/i18n.js';

const BASE = Object.fromEntries(PIRATE_LORDS.map(l => [l.id, l]));
const NAVIES = ['english', 'spanish', 'french', 'dutch'];
export const rngFor = (seed, salt) => mulberry32(((seed >>> 0) ^ hashString(String(salt))) >>> 0);
const round1 = x => Math.round(x * 10) / 10;
export const cap = t => t[0].toUpperCase() + t.slice(1);
const an = w => (/^[aeiou]/i.test(w) ? 'an' : 'a');
export const navy = nat => (nat === 'english' ? 'A Royal Navy squadron' : `${an(nationAdj(nat))[0].toUpperCase()}${an(nationAdj(nat)).slice(1)} ${nationAdj(nat)} squadron`);

// the captain as the game reads him: fixed identity (table or newcomer) + live renown, ship and lair
export function captain(st, id) {
  const e = st.lords?.[id]; if (!e) return null;
  const b = BASE[id] || {}, gen = e.gen || {};
  return { id, name: gen.name || b.name, nick: gen.nick || b.nick, ship: gen.ship || b.ship, fem: gen.fem ?? b.fem,
    type: e.type || b.type, fame: e.fame ?? b.fame ?? 0, difficulty: difficultyOf(e, b), lair: e.lair, deed: e.deed || null,
    defeated: !!e.defeated, fell: e.fell || null, since: e.since ?? 0, newcomer: !BASE[id] };
}
// duel level: from the best renown reached (a table captain never drops under his own level)
export function difficultyOf(e, b = BASE[e?.id] || {}) {
  const d = 0.56 + ((e?.peak ?? e?.fame ?? 55) - 55) * 0.0015;
  return Math.round(Math.max(0.55, Math.min(0.95, Math.max(d, b.difficulty || 0))) * 100) / 100;
}
// ship for a renown in a sea tier: the highest rung of the ladder within the pirate cap of the tier
export function shipFor(peak, tier = 3) {
  const cap = Math.min(LORD_MAX_CLASS, ZONE_TIERS[tier]?.cap?.pirate ?? 5);
  let type = LORD_LADDER[0][1];
  for (const [f, t] of LORD_LADDER) if (peak >= f && classOf(t) <= cap) type = t;
  return type;
}

const isActive = e => e && !e.defeated && !e.fell;
// captains on the board, most feared first (ties: oldest on the board, then id)
export function standing(st) {
  return Object.keys(st.lords || {}).filter(id => isActive(st.lords[id]))
    .sort((a, b) => (st.lords[b].fame - st.lords[a].fame) || ((st.lords[a].since ?? 0) - (st.lords[b].since ?? 0)) || (a < b ? -1 : 1));
}
// struck off lately (by the player or by the world), most recent first
export function fallenLately(st, today) {
  const day = e => e.fell ? e.fell.day : e.dayNum ?? -1e9;
  return Object.keys(st.lords || {}).filter(id => !isActive(st.lords[id]) && today - day(st.lords[id]) <= W.fallenShown.days)
    .sort((a, b) => day(st.lords[b]) - day(st.lords[a])).slice(0, W.fallenShown.max);
}

export function playerFame(st) {
  const P = PLAYER_FAME;
  const ranks = Object.values(st.rank || {}).reduce((a, b) => a + b, 0);
  const done = (st.missions || []).filter(m => m.status === 'done').length;
  let f = (st.captures || 0) * P.capture + ranks * P.rank + done * P.mission + (st.treasure?.found || 0) * P.treasure;
  for (const [id, e] of Object.entries(st.lords || {})) if (e?.defeated) f += P.lord + (e.fameAt ?? BASE[id]?.fame ?? 0) * P.lordShare;
  return Math.max(0, Math.round(f + (st.lordsWorld?.adj || 0)));
}
// 1 = first; on a tie, the captain keeps the place
export function playerRank(st) {
  const pf = playerFame(st);
  return 1 + standing(st).filter(id => st.lords[id].fame >= pf).length;
}
// a misfortune ('player:downfall' kind): the player loses a share of his renown
export function downfall(st, kind) {
  const k = PLAYER_FAME.downfall[kind]; if (!k || !st.lordsWorld) return 0;
  const loss = Math.round(playerFame(st) * k);
  st.lordsWorld.adj = (st.lordsWorld.adj || 0) - loss;
  return loss;
}

function news(st, day, text, id) {
  const n = st.lordsWorld.news;
  n.unshift({ day, text, id });
  if (n.length > W.news) n.length = W.news;
}
// a captain's last notable deed (Ledger); a fight or a newcomer's arrival is not hidden by a change of ship or lair
// for DEED_KEEP days
const DEED_KEEP = 10;
const LAIR_GAP = 1;
const deed = (e, day, text, weight = 2) => {
  if (e.deed && weight < (e.deed.w ?? 2) && day - e.deed.day < DEED_KEEP) return;
  e.deed = { day, text, w: weight };
};
const label = (st, id) => { const c = captain(st, id); return `${c.name}, known as ${c.nick}`; };

// a newcomer drawn from the name pools (no name, nickname or ship already used on the board)
function newcomer(st, day, rng, lair) {
  const w = st.lordsWorld, N = LORD_NAMES, all = Object.keys(st.lords).map(id => captain(st, id));
  const used = k => new Set(all.map(c => c[k]));
  const pick = (list, taken) => { const free = list.filter(x => !taken.has(x)); return (free.length ? free : list)[Math.floor(rng() * (free.length || list.length))]; };
  const fem = rng() < 0.3;
  const names = used('name');
  let name = '';
  for (let i = 0; i < 12 && (!name || names.has(name)); i++) name = `${pick(N.first[fem ? 'f' : 'm'], new Set())} ${pick(N.last, new Set())}`;
  let nick = pick(N.nick, used('nick'));
  if (used('nick').has(nick)) nick = `${nick} the Younger`;
  const ship = pick(N.ship, used('ship'));
  const id = `nc${++w.serial}`;
  const fame = round1(W.newcomer.fame[0] + rng() * (W.newcomer.fame[1] - W.newcomer.fame[0]));
  st.lords[id] = { fame, peak: fame, since: day, lair, gen: { name, nick, ship, fem }, defeated: false };
  return id;
}
// every vacant place on the board is taken by a newcomer, in the lair of the captain he replaces
export function fillVacancies(st, day, rng, tierOf = () => 2) {
  const out = [], vacant = Object.entries(st.lords).filter(([, e]) => !isActive(e) && !e.replaced).map(([id]) => id);
  for (const old of vacant) {
    if (standing(st).length >= PIRATE_LORDS.length) break;
    const e = st.lords[old]; e.replaced = true;
    const id = newcomer(st, day, rng, e.lair);
    st.lords[id].type = shipFor(st.lords[id].peak, tierOf(e.lair));
    const c = captain(st, id);
    deed(st.lords[id], day, 'new on the board');
    news(st, day, `A new name is going round the quays: ${c.name}, known as ${c.nick}, has hoisted the black flag aboard the ${c.ship}.`, id);
    out.push({ kind: 'newcomer', id, replaces: old });
  }
  return out;
}

function fall(st, id, day, by, rank, out) {
  const e = st.lords[id];
  e.fell = { day, by, rank };
  out.push({ kind: 'fall', id, by, rank });
  succession(st, id, rank, day, out);
}
// One of the most feared is gone (LORD_WORLD.succession.ranks): the captain who now holds his place takes over his
// waters and part of his renown. Also called when the player beats a captain (pirateLords.js).
export function succession(st, id, rank, day, out = []) {
  const S = W.succession; if (!(rank >= 1 && rank <= S.ranks)) return out;
  const heir = standing(st)[rank - 1]; if (!heir) return out;
  const e = st.lords[heir], gone = captain(st, id);
  e.fame = round1(e.fame + (st.lords[id].fameAt ?? st.lords[id].fame) * S.take); e.peak = Math.max(e.peak, e.fame);
  deed(e, day, `took over the waters of ${gone.nick}`);
  out.push({ kind: 'heir', id: heir, of: id });
  return out;
}

// One day of the board. ctx: { protect: Set(id) (captains who cannot fall today), tierOf(lair) -> 1..3 }
export function dayStep(st, day, ctx = {}) {
  const w = st.lordsWorld, rng = rngFor(w.seed, `day${day}`), out = [];
  const protect = ctx.protect || new Set(), tierOf = ctx.tierOf || (() => 2);
  const rankBefore = playerRank(st);
  let order = standing(st);
  // renown: the more feared, the faster
  const G = W.gain;
  order.forEach((id, i) => {
    const e = st.lords[id];
    const g = G.base * (1 + G.rankK * (order.length - 1 - i) / Math.max(1, order.length - 1)) * (1 - G.jitter / 2 + G.jitter * rng()) * Math.max(0.2, 1 - e.fame / G.ceiling);
    e.fame = round1(e.fame + g); e.peak = Math.max(e.peak ?? e.fame, e.fame);
  });
  // a fight between two captains of close rank
  const F = W.fight, free = order.filter(id => !protect.has(id));
  if (rng() < F.chance && free.length >= 2) {
    const a = free[Math.floor(rng() * free.length)], ra = order.indexOf(a);
    const opp = free.filter(id => id !== a && Math.abs(order.indexOf(id) - ra) <= F.span);
    if (opp.length) {
      const b = opp[Math.floor(rng() * opp.length)], ea = st.lords[a], eb = st.lords[b];
      const pa = ea.fame ** 1.5 / (ea.fame ** 1.5 + eb.fame ** 1.5);
      const [win, lose] = rng() < pa ? [a, b] : [b, a], ew = st.lords[win], el = st.lords[lose];
      const rl = order.indexOf(lose) + 1, sunk = rng() < F.sink;
      ew.fame = round1(ew.fame + el.fame * F.take); ew.peak = Math.max(ew.peak, ew.fame);
      const W_ = captain(st, win), L_ = captain(st, lose);
      if (sunk) {
        fall(st, lose, day, win, rl, out);
        deed(ew, day, `sank the ${L_.ship} of ${L_.nick}`);
        news(st, day, `${label(st, win)}, has sent the ${L_.ship} to the bottom. ${L_.name}, known as ${L_.nick}, went down with her.`, win);
      } else {
        el.fame = round1(el.fame * (1 - F.loss));
        deed(ew, day, `beat ${L_.nick} in a running fight`);
        deed(el, day, `beaten by ${W_.nick}`);
        news(st, day, `${cap(W_.nick)} and ${L_.nick} have fought it out at sea. ${cap(L_.nick)} limped away with half ${L_.fem ? 'her' : 'his'} men; ${W_.nick} is boasting in every tavern.`, win);
      }
      out.push({ kind: 'fight', win, lose, sunk, rank: rl });
    }
  }
  // a navy catches a captain (the weaker the more exposed); one a day at most
  order = standing(st);
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i]; if (protect.has(id)) continue;
    if (rng() < W.navy.chance * (1 + W.navy.lowK * i / Math.max(1, order.length - 1))) {
      const nat = NAVIES[Math.floor(rng() * NAVIES.length)], c = captain(st, id);
      fall(st, id, day, nat, i + 1, out);
      news(st, day, `${navy(nat)} has run down the ${c.ship}: ${c.name}, known as ${c.nick}, ${rng() < 0.5 ? 'was hanged at the yardarm' : 'went down with the ship'}.`, id);
      break;
    }
  }
  // vacant places, lairs that follow the ranks (the most feared in perilous seas), ships that follow the renown
  out.push(...fillVacancies(st, day, rngFor(w.seed, `nc${w.serial}`), tierOf));
  order = standing(st);
  // (a captain moves up into perilous seas from the top places; the one he displaces is at least LAIR_GAP places
  // below the line, so two neighbours trading places do not trade lairs back and forth)
  const top = ZONE_TIERS[3].lords.length;
  const low = order.find((id, i) => i < top && !protect.has(id) && tierOf(st.lords[id].lair) !== 3);
  const high = [...order].reverse().find((id, i) => order.length - 1 - i >= top + LAIR_GAP && !protect.has(id) && tierOf(st.lords[id].lair) === 3);
  if (low && high) {
    const a = st.lords[low], b = st.lords[high];
    [a.lair, b.lair] = [b.lair, a.lair];
    deed(a, day, 'moved to a lair in perilous seas', 1);
    out.push({ kind: 'lair', up: low, down: high });
  }
  for (const id of order) {
    if (protect.has(id)) continue;
    const e = st.lords[id], t = shipFor(e.peak ?? e.fame, tierOf(e.lair));
    if (t === e.type) continue;
    const up = classOf(t) > classOf(e.type) || LORD_LADDER.findIndex(x => x[1] === t) > LORD_LADDER.findIndex(x => x[1] === e.type);
    e.type = t;
    if (up) { deed(e, day, `now sails ${an(shipType(t))} ${shipType(t).toLowerCase()}`, 1); out.push({ kind: 'ship', id, type: t }); }
  }
  // the world's churn never hands the player the first place: the new leader rallies the crews of the fallen
  if (rankBefore > 1 && playerRank(st) === 1 && order.length) {
    const e = st.lords[order[0]];
    e.fame = round1(Math.max(e.fame, playerFame(st) + W.guardMargin)); e.peak = Math.max(e.peak, e.fame);
    out.push({ kind: 'guard', id: order[0] });
  }
  w.day = day;
  return out;
}

// creates or completes the board. Old save (captains without a renown of their own and no state.lordsWorld): the
// captains beaten by the player are replaced, and the others catch up the renown of the years already sailed
// (LORD_WORLD.migrate), never past the player. Returns { created, migrated }.
export function ensureBoard(st, today, { seed, age = 24, tierOf } = {}) {
  st.lords ||= {};
  const old = !st.lordsWorld && Object.keys(st.lords).length > 0;
  const created = !st.lordsWorld;
  const w = st.lordsWorld ||= { v: 1, seed: (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0, day: today, serial: 0, adj: 0, news: [], seen: null, rank: 0, leader: null };
  w.news ||= []; w.serial ||= 0; w.adj ||= 0; w.day ??= today; w.seen ??= null;
  for (const l of PIRATE_LORDS) {
    const e = st.lords[l.id] ||= { defeated: false };
    e.fame ??= l.fame; e.peak ??= Math.max(e.fame, l.fame); e.type ||= l.type; e.since ??= 0;
    if (e.defeated) { e.fameAt ??= l.fame; e.rankAt ??= l.id === PIRATE_LORDS[0].id ? 1 : undefined; e.dayNum ??= e.date ? e.date.year * 372 + e.date.month * 31 + e.date.day : today; }
  }
  let migrated = false;
  if (old) {
    const pf = playerFame(st), below = new Set(standing(st).filter(id => st.lords[id].fame < pf));
    const days = Math.min(W.migrate.maxDays, Math.max(0, Math.round((age - 24) * W.migrate.perYear)));
    const order = standing(st), G = W.gain;
    order.forEach((id, i) => {
      const e = st.lords[id];
      const g = G.base * (1 + G.rankK * (order.length - 1 - i) / Math.max(1, order.length - 1)) * days;
      e.fame = round1(e.fame + g);
      if (below.has(id)) e.fame = Math.min(e.fame, Math.max(0, pf - 1));
      e.peak = Math.max(e.peak, e.fame);
    });
    migrated = true;
  }
  const filled = fillVacancies(st, today, rngFor(w.seed, `nc${w.serial}`), tierOf);
  if (created) { w.rank = playerRank(st); w.leader = standing(st)[0] || null; }
  return { created, migrated, filled };
}
