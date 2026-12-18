// Captain's profile (game.profile): the playing style of the current career, counted on events, shown as a radar in
// the Ledger (src/ui/registry.js), on the end-of-career sheet and in the roll of honour (src/game/retirement.js,
// src/ui/menu.js), and repeated by the tavern (src/game/living.js). Purely descriptive: no effect on play.
// Tables: src/data/profile.js (axes, weights, archetypes, talk).
// State (saved with the career): state.profile = { v: 1, pts: { axis: points }, n: { deed: count }, seeded? }.
//   Saves without it are seeded once on loading from what the state already records (prizes, missions, treasures,
//   Top 10 captains defeated, towns taken); later deeds are counted on events.
// Events counted: 'ship:sunk' / 'ship:struck' (an enemy beaten by gunfire) · 'boarding:end' (a ship carried) ·
//   'landbattle:end' (a town taken) · 'career:mission' done · 'trade' (a sale at a profit) · 'discovery:found' ·
//   'treasure:dug' · 'lord:defeated' · any 'salvage:*' (salvage axis) and 'creature:*' event whose payload has
//   { killed | defeated | result: 'win'|'victory'|'killed' } or whose name ends ':killed' / ':defeated' (hunt axis).
//   Other systems may also call game.profile.note(axis, points, deed?).
// API: note(axis, pts, deed?) · summary() → { total, shares: [{ id, name, what, pts, share }], arch: { key, name, line },
//   top } · archetypeOf(pts) (pure) · radarSvg(summary, opts) (pure, inline SVG) · debug.set(axis, pts) / reset()
// Event: 'profile:archetype' { key, name, from } when the dominant archetype changes.
import { PROFILE_AXES, PROFILE_AXIS_IDS, PROFILE_WEIGHTS as W, PROFILE_RULES, ARCHETYPES } from '../data/profile.js';

const num = v => (Number.isFinite(+v) ? +v : 0);
export const emptyProfile = () => ({ v: 1, pts: {}, n: {} });

// clean whatever a save holds
export function cleanProfile(p) {
  const out = emptyProfile();
  if (!p || typeof p !== 'object') return out;
  for (const id of PROFILE_AXIS_IDS) { const v = num(p.pts?.[id]); if (v > 0) out.pts[id] = v; }
  if (p.n && typeof p.n === 'object') for (const [k, v] of Object.entries(p.n)) if (num(v) > 0) out.n[k] = num(v);
  if (p.seeded) out.seeded = true;
  return out;
}

// the archetype of a set of points (pure)
export function archetypeOf(pts = {}) {
  const ranked = PROFILE_AXIS_IDS.map(id => [id, num(pts[id])]).sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  if (total < PROFILE_RULES.minPoints) return { key: 'untried', ...ARCHETYPES.untried };
  const [a, b] = ranked, sa = a[1] / total, sb = b[1] / total;
  if (sa < PROFILE_RULES.balanced) return { key: 'balanced', ...ARCHETYPES.balanced };
  if (sb < sa * PROFILE_RULES.blend) return { key: a[0], ...ARCHETYPES[a[0]] };
  const pair = [a[0], b[0]].sort((x, y) => PROFILE_AXIS_IDS.indexOf(x) - PROFILE_AXIS_IDS.indexOf(y)).join('+');
  return ARCHETYPES[pair] ? { key: pair, ...ARCHETYPES[pair] } : { key: a[0], ...ARCHETYPES[a[0]] };
}

export function summarise(pts = {}) {
  const total = PROFILE_AXIS_IDS.reduce((s, id) => s + num(pts[id]), 0);
  const shares = PROFILE_AXES.map(a => ({ ...a, pts: num(pts[a.id]), share: total ? num(pts[a.id]) / total : 0 }));
  const top = [...shares].sort((x, y) => y.pts - x.pts)[0];
  return { total, shares, arch: archetypeOf(pts), top: total ? top : null };
}

// radar of the shares, inline SVG (scaled on the leading axis, so a style reads even when spread)
export function radarSvg(sum, { size = 220, labels = true, cls = '' } = {}) {
  const n = sum.shares.length, c = size / 2, R = size * (labels ? 0.33 : 0.44);
  const max = Math.max(0.0001, ...sum.shares.map(s => s.share));
  const pt = (i, r) => { const t = -Math.PI / 2 + i * 2 * Math.PI / n; return [c + Math.cos(t) * r, c + Math.sin(t) * r]; };
  const poly = r => sum.shares.map((_, i) => pt(i, r).map(v => v.toFixed(1)).join(',')).join(' ');
  const rings = [0.25, 0.5, 0.75, 1].map(f => `<polygon points="${poly(R * f)}" class="pr-ring"/>`).join('');
  const spokes = sum.shares.map((_, i) => { const [x, y] = pt(i, R); return `<line x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="pr-spoke"/>`; }).join('');
  const shape = sum.total ? `<polygon points="${sum.shares.map((s, i) => pt(i, R * Math.max(0.04, s.share / max)).map(v => v.toFixed(1)).join(',')).join(' ')}" class="pr-shape"/>` : '';
  const lab = labels ? sum.shares.map((s, i) => {
    const [x, y] = pt(i, R + size * 0.075), anchor = Math.abs(x - c) < 4 ? 'middle' : x < c ? 'end' : 'start';
    return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${anchor}" class="pr-lbl${s.pts ? '' : ' nil'}">${s.name}</text>`;
  }).join('') : '';
  return `<svg class="pr-radar ${cls}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Your style at sea">${rings}${spokes}${shape}${lab}</svg>`;
}

