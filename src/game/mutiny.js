// Mutiny screen (created by Career: career.mutinyUI). When morale falls below MORALE.mutinyBelow after the
// warning, career.mutiny() sets state.mutinyPending and opens this screen as soon as the captain is at sea and free
// (no duel, boarding, port or mini-game): face the ringleader in a duel on his own deck (game.duel.start,
// setting = the player's ship) or give in. Settings and pure logic: src/data/mutiny.js.
// The world is frozen during the choice (mode 'map', Escape neutralised, HUD hidden); nothing to save apart from
// state.mutinyPending (reopened after a load).
import { ringleader, duelDifficulty, mutinyOutcome } from '../data/mutiny.js';
import { fmtInt, NBSP } from '../core/i18n.js';
import { sheetHtml, asPanelHost } from '../ui/panelSheet.js';   // strings only (node-safe); the CSS comes with the reward panel
// Styles: the level-4 sheet of the reward panel (src/ui/panelSheet.js, rewardPanel.css, UI lot D); the old lb-screen
// classes (landbattle.css) remain as a fallback. No CSS import here: career.js imports this module and must stay importable in node
// (tools/test-missions.mjs imports career.js in node).

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class MutinyScreen {
  constructor(game, career) {
    this.game = game; this.career = career; this.isOpen = false; this.inDuel = false;
    this.el = document.createElement('div'); this.el.className = 'lb-screen mu-screen';
    (game.uiRoot || document.body).appendChild(this.el);
    this.el.addEventListener('click', e => { const b = e.target.closest?.('button[data-act]'); if (b) this._act(b.dataset.act); });
    // capture: Escape doesn't open the pause menu during the choice; 1 / 2 = the two choices
    addEventListener('keydown', e => {
      if (!this.isOpen) return;
      if (e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); }
      else if (this.result) { if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.stopImmediatePropagation(); e.preventDefault(); if (!e.repeat) this._act('close'); } }
      else if (e.code === 'Digit1' || e.code === 'Numpad1') { e.preventDefault(); this._act('duel'); }
      else if (e.code === 'Digit2' || e.code === 'Numpad2') { e.preventDefault(); this._act('yield'); }
    }, true);
  }

  // can the captain receive the delegation now?
  canOpen() {
    const g = this.game;
    return !this.isOpen && !this.inDuel && g.mode === 'sail' && !!g.player && g.player.alive !== false && !g.player.sinking
      && !g.duel?.active && !g.boarding?.active && !g.ports?.isOpen && !g.landBattle?.active && !g.sneak?.active
      && !g.retirement?.isRetired && !g.hud?.menu?.isOpen;
  }

  open() {
    if (!this.canOpen()) return false;
    const g = this.game, s = g.state, p = g.player, d = s.date;
    const L = this.leader = ringleader(d.year * 372 + d.month * 31 + d.day);
    const crew = p.crew, yl = mutinyOutcome('yield', { gold: s.gold, crew }), lo = mutinyOutcome('duel', { gold: s.gold, crew }, false), wo = mutinyOutcome('duel', { gold: s.gold, crew }, true);
    g.duel?.prepare?.();   // the figures of a possible duel, fetched while he reads
    this.isOpen = true;
    this._prev = { frozen: g.frozen, mode: g.mode };
    g.frozen = true; g.mode = 'map'; g.hud?.show?.(false);
    const men = n => `${n}${NBSP}${n > 1 ? 'men' : 'man'}`;
    this.el.innerHTML = sheetHtml({ tone: 'grave', size: 'normal', cls: 'lb-sheet mu-sheet',
      ribbon: 'Mutiny!', title: `${L.name}, ${L.post}`,
      sub: `At first light, the crew has gathered at the foot of the quarterdeck. ${L.name} steps forward, a cutlass in his belt: “${L.grievance}”`,
      rows: [['Give in', `−${fmtInt(yl.gold)} gold · −${men(yl.men)}`, 'bad'], ['Duel lost', `−${fmtInt(lo.gold)} gold · −${men(lo.men)} · a wound`, 'bad'],
        ['Duel won', `revolt quelled · ${wo.men ? `${men(wo.men)} in irons` : 'the ringleader in irons'}`, 'good']],
      choices: [
        { attr: 'data-act="duel"', label: `Face ${L.name} with the cutlass`, key: 'Digit1', primary: true,
          sub: 'A duel on your own deck, before the whole crew. Win, and you break the revolt and morale rises; lose, and the mutineers carry off more and you keep a wound.' },
        { attr: 'data-act="yield"', label: 'Give in', key: 'Digit2', sub: 'The mutineers take the longboat with their share. The loyal men stay aboard.' },
      ],
    });
    asPanelHost(g, this.el);
    this.el.classList.add('on');
    g.audio?.play?.('ui:page');
    return true;
  }

  _close() {
    const g = this.game;
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('on'); this.el.innerHTML = '';
    g.frozen = this._prev?.frozen && g.params?.get('frozen') ? true : false;
    g.mode = 'sail'; g.hud?.show?.(true);
  }

  // the outcome, on the same level-4 sheet (after the duel has handed the deck back); Enter, Space or the button close it
  _result(choice, won, L, o, tries = 0) {
    const g = this.game;
    if (!o || typeof document === 'undefined') return;
    if (g.duel?.active || this.isOpen) { if (tries < 60) setTimeout(() => this._result(choice, won, L, o, tries + 1), 250); return; }
    const quelled = choice === 'duel' && won, who = L?.name || 'The ringleader', men = n => `${n}${NBSP}${n > 1 ? 'men' : 'man'}`;
    this.isOpen = true; this.result = true;
    this._prev = { frozen: g.frozen, mode: g.mode };
    g.frozen = true; g.mode = 'map'; g.hud?.show?.(false);
    this.el.innerHTML = sheetHtml({ tone: quelled ? 'win' : 'loss', size: 'short', cls: 'lb-sheet mu-sheet mu-result',
      ribbon: quelled ? 'Mutiny Put Down' : choice === 'duel' ? 'Beaten on Your Own Deck' : 'The Mutineers Leave',
      title: quelled ? 'The deck is yours again' : `${who} takes the longboat`,
      sub: quelled ? `${who} down, the mutineers lay down their arms; the crew goes back to work.`
        : choice === 'duel' ? `${who} and his followers row away with their share. You keep a nasty gash from it.` : 'The loyal men stay aboard and watch the longboat pull away.',
      rows: quelled ? [['In irons', o.men > 1 ? `the ringleader and ${men(o.men - 1)}` : 'the ringleader', 'good'], ['Morale', 'restored', 'good']]
        : [['Gold carried off', `−${fmtInt(o.gold)}`, 'bad'], ['Men gone with them', `−${men(o.men)}`, 'bad'], o.wounds ? ['Wound', 'a nasty gash', 'bad'] : null],
      choices: [{ attr: 'data-act="close"', label: 'Back to the helm', key: 'Enter', primary: true }],
    });
    asPanelHost(g, this.el);
    this.el.classList.add('on');
    g.audio?.play?.('ui:page');
  }

  _act(act) {
    if (!this.isOpen) return;
    if (this.result) { if (act === 'close') { this.result = false; this._close(); } return; }
    const g = this.game, s = g.state, L = this.leader;
    g.audio?.play?.('ui:select');
    this._close();
    s.mutinyPending = false;
    if (act !== 'duel' || !g.duel?.start || !g.player?.model) { this.telling = true; const o = this.career._mutinyApply('yield'); this.telling = false; this._result('yield', false, L, o); return o; }
    this.inDuel = true;
    const diff = duelDifficulty(s.morale);
    g.duel.start({
      opponent: { name: L.name, faction: 'pirate', difficulty: diff, look: { sailor: true, jacket: false, shirt: '#ddd2b8', sleeves: 'rolled', coat: '#4a3a2a', hat: 'bandana', bandana: '#2f4a6a', sash: '#2f4a6a', expr: 'fierce' } },
      setting: g.player, crewPlayer: 1, crewEnemy: 1, tutorial: false,
      onEnd: (r) => { this.inDuel = false; const won = r?.winner === 'player'; this.telling = true; const o = this.career._mutinyApply('duel', won, L); this.telling = false; this._result('duel', won, L, o); },
    });
    return true;
  }
}

