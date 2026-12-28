// “Legal notice & privacy” sheet of the menus: opened from the title screen's footer and from Options → Statistics
// (src/ui/menu.js, screen 'legal'). Text: src/data/legal.js, which also writes the static page legal.html beside the
// game. Styles: src/ui/legal.css, linked by index.html (menu.js, which imports this, is loaded in node: no CSS import).
// API:
//   legalSheetHtml()        the sheet (sections, “Open as a web page” beside the game, Back)
//   guideLinkHtml()         the title footer's link to the guide (tools/guide/), in a new tab; '' in the offline file
//   bindLegal(root, game)   mail links go through the leave guard (no “leave the game?” question)
import { LEGAL, legalSectionsHtml } from '../data/legal.js';
import { RULE } from './icons.js';

// the single offline file (npm run build:single) has no legal.html and no guide beside it
const PAGE = import.meta.env?.MODE !== 'single';

export const guideLinkHtml = () => (PAGE ? '<a class="lnk" href="guide/" target="_blank" rel="noopener">Guide to the game</a> · ' : '');

export function legalSheetHtml() {
  return `<div class="sheet-wrap"><div class="sheet tof-parch legal-sheet">
      <h2>${LEGAL.title.replace('&', '&amp;')}</h2><div class="lede">Tides of Fortune · updated ${LEGAL.updated}</div>${RULE}
      <div class="lg-body">${legalSectionsHtml({ h: 'h3' })}</div>
      <div class="actions">${PAGE ? '<a class="btn ghost" href="legal.html" target="_blank" rel="noopener">Open as a web page</a>' : '<span></span>'}<button class="btn" data-act="back">Back</button></div>
    </div></div>`;
}

export function bindLegal(root, game) {
  for (const a of root.querySelectorAll('.legal-sheet a[data-mail]')) {
    a.addEventListener('click', e => {
      e.preventDefault();
      const lg = game.leaveGuard;
      if (lg?.external) lg.external(a.href); else location.href = a.href;
    });
  }
}
