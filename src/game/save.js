// Save / load to localStorage: one game under 'tof.save.v1' (all access wrapped in try/catch; works without storage).
// Only a live career is ever written. game.careerLive is set by 'game:new' (captain sheet, “Set sail”) and
// 'game:loaded' (“Continue”), the only two ways into a real career, and cleared by 'career:retire'. The default game
// behind the title screen, ?menu=…, ?nohud=1 and the ?shot= showcases never write.
// Two tabs: every save carries the id of the tab that wrote it and the time. A tab never writes over a save that
// another tab made after the one it last loaded or wrote: it says once “This voyage is being played in another tab”
// and saves nothing more (game.saveStale). A reloaded tab gets a new id, and “Continue” makes the save its own again.
// A save that cannot be read is copied to 'tof.save.v1.bak' before anything overwrites it.
// API:
//   saveInfo() -> { name, date, gold, port, ship } | null
//   saveState() -> 'none' | 'ok' | 'unreadable' | 'blocked'   what storage holds (title screen); 'unreadable' also
//                                        puts the save aside under the .bak key
//   isCareer(game) -> bool               a career is under way (pause menu: “Save” shown)
//   canWrite(game) -> bool               a career whose save can be written now (leave sheet)
//   saveData(game) -> object             the save as written: state + the player ship (type, name, faction, pos, hull,
//                                        sails, crew) + the hour; the colours live in game.state (flag, flagSince,
//                                        paint; fleet[i].paint)
//   saveGame(game, reason?) -> bool      writes the save; false when nothing was written, with the reason in
//                                        game.saveRefusal: 'showcase' | 'nocareer' | 'blocked' | 'quota' | 'othertab' | 'error'
//   saveRefusalText(why) -> string       the player-facing line for a refusal
//   loadGame(game) -> bool               restores state (vital fields checked: date, unknown ship type → brig, the
//                                        career's base fields), respawns the player ship (keeps its controller class)
//   installSaveHooks(game)               autosave on 'port:leave' / 'village:leave', every AUTOSAVE_S of calm sailing
//                                        and when the tab is hidden or closed; warns when another tab took the voyage;
//                                        enables the title menu's “Continue” button by wrapping hud.menu._render and
//                                        catching its click in the capture phase; storage warnings on the title.
// Emits 'game:saved' {reason}, 'game:loaded' {}, 'save:stale' {} (a write refused: another tab has a newer save).
import { gunSpeedF } from './transship.js';   // jettisoned guns (hold, I key)
import { SHIP_TYPES } from '../data/shipTypes.js';
import { epochOf } from '../data/creation.js';
import { plainName } from '../core/i18n.js';
const KEY = 'tof.save.v1', BAK = KEY + '.bak';
const TAB = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);   // this page's id
let known = null;   // { tab, at } of the save this tab last loaded, took over (new game) or wrote

function store() { try { return window.localStorage; } catch { return null; } }
// the stored save, parsed; null when absent or unreadable (not JSON, or no state object)
function parse(raw) {
  if (raw == null) return null;
  try { const d = JSON.parse(raw); return d && typeof d === 'object' && d.state && typeof d.state === 'object' && !Array.isArray(d.state) ? d : null; }
  catch { return null; }
}
function readRaw() { try { return store()?.getItem(KEY) ?? null; } catch { return null; } }
const stampOf = d => (d ? { tab: d.tab, at: d.at } : null);
// a save written by another tab after the one this tab knows
const newerElsewhere = d => !!d?.tab && d.tab !== TAB && !(known && d.tab === known.tab && d.at === known.at) && (d.at || 0) > (known?.at || 0);
// an unreadable save is copied aside (written only when it differs from the copy already there)
function backup(s, raw) { try { if (s.getItem(BAK) !== raw) s.setItem(BAK, raw); return true; } catch { return false; } }

export function saveInfo() {
  const d = parse(readRaw()), st = d?.state;
  return !d ? null : d.info && typeof d.info === 'object' ? d.info : { name: st.name, date: st.date, gold: st.gold, port: st.lastPortName || null };
}

// the type of the captain's ship in the stored save, for the game to have her model at hand (src/main.js)
export const savedShipType = () => parse(readRaw())?.ship?.type;

