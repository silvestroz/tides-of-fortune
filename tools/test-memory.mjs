// Memory held for nothing and garbage made every step:
//   1. ship geometry builders (src/ships/art/builder.js) are emptied once their geometry is made: the live
//      GeoBuilder objects (Runtime.queryObjects) hold no vertex arrays after loading nor after the queued builds;
//   2. the first mate's panel (src/ui/mateGuide.js), refreshed every step of the prologue, builds its HTML only when
//      it changes (sampling heap profiler, collected objects included: bytes allocated in mateGuide.js per step);
//   3. the particles' depth sort (src/fx/particles.js) keeps the order of a comparator sort (ties included) and
//      allocates nothing per update;
//   4. the audio context (src/audio/audio.js) sleeps while nothing can be heard (master at 0, or music and effects at
//      0), stays asleep on a key press, wakes when a volume comes back;
//   5. the governor's hall (src/game/ports/stage): no GPU texture left behind by a visit (renderer.info.memory).
// Usage: node tools/test-memory.mjs [--soft] [--visits N]   (dev server: TOF_URL, see tools/_env.mjs)
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';

const visits = +(process.argv[process.argv.indexOf('--visits') + 1]) || 2;
const browser = await chromium.launch(launchOpts(['--enable-precise-memory-info', '--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required']));
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
const cdp = await page.context().newCDPSession(page);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let fails = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ' — ' + detail : ''}`); if (!ok) fails++; };

await page.goto(BASE + '?quality=low', { timeout: 600000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000, polling: 500 });

// ---- 1. ship builders
const builders = async () => {
  // builds in hand (traffic asked ahead of time) are finished first: a builder holds its arrays until its geometry is made
  await page.evaluate(async () => { (await import('/src/ships/shipModel.js')).shipGeometryCache({ finish: true }); window.gc?.(); window.gc?.(); });
  const { result: proto } = await cdp.send('Runtime.evaluate', { expression: `import('/src/ships/art/builder.js').then(m => m.GeoBuilder.prototype)`, awaitPromise: true });
  const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto.objectId });
  const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId, returnByValue: true, functionDeclaration:
    `function () { let n = 0; for (const b of this) for (const k of ['pos', 'nor', 'uv', 'col', 'surf', 'brk', 'piv', 'lodTag', 'distTag', 'idx', 'idxDist']) n += b[k].length; return { live: this.length, numbers: n }; }` });
  await cdp.send('Runtime.releaseObject', { objectId: objects.objectId });
  const heap = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
  return { ...result.value, heap };
};
// the loop is held meanwhile: a frame in between would start the next build of the traffic (a builder in use)
await page.evaluate(() => __game.renderer.setAnimationLoop(null));
let b = await builders();
check(b.numbers < 1e5, 'after loading: ship builders keep no vertex arrays', `${b.live} live builders, ${b.numbers} numbers kept (a hull is ~1 M), JS heap ${b.heap} MB`);
await page.evaluate(() => { const g = __game; g.renderer.setAnimationLoop(ts => g.frame(ts)); });

await page.evaluate(() => { const m = __game.hud.menu; m._go('captain'); m._start(); });
await page.waitForFunction(() => __game.mode === 'sail' && __game.state.tutorials?.goals?.step, null, { timeout: 180000, polling: 200 });
await page.evaluate(() => __game.renderer.setAnimationLoop(null));

// ---- 2. the first mate's panel during the prologue
const step0 = await page.evaluate(() => __game.state.tutorials.goals.step);
const mateBytes = async (n) => {
  await page.evaluate(() => window.gc?.());
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const shown = await page.evaluate((n) => { const g = __game, m = g.hud.hints.mate; for (let i = 0; i < n; i++) g.step(1 / 60); return m.visible; }, n);
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  let bytes = 0;
  const walk = (node, inMate) => { const here = inMate || /mateGuide\.js/.test(node.callFrame.url || ''); if (here) bytes += node.selfSize; for (const c of node.children || []) walk(c, here); };
  walk(profile.head, false);
  return { perStep: bytes / n, shown };
};
const mg = await mateBytes(240);
check(mg.shown, 'prologue: the first mate\'s panel is shown', `step ${step0}`);
check(mg.perStep < 2048, 'prologue: the panel\'s refresh allocates next to nothing per step', `${(mg.perStep / 1024).toFixed(2)} KB/step in mateGuide.js (its HTML is ~62 KB)`);
await page.evaluate(() => __game.hud.hints._proAct('skip'));

// ---- 3. particles: order and garbage of the depth sort
const ps = await page.evaluate(async () => {
  const { ParticleSystem } = await import('/src/fx/particles.js');
  const sys = new ParticleSystem({ capacity: 3000, atlas: null }), p = sys.p;
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2500; i++) { p.reset(); const tie = i % 7 === 0; p.x = tie ? 5 : rnd() * 400 - 200; p.y = tie ? 2 : rnd() * 30; p.z = tie ? -5 : rnd() * 400 - 200; p.life = 1e6; sys.emit(); }
  const THREE = await import([...performance.getEntriesByType('resource')].map(e => e.name).find(n => /deps\/three\.js/.test(n)));
  const ctx = { camera: { position: new THREE.Vector3(0, 10, 0), matrixWorldInverse: new THREE.Matrix4() }, windX: 0, windZ: 0,
    sunDir: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(1, 1, 1), ambient: new THREE.Color(1, 1, 1), waterY: () => -1e9 };
  sys.update(0, ctx);
  // reference: the comparator sort the packed keys replaced (stable: equal distances in index order)
  const n = sys.count, ref = Array.from({ length: n }, (_, i) => i).sort((a, b) => sys.depth[b] - sys.depth[a]);
  let same = true; for (let j = 0; j < n; j++) if (sys.order[j] !== ref[j]) { same = false; break; }
  window.__ps = { sys, ctx };
  return { n, same, ties: 2500 / 7 | 0 };
});
check(ps.same, 'particles: back-to-front order identical to a comparator sort', `${ps.n} particles, ~${ps.ties} at the same distance`);
// a frame's update runs thousands of times a session: measured once optimised (warm-up first)
await page.evaluate(() => { const { sys, ctx } = window.__ps; for (let i = 0; i < 400; i++) { ctx.camera.position.x = i; sys.update(1 / 60, ctx); } window.gc?.(); });
await cdp.send('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
await page.evaluate(() => { const { sys, ctx } = window.__ps; for (let i = 0; i < 200; i++) { ctx.camera.position.x = i; sys.update(1 / 60, ctx); } });
{ const { profile } = await cdp.send('HeapProfiler.stopSampling');
  let bytes = 0; const at = new Map();
  const walk = (node, line) => { const own = /fx\/particles\.js/.test(node.callFrame.url || '') ? node.callFrame.lineNumber + 1 : line; if (own) { bytes += node.selfSize; at.set(own, (at.get(own) || 0) + node.selfSize); } for (const c of node.children || []) walk(c, own); };
  walk(profile.head, 0);
  const top = [...at].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, b]) => `line ${l}: ${(b / 200 / 1024).toFixed(2)} KB`).join(', ');
  check(bytes / 200 < 1024, 'particles: an update of 2,500 sorted particles allocates next to nothing', `${(bytes / 200 / 1024).toFixed(2)} KB/update (the comparator sort copied ~30 KB)${top ? ' — ' + top : ''}`); }

// ---- 4. audio: asleep while nothing can be heard
await page.keyboard.press('Shift');   // the first gesture starts the audio
await page.waitForFunction(() => __game.audio.ctx?.state === 'running', null, { timeout: 30000 }).catch(() => {});
const audio = (patch, wait = 700) => page.evaluate(async ([patch, wait]) => {
  const { saveSettings } = await import('/src/ui/settings.js'); if (patch) saveSettings(__game, patch);
  await new Promise(r => setTimeout(r, wait)); return __game.audio.ctx?.state;
}, [patch, wait]);
const vol0 = await page.evaluate(() => ({ master: __game.settings.master, music: __game.settings.music, sfx: __game.settings.sfx }));
check(await audio(null, 0) === 'running', 'audio: running after the first key press');
check(await audio({ master: 0 }) === 'suspended', 'audio: master at 0 — the context sleeps');
await page.keyboard.press('Shift'); await page.waitForTimeout(400);
check(await audio(null, 0) === 'suspended', 'audio: a key press while silent does not wake it');
check(await audio({ master: vol0.master }) === 'running', 'audio: master back up — awake');
check(await audio({ music: 0, sfx: 0 }) === 'suspended', 'audio: music and effects both at 0 — asleep');
check(await audio({ sfx: vol0.sfx }) === 'running', 'audio: effects back up — awake');
await audio({ music: vol0.music }, 0);

// ---- 5. governor's hall: GPU textures after each visit
await page.evaluate(() => { const g = __game; g.combat.setTrafficTarget?.(0); for (const s of g.ships.slice()) if (s !== g.player) g.removeShip(s); });
const visit = async () => {
  await page.evaluate(() => { const g = __game; g.ports.enter(g.islands.ports.find(q => q.id === 'portroyal')); });
  await page.waitForFunction(() => __game.ports.isOpen, null, { timeout: 120000 });
  await page.evaluate(() => __game.ports.goto('governor', true)); await page.waitForTimeout(500);
  await page.evaluate(() => __game.frame());
  await page.evaluate(() => __game.ports.leave()); await page.waitForTimeout(800);
  return page.evaluate(() => { const g = __game; for (let i = 0; i < 30; i++) g.step(1 / 60); g.frame(); return g.renderer.info.memory.textures; });
};
const tex = [];
for (let i = 0; i <= visits; i++) tex.push(await visit());
check(tex.slice(1).every(t => t === tex[0]), 'governor\'s hall: no GPU texture left behind by a visit', `textures after each visit: ${tex.join(', ')}`);

b = await builders();
check(b.numbers < 1e5, 'after sailing and a port: ship builders keep no vertex arrays', `${b.live} live builders, ${b.numbers} numbers kept, JS heap ${b.heap} MB`);
check(errors.length === 0, 'no console error', errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
