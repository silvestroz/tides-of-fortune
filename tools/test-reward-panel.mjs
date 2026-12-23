// Scripted test of the reward panel (src/ui/rewards.js collector, src/ui/rewardPanel.js sheet, loaded at the first
// reward). Through the game's own code: an ordinary governor's mission handed in → short panel (J); a mission with a
// promotion in the same moment → normal panel (I) with the sealed band; a Top 10 captain sunk → grand panel (K, black
// ribbon). Checks: the panel's code is not loaded at start, the exact figures (gold, sum's parts, reputation before →
// after, merit X / next rank, Top 10 bounty), no mission ribbon (celebration) any more, the world frozen behind and
// released after, Enter and Escape close, zero console errors.
// Usage: node tools/test-reward-panel.mjs [--shots folder] [--sizes 1366x768,1920x1080]
// The checks run at the first size; with --shots, every size also saves reward-{short,normal,grand}-WxH.png.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { BASE, launchOpts } from './_env.mjs';

const arg = k => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null;
const SHOTS = arg('--shots');
const SIZES = (arg('--sizes') || '1366x768').split(',').map(s => s.split('x').map(Number));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch(launchOpts());
const results = [], errors = [];
const check = (name, ok, info = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const fmt = n => n.toLocaleString('en-GB');

for (const [si, [W, H]] of SIZES.entries()) {
  const full = si === 0, tag = `${W}x${H}`;
  console.log(`\n=== ${tag} ===`);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${tag}] ${e.message}`));
  const ev = (fn, a) => page.evaluate(fn, a);
  const ok = (n, c, i) => { if (full) check(n, c, i); };
  await page.addInitScript(() => performance.setResourceTimingBufferSize(3000));   // the browser lists 250 files only, and the dev server serves nearly as many
  await page.goto(`${BASE}?quality=low&dynres=0&portraits=0`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 250 });
  const loadedAtStart = await ev(() => performance.getEntriesByType('resource').some(r => /rewardPanel/.test(r.name)));
  ok('panel code not loaded at start', !loadedAtStart);
  await ev(() => { const g = window.__game; g.renderer.setAnimationLoop(null); const m = g.hud.menu; m._go('captain'); m._start(); });
  await page.waitForTimeout(1500);
  await ev(() => {
    const g = window.__game;
    g.hud.hints._proAct('skip'); g.hud.hints.allowed = false;
    g.combat.setTrafficTarget?.(0); for (const s of [...g.ships]) if (s !== g.player) g.removeShip(s);
    g.state.gold = 5000;
  });
  const step = () => ev(() => { const g = window.__game; g.step(0); g.hud.update(1 / 60); g.input.endFrame(); });
  // hand the batch over now (the collector waits 1 s of quiet otherwise), then let the import resolve
  const show = async () => {
    await ev(() => window.__game.rewards.flush());
    await page.waitForFunction(() => window.__game.rewards.panel?.isOpen, null, { timeout: 20000 });
    await step();
    await page.waitForTimeout(1800);   // entry, coins and seal over
  };
  const panel = () => ev(() => {
    const g = window.__game, p = g.rewards.panel, q = s => document.querySelector(`.rw-layer ${s}`)?.textContent.trim() || '';
    const fr = document.querySelector('.rw-frame')?.getBoundingClientRect();
    return { open: !!p?.isOpen, size: p?.size, frozen: g.frozen, ribbon: q('.rw-ribbon'), title: q('.rw-title'), sub: q('.rw-sub'), amt: q('.rw-amt'), calc: q('.rw-calc'),
      rows: [...document.querySelectorAll('.rw-row')].map(r => r.textContent.replace(/\s+/g, ' ').trim()), band: q('.rw-band'), black: !!document.querySelector('.rw-frame.black'),
      cards: document.querySelectorAll('.rw-card').length, btn: q('.rw-go'), led: q('.rw-led'), note: q('.rw-note'),
      cel: g.hud.celebrations.current?.title || null, celQ: g.hud.celebrations.queue.map(c => c.title),
      frame: fr ? { l: fr.left, r: fr.right, t: fr.top, b: fr.bottom, w: fr.width } : null, W: innerWidth, H: innerHeight };
  });
  const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/reward-${name}-${tag}.png` }); };
  const press = async key => { await page.keyboard.press(key); await step(); return panel(); };

  // ---- 1. an ordinary mission (transport) → short
  const m1 = await ev(() => {
    const g = window.__game, c = g.career, s = g.state, nat = s.nationality || 'english';
    const port = g.islands.ports.find(p => p.faction === nat && !p.haven);
    let m = null;
    for (let k = 0; k < 200 && !m; k++) { s.date = { ...s.date, day: 1 + k % 28, month: 1 + Math.floor(k / 28) % 12 }; m = c.offerMissions(port).find(x => x.kind === 'transport'); }
    c.accept(m);
    const am = s.missions.find(x => x.id === m.id);
    s.reputation[nat] = 20; s.merit[nat] = 0; s.rank[nat] = 0;
    s.date = { ...s.date }; am.deadline = c._dateNum(s.date) + 2;
    c._complete(am);
    g.step(0); g.hud.update(1 / 60);
    return { early: !!g.rewards.panel?.isOpen, reward: am.reward, pay: am.pay, rep: am.rep, merit: am.merit, nat, title: am.title, tier: am.tier, need: c.rankOf(nat).need, meritNow: c.rankOf(nat).merit, next: c.rankOf(nat).next, repNow: s.reputation[nat] };
  });
  await step();
  let p = await panel();
  ok('mission: nothing shown before the moment settles', !m1.early);   // asked in the same breath: a slow machine may be past the delay by now
  ok('mission: no mission ribbon (celebration) any more', !p.cel && !p.celQ.some(t => t === m1.title), JSON.stringify(p.celQ));
  await show(); p = await panel();
  ok('ordinary mission → short panel (J)', p.open && p.size === 'short', p.size);
  ok('short: ribbon “Cargo Delivered”, mission title', p.ribbon === 'Cargo Delivered' && p.title === m1.title, `${p.ribbon} / ${p.title}`);
  ok('short: gold = real reward', p.amt === `+${fmt(m1.reward)}`, `${p.amt} vs ${m1.reward}`);
  const calcWant = `${fmt(m1.pay.base)} agreed + ${m1.pay.km} km × ${m1.pay.perKm}`;
  ok('short: sum’s parts (agreed + km × rate)', p.calc.startsWith(calcWant), `${p.calc}`);
  ok('short: two days to spare in the subtitle', /two days to spare/.test(p.sub), p.sub);
  ok('short: reputation +rep, now +20', p.rows[0]?.includes(`+${m1.rep}`) && p.rows[0]?.includes(`now +${m1.repNow}`), p.rows[0]);
  ok('short: merit +gain, X / next rank', p.rows[1]?.includes(`+${m1.merit}`) && p.rows[1]?.includes(`${m1.meritNow} / ${m1.need}`), p.rows[1]);
  ok('short: no band, no cards, note on the next rank', !p.band && !p.cards && p.note.includes(m1.next), p.note);
  ok('short: buttons', /Hoist the sails · Enter/.test(p.btn) && /Open the ledger \(L\)/.test(p.led), `${p.btn} | ${p.led}`);
  ok('panel on the right (~44 % wide), world frozen', p.frame && p.frame.r > p.W * 0.95 && p.frame.l > p.W * 0.5 && p.frozen, JSON.stringify(p.frame));
  await shot('short');
  p = await press('Enter');
  ok('Enter closes, world released', !p.open && !p.frozen);

  // ---- 2. a mission with a promotion in the same moment → normal
  const m2 = await ev(() => {
    const g = window.__game, c = g.career, s = g.state, nat = s.nationality || 'english';
    const port = g.islands.ports.find(p => p.faction === nat && !p.haven);
    let m = null;
    for (let k = 0; k < 200 && !m; k++) { s.date = { ...s.date, day: 1 + k % 28, month: 1 + Math.floor(k / 28) % 12 }; m = c.offerMissions(port).find(x => x.kind === 'deliver' && !s.missions.some(y => y.id === x.id)); }
    c.accept(m);
    const am = s.missions.find(x => x.id === m.id);
    s.reputation[nat] = 40; s.merit[nat] = 4; s.rank[nat] = 1;
    c._complete(am);
    const from = c.rankOf(nat).title, title = c.promote(nat);
    return { reward: am.reward, title: am.title, from, to: title, merit: c.rankOf(nat).merit, need: c.rankOf(nat).need };
  });
  await step();
  p = await panel();
  ok('promotion: no ribbon queued', !p.cel && !p.celQ.length, JSON.stringify(p.celQ));
  await show(); p = await panel();
  ok('mission + promotion → normal panel (I)', p.open && p.size === 'normal', p.size);
  ok('normal: gold = real reward', p.amt === `+${fmt(m2.reward)}`, p.amt);
  ok('normal: sealed band “from → to”', p.band.includes(`${m2.from} → ${m2.to}`), p.band);
  ok('normal: merit counted towards the rank after the new one', p.rows[1]?.includes(`${m2.merit} / ${m2.need}`), p.rows[1]);
  await shot('normal');
  p = await press('Escape');
  ok('Escape closes', !p.open);

  // ---- 3. a Top 10 captain sunk → grand
  const l = await ev(() => {
    const g = window.__game, L = g.lords, id = L.standing?.()?.[0] || Object.keys(g.state.lords)[0];
    const e = g.state.lords[id], d = L.def(id);
    const ship = { lordId: id, lastAttacker: g.player, position: { ...g.player.position } };
    L._onBeaten(ship, 'sunk');
    return { id, name: d.name, nick: d.nick, bounty: e.bounty, fameAt: e.fameAt, rankAt: e.rankAt };
  });
  await step();
  p = await panel();
  ok('Top 10: no large ribbon queued', !p.cel && !p.celQ.length, JSON.stringify(p.celQ));
  await show(); p = await panel();
  ok('Top 10 captain → grand panel (K), black ribbon', p.open && p.size === 'grand' && p.black && p.ribbon === 'Top 10 Captain Sunk!', `${p.size} ${p.ribbon}`);
  ok('grand: name and nickname', p.title === `${l.name} “${l.nick}”`, p.title);
  ok('grand: gold = bounty (lordBounty)', p.amt === `+${fmt(l.bounty)}` && p.calc.startsWith(`Bounty ${fmt(l.bounty)} (renown ${fmt(Math.round(l.fameAt))})`), `${p.amt} · ${p.calc}`);
  ok('grand: renown row', /^Renown ?\+\d+ Top 10: /.test(p.rows[0] || ''), p.rows[0]);
  await shot('grand');
  p = await press('Enter');
  ok('grand closes on Enter', !p.open && !p.frozen);
  await ctx.close();
}
await browser.close();
check('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
const fails = results.filter(r => !r).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
