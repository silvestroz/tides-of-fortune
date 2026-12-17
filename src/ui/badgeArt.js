// Badge medallions: one inked emblem per badge, drawn by code in the game's ink-and-flat-colour style, set on a disc of
// the tier's metal by CSS (src/ui/badges.css, .bdg-medal.t-bronze|t-silver|t-gold, .t-none not yet earned, .sealed a
// hidden badge not yet earned). No CSS import here (src/game/badges.js imports this module; it stays node-importable).
// Replacing the provisional art by painted images is this one table: an entry of BADGE_ART may be SVG inner markup
// (32 × 32, currentColor) or a 'data:image/…' URL, which badgeIcon() turns into an <img>.
// API: BADGE_ART · SEALED_ART · badgeIcon(id) → '<svg…>' | '<img…>' · medalHtml({ id, tier, tierName, sealed }, { cls })
//   badgeCellHtml(item, { isNew, brief }) → one cell of a badge grid
//   tierPips(tier, hidden) → three small marks, the tiers reached filled
const P = (d, f) => `<path d="${d}"${f ? ` fill="currentColor" fill-opacity="${f}"` : ''}/>`;
const C = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}"${f ? ` fill="currentColor" fill-opacity="${f}"` : ''}/>`;
const both = (d, f = 0.22) => (f ? P(d, f) : '') + P(d);

