// Win rates of the scripted bots in the sneaking mode: node tools/sneak-rates.mjs [runs=16] [skill list, e.g. 0,3,8]
// garrisons 35 / 60 / 90, infiltration and escape, straight-line and careful bots.
import { SneakSim } from '../src/game/sneak/sim.js';
import { straightBot, carefulBot } from './_sneak-bots.mjs';
const DT = 1 / 20, RUNS = +process.argv[2] || 16, SKILLS = (process.argv[3] || '0').split(',').map(Number);
export function rate(mk, kind, garrison, skill, runs = RUNS) {
  let won = 0;
  for (let s = 1; s <= runs; s++) {
    const sim = new SneakSim({ seed: s, patrolSeed: s * 13 + 5, kind, garrison, lockpick: 1, skill });
    const b = mk(sim);
    while (!sim.over && !sim.caught && sim.time < 300) { b(); sim.step(DT); }
    if (sim.over) won++;
  }
  return won;
}
if (import.meta.url.endsWith(process.argv[1].split('/').pop())) for (const skill of SKILLS) {
  console.log(`skill ${skill}`);
  for (const [name, mk] of [['straight', straightBot], ['careful', carefulBot]]) for (const kind of ['infiltrate', 'escape'])
    console.log(`  ${name.padEnd(8)} ${kind.padEnd(10)} ` + [35, 60, 90].map(g => `g${g} ${String(Math.round(rate(mk, kind, g, skill) / RUNS * 100)).padStart(3)} %`).join('  '));
}
