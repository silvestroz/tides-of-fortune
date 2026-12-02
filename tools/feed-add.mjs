// Publishing tool of the captain's feed (the pictures shown on the title screen, src/ui/feed.js).
// Usage (the player's text never goes through the command line):
//   1. paste the body of the player's mail into a plain text file, e.g. mail.txt (Notepad, or TextEdit in plain text)
//   2. node tools/feed-add.mjs <image> --from mail.txt [--date 2026-11-26]
//      The lines “Captain: Name, the Nickname” and “Caption (optional): …” written by the game (mailBody() of
//      src/data/feed.js) are read; a “Nickname: …” line added by hand also counts; every other line is ignored.
//   node tools/feed-add.mjs --list
//   node tools/feed-add.mjs --remove <id>
//   option for all: --dir <folder> (default public/feed; the tests use a temporary folder)
// Text typed on the command line (--captain "Name" [--nickname "the Bold"] --caption "…", which also override the
// lines of --from) is only for text you wrote yourself: between double quotes PowerShell, zsh and bash run $(…) and
// `…` BEFORE this tool starts, so a player's name pasted there can run a command on your computer. Such values are
// refused when they hold $ ` ; | & < > (the tool cannot undo what the shell already ran: use --from).
// Adding: the picture (JPEG, PNG or WebP) is decoded and re-encoded (which strips every metadata: GPS, camera, author)
// into <id>.jpg (longest side LARGE.side px, never enlarged) and <id>-thumb.jpg (longest side THUMB.side), then the
// entry { id, date, captain, nickname?, caption, w, h } is put at the head of feed.json. The id is the date and the
// captain's name (“2026-11-26-elias-thorne”, “-2”… if taken). Anything that is not a picture is refused.
// Decoding and resizing run in a sandboxed browser, as the picture comes from a stranger: Edge, then Chrome, installed
// on the machine (kept up to date by the system), then Playwright's Chromium (`npx playwright install chromium`) as the
// last resort. A canvas halves the picture step by step down to the size (sharp, no aliasing).
// --unsafe-no-sandbox: only for the test machine, which runs as root where no sandbox can start (tools/test-feed.mjs);
// never for a picture received by mail.
// Exit code 1 with a message on any refusal.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { launchOpts } from './_env.mjs';
import { FEED, slug, readMailBody } from '../src/data/feed.js';

const LARGE = { side: 1600, quality: 0.82 };
const THUMB = { side: 480, quality: 0.8 };
const MAX_INPUT = 40 * 1048576, MIN_SIDE = 320;

const argv = process.argv.slice(2);
const VALUED = ['captain', 'nickname', 'caption', 'date', 'dir', 'from', 'remove'];
const opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const has = k => argv.includes('--' + k);
const fail = msg => { console.error('feed-add: ' + msg); process.exit(1); };
const DIR = path.resolve(opt('dir') || 'public/feed');
const JSON_PATH = path.join(DIR, 'feed.json');

function readFeed() {
  if (!fs.existsSync(JSON_PATH)) return [];
  try { const j = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); return Array.isArray(j) ? j : Array.isArray(j.entries) ? j.entries : []; }
  catch (e) { fail(`${JSON_PATH} is not valid JSON (${e.message}). Fix it by hand first.`); }
}
function writeFeed(entries) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(JSON_PATH, JSON.stringify({ entries }, null, 2) + '\n');
}
function kind(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// a text file pasted by hand: UTF-8 (with or without its mark) or UTF-16 (older Notepad “Unicode”)
function readText(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) { const c = Buffer.from(b.subarray(2)); c.swap16(); return c.toString('utf16le'); }
  return b.toString('utf8').replace(/^\uFEFF/, '');
}

async function launch() {
  const sandbox = !has('unsafe-no-sandbox');
  const tries = [{ channel: 'msedge' }, { channel: 'chrome' }, launchOpts()].map(o => ({ ...o, headless: true, chromiumSandbox: sandbox }));
  let last;
  for (const o of tries) { try { return await chromium.launch(o); } catch (e) { last = e; } }
  const why = /sandbox/i.test(last?.message || '') ? ' (the sandbox could not start: is this running as root?)' : '';
  fail(`no browser could start to decode the picture${why}. Edge, Chrome, then Playwright's Chromium were tried, all sandboxed: install Edge or Chrome, or run “npx playwright install chromium” once, then try again.`);
}

// in the browser: decode, then halve until close, then the last step to the exact size, JPEG
async function resize(buf, mime) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    return await page.evaluate(async ({ b64, mime, sizes }) => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      let bmp;
      try { bmp = await createImageBitmap(new Blob([bytes], { type: mime })); } catch { return { error: 'the file could not be decoded as a picture' }; }
      const out = [];
      for (const { side, quality } of sizes) {
        const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
        let src = bmp, sw = bmp.width, sh = bmp.height;
        while (sw / 2 >= w && sh / 2 >= h) {
          const c = new OffscreenCanvas(Math.round(sw / 2), Math.round(sh / 2)), x = c.getContext('2d');
          x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
          src = c; sw = c.width; sh = c.height;
        }
        const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
        x.fillStyle = '#000'; x.fillRect(0, 0, w, h);   // a transparent PNG gets a black ground, as JPEG has no alpha
        x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
        const blob = await c.convertToBlob({ type: 'image/jpeg', quality });
        const ab = new Uint8Array(await blob.arrayBuffer());
        let s = ''; for (let i = 0; i < ab.length; i += 0x8000) s += String.fromCharCode(...ab.subarray(i, i + 0x8000));
        out.push({ w, h, b64: btoa(s) });
      }
      return { src: { w: bmp.width, h: bmp.height }, out };
    }, { b64: buf.toString('base64'), mime, sizes: [LARGE, THUMB] });
  } finally { await browser.close(); }
}