// what storage holds, and whether an unreadable save could be copied aside
function inspect() {
  const s = store();
  if (!s) return { state: 'blocked' };
  let raw;
  try { raw = s.getItem(KEY); } catch { return { state: 'blocked' }; }
  if (raw == null) return { state: 'none' };
  if (parse(raw)) return { state: 'ok' };
  return { state: 'unreadable', aside: backup(s, raw) };
}
export const saveState = () => inspect().state;

const showcase = game => !!game.params?.get?.('shot');
export const isCareer = game => !!game.careerLive && !showcase(game);
export const canWrite = game => isCareer(game) && !game.saveStale && !!store();

const REFUSALS = {
  blocked: 'Your browser blocks storage for this site: the voyage cannot be saved.',
  quota: 'The browser’s storage is full: the voyage could not be saved.',
  othertab: 'This voyage is being played in another tab: nothing more is saved here.',
  nocareer: 'There is no voyage to save.',
  showcase: 'There is no voyage to save.',
};
export const saveRefusalText = why => REFUSALS[why] || 'The voyage could not be saved.';

export function saveData(game) {
  const p = game.player;
  return {
    v: 2, at: Date.now(), tab: TAB,   // v2 (2026-11-21): state.flag / state.flagSince / state.paint / fleet[i].paint (absent in v1: defaults)
    state: game.state,
    ship: p ? { type: p.type, name: p.name, faction: p.faction, x: p.position.x, z: p.position.z, heading: p.heading, hull: p.hull, sails: p.sails, crew: p.crew } : null,
    timeOfDay: game.sky?.timeOfDay,
    info: { name: game.state.name, date: { ...game.state.date }, gold: game.state.gold, port: game.state.lastPortName || null, ship: p?.name },
  };
}

export function saveGame(game, reason = 'manual') {
  const no = why => { game.saveRefusal = why; return false; };
  if (showcase(game)) return no('showcase');
  if (!game.careerLive) return no('nocareer');
  if (game.saveStale) return no('othertab');
  const s = store();
  if (!s) return no('blocked');
  let raw;
  try { raw = s.getItem(KEY); } catch { return no('blocked'); }
  const cur = parse(raw);
  if (raw != null && !cur) backup(s, raw);
  if (newerElsewhere(cur)) { game.saveStale = true; game.events.emit('save:stale', {}); return no('othertab'); }
  const data = saveData(game);
  try { s.setItem(KEY, JSON.stringify(data)); }
  catch (e) { return no(e?.name === 'QuotaExceededError' || e?.code === 22 || e?.code === 1014 ? 'quota' : e?.name === 'SecurityError' ? 'blocked' : 'error'); }
  known = { tab: TAB, at: data.at };
  game.saveRefusal = null;
  game.events.emit('game:saved', { reason });
  return true;
}

export const NO_UPGRADES = () => ({ guns: 0, hull: 0, hold: 0, sheath: 0, canvas: 0, berths: 0 });
// Apply refit multipliers to a ship instance (idempotent: derived from spec + levels).
// withHull: also rebuild hullMax from spec (fresh ship on load); otherwise hullMax is grown incrementally by upgrade().
export function applyUpgrades(ship, up = {}, withHull = false) {
  if (!ship) return;
  const s = ship.spec;
  if (withHull && up.hull) ship.hullMax = Math.round(s.hull * Math.pow(1.1, up.hull));
  ship.gunPower = 1 + (up.guns || 0) * 0.15;
  ship.turnMul = 1 + (up.sheath || 0) * 0.15;
  ship.speedMul = (1 + (up.canvas || 0) * 0.06) * gunSpeedF(up.gunsLost, s.guns);   // jettisoned guns (I)
  ship.guns = Math.max(0, (s.guns || 0) - (up.gunsLost || 0));
  ship.crewMax = Math.round(s.crewMax * (1 + (up.berths || 0) * 0.1));
}

