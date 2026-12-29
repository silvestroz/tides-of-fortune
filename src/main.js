// Entry point: blocks the browser context menu, starts the usage statistics, bakes the island relief in Web Workers,
// builds the Game behind the loading screen (#boot in index.html), then starts it and fades the loading screen out.
// window.__tofMain tells the loading watchdog of index.html that the game's code runs (it reports its own failures:
// no WebGL 2, or anything else); watchContextLoss() covers the graphics lost later.
import { Game } from './core/game.js';
import { prebakeTerrain } from './world/terrain/prebake.js';   // island relief baked in Web Workers
import { startTelemetry } from './core/telemetry.js';            // usage statistics: Vercel audience, anonymous game statistics
import { blockContextMenu, installLeaveGuard } from './ui/leaveGuard.js';   // leave guard: right click, browser Back
import { installNewVersion } from './ui/newVersion.js';   // code fetched on demand gone after a release: save, ask for a reload
import { watchContextLoss } from './ui/contextLoss.js';   // graphics lost: game frozen behind a veil, reload offered
import { loadKitShips } from './ships/kit/kitShip.js';   // the ships that come modelled (public/data/ships/), each when first wanted
import { savedShipType } from './game/save.js';
import { BASE_IDS, SHIP_TYPES } from './data/shipTypes.js';

window.__tofMain = true;
blockContextMenu();   // from the loading screen on

const tel = startTelemetry();   // before the game: a failed load is counted too

// loading screen (#boot, index.html): fades out once the game is ready, removed at once in ?shot= showcases
const boot = document.getElementById('boot');
const hideBoot = () => {
  if (!boot) return;
  if (new URLSearchParams(location.search).has('shot')) { boot.remove(); return; }
  boot.classList.add('done');
  setTimeout(() => boot.remove(), 800);
};
const fail = (e, text = 'Loading failed. Reload the page.') => {
  console.error(e); window.__error = String(e && e.stack || e); try { tel.fail(e); } catch { /* statistics never block the game */ }
  if (boot) { boot.classList.add('fail'); const m = boot.querySelector('.msg'); if (m) m.textContent = text; }
};
// no WebGL 2 (hardware acceleration turned off, a blocklisted driver, a virtual machine, a remote desktop): reloading
// would not help, so say what will. The test context is released at once.
const NO_WEBGL2 = 'Your browser cannot start 3D graphics (WebGL 2). Turn on hardware acceleration in its settings, update your graphics driver, or try Chrome, Edge or Firefox.';
function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch { return false; }
}

// let the browser paint the loading screen before the (synchronous, heavy) construction of the world; the fallback
// timer covers a tab opened in the background (requestAnimationFrame isn't served there)
const painted = new Promise(r => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 150); });
painted.then(async () => {
  if (!hasWebGL2()) { fail(new Error('WebGL 2 unavailable'), NO_WEBGL2); return; }
  // the islands' relief bakes in parallel (Web Workers) before the synchronous construction of the game
  try { const pre = await prebakeTerrain(parseInt(new URLSearchParams(location.search).get('seed') || '1717', 10)); globalThis.__tofPrebake = pre; window.__prebake = pre && { ms: pre.ms, workers: pre.workers }; }
  catch (e) { console.warn('prebake', e); }
  // the ships the game opens on: the brig of the title screen, the captain's own; a showcase builds several at once
  const q = new URLSearchParams(location.search), first = q.get('shot') ? [...BASE_IDS, q.get('type')] : ['brig', savedShipType()];
  await loadKitShips(Object.keys(SHIP_TYPES).filter(t => first.includes(t) || (q.get('shot') && SHIP_TYPES[t].fam === q.get('fam'))));
  let game = null;
  try { game = new Game(document.getElementById('app'), document.getElementById('ui')); window.__game = game; } catch (e) { fail(e, hasWebGL2() ? undefined : NO_WEBGL2); return; }
  try { installLeaveGuard(game); } catch (e) { console.warn('leaveGuard', e); }
  try { installNewVersion(game); } catch (e) { console.warn('newVersion', e); }
  try { watchContextLoss(game); } catch (e) { console.warn('contextLoss', e); }
  try { tel.attach(game); } catch { /* idem */ }
  game.start().then(() => { hideBoot(); try { tel.ready(game); } catch { /* idem */ } }).catch(fail);
});
