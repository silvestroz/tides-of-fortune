// Photo: the P key takes a picture of the 3D view, saved to the player's downloads, to share with the captain's feed.
// The picture is copied INSIDE the frame that drew it: the renderer keeps preserveDrawingBuffer off for players, so
// the canvas cannot be read once the frame is presented. Game.frame() calls photo.frame() before rendering (reads the
// key) and photo.grab() right after rendering, only while a picture is pending: no per-frame cost otherwise.
// What the picture holds: the 3D view alone (the HUD is DOM, never in it), scaled down to PHOTO.maxSide, with a small
// signature in the bottom right corner (the game's name, the captain, the in-game date; Options “Picture signature”,
// settings.photoSign, on by default). JPEG, quality PHOTO.quality (lowered if the file is above PHOTO.maxBytes).
// Where P works: the modes of PHOTO.modes (sea, port stage, duel, land battle, sneaking), never with a menu, the
// journal, the leave sheet or a text field in front (the chart, Ledger and hold use mode 'map': no picture there).
// Feedback: a white flash, the shutter sound ('ui:shutter'), a slip on the right with the picture, its file name and
// the next step (“Share with the captain's feed”: opens the share sheet over the pause menu), gone after PHOTO.slipS
// or as soon as a sheet, the chart or another scene opens; the journal records it.
// API: new Photo(game) → game.photo · frame() · grab() · request() (take one at the next frame) · canTake() ·
//   last { file, w, h, bytes, blob, url } · slip (element or null)
// Emits 'photo:taken' { file, w, h, bytes }.
import { PHOTO, photoFileName, gameDateLabel } from '../data/feed.js';
import { withNick } from '../core/i18n.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Photo {
  constructor(game) {
    this.game = game;
    this.pending = false;
    this.busy = false;
    this.last = null;
    this.slip = null;
    this._slipT = 0;
    // the slip makes way for the chart, the hold, the journal, the menus and any change of scene
    game.events.on('ui:pause', e => { if (e?.paused) this.hideSlip(); });
    game.events.on('state:change', () => this.hideSlip());
  }

  canTake() {
    const g = this.game, h = g.hud;
    if (!PHOTO.modes.includes(g.mode) || h?.menu?.isOpen || h?.toasts?.journal?.isOpen || g.leaveGuard?.isOpen) return false;
    const a = document.activeElement;
    return !(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable));
  }

  request() { if (!this.busy) this.pending = true; }

  // before the render: the key (a mnemonic key, read through input.pressedKey like M, F, B…)
  frame() {
    if (this.game.input.pressedKey('p') && this.canTake()) this.request();
  }

  // right after the render, in the same task: the drawing buffer still holds this frame
  grab() {
    this.pending = false;
    const g = this.game, src = g.renderer.domElement;
    const W = src.width, H = src.height;
    if (!W || !H) return;
    const k = Math.min(1, PHOTO.maxSide / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    this.busy = true;
    this._flash();
    g.audio?.play?.('ui:shutter');
    if (g.settings?.photoSign !== false) this._sign(ctx, w, h);
    const file = photoFileName(this._captain(), new Date());
    const done = blob => {
      this.busy = false;
      if (!blob) { g.events.emit('notify', { text: 'The picture could not be saved.', kind: 'bad' }); return; }
      if (this.last?.url) URL.revokeObjectURL(this.last.url);
      this.last = { file, w, h, bytes: blob.size, blob, url: URL.createObjectURL(blob) };
      this._download(this.last.url, file);
      this._showSlip();
      g.hud?.toasts?.record?.(`Picture saved to your downloads: ${file}.`, 'good', 'good');
      g.events.emit('photo:taken', { file, w, h, bytes: blob.size });
    };
    c.toBlob(b => {
      if (b && b.size > PHOTO.maxBytes) c.toBlob(done, 'image/jpeg', PHOTO.fallbackQuality);
      else done(b);
    }, 'image/jpeg', PHOTO.quality);
  }

  _captain() {
    const n = this.game.state?.name;
    return n && n !== 'Captain' ? n : '';
  }

  // the signature: the game's name in its title face, the captain and the in-game date under it, bottom right,
  // over a soft dark corner (readable on sky, sea or sails)
  _sign(ctx, w, h) {
    const s = this.game.state || {}, u = h / 100, pad = 2.6 * u;
    const who = this._captain() ? `Captain ${withNick(this._captain(), s.nickname)}` : '';
    const line = [who, gameDateLabel(s.date)].filter(Boolean).join(' · ');
    const title = 'Tides of Fortune';
    ctx.save();
    const fT = `${(3.4 * u).toFixed(1)}px "IM Fell English SC", Georgia, serif`, fL = `italic ${(1.85 * u).toFixed(1)}px Spectral, Georgia, serif`;
    ctx.font = fT; const tw = ctx.measureText(title).width;
    ctx.font = fL; const lw = line ? ctx.measureText(line).width : 0;
    const bw = Math.max(tw, lw), x = w - pad, yL = h - pad, yT = line ? yL - 2.6 * u : yL;
    const g = ctx.createRadialGradient(w, h, 0, w, h, bw * 1.25 + pad);
    g.addColorStop(0, 'rgba(20,12,6,0.62)'); g.addColorStop(0.6, 'rgba(20,12,6,0.38)'); g.addColorStop(1, 'rgba(20,12,6,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 0.6 * u; ctx.shadowOffsetY = 0.15 * u;
    ctx.font = fT;
    const gold = ctx.createLinearGradient(0, yT - 3 * u, 0, yT);
    gold.addColorStop(0, '#fff5cf'); gold.addColorStop(0.45, '#f1d68a'); gold.addColorStop(0.6, '#c99a43'); gold.addColorStop(1, '#e9c97a');
    ctx.fillStyle = gold; ctx.fillText(title, x, yT);
    if (line) { ctx.font = fL; ctx.fillStyle = '#f3e6c4'; ctx.fillText(line, x, yL); }
    ctx.restore();
  }

  _download(url, file) {
    const a = document.createElement('a');
    a.href = url; a.download = file; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
  }

  _flash() {
    const el = this._flashEl ||= Object.assign(document.createElement('div'), { className: 'photo-flash' });
    if (!el.isConnected) (this.game.uiRoot || document.body).appendChild(el);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  _showSlip() {
    const g = this.game, L = this.last;
    this.slip?.remove();
    clearTimeout(this._slipT);
    const el = this.slip = document.createElement('div');
    el.className = 'photo-slip tof-parch interactive';
    el.setAttribute('role', 'status');
    el.innerHTML = `<img class="ps-img" src="${L.url}" alt="" width="${L.w}" height="${L.h}"/>
      <div class="ps-title">Picture saved to your downloads</div>
      <div class="ps-file">${esc(L.file)}</div>
      <button class="btn" data-act="share">Share with the captain’s feed</button>`;
    el.querySelector('[data-act="share"]').addEventListener('click', () => this.share());
    (g.uiRoot || document.body).appendChild(el);
    let hover = false;
    el.addEventListener('mouseenter', () => { hover = true; });
    el.addEventListener('mouseleave', () => { hover = false; arm(); });
    const arm = () => { clearTimeout(this._slipT); this._slipT = setTimeout(() => { if (!hover) this.hideSlip(); }, PHOTO.slipS * 1000); };
    arm();
  }

  hideSlip() {
    const el = this.slip; if (!el) return;
    this.slip = null; clearTimeout(this._slipT);
    el.classList.add('out'); setTimeout(() => el.remove(), 400);
  }

  // the share sheet over the pause menu (the game waits while the player writes the mail)
  share() {
    const m = this.game.hud?.menu; if (!m) return;
    this.hideSlip();
    if (!m.isOpen) m.open('pause');
    m._go('share');
  }
}