// Vital fields of a save written by a damaged or older copy of the game: without them every frame throws (the
// date) or the ship cannot be built (an unknown type). The career's base fields come from career.ensure(), the
// rest from the systems' ensure() on 'game:loaded'.
const knownType = t => typeof t === 'string' && Object.hasOwn(SHIP_TYPES, t);
function repairVitals(st, sh) {
  const d = st.date, fin = Number.isFinite;
  if (!d || typeof d !== 'object' || !fin(d.year) || !fin(d.month) || !fin(d.day) || d.month < 1 || d.month > 12 || d.day < 1 || d.day > 31)
    st.date = { year: fin(d?.year) ? Math.round(d.year) : epochOf(st.epoch).year, month: 6, day: 1 };
  if (typeof st.name !== 'string' || !st.name.trim()) st.name = 'Captain';
  if (!fin(st.gold)) st.gold = 0;
  if (!Array.isArray(st.fleet)) st.fleet = [];
  st.fleet = st.fleet.filter(f => f && typeof f === 'object');
  for (const f of st.fleet) if (!knownType(f.type)) f.type = 'brig';
  if (sh && !knownType(sh.type)) sh.type = 'brig';
  if (st.shipType != null && !knownType(st.shipType)) st.shipType = sh?.type || 'brig';
}

export function loadGame(game) {
  const d = parse(readRaw());
  if (!d) return false;
  // keep object identity of game.state (other systems may hold it)
  for (const k of Object.keys(game.state)) delete game.state[k];
  Object.assign(game.state, d.state);
  const st = game.state, sh = d.ship && typeof d.ship === 'object' ? d.ship : null;
  repairVitals(st, sh);
  game.career?.ensure?.();   // the career's base fields (missions, rank…), before any 'game:loaded' listener reads them
  if (game.worldMap) game.worldMap.track = game.state.mapTrack ||= [];   // world map holds a reference to the track array
  // the colours (src/data/shipColours.js): v1 saves sail under their nation with its paint
  if (st.flag !== 'pirate') { st.flag = 'nation'; delete st.flagSince; }
  if (st.paint && typeof st.paint !== 'object') st.paint = null;
  // names typed by the player never carry markup, whatever the stored save holds
  for (const o of [st, sh, ...(Array.isArray(st.fleet) ? st.fleet : [])]) if (typeof o?.name === 'string') o.name = plainName(o.name);
  if (typeof st.shipName === 'string') st.shipName = plainName(st.shipName);
  if (sh) {
    let p = game.player;
    const C = p?.controller?.constructor, fin = Number.isFinite, at = fin(sh.x) && fin(sh.z);
    // the flag decides the faction she sails under (a pirate hull under national colours, or the black)
    const faction = st.flag === 'pirate' ? 'pirate' : sh.faction === 'pirate' ? (st.nationality || 'english') : sh.faction;
    const np = game.spawnShip({ type: sh.type, faction, isPlayer: true, x: at ? sh.x : p?.position.x ?? 0, z: at ? sh.z : p?.position.z ?? 0, heading: fin(sh.heading) ? sh.heading : 0, name: sh.name, crew: sh.crew });
    // re-apply shipyard refits (they live on the ship instance, which is rebuilt here)
    const up = game.state.upgrades || {};
    applyUpgrades(np, up, true);
    np.hull = Math.min(np.hullMax, fin(sh.hull) ? sh.hull : np.hullMax); np.sails = fin(sh.sails) ? sh.sails : 1; np.crew = fin(sh.crew) ? sh.crew : np.crew;
    if (C) np.controller = new C(game, np);
    if (p) game.removeShip(p);
    game.player = np;
    game.cameraRig?.follow?.(np);
  }
  // the hour of the day is part of the save (the calendar turns at the sky's midnight)
  if (d.timeOfDay != null && game.sky?.autoAdvance) { game.sky.setTimeOfDay(d.timeOfDay); if (game.career) game.career._tod = null; }
  known = stampOf(d);
  game.saveStale = false;
  game.events.emit('game:loaded', {});
  return true;
}

export const AUTOSAVE_S = 120;
// calm sailing: not in combat, duel, boarding or any mini-game (the autosave, and leaving the tab)
function calmAtSea(game) {
  const p = game.player, rig = game.cameraRig;
  if (game.mode !== 'sail' || !p?.alive || p.sinking || game.duel?.active || game.boarding?.active) return false;
  return !(rig?.mode === 'tactical' || rig?.engaged || (game.combat?.intensity || 0) > 0.05);
}