const WIN = new Set(['win', 'won', 'victory', 'killed', 'slain', 'defeated', 'success']);
export class Profile {
  constructor(game) {
    this.game = game;
    const ev = game.events;
    ev.on('game:new', () => { game.state.profile = { ...emptyProfile(), seeded: true }; this._arch = 'untried'; });
    ev.on('game:loaded', () => { this.ensure(); this._arch = this.summary().arch.key; });
    const foe = s => s && !s.isPlayer;
    ev.on('ship:sunk', ({ ship } = {}) => { if (foe(ship)) this.note('gunnery', W.sunk, 'sunk'); });
    ev.on('ship:struck', ({ ship } = {}) => { if (foe(ship)) this.note('gunnery', W.struck, 'struck'); });
    ev.on('boarding:end', ({ result } = {}) => { if (result && result !== 'defeat') this.note('boarding', W.boarded, 'boarded'); });
    ev.on('landbattle:end', ({ result } = {}) => { if (result?.winner === 'player') this.note('boarding', W.town, 'towns'); });
    ev.on('career:mission', ({ status } = {}) => { if (status === 'done') this.note('missions', W.mission, 'missions'); });
    ev.on('trade', d => { if (d?.side === 'sell' && d.profit > 0) this.note('trade', Math.min(W.saleMax, W.sale + d.profit / W.profitPer), 'sales'); });
    ev.on('discovery:found', () => this.note('explore', W.discovery, 'charted'));
    ev.on('treasure:dug', () => this.note('explore', W.treasure, 'treasures'));
    ev.on('lord:defeated', () => this.note('hunt', W.lord, 'lords'));
    // hooks for systems built elsewhere (wrecks, sea creatures): any 'salvage:*' / 'creature:*' event
    ev.onAny?.((name, d) => {
      if (name.startsWith('salvage:')) { if (d?.result !== 'fail' && d?.ok !== false && !/:(start|fail|lost|sighted|wreck)$/.test(name)) this.note('salvage', num(d?.points) || W.salvage, 'wrecks'); }
      else if (name.startsWith('creature:')) {
        if (/:(killed|defeated|slain)$/.test(name) || d?.killed || d?.defeated || WIN.has(d?.result)) this.note('hunt', num(d?.points) || W.creature, 'creatures');
      }
    });
    this.debug = {
      set: (axis, v) => { if (!PROFILE_AXIS_IDS.includes(axis)) return false; this.ensure().pts[axis] = Math.max(0, num(v)); this._check(); return true; },
      reset: () => { game.state.profile = { ...emptyProfile(), seeded: true }; this._arch = 'untried'; return true; },
    };
  }
  ensure() {
    const st = this.game.state;
    const had = st.profile && typeof st.profile === 'object';
    st.profile = cleanProfile(st.profile);
    if (!had && !st.profile.seeded) this._seed(st);
    st.profile.seeded = true;
    return st.profile;
  }
  // an older save: what the state already records
  _seed(st) {
    const p = st.profile, add = (k, v, d) => { if (v > 0) { p.pts[k] = (p.pts[k] || 0) + v; p.n[d] = (p.n[d] || 0) + Math.round(v); } };
    const lords = Object.values(st.lords || {}).filter(e => e?.defeated).length;
    add('gunnery', num(st.captures) * W.sunk, 'prizes');
    add('missions', (st.missions || []).filter(m => m?.status === 'done').length * W.mission, 'missions');
    add('explore', num(st.treasure?.found) * W.treasure, 'treasures');
    add('hunt', lords * W.lord, 'lords');
    add('boarding', num(st.landBattles?.won) * W.town, 'towns');
  }
  note(axis, pts = 1, deed) {
    if (!PROFILE_AXIS_IDS.includes(axis) || !(num(pts) > 0)) return;
    const p = this.ensure();
    p.pts[axis] = Math.round(((p.pts[axis] || 0) + num(pts)) * 100) / 100;
    if (deed) p.n[deed] = (p.n[deed] || 0) + 1;
    this._check();
  }
  _check() {
    const a = this.summary().arch;
    if (this._arch !== undefined && a.key !== this._arch) {
      const from = this._arch; this._arch = a.key;
      this.game.events.emit('profile:archetype', { key: a.key, name: a.name, from });
    } else this._arch = a.key;
  }
  summary() { return summarise(this.game.state.profile?.pts || this.ensure().pts); }
}
