// The pilots' chart: where a hull of a given keel can sail, and the way round the islands. Used by the AI ships
// (src/ships/ai.js), which used to steer straight at their destination and to take for free water every depth over 1.5 m.
//   new SeaRoutes(islands, depth, res)      depth: the res × res grid of terrain heights the islands build at load; pooled
//                                           here into CELL m squares that keep their shallowest point
//   .free(x, z, keel) -> bool               the hull floats there with MARGIN to spare (keel: height in m, < 0), OFFING m
//                                           from the shore
//   .clear(ax, az, bx, bz, keel) -> bool    nothing in the way of a straight course, on the chart's safe squares
//   .route(ax, az, bx, bz, keel, who, step) -> [{ x, z }] | null   turning points, the destination last; null: no way,
//                                           or, .busy being true, ask again: the search is spread over the game steps
//                                           (SLICE squares each) and serves one ship at a time. Without `who`: at once
//   .open(x, z, keel) -> bool               (x, z) lies in a safe square
//   .refuge(x, z, keel) -> { x, z } | null  the nearest safe water
// A square is safe, tight (its middle floats the hull but some rock does not, or the next square is not safe: allowed at a
// price, for harbour mouths and channels) or closed.
import { HALF_WORLD, WORLD_SIZE } from '../core/constants.js';

const N = 256, CELL = WORLD_SIZE / N;      // 62.5 m
export const MARGIN = 0.8;                 // m of water under the keel
const OFFING = 25;
export const TIGHT = 6;                    // price of a tight square, in squares of open water
const SHORE = 1.7;                         // and of a safe one next to it
const SLICE = 2500, HURRY = 1.15;          // squares looked at per game step; a slightly greedy search
const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DL = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

export class SeaRoutes {
  constructor(islands, depth, res) {
    this.islands = islands;
    const top = this.top = new Float32Array(N * N), mid = this.mid = new Float32Array(N * N), k = res / N | 0, row = new Float32Array(N);
    for (let j = 0; j < N; j++) {
      row.fill(-1e3);
      for (let r = j * k * res, r1 = r + k * res; r < r1; r += res) for (let i = 0, q = r; i < N; i++) { let m = row[i]; for (const e = q + k; q < e; q++) { const h = depth[q]; if (h > m) m = h; } row[i] = m; }
      top.set(row, j * N);
      for (let i = 0, r = (j * k + (k >> 1)) * res + (k >> 1); i < N; i++) mid[j * N + i] = depth[r + i * k];
    }
    this._grades = new Map();
    this.busy = false; this._job = null;
    // search buffers, shared by every ship
    this._g = new Float32Array(N * N); this._from = new Int32Array(N * N); this._seen = new Uint32Array(N * N); this._shut = new Uint32Array(N * N); this._gen = 0;
    this._heap = new Int32Array(N * N * 4); this._key = new Float32Array(N * N * 4);
  }