export function installSaveHooks(game) {
  const ev = game.events;
  ev.on('game:new', () => { game.careerLive = true; game.saveStale = false; known = stampOf(parse(readRaw())); });   // a new career takes the save over (title: confirmed)
  ev.on('game:loaded', () => { game.careerLive = true; });
  ev.on('career:retire', () => { game.careerLive = false; });   // the save is erased: nothing writes it back
  ev.on('port:leave', () => saveGame(game, 'port'));
  ev.on('village:leave', () => saveGame(game, 'port'));   // fishing villages
  // autosave at sea every AUTOSAVE_S of calm sailing, never from a hidden tab (its state no longer moves)
  setInterval(() => {
    if (document.hidden || !isCareer(game) || !calmAtSea(game)) return;
    // serialisation and write (synchronous) in an idle gap between two frames rather than in the middle of one
    if (window.requestIdleCallback) requestIdleCallback(() => saveGame(game, 'auto'), { timeout: 2000 }); else saveGame(game, 'auto');
  }, AUTOSAVE_S * 1000);
  // another tab took the voyage over: said once, when this tab is in view
  let told = false;
  const warnStale = () => {
    if (!game.saveStale || told || document.hidden) return;
    told = true;
    ev.emit('notify', { text: REFUSALS.othertab, kind: 'bad', level: 3 });
  };
  ev.on('save:stale', warnStale);
  // the tab is hidden (another tab, minimised) or closed: saved at once when an autosave could run now
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { warnStale(); return; }
    if (isCareer(game) && calmAtSea(game)) saveGame(game, 'hidden');
  });
  addEventListener('pagehide', () => { if (isCareer(game) && calmAtSea(game)) saveGame(game, 'close'); });
  // a save written by another tab (the 'storage' event only reaches the other tabs of the site)
  addEventListener('storage', e => {
    if (e.key !== KEY || !game.careerLive || game.saveStale) return;
    if (newerElsewhere(parse(e.newValue))) { game.saveStale = true; warnStale(); }
  });
  const menu = game.hud?.menu;
  if (!menu) return;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const orig = menu._render.bind(menu);
  menu._render = () => {
    orig();
    if (menu.screen !== 'title') return;
    const b = menu.scr.querySelector('[data-act="continue"]'), note = b?.querySelector('.note');
    const { state, aside } = inspect(), info = state === 'ok' ? saveInfo() : null;
    if (b && info) {
      b.disabled = false;
      const d = info.date, date = d && Number.isFinite(d.year) ? `${d.day} ${MONTHS[(d.month || 1) - 1] || ''} ${d.year}` : '';
      if (note) note.textContent = [info.name || 'Captain', date, info.port].filter(Boolean).join(' · ');
    } else if (note && state !== 'none') note.textContent = state === 'blocked' ? 'saving is blocked' : 'the save cannot be read';
    // storage that cannot be used, a save that cannot be read: one line under the menu
    const warn = state === 'blocked' ? 'Your browser blocks storage for this site: your voyage cannot be saved.'
      : state === 'unreadable' ? `Your saved voyage could not be read.${aside ? ' A copy has been put aside.' : ''}` : '';
    if (warn) {
      const w = document.createElement('div');
      w.className = 'menu-warn'; w.setAttribute('role', 'status'); w.textContent = warn;
      menu.scr.querySelector('.main-menu')?.appendChild(w);
    }
  };
  // the HUD shows the title before this hook is installed (HUD is built before PortSystem): re-render it now,
  // otherwise "Continue" stays disabled on page load even when a save exists
  if (menu.isOpen && menu.screen === 'title') menu._render();
  menu.el.addEventListener('click', e => {
    const b = e.target.closest?.('[data-act="continue"]');
    if (!b || b.disabled) return;
    e.stopPropagation();
    game.audio?.play?.('ui:start');
    if (loadGame(game)) {
      game.mode = 'sail';
      ev.emit('state:change', { from: 'menu', to: 'sail' });
      menu.close();
      game.hud?.notify?.(`Welcome back aboard, Captain ${game.state.name}.`, 'good');
    }
  }, true);
}
