// Top band (UI zones, lot C; one queue, lot B): the one level-3 place of the screen, top centre under the goal line
// (--band-top, hud.css), and the one queue that decides what goes there.
// Occupants: the major banner (toasts.js), a celebration at sea of any level (celebrations.js), the shoal alert
// (shoalAlert.js). One at a time.
// Queue: each producer registers a source, a function giving the arrival time of the next item it would show now (or
// null); mayShow(owner) is true when the band is free, the gap after the last occupant has passed, no level-4 panel is
// up, and no other source holds an older item. So banners and celebrations are told strictly in the order they came,
// whatever module they belong to (the celebrations keep their own story order among the events of one moment).
// The shoal alert is a state, not a message: it takes the band over whatever holds it (the occupant is held, its clock
// stopped, and comes back) and nothing new starts meanwhile.
// Level 4 (the reward panel, rewards.js busy): suspends levels 2 and 3 — the band starts nothing and its occupant is
// held; the toasts are held too (toasts.js asks `suspended`).
// The prompt rail (B > F > V, hud.css .prompt-rail) sits under the band: when the band is occupied the rail steps under
// its occupant; free, it goes back to its own place (3.4em, or 8.5em under the resource band: .prompt-rail.low).
// Layout is read once per change (claim, release, alert, rail low), synchronously, never every frame; offsetTop /
// offsetHeight are used so that an entry animation (transform) does not skew the measure; the 0.9em gap absorbs the
// pop-in overshoot.
// API (game.hud.band): source(owner, fn, { ownGap }) · mayShow(owner) · claim(owner, el) · release(owner) · alert(el | null) ·
//   alertOn · suspended · owner · occupied · layout()
export const BAND_GAP = 450;   // ms between two occupants
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
// arrival time of an item of the queue, always later than the one before: the browser's clock ticks every 0.1 ms, and
// two items of the same tick would go in the order of the modules instead of their own
let _last = 0;
export const arrival = () => (_last = Math.max(now(), _last + 0.001));

export class TopBand {
  constructor(game, hudEl) {
    this.game = game; this.hudEl = hudEl;
    this.rail = hudEl.querySelector('.prompt-rail');
    this.owner = null; this.el = null; this.alertEl = null;
    this.sources = {}; this._own = {}; this._gapT = 0;
  }
  get alertOn() { return !!this.alertEl; }
  get occupied() { return !!(this.owner || this.alertEl); }
  // level 4 on screen or due: the reward panel (rewards.js)
  get suspended() { return !!this.game.rewards?.busy; }
  // ownGap: the source keeps its own gap between its items (celebrations, on their own clock): no band gap for it
  source(owner, fn, { ownGap = false } = {}) { this.sources[owner] = fn; this._own[owner] = ownGap; }
  mayShow(owner) {
    if (this.owner || this.alertEl || this.suspended || (!this._own[owner] && now() < this._gapT)) return false;
    const mine = this.sources[owner]?.();
    if (mine == null) return true;
    for (const k in this.sources) {
      if (k === owner) continue;
      const t = this.sources[k]();
      if (t != null && t < mine) return false;
    }
    return true;
  }
  claim(owner, el) { this.owner = owner; this.el = el; this.layout(); }
  release(owner) { if (this.owner !== owner) return; this.owner = null; this.el = null; this._gapT = now() + BAND_GAP; this.layout(); }
  alert(el) { if ((el || null) === this.alertEl) return; this.alertEl = el || null; this.layout(); }
  layout() {
    const rail = this.rail; if (!rail) return;
    const occ = this.alertEl || this.el;
    if (!occ || !occ.isConnected) { rail.style.top = ''; return; }
    const em = parseFloat(getComputedStyle(rail).fontSize) || 13;
    const base = (rail.classList.contains('low') ? 8.5 : 3.4) * em;
    rail.style.top = `${Math.round(Math.max(base, occ.offsetTop + occ.offsetHeight + 0.9 * em))}px`;
  }
}
