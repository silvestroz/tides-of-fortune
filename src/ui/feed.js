// Captain's feed, the game side: the players' pictures chosen by the makers, shown on the title screen, and the sheet
// that tells a player how to send one. Markup for the menu (src/ui/menu.js renders it without importing this module,
// through game.feed), styles in src/ui/feed.css (also the in-game picture's flash and slip, src/ui/photo.js).
// Data: FEED.url (public/feed/feed.json, written by tools/feed-add.mjs), same origin; the large picture
// feed/<id>.jpg is loaded only when opened, the thumbnails feed/<id>-thumb.jpg lazily. The JSON is asked for once,
// in idle time after the title is shown (never while the game loads, never during a voyage). Hand-edited text:
// normalised by normalizeFeed() and escaped here, never inserted as markup.
// When it is fetched: http(s) pages only (a file:// copy shows the invitation alone); not under automation nor in
// ?shot= scenes unless ?feed=1; ?feed=0 never. A missing, broken, slow or empty feed shows the invitation to share only,
// silently.
// Screens (menu): the panel in the title (panelHtml), 'feed' = the gallery sheet (galleryHtml, a picture enlarged in a
// lightbox: ←/→, Escape, click outside), 'share' = how to send a picture (shareHtml: the two steps, the mail link,
// “Copy address”).
// API: new Feed(game) → game.feed · request() · inject(json) (tests: as if fetched) · entries · status
//   ('off' | 'idle' | 'loading' | 'ready' | 'failed') · panelHtml() · galleryHtml() · shareHtml() · bind(screen, root)
//   · open(i) / close() (lightbox) · mailInfo() · copyAddress(button)
import { FEED, normalizeFeed, mailtoUrl, gameDateLabel } from '../data/feed.js';
import { RULE } from './icons.js';
import { shipType, withNick } from '../core/i18n.js';
import { saveInfo } from '../game/save.js';
import './feed.css';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const by = e => `by Captain ${esc(withNick(e.captain, e.nickname))}`;
const realDate = d => {
  const [y, m, day] = (d || '').split('-').map(Number);
  return y ? `${day} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}` : '';
};

export class Feed {
  constructor(game) {
    this.game = game;
    this.entries = [];
    const q = game.params?.get('feed'), auto = typeof navigator !== 'undefined' && navigator.webdriver;
    const web = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
    this.status = q === '0' || (q !== '1' && (auto || game.params?.has('shot'))) ? 'off' : web ? 'idle' : 'failed';
    this.light = -1;           // picture open in the lightbox (index in entries), -1 = none
    this._root = null;
    if (typeof addEventListener !== 'undefined') addEventListener('keydown', e => this._key(e), true);
    if (game.hud?.menu?.isOpen && game.hud.menu.screen === 'title') this.request();
  }

