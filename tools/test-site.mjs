// Test of what the site sends and loads: Content-Security-Policy, self-hosted fonts, legal notice, ship plans.
// Node part: tools/csp.mjs (hashes as the browser computes them, CR LF read as LF, check, vercel.json rewritten with
// nothing else moved); the build fails when an inline script is changed or added without its hash, and `npm run csp`
// (build --csp) puts vercel.json right; vercel.json (no third party in the policy, Permissions-Policy keeping
// web-share and clipboard-write); fonts.css ↔ public/fonts (every file named exists and is used, a licence per family,
// nothing from Google left in the sources or the build); the legal text (publisher, contact, retention, the host's
// address, legal.html of the build = its source, no script); the ship plans kept only when they are path data.
// --browser: the published build (dist/, built by the node part) served with vercel.json's headers, as Vercel does:
// title with the captain's feed loaded, legal sheet (footer, Options → Statistics, mail link through the leave guard),
// legal.html, character sheet, sea, map, Ledger, picture (P), a port and every tab, boarding duel, duel stages, town
// assault, sneaking: no Content-Security-Policy violation, no request outside the site, the fonts from /fonts/, the
// island relief baked in workers (blob: workers allowed), zero console error. Then the single offline file
// (build:single) opened from disk: no request but file:, data: and blob:, the fonts embedded and loaded.
// Usage: node tools/test-site.mjs [--browser] [--nobuild] [--soft]   (one Chromium at a time; serves dist/ itself)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { inlineScriptHashes, cspOf, checkCsp, withHashes } from './csp.mjs';