export const BADGE_ART = {
  broadside: both('M3 17.5 L20 12 L22 17.5 L5 22 Z') + P('M20 12 L23.5 11 L25.4 17 L22 17.5') + C(10, 24.5, 3.6) + C(10, 24.5, 0.9, 1) + P('M14 22.5 L21 26') + C(27.5, 9, 2.2) + C(29.5, 4.8, 1.4) + C(24.8, 5.4, 1.2),
  blade: both('M15 4.5 L16 2 L17 4.5 V20 H15 Z', 0.2) + P('M9.5 20.5 H22.5') + P('M11 20.5 Q11 27.5 16 27.5 Q21 27.5 21 20.5') + P('M16 20.5 V27.5') + C(16, 29.3, 1.4, 1),
  chartmaker: C(16, 17, 12) + both('M16 5 L18.2 14.8 L28 17 L18.2 19.2 L16 29 L13.8 19.2 L4 17 L13.8 14.8 Z', 0.24) + C(16, 17, 1.5, 1) + P('M16 1.5 V4'),
  lordbane: both('M10 15 A6 6 0 1 1 22 15 V18 L20 19 V21.5 H12 V19 L10 18 Z', 0.18) + C(13.6, 14.6, 1.7, 1) + C(18.4, 14.6, 1.7, 1) + P('M15 21.5 V19.8 M17 21.5 V19.8') + P('M5 24 L27 30 M27 24 L5 30') + C(4.4, 23.2, 1.1, 1) + C(27.6, 23.2, 1.1, 1) + C(4.4, 30.8, 1.1, 1) + C(27.6, 30.8, 1.1, 1),
  kingslayer: both('M5 22 L4 11.5 L9.5 16 L15 8 L20.5 16 L26 11.5 L25 22 Z') + P('M5 25.5 H25') + P('M12 21 L28 4.5') + P('M9.2 19.6 L13.4 23.8') + P('M10.8 22.2 L7 26') + C(6, 27, 1.5, 1),
  feared: P('M7 3.5 V29.5') + both('M7 5 Q12 2.5 17 5.5 Q22 8.5 27 5.5 V17 Q22 20 17 17 Q12 14 7 16.5 Z', 0.62) + P('M3.5 29.5 H11'),
  gaolbird: P('M3.5 8.5 H14 M3.5 27 H14 M5 8.5 V27 M9.2 8.5 V27 M13.4 8.5 V14.5 M13.4 21.5 V27') + P('M11.8 16.8 L14.6 15.4 M12 20.2 L14.8 21.4') + both('M15.5 17.5 Q20 9 23.5 15.5 Q26.5 8 31 10.5 Q26 12 24.5 17.5 Q20.5 14 15.5 17.5 Z', 0.3) + C(23.8, 16.6, 1.3, 1),
  storm: both('M18.5 2.5 L11 15 H16.2 L12.5 24.5 L23 10.5 H17.5 L22 2.5 Z', 0.26) + P('M2.5 26.5 Q6.5 23.5 10.5 26.5 T18.5 26.5 T26.5 26.5 T30 25.5 M2.5 30.5 Q6.5 27.8 10.5 30.5 T18.5 30.5 T26.5 30.5'),
  blackspot: both('M8 4.5 H24 L25.5 11 L23.4 16.5 L25.5 22 L24 28.5 H8 L6.6 21 L8.8 15 L6.6 9.5 Z', 0.14) + C(16, 16.5, 4.6, 1),
  merchant: P('M16 6 V27.5 M10 28.5 H22 M5.5 9 H26.5') + C(16, 4.6, 1.4, 1) + P('M5.5 9 L2.5 17 M5.5 9 L8.5 17 M26.5 9 L23.5 17 M26.5 9 L29.5 17') + both('M1.8 17 H9.2 Q5.5 22 1.8 17 Z', 0.25) + both('M22.8 17 H30.2 Q26.5 22 22.8 17 Z', 0.25),
  envoy: both('M3.5 9 H28.5 V25.5 H3.5 Z', 0.14) + P('M3.5 9 L16 18.5 L28.5 9') + C(16, 20.5, 3.8, 0.7) + P('M14.4 20.5 H17.6'),
  treasure: both('M4.5 15.5 H27.5 V27.5 H4.5 Z', 0.2) + both('M4.5 15.5 V11.5 Q16 4.5 27.5 11.5 V15.5', 0.12) + P('M10.5 8.4 V27.5 M21.5 8.4 V27.5') + both('M14 16.5 H18 V21.5 H14 Z', 0.6) + C(9, 4.5, 1, 1) + C(22.5, 3.5, 1, 1) + C(16, 2.5, 1, 1),
  commission: both('M7 6.5 H24 V25.5 H7 Z', 0.12) + both('M5 4 Q5 7.8 8.5 7.8 H25 Q28 7.8 28 4.5 Q28 2 25.5 2 H7.5 Q5 2 5 4 Z', 0.22) + both('M5 24 Q5 28 8.5 28 H25 Q28 28 28 25.2 Q28 22.5 25.5 22.5 H7.5 Q5 22.5 5 24 Z', 0.22) + P('M11 12 H21 M11 15.5 H21 M11 19 H17') + P('M19 21 L17 31 L20 29 L22.5 31 L21.5 21') + C(20.5, 21.5, 3, 0.75),
  commodore: [[0.5, 0.9], [10.5, 1.15], [21.5, 0.9]].map(([x, s]) => both(`M${x} 22.5 H${x + 9.5 * s} L${x + 8 * s} ${22.5 + 2.8 * s} H${x + 1.5 * s} Z`, 0.3) + both(`M${x + 4.6 * s} 21.5 V${22.5 - 15 * s} L${x + 10 * s} ${21 - 1.5 * s} Z`, 0.12) + P(`M${x + 4.6 * s} 22.5 V${22.5 - 16 * s}`)).join('') + P('M1 29 Q7 27 13 29 T25 29 T31 28'),
  rescuer: C(16, 14, 9.5, 0.2) + C(16, 14, 9.5) + C(16, 14, 4.8) + P('M16 4.5 V9.2 M16 18.8 V23.5 M6.5 14 H11.2 M20.8 14 H25.5') + P('M24.5 20 Q28.5 23 27.5 27') + P('M2 28 Q6 25.5 10 28 T18 28 T26 28 T30.5 27'),
  sacker: both('M8.5 28.5 V12.5 H22.5 V28.5 Z', 0.2) + P('M8.5 12.5 V8.5 H11.5 V10.5 H14 V8.5 H17 V10.5 H19.5 V8.5 H22.5 V12.5') + P('M13.4 28.5 V23.5 A2.1 2.1 0 0 1 17.6 23.5 V28.5') + P('M11.5 16.5 V19 M19.5 16.5 V19') + both('M26 13 Q23 9.5 25.5 6.5 Q25.5 9 27.5 8.5 Q27 5 29.5 2.5 Q31 8.5 28.8 12 Q27.5 13.4 26 13 Z', 0.4) + P('M3 28.5 H28'),
  coffers: both('M10.5 11.5 Q5.5 17.5 6.5 23.5 Q7.5 29.5 16 29.5 Q24.5 29.5 25.5 23.5 Q26.5 17.5 21.5 11.5 Z', 0.22) + P('M10.5 11.5 H21.5 M12 11.5 L9.5 6.5 Q16 4.5 22.5 6.5 L20 11.5') + C(16, 21, 4) + C(16, 21, 1.6, 1),
  goodend: both('M4 12 L16 3.5 L28 12 Z', 0.22) + P('M5 12.5 H27 M7.5 13.5 V26 M12.5 13.5 V26 M19.5 13.5 V26 M24.5 13.5 V26 M4 26.5 H28 M2.5 29.5 H29.5') + C(16, 8.6, 1.3, 1),
  // misfortunes
  driftwood: both('M3.5 17.5 L28 12 L29 16.5 L4.5 22 Z', 0.24) + P('M8 18.5 L23.5 15.2') + C(7, 19.4, 0.9, 1) + C(25.6, 15.2, 0.9, 1) + P('M2 26.5 Q6 24 10 26.5 T18 26.5 T26 26.5 T30.5 25.5 M6 30.5 Q10 28.4 14 30.5 T22 30.5') + both('M21 6.5 Q23.5 4.5 26 6.5 Q28.5 4.5 31 6.5', 0),
  oldlag: C(21.5, 22, 6.5, 0.34) + C(21.5, 22, 6.5) + C(19.3, 19.8, 1.3, 1) + P('M3 9 A3.6 3.6 0 1 1 8.6 4.8') + [[8.4, 8.4], [11.2, 11.2], [14, 14], [16.6, 16.6]].map(([x, y]) => C(x, y, 1.9)).join(''),
  sandbank: both('M2.5 25.5 Q16 18 29.5 25.5 Z', 0.26) + P('M15.5 23 Q16.5 15.5 14.5 10.5') + P('M14.5 10.5 Q9.5 8 6 11 M14.5 10.5 Q11.5 5 7 5 M14.5 10.5 Q18.5 5 23.5 6 M14.5 10.5 Q20.5 9 23.5 13.5') + C(26, 5.5, 2.4) + P('M2 29.5 Q6 27.5 10 29.5 T18 29.5 T26 29.5 T30.5 28.5'),
  whiteflag: P('M8 3 V29.5 M4 29.5 H13') + C(8, 2.8, 1.2, 1) + P('M8 5 Q14 3.5 19 7 Q22 9 25 8 V16.5 Q21 18.5 17 15.5 Q12.5 12.5 8 14.5') + P('M12 8.6 Q15 7.6 18 10 M12 11.5 Q15 10.5 18 12.8'),
  pincushion: C(4.6, 27.4, 1.5, 1) + P('M5.6 26.4 L8.4 23.6') + P('M5.8 21.4 L10.6 26.2') + both('M8.4 23.6 L16.8 15.2 L18.6 15.9 L17.7 13.9 L18.4 13.2', 0) + P('M20.5 11.5 L27.5 4.5 L25.2 7.6') + P('M20.8 16.6 L23 18.8 M14.2 10.4 L12 8.2 M22.4 13.4 H25.4'),
  // hidden
  giant: both('M12 22 H30.5 L28 26.5 H14.5 Z', 0.3) + P('M17.5 22 V7 M23 22 V4.5 M28 22 V9') + both('M15.5 9.5 H19.5 V18 H15.5 Z M21 7 H25 V18.5 H21 Z M26 11 H30 V18.5 H26 Z', 0.12) + both('M1.5 25 H8.5 L7.5 27 H2.5 Z', 0.3) + P('M5 25 V19 L8.3 24.5 H5') + P('M1 29.5 Q6 27.5 11 29.5 T21 29.5 T31 29'),
  silverfleet: both('M3 27 L5 21.5 H14 L16 27 Z', 0.24) + both('M16 27 L18 21.5 H27 L29 27 Z', 0.24) + both('M9.5 21.5 L11.5 16 H20.5 L22.5 21.5', 0.24) + P('M24.5 6.5 V12.5 M21.5 9.5 H27.5 M8 9 V12 M6.5 10.5 H9.5'),
  seawolf: both('M19 3.5 A10 10 0 1 0 29 18.5 A7.6 7.6 0 1 1 19 3.5 Z', 0.26) + P('M3.5 29.5 L11 16.5 M8.5 30.5 L16 17.5 M13.5 31 L21 18.5'),
  leviathan: P('M5 30 C5 17 11 9 19 9 C26 9 29 15 26 20 C23 25 16 23 17 18 C18 14 22 15 22 18') + P('M9 30 C9.5 21 13.5 14 19 13.5', 0) + C(8.2, 22, 1.3, 0.5) + C(10.6, 16, 1.3, 0.5) + C(15, 11.6, 1.3, 0.5),   // a tentacle curling
  penniless: both('M3.5 17.5 H28.5 Q27.5 28 16 28 Q4.5 28 3.5 17.5 Z', 0.2) + C(16, 12, 3) + P('M14.6 12 H17.4') + P('M9.5 8 L11 10.5 M22.5 8 L21 10.5 M16 3.5 V6'),
};
// a hidden badge not yet earned: a wax seal with a keyhole
export const SEALED_ART = C(16, 13, 4.2) + P('M13.8 16.4 L12.4 24.5 H19.6 L18.2 16.4', 1) + P('M6 27.5 H26');

