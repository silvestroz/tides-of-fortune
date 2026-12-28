// Pictures of the guide (docs/share/guide/): from raw captures of the game to the published JPEGs.
//   node tools/guide/make-images.mjs <folder of PNG captures, named after the keys of PICTURES>
// Writes <key>.jpg (1600 × 900, shown on the pages), og-<slug|game>.jpg (1200 × 630 link previews: the page's picture,
// its big words, the game's name and a “Play now” plate) and icon.svg (the favicon of index.html).
// The captures: tools/shot.mjs with ?quality=ultra (or high for the screens) &dynres=0, 1600 × 900, for example
//   npm run shot -- --shot sailing --tod 16.5 --q "dynres=0&quality=ultra&nohud=1" --out <folder>/sailing.png
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { launchOpts } from '../_env.mjs';
import { PAGES, PICTURES } from './content.mjs';

const from = process.argv[2], out = 'docs/share/guide';
if (!from) { console.error('usage: node tools/guide/make-images.mjs <folder of captures>'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const uri = (f, type) => `data:${type};base64,${fs.readFileSync(f).toString('base64')}`;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const font = uri('public/fonts/im-fell-english-sc-latin-400-normal.woff2', 'font/woff2');
const browser = await chromium.launch(launchOpts());
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const save = async (html, w, h, file, quality) => {
  await page.setViewportSize({ width: w, height: h }); await page.setContent(html);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode())]));
  await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality });
  console.log(file, Math.round(fs.statSync(path.join(out, file)).size / 1024) + ' KB');
};
for (const key of Object.keys(PICTURES)) await save(`<style>body{margin:0}img{display:block;width:1600px;height:900px;object-fit:cover}</style><img src="${uri(path.join(from, key + '.png'), 'image/png')}">`, 1600, 900, `${key}.jpg`, 80);
// link previews are shown small: few words, very large
for (const p of PAGES) await save(`<style>@font-face{font-family:F;src:url(${font})}
body{margin:0;width:1200px;height:630px;position:relative;overflow:hidden;font-family:F;background:#10222f}
img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.s{position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,14,21,0) 34%,rgba(7,14,21,.42) 62%,rgba(7,14,21,.9))}
.t{position:absolute;left:56px;right:56px;bottom:46px;color:#f1d68a}
h1{margin:0 0 26px;font-weight:400;font-size:${p.og.length > 22 ? 104 : 122}px;line-height:.98;padding-bottom:.08em;text-wrap:balance;background:linear-gradient(180deg,#fff5cf 0%,#f1d68a 45%,#d9ae4e 70%,#c08a2e 100%);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #3a2408) drop-shadow(0 6px 12px rgba(0,0,0,.85))}
.r{display:flex;justify-content:space-between;align-items:center;font-size:52px;text-shadow:0 3px 12px rgba(0,0,0,.8)}
b{font-weight:400;font-size:44px;color:#2a1908;text-shadow:none;padding:10px 34px 14px;border-radius:9px;border:2px solid #6e4a14;background:linear-gradient(180deg,#fbe7a6,#d9b55a 50%,#a67c2e)}</style>
<img src="${uri(path.join(from, p.shot + '.png'), 'image/png')}"><div class="s"></div><div class="t"><h1>${esc(p.og)}</h1><div class="r"><span>${p.slug ? 'Tides of Fortune' : 'A free browser pirate game'}</span><b>Play now</b></div></div>`, 1200, 630, `og-${p.slug || 'game'}.jpg`, 84);
await browser.close();
const icon = /<link rel="icon" href="data:image\/svg\+xml,([^"]+)"/.exec(fs.readFileSync('index.html', 'utf8'));
fs.writeFileSync(path.join(out, 'icon.svg'), decodeURIComponent(icon[1]).replace(/'/g, '"'));
