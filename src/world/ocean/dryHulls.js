// Dry hulls: the ships of the kit (src/ships/kit/kitShip.js) have their decks a metre or two over the water, lower than
// the crest of a wave, and the sea is one surface that runs through every hull. The ocean's shader leaves out what lies
// inside the nearest of them. A crest higher than the cap rail is still drawn: it comes aboard.
//   new DryHulls()
//   dry.uniforms              shared into the ocean material: uDryN, uDryInv, uDryBox, uDryTex
//   dry.update(models, eye)   at every drawing of the sea, once the ships stand where they are drawn
//   model.inside              (shipModel.js) { z: [bow, stern], half: half her beam, data: half-breadth and cap rail, as half floats }
// GLSL: dryHullPars, bool inDryHull(vec3 world).
import * as THREE from 'three';

const MAX = 6, COLUMNS = 64, ROWS = 9, LOW = -1, STEP = 0.5;   // the table of tools/export-kit-ship.py
const REACH = 500;                                               // metres from the eye: farther, a deck is a line

export const dryHullPars = /* glsl */`
uniform int uDryN; uniform mat4 uDryInv[ ${MAX} ]; uniform vec4 uDryBox[ ${MAX} ]; uniform sampler2D uDryTex;
bool inDryHull( vec3 world ) {
  for ( int i = 0; i < ${MAX}; i ++ ) {
    if ( i >= uDryN ) break;
    vec3 p = ( uDryInv[ i ] * vec4( world, 1.0 ) ).xyz;
    float along = ( p.z - uDryBox[ i ].x ) * uDryBox[ i ].y;
    if ( along > 0.0 && along < 1.0 && abs( p.x ) < uDryBox[ i ].z ) {
      float row = clamp( ( p.y - ${LOW.toFixed(1)} ) / ${STEP.toFixed(1)}, 0.0, ${(ROWS - 1).toFixed(1)} );
      vec2 side = textureLod( uDryTex, vec2( ( along * ${(COLUMNS - 1).toFixed(1)} + 0.5 ) / ${COLUMNS.toFixed(1)}, ( float( i * ${ROWS} ) + row + 0.5 ) / ${(MAX * ROWS).toFixed(1)} ), 0.0 ).rg;
      if ( abs( p.x ) < side.x && p.y < side.y ) return true;
    }
  }
  return false;
}
`;

const _p = new THREE.Vector3();

export class DryHulls {
  constructor() {
    this.table = new Uint16Array(COLUMNS * ROWS * MAX * 2);
    this.texture = new THREE.DataTexture(this.table, COLUMNS, ROWS * MAX, THREE.RGFormat, THREE.HalfFloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter; this.texture.generateMipmaps = false;
    this.held = new Array(MAX).fill(null);        // whose table each slot holds
    this.near = [];
    this.uniforms = {
      uDryN: { value: 0 }, uDryTex: { value: this.texture },
      uDryInv: { value: Array.from({ length: MAX }, () => new THREE.Matrix4()) },
      uDryBox: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
    };
  }

  update(models, eye) {
    const near = this.near; near.length = 0;
    for (const m of models) {
      if (!m?.inside || !m.group.visible) continue;
      const d = _p.setFromMatrixPosition(m.group.matrixWorld).distanceTo(eye);
      if (d < REACH) near.push({ m, d });
    }
    if (near.length > 1) near.sort((a, b) => a.d - b.d);
    const n = this.uniforms.uDryN.value = Math.min(MAX, near.length);
    for (let i = 0; i < n; i++) {
      const { inside, group } = near[i].m, [z0, z1] = inside.z;
      this.uniforms.uDryInv.value[i].copy(group.matrixWorld).invert();
      this.uniforms.uDryBox.value[i].set(z0, 1 / (z1 - z0), inside.half, 0);
      if (this.held[i] === inside) continue;
      this.held[i] = inside;
      this.table.set(inside.data, i * COLUMNS * ROWS * 2);
      this.texture.needsUpdate = true;
    }
  }

  dispose() { this.texture.dispose(); }
}
