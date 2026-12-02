// Legal notice and privacy: the one source of the text shown by the title screen's “Legal notice & privacy” sheet
// (src/ui/legal.js, also reached from Options → Statistics) and of the static page legal.html written beside the game
// by tools/build.mjs (served by the dev server too, vite.config.js), readable even when the game cannot start (the
// failed loading screen links to it). Pure data and helpers, importable in node.
// Facts to keep true when the game changes: what the statistics send (src/core/telemetry.js, src/data/telemetry.js),
// what the captain's feed receives (mailBody() of src/data/feed.js), the fonts served by the site (src/ui/fonts.css).
// API:
//   LEGAL                        { title, updated, contact, sections: [{ id, title, paras: [text] }] }
//   legalSectionsHtml({ h })     the sections as HTML: text escaped, email addresses and https:// addresses as links
//                                (mailto: links carry data-mail, the others open in a new tab); h = heading tag
//   legalPage()                  the static page: a whole HTML document, no script, the game's own fonts
import { FEED } from './feed.js';

const MAIL = FEED.address;

export const LEGAL = {
  title: 'Legal notice & privacy',
  updated: '2 December 2026',
  contact: MAIL,
  sections: [
    { id: 'publisher', title: 'Publisher', paras: [
      'Tides of Fortune (tides-of-fortune.fr) is published by Adrien Pétillot, a private individual, on a non-professional basis. He is also the director of publication.',
      `Contact: ${MAIL}. As French law allows non-professional publishers (LCEN, article 6-III-2), his postal details are held by the host and are not published.`,
    ] },
    { id: 'host', title: 'Hosting', paras: [
      'The site is hosted by Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, United States: https://vercel.com',
    ] },
    { id: 'saves', title: 'Your game stays with you', paras: [
      'Your saved game, your settings, your badges and your roll of honour are kept in your own browser (its local storage). They are never sent anywhere. Clearing this site’s data in your browser deletes them.',
    ] },
    { id: 'stats', title: 'Visit statistics', paras: [
      'To see how the game is played and what to improve, the site counts visits with Vercel Web Analytics, which sets no cookie. For each page viewed, Vercel records the page address, the site you came from, your country, region and city, the type of device, its system and the browser. It tells visits apart by a code worked out from the request and discarded after 24 hours, and does not tie the statistics to your IP address (Vercel’s notice: https://vercel.com/docs/analytics/privacy-policy).',
      'The game adds a few anonymous milestones, each counted as a page at most once per visit: loading time (in brackets) or a failed loading, the first steps of a new game, the game mode, a game resumed, a mission failed, a promotion, a prize, a duel won or lost, a defeat (shipwreck, prison or marooning), retirement, smoothness (graphics level and frame rate, in brackets), time played (15, 30 or 60 minutes) and errors (without their content). Nothing you type, no name and no saved game is ever sent.',
      'You can turn this off at any time: Options → Statistics → Off, and it stays off on your next visits. Nothing is counted when your browser sends Do Not Track or Global Privacy Control. Only the first page of your very first visit is counted before you can choose. This light measurement rests on our legitimate interest in improving the game.',
    ] },
    { id: 'feed', title: 'Pictures for the captain’s feed', paras: [
      `When you email a picture to ${MAIL}, we receive your email address, your captain’s name and nickname, the ship and in-game date if you leave them in the mail, your caption and the picture.`,
      'We use them only to choose pictures and show them in the captain’s feed of the game, with your captain’s name, nickname and caption, as you agree to by sending the mail. Your email address is never shown or passed on. A published picture is re-encoded, which strips its hidden data (place, camera, author).',
      'Mails are kept for no more than three months after the picture is published or turned down. A published picture stays in the feed until you ask for it to be taken down.',
      `To have your picture taken down or your mail deleted, write to ${MAIL}: it is done on request, no reason needed. You may also ask what we hold about you, or have it corrected, and you can complain to the CNIL, the French data protection authority: https://www.cnil.fr`,
    ] },
    { id: 'none', title: 'Fonts, advertising, cookies', paras: [
      'The game’s fonts (IM Fell English and IM Fell English SC by Igino Marini, Spectral by Production Type, under the SIL Open Font License) are served by this site itself: nothing is loaded from a third party.',
      'No advertising, no cookie, no account.',
    ] },
  ],
};

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// escaped text with its addresses as links (an address ending a sentence keeps its full stop outside the link)
function linked(text) {
  return esc(text).replace(/(https:\/\/[^\s<]+?|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)(?=[.,;:)]*(?:\s|$))/g, a => (a.startsWith('https://')
    ? `<a href="${a}" target="_blank" rel="noopener noreferrer">${a.replace(/^https:\/\//, '')}</a>`
    : `<a href="mailto:${a}" data-mail>${a}</a>`));
}

export function legalSectionsHtml({ h = 'h3' } = {}) {
  return LEGAL.sections.map(s => `<section class="lg-${s.id}"><${h}>${esc(s.title)}</${h}>${s.paras.map(p => `<p>${linked(p)}</p>`).join('')}</section>`).join('');
}

// the static page: the parchment of the game's sheets on the loading screen's night sea, in the game's fonts
// (served beside it in fonts/); styles inline, no script (the Content-Security-Policy allows inline styles only)
export function legalPage() {
  const face = (fam, style, weight, file) => `@font-face{font-family:'${fam}';font-style:${style};font-weight:${weight};font-display:swap;src:url(fonts/${file}.woff2) format('woff2')}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(LEGAL.title)} · Tides of Fortune</title>
<link rel="icon" href="data:," />
<style>
${face('IM Fell English SC', 'normal', 400, 'im-fell-english-sc-latin-400-normal')}
${face('Spectral', 'normal', 400, 'spectral-latin-400-normal')}
${face('Spectral', 'italic', 400, 'spectral-latin-400-italic')}
html { background: radial-gradient(120% 90% at 50% 20%, #1d3a4d 0%, #10222f 55%, #070e15 100%) fixed #0b1620; }
body { margin: 0; padding: 2.5em 1em; color: #2a1c10; font: 400 17px/1.55 Spectral, Georgia, 'Times New Roman', serif; }
main { max-width: 44em; margin: 0 auto; padding: 2em 2.6em 1.6em; border-radius: .25em;
  background: linear-gradient(180deg, #f5e9c9, #e9d8ae 60%, #dcc58f); box-shadow: 0 .9em 2.4em rgba(0,0,0,.65); }
h1, h2 { font-family: 'IM Fell English SC', Georgia, serif; font-weight: normal; color: #2a1c10; }
h1 { text-align: center; font-size: 2em; margin: 0; letter-spacing: .04em; }
h2 { font-size: 1.3em; margin: 1.3em 0 .3em; color: #6b1a12; border-bottom: 1px solid rgba(70,42,14,.35); }
.upd { text-align: center; font-style: italic; color: #5a4128; margin: .2em 0 1em; }
p { margin: .45em 0; }
a { color: #8e1b1b; }
.back { text-align: center; margin-top: 1.6em; font-style: italic; }
@media (max-width: 600px) { body { padding: 1em .5em; font-size: 16px; } main { padding: 1.4em 1.2em; } }
</style>
</head>
<body>
<main>
<h1>${esc(LEGAL.title)}</h1>
<p class="upd">Tides of Fortune · updated ${esc(LEGAL.updated)}</p>
${legalSectionsHtml({ h: 'h2' }).replace(/ target="_blank" rel="noopener noreferrer"| data-mail/g, '')}
<p class="back"><a href="./">Back to the game</a></p>
</main>
</body>
</html>
`;
}
