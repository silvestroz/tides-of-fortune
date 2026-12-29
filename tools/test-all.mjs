// Runs the scripted tests, one after the other, and says plainly what happened to each: the green light before a merge.
//   npm test                      every test-*.mjs
//   npm test -- --fast            the ones without a browser (a few seconds)
//   npm test -- --only fit,boot   these ones            --skip save,stale   all but these ones
//   npm test -- --soft            software rendering (no GPU, much slower: the time limits follow); TOF_SOFT=1 does it too
//   --shard 2/12                  a twelfth of the browser tests, of about the same length each (GitHub: .github/workflows/tests.yml)
//   --limit 30                    minutes allowed to one test (default 8, 40 in software rendering)
// It builds dist/ (and the single file, for the tests that open it) once and owns its dev server: started on a free port, checked before every test, started again if it
// died. Verdicts:
//   ok       passed
//   FLAKY    failed, then passed when run again alone: a real defect that shows from time to time, to be looked into
//   FAIL     failed twice
//   TIMEOUT  cut by the time limit: says nothing about the game (raise --limit)
//   ENV      the server or the browser went away, twice: says nothing about the game
// Exit code 0 only if everything is ok. Outputs of the tests: <tmp>/tof-tests-*/<name>[-2].log (or TOF_LOGS)
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const has = k => process.argv.includes(k), arg = k => (has(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const SOFT = process.env.TOF_SOFT === '1' || has('--soft'), LIMIT = (+arg('--limit') || (SOFT ? 40 : 8)) * 60000;
const only = arg('--only')?.split(','), skip = arg('--skip')?.split(',') || [];
const LOGS = process.env.TOF_LOGS || fs.mkdtempSync(path.join(os.tmpdir(), 'tof-tests-')); fs.mkdirSync(LOGS, { recursive: true });   // one folder a run: two runs may overlap
const ENV_RX = /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|browserType\.launch|Target page, context or browser has been closed|Target crashed|EADDRINUSE/;

// seconds of the long ones in software rendering on two cores, to share them out (60 for the others: no need to be exact)
const COST = { 'contrast.2': 1260, 'contrast.1': 960, fit: 850, 'contrast.3': 750, 'sculpt-duel': 720, 'aftermath.2': 710, 'spawn-hitch': 590, 'aftermath.1': 530, folk: 400, coast: 100, wind: 390, site: 380, save: 380, leave: 320, feed: 300, stale: 275, salvage: 255, onboarding: 220, creatures: 205, screens: 190, colours: 180, 'ui-zones': 155, weather: 150, discoveries: 140, lot4: 125, 'fleet-compare': 120, sneak: 105, interiors: 100, still: 100, split: 95, shipyard: 110, cannons: 100, context: 90, memory: 85, keys: 85 };
const cost = t => COST[t.name] || 60;

// the longest ones run in parts, so that none holds up a machine for an hour
const PARTS = { contrast: [['--part', '1/3'], ['--part', '2/3'], ['--part', '3/3']], aftermath: [['--only', 'sunk,struck,keep,burn'], ['--only', 'release,assist,fault,repair']] };
let tests = fs.readdirSync('tools').filter(f => /^test-.*\.mjs$/.test(f) && f !== 'test-all.mjs').map(f => {
  const src = fs.readFileSync(`tools/${f}`, 'utf8'), name = f.slice(5, -4);
  return { name, file: `tools/${f}`, browser: /playwright/.test(src), dist: /--nobuild/.test(src), args: [...(/--nobuild/.test(src) ? ['--nobuild'] : []), ...(/'--browser'/.test(src) ? ['--browser'] : []),
    ...(name === 'spawn-hitch' && process.env.GITHUB_ACTIONS ? ['--limit', '0'] : [])]   // a shared machine measures no hitches: the paths are run, not timed
  };
}).flatMap(t => (PARTS[t.name] ? PARTS[t.name].map((a, i) => ({ ...t, base: t.name, name: `${t.name}.${i + 1}`, args: [...t.args, ...a] })) : [t]))
  .filter(t => (!only || only.includes(t.name) || only.includes(t.base)) && !skip.includes(t.name) && !skip.includes(t.base) && (!has('--fast') || !t.browser)).sort((a, b) => a.browser - b.browser);
if (arg('--shard')) {   // the longest first, each to the part that has the least to do
  const [k, n] = arg('--shard').split('/').map(Number); if (!(k >= 1 && k <= n)) { console.error('--shard k/n'); process.exit(2); }
  const parts = Array.from({ length: n }, () => ({ t: 0, l: [] }));
  for (const t of tests.filter(t => t.browser).sort((a, b) => cost(b) - cost(a) || (a.name < b.name ? -1 : 1))) { const p = parts.reduce((m, p) => (p.t < m.t ? p : m)); p.l.push(t); p.t += cost(t); }
  tests = parts[k - 1].l;
}
if (has('--fast')) for (const t of tests) t.args = [];
if (only) for (const n of only) if (!tests.some(t => t.name === n || t.base === n)) { console.error(`no test named ${n}`); process.exit(2); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
let vite = null, url = null, restarts = 0;
const alive = () => fetch(url, { signal: AbortSignal.timeout(20000) }).then(r => r.ok, () => false);
const stop = () => { if (vite) { try { process.kill(-vite.pid); } catch {} vite = null; } };
async function server() {
  if (vite && await alive()) return;
  if (vite) { restarts++; stop(); }
  const port = await freePort(); url = `http://127.0.0.1:${port}/`;
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) { await sleep(500); if (await alive()) return; }
  throw new Error('the dev server does not start');
}
process.on('exit', stop); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));