const results = [];
const check = (name, ok, info = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const sh = t => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`;
const build = (...a) => { try { return { ok: true, out: execFileSync('node', ['tools/build.mjs', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) }; } };

// ---------------- node: the hash helpers
{
  const h = inlineScriptHashes('<script>a</script><script src="x.js"></script><script type="module">b()</script>\n<SCRIPT>a</SCRIPT>');
  check('csp: inline scripts hashed (src skipped, duplicates once)', h.length === 2 && h[0] === sh('a') && h[1] === sh('b()'), h.join(' '));
  check('csp: data blocks (structured data) left out, they never run', inlineScriptHashes('<script type="application/ld+json">{}</script>').length === 0);
  check('csp: CR LF read as LF, as the browser does', inlineScriptHashes('<script>x\r\ny\rz</script>')[0] === sh('x\ny\nz'));
  const vj = JSON.stringify({ headers: [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'sha256-OLD='; img-src 'self'" }, { key: 'X', value: 'y' }] }] }, null, 2);
  const r = checkCsp(['<script>a</script>'], vj);
  check('csp: a script missing from the policy, a stale hash', r.missing[0] === sh('a') && r.stale[0] === "'sha256-OLD='");
  const nv = withHashes(vj, [sh('a')]), np = cspOf(nv);
  check('csp: rewritten policy lists exactly the new hash, the rest untouched', np === `default-src 'self'; script-src 'self' ${sh('a')}; img-src 'self'` && nv.replace(np, '') === vj.replace(cspOf(vj), ''), np);
}

// ---------------- node: the build checks vercel.json; npm run csp puts it right
const VJ = fs.readFileSync('vercel.json', 'utf8'), IDX = fs.readFileSync('index.html', 'utf8');
try {
  if (!process.argv.includes('--nobuild')) {
    const b0 = build();
    check('build: passes, the policy allows the page', b0.ok && /allows every inline script/.test(b0.out), b0.out.trim().split('\n').pop());
    const csp0 = cspOf(VJ);
    fs.writeFileSync('vercel.json', VJ.replace(/'sha256-[^']+'/, "'sha256-AAAA'"));
    const b1 = build();
    check('build: fails when the page has an inline script the policy does not allow, and names the fix', !b1.ok && /npm run csp/.test(b1.out), b1.out.trim().split('\n').slice(-2).join(' / '));
    fs.writeFileSync('index.html', IDX.replace('</body>', '  <script>/* another inline script */</script>\n</body>'));
    fs.writeFileSync('vercel.json', VJ);
    const b2 = build();
    const b3 = build('--csp'), vj3 = fs.readFileSync('vercel.json', 'utf8');
    check('build: a new inline script stops the build; npm run csp adds its hash', !b2.ok && b3.ok && cspOf(vj3).includes(sh('/* another inline script */')) && build().ok, b3.out.trim().split('\n').filter(l => /vercel\.json/.test(l)).join(' / '));
    fs.writeFileSync('index.html', IDX);
    const b4 = build('--csp'), vj4 = fs.readFileSync('vercel.json', 'utf8');
    check('build: script removed → npm run csp drops its hash, vercel.json back to the committed one, byte for byte', b4.ok && vj4 === VJ && cspOf(vj4) === csp0);
  }
} finally { fs.writeFileSync('vercel.json', VJ); fs.writeFileSync('index.html', IDX); }

// ---------------- node: vercel.json
{
  const v = JSON.parse(VJ), all = v.headers.find(h => h.source === '/(.*)').headers, get = k => all.find(h => h.key === k)?.value || '';
  const csp = get('Content-Security-Policy'), pp = get('Permissions-Policy');
  check('vercel.json: policy names no other site (no Google), fonts from the site', csp && !/https?:|googleapis|gstatic/.test(csp) && /font-src 'self'(;|$)/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp), csp.slice(0, 120));
  check('vercel.json: scripts by hash only (no unsafe-inline / unsafe-eval for scripts), workers from blob:', !/script-src[^;]*unsafe/.test(csp) && /worker-src 'self' blob:/.test(csp));
  check('vercel.json: Permissions-Policy, web-share and clipboard-write left alone', /camera=\(\)/.test(pp) && /microphone=\(\)/.test(pp) && !/web-share|clipboard/.test(pp), pp);
  if (fs.existsSync('dist/tides-of-fortune.html')) {
    const r = checkCsp(['dist', 'dist/guide'].flatMap(d => fs.readdirSync(d).filter(f => f.endsWith('.html')).map(f => fs.readFileSync(`${d}/${f}`, 'utf8'))), VJ);
    check('vercel.json: allows exactly the inline scripts of the built pages', !r.missing.length && !r.stale.length, JSON.stringify(r.missing.concat(r.stale)));
  }
}

// ---------------- node: fonts
{
  const css = fs.readFileSync('src/ui/fonts.css', 'utf8'), named = [...css.matchAll(/url\(\/fonts\/([\w.-]+)\)/g)].map(m => m[1]);
  const files = fs.readdirSync('public/fonts'), woff = files.filter(f => f.endsWith('.woff2'));
  check('fonts: every file of fonts.css is in public/fonts and every file there is used', named.length === 11 && named.every(f => woff.includes(f)) && woff.every(f => named.includes(f)), `${named.length} faces, ${woff.length} files`);
  check('fonts: an OFL licence for each family', ['OFL-IM-Fell-English.txt', 'OFL-IM-Fell-English-SC.txt', 'OFL-Spectral.txt'].every(f => files.includes(f) && /SIL OPEN FONT LICENSE Version 1\.1/.test(fs.readFileSync(`public/fonts/${f}`, 'utf8'))));
  check('fonts: swap, unicode ranges', (css.match(/font-display: swap/g) || []).length === 11 && (css.match(/unicode-range:/g) || []).length === 11);
  const google = f => /fonts\.(googleapis|gstatic)\.com/.test(fs.readFileSync(f, 'utf8'));
  check('fonts: nothing from Google in index.html or the build', !google('index.html') && (!fs.existsSync('dist/tides-of-fortune.html') || !google('dist/tides-of-fortune.html')));
  check('fonts: the two preloads of the loading screen exist', [...IDX.matchAll(/rel="preload" href="\/fonts\/([\w.-]+)"/g)].map(m => m[1]).filter(f => woff.includes(f)).length === 2);
}

// ---------------- node: legal text and page, ship plans
{
  const { LEGAL, legalPage, legalSectionsHtml } = await import('../src/data/legal.js');
  const all = JSON.stringify(LEGAL), page = legalPage();
  check('legal: publisher, contact and retention filled in (no placeholder left)', !/\{\{/.test(all) && !/\{\{/.test(page) && ['Adrien Pétillot', 'LCEN, article 6-III-2', 'no more than three months'].every(t => all.includes(t) && page.includes(t)));
  check('legal: host with its address, contact address, statistics opt-out, no cookie', ['Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, United States', 'captain@tides-of-fortune.fr', 'Options → Statistics', 'Do Not Track', 'Global Privacy Control', 'No advertising, no cookie'].every(t => all.includes(t)));
  const sec = legalSectionsHtml();
  check('legal: mail addresses and web addresses made links (the web ones in a new tab)', /<a href="mailto:captain@tides-of-fortune\.fr" data-mail>captain@tides-of-fortune\.fr<\/a>/.test(sec) && /<a href="https:\/\/www\.cnil\.fr" target="_blank" rel="noopener noreferrer">www\.cnil\.fr<\/a>/.test(sec) && !/<a [^>]*>[^<]*[.)]<\/a>/.test(sec));
  check('legal.html: no script, the game\'s fonts from fonts/, a way back to the game', !/<script/i.test(page) && /url\(fonts\/im-fell-english-sc-latin-400-normal\.woff2\)/.test(page) && /href="\.\/"/.test(page));
  if (fs.existsSync('dist/legal.html')) check('legal.html: the build writes it from its source', fs.readFileSync('dist/legal.html', 'utf8') === page);
  const { cleanPlans } = await import('../src/ui/port/shipPlans.js');
  const plans = JSON.parse(fs.readFileSync('public/data/ship-plans.json', 'utf8')), c = cleanPlans(plans);
  check('ship plans: the published file is kept whole', c && Object.keys(c).length === Object.keys(plans).length && c.brig === plans.brig);
  const bad = cleanPlans({ brig: 'm1 2l3 4z', sloop: 'm0 0"/><script>alert(1)</script>', ['__proto__']: 'm1', toString: 'm1', nao: 42 });
  check('ship plans: anything but path data is dropped', JSON.stringify(bad) === '{"brig":"m1 2l3 4z"}' && cleanPlans([]) === null && cleanPlans('x') === null, JSON.stringify(bad));
}

if (process.argv.includes('--browser')) await browserPart();
const ok = results.every(Boolean);
console.log(`\n${results.filter(Boolean).length}/${results.length} ${ok ? 'OK' : 'FAILED'}`);
process.exit(ok ? 0 : 1);

// dist/ served as Vercel serves it: the rewrite of "/" and every header rule of vercel.json whose source matches
function serveLikeVercel() {
  const v = JSON.parse(fs.readFileSync('vercel.json', 'utf8')), root = path.resolve('dist');
  // Vercel's sources here: literal paths, "(.*)" for any part, "\\." for a dot
  const rx = src => new RegExp('^' + src.replace(/\(\.\*\)|\\\.|\./g, m => (m === '(.*)' ? '(.*)' : '\\.')) + '$');
  const rules = (v.headers || []).map(r => ({ re: rx(r.source), headers: r.headers }));
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const to = (v.rewrites || []).find(r => r.source === url)?.destination || url;
    const file = path.join(root, to);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    for (const r of rules) if (r.re.test(url)) for (const { key, value } of r.headers) h[key.toLowerCase()] = value;
    res.writeHead(200, h); res.end(fs.readFileSync(file));
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));   // a free port
}

async function browserPart() {
  const { chromium } = await import('playwright');
  const { launchOpts } = await import('./_env.mjs');
  const { server, url } = await serveLikeVercel();
  const origin = url.replace(/\/$/, '');
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, acceptDownloads: true });
    await ctx.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile || ''}:${e.lineNumber || ''}`)); });
    const page = await ctx.newPage();
    const errors = [], outside = [], fonts = new Set();
    const hdr = await (await fetch(url)).headers;
    check('served build: the page carries the policy of vercel.json', hdr.get('content-security-policy') === cspOf(fs.readFileSync('vercel.json', 'utf8')) && !!hdr.get('permissions-policy'));
    page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text().slice(0, 200)); });
    page.on('pageerror', e => errors.push('[pageerror] ' + e.message.slice(0, 200)));
    ctx.on('request', r => { const u = r.url(); if (u.startsWith(origin + '/fonts/')) fonts.add(u.slice(origin.length)); else if (!u.startsWith(origin + '/') && !/^(data|blob):/.test(u)) outside.push(u); });
    const ev = (fn, a) => page.evaluate(fn, a);
    const wait = ms => page.waitForTimeout(ms);
    const step = async (name, fn) => { try { await fn(); console.log(`      … ${name}`); } catch (e) { check(name, false, String(e).split('\n')[0]); } };

    await page.goto(url + '?quality=low&dynres=0&portraits=0&feed=1', { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 500 });
    if (await ev(() => window.__error)) { check('startup', false, await ev(() => window.__error)); return; }
    check('workers: the island relief baked in blob: workers', ((await ev(() => window.__prebake?.workers)) || 0) > 0, JSON.stringify(await ev(() => window.__prebake)));
    await step('title: the captain\'s feed', async () => {
      await page.waitForFunction(() => window.__game.feed.status === 'ready' && document.querySelectorAll('.feed-panel img').length > 0, null, { timeout: 60000, polling: 250 });
      await page.waitForFunction(() => [...document.querySelectorAll('.feed-panel img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 60000, polling: 250 });
    });
    // every face the game uses (a face loads when some text needs it: asked for here)
    const ff = await ev(async () => { const F = ['16px "IM Fell English SC"', 'italic 16px "IM Fell English"', '16px "IM Fell English"', '16px Spectral', 'italic 16px Spectral', '500 16px Spectral', '600 16px Spectral'];
      await document.fonts.ready; await Promise.all(F.map(f => document.fonts.load(f, 'Aé'))); await Promise.all(F.map(f => document.fonts.load(f, 'Ł'))); return F.map(f => document.fonts.check(f, 'AéŁ')); });
    check('fonts: the seven faces load, Latin and Latin Extended, all from /fonts/', ff.every(Boolean) && fonts.size === 11, `${JSON.stringify(ff)} · ${fonts.size} files: ${[...fonts].map(f => f.replace('/fonts/', '')).join(', ')}`);
    await step('legal sheet from the title footer', async () => {
      await page.click('.menu-foot button.lnk[data-act="legal"]'); await wait(500);
      const L = await ev(() => { const s = document.querySelector('.legal-sheet'); return s && { h: s.querySelector('h2').textContent, n: s.querySelectorAll('section').length, page: s.querySelector('a[href="legal.html"]')?.target, text: s.textContent }; });
      check('legal sheet: opens from the title footer, every section, link to the page', L?.h === 'Legal notice & privacy' && L.n === 6 && L.page === '_blank' && L.text.includes('Adrien Pétillot'), JSON.stringify({ ...L, text: undefined }));
      await ev(() => { window.__mail = []; window.__game.leaveGuard.external = u => window.__mail.push(u); });
      await page.click('.legal-sheet a[data-mail]'); await wait(200);
      check('legal sheet: the mail link goes through the leave guard', (await ev(() => window.__mail))[0] === 'mailto:captain@tides-of-fortune.fr');
      await page.click('.legal-sheet [data-act="back"]'); await wait(300);
      check('legal sheet: Back returns to the title', (await ev(() => window.__game.hud.menu.screen)) === 'title');
      await ev(() => window.__game.hud.menu._go('settings')); await wait(300);
      await page.click('.options-sheet button.lnk[data-act="legal"]'); await wait(300);
      const s2 = await ev(() => window.__game.hud.menu.stack.join('>'));
      await page.click('.legal-sheet [data-act="back"]'); await wait(300);
      check('legal sheet: also from Options → Statistics, Back to Options', s2 === 'title>settings>legal' && (await ev(() => window.__game.hud.menu.screen)) === 'settings', s2);
      await page.click('.options-sheet [data-act="back"]'); await wait(300);
    });
    await step('legal.html', async () => {
      const p2 = await ctx.newPage();
      p2.on('console', m => { if (m.type() === 'error') errors.push('[legal.html] ' + m.text().slice(0, 200)); });
      await p2.goto(url + 'legal.html'); await p2.evaluate(() => document.fonts.ready);
      const r = await p2.evaluate(() => ({ h: document.querySelector('h1')?.textContent, sc: document.fonts.check('16px "IM Fell English SC"'), csp: window.__csp, scripts: document.scripts.length }));
      check('legal.html: served with the policy, the game\'s fonts, no script, no violation', r.h === 'Legal notice & privacy' && r.sc && !r.scripts && !r.csp.length, JSON.stringify(r));
      await p2.close();
    });
    await step('character sheet', async () => { await ev(() => window.__game.hud.menu._go('captain')); await wait(800); });
    await step('sea', async () => {
      await ev(() => window.__game.hud.menu._start());
      await page.waitForFunction(() => window.__game.mode === 'sail', null, { timeout: 120000, polling: 250 });
      await ev(() => { const g = window.__game; g.hud.hints._proAct?.('skip'); g.hud.hints.allowed = false; });
      await wait(4000);
    });
    await step('map', async () => { await ev(() => window.__game.worldMap.open()); await wait(2500); await ev(() => window.__game.worldMap.close()); });
    await step('Ledger', async () => { await ev(() => window.__game.registry.open()); await wait(1500); await ev(() => window.__game.registry.close()); });
    await step('picture (P)', async () => {
      const dl = page.waitForEvent('download', { timeout: 90000 });
      await ev(() => window.__game.photo.request());
      await dl; await wait(800); await ev(() => window.__game.photo.hideSlip?.());
    });
    await step('port, every tab', async () => {
      await ev(() => { const g = window.__game; g.ports.enter(g.islands.ports.find(p => p.faction === g.player.faction && !p.haven)); });
      await page.waitForFunction(() => window.__game.mode === 'port' && window.__game.ports.screen?.isOpen && document.querySelector('.port-layer.show'), null, { timeout: 180000, polling: 500 });
      for (const t of ['market', 'tavern', 'shipyard', 'governor', 'harbour']) {
        await ev(t => window.__game.ports.goto(t, true), t); await wait(3000);
        if (t === 'shipyard') {
          await page.waitForFunction(() => document.querySelector('.shipsil path[d]'), null, { timeout: 60000, polling: 500 }).catch(() => {});
          check('port: the ship plans fetched from the site and drawn at the shipyard', await ev(() => (document.querySelector('.shipsil path[d]')?.getAttribute('d') || '').length > 1000));
        }
      }
      await ev(() => window.__game.ports.leave()); await wait(1500);
    });
    await ev(() => {
      window.__toSail = () => { const g = window.__game; for (const el of document.querySelectorAll('.lb-screen.on, .sn-screen.on')) el.classList.remove('on'); if (g.mode === 'port') { try { g.ports.leave(); } catch {} } g.renderOverride = null; g.mode = 'sail'; g.cameraRig.follow(g.player); };
    });
    await step('boarding duel', async () => {
      await ev(() => { const g = window.__game, p = g.player; const e = g.combat.spawnAI({ type: 'galleon', faction: 'spanish', role: 'patrol', x: p.position.x + 30, z: p.position.z + 2, heading: 0, sailSetting: 0, name: 'San Telmo', crew: 120 }); e.ai.hold = true; e.ai.fireAtWill = false; window.__foe = e; g.duel.start({ opponent: { name: 'Don Rodrigo', faction: 'spanish', difficulty: 0.6 }, setting: e, crewPlayer: 150, crewEnemy: 120, intro: false, seed: 5, noInput: true }); });
      await wait(8000);
      check('boarding duel: on the deck', await ev(() => window.__game.mode === 'duel' && window.__game.duel.active));
      await ev(() => { const g = window.__game; g.duel.abort(); window.__toSail(); g.removeShip?.(window.__foe); });
      await wait(1500);
    });
    for (const scene of ['tavern', 'rampart']) await step(`duel stage: ${scene}`, async () => {
      // the off-deck sets are fetched first (a code chunk of their own); checked at once: with no input the duel may
      // well be over by the end of the wait
      check(`duel stage ${scene}: entered, drawn by its own renderer`, await ev(async s => { const g = window.__game; await g.duel.loadSets(); g.duel.start({ opponent: { name: 'Guard', faction: 'spanish', difficulty: 0.5 }, setting: { scene: s, faction: 'spanish' }, crewPlayer: 1, crewEnemy: 1, intro: false, seed: 5, noInput: true }); return g.duel.active && g.mode === 'duel' && !!g.renderOverride; }, scene));
      await wait(6000);
      await ev(() => { window.__game.duel.abort(); window.__toSail(); }); await wait(1000);
    });
    await step('town assault', async () => {
      check('town assault: the battle starts', await ev(async () => { const g = window.__game; await g.landBattle.start(g.islands.getPort('havana'), { approach: 'land' }); return g.mode === 'land' && g.landBattle.active; }));
      await wait(8000);
      await ev(async () => { const g = window.__game; g.landBattle.forceEnd('player'); await new Promise(r => setTimeout(r, 50)); document.querySelector('[data-act="keep"]')?.click(); await new Promise(r => setTimeout(r, 1500)); window.__toSail(); });
      await wait(1500);
    });
    await step('sneaking', async () => {
      check('sneaking: the town starts', await ev(async () => { const g = window.__game; await g.sneak.start({ kind: 'infiltrate', port: g.islands.getPort('havana') }); return g.mode === 'sneak' && !!g.sneak.sim; }));
      await wait(8000);
      await ev(async () => { const g = window.__game; await g.sneak.forceEnd('success'); await new Promise(r => setTimeout(r, 1500)); window.__toSail(); });
      await wait(1500);
    });
    const csp = await ev(() => window.__csp);
    check('whole walk: no Content-Security-Policy violation', csp.length === 0, csp.slice(0, 5).join(' | '));
    check('whole walk: no request outside the site', outside.length === 0, outside.slice(0, 5).join(' | '));
    check('whole walk: zero console error', errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();

    // the single offline file, from disk
    if (!process.argv.includes('--nobuild')) build('--single');
    const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    const p3 = await ctx2.newPage(), reqs = [], err2 = [];
    ctx2.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) reqs.push(r.url()); });
    p3.on('pageerror', e => err2.push(e.message.slice(0, 200)));
    await p3.goto('file://' + path.resolve('dist-single/tides-of-fortune.html') + '?quality=low&dynres=0&portraits=0', { waitUntil: 'load', timeout: 300000 });
    await p3.waitForFunction(() => window.__ready || window.__error, null, { timeout: 600000, polling: 500 });
    const f3 = await p3.evaluate(async () => { await document.fonts.ready; await Promise.all(['16px "IM Fell English SC"', 'italic 16px Spectral'].map(f => document.fonts.load(f))); return { sc: document.fonts.check('16px "IM Fell English SC"'), sp: document.fonts.check('italic 16px Spectral'), err: window.__error || null, legal: !!document.querySelector('#boot a.legal, .legal-sheet a[href="legal.html"]') }; });
    check('single file: starts from disk, fonts embedded and loaded, no request but file: / data: / blob:', !f3.err && f3.sc && f3.sp && !reqs.length && !err2.length, JSON.stringify({ ...f3, reqs: reqs.slice(0, 3), err2 }));
    await ctx2.close();
  } finally { await browser.close(); server.close(); }
}
