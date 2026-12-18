// Showcase: a legendary creature (src/game/creatures.js, art src/world/creatureArt.js) beside the player's brig.
// ?kind=kraken|serpent|whale (default kraken) · ?pose=fight (default) | strike (mid-strike) | stalk (a shape under
// water) | dead · ?view=chase (from the brig's quarter, default) | detail (a camera 60 m off the creature) · ?d=<m>
// (distance, default 70) · ?live=1 the creature keeps its behaviour (tests: tools/test-creatures.mjs).
// game.stageCreature(kind, opts) re-stages in place.
import { PlayerController } from '../ships/playerController.js';
import { CREATURES } from '../data/creatures.js';

export async function setup(game) {
  game.wind.angle = Math.PI * 0.75; game.wind.speed = 9;
  if (game.ocean) game.ocean.seaState = 0.5;
  const p = game.player = game.spawnShip({ type: 'brig', faction: 'english', isPlayer: true, x: 1000, z: 1000, heading: 1.2, sailSetting: 1, name: 'Merry Wren' });
  p.controller = new PlayerController(game, p);
  game.cameraRig.follow(p);
  game.stageCreature = (kind, o) => stage(game, kind, o);
  const q = game.params;
  await stage(game, q.get('kind') || 'kraken', { pose: q.get('pose') || 'fight', view: q.get('view') || 'chase', d: +(q.get('d') || 70), live: q.get('live') === '1' });
}

async function stage(game, kind, { pose = 'fight', view = 'chase', d = 70, live = false } = {}) {
  const C = game.creatures, p = game.player;
  kind = CREATURES[kind] ? kind : 'kraken';
  game.combat?.setTrafficTarget?.(0);
  for (const s of [...game.ships]) if (s !== p) game.removeShip(s);
  C._clear();
  p.teleport(1000, 1000, 1.2); p.desiredHeading = p.heading; p.sailEff = p.sailSetting = live ? 1 : 0.4;
  for (let i = 0; i < 60; i++) p.update(1 / 30, game.time);
  const c = C.spawn(kind, { anywhere: true, d, off: Math.PI / 2 - 0.25 });
  if (!c) return null;
  await C._loadArt(kind); c.ready = true;
  if (pose !== 'stalk') { c.state = pose === 'dead' ? 'dead' : 'fight'; c.rise = c.riseT = pose === 'dead' ? 0.55 : 1; }
  else { c.rise = c.riseT = 0.25; }
  c.h = p.heading + (kind === 'whale' ? -0.5 : 0.3);
  if (pose === 'strike') { c.strikeA = kind === 'kraken' ? 0.75 : 0.5; c.t = 0; c.strikeT = 1e9; }
  if (!live) c.strikeT = 1e9;
  const tx = c.x, tz = c.z, P = p.position;
  if (view === 'detail') {
    const a = Math.atan2(P.x - tx, -(P.z - tz)) + 0.7;
    game.cameraRig.setShot({ position: [tx + Math.sin(a) * 60, 9, tz - Math.cos(a) * 60], lookAt: [tx, 4, tz], fov: 44 });
  } else if (!live) {
    const dx = tx - P.x, dz = tz - P.z, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    // the creature is the subject: the camera stands off the brig's beam, ahead of its rigging, low over the water, so
    // the ship stays a framing element at the edge and nothing of the sails crosses the creature
    const k = kind === 'whale' ? 0.45 : 0.3, sd = kind === 'whale' ? 26 : 34, cy = kind === 'whale' ? 7 : kind === 'serpent' ? 8 : 9;
    const ly = kind === 'whale' ? 1.5 : kind === 'serpent' ? 7 : 6;
    game.cameraRig.setShot({ position: [P.x + ux * dl * k - uz * sd, cy, P.z + uz * dl * k + ux * sd], lookAt: [tx, ly, tz], fov: kind === 'whale' ? 42 : 48 });
  }
  for (let i = 0; i < 4; i++) game.step(1 / 30);
  return c;
}
