// Test of the living Top 10: node tools/test-lords.mjs [--browser] [--shots dir]
// Pure node (src/game/lordsBoard.js and the PirateLords system on a stub game): daily renown by rank, fights,
// navy sinkings and newcomers, ships within the caps of the lair's sea tier, lairs that follow the ranks, renown lost
// on a misfortune, determinism across save/load, old-save migration, no free first place, protected captains,
// events, the board read API.
// --browser: in the real game (dev server, TOF_URL; --soft for software rendering): the Ledger before and after a
// month of calendar (movement marks, deeds, captains struck off), Top 10 news in the tavern rumours, zero console
// errors. --shots dir: Ledger captures at 1600×900 and 1366×768.
import assert from 'node:assert';
import { generateWorld } from '../src/data/world.js';
import { buildZones, zoneAt, ZONE_TIERS } from '../src/data/seaZones.js';
import { PIRATE_LORDS, LORD_WORLD, LORD_MAX_CLASS, PLAYER_FAME } from '../src/data/fortune.js';
import { classOf } from '../src/data/shipTypes.js';
import { PirateLords } from '../src/game/pirateLords.js';
import { ensureBoard, dayStep, standing, playerFame, playerRank, downfall, captain, shipFor } from '../src/game/lordsBoard.js';
import { scoreBreakdown } from '../src/game/retirement.js';

const W = generateWorld();
const ports = W.ports.map(p => ({ ...p, x: p.anchor[0], z: p.anchor[1], harborPoint: { x: p.anchor[0] + p.side[0] * 230, z: p.anchor[1] + p.side[1] * 230 } }));
const coves = W.coves.map(c => ({ ...c, anchorPoint: { x: c.anchor[0] + c.side[0] * 500, z: c.anchor[1] + c.side[1] * 500 } }));
const Z = buildZones(ports);
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ', name); };
const clone = o => JSON.parse(JSON.stringify(o));

