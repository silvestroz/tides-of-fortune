// Message levels (UI audit 19/12/2026, lot B): one vocabulary for every message of the game. Pure module (no DOM).
// Every message is a 'notify' event — game.events.emit('notify', { text, kind, level, key, topic, tone, echo, defer })
// or message(game, level, text, opts) — and the HUD routes it by level:
//   1  LOG      journal (J) only: the HUD already shows it (status pill, target card, chart) or it can wait
//   2  TOAST    a toast, top left column (2 at most, queued, grouped ×N, info 4 s · good 5 s · bad 6 s)
//   3  BAND     the top band (topBand.js), one at a time, in one queue shared with the celebrations; the shoal alert
//               takes it over; ~4.5 s plus reading time
//   4  PANEL    the reward panel (rewards.js), told through its own events; it suspends levels 2 and 3
// kind is the tone ('info' | 'good' | 'bad'; 'warn' = 'bad'; 'major' = level 3 with tone opts.tone).
// The old flags still route (logOnly → 1, major → 3), as does a text matching MAJOR_RX (wars, promotions, black sails…).
// Listeners other than the HUD (port and village slips) skip level 1 and the messages a celebration tells (echo).
export const LEVEL = { LOG: 1, TOAST: 2, BAND: 3, PANEL: 4 };
// on-screen life by tone (ms); level 3 adds reading time (toasts.js)
export const LIFE = { info: 4000, good: 5000, bad: 6000, major: 4500 };
export const MAJOR_RX = /^war!|^alliance:|promoted to the rank|black sail|is defeated!|^peace signed|^mutiny!|^dismasted!|our ship is going down/i;

export function levelOf(text, kind, opts = {}) {
  const l = +opts.level;
  if (l >= 1 && l <= 4) return l === 4 ? LEVEL.BAND : l;   // a level-4 text that reaches the HUD is shown in the band
  if (opts.logOnly) return LEVEL.LOG;
  if (kind === 'major' || opts.major || MAJOR_RX.test(String(text || ''))) return LEVEL.BAND;
  return LEVEL.TOAST;
}
export function message(game, level, text, opts = {}) {
  game?.events?.emit('notify', { kind: 'info', ...opts, text, level });
}
