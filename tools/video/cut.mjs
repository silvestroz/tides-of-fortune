// Cuts the filmed scenes into the presentation videos (plans and lettering: tools/video/cut.js).
//   node tools/video/cut.mjs <folder of tools/video/shoot.mjs> [trailer] [gameplay]
//   node tools/video/cut.mjs <folder> grab:<scene>:<picture>,<picture>       single pictures of a clip, full size
// Writes in the same folder <name>.mp4 (1920 x 1080), <name>-github.mp4 (1280 x 720, under the 10 MB GitHub accepts for
// the player of a README) and <name>.jpg (contact sheet).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { launchOpts } from '../_env.mjs';

const [dir, ...want] = process.argv.slice(2);
if (!dir) { console.error('usage: node tools/video/cut.mjs <folder> [trailer] [gameplay]'); process.exit(2); }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-private-network': 'true' };
const css = fs.readFileSync(new URL('../../src/ui/fonts.css', import.meta.url), 'utf8');
const page0 = `<!doctype html><meta charset="utf-8"><style>${css}</style><script>window.__store = location.origin</script>`;   // same origin as the clips
const store = http.createServer((q, r) => {
  const file = q.url.startsWith('/fonts/') ? fileURLToPath(new URL('../../public/fonts/' + path.basename(q.url), import.meta.url)) : path.join(dir, path.basename(q.url));
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html' }); r.end(page0); return; }
  if (q.method === 'GET') { if (!fs.existsSync(file)) { r.writeHead(404, cors); r.end(); return; } r.writeHead(200, cors); fs.createReadStream(file).pipe(r); return; }
  if (q.method !== 'POST') { r.writeHead(204, cors); r.end(); return; }
  const f = fs.createWriteStream(file); q.pipe(f); f.on('finish', () => { r.writeHead(200, cors); r.end('ok'); });
});
await new Promise(r => store.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ ...launchOpts(), channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, bypassCSP: true });
let bad = 0;
const cut = async (name, opts) => {
  const page = await context.newPage(), t0 = Date.now();
  try {
    await page.goto(`http://127.0.0.1:${store.address().port}/`); await page.addScriptTag({ path: new URL('cut.js', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1') });
    if (name.startsWith('grab:')) { const [, key, l] = name.split(':'); await page.evaluate(([k, a]) => window.__cut.grab(k, a), [key, l.split(',').map(Number)]); await page.close(); return; }
    let last = -1, timer; const stuck = new Promise((_, rej) => { timer = setInterval(async () => { const at = await page.evaluate(() => window.__cut.at ?? -2).catch(() => -3); if (at === last) rej(new Error('stuck at picture ' + at)); last = at; }, 25000); });
    const r = await Promise.race([page.evaluate(([n, o]) => window.__cut.build(n, o), [name, opts]), stuck]).finally(() => clearInterval(timer));
    if (/-github/.test(r.file) && r.mb >= 10) { bad++; console.log('TOO BIG for GitHub (10 MB):'); }
    console.log(JSON.stringify(r), ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  } catch (e) { bad++; console.log(name, 'FAILED', e.message); }
  await page.close();
};
// GitHub shows the first picture as the player's thumbnail: no fade-in there
const small = { trailer: 1.28e6, gameplay: 2e6 };
await Promise.all((want.length ? want : ['trailer', 'gameplay']).flatMap(n => n.startsWith('grab:') ? [cut(n)] : [cut(n, { sheet: 30 }), cut(n, { w: 1280, h: 720, vbr: small[n], abr: 128000, constant: true, file: n + '-github', fadeIn: 0 })]));
await browser.close(); store.close();
process.exit(bad ? 1 : 0);