// ---------------- list
if (has('list')) {
  const E = readFeed();
  if (!E.length) console.log(`(empty) ${JSON_PATH}`);
  for (const e of E) console.log(`${e.id}  ·  ${e.date || '?'}  ·  Captain ${e.captain}${e.nickname ? ', ' + e.nickname : ''}  ·  ${e.caption || ''}`);
  process.exit(0);
}

// ---------------- remove
if (has('remove')) {
  const id = opt('remove');
  if (!id) fail('--remove needs an id (see --list).');
  const E = readFeed(), keep = E.filter(e => e.id !== id);
  if (keep.length === E.length) fail(`no entry “${id}” in ${JSON_PATH}.`);
  writeFeed(keep);
  for (const f of [`${id}.jpg`, `${id}-thumb.jpg`]) { const p = path.join(DIR, f); if (path.dirname(p) === DIR && fs.existsSync(p)) fs.rmSync(p); }
  console.log(`removed ${id} (entry and pictures). ${keep.length} left.`);
  process.exit(0);
}

// ---------------- add
const file = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && VALUED.includes(argv[i - 1].slice(2)) && argv[i - 1].startsWith('--')));
if (!file) fail('usage: node tools/feed-add.mjs <image> --from mail.txt [--date YYYY-MM-DD]\n       node tools/feed-add.mjs --list | --remove <id>');
let mail = { captain: '', nickname: '', caption: '' };
if (has('from')) {
  const from = opt('from');
  if (!from || !fs.existsSync(from) || !fs.statSync(from).isFile()) fail(`--from needs the text file holding the mail's body (no such file: ${from || '(none)'}).`);
  mail = readMailBody(readText(from));
  if (!mail.captain && opt('captain') === undefined) fail(`no “Captain: …” line in ${from}: paste the whole body of the mail, as the game wrote it.`);
}
// text typed on the command line: refused if the shell may already have run part of it
const SHELL_RX = /[$`;|&<>]/;
for (const k of ['captain', 'nickname', 'caption']) {
  const v = opt(k);
  if (v !== undefined && SHELL_RX.test(v)) fail(`--${k} holds “${v.match(SHELL_RX)[0]}”. Never paste a player's text on the command line: PowerShell and zsh run $(…) before this tool can check it. Paste the mail's body into a text file and use --from <file>.`);
}
const pick = k => (opt(k) !== undefined ? opt(k) : mail[k]);
const captain = (pick('captain') || '').trim(), nickname = (pick('nickname') || '').trim(), caption = has('from') ? (pick('caption') || '').trim() : opt('caption');
const date = opt('date') || new Date().toISOString().slice(0, 10);
if (!captain) fail('--from mail.txt is required (or --captain "Name" for a name you wrote yourself).');
if (caption === undefined) fail('--caption "…" is required without --from (an empty one: --caption "").');
for (const [k, v] of [['captain', captain], ['nickname', nickname], ['caption', caption]]) if (v.length > FEED.maxText[k]) fail(`the ${k} is too long (${v.length} characters, ${FEED.maxText[k]} at most)${has('from') ? `: shorten it in ${opt('from')}` : ''}.`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) fail('--date must be YYYY-MM-DD.');
if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail(`no such file: ${file}`);
const buf = fs.readFileSync(file);
if (buf.length > MAX_INPUT) fail(`the file is too large (${(buf.length / 1048576).toFixed(1)} MB, 40 MB at most).`);
const mime = kind(buf);
if (!mime) fail(`${path.basename(file)} is not a JPEG, PNG or WebP picture.`);

const E = readFeed();
const base = `${date}-${slug(captain) || 'captain'}`;
let id = base;
for (let n = 2; E.some(e => e.id === id) || fs.existsSync(path.join(DIR, id + '.jpg')); n++) id = `${base}-${n}`;

const r = await resize(buf, mime);
if (r.error) fail(`${path.basename(file)}: ${r.error}.`);
if (Math.max(r.src.w, r.src.h) < MIN_SIDE) fail(`the picture is too small (${r.src.w} × ${r.src.h}, ${MIN_SIDE} px at least on its longest side).`);
const [big, thumb] = r.out;
fs.mkdirSync(DIR, { recursive: true });
fs.writeFileSync(path.join(DIR, `${id}.jpg`), Buffer.from(big.b64, 'base64'));
fs.writeFileSync(path.join(DIR, `${id}-thumb.jpg`), Buffer.from(thumb.b64, 'base64'));
const entry = { id, date, captain, ...(nickname ? { nickname } : {}), caption, w: big.w, h: big.h };
writeFeed([entry, ...E]);
const kb = f => (fs.statSync(path.join(DIR, f)).size / 1024).toFixed(0);
console.log(`added ${id}: ${big.w} × ${big.h} (${kb(id + '.jpg')} KB), thumbnail ${thumb.w} × ${thumb.h} (${kb(id + '-thumb.jpg')} KB). ${E.length + 1} in the feed.`);
console.log('Publish: commit public/feed/ and push (the deployment serves it beside the game).');
