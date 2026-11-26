// Showcase: the lookout's finds (src/game/discoveries.js) seen from the player's chase camera.
// ?kind=wreck|cove|beacon|rock|barrels|castaways|bottle|smugglers|derelict (default wreck)
// ?view=sight (at the lookout's distance, the find off the bow) | close (alongside / at the anchorage) | detail
// (art check: a fixed camera 70 m off the piece)
// ?dseed=<n> the career's draw of places (default 4242). The staging is also exposed for the capture tools:
// game.stageDiscovery(kind, view, { off }) re-stages in place (off: the find's bearing off the bow, rad) (tools/test-discoveries.mjs --shots).
import { PlayerController } from '../ships/playerController.js';
import { PLACE_KINDS, ENCOUNTERS } from '../data/discoveries.js';

export async function setup(game) {
  game.wind.angle = Math.PI * 0.75; game.wind.speed = 9;
  if (game.ocean) game.ocean.seaState = 0.5;
  const D = game.discoveries;
  D.state.seed = +(game.params.get('dseed') || 4242);
  const p = game.player = game.spawnShip({ type: 'brig', faction: 'english', isPlayer: true, x: -900, z: 900, heading: 1.2, sailSetting: 1, name: 'Merry Wren' });
  p.controller = new PlayerController(game, p);
  game.cameraRig.follow(p);
  game.stageDiscovery = (kind, view, o) => stage(game, kind, view, o);
  stage(game, game.params.get('kind') || 'wreck', game.params.get('view') || 'sight');
}

// place the brig so that the find lies off her starboard bow, at sighting distance or close by
function stage(game, kind, view = 'sight', { off = null } = {}) {
  const D = game.discoveries, p = game.player, close = view === 'close';
  D._next = Infinity; D.enc = null;
  game.combat?.setTrafficTarget?.(0);   // the sea to ourselves: no sail, no news banner over the picture
  for (const s of [...game.ships]) if (s !== p) game.removeShip(s);
  if (game.fx?.smokePS) { game.fx.smokePS.count = 0; D._frame += 2; }   // the previous staging's smoke cleared; every column laid down afresh
  const T = game.hud?.toasts; if (T) { T.bq.length = 0; T._bOn = false; T.banner.className = 'banner off'; T.hudEl?.classList.remove('banner-on'); for (const x of T.live) x.el.remove(); T.live = []; T.queue = []; }
  let tx, tz, from;
  if (PLACE_KINDS[kind]) {
    const pl = D.places.find(q => q.kind === kind) || D.places[0];
    // out from the site through its anchorage (open water), then turned so the site sits ~30° off the bow
    const ox = pl.ax - pl.x, oz = pl.az - pl.z, ol = Math.hypot(ox, oz) || 1, dist = close ? Math.max(230, ol + 110) : 650;
    from = { x: pl.x + ox / ol * dist, z: pl.z + oz / ol * dist };
    tx = pl.x; tz = pl.z;
    D.state.sighted[pl.id] = 1; delete D.state.found[pl.id];
  } else {
    // an encounter in the open water ahead of the brig's start
    from = { x: 1000, z: 1000 };
    const h = 1.2 + 0.55, d = close ? 75 : 560;
    tx = from.x + Math.sin(h) * d; tz = from.z - Math.cos(h) * d;
    D.enc = { kind: ENCOUNTERS[kind] ? kind : 'barrels', x: tx, z: tz, yaw: 0.9, t: 0, ph: 1.3, vx: 0, vz: 0 };
  }
  const bearing = Math.atan2(tx - from.x, -(tz - from.z));
  const rel = off ?? (close ? 0.9 : 0.55);
  p.teleport(from.x, from.z, bearing - rel);
  p.desiredHeading = p.heading;
  p.sailEff = p.sailSetting = close ? 0 : 1;
  for (let i = 0; i < 90; i++) p.update(1 / 30, game.time);
  game.cameraRig.follow(p);
  // the player's view turned towards the find: from behind the brig's quarter, the find at the centre, the brig aside
  const P = p.position, dx = tx - P.x, dz = tz - P.z, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
  const ty = PLACE_KINDS[kind] ? Math.max(0, game.islands.getTerrainHeight(tx, tz)) + (kind === 'beacon' ? 12 : 4) : 2;
  if (view === 'detail') {   // art check: a camera 70 m off the piece, at deck height
    const a = Math.atan2(P.x - tx, -(P.z - tz)) + 0.5;
    game.cameraRig.setShot({ position: [tx + Math.sin(a) * 70, ty + 5, tz - Math.cos(a) * 70], lookAt: [tx, ty, tz], fov: 42 });
  } else {
    const back = close ? 34 : 60, lat = close ? 48 : 22;
    game.cameraRig.setShot({ position: [P.x - ux * back - uz * lat, close ? 13 : 16, P.z - uz * back + ux * lat], lookAt: [tx, ty, tz], fov: close ? 50 : 46 });
  }
  const sa = game.hud?.shoal; if (sa) { sa._hold = 0; sa._t = 1; }   // the shallows warning of a previous staging is not carried over
  for (let i = 0; i < 4; i++) game.step(1 / 30);
  return { tx, tz };
}
