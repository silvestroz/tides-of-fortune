// Loading failures: the loading screen (#boot) must say something useful instead of turning forever or asking to
// reload when that cannot help.
//   1. no WebGL 2 (Chromium --disable-3d-apis): the WebGL 2 message (hardware acceleration, driver, browser);
//   2. a browser too old for the code: a module that cannot be parsed (simulated in a copy of dist/) → the “too old”
//      message, within seconds, from the watchdog of index.html (src/main.js never runs);
//   3. a code file that cannot be downloaded (404, same copy) → “could not be downloaded”;
//   4. the single-file build (dist-single/, opened from file://) still loads, without message or console error.
// usage: node tools/test-boot.mjs [--nobuild]   (runs npm run build and build:single first, unless --nobuild)
//   1 uses the dev server (TOF_URL); 2 and 3 serve their copy on a free port.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { BASE, launchOpts } from './_env.mjs';

let fails = 0, n = 0;
const ok = (c, msg) => { n++; console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) fails++; };
if (!process.argv.includes('--nobuild')) {
  execSync('npm run build', { stdio: 'ignore' });
  execSync('npm run build:single', { stdio: 'ignore' });
}
const bootState = p => p.evaluate(() => ({ fail: !!document.getElementById('boot')?.classList.contains('fail'), msg: document.querySelector('#boot .msg')?.textContent.trim(), game: !!window.__game, main: !!window.__tofMain }));

// a copy of dist/ served on a free port (as Vercel does: / = the page)
function serve(root) {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/tides-of-fortune.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file));
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

// ---- 1. no WebGL 2
{
  const browser = await chromium.launch(launchOpts(['--disable-3d-apis', '--disable-dev-shm-usage']));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(BASE + '?telemetry=0', { timeout: 120000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 120000, polling: 200 }).catch(() => null);
  const s = await bootState(page);
  ok(s.fail && /WebGL 2/.test(s.msg) && /hardware acceleration/.test(s.msg) && !/Reload/.test(s.msg), `no WebGL 2: “${s.msg}”`);
  await browser.close();
}

// ---- 2 and 3: a copy of the build with a broken or missing code file
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tof-boot-'));
fs.cpSync('dist', tmp, { recursive: true });
const three = fs.readdirSync(path.join(tmp, 'assets')).find(f => /^three-.*\.js$/.test(f));
ok(!!three, `three.js chunk in the build (${three})`);
const { server, url } = await serve(tmp);
const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
for (const [label, act, want] of [
  ['a module this browser cannot parse', () => fs.appendFileSync(path.join(tmp, 'assets', three), '\n%%% static {'), /too old/],
  ['a code file that cannot be downloaded', () => fs.rmSync(path.join(tmp, 'assets', three)), /could not be downloaded/],
]) {
  act();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const t0 = Date.now();
  await page.goto(url + '?telemetry=0', { timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('fail'), null, { timeout: 30000, polling: 200 }).catch(() => null);
  const s = await bootState(page);
  ok(s.fail && want.test(s.msg) && !s.main, `${label}: “${s.msg}” after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.close();
}
await browser.close(); server.close();
fs.rmSync(tmp, { recursive: true, force: true });

// ---- 4. the single file, offline
{
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage', '--allow-file-access-from-files']));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' && !/ReadPixels|fonts\.g/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message.slice(0, 160)));
  await page.goto('file://' + path.resolve('dist-single/tides-of-fortune.html') + '?quality=low&dynres=0&portraits=0', { timeout: 300000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 300 }).catch(() => null);
  const s = await page.evaluate(() => ({ ready: !!window.__ready, err: window.__error || null, boot: !!document.getElementById('boot'), menu: !!window.__game?.hud?.menu?.isOpen }));
  ok(s.ready && !s.err && s.menu, `single file from file://: ready, title screen (${JSON.stringify(s)})`);
  await page.waitForTimeout(2000);
  ok(!errs.length, `single file: console errors ${errs.slice(0, 3).join(' | ') || 'none'}`);
  await browser.close();
}
console.log(fails ? `\n${fails} FAILURE(S) out of ${n}` : `\nALL OK (${n})`);
process.exit(fails ? 1 : 0);
