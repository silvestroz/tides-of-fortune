// Duel sets of the deck duel (duelScene.js): the cargo / shot / plunder dressing of the deck (buildDeckDressing), and the
// shared bakeStatic. The sets away from the deck (tavern, rampart: duelSets.js, with the port's scenery) are not in the
// main bundle: loadDuelSets() fetches them (sneak.js, before a duel in town), then `duelSets.buildDuelStage` is there.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit } from '../ports/stage/kit.js';

export const DUEL_STAGES = ['tavern', 'rampart'];
const P = Math.PI;

// off-deck sets, once fetched (live binding: duelScene reads duelSets.buildDuelStage)
export let duelSets = null;
let _sets = null;
export function loadDuelSets() {
  return _sets ||= import('./duelSets.js').then(m => (duelSets = m)).catch(e => { _sets = null; throw e; });
}

// fuse every static mesh of `group` sharing a material into one mesh (draw calls ÷ 10 on the decor)
export function bakeStatic(k, group, { cast = true } = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), m4 = new THREE.Matrix4();
  const by = new Map(), drop = [];
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.keep || Array.isArray(o.material)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.clearGroups();
    m4.multiplyMatrices(inv, o.matrixWorld); g.applyMatrix4(m4);
    const key = o.material.uuid + (o.userData.noCast ? '|n' : '');
    if (!by.has(key)) by.set(key, { mat: o.material, geos: [], noCast: !!o.userData.noCast });
    by.get(key).geos.push(g); drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const { mat, geos, noCast } of by.values()) {
    const geo = k._track(mergeGeometries(geos, false)); for (const g of geos) g.dispose();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true; m.castShadow = cast && !noCast && !mat.transparent && !mat.isMeshBasicMaterial;
    group.add(m);
  }
}

// key light with soft PCF shadows framed on the duel line