  // once, after the title is up and the game is ready, in idle time
  request() {
    if (this.status !== 'idle') { if (this.status === 'failed') this._refresh(); return; }   // file://: the invitation at once
    this.status = 'loading';
    const idle = window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 3000 }) : f => setTimeout(f, 200);
    const go = () => (window.__ready ? setTimeout(() => idle(() => this._fetch()), FEED.idleDelay) : setTimeout(go, 500));
    go();
  }

  async _fetch() {
    let json = null;
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = setTimeout(() => ctl?.abort(), FEED.timeout);
      const r = await fetch(new URL(FEED.url, location.href), { cache: 'no-cache', signal: ctl?.signal });
      clearTimeout(t);
      if (r.ok) json = await r.json();
    } catch { json = null; }   // offline, blocked, malformed: the invitation alone
    if (this.status !== 'loading') return;   // injected meanwhile
    this.inject(json, json ? 'ready' : 'failed');
  }

  inject(json, status = 'ready') {
    this.entries = normalizeFeed(json);
    this.status = status;
    this.light = -1;
    this._refresh();
  }

  // ---------------- title panel ----------------
  panelHtml() {
    if (this.status === 'off' || this.status === 'idle' || this.status === 'loading') return '';
    const E = this.entries.slice(0, FEED.onTitle);
    if (!E.length) {
      return `<aside class="feed-panel empty" aria-label="Captain’s feed"><div class="fd-h">Captain’s feed</div>
        <p class="fd-invite">Press <span class="kc">P</span> at sea to take a picture, then send it to the makers: the finest are shown here.</p>
        <div class="fd-acts"><button class="btn" data-act="share">Share your own</button></div></aside>`;
    }
    return `<aside class="feed-panel n${E.length}" aria-label="Captain’s feed"><div class="fd-h">Captain’s feed</div>
      <div class="fd-grid">${E.map((e, i) => `<figure class="fd-cell">
        <button class="fd-th" data-act="feed-open" data-i="${i}" aria-label="${esc(e.caption || 'Picture')}, ${by(e)}"><img class="fd-img" src="${FEED.dir}${e.id}-thumb.jpg" loading="lazy" decoding="async" alt="" width="480" height="${Math.round(480 * e.h / e.w)}"/></button>
        <figcaption><span class="fd-cap">${esc(e.caption)}</span><span class="fd-by">${by(e)}</span></figcaption></figure>`).join('')}</div>
      <div class="fd-acts"><button class="btn ghost" data-act="feed">See all${this.entries.length > E.length ? ` (${this.entries.length})` : ''}</button><button class="btn" data-act="share">Share your own</button></div></aside>`;
  }

  // ---------------- gallery sheet ----------------
  galleryHtml() {
    const E = this.entries;
    const grid = E.length ? `<div class="fd-gal">${E.map((e, i) => `<figure class="fd-cell">
        <button class="fd-th" data-act="feed-open" data-i="${i}" aria-label="${esc(e.caption || 'Picture')}, ${by(e)}"><img class="fd-img" src="${FEED.dir}${e.id}-thumb.jpg" loading="lazy" decoding="async" alt="" width="480" height="${Math.round(480 * e.h / e.w)}"/></button>
        <figcaption><span class="fd-cap">${esc(e.caption)}</span><span class="fd-by">${by(e)}</span></figcaption></figure>`).join('')}</div>`
      : `<p class="fd-none">No picture yet. Yours could be the first.</p>`;
    return `<div class="sheet-wrap"><div class="sheet tof-parch feed-sheet">
      <h2>Captain’s feed</h2><div class="lede">Moments from the voyages of other captains, chosen by the makers.</div>${RULE}
      ${grid}
      <div class="actions"><button class="btn ghost" data-act="back">Back</button><button class="btn" data-act="share">Share your own</button></div>
    </div></div><div class="fd-light" hidden></div>`;
  }

  // ---------------- share sheet ----------------
  // who is writing: the captain at sea, else the saved game's captain, else nobody (the mail asks for a name)
  mailInfo() {
    const g = this.game, s = g.state || {}, p = g.player, live = g.mode !== 'menu' && s.name && s.name !== 'Captain';
    const info = live ? { captain: s.name, nickname: s.nickname || '', ship: p?.name, shipType: p ? shipType(p.type) : '', date: gameDateLabel(s.date) } : (() => {
      const i = saveInfo();
      return i ? { captain: i.name, ship: i.ship, date: gameDateLabel(i.date) } : {};
    })();
    if (g.photo?.last) info.file = g.photo.last.file;
    return info;
  }

  shareHtml() {
    const file = this.game.photo?.last?.file;
    return `<div class="sheet-wrap"><div class="sheet tof-parch share-sheet">
      <h2>Share with the captain’s feed</h2><div class="lede">Send your picture to the makers: the chosen ones are shown on the title screen, with your captain’s name.</div>${RULE}
      <ol class="sh-steps">
        <li><span class="sh-n">1</span><div><b>Your picture is in your downloads folder.</b><span>${file ? `The last one: <em class="sh-file">${esc(file)}</em>.` : `No picture yet? Press <span class="kc">P</span> at sea, in port or in a duel: it is saved there.`}</span></div></li>
        <li><span class="sh-n">2</span><div><b>Attach it to the mail that opens.</b><span>The message is written for you, but a mail link cannot attach a file: add the picture yourself, then send.</span></div></li>
      </ol>
      <div class="sh-addr">To <span class="sh-mail">${esc(FEED.address)}</span><button class="btn ghost" data-act="copy-address">Copy address</button></div>
      <p class="sh-consent">By sending a picture, you agree that it may be shown in the game with your captain’s name. Every picture is looked at by hand: not all can be shown.</p>
      <div class="actions"><button class="btn ghost" data-act="back">Back</button><a class="btn" data-act="mail" href="${esc(mailtoUrl(this.mailInfo()))}">Open my mail</a></div>
    </div></div>`;
  }

  // listeners of a freshly rendered menu screen (the menu calls it after every render)
  bind(screen, root) {
    this._root = root;
    for (const img of root.querySelectorAll('img.fd-img')) img.addEventListener('error', () => img.closest('.fd-th')?.classList.add('broken'), { once: true });
    if (screen === 'share') {
      root.querySelector('a[data-act="mail"]')?.addEventListener('click', e => {
        e.preventDefault();
        this.game.audio?.play?.('ui:select');
        // a mail link is a navigation: through the leave guard, so that no “leave the game?” question comes up
        const lg = this.game.leaveGuard;
        if (lg?.external) lg.external(e.currentTarget.href); else location.href = e.currentTarget.href;
      });
    }
    if (screen === 'feed') {
      const L = root.querySelector('.fd-light');
      L?.addEventListener('click', e => {
        const b = e.target.closest('[data-lb]');
        if (b) { e.stopPropagation(); this.step(b.dataset.lb === 'next' ? 1 : b.dataset.lb === 'prev' ? -1 : 0); if (b.dataset.lb === 'close') this.close(); return; }
        if (e.target === L) { e.stopPropagation(); this.close(); }
      });
      root.querySelector('.fd-th')?.focus({ preventScroll: true });
    }
  }

  // ---------------- lightbox ----------------
  open(i) {
    const L = this._root?.querySelector('.fd-light'), e = this.entries[i];
    if (!L || !e) return;
    this.light = this._lastI = i;
    const when = realDate(e.date);
    L.innerHTML = `<figure class="fd-big" role="dialog" aria-modal="true" aria-label="${esc(e.caption || 'Picture')}">
      <img src="${FEED.dir}${e.id}.jpg" alt="${esc(e.caption)}" width="${e.w}" height="${e.h}" decoding="async"/>
      <figcaption><span class="fd-cap">${esc(e.caption)}</span><span class="fd-by">${by(e)}${when ? ` · ${esc(when)}` : ''}</span><span class="fd-n">${i + 1} / ${this.entries.length}</span></figcaption>
      <button class="fd-nav prev" data-lb="prev" aria-label="Previous picture"${this.entries.length < 2 ? ' hidden' : ''}>‹</button>
      <button class="fd-nav next" data-lb="next" aria-label="Next picture"${this.entries.length < 2 ? ' hidden' : ''}>›</button>
      <button class="fd-x" data-lb="close" aria-label="Close">×</button></figure>`;
    L.hidden = false;
    L.querySelector('img').addEventListener('error', ev => ev.target.classList.add('broken'), { once: true });
    this.game.audio?.play?.('ui:page');
  }

  close() {
    const L = this._root?.querySelector('.fd-light');
    if (this.light < 0) return;
    this.light = -1;
    if (L) { L.hidden = true; L.innerHTML = ''; }
    this._root?.querySelectorAll('.fd-th')[Math.max(0, this._lastI | 0)]?.focus({ preventScroll: true });
    this.game.audio?.play?.('ui:back');
  }

  step(d) {
    const n = this.entries.length;
    if (this.light < 0 || !n || !d) return;
    this.open((this.light + d + n) % n);
  }

  // gallery keys, before the menu's own: ←/→ walk the pictures (or the thumbnails), Enter opens, Escape closes the
  // lightbox (the second Escape goes back to the title through the menu)
  _key(e) {
    const m = this.game.hud?.menu;
    if (!m?.isOpen || m.screen !== 'feed' || e.target?.tagName === 'INPUT') return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (this.light >= 0) {
      if (e.code === 'Escape') { stop(); this.close(); }
      else if (e.code === 'ArrowRight' || e.code === 'ArrowDown') { stop(); this.step(1); }
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') { stop(); this.step(-1); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') stop();
      return;
    }
    const th = [...(this._root?.querySelectorAll('.fd-gal .fd-th') || [])];
    if (!th.length) return;
    const i = th.indexOf(document.activeElement);
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') { stop(); th[((i < 0 ? 0 : i + (e.code === 'ArrowRight' ? 1 : -1)) + th.length) % th.length].focus({ preventScroll: false }); }
    else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && i >= 0) { stop(); this.open(i); }
  }

  // ---------------- clipboard ----------------
  async copyAddress(btn) {
    let ok = false;
    try { await navigator.clipboard.writeText(FEED.address); ok = true; } catch { /* no clipboard permission: the selection way */ }
    if (!ok) {
      const t = document.createElement('textarea');
      t.value = FEED.address; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(t); t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      t.remove();
    }
    if (btn) btn.textContent = ok ? 'Address copied ✓' : 'Select the address above';
    if (!ok) { const s = this._root?.querySelector('.sh-mail'); if (s) getSelection()?.selectAllChildren(s); }
    return ok;
  }

  // the panel is redrawn in place when the feed arrives (the rest of the title screen keeps its state)
  _refresh() {
    const m = this.game.hud?.menu;
    if (!m?.isOpen || !m.scr) return;
    if (m.screen === 'title') {
      const old = m.scr.querySelector('.feed-panel'), html = this.panelHtml();
      const box = document.createElement('div'); box.innerHTML = html;
      const el = box.firstElementChild;
      if (old && el) old.replaceWith(el); else if (old) old.remove(); else if (el) m.scr.appendChild(el);
      if (el) this.bind('title', m.scr);
    } else if (m.screen === 'feed') m._render();
  }
}
