// Level-4 sheets (UI lot D): the great events that are not rewards — shipwreck, prison, marooning, mutiny (choice and
// outcome), the result of a town assault — use the reward panel's frame (src/ui/rewardPanel.css: brass frame, old
// paper, ribbon, right side, sizes short / normal / grand). This module only builds strings, so the screens that call
// it (boarding.js, mutiny.js, landBattle.js) keep writing their DOM synchronously and keep their own logic, buttons
// (data-c / data-act) and keys. The panel's CSS is fetched with the reward panel's code (game.rewards.load(), the same
// deferred import): until it is there the host stays hidden (.rw-wait), a few milliseconds at most.
// tone: 'win' (red ribbon, gold with coins when there is gold), 'loss' (blood ribbon, tarnished frame, no coins, a dark
// veil on the left), 'grave' (black ribbon: the choice before a mutiny). Rows: [label, value, cls] with cls 'bad' |
// 'good'. row: { lead, choices } = a line of short choices under the main ones (governors). Choices: { attr: 'data-c="ok"', label, sub, key: 'Enter' | 'Digit1' …, primary, disabled, title }.
import { kc } from '../core/keys.js';
import { fmtInt } from '../core/i18n.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COIN = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="#f1d488" stroke="#6e4f1a" stroke-width="4"/><circle cx="32" cy="32" r="18" fill="none" stroke="#b8862a" stroke-width="3"/><path d="M26 24h12M26 32h12M26 40h12" stroke="#6e4f1a" stroke-width="3"/></svg>';

// keys shown on a button: one or several codes, through kc() (AZERTY / QWERTY labels)
const keyHint = k => (k ? `<span class="rw-k">${[].concat(k).map(c => kc(c)).join(' ')}</span>` : '');

export function sheetHtml(m) {
  const tone = m.tone || 'loss', size = m.size || 'normal';
  const rows = (m.rows || []).filter(Boolean);
  const coins = m.gold > 0 && tone === 'win' ? [[46, -140, -60, 16, 1, 0.6], [50, 130, -70, 14, 1.1, 0.65], [54, 170, 20, 12, 0.9, 0.7], [42, -170, 10, 12, 1, 0.75]]
    .map(([l, dx, dy, s, d, t]) => `<span class="rw-coin" style="left:${l}%;--dx:${dx};--dy:${dy};--s:${s};--d:${d}s;--t:${t}s"></span>`).join('') : '';
  const choice = c => `<button type="button" class="rw-ch${c.primary ? ' rw-pri' : ''}" ${c.attr}${c.disabled ? ' disabled' : ''}${c.title ? ` title="${esc(c.title)}"` : ''}>`
    + `<span class="rw-chl"><b>${esc(c.label)}</b>${keyHint(c.key)}</span>${c.sub ? `<span class="rw-chs">${esc(c.sub)}</span>` : ''}</button>`;
  return `<div class="rw-frame rw-sheet rw-${size} tone-${tone} ${m.cls || ''}" role="dialog" aria-modal="true" aria-label="${esc(m.ribbon)}"><div class="rw-paper">
      <h2 class="rw-ribbon">${esc(m.ribbon)}</h2><div class="rw-gap"></div>
      ${m.title ? `<div class="rw-title">${esc(m.title)}</div>` : ''}
      ${m.sub ? `<div class="sub rw-sub">${esc(m.sub)}</div>` : ''}
      ${m.gold > 0 ? `<div class="rw-gold"><i class="rw-gi">${COIN}</i><div class="rw-amt">+${fmtInt(m.gold)}</div>${coins}</div>` : ''}
      ${rows.length ? `<table class="rw-tab">${rows.map(([l, v, cls]) => `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(l)}</td><td class="n">${esc(v)}</td></tr>`).join('')}</table>` : ''}
      ${(m.text || []).filter(Boolean).map(t => `<p class="rw-txt">${esc(t)}</p>`).join('')}
      <div class="rw-choices${(m.choices || []).some(c => c.sub) ? ' rich' : ''}">${(m.choices || []).map(choice).join('')}${m.row?.choices?.length
        ? `<p class="rw-lead">${esc(m.row.lead)}</p><div class="rw-chrow">${m.row.choices.map(choice).join('')}</div>` : ''}</div>
      ${(m.notes || []).filter(Boolean).map(t => `<p class="rw-note">${esc(t)}</p>`).join('')}
    </div></div>`;
}

// make `host` (the screen's own container) a level-4 host: hidden until the panel's CSS is there (game.rewards.load);
// if the import fails the host falls back to its old centred sheet styles
export function asPanelHost(game, host) {
  host.classList.add('rw-host');
  if (document.getElementById('rw-style')) { host.classList.remove('rw-wait'); return; }
  const load = game.rewards?.load;
  if (!load) { host.classList.remove('rw-host'); return; }
  host.classList.add('rw-wait');
  load.call(game.rewards).then(() => host.classList.remove('rw-wait'), () => host.classList.remove('rw-wait', 'rw-host'));
}
// fetch the panel's code ahead of a likely level-4 moment (a sinking, a strike, a land battle) — no cost if already there
export function preloadPanel(game) { if (!document.getElementById('rw-style')) game.rewards?.load?.().catch(() => {}); }
