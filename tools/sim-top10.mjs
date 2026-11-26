// sim-top10 — pure-node career simulator for the Top 10 pirate captains (no browser). Plays player profiles over a
// whole career against the living board (src/game/lordsBoard.js), or against the former static board (--baseline:
// fixed renowns, a beaten captain is struck off and never replaced, no renown lost on a misfortune), and reports
// when each profile becomes n° 1, how often the player sees ranks move, and the turnover of captains.
// Usage: node tools/sim-top10.mjs [--baseline] [--flat] [--runs 60] [--seed 1] [--profile average] [--trace]
//
// Assumptions (derived from the code's tuning where it exists, otherwise stated here):
// - Clock: one calendar day = 240 s at sea (REAL_SECONDS_PER_DAY); 80 % of play time has the sea clock running
//   (ports, duels, chart and menus stop it), so 12 sea days per hour; each port call adds 4 hours ashore (PORT_HOURS),
//   3 calls an hour. A share-out (career.divide) skips 90 days; prison 45–90 days (CAPTIVITY); the board counts at
//   most LORD_WORLD.jumpDays of any such jump.
// - Age: one year per AGE_YEAR.seaDays (9) days at sea, days ashore at 365 a year; retirement at AGEING.retireAge or
//   when health (100 − 5/year beyond 34 − 9/wound) falls to zero. A shipwreck and a lost duel are wounds.
// - Renown sources at the rates of each profile (per hour of play, Poisson): prizes, missions done, treasures, Top 10
//   captains beaten (that rate ramps from 0.3× to 1.7× its mean over the career: an early sloop cannot take on a
//   full-crewed Top 10 ship; --flat: a constant rate, to see how much the result depends on it); ranks follow RANK_MERIT with merit 0.9 per prize and 2.5 per mission for the main nation, 30 %
//   of that for a second one.
// - Which captain the player beats: only those whose lair is on the trade routes (sea tier II) until the profile is
//   ready for perilous seas (`perilFrom`, share of the career); then any. The average player picks at random among
//   them, the hunter the most feared, the peaceful one the weakest.
import { PIRATE_LORDS, AGEING, LORD_WORLD } from '../src/data/fortune.js';
import { ZONE_TIERS } from '../src/data/seaZones.js';
import { RANK_MERIT, AGE_YEAR } from '../src/game/career.js';
import { ensureBoard, dayStep, standing, playerRank, playerFame, downfall, captain, succession } from '../src/game/lordsBoard.js';
import { mulberry32 } from '../src/core/rng.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASELINE = process.argv.includes('--baseline'), FLAT = process.argv.includes('--flat'), TRACE = process.argv.includes('--trace');
const RUNS = +arg('--runs', 60), SEED0 = +arg('--seed', 1), ONLY = arg('--profile', null);

export const PROFILES = {
  average:  { captures: 2.4, missions: 1.1, treasures: 0.14, lords: 0.22, perilFrom: 0.4, pick: 'random', shipwreck: 0.1, prison: 0.07, duelLost: 0.05, shareEvery: 2.2 },
  hunter:   { captures: 3.0, missions: 0.5, treasures: 0.2, lords: 0.4, perilFrom: 0.25, pick: 'top', shipwreck: 0.14, prison: 0.08, duelLost: 0.08, shareEvery: 2.5 },
  peaceful: { captures: 0.4, missions: 1.8, treasures: 0.1, lords: 0.03, perilFrom: 0.6, pick: 'low', shipwreck: 0.04, prison: 0.03, duelLost: 0.02, shareEvery: 2 },
};
const SEA_DAYS_H = 12, PORT_DAYS_H = 3 * 4 / 24, STEP_H = 1 / SEA_DAYS_H;   // one step = one sea day
const rankOf = m => { let r = 0; for (let i = 0; i < RANK_MERIT.length; i++) if (m >= RANK_MERIT[i]) r = i; return r; };
const tierOfLair = lair => +String(lair).slice(1);   // abstract lairs "t2" / "t3"

function lairsFresh(st) {   // ranks 1–4 in perilous seas, 5–10 on the trade routes, as pirateLords.ensure() does
  PIRATE_LORDS.forEach((l, i) => { (st.lords[l.id] ||= { defeated: false }).lair = ZONE_TIERS[3].lords.includes(i + 1) ? 't3' : 't2'; });
}

