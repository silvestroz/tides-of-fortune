// Port interiors pass (17/12/2026), kept out of kit.js: kit.js also serves the deck dressing at sea and sits in the
// main bundle, this file only in the port's lazy chunk (stage.js / scenes.js). upgradeKit(kit) gives a port stage's
// kit: surface textures at 2x (1x in Performance) with a full-resolution wear pass, painted once per session (PAINTED);
// window beams + dust (shaft, motes), haze cards, instanced copies (inst), wall panels and a sea chart, the extras'
// trade poses and props (wipe/rag, smoke/pipe, read/scroll, weigh/scale, carry/plank) and an idle weight shift.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/rng.js';
import { QUALITY } from '../../../core/constants.js';

const TAU = Math.PI * 2;
const HI = () => (QUALITY.tier === 'low' ? 1 : 2);
const PAINTED = new Map();
// the beam / dust materials are not disposed with the kit: their GPU program then stays alive for the session (like
// the stages' programs pinned by game._pinPrograms) and a 2nd visit compiles nothing; the material objects go to GC
const pinned = (m) => m;   // key -> { c: colour canvas, n: normal canvas }
function canvas(size, draw, h = size) {
  const c = document.createElement('canvas'); c.width = size; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), size, h);   // read back (normal map / grain): CPU-side texture
  return c;
}
// the kit's own painting (256 px), redrawn at 2x then worn at full resolution
function hi(src, wear = 1) {
  const k = HI(), c = canvas(src.width * k, (g) => { g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, src.width * k, src.height * k); }, src.height * k);
  if (wear) wearPass(c, wear);
  return c;
}
// a new painting drawn straight at 2x through a scaled context, then worn
function hiDraw(size, draw, h = size) {
  const k = HI(), c = canvas(size * k, (g) => { g.scale(k, k); draw(g, size, h); g.setTransform(1, 0, 0, 1, 0, 0); }, h * k);
  wearPass(c, 1);
  return c;
}
// fine wear at full resolution, tile-safe (every mark drawn at its 9 wrapped positions)
function wearPass(c, amt) {
  const g = c.getContext('2d'), W = c.width, H = c.height, r = mulberry32(W * 7 + H);
  const at = (f) => { for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) f(ox, oy); };
  // soft stains / sun-bleach blotches
  for (let i = 0; i < 10 * amt; i++) {
    const x = r() * W, y = r() * H, rr = (0.08 + r() * 0.16) * W, dark = r() < 0.6, a = (0.05 + r() * 0.07) * amt;
    at((ox, oy) => { const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rr);
      gr.addColorStop(0, dark ? `rgba(30,18,8,${a})` : `rgba(255,240,210,${a * 0.7})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + ox - rr, y + oy - rr, rr * 2, rr * 2); });
  }
  // scuffs and hairline scratches
  g.lineCap = 'round';
  for (let i = 0; i < 40 * amt; i++) {
    const x = r() * W, y = r() * H, a = r() * Math.PI, l = 4 + r() * W * 0.06, light = r() < 0.5;
    g.strokeStyle = light ? `rgba(255,235,200,${0.06 + r() * 0.1})` : `rgba(20,10,4,${0.08 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 0.8;
    at((ox, oy) => { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); });
  }
  // pixel grain (the brushed, painted surface up close)
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 14 * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9; }
  g.putImageData(id, 0, 0);
}


const M = {
  inst(g, m, n, set, col, parent) {
    const im = new THREE.InstancedMesh(this.geo(g), m, n), o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < n; i++) { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); set(i, o); o.updateMatrix(); im.setMatrixAt(i, o.matrix); if (col) im.setColorAt(i, c.set(col(i))); }
    im.computeBoundingSphere(); parent?.add(im); return im;
  },
  _panel() {
    const r = this.r;
    return hiDraw(256, (c, S) => {
      c.fillStyle = '#5a3418'; c.fillRect(0, 0, S, S);
      for (let i = 0; i < 90; i++) { c.strokeStyle = `rgba(${r() < 0.5 ? '25,12,4' : '230,180,120'},${0.05 + r() * 0.1})`; c.lineWidth = 0.6 + r(); const x = r() * S; c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + 6, S / 3, x - 6, S * 0.6, x + r() * 4, S); c.stroke(); }
      const m = 22, pw = S - m * 2, ph = S - m * 2;
      c.fillStyle = 'rgba(15,6,2,0.55)'; c.fillRect(m - 3, m - 3, pw + 6, ph + 6);           // groove
      const gr = c.createLinearGradient(m, m, m + pw, m + ph); gr.addColorStop(0, 'rgba(255,215,160,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)');
      c.fillStyle = gr; c.fillRect(m, m, pw, ph);                                               // fielded centre catches the light
      c.strokeStyle = 'rgba(255,220,170,0.35)'; c.lineWidth = 2; c.strokeRect(m + 10, m + 10, pw - 20, ph - 20);
      c.strokeStyle = 'rgba(10,4,1,0.5)'; c.strokeRect(m + 13, m + 13, pw - 26, ph - 26);
    });
  },
  _chart() {
    const r = mulberry32(4242);
    return canvas(512, (c, W, H) => {
      const g = c.createRadialGradient(W / 2, H / 2, W * 0.1, W / 2, H / 2, W * 0.75); g.addColorStop(0, '#efe0b8'); g.addColorStop(1, '#b8945a');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(90,60,30,0.28)'; c.lineWidth = 1;
      const cx = W * 0.58, cy = H * 0.5;
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * W, cy + Math.sin(a) * W); c.stroke(); }
      // islands: noisy blobs, inked coast, green wash
      for (let n = 0; n < 9; n++) {
        const x = r() * W, y = r() * H, R = 14 + r() * (n < 2 ? 70 : 30), pts = [];
        for (let i = 0; i < 26; i++) { const a = i / 26 * TAU, q = R * (0.65 + r() * 0.5); pts.push([x + Math.cos(a) * q, y + Math.sin(a) * q * 0.7]); }
        c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath();
        c.fillStyle = 'rgba(120,140,80,0.45)'; c.fill(); c.strokeStyle = 'rgba(60,35,15,0.85)'; c.lineWidth = 1.6; c.stroke();
        c.strokeStyle = 'rgba(60,80,110,0.25)'; c.lineWidth = 1; for (let k = 1; k < 3; k++) { c.save(); c.translate(x, y); c.scale(1 + k * 0.12, 1 + k * 0.12); c.translate(-x, -y); c.stroke(); c.restore(); }
      }
      // compass rose
      c.save(); c.translate(cx, cy);
      for (let i = 0; i < 8; i++) { c.rotate(TAU / 8); c.beginPath(); c.moveTo(0, 0); c.lineTo(7, 0); c.lineTo(0, i % 2 ? 26 : 46); c.lineTo(-7, 0); c.closePath(); c.fillStyle = i % 2 ? '#8a6a3a' : '#7a2a1a'; c.fill(); }
      c.beginPath(); c.arc(0, 0, 50, 0, TAU); c.strokeStyle = 'rgba(60,35,15,0.6)'; c.stroke(); c.restore();
      // burnt, foxed edges
      const e = c.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.72); e.addColorStop(0, 'rgba(60,30,10,0)'); e.addColorStop(1, 'rgba(60,30,10,0.65)');
      c.fillStyle = e; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(110,70,30,${r() * 0.12})`; c.beginPath(); c.arc(r() * W, r() * H, 2 + r() * 9, 0, TAU); c.fill(); }
    }, 360);
  },
  shaft(from, to, { w = 1.2, h = 2.4, spread = 1.5, color = '#ffe2b0', opacity = 0.22, motes = 60 } = {}, parent) {
    const dir = new THREE.Vector3().subVectors(to, from), len = dir.length();
    const geo = new THREE.CylinderGeometry(0.5, 0.5 * spread, 1, 4, 1, true); geo.rotateY(Math.PI / 4); geo.translate(0, -0.5, 0);
    const mat = pinned(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uCol: { value: new THREE.Color(color) }, uOp: { value: opacity }, uT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; uniform float uOp; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float along = vUv.y; float edge = max(smoothstep(0.0, 0.7, abs(dot(normalize(vN), vV))), 0.4) * (0.35 + 0.65 * sin(fract(vUv.x * 4.) * 3.14159)); float stripes = 0.85 + 0.15 * sin(vUv.x * 40. + uT * 0.3) * sin(vUv.x * 17. - uT * 0.2); float a = uOp * edge * smoothstep(0., 0.25, along) * (0.35 + 0.65 * along) * stripes; gl_FragColor = vec4(uCol * a, 1.); }',
    }));
    const m = this.mesh(geo, mat, from.x, from.y, from.z, parent);
    m.scale.set(w, len, h); m.lookAt(to); m.rotateX(-Math.PI / 2);   // local -y now runs from the window to the floor
    m.renderOrder = 5; m.userData.noCast = true;
    this.updaters.push(t => { mat.uniforms.uT.value = t; });
    if (motes && QUALITY.tier !== 'low') this.motes(from, to, motes, { color, size: 0.035, spread: Math.max(w, h) * 0.5 * (1 + spread) * 0.5 }, parent);
    return m;
  },
  motes(a, b, n, { color = '#fff0d0', size = 0.03, spread = 1 } = {}, parent) {
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { seed[i] = this.r() * 100; }
    const geo = this.geo(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const mat = pinned(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uT: { value: 0 }, uA: { value: a.clone() }, uB: { value: b.clone() }, uS: { value: spread }, uSize: { value: size }, uCol: { value: new THREE.Color(color) }, uMap: { value: this.tex.dust } },
      vertexShader: 'attribute float seed; uniform float uT, uS, uSize; uniform vec3 uA, uB; varying float vA; void main(){ float f = fract(seed * 0.618 + uT * 0.004 * (0.5 + fract(seed * 3.7))); vec3 p = mix(uA, uB, f); p += vec3(sin(seed * 12.9 + uT * 0.21), sin(seed * 7.3 + uT * 0.13) * 0.6, cos(seed * 4.1 + uT * 0.17)) * uS * (0.35 + f * 0.65); vec4 mv = modelViewMatrix * vec4(p, 1.); vA = (0.45 + 0.55 * sin(uT * (0.7 + fract(seed) * 1.3) + seed)) * smoothstep(0., 0.15, f) * smoothstep(1., 0.8, f); gl_PointSize = uSize * 800. / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; uniform sampler2D uMap; varying float vA; void main(){ float m = texture2D(uMap, gl_PointCoord).r; gl_FragColor = vec4(uCol * m * vA * 0.9, 1.); }',
    }));
    const p = new THREE.Points(geo, mat); p.frustumCulled = false; p.renderOrder = 6; parent?.add(p);
    this.updaters.push(t => { mat.uniforms.uT.value = t; });
    return p;
  },
  haze(color, w, h, x, y, z, parent, opacity = 0.25) {
    const s = new THREE.Sprite(this._track(new THREE.SpriteMaterial({ map: this.tex.dust, color, transparent: true, opacity, depthWrite: false })));
    s.scale.set(w, h, 1); s.position.set(x, y, z); parent?.add(s); return s;
  },
  _prop(tool, pg) {
    const cloth = this.mat('#e8dcc0', { map: this.tex.cloth }), clay = this.mat('#e8e0d0', { rough: 0.6 }), brass = this.mat('#b8902a', { metal: 0.85, rough: 0.3 });
    const add = (g, m, x = 0, y = 0, z = 0) => this.mesh(g, m, x, y, z, pg);
    if (tool === 'rag') { const g = new THREE.PlaneGeometry(0.16, 0.2, 3, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 30 + p.getY(i) * 20) * 0.012); g.computeVertexNormals(); add(g, this.mat('#e8dcc0', { map: this.tex.cloth, side: THREE.DoubleSide }), 0, -0.06, 0.04); }
    if (tool === 'pipe') { add(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5).rotateX(Math.PI / 2), clay, 0, 0, 0.1); add(new THREE.CylinderGeometry(0.018, 0.013, 0.04, 8), clay, 0, 0.02, 0.2); this.glow('#ff8a3a', 0.08, 0, 0.045, 0.2, pg, 0.8); }
    if (tool === 'scroll') { add(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8).rotateZ(Math.PI / 2), cloth, -0.12, 0, 0.05); add(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 5).rotateZ(Math.PI / 2), this.mat('#8e1b1b'), -0.12, 0, 0.05); }
    if (tool === 'plank') add(new THREE.BoxGeometry(0.06, 2.4, 0.2), this.mat('#a07a50', { map: this.tex.planks }), 0, 0.4, 0.1);
    if (tool === 'scale') { add(new THREE.CylinderGeometry(0.005, 0.005, 0.36, 4).rotateZ(Math.PI / 2), brass, 0, -0.04, 0.05);
      for (const x of [-0.17, 0.17]) { add(new THREE.CylinderGeometry(0.002, 0.002, 0.14, 3), brass, x, -0.11, 0.05); add(new THREE.CylinderGeometry(0.05, 0.035, 0.015, 10), brass, x, -0.18, 0.05); } }
  }
};

export function upgradeKit(k) {
  if (k._plus) return k;
  k._plus = true;
  for (const n in M) k[n] = M[n];
  const tex = k.tex;
  const track = (t) => k._track(t);
  const ctex = (key, paint, rep = true) => {
    let e = PAINTED.get(key);
    if (!e) { const c = paint(); e = { c, n: rep ? k._normalFrom(c) : null }; PAINTED.set(key, e); }
    const t = track(new THREE.CanvasTexture(e.c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = QUALITY.tier === 'low' ? 4 : 8;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; const n = track(new THREE.CanvasTexture(e.n)); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.anisotropy = t.anisotropy; t.userData.normal = n; }
    return t;
  };
  const lazy = (name, fn) => Object.defineProperty(tex, name, { get: () => (tex['_' + name] ||= fn()), configurable: true });
  const SURF = { planks: () => k._planks('#6b4423', 6), darkPlanks: () => k._planks('#3e2614', 7), cobble: () => k._cobble(), plaster: () => k._plaster('#e2d2ae'),
    marble: () => k._marble(), stone: () => k._stone(), roof: () => k._roof() };
  for (const name in SURF) lazy(name, () => ctex(name + HI(), () => hi(SURF[name]())));
  lazy('panel', () => ctex('panel' + HI(), () => k._panel()));
  lazy('chart', () => ctex('chart', () => k._chart(), false));
  lazy('dust', () => ctex('dust', () => canvas(64, (c, S) => { const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, S, S); }), false));
  // extras: the kit's npc() with a base pose, then the trade pose and prop on top
  const npc0 = k.npc.bind(k);
  k.npc = (o = {}) => {
    const pose = o.pose || 'stand', extra = ['wipe', 'smoke', 'read', 'weigh', 'carry'].includes(pose) ? pose : null;
    const sit = pose === 'sit' || !!o.sit;
    const n = npc0({ ...o, pose: extra ? (sit ? 'sit' : 'stand') : pose });
    const j = n.figure.j, A = [{ sh: j.rShoulder, el: j.rElbow, sx: -1 }, { sh: j.lShoulder, el: j.lElbow, sx: 1 }];
    if (o.tool && j.prop) k._prop(o.tool, j.prop);
    if (pose === 'wipe') { j.hips.rotation.x = 0.22; A[0].sh.rotation.set(-0.7, 0, -0.3); A[0].el.rotation.set(-0.6, 0, 0); }
    if (pose === 'read' || pose === 'weigh') A.forEach(a => { a.sh.rotation.set(-0.75, 0, a.sx * -0.12); a.el.rotation.set(-0.9, 0, 0); });
    if (pose === 'carry') { A[1].sh.rotation.set(-2.6, 0, 0.5); A[1].el.rotation.set(-1.2, 0, 0); }
    const r = k.r, ph = r() * 20, sp = 0.8 + r() * 0.5, up0 = n.update;
    n.update = (t) => {
      up0(t);
      if (pose === 'wipe') {   // rag in slow circles on the counter
        const w = t * 1.7 * sp + ph; A[1].sh.rotation.x = -0.95 + Math.sin(w) * 0.18; A[1].sh.rotation.z = 0.3 + Math.cos(w) * 0.22; A[1].el.rotation.x = -0.55 + Math.cos(w) * 0.15;
        j.head.rotation.y = Math.sin(t * 0.25 + ph) * 0.5 + (o.look || 0);
      } else if (pose === 'smoke') {  // pipe to the lips every few seconds
        const d = Math.max(0, Math.sin(t * 0.35 * sp + ph)) ** 4;
        A[1].sh.rotation.x = -0.4 - d * 1.15; A[1].el.rotation.x = -1.0 - d * 1.2; A[1].sh.rotation.z = 0.2 + d * 0.25;
      } else if (pose === 'read') {   // head bowed over the chart, now and then a look up
        const u = Math.max(0, Math.sin(t * 0.21 + ph)) ** 8; j.head.rotation.x = 0.35 - u * 0.4; j.head.rotation.y *= 0.3 + u;
      } else if (pose === 'weigh') {  // the merchant lifts the scale and squints at it
        const u = Math.max(0, Math.sin(t * 0.5 * sp + ph)) ** 3; A[1].sh.rotation.x = -0.75 - u * 0.5; j.head.rotation.x = 0.1 - u * 0.15;
      } else if (pose === 'carry') {  // plank on the shoulder, slight sway
        j.spine.rotation.z = Math.sin(t * 0.9 + ph) * 0.04;
      }
      // weight shift: every standing extra rocks gently from one leg to the other
      if (!sit) { const w = Math.sin(t * 0.31 * sp + ph * 1.7); j.hips.rotation.z = w * 0.025; j.spine.rotation.z = (pose === 'carry' ? j.spine.rotation.z : 0) - w * 0.02; }
    };
    return n;
  };
  return k;
}