// a stub game around the real PirateLords system; the board's seed comes from Math.random, seeded here (repeatable)
let stubSeed = +(process.env.LORDS_SEED || 7);
function stubGame(state = {}) {
  const rnd = Math.random; Math.random = () => ((stubSeed = (stubSeed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const handlers = {}, log = [];
  const events = { on: (k, f) => (handlers[k] ||= []).push(f), emit: (k, d) => { log.push([k, d]); for (const f of handlers[k] || []) f(d); } };
  state.date ||= { year: 1660, month: 6, day: 1 };
  state.name ||= 'Test';
  const game = { state, events, log, islands: { ports, coves, getIsland: () => ({ name: 'an island' }) }, ships: [], seaZones: { tierAt: (x, z) => zoneAt(Z, x, z).tier }, mode: 'sail' };
  try { game.lords = new PirateLords(game); } finally { Math.random = rnd; }
  game.nextDay = (k = 1) => { const d = state.date; d.day += k; while (d.day > 31) { d.day -= 31; d.month++; if (d.month > 12) { d.month = 1; d.year++; } } events.emit('career:day', { date: d }); };
  return game;
}
const tierOf = g => k => g.lords._tierOf(k);

ok('évolution quotidienne : la renommée monte chaque jour, plus vite en tête ; toujours dix capitaines', () => {
  const g = stubGame(), s = g.state, f0 = Object.fromEntries(standing(s).map(id => [id, s.lords[id].fame]));
  const order0 = standing(s);
  const ctx = { tierOf: tierOf(g) };
  const save = { ...LORD_WORLD.fight }, sv = LORD_WORLD.navy.chance;
  LORD_WORLD.fight.chance = 0; LORD_WORLD.navy.chance = 0;   // renown alone
  try { for (let d = 1; d <= 60; d++) dayStep(s, s.lordsWorld.day + 1, ctx); } finally { Object.assign(LORD_WORLD.fight, save); LORD_WORLD.navy.chance = sv; }
  for (const id of order0) assert.ok(s.lords[id].fame > f0[id], `${id} : ${f0[id]} → ${s.lords[id].fame}`);
  const gain = id => s.lords[id].fame - f0[id];
  assert.ok(gain(order0[0]) > gain(order0[9]) * 1.3, `n° 1 +${gain(order0[0]).toFixed(1)}, n° 10 +${gain(order0[9]).toFixed(1)}`);
  assert.strictEqual(standing(s).length, 10);
});

const long = (() => {   // one long board history (shared by several tests)
  const g = stubGame(), s = g.state, ctx = { tierOf: tierOf(g) }, hist = [];
  for (let d = 1; d <= 600; d++) { const h = dayStep(s, s.lordsWorld.day + 1, ctx); hist.push(...h); assert.strictEqual(standing(s).length, 10, `jour ${d}`); 
    const st = standing(s), t3 = id => ctx.tierOf(s.lords[id].lair) === 3;
    s.__top4 = (s.__top4 || 0) + (st.slice(0, 4).every(t3) ? 1 : 0);
    // the lair rule: a top-4 captain left on the routes means no captain ranked 6th or lower still holds a perilous lair
    // (one move a day: the day after at the latest)
    s.__rule = (s.__rule || 0) + (!st.slice(0, 4).some(id => !t3(id)) || !st.slice(5).some(t3) || h.some(x => x.kind === 'lair') || s.__lairWait ? 1 : 0);
    s.__lairWait = st.slice(0, 4).some(id => !t3(id)) && st.slice(5).some(t3) && !h.some(x => x.kind === 'lair');
  }
  return { g, s, hist, ctx };
})();

ok('combats, naufrages et remplaçants : chaque place vacante reprise par un nouveau venu dans le repaire du disparu', () => {
  const { s, hist } = long, k = kind => hist.filter(h => h.kind === kind);
  assert.ok(k('fight').length >= 10, `${k('fight').length} combats en 600 jours`);
  assert.ok(k('fall').length >= 5, `${k('fall').length} disparitions`);
  assert.strictEqual(k('newcomer').length, k('fall').length, 'un nouveau venu par disparition');
  assert.ok(k('fall').some(h => /^(english|spanish|french|dutch)$/.test(h.by)) && k('fall').some(h => s.lords[h.by]), 'des marines et des capitaines');
  for (const h of k('newcomer')) assert.ok(s.lords[h.id].lair && s.lords[h.id].since > 0, h.id);
  const names = Object.keys(s.lords).map(id => captain(s, id));
  for (const key of ['name', 'ship']) assert.strictEqual(new Set(names.map(c => c[key])).size, names.length, `${key} uniques`);
  console.log(`      600 jours : ${k('fight').length} combats, ${k('fall').length} disparus, ${k('newcomer').length} nouveaux venus, ${k('ship').length} navires agrandis, ${k('lair').length} changements de repaire`);
});

ok('navires : suivent la renommée, sans dépasser le plafond pirate du niveau du repaire (classe IV au plus)', () => {
  const { s, hist, ctx } = long;
  for (const id of standing(s)) {
    const e = s.lords[id], t = ctx.tierOf(e.lair), cap = Math.min(LORD_MAX_CLASS, ZONE_TIERS[t].cap.pirate);
    assert.ok(classOf(e.type) <= cap, `${id} : ${e.type} (classe ${classOf(e.type)}) en niveau ${t}`);
    assert.strictEqual(e.type, shipFor(e.peak, t));
  }
  assert.ok(hist.some(h => h.kind === 'ship'), 'au moins un navire agrandi');
  assert.strictEqual(shipFor(300, 3), 'heavyfrigate'); assert.strictEqual(shipFor(300, 2), 'raider'); assert.strictEqual(shipFor(60, 3), 'cutter');
  assert.ok(s.__rule === 600, `règle des repaires respectée ${s.__rule}/600 jours`);
  assert.ok(s.__top4 / 600 > 0.5, `les quatre premiers en mers périlleuses ${Math.round(s.__top4 / 6)} % des jours`);
  console.log(`      les quatre premiers en mers périlleuses ${Math.round(s.__top4 / 6)} % des jours`);
});

ok('revers du joueur : naufrage −10 %, prison −6 %, abandon −8 % ; rang annoncé', () => {
  const g = stubGame({ captures: 60, rank: { english: 6 }, missions: [] }), s = g.state;
  const f0 = playerFame(s);
  g.events.emit('player:downfall', { kind: 'shipwreck' });
  assert.strictEqual(playerFame(s), f0 - Math.round(f0 * PLAYER_FAME.downfall.shipwreck));
  const f1 = playerFame(s); downfall(s, 'prison'); assert.strictEqual(playerFame(s), f1 - Math.round(f1 * 0.06));
  const f2 = playerFame(s); downfall(s, 'marooned'); assert.strictEqual(playerFame(s), f2 - Math.round(f2 * 0.08));
  // a player just above a captain falls under him
  const id = standing(s)[3]; s.lords[id].fame = playerFame(s) - 2; s.lordsWorld.rank = playerRank(s);
  const r0 = playerRank(s); g.events.emit('player:downfall', { kind: 'shipwreck' });
  const ev = g.log.filter(([k]) => k === 'lords:rank').pop();
  assert.ok(ev && ev[1].why === 'downfall' && ev[1].from === r0 && ev[1].to > r0, JSON.stringify(ev));
});

ok('déterminisme : même histoire après sauvegarde/rechargement, autre graine = autre histoire', () => {
  const g = stubGame(), s = g.state;
  for (let i = 0; i < 40; i++) g.nextDay();
  const saved = clone(s);
  for (let i = 0; i < 80; i++) g.nextDay();
  const a = clone({ lords: s.lords, w: s.lordsWorld });
  const g2 = stubGame(clone(saved));
  for (let i = 0; i < 80; i++) g2.nextDay();
  assert.deepStrictEqual(clone({ lords: g2.state.lords, w: g2.state.lordsWorld }), a);
  const g3 = stubGame(clone(saved)); g3.state.lordsWorld.seed ^= 0x5bd1e995;
  for (let i = 0; i < 80; i++) g3.nextDay();
  assert.notDeepStrictEqual(clone(g3.state.lords), a.lords);
});

ok('ancienne sauvegarde : capitaines vaincus remplacés, rattrapage des années passées, personne ne double le joueur', () => {
  const lords = {};
  PIRATE_LORDS.forEach((l, i) => { lords[l.id] = { defeated: false, lair: i < 4 ? 'port:nassau' : 'port:tortuga' }; });
  Object.assign(lords.gallowglass, { defeated: true, how: 'sunk', date: { year: 1662, month: 3, day: 4 } });
  Object.assign(lords.pinch, { defeated: true, how: 'boarded', date: { year: 1661, month: 1, day: 9 } });
  const st = { lords, lordsLairs: 2, age: 40, ageF: 0.5, captures: 30, rank: { english: 5 }, missions: [], treasure: { found: 1 }, date: { year: 1663, month: 2, day: 2 } };
  const pfOld = 30 * 3 + 5 * 4 + 12 + 2 * 40 + (300 + 55) * 0.5;   // former formula
  const pf = playerFame(st), below = PIRATE_LORDS.filter(l => !lords[l.id].defeated && l.fame < pf).map(l => l.id);
  const g = stubGame(st), s = g.state;
  assert.ok(s.lordsWorld && standing(s).length === 10, 'dix capitaines');
  assert.ok(s.lords.gallowglass.replaced && s.lords.pinch.replaced && Object.keys(s.lords).length === 12, 'deux nouveaux venus');
  assert.ok(s.lords.hespera.fame > 260, `rattrapage : Mother Grey ${s.lords.hespera.fame}`);
  for (const id of below) assert.ok(s.lords[id].fame < playerFame(s), `${id} reste sous le joueur`);
  assert.strictEqual(s.lords.gallowglass.rankAt, 1);
  const sb = scoreBreakdown(s), row = sb.rows.find(r => r[0] === 'Top 10 defeated');
  assert.strictEqual(row[2], 2 * 25 + 30, `score : ${row}`);
  console.log(`      renommée du joueur : ancienne formule ${Math.round(pfOld)}, nouvelle ${playerFame(s)} ; rang ${playerRank(s)}`);
  const lw = clone(s.lordsWorld); g.lords.ensure(); assert.deepStrictEqual(clone(s.lordsWorld), lw, 'une seule migration');
});

ok('pas de première place offerte : ni le tirage du jour, ni un naufrage sous d’autres canons', () => {
  const g = stubGame(), s = g.state, ctx = { tierOf: tierOf(g) };
  const top = standing(s)[0];
  s.captures = Math.ceil((s.lords[top].fame - 5) / 3);   // just under the n° 1
  assert.strictEqual(playerRank(s), 2);
  const sv = LORD_WORLD.navy.chance, lk = LORD_WORLD.navy.lowK, fc = LORD_WORLD.fight.chance;
  LORD_WORLD.navy.chance = 1; LORD_WORLD.navy.lowK = 0; LORD_WORLD.fight.chance = 0;
  try {
    for (let i = 0; i < 12; i++) { dayStep(s, s.lordsWorld.day + 1, ctx); assert.ok(playerRank(s) > 1, `jour ${i}`); }
  } finally { LORD_WORLD.navy.chance = sv; LORD_WORLD.navy.lowK = lk; LORD_WORLD.fight.chance = fc; }
  // the leader at sea is sunk by a patrol
  const lead = standing(s)[0];
  s.captures = Math.ceil((s.lords[lead].fame - 3) / 3); s.lordsWorld.rank = playerRank(s);
  assert.strictEqual(playerRank(s), 2);
  g.lords._onBeaten({ lordId: lead, lastAttacker: { faction: 'spanish' }, position: { x: 0, z: 0 } }, 'sunk');
  assert.ok(s.lords[lead].fell && s.lords[lead].fell.by === 'spanish');
  assert.ok(playerRank(s) === 2, `rang ${playerRank(s)}`);
  // and the player's own victory does
  const lead2 = standing(s)[0];
  g.lords._onBeaten({ lordId: lead2, lastAttacker: { isPlayer: true } }, 'struck');
  assert.strictEqual(playerRank(s), 1, 'vaincre le n° 1 le détrône');
  assert.ok(g.log.some(([k, d]) => k === 'lords:rank' && d.to === 1 && d.why === 'player'));
  assert.ok(g.log.some(([k, d]) => k === 'lords:fallen' && d.by === 'player' && d.rank === 1));
});

ok('protection : un capitaine en mer ou rencontré depuis moins de deux jours ne disparaît pas', () => {
  const g = stubGame(), s = g.state;
  const id = standing(s)[5];
  g.ships.push({ lordId: id, alive: true });
  const sv = LORD_WORLD.navy.chance, fc = LORD_WORLD.fight.chance, sk = LORD_WORLD.fight.sink;
  LORD_WORLD.navy.chance = 0.5; LORD_WORLD.fight.chance = 1; LORD_WORLD.fight.sink = 1;
  try {
    for (let i = 0; i < 30; i++) g.nextDay();
    assert.ok(!s.lords[id].fell, 'en mer');
    g.ships.length = 0; s.lords[id].seen = g.lords.today;
    g.nextDay(); g.nextDay(); assert.ok(!s.lords[id].fell, 'rencontré avant-hier');
    LORD_WORLD.navy.chance = 1; LORD_WORLD.fight.chance = 0;   // the weakest captain is run down every day
    s.lords[id].fame = 1;
    for (let i = 0; i < 3 && !s.lords[id].fell; i++) g.nextDay();
    assert.ok(s.lords[id].fell, 'plus protégé ensuite');
  } finally { LORD_WORLD.navy.chance = sv; LORD_WORLD.fight.chance = fc; LORD_WORLD.fight.sink = sk; }
});

ok('événements et absences : un saut de 90 jours compte pour LORD_WORLD.jumpDays (8) ; lords:fallen / newcomer / leader', () => {
  const g = stubGame(), s = g.state;
  const d0 = s.lordsWorld.day, lead = standing(s)[0], f0 = s.lords[lead].fame, G = LORD_WORLD.gain, fc = LORD_WORLD.fight.chance, nc = LORD_WORLD.navy.chance;
  LORD_WORLD.fight.chance = 0; LORD_WORLD.navy.chance = 0;
  try { g.nextDay(90); } finally { LORD_WORLD.fight.chance = fc; LORD_WORLD.navy.chance = nc; }
  assert.strictEqual(s.lordsWorld.day, d0 + 90);
  const most = G.base * (1 + G.rankK) * (1 + G.jitter / 2), got = s.lords[lead].fame - f0;
  assert.ok(got > (LORD_WORLD.jumpDays - 1) * most * 0.3 && got <= LORD_WORLD.jumpDays * most + 0.1, `n° 1 : +${got.toFixed(1)} en 90 jours`);
  for (let i = 0; i < 300; i++) g.nextDay();
  const k = key => g.log.filter(([e]) => e === key).length;
  assert.ok(k('lords:fallen') > 0 && k('lords:newcomer') === k('lords:fallen'), `${k('lords:fallen')} / ${k('lords:newcomer')}`);
  const j = g.log.filter(([e, d]) => e === 'notify' && d.topic === 'lord');
  assert.ok(j.every(([, d]) => d.level === 1 || d.logOnly || d.key === 'lords:rank'), 'pas de bandeau pour les nouvelles du monde');
  console.log(`      300 jours : ${k('lords:fallen')} disparus, ${k('lords:leader')} changements de n° 1, ${j.length} lignes au journal`);
});

ok('lecture du tableau : joueur placé, marques depuis le dernier regard, surnom vide, rangés tombés listés', () => {
  const g = stubGame({ captures: 30, nickname: '' }), s = g.state, L = g.lords;
  let b = L.board();
  assert.strictEqual(b.rows.length, 11); assert.strictEqual(b.player.nickname, '');
  assert.strictEqual(b.rows.find(r => r.isPlayer).rank, b.player.rank);
  assert.ok(b.rows.every(r => r.move === 0 && !r.isNew), 'aucune marque avant le premier regard');
  L.markSeen();
  const id = standing(s)[8], was = b.rows.find(x => x.id === id).rank; s.lords[id].fame += 500;   // a captain leaps to the top
  b = L.board(); const r = b.rows.find(x => x.id === id);
  assert.ok(r.rank === 1 && r.move === was - 1, JSON.stringify(r));
  L._onBeaten({ lordId: standing(s)[2], lastAttacker: { isPlayer: true } }, 'sunk');
  assert.strictEqual(L.ranking().length, 11, 'dix + joueur, le vaincu listé');
  g.nextDay();
  b = L.board();
  assert.ok(b.rows.some(x => x.isNew), 'nouveau venu marqué');
  assert.ok(b.fallen.some(f => f.how === 'defeated by you'));
});

console.log(`\n${n} tests OK (node).`);

if (process.argv.includes('--browser')) {
  const { chromium } = await import('playwright');
  const { BASE, launchOpts } = await import('./_env.mjs');
  const shotsDir = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] : null; })();
  if (shotsDir) (await import('node:fs')).mkdirSync(shotsDir, { recursive: true });
  const browser = await chromium.launch(launchOpts(['--disable-dev-shm-usage']));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [], bad = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
  const chk = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) bad.push(msg); };
  await page.goto(BASE + '?quality=low&dynres=0&portraits=0&start=portroyal', { timeout: 180000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
  await page.evaluate(() => { localStorage.removeItem('tof.save.v1'); const g = window.__game; g.renderer.setAnimationLoop(null); g.hud?.menu?.close(); g.mode = 'sail'; g.frozen = false; Object.assign(g.state, { captures: 22, rank: { english: 3 } }); });
  const key = k => page.evaluate(k => dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true })), k);
  const shot = async name => {
    if (!shotsDir) return;
    for (const [w, h] of [[1600, 900], [1366, 768]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
      await page.evaluate(() => window.__game.renderer.render(window.__game.scene, window.__game.camera));
      await page.screenshot({ path: `${shotsDir}/ledger-${name}-${w}x${h}.png` });
    }
    await page.setViewportSize({ width: 1600, height: 900 });
  };
  await key('l');
  chk(await page.evaluate(() => window.__game.registry.isOpen && document.querySelectorAll('.registry table.top10 tr').length === 12), 'Ledger ouvert : dix capitaines et le joueur');
  chk(await page.evaluate(() => !document.querySelector('.registry .mv')), 'premier regard : aucune marque');
  await shot('before');
  await key('l');
  // a month of calendar at sea
  const m = await page.evaluate(() => {
    const g = window.__game, out = { fallen: 0, newcomer: 0, rank: 0 };
    g.events.on('lords:fallen', () => out.fallen++); g.events.on('lords:newcomer', () => out.newcomer++); g.events.on('lords:rank', () => out.rank++);
    for (let i = 0; i < 30; i++) { g.state.food = 999; g.state.morale = 80; g.career.advanceDays(1, true); }   // fed and content: no mutiny sheet
    out.news = g.state.lordsWorld.news.length;
    return out;
  });
  chk(m.news > 0, `un mois : ${m.fallen} disparus, ${m.newcomer} nouveaux venus, ${m.news} nouvelles, ${m.rank} changements de rang du joueur`);
  // make sure at least one fall and one rise show in the capture
  await page.evaluate(() => {
    const g = window.__game, s = g.state, ids = Object.keys(s.lords).filter(id => !s.lords[id].defeated && !s.lords[id].fell).sort((a, b) => s.lords[b].fame - s.lords[a].fame);
    if (!g.lords.board().fallen.length) g.lords._onBeaten({ lordId: ids[4], lastAttacker: { faction: 'dutch' }, position: { x: 1e5, z: 0 } }, 'sunk');
    g.career.advanceDays(1, true);
  });
  await key('l');
  const ui = await page.evaluate(() => ({ rows: document.querySelectorAll('.registry table.top10 tr').length, marks: document.querySelectorAll('.registry .mv').length,
    struck: document.querySelectorAll('.registry tr.beaten').length, deeds: [...document.querySelectorAll('.registry td.dd')].filter(t => t.textContent.trim()).length,
    over: (() => { const t = document.querySelector('.registry table.top10'); return t.scrollWidth > t.clientWidth + 1; })() }));
  chk(ui.marks > 0 && ui.struck > 0 && ui.deeds > 0 && !ui.over, `Ledger après un mois : ${ui.rows} lignes, ${ui.marks} marques, ${ui.struck} rayés, ${ui.deeds} faits récents, débordement ${ui.over}`);
  await shot('after-month');
  await key('l');
  const rum = await page.evaluate(() => {
    const g = window.__game, port = g.islands.ports.find(p => p.id === 'portroyal'), texts = [];
    for (let k = 0; k < 12; k++) texts.push(...g.living.rumours(port, k).map(r => r.text));
    const news = g.state.lordsWorld.news.map(n => n.text);
    return { hit: texts.filter(t => news.some(n => t.includes(n))).length, sample: texts.find(t => news.some(n => t.includes(n))) };
  });
  chk(rum.hit > 0, `rumeurs de taverne : ${rum.hit}/12 tirages citent le tableau — ${rum.sample || ''}`);
  chk(errors.length === 0, `console : ${errors.length} erreur(s) ${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
  if (bad.length) { console.log(`\n${bad.length} échec(s)`); process.exit(1); }
  console.log('\nnavigateur OK');
}