// former static board: fixed renowns, beaten captains struck off
const baseline = {
  fame: st => { let f = playerFame({ ...st, lords: {}, lordsWorld: null }); for (const l of PIRATE_LORDS) if (st.lords[l.id].defeated) f += 40 + l.fame * 0.5; return f; },
  standing: st => PIRATE_LORDS.filter(l => !st.lords[l.id].defeated).map(l => l.id),
  rank: st => 1 + PIRATE_LORDS.filter(l => !st.lords[l.id].defeated && l.fame >= baseline.fame(st)).length,
};

function run(profile, seed) {
  const P = PROFILES[profile], rnd = mulberry32(seed * 7919 + 17);
  const pois = rate => { let k = 0, L = Math.exp(-rate), p = rnd(); while (p > L) { k++; p *= rnd(); } return k; };   // events this step
  const st = { lords: {}, rank: {}, missions: [], captures: 0, treasure: { found: 0 } };
  lairsFresh(st);
  if (!BASELINE) ensureBoard(st, 0, { seed, tierOf: tierOfLair });
  let day = 0, boardDay = 0, h = 0, age = 24, wounds = 0, meritA = 0, nextShare = P.shareEvery;
  const res = { profile, n1H: null, n1Day: null, rankChanges: 0, looks: 0, lookMoves: 0, newcomers: 0, worldFalls: 0, beaten: 0, guard: 0, held: 0, track: [] };
  const rank = () => BASELINE ? baseline.rank(st) : playerRank(st);
  const rows = () => [...(BASELINE ? baseline.standing(st) : standing(st))];
  let lastRank = rank(), look = { h: 0, order: rows(), rank: lastRank };
  const health = () => 100 - Math.max(0, age - AGEING.healthAgeFrom) * AGEING.healthPerYear - wounds * AGEING.healthPerWound;
  const tick = days => {
    const n = Math.min(days, LORD_WORLD.jumpDays);
    for (let i = 0; i < n; i++) {
      boardDay++;
      if (BASELINE) continue;
      const ev = dayStep(st, boardDay, { tierOf: tierOfLair });
      for (const e of ev) { if (e.kind === 'newcomer') res.newcomers++; if (e.kind === 'fall') res.worldFalls++; if (e.kind === 'guard') res.guard++; }
    }
    day += days;
  };
  const check = () => {
    const r = rank();
    if (r !== lastRank) { res.rankChanges++; lastRank = r; }
    if (r === 1 && res.n1H == null) { res.n1H = h; res.n1Day = day; }
  };
  while (age < AGEING.retireAge && health() > 0) {
    h += STEP_H; age += 1 / AGE_YEAR.seaDays + PORT_DAYS_H * STEP_H / AGE_YEAR.landDays;
    tick(1);
    const prog = Math.min(1, (age - 24) / (AGEING.retireAge - 24 - 3));   // share of the career already behind
    const caps = pois(P.captures * STEP_H), mis = pois(P.missions * STEP_H);
    st.captures += caps; for (let i = 0; i < mis; i++) st.missions.push({ status: 'done' });
    meritA += caps * 0.9 + mis * 2.5;
    st.rank = { a: rankOf(meritA), b: rankOf(meritA * 0.3) };
    st.treasure.found += pois(P.treasures * STEP_H);
    for (let k = pois(P.lords * (FLAT ? 1 : 0.3 + 1.4 * prog) * STEP_H); k > 0; k--) {   // a bigger ship later in the career
      const ids = (BASELINE ? baseline.standing(st) : standing(st)).filter(id => prog >= P.perilFrom || tierOfLair(st.lords[id].lair) !== 3);
      if (!ids.length) break;
      const fame = id => BASELINE ? PIRATE_LORDS.find(l => l.id === id).fame : st.lords[id].fame;
      const sorted = ids.sort((a, b) => fame(b) - fame(a));
      const id = P.pick === 'top' ? sorted[0] : P.pick === 'low' ? sorted[sorted.length - 1] : sorted[Math.floor(rnd() * sorted.length)];
      const e = st.lords[id], order = BASELINE ? baseline.standing(st) : standing(st);
      Object.assign(e, { defeated: true, fameAt: fame(id), rankAt: order.indexOf(id) + 1, dayNum: boardDay });
      if (!BASELINE) succession(st, id, e.rankAt, boardDay);
      res.beaten++;
    }
    if (rnd() < P.duelLost * STEP_H) wounds++;
    if (rnd() < P.shipwreck * STEP_H) { wounds++; if (!BASELINE) downfall(st, 'shipwreck'); }
    if (rnd() < P.prison * STEP_H) { if (!BASELINE) downfall(st, 'prison'); const d = 45 + Math.floor(rnd() * 46); age += d / AGE_YEAR.landDays; tick(d); }
    if (h >= nextShare) { nextShare += P.shareEvery; age += 90 / AGE_YEAR.landDays; tick(90); }
    check();
    res.track.push([h, BASELINE ? baseline.fame(st) : playerFame(st), BASELINE ? Math.max(0, ...baseline.standing(st).map(id => PIRATE_LORDS.find(l => l.id === id).fame)) : st.lords[standing(st)[0]].fame]);
    if (res.n1H != null && rank() === 1) res.held += STEP_H;
    if (h - look.h >= 0.5) {   // the player opens the Ledger every half hour: rows that moved since the last look
      const now = rows(), was = new Map(look.order.map((id, i) => [id, i]));
      let moves = now.filter((id, i) => !was.has(id) || was.get(id) !== i).length + (rank() !== look.rank ? 1 : 0);
      res.looks++; res.lookMoves += moves; look = { h, order: now, rank: rank() };
    }
    if (TRACE && Math.abs(h % 1) < STEP_H) console.log(`h${h.toFixed(0).padStart(3)} day ${String(day).padStart(4)} age ${age.toFixed(1)} fame ${BASELINE ? baseline.fame(st) : playerFame(st)} rank ${rank()} leader ${BASELINE ? '-' : `${captain(st, standing(st)[0]).nick} ${Math.round(st.lords[standing(st)[0]].fame)}`}`);
  }
  res.at = fr => res.track[Math.min(res.track.length - 1, Math.floor(fr * res.track.length))];
  res.hours = h; res.days = day; res.endAge = age;
  res.endFame = BASELINE ? baseline.fame(st) : playerFame(st);
  res.leaderFame = BASELINE ? Math.max(0, ...baseline.standing(st).map(id => PIRATE_LORDS.find(l => l.id === id).fame)) : st.lords[standing(st)[0]]?.fame || 0;
  return res;
}

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const f1 = x => (Number.isFinite(x) ? x.toFixed(1) : '—'), f0 = x => (Number.isFinite(x) ? Math.round(x) : '—');
console.log(`sim-top10 · ${BASELINE ? 'BASELINE (former static board)' : 'living board'}${FLAT ? ' · flat rate of captains beaten' : ''} · ${RUNS} careers per profile, seeds ${SEED0}…${SEED0 + RUNS - 1}`);
console.log('profile   | career h | n°1 reached | n°1 hour p10/med/p90 | % of career med (all runs, never = ∞) | among those who reach | calendar day med | rank changes/h | moves per Ledger look | newcomers | world falls | beaten | renown player/leader at 40 %, 67 %, 100 % of career');
for (const pr of Object.keys(PROFILES)) {
  if (ONLY && pr !== ONLY) continue;
  const rs = []; for (let i = 0; i < RUNS; i++) rs.push(run(pr, SEED0 + i));
  const got = rs.filter(r => r.n1H != null), H = got.map(r => r.n1H), frac = got.map(r => r.n1H / r.hours * 100);
  const m = k => rs.reduce((a, r) => a + r[k], 0) / rs.length;
  console.log(`${pr.padEnd(9)} | ${f1(m('hours')).padStart(8)} | ${String(got.length).padStart(3)}/${RUNS}     | ${f1(q(H, 0.1))} / ${f1(q(H, 0.5))} / ${f1(q(H, 0.9))}`.padEnd(64)
    + ` | ${(v => (v > 100 ? 'never' : `${f0(v)}%`))(q(rs.map(r => (r.n1H ?? 1e9) / r.hours * 100), 0.5))}`
    + ` | ${f0(q(frac, 0.5))}% (p10 ${f0(q(frac, 0.1))}%) | ${f0(q(got.map(r => r.n1Day), 0.5))} | ${(m('rankChanges') / m('hours')).toFixed(2)} | ${(m('lookMoves') / Math.max(1, m('looks'))).toFixed(2)} | ${f1(m('newcomers'))} | ${f1(m('worldFalls'))} | ${f1(m('beaten'))} | ${[0.4, 0.67, 1].map(fr => `${f0(q(rs.map(r => r.at(fr)[1]), 0.5))}/${f0(q(rs.map(r => r.at(fr)[2]), 0.5))}`).join(' ')}`);
}