// ---------------------------------------------------------------- deck dressing by ship (point 3)
// Cargo lashed on a merchantman's deck, shot and powder on a man-of-war's, plunder on a pirate's. Placed beyond the
// two ends of the duel line, against the far bulwark (never between the camera and the duellists), in the hull's
// local frame (heights from the deck raycast `sample(x, z)`). Static: fused by material (~6 draw calls).
//   buildDeckDressing(kind: 'merchant' | 'war' | 'pirate', { sample, zA, zB, zC, hb, seed }) -> { group, dispose() }
export function buildDeckDressing(kind, { sample, zA, zB, zC, hb, seed = 3 }) {
  const k = new Kit(7700 + seed), g = new THREE.Group(); g.name = 'deckDressing';
  const y = (x, z) => sample(x, z) + 0.005;
  const iron = k.mat('#2a2826', { metal: 0.6, rough: 0.45 }), rope = k.mat('#a08a5c', { map: k.tex.cloth, rough: 1 });
  const coil = (x, z) => { const t = k.mesh(new THREE.TorusGeometry(0.28, 0.06, 6, 16), rope, x, y(x, z) + 0.06, z, g); t.rotation.x = P / 2; k.mesh(new THREE.TorusGeometry(0.18, 0.055, 6, 14), rope, x, y(x, z) + 0.15, z, g).rotation.x = P / 2; };
  const zP = Math.max(zB, zC + 4.6) + 0.9, zE = Math.min(zA, zC - 4.6) - 3.6;   // beyond the player's crowd / beyond the brawls
  const xr = -hb * 0.7, xm = -hb * 0.4, xb = -hb * 0.84;                        // xb: a row behind the crews, against the far rail
  const zb = [zC + 2.3, zC - 2.5];
  if (kind === 'merchant') {
    for (const [dx, dz, s, rot] of [[0, 0, 0.62, 0.1], [0, 0.66, 0.6, -0.05], [0.66, 0.3, 0.58, 0.2], [0.05, 0.33, 0.5, 0.4]]) {
      const x = xr + dx, z = zP + dz; k.crate(x, y(x, z) + (s === 0.5 ? 0.6 : 0), z, s, g, rot);
    }
    for (const [dx, dz] of [[0.9, 1.5], [0.25, 1.75], [1.4, 1.05]]) { const x = xr + dx, z = zP + dz; k.barrel(x, z, g, { y: y(x, z), s: 0.9 }); }
    for (const [dx, dz, c] of [[1.2, 0.0, '#cdb488'], [1.55, 0.35, '#bfa478'], [1.35, 0.25, '#d8c49a']]) { const x = xr + dx, z = zP + dz; k.sack(x, y(x, z), z, g, c); }
    k.barrel(xr + 0.2, zE, g, { y: y(xr + 0.2, zE), lying: true, s: 0.9 }); k.crate(xr + 0.2, y(xr + 0.2, zE - 0.9), zE - 0.9, 0.6, g, 0.3);
    coil(xm + 0.6, zP + 0.4);
    k.crate(xb, y(xb, zb[0]), zb[0], 0.7, g, 0.15); k.crate(xb, y(xb, zb[0]) + 0.7, zb[0] + 0.05, 0.55, g, -0.2); k.sack(xb + 0.1, y(xb, zb[0] + 0.7), zb[0] + 0.7, g, '#cdb488');
    k.barrel(xb, zb[1], g, { y: y(xb, zb[1]), s: 0.95 }); k.barrel(xb + 0.05, zb[1] - 0.75, g, { y: y(xb, zb[1] - 0.75), s: 0.95 });
  } else if (kind === 'war') {
    const shotPile = (x0, z0) => {   // a pyramid of round shot in its rack
      k.box(0.9, 0.08, 0.9, k.mat('#5a3a1c', { map: k.tex.darkPlanks }), x0, y(x0, z0) + 0.04, z0, g);
      let lvl = 0; for (const n of [3, 2, 1]) { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) k.sph(0.12, iron, x0 + (i - (n - 1) / 2) * 0.24, y(x0, z0) + 0.2 + lvl * 0.2, z0 + (j - (n - 1) / 2) * 0.24, g, 10, 7); lvl++; }
    };
    shotPile(xr + 0.2, zP + 0.2); shotPile(xr + 0.25, zE); shotPile(xb, zb[0]); shotPile(xb, zb[1]);
    const keg = k.mat('#3a2a1a', { map: k.tex.darkPlanks });
    for (const [dx, dz] of [[1.0, 0.1], [1.0, 0.75], [1.5, 0.45]]) { const x = xr + dx, z = zP + dz; const b = k.barrel(x, z, g, { y: y(x, z), s: 0.62 }); b.traverse(o => { if (o.isMesh && o.material !== iron && o.geometry.type === 'LatheGeometry') o.material = keg; }); }
    for (const [dx, a] of [[0.0, 0.12], [0.25, -0.1]]) {   // rammer and sponge leaning on the bulwark
      const x = -hb * 0.86 + dx * 0.2, z = zP + 1.3 + dx; const st = k.cyl(0.025, 0.025, 2.6, k.mat('#8a6a42', { map: k.tex.planks }), x, y(x, z) + 1.25, z, g, 6); st.rotation.z = -0.32; st.rotation.x = a;
      k.cyl(0.07, 0.07, 0.22, a > 0 ? k.mat('#3a3020', { map: k.tex.cloth }) : k.mat('#6a4a2a', { map: k.tex.darkPlanks }), x - 0.45, y(x, z) + 2.48, z + a * 1.2, g, 8).rotation.z = -0.32;
    }
    const x = xm + 0.7, z = zP + 0.9; k.cyl(0.16, 0.13, 0.3, k.mat('#6a4a2a', { map: k.tex.darkPlanks }), x, y(x, z) + 0.15, z, g, 10);   // match tub
  } else if (kind === 'pirate') {
    const x = xr + 0.3, z = zP + 0.3;   // a looted chest, brass-bound, lid ajar, with a rum keg and a spilt sack
    k.box(0.8, 0.45, 0.5, k.mat('#6a3e1e', { map: k.tex.darkPlanks }), x, y(x, z) + 0.23, z, g).rotation.y = 0.25;
    const lid = k.box(0.82, 0.08, 0.52, k.mat('#6a3e1e', { map: k.tex.darkPlanks }), x - 0.06, y(x, z) + 0.62, z - 0.2, g); lid.rotation.set(-0.9, 0.25, 0);
    k.box(0.84, 0.05, 0.06, k.mat('#c9a24a', { metal: 0.7, rough: 0.35 }), x, y(x, z) + 0.3, z + 0.02, g).rotation.y = 0.25;
    for (let i = 0; i < 9; i++) k.cyl(0.04, 0.04, 0.012, k.mat('#e8c060', { metal: 0.9, rough: 0.25 }), x + 0.5 + (k.r() - 0.5) * 0.5, y(x, z) + 0.01, z + 0.3 + (k.r() - 0.5) * 0.5, g, 10);
    k.barrel(xr + 1.1, zP + 1.2, g, { y: y(xr + 1.1, zP + 1.2), s: 0.85 }); k.barrel(xr + 0.3, zE, g, { y: y(xr + 0.3, zE), s: 0.85 });
    k.sack(xr + 1.3, y(xr + 1.3, zP + 0.2), zP + 0.2, g, '#bfa478');
    coil(xm + 0.6, zE + 0.5);
    k.barrel(xb, zb[0], g, { y: y(xb, zb[0]), s: 0.9 }); k.barrel(xb, zb[1], g, { y: y(xb, zb[1]), lying: true, s: 0.9 });
  }
  bakeStatic(k, g);
  return { group: g, dispose: () => k.dispose() };
}
