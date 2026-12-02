// Graphics lost: the browser takes the WebGL context away (graphics driver reset, the GPU process restarted, the system
// reclaimed the graphics memory) and the 3D view goes blank. The game is frozen behind a veil (“The view was lost…”),
// so nothing moves and no enemy fires meanwhile; three.js rebuilds its resources when the browser gives the context
// back, and the game resumes as it was. If nothing comes back within WAIT_MS, the veil offers to save (when the game may
// be saved: not in a duel, a boarding, an assault, sneaking or on the title screen) and reload, through
// game.leaveGuard.reload() (no browser confirmation); while loading (#boot still up), the loading screen says so.
// Keys: none reach the game while the veil is up (a capture listener registered when this module loads, before any
// system's own); Enter / Space press its button. F-keys stay the browser's.
// After a restore, three.js still deletes the GL objects it had made in the lost context when their textures, buffers
// or targets are disposed (its old listeners stay on them): each of those deletes logged “INVALID_OPERATION: delete:
// object does not belong to this context”. From the first restore on, a delete is skipped when the context does not
// know the object (is*() answers false, silently).
// API: watchContextLoss(game) -> game.contextLoss = { lost, open, restored (count), late (bool) }
//   (tools/test-context.mjs: renderer.forceContextLoss() / forceContextRestore())
import { RULE } from './icons.js';

const WAIT_MS = 5000;
const NO_SAVE_MODES = new Set(['menu', 'land', 'sneak']);
let veil = null;   // the open veil's layer, for the key listener below

addEventListener('keydown', e => {
  if (!veil || /^F\d+$/.test(e.code)) return;
  e.stopImmediatePropagation();
  if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); veil.querySelector('button:not(:disabled)')?.click(); }
}, true);

const DELETES = [['deleteTexture', 'isTexture'], ['deleteBuffer', 'isBuffer'], ['deleteFramebuffer', 'isFramebuffer'],
  ['deleteRenderbuffer', 'isRenderbuffer'], ['deleteProgram', 'isProgram'], ['deleteShader', 'isShader'],
  ['deleteVertexArray', 'isVertexArray'], ['deleteQuery', 'isQuery'], ['deleteSampler', 'isSampler']];
function skipStaleDeletes(gl) {
  if (!gl || gl.__tofStaleSkip) return;
  gl.__tofStaleSkip = true;
  for (const [del, is] of DELETES) {
    const d = gl[del]?.bind(gl), known = gl[is]?.bind(gl);
    if (d && known) gl[del] = o => { if (o && !known(o)) return; d(o); };
  }
}

export function watchContextLoss(game) {
  const api = game.contextLoss = { lost: false, open: false, restored: 0, late: false };
  const cv = game.renderer?.domElement;
  if (!cv) return api;
  const el = document.createElement('div');
  el.className = 'ctx-layer interactive';
  (game.uiRoot || document.body).appendChild(el);
  let prevFrozen = false, timer = 0;
  const canSave = () => {
    const p = game.player;
    return !!game.ports?.save && !game.duel?.active && !game.boarding?.active && !!p?.alive && !p.sinking && !NO_SAVE_MODES.has(game.mode);
  };
  const show = late => {
    const save = late && canSave();
    el.innerHTML = `<div class="shade"></div><div class="sheet-wrap"><div class="sheet tof-parch ctx-sheet" role="alertdialog" aria-modal="true" aria-labelledby="ctx-h">
      <h2 id="ctx-h">${late ? 'The view has not come back' : 'The view was lost'}</h2>${RULE}
      <p class="ctx-txt">${!late ? 'The graphics driver was reset. The game is paused while the view is restored…'
        : save ? 'The graphics driver has not given the view back. Save the game and reload the page to carry on.'
          : 'The graphics driver has not given the view back. Reload the page: you will resume from the last save.'}</p>
      ${late ? `<div class="actions"><button class="btn seal" data-act="reload">${save ? 'Save and reload' : 'Reload'}</button></div>` : ''}
    </div></div>`;
    el.classList.add('show');
    veil = el;
    el.querySelector('button')?.focus({ preventScroll: true });
  };

  cv.addEventListener('webglcontextlost', () => {
    if (api.lost) return;
    api.lost = true; api.open = true; api.late = false;
    prevFrozen = game.frozen; game.frozen = true;
    game.input?.keys?.clear?.();
    show(false);
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!api.lost) return;
      api.late = true;
      const boot = document.getElementById('boot');
      if (boot) { boot.classList.add('fail'); const m = boot.querySelector('.msg'); if (m) m.textContent = 'The graphics were lost while loading: reload the page.'; }
      show(true);
    }, WAIT_MS);
  });
  cv.addEventListener('webglcontextrestored', () => {
    if (!api.lost) return;
    api.lost = false; api.restored++;
    skipStaleDeletes(game.renderer.getContext());
    clearTimeout(timer);
    api.open = false; veil = null;
    el.classList.remove('show'); el.innerHTML = '';
    game.frozen = prevFrozen;
  });
  el.addEventListener('click', e => {
    const b = e.target.closest?.('button[data-act="reload"]');
    if (!b || b.disabled) return;
    b.disabled = true;
    if (canSave()) { try { game.ports.save(); } catch { /* reload anyway */ } }
    if (game.leaveGuard?.reload) game.leaveGuard.reload(); else location.reload();
  });
  return api;
}
