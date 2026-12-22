// Sculpted townspeople (src/game/duel/folk.js): nothing fetched at the title; the first mate alone for a new voyage, his
// face painted from his model; the others on the way into a port; every extra of every place sculpted, or, when a file is
// missing, every one drawn and the port open all the same; geometries given back on leaving.
//   node tools/test-folk.mjs   (Q=low|high)
import { chromium } from 'playwright';
import { BASE, launchOpts } from './_env.mjs';
const Q = process.env.Q || 'low', sfx = Q === 'low' || Q === 'medium' ? '-lite' : '';
const b = await chromium.launch(launchOpts([])), err = [];
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + m, x); if (!c) fails++; };
const PLACES = ['tavern', 'market', 'shipyard', 'governor', 'bank'];
// ?lazy=1: the players' way (under automation the port is otherwise loaded with the game)
async function open(cut) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }), files = [];
  p.setDefaultTimeout(600000);
  p.on('request', r => { const m = /((?:folk|captain)-[a-z-]+)\.bin/.exec(r.url()); if (m) files.push(m[1]); });
  p.on('pageerror', e => err.push(e.message)); p.on('console', m => m.type() === 'error' && !(cut && /Failed to load resource/.test(m.text())) && err.push(m.text()));
  if (cut) await p.route(cut, r => r.abort());
  await p.goto(`${BASE}?quality=${Q}&dynres=0&hints=1&lazy=1`);
  await p.waitForFunction(() => window.__ready || window.__error, null, { timeout: 900000, polling: 500 });
  return { p, files };
}
const sail = async p => { await p.evaluate(() => __game.hud.menu._start()); await p.waitForFunction(() => __game.mode === 'sail'); };
// goes into a port, visits every place, comes out; the people met there
const visit = p => p.evaluate(async places => {
  const g = window.__game, P = g.ports, port = g.islands.ports.find(q => !q.haven && P.attitude(q).cls !== 'hostile'), out = {}, wait = async f => { for (let i = 0; i < 6000 && !f(); i++) await new Promise(r => setTimeout(r, 50)); };
  const { portraitURL } = await import('/src/ui/port/portrait3d.js');
  await (await import('/src/game/duel/folk.js')).loadFolk(g, 9e4);   // a slow machine may need more than the 4 s a player waits
  P.enter(port); await wait(() => P.isOpen);
  for (const t of places) {
    P.goto(t, true); await P.stage.ready; P.stage._render();
    const people = P.stage.cur?.kit.people || [];
    out[t] = { n: people.length, sculpted: people.filter(f => f.o.sculpt).length, outlined: people.filter(f => f.o.sculpt && f.o.outline).length, bad: people.filter(f => Object.values(f.j).some(j => !Number.isFinite(j.quaternion.x + j.position.y))).length };
  }
  const faces = ['governor', 'tavern', 'tavernw', 'shipyard', 'bank', 'guard', 'merchant', 'sailor'].filter(r => !(portraitURL(g, r, 5, port.faction)?.length > 5000));
  P.leave();
  return { out, faces };
}, PLACES);

{
  const { p, files } = await open();
  ok(!files.length, 'title: no figure fetched', files.join(' '));
  await p.evaluate(() => __game.hud.menu._go('captain')); await p.waitForTimeout(1500);
  ok(files.join() === 'folk-mate' + sfx, 'captain\'s screen: the first mate alone', files.join(' '));
  await sail(p);
  await p.waitForFunction(() => __game.hud.hints.mate.faces.worried, null, { timeout: 120000 });
  const m = await p.evaluate(async () => { const M = __game.hud.hints.mate, S = await import('/src/game/duel/sculptCaptain.js'), { portraitURL } = await import('/src/ui/port/portrait3d.js'); return { model: !!S.sculptFolk('mate'), same: portraitURL(__game, 'mate', 1707, M.nation) === M.faces.neutral, moods: new Set(Object.values(M.faces)).size }; });
  ok(m.model && m.same && m.moods === 3, 'prologue: his three faces, from the model', JSON.stringify(m));
  const a = await visit(p);
  ok(new Set(files).size === files.length && files.length >= 11 && files.every(f => !sfx || f.endsWith(sfx)), 'port: every file once', `${files.length}: ${files.join(' ')}`);
  for (const t of PLACES) { const o = a.out[t]; ok(o.n > 0 && o.sculpted === o.n && !o.outlined && !o.bad, `${t}: everyone sculpted`, JSON.stringify(o)); }
  ok(!a.faces.length, 'every speaker has his medallion', a.faces.join(' '));
  const geo = await p.evaluate(async places => {   // the sets alone, the world held still
    const g = __game, S = g.ports.stage, port = g.ports.port, G = []; g.renderer.setAnimationLoop(null);
    for (let i = 0; i < 3; i++) for (const t of places) { S.show(t, port); await S.ready; S._render(); S.clear(); G.push(g.renderer.info.memory.geometries); }
    return G;
  }, PLACES);
  ok(new Set(geo).size === 1, 'geometries given back on leaving a place', geo.join(' '));
  await p.close();
}
{
  const { p, files } = await open(/data\/folk-(guard|mate).*\.bin/);
  await p.evaluate(() => __game.hud.menu._go('captain')); await sail(p);
  await p.waitForFunction(() => __game.hud.hints.mate.faces.worried, null, { timeout: 120000 });
  const a = await visit(p);
  ok(PLACES.every(t => a.out[t].n > 0 && a.out[t].sculpted === 0) && !a.faces.length, 'a file missing: the port opens, everyone drawn', JSON.stringify(Object.fromEntries(PLACES.map(t => [t, a.out[t].sculpted]))));
  await p.close();
}
ok(!err.length, 'no console errors', err.slice(0, 3).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close(); process.exit(fails ? 1 : 0);