  // prices of the squares for a class of keel (1 = open water, Infinity = closed), kept: there are six classes at most
  _grade(keel) {
    const cls = Math.min(6, Math.max(1, Math.ceil(-keel)));
    let G = this._grades.get(cls); if (G) return G;
    const need = -Math.max(1.5, cls + MARGIN), { top, mid } = this;
    G = new Float32Array(N * N);
    for (let c = 0; c < N * N; c++) G[c] = top[c] < need ? 1 : mid[c] < need ? TIGHT : Infinity;
    const O = G.slice();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const c = j * N + i; if (O[c] !== 1) continue;
      if (i === 0 || j === 0 || i === N - 1 || j === N - 1) { G[c] = TIGHT; continue; }   // the edge of the world
      for (let d = 0; d < 8; d++) if (O[c + DI[d] + DJ[d] * N] !== 1) { G[c] = SHORE; break; }
    }
    this._grades.set(cls, G); return G;
  }
  _cell(x, z) { return Math.min(N - 1, Math.max(0, Math.floor((z + HALF_WORLD) / CELL))) * N + Math.min(N - 1, Math.max(0, Math.floor((x + HALF_WORLD) / CELL))); }

  free(x, z, keel) { return this.islands.getTerrainHeight(x, z) < Math.min(-1.5, keel - MARGIN) && this.islands.coastDistance(x, z) >= OFFING; }
  // from the middle of a square to that of a neighbour, one of them tight: is there really a way through?
  _through(c, e, keel) {
    const i = c % N, j = (c - i) / N, a = e % N, b = (e - a) / N;
    for (let k = 1; k < 5; k++) if (!this.free((i + (a - i) * k / 4 + 0.5) * CELL - HALF_WORLD, (j + (b - j) * k / 4 + 0.5) * CELL - HALF_WORLD, keel)) return false;
    return true;
  }

  clear(ax, az, bx, bz, keel, worst = SHORE) {
    const G = this._grade(keel), L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / (CELL * 0.4));
    for (let k = 1; k < n; k++) {
      const t = k / n, d = Math.min(t, 1 - t) * L;
      // the two ends may lie in a harbour or against a shore: there the real depth counts, not the square
      if (d < CELL * 1.5 ? !this.free(ax + (bx - ax) * t, az + (bz - az) * t, keel) : G[this._cell(ax + (bx - ax) * t, az + (bz - az) * t)] > worst) return false;
    }
    return true;
  }

  open(x, z, keel) { return this._grade(keel)[this._cell(x, z)] <= SHORE; }

  refuge(x, z, keel) {
    const G = this._grade(keel), c = this._cell(x, z), i0 = c % N, j0 = (c - i0) / N;
    let best = null, bd = Infinity;
    for (let r = 0; r < 12 && (!best || r * CELL < bd + CELL); r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const a = i0 + i, b = j0 + j; if (a < 1 || b < 1 || a > N - 2 || b > N - 2 || G[b * N + a] > SHORE) continue;
      const X = (a + 0.5) * CELL - HALF_WORLD, Z = (b + 0.5) * CELL - HALF_WORLD, d = Math.hypot(X - x, Z - z); if (d < bd) { bd = d; best = { x: X, z: Z }; }
    }
    return best;
  }

  route(ax, az, bx, bz, keel, who = null, step = 0) {
    let J = this._job;
    this.busy = false;
    if (who) {
      if (J && J.who !== who && Math.abs(step - J.step) < 2) { this.busy = true; return null; }   // (dropped if its ship no longer asks)
      if (J && J.who === who && Math.hypot(J.bx - bx, J.bz - bz) < 200) {
        if (J.step === step) { this.busy = true; return null; }
        ax = J.ax; az = J.az; bx = J.bx; bz = J.bz;
      } else J = null;
    } else J = null;
    const G = this._grade(keel), start = this._cell(ax, az);
    let goal = this._cell(bx, bz);
    if (G[goal] === Infinity) { const r = this.refuge(bx, bz, keel); if (!r) return null; bx = r.x; bz = r.z; goal = this._cell(bx, bz); }
    if (start === goal) return [{ x: bx, z: bz }];
    const { _g: g, _from: from, _seen: seen, _shut: shut, _heap: H, _key: K } = this, gen = J ? J.gen : ++this._gen, gi = goal % N, gj = (goal - gi) / N;
    const est = c => { const i = Math.abs(c % N - gi), j = Math.abs(Math.floor(c / N) - gj); return (Math.max(i, j) + 0.4142 * Math.min(i, j)) * HURRY; };
    let n = J ? J.n : 0;
    const push = (c, f) => { if (n >= H.length) return; let k = n++; while (k > 0) { const p = (k - 1) >> 1; if (K[p] <= f) break; H[k] = H[p]; K[k] = K[p]; k = p; } H[k] = c; K[k] = f; };
    const pop = () => { const c = H[0], l = H[--n], f = K[n]; let k = 0; for (;;) { let m = 2 * k + 1; if (m >= n) break; if (m + 1 < n && K[m + 1] < K[m]) m++; if (K[m] >= f) break; H[k] = H[m]; K[k] = K[m]; k = m; } H[k] = l; K[k] = f; return c; };
    if (!J) { g[start] = 0; from[start] = -1; seen[start] = gen; push(start, est(start)); }
    this._job = null;
    let ok = false, left = who ? SLICE : Infinity;
    while (n) {
      if (!left--) { this._job = { who, step, ax, az, bx, bz, gen, n }; this.busy = true; return null; }
      const c = pop(); if (c === goal) { ok = true; break; }
      if (shut[c] === gen) { left++; continue; }
      shut[c] = gen;   // each square once
      const i = c % N, j = (c - i) / N;
      for (let d = 0; d < 8; d++) {
        const a = i + DI[d], b = j + DJ[d]; if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const e = b * N + a, w = G[e]; if (w === Infinity || shut[e] === gen || (d > 3 && (G[j * N + a] === Infinity || G[b * N + i] === Infinity))) continue;
        const v = g[c] + DL[d] * w; if (seen[e] === gen && v >= g[e]) continue;
        if ((w === TIGHT || G[c] === TIGHT) && c !== start && e !== goal && !this._through(c, e, keel)) continue;
        seen[e] = gen; g[e] = v; from[e] = c; push(e, v + est(e));
      }
    }
    if (!ok) return null;
    const cells = []; for (let c = goal; c !== -1; c = from[c]) cells.push(c); cells.reverse();
    // pulled tight: from each turning point, the farthest square in plain sight
    const P = cells.map(c => ({ x: (c % N + 0.5) * CELL - HALF_WORLD, z: (Math.floor(c / N) + 0.5) * CELL - HALF_WORLD }));
    P[P.length - 1] = { x: bx, z: bz };
    const out = []; let at = { x: ax, z: az }, k = 0;
    while (k < P.length - 1) {
      let m = k + 1; for (let step2 = 16; step2 >= 1; step2 >>= 1) while (m + step2 < P.length && this.clear(at.x, at.z, P[m + step2].x, P[m + step2].z, keel)) m += step2;
      out.push(at = P[m]); k = m;
    }
    return out;
  }
}
