// Captures of the port location stages in one browser session (the boot is paid once).
// usage: node tools/shot-port.mjs --out shots/port [--tabs tavern,market,governor,shipyard] [--sizes 1366x768,1920x1080] [--soft] [--q "tod=20"]
// writes <out>/<tab>-<w>.png ; prints console errors.
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const out = opt('--out', 'shots/port'), tabs = opt('--tabs', 'tavern,market,governor,shipyard').split(','),
  sizes = opt('--sizes', '1366x768,1920x1080').split(',').map(s => s.split('x').map(Number)), extra = opt('--q', '');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(launchOpts());
const todo = tabs.filter(t => sizes.some(([w]) => !fs.existsSync(`${out}/${t}-${w}.png`)));
if (!todo.length) process.exit(0);
const page = await browser.newPage({ viewport: { width: sizes[0][0], height: sizes[0][1] }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
await page.goto(`${BASE}?shot=port&tab=${todo[0]}${extra ? '&' + extra : ''}`, { waitUntil: 'load', timeout: 600000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000, polling: 500 });
const frames = n => page.evaluate(n => new Promise(r => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
for (const tab of todo) {
  await page.evaluate(async tab => { const g = window.__game; g.ports.goto(tab, true); await g.ports.stage?.ready; }, tab);
  for (const [w, h] of sizes) {
    if (fs.existsSync(`${out}/${tab}-${w}.png`)) continue;
    await page.setViewportSize({ width: w, height: h });
    await frames(6);
    await page.screenshot({ path: `${out}/${tab}-${w}.png`, timeout: 0 });
    console.log(`saved ${out}/${tab}-${w}.png`);
  }
}
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].slice(0, 20).join('\n'));
await browser.close();