function once(t, n) {
  return new Promise(done => {
    const log = path.join(LOGS, `${t.name}${n > 1 ? '-' + n : ''}.log`), out = fs.openSync(log, 'w');
    const p = spawn(process.execPath, [t.file, ...t.args], { stdio: ['ignore', out, out], detached: true, env: { ...process.env, ...(SOFT ? { TOF_SOFT: '1' } : {}), ...(url ? { TOF_URL: url } : {}) } });
    let cut = false; const timer = setTimeout(() => { cut = true; try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, LIMIT);
    p.on('exit', code => { clearTimeout(timer); try { process.kill(-p.pid, 'SIGKILL'); } catch {} fs.closeSync(out); const text = fs.readFileSync(log, 'utf8'); done({ log, text, state: cut ? 'TIMEOUT' : code === 0 ? 'ok' : ENV_RX.test(text) ? 'ENV' : 'FAIL' }); });
  });
}
const why = r => r.text.split('\n').filter((l, i, a) => l.trim() && (/\bFAIL|FAILED|Error: |ERROR/.test(l) || /FAIL \(\d+\)/.test(a[i - 1] || ''))).slice(0, 4).map(l => '      ' + l.trim().slice(0, 220)).join('\n');

if (tests.some(t => t.dist) && !has('--nobuild')) { console.log('build…'); execSync('npm run build', { stdio: 'ignore' }); if (tests.some(t => /dist-single/.test(fs.readFileSync(t.file, 'utf8')))) execSync('npm run build:single', { stdio: 'ignore' }); }
const res = [], T0 = Date.now(), secs = t => Math.round((Date.now() - t) / 1000);
for (const t of tests) {
  const t0 = Date.now(); if (t.browser) await server();
  let r = await once(t, 1), state = r.state, first = null;
  if (state === 'FAIL' && t.browser && !await alive()) state = r.state = 'ENV';   // the server went away under it
  if (state === 'FAIL' || state === 'ENV') {
    first = r; if (t.browser) await server();
    r = await once(t, 2); state = r.state === 'ok' ? (first.state === 'ENV' ? 'ok' : 'FLAKY') : r.state;
  }
  res.push({ name: t.name, state, s: secs(t0) }); console.log(`${state.padEnd(8)}${t.name.padEnd(18)}${String(secs(t0)).padStart(5)} s`);
  if (state !== 'ok' && process.env.GITHUB_ACTIONS) console.log(`::error title=${state} ${t.name}::${why(state === 'FLAKY' ? first : r).trim().replace(/%/g, '%25').replace(/\n/g, '%0A') || 'see the logs'}`);   // shown on the run's page
  if (state !== 'ok') console.log(`${why(state === 'FLAKY' ? first : r)}\n      ${(state === 'FLAKY' ? first : r).log}`);
}
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Seconds::${res.map(r => `${r.name} ${r.s}`).join(', ')}`);   // to keep COST true
const n = s => res.filter(r => r.state === s).length, bad = res.filter(r => r.state !== 'ok');
console.log(`\n${n('ok')}/${res.length} ok${['FLAKY', 'FAIL', 'TIMEOUT', 'ENV'].filter(n).map(s => ` · ${n(s)} ${s}`).join('')} · ${Math.round(secs(T0) / 60)} min${restarts ? ` · dev server restarted ${restarts}×` : ''}`);
if (bad.length) console.log(bad.map(b => `${b.state} ${b.name}`).join(', ')); else console.log('GREEN LIGHT');
process.exit(bad.length ? 1 : 0);
