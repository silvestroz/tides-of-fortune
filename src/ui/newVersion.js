// “A new version of the game is out” sheet. The code fetched on demand (port screen and sets, town assault and
// sneaking views, duel sets) lives in files named after their content: a release published while a page is open
// removes the files that page would still fetch (the host keeps no older release), and asking again
// gives the same failure, so only a reload helps (a mere network failure mends itself at the next try, except in the
// browsers that keep a failed import for the page's life). When such a fetch fails — Vite's 'vite:preloadError'
// event, or a caller's catch through failed(e) — the voyage is saved when it may be (as “Back to title” does), the
// game is frozen and a sheet asks for a reload through game.leaveGuard.reload() (no browser confirmation). “Not now”
// closes it: the voyage goes on without the missing part; the sheet comes back when the player asks for that part
// again (a port, an assault…), while a failure in the background (the idle preload, the port's code fetched on the
// way in) shows it once per page only. Offline (navigator.onLine false), the sheet speaks of the connection instead.
// API: installNewVersion(game) -> game.newVersion = { isOpen, failed(err, { background }) -> bool (true: a code fetch,
//      the sheet is shown; false: another error, left to the caller), show() }
import { RULE } from './icons.js';
import { saveGame, canWrite } from '../game/save.js';

const NO_SAVE_MODES = new Set(['menu', 'land', 'sneak']);
// what the browsers say when a module cannot be fetched (Chromium, Firefox, Safari), and Vite's preload helper
const FETCH_RX = /dynamically imported module|Importing a module script failed|Unable to preload|module script/i;
export const isCodeFetchError = e => FETCH_RX.test(String(e?.message || e || ''));

export function installNewVersion(game) {
  const root = game.uiRoot || document.body, el = document.createElement('div');
  el.className = 'update-layer interactive';
  root.appendChild(el);
  let prevFrozen = false, shown = false;
  const api = game.newVersion = { isOpen: false, failed, show };

  // saved as “Back to title” would: a career, storage usable, not in a duel, a boarding or a town mode
  function trySave() {
    const p = game.player;
    if (!canWrite(game) || !p?.alive || p.sinking || game.duel?.active || game.boarding?.active || game.landBattle?.active || game.sneak?.active || NO_SAVE_MODES.has(game.mode)) return false;
    try { return saveGame(game, 'update'); } catch { return false; }
  }

  function show() {
    if (api.isOpen) return;
    api.isOpen = shown = true;
    const saved = trySave(), career = !!game.careerLive, offline = navigator.onLine === false;
    const head = offline ? 'Part of the game could not be fetched: the connection seems lost.' : 'A new version of the game is out.';
    const then = offline ? 'reload once you are back online' : 'reload to continue';
    const txt = saved ? `${head} Your voyage is saved: ${then}.`
      : career ? `${head} Your voyage could not be saved just now: ${then} from your last save.`
      : `${head} ${offline ? 'Reload once you are back online.' : 'Reload to play it.'}`;
    prevFrozen = game.frozen; game.frozen = true;
    game.input?.keys?.clear?.();
    if (document.pointerLockElement) document.exitPointerLock?.();
    el.innerHTML = `<div class="shade"></div><div class="sheet-wrap"><div class="sheet tof-parch update-sheet" role="dialog" aria-modal="true" aria-labelledby="nv-h">
      <h2 id="nv-h">${offline ? 'Connection lost' : 'A new version'}</h2>
      <div class="lede">${offline ? 'The game needs to fetch a part of itself.' : 'The game has been updated since you opened it.'}</div>${RULE}
      <p class="nv-txt">${txt}</p>
      <div class="actions"><button class="btn ghost" data-act="later">Not now</button><button class="btn" data-act="reload">Reload</button></div>
    </div></div>`;
    el.classList.add('show');
    game.audio?.play?.('ui:page');
    el.querySelector('[data-act="reload"]')?.focus({ preventScroll: true });
  }

  function close() {
    if (!api.isOpen) return;
    api.isOpen = false;
    el.classList.remove('show');
    game.frozen = prevFrozen;
  }

  function reload() {
    el.querySelectorAll('button').forEach(b => { b.disabled = true; });
    if (game.leaveGuard) game.leaveGuard.reload(); else location.reload();
  }

  function failed(e, { background = false } = {}) {
    if (!isCodeFetchError(e)) return false;
    if (background && shown) return true;
    console.warn('code fetch failed', e);
    show();
    return true;
  }

  el.addEventListener('click', e => {
    const b = e.target.closest?.('button[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'reload') reload(); else { game.audio?.play?.('ui:back'); close(); }
  });
  // while the sheet is open, the game does not see the keyboard: Escape = not now, Enter = the focused button (Reload)
  addEventListener('keydown', e => {
    if (!api.isOpen) return;
    e.stopImmediatePropagation();
    const btns = [...el.querySelectorAll('button')], cur = btns.indexOf(document.activeElement);
    if (e.code === 'Escape') { e.preventDefault(); close(); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); (btns[cur] || btns[1])?.click(); }
    else if (e.code === 'Tab' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); btns[cur === 0 ? 1 : 0]?.focus({ preventScroll: true }); }
  }, true);
  // Vite's helper for an on-demand import (production build): the import then fails in its caller too, whose catch
  // puts the game back as it was; the sheet waits for that (next task), unless the caller has shown it already
  addEventListener('vite:preloadError', e => { const err = e.payload || e; setTimeout(() => failed(isCodeFetchError(err) ? err : new Error('Unable to preload ' + (err?.message || '')), { background: true }), 0); });
  return api;
}
