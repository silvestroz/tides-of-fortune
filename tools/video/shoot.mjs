// Films the scenes of the presentation videos (tools/video/scenes.js), picture by picture, on the real graphics card.
//   npm run dev                                         in another terminal (TOF_URL for another address, tools/_env.mjs)
//   node tools/video/shoot.mjs <folder> [scene …]       every scene by default; [--jobs 3] scenes filmed side by side
// Writes <folder>/<scene>.clip (H.264 pictures and sound, read by tools/video/cut.mjs) and <scene>.jpg (a contact sheet).
// Uses the installed Chrome (H.264 and AAC encoders). Keys are shown as on a QWERTY keyboard: the film is in English.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { BASE, launchOpts } from '../_env.mjs';

const args = process.argv.slice(2), ji = args.indexOf('--jobs'), jobs = ji >= 0 ? +args.splice(ji, 2)[1] : 3;
const [dir, ...want] = args;
if (!dir) { console.error('usage: node tools/video/shoot.mjs <folder> [scene …] [--jobs 3]'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const here = f => new URL(f, import.meta.url);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-private-network': 'true' };
const store = http.createServer((q, r) => {
  if (q.method !== 'POST') { r.writeHead(204, cors); r.end(); return; }
  const f = fs.createWriteStream(path.join(dir, path.basename(q.url))); q.pipe(f); f.on('finish', () => { r.writeHead(200, cors); r.end('ok'); });
});
await new Promise(r => store.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ ...launchOpts(), channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'en-US', bypassCSP: true });
await context.addInitScript(`window.__store = 'http://127.0.0.1:${store.address().port}'; try { Object.defineProperty(navigator, 'keyboard', { value: undefined }); } catch {}`);
await context.addInitScript({ path: here('rec.js').pathname.replace(/^\/([A-Z]:)/i, '$1') });
await context.addInitScript({ path: here('scenes.js').pathname.replace(/^\/([A-Z]:)/i, '$1') });
const probe = await context.newPage(); await probe.goto('about:blank');
const all = await probe.evaluate(() => Object.fromEntries(Object.entries(window.__scenes).map(([k, s]) => [k, s.q]))); await probe.close();
const list = want.length ? want : Object.keys(all);

// where a page that no longer answers is stuck
const watch = async page => { const c = await context.newCDPSession(page), urls = {}; c.on('Debugger.scriptParsed', s => { urls[s.scriptId] = s.url; }); await c.send('Debugger.enable'); return { c, urls }; };
const stack = async ({ c, urls }) => {
  const paused = new Promise(r => c.once('Debugger.paused', r)); c.send('Debugger.pause').catch(() => {});
  const s = await Promise.race([paused, new Promise(r => setTimeout(r, 4000, null))]);
  return 'busy in ' + (s ? s.callFrames.slice(0, 9).map(f => `${f.functionName} ${(urls[f.location.scriptId] || '').split('/').pop().split('?')[0]}:${f.location.lineNumber + 1}`).join(' < ') : '?');
};

let bad = 0;
const limit = +(process.env.TOF_SCENE_LIMIT || 100);   // seconds for one scene, loading included
const film = async key => {
  const t0 = Date.now(), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('__shot', async () => (await page.screenshot({ type: 'jpeg', quality: 96, animations: 'allow', caret: 'initial' })).toString('base64'));
  try {
    const dbg = await watch(page);
    await page.goto(`${BASE}?${all[key]}`, { waitUntil: 'load', timeout: 120000 });
    let timer; const late = new Promise((_, rej) => { timer = setTimeout(async () => { const at = await Promise.race([page.evaluate(() => `${window.__recStage || 'loading'}, picture ${window.__rec?.k}`), new Promise(r => setTimeout(r, 2000, null))]) || await stack(dbg); rej(new Error('too long: ' + at)); }, limit * 1000); });
    const work = page.evaluate(async key => {
      const R = window.__rec, S = window.__scenes[key]; await R.ready(); window.__recStage = 'staging'; await document.fonts.ready; R.setup(); await S.run(R, R); window.__recStage = 'filming';
      R.audioOffline(((S.pre || 0) + S.n) / R.FPS + 1.5, S.music ? { music: 1, sfx: 0 } : { music: 0, sfx: 1 });
      return R.capture(key, S.n, { pre: S.pre || 0, hud: !!S.hud, windows: S.windows, video: S.video !== false });
    }, key);
    work.catch(() => {});
    const r = await Promise.race([work, late]).finally(() => clearTimeout(timer));
    console.log(JSON.stringify(r), ((Date.now() - t0) / 1000).toFixed(1) + ' s', errors.length ? 'ERRORS ' + [...new Set(errors)].slice(0, 5).join(' | ') : '');
  } catch (e) { bad++; console.log(key, 'FAILED', e.message, [...new Set(errors)].slice(0, 5).join(' | ')); }
  await page.close();
};
const queue = [...list];
await Promise.all(Array.from({ length: Math.min(jobs, list.length) }, async () => { while (queue.length) await film(queue.shift()); }));
await browser.close(); store.close();
process.exit(bad ? 1 : 0);
