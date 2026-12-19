// Top band (UI zones, lot C): the one level-3 place of the screen, top centre under the goal line (--band-top, hud.css).
// One occupant at a time: the major banner (toasts.js), a celebration at sea (celebrations.js), or the shoal alert
// (shoalAlert.js), which takes the band over whatever holds it (the occupant is held, its clock stopped, and comes back).
// The prompt rail (B > F > V, hud.css .prompt-rail) sits under the band: when the band is occupied the rail steps under
// its occupant; free, it goes back to its own place (3.4em, or 8.5em under the resource band: .prompt-rail.low).
// Layout is read once per change (claim, release, alert, rail low), synchronously, never every frame; offsetTop/offsetHeight are
// used so that an entry animation (transform) does not skew the measure; the 0.9em gap absorbs the pop-in overshoot.
// API (game.hud.band): claim(owner, el) · release(owner) · alert(el | null) · alertOn · owner · occupied · layout()
export class TopBand {
  constructor(game, hudEl) {
    this.game = game; this.hudEl = hudEl;
    this.rail = hudEl.querySelector('.prompt-rail');
    this.owner = null; this.el = null; this.alertEl = null;
  }
  get alertOn() { return !!this.alertEl; }
  get occupied() { return !!(this.owner || this.alertEl); }
  claim(owner, el) { this.owner = owner; this.el = el; this.layout(); }
  release(owner) { if (this.owner !== owner) return; this.owner = null; this.el = null; this.layout(); }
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
