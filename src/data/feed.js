// Captain's feed: the players' pictures chosen by the makers and shown on the title screen, and the pictures the
// player takes in game (P) to send them. Pure data and helpers, importable in node (tools/feed-add.mjs, tests).
// No server: the player mails a picture (mailto: link, attached by hand), the makers publish it with
// tools/feed-add.mjs into public/feed/ (feed.json + <id>.jpg + <id>-thumb.jpg), served beside the game.
// API:
//   FEED                        address, paths, limits (the mail address lives here only)
//   PHOTO                       the in-game picture: size cap, JPEG quality, size budget, slip and flash timings
//   normalizeFeed(json)         → clean entries (newest first), whatever the hand-edited JSON holds; [] if unusable
//   photoFileName(captain, now) → “tides-of-fortune-elias-thorne-2026-11-26-143205.jpg”
//   slug(text)                  → “elias-thorne” (ASCII, lower case, hyphens)
//   gameDateLabel(date)         → “12 June 1662” (game.state.date, month 1–12)
//   mailtoUrl(info)             → mailto: link with subject and body prefilled (info: { captain, nickname, ship,
//                               shipType, date, file }, every field optional)
//   mailBody(info)              → the body text alone (shown in the share sheet's tests)
//   readMailBody(text)          → { captain, nickname, caption } read back from such a body pasted into a text file
//                               (tools/feed-add.mjs --from); a missing field is ''
import { MONTHS } from '../core/i18n.js';

export const FEED = {
  address: 'captain@tides-of-fortune.fr',
  url: 'feed/feed.json',          // relative to the page: same origin, beside tides-of-fortune.html
  dir: 'feed/',                   // <id>.jpg (large) and <id>-thumb.jpg
  maxEntries: 60,                 // entries kept from the JSON
  onTitle: 4,                     // thumbnails on the title screen's panel
  idleDelay: 1200,                // ms after the title is shown before the JSON is asked for (idle time)
  timeout: 8000,                  // ms: a feed that does not answer by then is simply not shown
  maxText: { captain: 40, nickname: 48, caption: 140 },
};

export const PHOTO = {
  maxSide: 1920,                  // longest side of the picture (px); smaller canvases are kept as they are
  quality: 0.9,                   // JPEG quality, lowered to `fallbackQuality` if the file is above `maxBytes`
  fallbackQuality: 0.8,
  maxBytes: 1.5 * 1048576,
  slipS: 8,                       // seconds the confirmation slip stays (kept while the mouse is over it)
  flashMs: 260,
  modes: ['sail', 'port', 'duel', 'land', 'sneak'],   // game modes where P takes a picture (a 3D view is shown)
};

const ID_RX = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');

// Hand-edited JSON → trusted shape: { id, date, captain, nickname, caption, w, h }. Bad entries are dropped, text is
// kept as plain text (escaped when rendered), ids are restricted to the characters of a file name.
export function normalizeFeed(json) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.entries) ? json.entries : [];
  const out = [], seen = new Set();
  for (const e of list) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID_RX.test(e.id) || seen.has(e.id)) continue;
    const captain = str(e.captain, FEED.maxText.captain);
    if (!captain) continue;
    const w = Math.round(+e.w), h = Math.round(+e.h);
    seen.add(e.id);
    out.push({
      id: e.id, captain,
      nickname: str(e.nickname, FEED.maxText.nickname),
      caption: str(e.caption, FEED.maxText.caption),
      date: typeof e.date === 'string' && DATE_RX.test(e.date) ? e.date : '',
      w: w > 0 && w < 10000 ? w : 1600, h: h > 0 && h < 10000 ? h : 900,
    });
    if (out.length >= FEED.maxEntries) break;
  }
  return out.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));
}

export function slug(text) {
  return String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

export function photoFileName(captain, now = new Date()) {
  const p = n => String(n).padStart(2, '0');
  const d = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `tides-of-fortune-${slug(captain) || 'captain'}-${d}.jpg`;
}

export function gameDateLabel(d) {
  if (!d || !d.year) return '';
  return `${d.day ?? 1} ${MONTHS[((d.month ?? 1) - 1 + 12) % 12]} ${d.year}`;
}

// the labels of the lines readMailBody() looks for (a “Nickname:” line is also read when the makers add one by hand)
const MAIL_LABEL = { captain: 'Captain:', caption: 'Caption (optional):' };
const NO_NAME = '(your captain’s name)';

export function mailBody({ captain, nickname, ship, shipType, date, file } = {}) {
  const who = captain ? (nickname ? `${captain}, ${nickname}` : captain) : NO_NAME;
  const vessel = ship ? `${ship}${shipType ? ` (${shipType})` : ''}` : '';
  return [
    'Ahoy, makers of Tides of Fortune,',
    '',
    'Here is a picture from my voyage for the captain’s feed.',
    '',
    `${MAIL_LABEL.captain} ${who}`,
    ...(vessel ? [`Ship: ${vessel}`] : []),
    ...(date ? [`In-game date: ${date}`] : []),
    `${MAIL_LABEL.caption} `,
    '',
    `>> Please attach the picture you saved${file ? ` (${file})` : ''}: it is in your downloads folder. A mail link cannot attach it for you.`,
    '',
    'By sending this picture, I agree that it may be shown in Tides of Fortune, in the captain’s feed, with my captain’s name.',
  ].join('\r\n');
}

export function readMailBody(text) {
  const out = { captain: '', nickname: '', caption: '' };
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const LABEL_RX = /^\s*(?:>\s*)*(captain|nickname|caption)\s*(?:\(optional\))?\s*:(.*)$/i;
  // a caption written on the lines under its label: up to a blank line, the attachment reminder or another label
  const stop = l => !l.trim() || /^\s*>>/.test(l) || /^\s*By sending/i.test(l) || LABEL_RX.test(l) || /^\s*(?:Ship|In-game date)\s*:/i.test(l);
  const seen = new Set();
  let nick = '';
  for (let i = 0; i < lines.length; i++) {
    const m = LABEL_RX.exec(lines[i]);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    let v = m[2];
    if (k === 'caption' && !v.trim()) { const more = []; for (let j = i + 1; j < lines.length && !stop(lines[j]); j++) more.push(lines[j]); v = more.join(' '); }
    v = str(v, 1000);
    if (k === 'captain') {
      if (v === NO_NAME) continue;
      const n = /^(.+?),\s*(the\s.+)$/i.exec(v);   // “Name, the Nickname”, as mailBody() writes it
      if (n) { out.captain = n[1].trim(); nick = n[2].trim(); } else out.captain = v;
    } else out[k] = v;
  }
  if (!out.nickname) out.nickname = nick;
  return out;
}

export function mailtoUrl(info = {}) {
  const subject = `A picture for the captain’s feed${info.captain ? ` · Captain ${info.captain}` : ''}`;
  return `mailto:${FEED.address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(mailBody(info))}`;
}