const svg = inner => `<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
export function badgeIcon(id) {
  const a = BADGE_ART[id];
  if (typeof a === 'string' && a.startsWith('data:')) return `<img src="${a}" alt="" draggable="false">`;
  return svg(a || SEALED_ART);
}
export function medalHtml(b, { cls = '' } = {}) {
  const t = b.sealed ? 'sealed' : b.tier ? `t-${b.tierName}` : 't-none';
  return `<span class="bdg-medal ${t}${b.mock ? ' mock' : ''}${cls ? ' ' + cls : ''}">${b.sealed ? svg(SEALED_ART) : badgeIcon(b.id)}</span>`;
}
export function tierPips(tier, hidden = false, tierName = '') {
  if (hidden) return tier ? `<span class="bdg-pips"><i class="on ${tierName}"></i></span>` : '';
  return `<span class="bdg-pips">${['bronze', 'silver', 'gold'].map((n, i) => `<i class="${i < tier ? 'on ' : ''}${n}"></i>`).join('')}</span>`;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const capF = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
// one badge of the grid (an item of game.badges.list()): medallion, name and tier marks, title or progress
export function badgeCellHtml(b, { isNew = false, brief = false } = {}) {
  if (b.sealed) return `<div class="bdg-cell sealed" title="A hidden badge: earned by a deed you will know when it is done">${medalHtml(b)}<div class="bdg-txt"><div class="bdg-name">Hidden badge</div><div class="bdg-prog">Sealed until earned</div></div></div>`;
  const tip = b.hidden ? b.what : `${b.what}${b.nextTitle ? ` · next title: ${capF(b.nextTitle)}` : ''}`;
  const line = b.title ? `<div class="bdg-title">${esc(capF(b.title))}</div>` : '';
  const prog = brief ? '' : `<div class="bdg-prog">${esc(b.progress)}</div>${b.tier < 3 && !b.hidden ? `<span class="bdg-bar"><b style="width:${Math.round((b.frac || 0) * 100)}%"></b></span>` : ''}`;
  return `<div class="bdg-cell${b.tier ? '' : ' locked'}${isNew ? ' new' : ''}" data-badge="${b.id}" title="${esc(tip)}">${medalHtml(b)}<div class="bdg-txt"><div class="bdg-name">${esc(b.name)} ${tierPips(b.tier, b.hidden, b.tierName)}</div>${line}${prog}</div></div>`;
}
