#!/usr/bin/env python3
"""Builds the sculpted duel captains, the deck crew (public/data/captain-<id>.bin) and the townspeople of the ports
(public/data/folk-<id>.bin), gzip, read by src/game/duel/sculptCaptain.js.

The bodies, faces and hands start from the MakeHuman base mesh and its morph targets, released under CC0 1.0 by the
MakeHuman community (https://github.com/makehumancommunity/mpfb2, src/mpfb/data). Everything they wear, their hair and
their colours are made here. The figures are posed on the joints of CaptainFigure (figure.js), so the fencing
animation, the inverse kinematics and the sword of the duel drive them unchanged.

  python3 tools/captain/build.py --mpfb <clone of mpfb2> [--out public/data] [--only player|crew|folk|maid…]
  needs numpy, scipy, trimesh, embreex, rtree, scikit-image, fast-simplification
"""
import argparse, gzip, json, math, os, struct
import numpy as np
import trimesh
from scipy.sparse import coo_matrix

ap = argparse.ArgumentParser(); ap.add_argument('--mpfb', required=True); ap.add_argument('--out', default='public/data'); ap.add_argument('--only')
A = ap.parse_args(); DATA = os.path.join(A.mpfb, 'src/mpfb/data')

# ---------------------------------------------------------------- base mesh
verts, quads, group, g = [], [], [], ''
for l in open(f'{DATA}/3dobjs/base.obj'):
    if l.startswith('v '): verts.append([float(x) for x in l.split()[1:4]])
    elif l.startswith('g '): g = l.split()[1]
    elif l.startswith('f '): f = [int(p.split('/')[0]) - 1 for p in l.split()[1:]]; quads.append(f if len(f) == 4 else f + [f[-1]]); group.append(g)
BASE, QUADS, GROUP = np.array(verts), np.array(quads), np.array(group)
VG = json.load(open(f'{DATA}/mesh_metadata/basemesh_vertex_groups.json'))
def vg(name): return np.concatenate([np.arange(a, b + 1) for a, b in VG[name]])
RIG = json.load(open(f'{DATA}/rigs/standard/rig.game_engine.json'))
WEI = json.load(open(f'{DATA}/rigs/standard/weights.game_engine.json'))['weights']
def target(path):
    d = np.zeros_like(BASE)
    for l in gzip.open(f'{DATA}/targets/{path}.target.gz', 'rt'):
        p = l.split()
        if len(p) == 4 and p[0].isdigit(): d[int(p[0])] = [float(x) for x in p[1:]]
    return d
def both(cat, name): return target(f'{cat}/l-{name}') + target(f'{cat}/r-{name}')

# ---------------------------------------------------------------- the joints of CaptainFigure at rest (group frame, m)
J = {'root': (0, 0, 0), 'hips': (0, .98, 0), 'spine': (0, 1.08, 0), 'chest': (0, 1.32, 0), 'neck': (0, 1.59, .01), 'head': (0, 1.68, .02),
     'rShoulder': (-.205, 1.52, 0), 'rElbow': (-.205, 1.23, 0), 'rWrist': (-.205, .97, 0), 'lShoulder': (.205, 1.52, 0), 'lElbow': (.205, 1.23, 0), 'lWrist': (.205, .98, 0),
     'rHip': (-.1, .96, 0), 'rKnee': (-.1, .51, 0), 'rAnkle': (-.1, .06, 0), 'lHip': (.1, .96, 0), 'lKnee': (.1, .51, 0), 'lAnkle': (.1, .06, 0),
     'skirt': (0, 1.04, 0), 'tailL': (0, 1.04, 0), 'tailR': (0, 1.04, 0), 'hat': (0, 1.87, .015), 'gown': (0, 1.04, 0)}
BONES = list(J); BI = {b: i for i, b in enumerate(BONES)}; J = {k: np.array(v, float) for k, v in J.items()}
JMAN = J; JWOMAN = J | {b: J[b] * [.18 / .205, 1, 1] for b in ('rShoulder', 'rElbow', 'rWrist', 'lShoulder', 'lElbow', 'lWrist')} | {'head': J['head'] - [0, .014, 0]}   # CaptainFigure with o.dress
MAP = {'pelvis': {'hips': 1}, 'spine_01': {'spine': 1}, 'spine_02': {'spine': .4, 'chest': .6}, 'spine_03': {'chest': 1}, 'neck_01': {'neck': 1}, 'head': {'head': 1}, 'Root': {'hips': 1}}
for s, S in (('l', 'l'), ('r', 'r')):
    MAP |= {f'clavicle_{s}': {'chest': 1}, f'upperarm_{s}': {S + 'Shoulder': 1}, f'lowerarm_{s}': {S + 'Elbow': 1}, f'hand_{s}': {S + 'Wrist': 1},
            f'thigh_{s}': {S + 'Hip': 1}, f'calf_{s}': {S + 'Knee': 1}, f'foot_{s}': {S + 'Ankle': 1}, f'ball_{s}': {S + 'Ankle': 1}}
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for k in (1, 2, 3): MAP[f'{f}_0{k}_{s}'] = {S + 'Wrist': 1}

unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
def ss(a, b, x): t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def frame(y, z): y = unit(y); z = unit(z - y * (z @ y)); return np.stack([np.cross(y, z), y, z], 1)
def axis_rot(ax, a): ax = unit(ax); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); return np.eye(3) + math.sin(a) * K + (1 - math.cos(a)) * K @ K
def vnoise(p, seed=0):
    """smooth value noise, points (n,3) -> 0..1"""
    p = np.asarray(p, float); i = np.floor(p).astype(np.int64); f = p - i; f = f * f * (3 - 2 * f); r = 0
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); q = i + o
        h = (q[:, 0] * 374761393 + q[:, 1] * 668265263 + q[:, 2] * 2147483647 + seed * 1274126177) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff; h = ((h ^ (h >> 16)) & 0xffff) / 65535
        r = r + h * np.prod(np.where(o, f, 1 - f), axis=1)
    return r
def fbm(p, seed=0): return sum(vnoise(np.asarray(p) * 2 ** o, seed + o) * .5 ** (o + 1) for o in range(4)) / .9375

# ---------------------------------------------------------------- parts
class Part:
    """v (n,3), f (m,3), kind (material), slot (tinted colour), col (n,3) shade, w (n, bones), morph {name: (n,3)}"""
    def __init__(s, v, f, kind, slot, w, col=None, uv=None, morph=None, smooth=True, ao=1.0):
        s.v, s.f, s.kind, s.slot, s.w = np.asarray(v, float), np.asarray(f, int), kind, slot, w
        s.col = np.ones((len(s.v), 3)) if col is None else np.asarray(col, float); s.uv = uv; s.morph = morph or {}; s.aoK = ao
        f = s.f; s.f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
def normals(v, f):
    n = np.zeros_like(v); c = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3): np.add.at(n, f[:, k], c)
    return unit(n)
def bone(n, *bw):
    w = np.zeros((n, len(BONES)))
    for b, k in bw: w[:, BI[b]] = k
    return w
def tri(q): return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
def grid(nu, nv, close=False):
    q = []
    for j in range(nv - 1):
        for i in range(nu if close else nu - 1): a, b = j * nu + i, j * nu + (i + 1) % nu; q.append([a, b, b + nu, a + nu])
    return np.array(q)
def laplace(v, f, it, k=.5, keep=None):
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); n = len(v)
    M = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)).tocsr(); M.data[:] = 1; d = np.maximum(np.asarray(M.sum(1)).ravel(), 1)[:, None]
    for _ in range(it):
        nv = v + (M @ v / d - v) * k; v = nv if keep is None else np.where(keep[:, None], v, nv)
    return v
def tube(pts, r, nr=5, flat=1.0, cap=True):
    pts = np.asarray(pts, float); n = len(pts); r = np.broadcast_to(r, n); t = unit(np.gradient(pts, axis=0)); ref = np.array([0, 0, 1.]) if abs(t[0][2]) < .9 else np.array([1., 0, 0])
    v = []; u = unit(np.cross(t[0], ref))
    for i in range(n):
        u = unit(u - t[i] * (u @ t[i])); b = np.cross(t[i], u)
        for k in range(nr): a = 2 * math.pi * k / nr; v.append(pts[i] + r[i] * (u * math.cos(a) + b * math.sin(a) * flat))
    v = np.array(v); f = tri(grid(nr, n, True)); return v, f if (normals(v, f) * (v - np.repeat(pts, nr, 0))).sum() > 0 else f[:, ::-1]
def orient(v, f, c): return f if (normals(v, f) * (v - c)).sum() > 0 else f[:, ::-1]
def clip(v, f, s, attrs=()):
    """keeps the side of the mesh where the scalar s > 0, cutting the triangles along s = 0"""
    v = list(v); at = [list(a) for a in attrs]; s = np.asarray(s, float) + 1e-7; cutv = {}; out = []
    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in cutv:
            t = s[a] / (s[a] - s[b]); cutv[k] = len(v); v.append(v[a] + (v[b] - v[a]) * t)
            for x in at: x.append(x[a] + (x[b] - x[a]) * t)
        return cutv[k]
    for t in f:
        k = [s[i] > 0 for i in t]; m = sum(k)
        if m == 3: out.append(list(t))
        elif m:
            j = k.index(m == 1); a, b, c = t[j], t[(j + 1) % 3], t[(j + 2) % 3]; p, q = mid(a, b), mid(a, c)
            out += [[a, p, q]] if m == 1 else [[p, b, c], [p, c, q]]
    f = np.array(out); v = np.array(v); u = np.unique(f); r = np.full(len(v), -1); r[u] = np.arange(len(u)); return v[u], r[f], [np.array(a)[u] for a in at]

def build(cfg):
    global J
    J = JWOMAN if cfg.get('female') else JMAN; sex = 'female' if cfg.get('female') else 'male'; coarse = cfg.get('crew') and not cfg.get('folk')   # coarse: few thick hairs, one light mesh
    rng = np.random.default_rng(cfg['seed']); parts = []
    # ---- shape: age, muscle and face
    V = BASE.copy()
    a = cfg['age']; V += (1 - a) * target(f'macrodetails/caucasian-{sex}-young') + a * target(f'macrodetails/caucasian-{sex}-old')
    for age, k in (('young', 1 - a), ('old', a)):
        V += k * ((1 - cfg.get('fat', 0)) * (.55 * target(f'macrodetails/universal-{sex}-{age}-{"averagemuscle" if cfg.get("female") else "maxmuscle"}-averageweight') + .45 * target(f'macrodetails/universal-{sex}-{age}-averagemuscle-averageweight')) + cfg.get('fat', 0) * target(f'macrodetails/universal-{sex}-{age}-averagemuscle-maxweight'))
    for t, k in cfg['face'].items():
        cat, name = t.split('/'); V += k * (both(cat, name[2:]) if name.startswith('*-') else target(t))
    if cfg.get('female'): V += .55 * target('breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness')
    for t, k in cfg.get('rest', {}).items(): V += k * target('expression/units/caucasian/' + t)   # the face at rest
    morph = {n: sum(k * target('expression/units/caucasian/' + t) for t, k in d.items()) for n, d in EXPR.items()}
    V *= .1; morph = {k: m * .1 for k, m in morph.items()}
    cube = lambda n: V[vg(n)].mean(0)
    H = {b: cube(r['head']['cube_name']) if r['head'].get('cube_name') else None for b, r in RIG.items()}
    T = {b: cube(r['tail']['cube_name']) if r['tail'].get('cube_name') else None for b, r in RIG.items()}
    # ---- weights
    n = len(V); GW = {b: np.zeros(n) for b in RIG}
    for b, l in WEI.items():
        if l: i, k = np.array(l).T; GW[b][i.astype(int)] = k
    tot = sum(GW.values()); tot[tot == 0] = 1
    for b in GW: GW[b] = GW[b] / tot
    # ---- pose: every bone of the source rig carried onto the joints of the figure
    X = {}   # bone -> (R (3x3, with scale), source origin, target origin)
    ys = np.array([cube('joint-pelvis')[1], cube('joint-spine-3')[1], cube('joint-spine-2')[1], cube('joint-neck')[1], cube('joint-head')[1]])
    hs = cfg['headScale']; eyeY = (cube('joint-l-eye')[1] + cube('joint-r-eye')[1]) / 2
    kT = (J['neck'][1] - J['hips'][1]) / (ys[3] - ys[0])
    zc = cube('joint-spine-2')[2]
    torso = np.array([J['lShoulder'][0] / abs(cube('joint-l-shoulder')[0]) * .97, kT, kT])
    for b in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'Root'):
        X[b] = (np.diag(torso), np.array([0, ys[0], zc]), np.array([0, J['hips'][1], -.005]))
    X['head'] = (np.eye(3) * hs, np.array([0, ys[4], cube('joint-head')[2]]), np.array([0, J['neck'][1] + (ys[4] - ys[3]) * kT, -.005 + (cube('joint-head')[2] - zc) * kT]))
    for s, sg in (('l', 1), ('r', -1)):
        sh, el, wr, k = cube(f'joint-{s}-shoulder'), cube(f'joint-{s}-elbow'), cube(f'joint-{s}-hand'), s
        for b, p, q, P, Q in ((f'upperarm_{s}', sh, el, J[s + 'Shoulder'], J[s + 'Elbow']), (f'lowerarm_{s}', el, wr, J[s + 'Elbow'], J[s + 'Wrist'])):
            L = np.linalg.norm(Q - P) / np.linalg.norm(q - p); F0 = frame(p - q, np.array([0, 0, 1.])); F1 = frame(P - Q, np.array([0, 0, 1.]))
            X[b] = (F1 @ np.diag([1.04, L, 1.04]) @ F0.T, p, P)
        # the hand: knuckles down, thumb side forward (the sword's grip runs along +z of the wrist)
        kn = {f: cube(f'joint-{s}-finger-{i}-1') for i, f in enumerate(('thumb', 'index', 'middle', 'ring', 'pinky'), 1)}
        F0 = frame(wr - (kn['middle'] + kn['ring']) / 2, kn['index'] - kn['pinky']); F1 = frame(np.array([0, 1., 0]), np.array([0, 0, 1.])); R = F1 @ F0.T * 1.06
        armed = s == cfg['armed'] or cfg['armed'] == 'lr'; ofs = np.array([sg * (.014 if armed else .004), 0, .004])
        X[f'hand_{s}'] = (R, wr, J[s + 'Wrist'] + ofs)
        fw = lambda p, X_=X[f'hand_{s}']: X_[0] @ (p - X_[1]) + X_[2]
        for i, f in enumerate(('thumb', 'index', 'middle', 'ring', 'pinky'), 1):
            c = [fw(cube(f'joint-{s}-finger-{i}-{k}')) for k in (1, 2, 3, 4)]; M = np.eye(3); o = c[0].copy()
            if f == 'thumb': ang = [(.45, (-sg * .5, 1, 0)), (.6, (-sg * .5, 1, 0)), (.7, (-sg * .3, 1, 0))] if armed else [(.1, (0, 1, 0)), (.2, (0, 0, 1)), (.25, (0, 0, 1))]
            else: ang = [(1.2, (0, 0, 1)), (1.65, (0, 0, 1)), (.95, (0, 0, 1))] if armed else [(.32 + .07 * i, (0, 0, 1)), (.45 + .06 * i, (0, 0, 1)), (.3, (0, 0, 1))]
            for k in range(3):
                if k: o = o + M @ (c[k] - c[k - 1])
                an, ax = ang[k]; M = M @ axis_rot(np.array(ax, float), -sg * an)      # curl toward the palm (medial side)
                X[f'{f}_0{k + 1}_{s}'] = (M @ R, np.linalg.solve(R, c[k] - X[f'hand_{s}'][2]) + wr, o)
        hp, kne, an = cube(f'joint-{s}-upper-leg'), cube(f'joint-{s}-knee'), cube(f'joint-{s}-ankle')
        for b, p, q, P, Q in ((f'thigh_{s}', hp, kne, J[s + 'Hip'], J[s + 'Knee']), (f'calf_{s}', kne, an, J[s + 'Knee'], J[s + 'Ankle'] + [0, .03, 0])):
            L = np.linalg.norm(Q - P) / np.linalg.norm(q - p); F0 = frame(p - q, np.array([0, 0, 1.])); F1 = frame(P - Q, np.array([0, 0, 1.]))
            X[b] = (F1 @ np.diag([1.0, L, 1.0]) @ F0.T, p, P)
        for b in (f'foot_{s}', f'ball_{s}'):
            toe = cube(f'joint-{s}-foot-2') - an; yaw = math.atan2(toe[0], toe[2]); X[b] = (axis_rot(np.array([0, 1., 0]), -yaw) * .98, an, J[s + 'Ankle'] + [0, .03, 0])
    P = np.zeros_like(V); MW = {k: np.zeros_like(V) for k in morph}
    for b in GW:
        w = GW[b][:, None]
        if b in X and w.any():
            R, s0, t0 = X[b]; P += w * ((V - s0) @ R.T + t0)
            for k in morph: MW[k] += w * (morph[k] @ R.T)
    fix = sum(GW[b] for b in GW) < .5   # helper geometry without weights (eyes, teeth, tongue): goes with the head
    R, s0, t0 = X['head']; P[fix] = (V[fix] - s0) @ R.T + t0
    for k in morph: MW[k][fix] = morph[k][fix] @ R.T
    W = np.zeros((n, len(BONES)))
    for b, d in MAP.items():
        for t, k in d.items(): W[:, BI[t]] += GW[b] * k
    W[fix] = 0; W[fix, BI['head']] = 1
    headW, neckW = W[:, BI['head']], W[:, BI['neck']]
    armW = {s: W[:, BI[s + 'Shoulder']] + W[:, BI[s + 'Elbow']] for s in 'lr'}; handW = {s: W[:, BI[s + 'Wrist']] for s in 'lr'}
    legW = {s: W[:, BI[s + 'Hip']] + W[:, BI[s + 'Knee']] + W[:, BI[s + 'Ankle']] for s in 'lr'}
    body = GROUP == 'body'; Q = QUADS[body]
    def cut(mask_v, how='all'): m = mask_v[Q]; return Q[m.all(1) if how == 'all' else m.any(1)]
    def compact(q, V_=P):
        i = np.unique(q); r = np.full(n, -1); r[i] = np.arange(len(i)); return i, r[q]
    BN = normals(P, tri(Q))
    def shell(mask, off, smooth_it, k=.5, how='all', sub=False):
        """a garment: the faces of the body under `mask`, smoothed (cloth bridges the hollows) and pushed out"""
        i, q = compact(cut(mask, how)); v = P[i]; f = tri(q); v = laplace(v, f, smooth_it, k); nn = normals(v, f)
        o = off(P[i], i) if callable(off) else off; v = v + nn * np.broadcast_to(np.reshape(o, (-1, 1)), (len(v), 1)); return i, q, f, v, nn
    # ---------------------------------------------------------------- skin: head, neck, hands
    headM = (headW + neckW > .35) & (P[:, 1] > 1.545); iF, qF = compact(cut(headM)); vF = P[iF]
    eyeC = {s: P[vg(f'helper-{s}-eye')].mean(0) for s in 'lr'}; eyeR = np.ptp(P[vg('helper-l-eye')], 0).max() / 2
    
    # landmarks read on the profile of the face: nose tip, parting of the lips, chin
    pt = trimesh.Trimesh(vF, tri(qF), process=False); yy_ = np.linspace(eyeC['l'][1] - .02, eyeC['l'][1] - .14, 241); lo_, ri_, _ = pt.ray.intersects_location(np.stack([0 * yy_ + .0006, yy_, 0 * yy_ + .6], 1), np.tile([0, 0, -1.], (241, 1)), multiple_hits=False)
    zp = np.full(241, np.nan); zp[ri_] = lo_[:, 2]; zp = np.where(np.isnan(zp), -1, zp); kn = int(np.argmax(zp)); nose = np.array([0, yy_[kn], zp[kn]])
    lz = [k for k in range(kn + 20, 200) if zp[k] <= zp[k - 1] and zp[k] <= zp[k + 1] and zp[k] < zp[max(0, k - 14):k].max() - .0015 and zp[k] < zp[k + 1:k + 15].max() - .0015]
    under = kn + int(np.argmin(zp[kn:kn + 45])); print('  profile: nose', nose.round(3), 'minima', [(round(yy_[k], 4), round(zp[k], 4)) for k in lz])
    lips = [k for k in lz if .018 < nose[1] - yy_[k] < .05]; km = max(lips, key=lambda k: min(zp[k - 14:k].max(), zp[k + 1:k + 15].max()) - zp[k]) if lips else kn + 66; mouth = np.array([0, yy_[km], max(zp[km - 10], zp[km + 10])])
    kc = km + 28 + int(np.argmax(zp[km + 28:km + 80])); chin = np.array([0, yy_[kc], zp[kc]]); print('  mouth', mouth.round(4), 'chin', chin.round(4))
    def subdivide(v, q, attrs):
        """one Catmull-Clark step (smooth, keeps borders)"""
        e = {}; ev = []; ef = []; fc = v[q].mean(1); nq = []; nv = len(v)
        def edge(a, b, fi):
            k = (min(a, b), max(a, b))
            if k not in e: e[k] = len(ev); ev.append(k); ef.append([])
            ef[e[k]].append(fi); return e[k]
        E = [[edge(f[i], f[(i + 1) % 4], fi) for i in range(4)] for fi, f in enumerate(q)]
        ev = np.array(ev); inner = np.array([len(x) == 2 for x in ef]); mid = v[ev].mean(1); ep = mid.copy()
        for i, x in enumerate(ef):
            if len(x) == 2: ep[i] = (v[ev[i][0]] + v[ev[i][1]] + fc[x[0]] + fc[x[1]]) / 4
        val = np.zeros(nv); Fs = np.zeros_like(v); Rs = np.zeros_like(v); cnt = np.zeros(nv); bd = np.zeros(nv, bool); bs = np.zeros_like(v); bc = np.zeros(nv)
        for k in range(4): np.add.at(Fs, q[:, k], fc); np.add.at(cnt, q[:, k], 1)
        for k in range(2): np.add.at(Rs, ev[:, k], mid); np.add.at(val, ev[:, k], 1); bd[ev[~inner][:, k]] = True; np.add.at(bs, ev[~inner][:, k], mid[~inner]); np.add.at(bc, ev[~inner][:, k], 1)
        N = np.maximum(val, 1)[:, None]; vp = (Fs / np.maximum(cnt, 1)[:, None] + 2 * Rs / N + (N - 3) * v) / N
        vp[bd] = (bs[bd] / np.maximum(bc[bd], 1)[:, None] + v[bd]) / 2
        out = np.concatenate([vp, ep, fc]); eo, fo = nv, nv + len(ev)
        for fi, f in enumerate(q):
            for i in range(4): nq.append([f[i], eo + E[fi][i], fo + fi, eo + E[fi][i - 1]])
        return out, np.array(nq), [np.concatenate([x, x[ev].mean(1), x[q].mean(1)]) for x in attrs]
    # the face in front gets one smooth subdivision; the rest of the head hides under hair and hat
    mv = [MW[k][iF] for k in MW]; vF2, qF2, at = vF, qF, [W[iF]] + mv; wF = at[0]; mF = dict(zip(MW, at[1:]))
    def dist(v, c, s=(1, 1, 1)): return np.linalg.norm((v - c) / np.array(s), axis=1)
    def face_colour(v, nn):
        c = np.ones((len(v), 3)); mix = lambda k, t: c.__iadd__((np.array(t) - c) * np.clip(k, 0, 1)[:, None])
        blot = fbm(v * 55, 3); mix((blot - .35) * .55, [1.0, .82, .78]); mix((fbm(v * 190, 8) - .5) * .5, [.86, .76, .72])
        for sg in (-1, 1):
            ck = np.array([sg * .052, (nose[1] + eyeC['l'][1]) / 2 - .008, eyeC['l'][2] - .002]); mix(.5 * np.exp(-(dist(v, ck, (.026, .02, .03)) ** 2)), [1.1, .62, .56] if cfg.get('female') else [1.06, .7, .62])
            ec = eyeC['l' if sg > 0 else 'r']; mix(.42 * np.exp(-(dist(v, ec + [0, -.012, .01], (.019, .009, .03)) ** 2)), [.8, .62, .62])
            mix(.35 * np.exp(-(dist(v, ec + [0, .012, .01], (.022, .009, .03)) ** 2)), [.78, .62, .6])
            ear = np.abs(v[:, 0] - sg * .078) < .018; mix(.35 * (ear & (v[:, 2] < eyeC['l'][2] - .05) & (np.abs(v[:, 1] - nose[1] - .01) < .045)), [1.05, .66, .58])
        mix(.55 * np.exp(-(dist(v, nose, (.017, .014, .02)) ** 2)), [1.05, .66, .58])
        mix(.25 * ss(eyeC['l'][1] + .03, eyeC['l'][1] + .06, v[:, 1]), [1.03, .96, .92])                       # paler brow, under the hat
        lip = np.exp(-(((v[:, 0]) / .024) ** 4 + ((v[:, 1] - mouth[1] + .001) / (.0085 * (1 - .35 * np.minimum(1, np.abs(v[:, 0]) / .026)))) ** 4)) * (v[:, 2] > mouth[2] + .003); mix(lip * .8, [.86, .36, .36] if cfg.get('female') else [.86, .5, .47])
        if cfg['stubble']:
            jaw = ss(nose[1] - .012, nose[1] - .024, v[:, 1]) * ss(1.555, 1.6, v[:, 1]) * ss(eyeC['l'][2] - .085, eyeC['l'][2] - .05, v[:, 2]) * (1 - lip)
            mix(jaw * cfg['stubble'] * (.6 + .5 * fbm(v * 260, 5)), [.5, .47, .5])
        box = np.flatnonzero((np.abs(v[:, 0]) < .034) & (np.abs(v[:, 1] - mouth[1]) < .03)); hit = faceTM.ray.intersects_any(v[box] + [0, 0, .0012], np.tile([0, 0, 1.], (len(box), 1))); c[box[hit]] = [.05, .014, .013]   # inside of the mouth
        return c
    fF = tri(qF2); nF = normals(vF2, fF); faceTM = trimesh.Trimesh(vF2, fF, process=False); cF = face_colour(vF2, nF); parts.append(Part(vF2, fF, 'skin', 'skin', wF, cF, morph=mF))
    for s in 'lr':
        m = handW[s] + W[:, BI[s + 'Elbow']] * (P[:, 1] < (1.3 if cfg.get('crew') or cfg.get('female') else 1.06)) > .5; i, q = compact(cut(m)); v = P[i]
        c = np.ones((len(v), 3)); c += (np.array([1.02, .74, .68]) - 1) * (.3 * fbm(v * 60, 2) + .12 * (v[:, 1] < .9))[:, None]
        parts.append(Part(v, tri(q), 'skin', 'skin', np.eye(len(BONES))[BI[s + 'Wrist']] * (1 - ss(.985, 1.02, v[:, 1]))[:, None] + np.eye(len(BONES))[BI[s + 'Elbow']] * ss(.985, 1.02, v[:, 1])[:, None], c, ao=.6))
    # teeth, tongue
    for gname, col in (('helper-upper-teeth', [1, 1, 1]), ('helper-lower-teeth', [.92, .92, .92])):
        q = QUADS[GROUP == gname]; i, q = compact(q); fr_ = P[i][:, 2] > P[i][:, 2].max() - .004; q = q if normals(P[i], tri(q))[fr_][:, 2].mean() > 0 else q[:, ::-1]; parts.append(Part(P[i], tri(q), 'eye', 'teeth', bone(len(i), ('head', 1)), np.array(col) * (.25 + .75 * ss(P[i][:, 2].max() - .03, P[i][:, 2].max() - .008, P[i][:, 2]))[:, None], morph={k: MW[k][i] for k in MW}))
    # eyes: a sphere each, iris and pupil painted by angle
    for s, sg in (('l', 1), ('r', -1)):
        nu, nv = 28, 26; th = np.concatenate([np.linspace(0, .62, 15), np.linspace(.7, 2.2, nv - 15)]); ph = np.arange(nu) / nu * 2 * math.pi
        v = np.array([[math.sin(t) * math.cos(p), math.sin(t) * math.sin(p), math.cos(t)] for t in th for p in ph]); ang = np.repeat(th, nu); pa = np.tile(ph, nv)
        rad = eyeR * (1 + .055 * np.exp(-(ang / .5) ** 4))
        c = np.tile([1.0, .95, .9], (len(v), 1)); vein = np.clip(ang - .7, 0, 1)[:, None]; c = c * (1 - vein * np.array([.1, .3, .3]))
        iris = np.array(cfg['iris']); st = (.75 + .5 * np.random.default_rng(5).random(nu))[np.tile(np.arange(nu), nv)]
        ik = (ang < .5); c[ik] = iris * (st[ik] * (1.25 - 1.2 * np.abs(ang[ik] - .34)))[:, None]; c[(ang >= .43) & (ang < .55)] = iris * .22; c[ang < .2] = .012
        yaw = -sg * .02; v = v * rad[:, None] @ axis_rot(np.array([0, 1., 0]), yaw).T + eyeC[s]
        parts.append(Part(v, orient(v, tri(grid(nu, nv, True)), eyeC[s]), 'eye', 'white', bone(len(v), ('head', 1)), c, ao=.6))
    # ---------------------------------------------------------------- hair in strands
    faceTM = trimesh.Trimesh(vF2, fF, process=False)
    def strands(roots, dirs, length, r0, slot='hair', seg=4, nr=3, droop=0., curl=0., lay=.25, shade=(.75, 1.7)):
        VV, FF, CC, idx, nb = [], [], [], [], 0
        _, fi = trimesh.proximity.closest_point(faceTM, roots)[1:3] if False else (None, trimesh.proximity.closest_point(faceTM, roots)[2])
        near = fF[fi][:, 0]
        for k, (p, d) in enumerate(zip(roots, dirs)):
            L = length * (.7 + .6 * rng.random()); d = unit(d + rng.normal(0, lay, 3) * .35); pts = [p - unit(d) * .001]; dd = d.copy(); cu = rng.normal(0, 1, 3) * curl
            for i in range(seg): dd = unit(dd + np.array([0, -droop, 0]) + cu); pts.append(pts[-1] + dd * L / seg)
            v, f = tube(pts, r0 * np.linspace(1, .12, seg + 1) * (.8 + .5 * rng.random()), nr); sh = shade[0] + (shade[1] - shade[0]) * rng.random()
            VV.append(v); FF.append(f + nb); CC.append(np.repeat(np.linspace(.75, 1.15, seg + 1), nr) * sh); idx += [near[k]] * len(v); nb += len(v)
        v = np.concatenate(VV); parts.append(Part(v, np.concatenate(FF), 'hair', slot, bone(len(v), ('head', 1)), np.repeat(np.concatenate(CC)[:, None], 3, 1), morph={m: mF[m][idx] for m in mF})); parts[-1].strand = (nr, seg + 1)
    def on_face(x, y):   # front surface of the face at (x, y)
        o = np.stack([x, y, np.full(len(x), .5)], 1); loc, ri, ti = faceTM.ray.intersects_location(o, np.tile([0, 0, -1.], (len(x), 1)), multiple_hits=False)
        P_, N_ = np.stack([x, y, np.full(len(x), eyeC['l'][2])], 1), np.tile([0, 0, 1.], (len(x), 1)); miss = np.ones(len(x), bool); miss[ri] = False
        if miss.any(): c_, _, t_ = trimesh.proximity.closest_point(faceTM, P_[miss]); P_[miss] = c_; N_[miss] = faceTM.face_normals[t_]
        P_[ri] = loc; N_[ri] = faceTM.face_normals[ti]; return P_, N_
    for s in 'lr' if not coarse else '':   # upper lashes, on the edge of the lid
        pts, dd = [], []
        for x_ in np.linspace(-.0135, .0135, 46):
            ys = np.linspace(.013, -.004, 70); o_ = np.stack([np.full(70, eyeC[s][0] + x_), eyeC[s][1] + ys, np.full(70, .5)], 1); l_, ri, _ = faceTM.ray.intersects_location(o_, np.tile([0, 0, -1.], (70, 1)), multiple_hits=False); z = np.full(70, -1.); z[ri] = l_[:, 2]
            se = eyeC[s][2] + np.sqrt(np.maximum(0, eyeR ** 2 - x_ ** 2 - ys ** 2)); k_ = np.flatnonzero(z < se)
            if len(k_) and k_[0] > 0: j_ = k_[0] - 1; pts.append([eyeC[s][0] + x_, eyeC[s][1] + ys[j_], z[j_] + .0004]); dd.append([x_ * 26, .25 + .3 * rng.random(), 1.])
        if pts: strands(np.array(pts), unit(np.array(dd)), .0062, .00034, 'lash', 2, lay=.1, shade=(1, 1))
    for s, sg in (('l', 1), ('r', -1)):   # eyebrows
        m = 60 if coarse else 130 if cfg.get('female') else 190; t = rng.random(m); x = eyeC[s][0] + sg * (-.019 + .047 * t); y = eyeC[s][1] + (.0185 if cfg.get('female') else .0158) + .008 * np.sin(t * 2.2) - .0065 * t ** 2 + rng.normal(0, .0011 if cfg.get('female') else .0021, m) * (1.15 - .75 * t) + cfg['browLow']
        p, nn = on_face(x, y); d = np.stack([sg * (1.0 + .6 * t), .34 - .8 * t, .02 + 0 * t], 1) + nn * .12; strands(p, unit(d), .0085, .0011 if coarse else .00048, 'brow', 2, lay=.1)
    if cfg['moustache']:
        for sg in (-1, 1):
            m = 80 if coarse else 330; t = rng.random(m) ** .85; x = sg * (.0015 + .025 * t); y = mouth[1] + .0115 - .006 * t + rng.normal(0, .0021, m) * (1.15 - .6 * t); p, nn = on_face(x, y)
            d = np.stack([sg * (.8 + .7 * t), -.62 + .5 * t, .1 + 0 * t], 1) + nn * .16; strands(p, unit(d), .0145, .0016 if coarse else .00062, 'hair', 2 if coarse else 3, droop=-.02, lay=.1)
    if cfg['goatee']:
        m = 420; x = rng.normal(0, .0074, m); y = chin[1] + .008 + rng.normal(0, .0068, m); p, nn = on_face(x, y); d = np.stack([-x * 26, -1 + 0 * x, .1 + 0 * x], 1) + nn * .2; strands(p, unit(d), .021, .0006, 'hair', 3, droop=.03, lay=.1)
        gm = lambda v: np.minimum(1 - (v[:, 0] / .0155) ** 2 - ((v[:, 1] - chin[1] - .005) / .0175) ** 2, (v[:, 2] - mouth[2] + .03) * 50) * .01
        bv, bf, (bw_, *bm) = clip(vF2, fF, gm(vF2), [wF] + [mF[k] for k in mF]); comb = np.sin(bv[:, 0] * 1500 + 5 * fbm(bv * 60, 3)) * .5 + .5; nb = bv + normals(bv, bf) * (.0008 + .0045 * ss(0, .008, gm(bv)))[:, None]; nb[:, 1] -= .004 * ss(0, .008, gm(bv)); parts.append(Part(nb, bf, 'hair', 'hair', bw_, np.repeat((.6 + .5 * comb)[:, None], 3, 1), morph=dict(zip(mF, bm))))
        x = rng.normal(0, .004, 40); y = mouth[1] - .0125 + rng.normal(0, .0025, 40); p, nn = on_face(x, y); strands(p, unit(np.stack([0 * x, -1 + 0 * x, .25 + 0 * x], 1)), .009, .0009, 'hair', 3)
    if cfg['beard']:
        # a mass of beard over the jaw, combed, then finer hairs that break its outline
        def bmask(v):
            x_, y_ = np.abs(v[:, 0]), v[:, 1]; top = np.where(x_ < .031, mouth[1] - .0125 - .10 * np.maximum(0, .012 - x_), nose[1] - .034 + ((x_ - .031) / .035) ** 2 * .045)
            return np.minimum(np.minimum(top - y_, y_ - (chin[1] - .034)), v[:, 2] - (eyeC['l'][2] - .072))
        bv, bf, (bw_, *bm) = clip(vF2, fF, bmask(vF2), [wF] + [mF[k] for k in mF]); bn = normals(bv, bf); d_ = np.clip(bmask(bv), 0, .02) / .02; L_ = cfg.get('beardLen', 1)
        comb = np.sin(bv[:, 0] * 900 + 7 * fbm(bv * 60, 3)) * .5 + .5; nb = bv + bn * (.0012 + .0085 * L_ * ss(0, 1, d_) * (.75 + .35 * comb))[:, None]; nb[:, 1] -= .010 * L_ * ss(0, 1, d_) * ss(mouth[1], chin[1] - .01, bv[:, 1])
        parts.append(Part(nb, bf, 'hair', 'hair', bw_, np.repeat((.62 + .5 * comb)[:, None], 3, 1), morph=dict(zip(mF, bm))))
        m = 260 if coarse else 1700; x = rng.uniform(-.066, .066, m); y = rng.uniform(chin[1] - .022, nose[1] - .004, m); p, nn = on_face(x, y); ok = bmask(p) > .0005; p, nn, x = p[ok], nn[ok], x[ok]
        d = np.stack([x * 3, -1 + 0 * x, .0 + 0 * x], 1) + nn * .3; dk = np.clip(bmask(p), 0, .02) / .02; strands(p + nn * (.001 + .006 * L_ * ss(0, 1, dk))[:, None], unit(d), .011 * L_, .0016 if coarse else .00062, 'hair', 2, droop=.06, curl=.03, lay=.16)
    # skull cap and long locks gathered at the nape
    if cfg.get('female'): hairline = lambda v: v[:, 1] > eyeC['l'][1] + np.where(v[:, 2] > eyeC['l'][2] - .10, .047 - .5 * np.maximum(0, np.abs(v[:, 0]) - .03) - 1.0 * np.maximum(0, eyeC['l'][2] - .055 - v[:, 2]), -.055)
    else: hairline = lambda v: v[:, 1] > np.where(v[:, 2] > eyeC['l'][2] - .055, eyeC['l'][1] + .055, np.where(v[:, 2] > eyeC['l'][2] - .085, eyeC['l'][1] + .012, eyeC['l'][1] - .055))
    capM = np.zeros(n, bool); capM[iF] = hairline(vF) & (np.abs(vF[:, 0]) < .2); ear = np.zeros(n, bool)
    i, q = compact(cut(capM)); v = laplace(P[i], tri(q), 4); bare = cfg.get('folk') and cfg['hat'] in ('none', 'bonnet') and not cfg.get('bald')
    if bare: from scipy.spatial import cKDTree as _T; e_ = np.sort(np.concatenate([tri(q)[:, [0, 1]], tri(q)[:, [1, 2]], tri(q)[:, [2, 0]]]), 1); u_, c_ = np.unique(e_, axis=0, return_counts=True); rim = P[i][np.unique(u_[c_ == 1])]; v = P[i] + normals(P[i], tri(q)) * (.0006 + .0085 * ss(0, .035, _T(rim).query(P[i])[0]))[:, None]
    else: v = v + normals(v, tri(q)) * .0075
    st = .8 + .35 * vnoise(np.stack([np.arctan2(v[:, 0], v[:, 2] + .02) * 26, v[:, 1] * 6, 0 * v[:, 0]], 1), 4); 
    if cfg['hat'] not in ('bandana', 'cap', 'wig', 'bob') and not cfg.get('bald'): parts.append(Part(v, tri(q), 'hair', 'hair', bone(len(v), ('head', 1)), np.repeat(st[:, None], 3, 1)))
    capTM = trimesh.Trimesh(v, tri(q), process=False); cz = np.array([0, eyeC['l'][1] + .03, eyeC['l'][2] - .085])
    nL = cfg['locks']; VV, FF, CC, WW, nb = [], [], [], [], 0
    if cfg.get('female') or cfg['hat'] in ('wig', 'bob'): folk_hair(locals()); nL = 0
    if bare: comb_back(locals())
    for k in range(nL):
        sg = 1 if k % 2 else -1; t = rng.random(); az = sg * (1.25 + 1.95 * t); y0 = eyeC['l'][1] + .055 - .02 * rng.random() - .02 * t
        o = np.array([math.sin(az) * .3, y0, cz[2] + math.cos(az) * .3]); loc, *_ = capTM.ray.intersects_location([o], [unit(np.array([0, y0, cz[2]]) - o)], multiple_hits=False)
        if not len(loc): continue
        p = loc[0]; out = unit(np.array([math.sin(az), 0, math.cos(az)]));
        if cfg['queue']: ends = [p + out * .004, np.array([p[0] * 1.02, y0 - .055, p[2] - .012]) + out * .004, np.array([p[0] * .5, y0 - .12, cz[2] - .085]), np.array([rng.normal(0, .008), y0 - .16, cz[2] - .098 - .012 * rng.random()]), np.array([rng.normal(0, .012), y0 - .25 - .05 * rng.random(), cz[2] - .118 - .012 * rng.random()])]
        else: L = .2 + .1 * rng.random(); ends = [p + out * .004, p + out * .012 + [0, -.05, -.006], p + out * (.012 + .012 * rng.random()) + [0, -.5 * L - .02, -.014], p + out * (.022 * rng.random() + .012) + [rng.normal(0, .008), -.8 * L - .02, -.012 + rng.normal(0, .006)], p + out * (.03 * rng.random() + .008) + [rng.normal(0, .014), -L - .03, rng.normal(0, .012)]]
        E = np.array(ends); s_ = np.linspace(0, 1, 11); xk = np.linspace(0, 1, 5); from_ = [np.interp(s_, xk, E[:, c]) for c in range(3)]; pts = np.stack(from_, 1)
        for _ in range(2): pts[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
        pts[:, 0] += .003 * np.sin(s_ * 9 + rng.random() * 6); v, f = tube(pts, .0095 * np.sin(np.clip(s_ * .93 + .12, 0, 1) * math.pi) ** .55 * (.75 + .5 * rng.random()), 6, .55)
        VV.append(v); FF.append(f + nb); sh = .72 + .5 * rng.random(); CC.append(sh * (.86 + .28 * (np.tile(np.arange(6), 11) % 2))); w = bone(len(v), ('head', 1)); dn = ss(1.62, 1.5, v[:, 1]) * .75; w[:, BI['head']] = 1 - dn; w[:, BI['chest']] = dn; WW.append(w); nb += len(v)
    if VV: parts.append(Part(np.concatenate(VV), np.concatenate(FF), 'hair', 'hair', np.concatenate(WW), np.repeat(np.concatenate(CC)[:, None], 3, 1)))
    if cfg['queue']: v, f = tube([[0, cz[1] - .125, cz[2] - .09], [0, cz[1] - .145, cz[2] - .1]], .017, 10); parts.append(Part(v, f, 'cloth', 'bow', bone(len(v), ('head', .4), ('chest', .6)))); 
    def make_hat():
        crown = vF2[:, 1].max(); hy = eyeC['l'][1] + .052; ch = np.array([0, hy, eyeC['l'][2] - .087]); side_ = vF2[np.abs(vF2[:, 1] - hy) < .012]; rx, rz = np.abs(side_[:, 0]).max() + .012, np.ptp(side_[:, 2]) / 2 + .012; ch[2] = (side_[:, 2].max() + side_[:, 2].min()) / 2
        nu = 72; a_ = np.arange(nu) / nu * 2 * math.pi; hr = lambda k: np.stack([np.sin(a_) * rx * k, 0 * a_, np.cos(a_) * rz * k], 1); tl = axis_rot(np.array([1., 0, 0]), -.1 + cfg['hatTilt']) @ axis_rot(np.array([0, 0, 1.]), cfg['hatCock']); hw = lambda v: bone(len(v), ('head', 1)); hh = crown - hy + .03
        pr = [(0, 1.0), (.3, 1.0), (.62, .97), (.84, .88), (.96, .7), (1.0, .4), (1.0, 0)]; v = np.concatenate([hr(k_) + [0, h_ * hh, 0] for h_, k_ in pr]) @ tl.T + ch; parts.append(Part(v, tri(grid(nu, len(pr), True)), 'felt', 'hat', hw(v)))
        def brim(ofs, flip, slot, r1=1.):
            rows = []; dr = {'tricorn': .118, 'wide': .15}.get(cfg['hat'], .135)
            c3 = (.5 - .5 * np.cos(3 * a_)) if cfg['hat'] == 'tricorn' else .75 * np.exp(-((a_ - 1.5 * math.pi) / .7) ** 2) if cfg['hat'] == 'wide' else np.clip(np.abs(np.cos(a_)) ** .7, 0, 1); th = .22 + 1.22 * c3 ** .7; L = dr * (1 + .12 * (1 - c3))
            for t_ in np.linspace(0, 1, 9) * r1:
                bend = th * ss(0, .45, t_); e_ = np.stack([np.sin(a_), 0 * a_, np.cos(a_)], 1); rows.append(hr(1) + e_ * (L * t_ * np.cos(bend) + ofs * np.sin(th))[:, None] + np.array([0, 1., 0]) * (L * t_ * np.sin(bend) + .012 * np.sin(t_ * 5) * (1 - c3) - ofs)[:, None])
            return rows
        for ofs, fl in ((0, False), (.005, True)):
            v = np.concatenate(brim(ofs, fl, 'hat')) @ tl.T + ch; q = grid(nu, 9, True); parts.append(Part(v, tri(q if not fl else q[:, ::-1]), 'felt', 'hat', hw(v), np.full((len(v), 3), 1.0 if not fl else .85)))
        e_ = brim(.0025, 0, 'hat')[-1] @ tl.T + ch; v, f = tube(np.vstack([e_, e_[:1]]), .0062, 6); parts.append(Part(v, f, 'cloth', 'trim', hw(v)))
        if cfg['plume']:
            VV, FF, CC, nb = [], [], [], 0; root = np.array([rx * .92 * cfg['plumeSide'], .035, -.0]); tt = np.linspace(0, 1, 26); sp = np.stack([cfg['plumeSide'] * (rx * .95 + .055 * np.sin(tt * 2.2)), .10 + .13 * np.sin(tt * 2.5), .03 - .3 * tt], 1)
            for i_, (p_, t_) in enumerate(zip(sp, tt)):
                for sd in (-1, 1):
                    for k_ in range(5):
                        L = (.026 + .05 * math.sin(min(1, t_ * 1.15 + .12) * math.pi)) * (.8 + .4 * rng.random()); d = unit(np.array([sd * .55 + rng.normal(0, .2), .75 * sd * .4 + .25 + rng.normal(0, .25), -.75])); q_ = p_ + (sp[min(i_ + 1, 25)] - p_) * k_ / 5
                        vv, ff = tube([q_, q_ + d * L * .5, q_ + d * L * .85 + [0, -.006, -.004], q_ + d * L + [0, -.016, -.004]], [.0018, .0034, .003, .0006], 3); VV.append(vv); FF.append(ff + nb); CC.append(np.full(len(vv), .8 + .3 * rng.random())); nb += len(vv)
            v = np.concatenate(VV) @ tl.T + ch; parts.append(Part(v, np.concatenate(FF), 'hair', 'plume', hw(v), np.repeat(np.concatenate(CC)[:, None], 3, 1))); parts[-1].strand = (3, 4)

    # ---------------------------------------------------------------- clothes cut on the body
    y = P[:, 1]; tors = 1 - headW - armW['l'] - armW['r'] - handW['l'] - handW['r']; notarm = (armW['l'] + armW['r'] + handW['l'] + handW['r']) < .5
    fold = lambda v, s1=1.: np.sin(v[:, 1] * 95 * s1 + 6 * fbm(v * 9, 4) + 3 * np.sin(v[:, 0] * 30))
    def dress(mask, off, it, kind, slot, wrinkle=lambda v: .001 + 0 * v[:, 0], shade=.1, keep=None, k=.5, sub=True):
        i, q = compact(cut(mask)); v, w = P[i], W[i]
        if sub: v, q, (w,) = subdivide(v, q, [w])
        f = tri(q); v = laplace(v, f, it * (3 if sub else 1), k); nn = normals(v, f); arm = sum(w[:, BI[b]] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow'))
        v = v + nn * np.broadcast_to(np.reshape(off(v, arm) if callable(off) else off, (-1, 1)), (len(v), 1)); amp = wrinkle(v); wv = fold(v); v = v + nn * (amp * wv)[:, None]
        c = (1 - shade * np.clip(amp / .003, .15, 1) * (.5 - .5 * wv)) * (.94 + .12 * fbm(v * 10, 6))
        # below the armpit a point belongs to the sleeve or to the body, never half to each (a web would open under a raised arm)
        ia = [BI[b] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow')]; a_ = w[:, ia].sum(1); a2 = a_ + (ss(.3, .7, a_) - a_) * ss(1.42, 1.35, v[:, 1]); w = w.copy(); oth = np.ones(len(BONES), bool); oth[ia] = False; w[:, ia] *= (a2 / np.maximum(a_, 1e-6))[:, None]; w[:, oth] *= ((1 - a2) / np.maximum(1 - a_, 1e-6))[:, None]
        for fn in keep or (): v, f, (w, c) = clip(v, f, fn(v, w) if fn.__code__.co_argcount == 2 else fn(v), [w, c])
        parts.append(Part(v, f, kind, slot, w, np.repeat(c[:, None], 3, 1), ao=.55)); return parts[-1]
    front = lambda fn: lambda v: np.where(v[:, 2] > -.02, np.abs(v[:, 0]) - fn(v[:, 1]), 1.)
    neckcut = lambda rad: lambda v: np.maximum(np.hypot(v[:, 0], v[:, 2] + .012) - rad, 1.49 - v[:, 1])
    if cfg.get('female'): return woman_clothes(locals())
    if cfg.get('crew'): crew_clothes(locals()); folk_extras(locals()); return parts
    shirt = dress(notarm & (y > 1.0) & (y < 1.62) & (headW < .5), .007, 2, 'cloth', 'shirt', keep=[neckcut(.062), lambda v: .125 - np.abs(v[:, 0]), lambda v: v[:, 1] - 1.3], sub=False)
    vest = dress(notarm & (y > .84) & (y < 1.56), lambda p, a: .015 + .004 * ss(1.1, 1.0, p[:, 1]), 7, 'cloth', 'waistcoat', lambda v: .0004 + 0 * v[:, 0], keep=[front(lambda yy: np.maximum(-.01, (yy - 1.38) * .42)), lambda v: v[:, 1] - 1.03, lambda v: .145 - np.abs(v[:, 0]), lambda v: 1.52 - v[:, 1]], sub=False)
    openW = lambda yy: .056 + .03 * ss(1.15, 1.42, yy) + .03 * ss(1.12, 1.0, yy) - .03 * ss(1.46, 1.54, yy)
    sleeve = lambda v: ss(.15, .19, np.abs(v[:, 0]))
    wrink = lambda v: .0005 + sleeve(v) * (.0012 + .0032 * np.exp(-((v[:, 1] - 1.23) / .07) ** 2)) * ss(1.5, 1.42, v[:, 1])
    coat = dress((y > .98) & (y < 1.64) & (headW < .5) & (handW['l'] < .5) & (handW['r'] < .5), lambda p, a: .03 + .006 * ss(1.2, 1.05, p[:, 1]) * (1 - a) - .008 * a, 4, 'cloth', 'coat', wrink, .16, keep=[front(openW), neckcut(.088), lambda v: np.maximum(np.maximum(1.53 - v[:, 1], np.abs(v[:, 0]) - .104), -.01 - v[:, 2]), lambda v: np.maximum(np.hypot(v[:, 0], v[:, 2] + .012) - .114, 1.568 - v[:, 1]), lambda v: v[:, 1] - 1.012])
    dress((legW['l'] + legW['r'] + W[:, BI['hips']] > .5) & (y > .36) & (y < 1.06), lambda p, a: .012 + .007 * np.exp(-((p[:, 1] - .56) / .05) ** 2), 2, 'cloth', 'breeches', lambda v: .0008 + .003 * np.exp(-((v[:, 1] - .55) / .07) ** 2), .16, keep=[lambda v: v[:, 1] - .4], sub=False)
    if cfg.get('folk'): b_ = parts[-1]; b_.aoMul = 1 - .85 * ss(.055, .015, np.abs(b_.v[:, 0])) * ss(.72, .82, b_.v[:, 1]) * ss(.99, .93, b_.v[:, 1])   # the fold between the thighs catches no rim light
    if cfg.get('hose'): hose(locals())
    else:
        # boots: the leg and foot turned into one smooth volume (toes closed up), then skinned like the leg
        from skimage.measure import marching_cubes
        from scipy import ndimage as ndi
        from scipy.spatial import cKDTree
        BV, BF, BWt = [], [], []; bnb = 0
        for s, sg in (('l', 1), ('r', -1)):
            i, q = compact(cut((y < .50) & (legW[s] > .5))); lm = trimesh.Trimesh(P[i], tri(q), process=False); ft = P[i]; h = .0098; lo_ = ft.min(0) - .05; dim = np.ceil((ft.max(0) - lo_ + .05) / h).astype(int)
            # solid by slices: a voxel is inside when it lies under the skin seen along x
            yy_, zz_ = np.meshgrid(lo_[1] + h * np.arange(dim[1]), lo_[2] + h * np.arange(dim[2]), indexing='ij'); o_ = np.stack([np.full(yy_.size, lo_[0] - .1), yy_.ravel() + 1e-5, zz_.ravel() + 1e-5], 1)
            loc, ri, _ = lm.ray.intersects_location(o_, np.tile([1., 0, 0], (len(o_), 1)), multiple_hits=True); vol = np.zeros(dim, bool); hits = {}
            for l_, r_ in zip(loc[:, 0], ri): hits.setdefault(r_, []).append(l_)
            for r_, xs in hits.items():
                xs.sort(); a_, b_ = np.unravel_index(r_, yy_.shape)
                for x0_, x1_ in zip(xs[::2], xs[1::2]): vol[max(0, int(np.ceil((x0_ - lo_[0]) / h))):int((x1_ - lo_[0]) / h) + 1, a_, b_] = True
            Y_ = lo_[1] + h * np.arange(dim[1]); ball = ndi.distance_transform_edt(np.pad(np.zeros((1, 1, 1)), 3, constant_values=1)) <= 2.2; closed = ndi.binary_closing(np.pad(vol, 8), ball, iterations=2)[8:-8, 8:-8, 8:-8]; vol = np.where((Y_ < .13)[None, :, None], closed, vol)
            sd = ndi.distance_transform_edt(vol) - ndi.distance_transform_edt(~vol); sd = ndi.gaussian_filter(sd * h, 1.15) + .0075 + (.004 * ss(.16, .3, Y_) + .003 * (Y_ < .1))[None, :, None]
            bv, bf, _, _ = marching_cubes(sd, 0); bv = laplace(bv * h + lo_, bf, 6, .5); bf = orient(bv, bf, np.array([bv[:, 0].mean(), 0, 0]) * [1, 0, 0] + bv * [0, 1, 0] + [0, 0, 0]) if False else bf
            if trimesh.Trimesh(bv, bf, process=False).volume < 0: bf = bf[:, ::-1]
            w_ = W[i][cKDTree(P[i]).query(bv, 4)[1]].mean(1); bv[:, 1] = np.maximum(bv[:, 1], .002); bv, bf, (w_,) = clip(bv, bf, .47 - bv[:, 1], [w_]); BV.append(bv); BF.append(bf + bnb); BWt.append(w_); bnb += len(bv)
        v, f, bw = np.concatenate(BV), np.concatenate(BF), np.concatenate(BWt)
        wk = np.sin(v[:, 1] * 120 + 5 * fbm(v * 12, 2)) * np.exp(-((v[:, 1] - .12) / .045) ** 2); v += normals(v, f) * (.0028 * wk)[:, None]
        parts.append(Part(v, f, 'leather', 'boot', bw, np.repeat((.85 + .3 * fbm(v * 18, 5) + .12 * wk)[:, None], 3, 1)))
        for s, sg in (('l', 1), ('r', -1)):
            # turned-down bucket top, sole and heel, spur leather
            nu = 30; prof = [(.36, .063), (.40, .070), (.445, .083), (.462, .092), (.455, .1), (.425, .101), (.385, .096), (.372, .092)]; an = np.arange(nu) / nu * 2 * math.pi
            rr = np.array([[J[s + 'Knee'][0] + math.sin(a_) * r_ * (1 + .02 * math.sin(a_ * 5 + yy * 40)), yy - .012 * math.cos(a_) * (k_ > 3), math.cos(a_) * r_ * 1.06 - .004] for k_, (yy, r_) in enumerate(prof) for a_ in an]); ft_ = tri(grid(nu, len(prof), True)); nr_ = normals(rr, ft_)[5 * nu:7 * nu]; ft_ = ft_ if (nr_ * (rr[5 * nu:7 * nu] - J[s + 'Knee']) * [1, 0, 1]).sum() > 0 else ft_[:, ::-1]; parts.append(Part(rr, ft_, 'leather', 'boot', bone(len(rr), (s + 'Knee', 1)), np.repeat(np.repeat([.8, .9, 1.05, 1.2, 1.35, 1.3, 1.15, 1.0], nu)[:, None], 3, 1)))
            fv = v[(v[:, 0] * sg > 0) & (v[:, 1] < .06)]; print('  boot', s, 'bottom', fv[:, 1].min().round(3), 'z', fv[:, 2].min().round(3), fv[:, 2].max().round(3)); zz = np.linspace(fv[:, 2].min() + .012, fv[:, 2].max() - .014, 16); L_, R_ = [], []
            for z_ in zz: b_ = fv[np.abs(fv[:, 2] - z_) < .02]; e_ = (R0 := (b_[:, 0].max() - b_[:, 0].min()) / 2 - .002) * max(.12, 1 - abs((z_ - zz.mean()) / (zz[-1] - zz[0]) * 2) ** 6) ** .5; m_ = (b_[:, 0].max() + b_[:, 0].min()) / 2; L_.append(m_ - e_); R_.append(m_ + e_)
            ring = np.array([[x_, z_] for x_, z_ in zip(L_, zz)] + [[x_, z_] for x_, z_ in zip(R_[::-1], zz[::-1])]); m = len(ring); yb_ = np.percentile(fv[:, 1], 2)
            so = np.concatenate([np.c_[ring[:, 0], np.full(m, yb_ + .012), ring[:, 1]], np.c_[ring[:, 0], np.where(ring[:, 1] < zz[5], yb_ - .024, yb_ - .006), ring[:, 1]]]); fs = tri(grid(m, 2, True)); c0 = len(so); so = np.vstack([so, [ring[:, 0].mean(), yb_ - .01, ring[:, 1].mean()]]); fs = np.vstack([fs, [[m + k_, c0, m + (k_ + 1) % m] for k_ in range(m)]]); parts.append(Part(so, fs, 'leather', 'sole', bone(len(so), (s + 'Ankle', 1))))
    # surface of what is worn on the torso, to lay trimmings on
    arms_ = [BI[b] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow')]; tm = trimesh.util.concatenate([trimesh.Trimesh(p_.v, p_.f[(p_.w[:, arms_].sum(1) < .6)[p_.f].all(1)], process=False) for p_ in (vest, coat, shirt)])
    def layx(x, yy, out=0.):   # straight from the front, at a given x
        x, yy = np.broadcast_arrays(np.asarray(x, float), yy); loc, ri, ti = tm.ray.intersects_location(np.stack([x, yy, 0 * x + .6], 1), np.tile([0, 0, -1.], (len(x), 1)), multiple_hits=False); z = np.full(len(x), np.nan); z[ri] = loc[:, 2]; ok = ~np.isnan(z); z = np.interp(np.arange(len(x)), np.flatnonzero(ok), z[ok]) if ok.any() else 0 * x + .12
        if len(x) > 6:
            for _ in range(5): z[1:-1] = np.maximum(z[1:-1], (z[:-2] + z[2:]) / 2)
        return np.stack([x, yy, z], 1) + unit(np.stack([x * .9, 0 * x, z], 1)) * out
    def lay(ang, yy, out=.0, c=(0, .0)):
        d = np.stack([np.sin(ang), 0 * ang, np.cos(ang)], 1); o = np.stack([c[0] + 0 * ang, yy, c[1] + 0 * ang], 1) + d * .6; loc, ri, _ = tm.ray.intersects_location(o, -d, multiple_hits=False); r = np.full(len(ang), np.nan); r[ri] = .6 - np.linalg.norm(loc - o[ri], axis=1)
        bad = np.isnan(r); r[bad] = np.interp(np.flatnonzero(bad), np.flatnonzero(~bad), r[~bad]) if (~bad).any() else .16; return np.stack([c[0] + 0 * ang, yy, c[1] + 0 * ang], 1) + d * (r + out)[:, None]
    torsoW = lambda v: (lambda k: bone(len(v), ) + np.eye(len(BONES))[BI['spine']] * (1 - k)[:, None] * 1 + np.eye(len(BONES))[BI['chest']] * k[:, None])(ss(1.16, 1.36, v[:, 1]))
    def ribbon(path, wid, out, slot, kind='cloth', thick=.004, w=None, col=None, nn=None):
        path = np.asarray(path); m = len(path); t = unit(np.gradient(path, axis=0)); nn = unit(path * [1, 0, 1]) if nn is None else nn; nn = unit(nn - t * (nn * t).sum(1, keepdims=True)); b = np.cross(t, nn); wid = np.broadcast_to(wid, m)[:, None]
        rows = [path - b * wid / 2 - nn * thick, path - b * wid / 2 + nn * thick * .4, path - b * wid / 4 + nn * thick, path + b * wid / 4 + nn * thick, path + b * wid / 2 + nn * thick * .4, path + b * wid / 2 - nn * thick]
        v = np.stack(rows, 1).reshape(-1, 3); f = tri(grid(6, m)); nz = normals(v, f); 
        if ((nz * np.repeat(nn, 6, 0)).sum() < 0): f = f[:, ::-1]
        parts.append(Part(v, f, kind, slot, (w or torsoW)(v), col)); return v
    if not cfg.get('plate'):
        # lapels (faced in the second colour), braid along the fronts, buttons
        yy = np.linspace(1.03, 1.545, 34); fw_ = lambda x, yy: unit(np.stack([x * 1.2, .5 * ss(1.44, 1.56, yy), 0 * x + .12], 1))
        for sg in (-1, 1):
            e = openW(yy) - .004; lw = (.02 + .036 * ss(1.02, 1.14, yy)) * (1 - .3 * ss(1.46, 1.54, yy)); x1, x2, x3 = sg * (e + lw * .5), sg * (e + lw), sg * e
            cols = [layx(x3 + (x2 - x3) * t_, yy, .004 + .005 * math.sin(math.pi * min(1, max(0, t_ * 1.02)))) for t_ in np.linspace(0, 1, 7)]; v = np.stack(cols, 1).reshape(-1, 3); f = tri(grid(7, len(yy))); f = f if normals(v, f)[:, 2].mean() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'cloth', 'lapel', torsoW(v)))
            for c_ in (cols[0], cols[-1]): v, f = tube(c_ + [0, 0, .001], .0042, 6); parts.append(Part(v, f, 'cloth', 'trim', torsoW(v)))
            for yb in np.linspace(1.08, 1.42, 7):
                p = layx(np.array([sg * (openW(yb) + .026)]), np.array([yb]), .014)[0]; button(parts, p, unit(np.array([p[0], 0, p[2]])), .0098, torsoW)
    for yb in np.linspace(1.125, 1.37, 0 if cfg.get('plate') else 7): p = layx(np.array([.0]), np.array([yb]), .003)[0]; button(parts, p, np.array([0, 0, 1.]), .0065, torsoW)
    # collar of the coat, cravat and its lace
    aa = np.linspace(.62, 2 * math.pi - .62, 38); nc = len(aa); rows = []
    for yy_, r_, zz_ in ((1.50, .106, -.008), (1.545, .1, -.012), (1.58, .097, -.014), (1.594, .102, -.015), (1.578, .111, -.014), (1.525, .126, -.01)): rows.append(np.stack([np.sin(aa) * r_ * 1.05, yy_ - .03 * ss(1.4, .7, np.minimum(aa, 2 * math.pi - aa)), np.cos(aa) * r_ + zz_], 1))
    v = np.concatenate(rows); parts.append(Part(v, tri(grid(nc, len(rows))), 'cloth', 'lapel', bone(len(v), ('chest', 1))))
    nk = iF[(neckW[iF] > .3)]; aa = np.arange(28) / 28 * 2 * math.pi; rows = []; ctr = np.array([0, 0, P[nk][:, 2].mean() + .004])
    for yy_, o_ in ((1.53, .012), (1.55, .012), (1.565, .017), (1.58, .011), (1.595, .016), (1.61, .010), (1.62, .004)):
        nb_ = P[nk][np.abs(P[nk][:, 1] - yy_) < .02]; rx = np.abs(nb_[:, 0]).max() if len(nb_) else .06; rz = np.ptp(nb_[:, 2]) / 2 if len(nb_) else .06; zc_ = (nb_[:, 2].max() + nb_[:, 2].min()) / 2 if len(nb_) else ctr[2]; rows.append(np.stack([np.sin(aa) * (min(rx, .07) + o_), yy_ - .012 * np.cos(aa) + 0 * aa, np.cos(aa) * (min(rz, .072) + o_) + zc_], 1))
    v = np.concatenate(rows); parts.append(Part(v, tri(grid(28, len(rows), True)), 'cloth', 'shirt', bone(len(v), ('neck', .5), ('chest', .5)), np.repeat((.86 + .14 * np.repeat([1, .7, 1, .6, 1, .7, .9], 28))[:, None], 3, 1)))
    for lay_i, (y0_, y1_, w0, w1, zo) in enumerate(((1.545, 1.385, .024, .056, .016), (1.55, 1.42, .024, .05, .024), (1.552, 1.462, .026, .042, .032))[3 if cfg.get('plate') else 0:]):   # falls of lace, pleated
        m, k_ = 13, 21; u = np.linspace(-1, 1, k_); tt = np.linspace(0, 1, m); v, c = [], []
        for t_ in tt:
            yv = y0_ + (y1_ - y0_) * t_; wv = w0 + (w1 - w0) * t_; zb = layx(np.array([0.]), np.array([min(yv, 1.49)]), zo * (.5 + .5 * math.sin(t_ * 2.6)))[0][2]; pl = np.cos(u * math.pi * 3.5 + .6 * math.sin(t_ * 4 + lay_i))
            for uu, pp in zip(u, pl): v.append([uu * wv, yv - .006 * abs(uu) + .004 * pp * t_, zb + .0045 * pp * (.3 + t_) - .012 * uu * uu]); c.append(.93 + .07 * pp)
        v = np.array(v); f = tri(grid(k_, m)); f = f if normals(v, f)[:, 2].mean() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'lace', 'shirt', bone(len(v), ('chest', 1)), np.repeat(np.array(c)[:, None], 3, 1)))
    # ---- skirts of the coat: two tails, pleated at the hips, open in front and behind
    bot = lambda ang: lay(ang, np.full(len(ang), 1.045), .004)
    for tn, a0, a1 in (('tailL', .40, math.pi - .03), ('tailR', math.pi + .03, 2 * math.pi - .40)):
        m, k_ = 58, 15; an = np.linspace(a0, a1, m); top = bot(an); v, c = [], []; r0 = np.hypot(top[:, 0], top[:, 2]); side = np.exp(-((np.abs(np.sin(an)) - 1) / .22) ** 2)
        for t_ in np.linspace(0, 1, k_):
            yv = 1.05 - .61 * t_ - .01 * t_ * np.cos(an); pl = np.sin(an * 13 + .8 * math.sin(t_ * 3)); r_ = r0 + .012 * ss(0, .1, t_) + t_ ** .85 * (.055 + .05 * side) + (.02 * side + .006) * pl * ss(.02, .4, t_)
            v.append(np.stack([np.sin(an) * r_, yv, np.cos(an) * r_ * (1 - .08 * t_)], 1)); c.append(1 - (.2 * side + .08) * (.5 - .5 * pl) * ss(.02, .3, t_))
        v = np.concatenate(v); c = np.concatenate(c); tw = ss(1.05, .97, v[:, 1]); w = bone(len(v)); w[:, BI[tn]] = tw; w[:, BI['hips']] = (1 - tw) * .6; w[:, BI['spine']] = (1 - tw) * .4
        q = grid(m, k_); f = tri(q); f = f if (normals(v, f) * v * [1, 0, 1]).sum() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'cloth', 'coat', w, np.repeat(c[:, None], 3, 1)))
        inn = v - unit(v * [1, 0, 1]) * .006; parts.append(Part(inn, f[:, ::-1], 'cloth', 'lining', w, np.repeat((c * .8)[:, None], 3, 1)))
        V3 = v.reshape(k_, m, 3); W3 = w.reshape(k_, m, -1)
        def edge(path, wp, wid, slot='trim'):
            t = unit(np.gradient(path, axis=0)); nn = unit(path * [1, 0, 1]); b = np.cross(t, nn); vv = np.stack([path - b * wid / 2 - nn * .001, path - b * wid / 2 + nn * .004, path + b * wid / 2 + nn * .004, path + b * wid / 2 - nn * .001], 1).reshape(-1, 3); ff = tri(grid(4, len(path))); ff = ff if (normals(vv, ff) * np.repeat(nn, 4, 0)).sum() > 0 else ff[:, ::-1]; parts.append(Part(vv, ff, 'cloth', slot, np.repeat(wp, 4, 0)))
        ins = lambda j: V3[:, j]
        edge(V3[-2] * .4 + V3[-1] * .6, W3[-1], .012); edge(V3[-3], W3[-3], .005); e_ = 1 if tn == 'tailL' else m - 2; e2 = 3 if tn == 'tailL' else m - 4; edge(ins(e_), W3[:, e_], .012); edge(ins(e2), W3[:, e2], .005)
        # pocket flap
        ac = .98 if tn == 'tailL' else 2 * math.pi - .98; jj = np.argmin(np.abs(an - ac)); sp = 7; pts = V3[3:6, jj - sp:jj + sp + 1]; off_ = unit(pts * [1, 0, 1]) * .009; vv = laplace((pts + off_).reshape(-1, 3), tri(grid(2 * sp + 1, 3)), 3); ff = tri(grid(2 * sp + 1, 3)); ff = ff if (normals(vv, ff) * vv * [1, 0, 1]).sum() > 0 else ff[:, ::-1]; ww = W3[3:6, jj - sp:jj + sp + 1].reshape(-1, len(BONES)); parts.append(Part(vv, ff, 'cloth', 'coat', ww, np.full((len(vv), 3), 1.12))); edge(vv.reshape(3, -1, 3)[2], ww.reshape(3, 2 * sp + 1, -1)[2], .008)
        for d_ in (-5, 0, 5): p = vv.reshape(3, -1, 3)[2][sp + d_] + [0, -.018, 0]; button(parts, p + unit(p * [1, 0, 1]) * .004, unit(p * [1, 0, 1]), .0085, lambda v_, ww=ww: np.repeat(ww[-1:], len(v_), 0))
    # ---- deep cuffs, lace at the wrists, epaulettes
    for s, sg in (('l', 1), ('r', -1)):
        x0 = J[s + 'Elbow'][0]; cv = coat.v[(coat.w[:, BI[s + 'Elbow']] > .6) & (np.abs(coat.v[:, 1] - 1.06) < .03)]; cx, cz_ = (cv[:, 0].max() + cv[:, 0].min()) / 2, (cv[:, 2].max() + cv[:, 2].min()) / 2; rc = max(np.ptp(cv[:, 0]), np.ptp(cv[:, 2])) / 2
        nu = 30; an = np.arange(nu) / nu * 2 * math.pi; prof = [(1.0, rc - .004), (.998, rc + .012), (1.02, rc + .016), (1.07, rc + .021), (1.115, rc + .027), (1.12, rc + .02), (1.1, rc + .006)]
        v = np.array([[cx + math.sin(a_) * r_, yv + (.012 * math.cos(a_ * 1) if k_ in (4, 5) else 0), cz_ + math.cos(a_) * r_] for k_, (yv, r_) in enumerate(prof) for a_ in an]); f = tri(grid(nu, len(prof), True)); eb = bone(len(v), (s + 'Elbow', 1)); parts.append(Part(v, f, 'cloth', 'lapel', eb))
        for yv, r_ in ((1.112, rc + .0285), (1.008, rc + .0165)): t_ = np.array([[cx + math.sin(a_) * r_, yv + (.012 * math.cos(a_) if yv > 1.1 else 0), cz_ + math.cos(a_) * r_] for a_ in np.r_[an, an[0]]]); vv, ff = tube(t_, .0042, 5); parts.append(Part(vv, ff, 'cloth', 'trim', bone(len(vv), (s + 'Elbow', 1))))
        for a_ in (-.5, 0, .5): d = np.array([math.sin(sg * math.pi / 2 + a_), 0, math.cos(sg * math.pi / 2 + a_)]); button(parts, np.array([cx, 1.07, cz_]) + d * (rc + .023), d, .0095, lambda v_, s=s: bone(len(v_), (s + 'Elbow', 1)))
        k_ = 60; rows, cc = [], []; wr = J[s + 'Wrist']
        for t_ in np.linspace(0, 1, 5): a_ = np.arange(k_) / k_ * 2 * math.pi; pl = np.cos(a_ * 11); r_ = .034 + .022 * t_ + .005 * pl * t_; rows.append(np.stack([wr[0] + sg * .006 + np.sin(a_) * r_, wr[1] + .045 - .05 * t_ + .003 * pl * t_, .004 + np.cos(a_) * r_], 1)); cc.append(.84 + .16 * pl)
        v = np.concatenate(rows); parts.append(Part(v, tri(grid(k_, 5, True)[:, ::-1]), 'lace', 'shirt', bone(len(v), (s + 'Elbow', .45), (s + 'Wrist', .55)), np.repeat(np.concatenate(cc)[:, None], 3, 1)))
        if cfg['epaulette']:
            top = coat.v[(np.abs(coat.v[:, 0] - sg * .195) < .02)]; yt = top[:, 1].max(); c_ = np.array([sg * .2, yt + .004, -.004]); tilt = axis_rot(np.array([0, 0, 1.]), -sg * .42); wE = lambda v_: bone(len(v_), ('chest', .8), (s + 'Shoulder', .2))
            nu = 26; a_ = np.arange(nu) / nu * 2 * math.pi; pr = [(.007, 0), (.0085, .03), (.007, .046), (.001, .052), (-.006, .05)]; v = np.array([[math.sin(x_) * r_ * (1.0), h_, math.cos(x_) * r_ * 1.12] for h_, r_ in pr for x_ in a_]) @ tilt.T + c_; parts.append(Part(v, tri(grid(nu, len(pr), True)[:, ::-1]), 'metal', 'trim', wE(v)))
            sv, sf = tube(np.array([[-sg * t_, -.001 - 1.6 * t_ * t_, 0] for t_ in np.linspace(-.01, .1, 8)]) @ tilt.T + c_, .02, 8, .28); parts.append(Part(sv, sf, 'metal', 'trim', wE(sv)))
            VV, FF, nb = [], [], 0
            for x_ in np.linspace(-1.75, 1.75, 34):
                d = np.array([sg * math.cos(x_), 0, math.sin(x_) * 1.12]); p0 = (d * .049 + [0, -.002, 0]) @ tilt.T + c_; vv, ff = tube([p0, p0 + d * .008 + [0, -.014, 0], p0 + d * .009 + [0, -.05, 0]], [.0036, .004, .0043], 5); VV.append(vv); FF.append(ff + nb); nb += len(vv)
            v = np.concatenate(VV); parts.append(Part(v, np.concatenate(FF), 'metal', 'trim', wE(v)))
    if not cfg.get('plain'):
        # ---- sash round the waist, baldric
        a_ = np.linspace(0, 2 * math.pi, 60)
        for k_, dy in enumerate((-.034, -.012, .01, .03)): ribbon(lay(a_, 1.075 + dy + .006 * np.sin(a_ * 2 + k_), .010 + .003 * (k_ % 2)), .03, 0, 'sash', thick=.008, w=lambda v: bone(len(v), ('hips', .5), ('spine', .5)), col=np.repeat((.8 + .25 * np.tile([0, .2, 1, .8, .3, 0], 60))[:, None], 3, 1))
        sl = 1 if cfg['armed'] == 'r' else -1
        th = np.linspace(0, 2 * math.pi, 90); hi_, lw_ = np.array([-sl * .105, 1.56, 0]), np.array([sl * .16, 1.085, 0]); cb = (hi_ + lw_) / 2; ub = unit(hi_ - lw_); db = np.cos(th)[:, None] * ub + np.sin(th)[:, None] * np.array([0, 0, 1.])
        loc, ri, _ = tm.ray.intersects_location(cb + db * .7, -db, multiple_hits=False); rr_ = np.full(90, np.nan); rr_[ri] = .7 - np.linalg.norm(loc - (cb + db * .7)[ri], axis=1); ok_ = ~np.isnan(rr_); rr_ = np.interp(th, th[ok_], rr_[ok_])
        for _ in range(3): rr_[:-1] = np.maximum(rr_[:-1], (np.roll(rr_[:-1], 1) + np.roll(rr_[:-1], -1)) / 2); rr_[-1] = rr_[0]
        rr_ = rr_ + .02 * ss(1.16, 1.12, (cb + db * rr_[:, None])[:, 1]); ribbon(cb + db * (rr_ + .008)[:, None], .056, 0, 'belt', 'leather', thick=.0045, nn=db)
        pth = cb + db * (rr_ + .008)[:, None]; kb = int(np.argmin(np.abs(pth[:, 1] - 1.36) + 9 * (db[:, 2] < 0))); bt_ = unit(pth[kb + 1] - pth[kb - 1]); bb_ = np.cross(bt_, db[kb]); p = pth[kb] + db[kb] * .007
        bv, bf = tube(np.array([p + bt_ * x_ * .03 + bb_ * y_ * .037 for x_, y_ in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]), .0042, 5); parts.append(Part(bv, bf, 'metal', 'trim', torsoW(bv)))
    folk_extras(locals())
    if cfg['hat'] in ('tricorn', 'bicorne', 'wide'): make_hat()
    return parts

def button(parts, p, d, r, wfn):
    nu = 8; F = frame(d, np.array([0, 1., .01])); a = np.arange(nu) / nu * 2 * math.pi; v = np.array([[math.sin(x) * k * r, h * r, math.cos(x) * k * r] for h, k in ((-.3, .95), (.2, 1), (.62, .7), (.78, .02)) for x in a]) @ F.T + p
    f = tri(grid(nu, 4, True)); f = f if ((normals(v, f) * (v - p)).sum() > 0) else f[:, ::-1]; parts.append(Part(v, f, 'metal', 'trim', wfn(v)))

EXPR = {
    'attack': {'mouth-open': .62, 'eye-left-slit': .25, 'eye-right-slit': .25, 'eyebrows-left-down': .9, 'eyebrows-right-down': .9, 'nose-compression': .6, 'mouth-depression': .4},
    'joy': {'mouth-corner-puller': 1.0, 'mouth-open': .12, 'eye-left-slit': .25, 'eye-right-slit': .25, 'eyebrows-left-up': .3, 'eyebrows-right-up': .3},
    'hurt': {'mouth-open': .35, 'eye-left-closure': .55, 'eye-right-closure': .55, 'eyebrows-left-inner-up': .9, 'eyebrows-right-inner-up': .9, 'mouth-depression': .6},
}

def crew_clothes(L):
    """a seaman: loose shirt, wide breeches, sash, bandana / knitted cap / hat, bare feet or shoes; one light mesh"""
    P, W, y, cfg, parts, dress, shell, ss_, notarm = (L[k] for k in ('P', 'W', 'y', 'cfg', 'parts', 'dress', 'shell', 'legW', 'notarm')); legW, headW, handW, front, neckcut, eyeC, vF2, fF, cut, compact = (L[k] for k in ('legW', 'headW', 'handW', 'front', 'neckcut', 'eyeC', 'vF2', 'fF', 'cut', 'compact'))
    i, q = compact(cut((y > 1.28) & (y < 1.565) & (np.abs(P[:, 0]) < .1) & (P[:, 2] > -.02))); parts.append(Part(P[i] - [0, 0, .001], tri(q), 'skin', 'skin', W[i], np.tile([1.0, .9, .86], (len(i), 1))))
    roll = cfg.get('roll', 0); vee = lambda yy: .062 * ss(1.33, 1.5, yy) - .004
    dress((y > .9) & (y < 1.64) & (headW < .5) & (handW['l'] + handW['r'] < .5), lambda p, a: .016 + .016 * ss(1.35, 1.1, p[:, 1]) * (1 - a) + .012 * a * ss(1.5, 1.2, p[:, 1]), 3, 'cloth', 'shirt', lambda v: .003 + .003 * np.exp(-((v[:, 1] - 1.2) / .08) ** 2), .22, keep=[front(vee), neckcut(.074), lambda v: v[:, 1] - 1.0, lambda v, w: np.maximum(v[:, 1] - 1.03 - .2 * roll, .3 - w[:, [BI['lElbow'], BI['rElbow'], BI['lShoulder'], BI['rShoulder']]].sum(1)), lambda v, w: np.maximum(np.abs(w[:, [BI['lElbow'], BI['rElbow'], BI['lShoulder'], BI['rShoulder']]].sum(1) - .5) - .22, v[:, 1] - 1.36)])
    if cfg.get('vest'): dress(notarm & (y > .95) & (y < 1.6), .038, 5, 'cloth', 'vest', lambda v: .0012 + 0 * v[:, 0], .12, keep=[front(lambda yy: .06 + .02 * ss(1.1, 1.4, yy)), neckcut(.092), lambda v: v[:, 1] - 1.0, lambda v: (.140 + .09 * ss(1.40, 1.30, v[:, 1]) if cfg.get('folk') else .172) - np.abs(v[:, 0])])
    dress((legW['l'] + legW['r'] + W[:, BI['hips']] > .5) & (y > .3) & (y < 1.08), lambda p, a: .017 + .026 * ss(.8, .5, p[:, 1]), 4, 'cloth', 'breeches', lambda v: .0022 * ss(1., .8, v[:, 1]) + .001, .22, keep=[lambda v: v[:, 1] - .40])
    if cfg.get('bare'): i, q = compact(cut((y < .5) & (legW['l'] + legW['r'] > .5))); parts.append(Part(P[i], tri(q), 'skin', 'skin', W[i], np.tile([.92, .84, .8], (len(i), 1))))
    else:
        hose(L)
    dress(notarm & (y > .94) & (y < 1.2), .046, 6, 'cloth', 'sash', lambda v: .003 + 0 * v[:, 0], .3, keep=[lambda v: v[:, 1] - 1.0, lambda v: 1.095 - v[:, 1]])
    if cfg['hat'] in ('tricorn', 'wide'): L['make_hat']()
    elif cfg['hat'] in ('bandana', 'cap'):
        cap = cfg['hat'] == 'cap'; lim = lambda v: v[:, 1] - (eyeC['l'][1] + .040 - .34 * np.maximum(0, eyeC['l'][2] - .03 - v[:, 2]) * (.55 if cap else 1)); keep_ = np.flatnonzero(lim(vF2) > -.02)
        v = laplace(vF2.copy(), fF, 10); v, f, _ = clip(v, fF, lim(v)); n_ = normals(v, f); t_ = np.clip(lim(v), 0, .12) / .12; v = v + n_ * (.013 + (.014 * ss(.2, 1, t_) if cap else 0) + (.004 * (lim(v) < .018) if cap else .0015 * np.sin(v[:, 1] * 260 + v[:, 0] * 90)))[:, None]
        if cap: v[:, 2] -= .03 * ss(.5, 1, t_); v[:, 1] += .018 * ss(.5, 1, t_)
        parts.append(Part(v, f, 'cloth', 'bandana', bone(len(v), ('head', 1)), np.repeat((.85 + .2 * fbm(v * 40, 2))[:, None], 3, 1)))
        if not cap:
            b_ = v[np.argmin(v[:, 2] + 2 * np.abs(v[:, 1] - eyeC['l'][1] + .0))]; b_ = np.array([0, b_[1], b_[2]])
            for pts, r_ in (([b_ + [0, .012, .006], b_ + [0, 0, -.012], b_ + [0, -.012, .004]], [.012, .017, .01]), ([b_, b_ + [.02, -.04, -.02], b_ + [.03, -.1, -.012]], [.008, .02, .012]), ([b_, b_ + [-.016, -.035, -.025], b_ + [-.03, -.075, -.03]], [.008, .018, .011])): v, f = tube(pts, r_, 7, .5); parts.append(Part(v, f, 'cloth', 'bandana', bone(len(v), ('head', 1))))
    return parts

def hose(L):
    """stockings and buckled shoes"""
    P, W, y, cfg, parts, dress, legW, cut, compact = (L[k] for k in ('P', 'W', 'y', 'cfg', 'parts', 'dress', 'legW', 'cut', 'compact'))
    dress((y < .52) & (y > .04) & (legW['l'] + legW['r'] > .5), .005, 1, 'cloth', 'stocking', lambda v: .001 + 0 * v[:, 0], .1, keep=[lambda v: v[:, 1] - .06], sub=False)
    for s in 'lr':
        i, q = compact(cut((y < .13) & (legW[s] > .5))); h_ = trimesh.convex.convex_hull(P[i][P[i][:, 1] < .085] * [1.06, 1, 1.03] - [J[s + 'Ankle'][0] * .06, .004, .003]); v, f = trimesh.remesh.subdivide(h_.vertices, h_.faces); v = laplace(v, f, 3) ; parts.append(Part(v, f, 'leather', 'boot', bone(len(v), (s + 'Ankle', 1))))
        if cfg.get('folk'):
            top = v[(np.abs(v[:, 2] - (v[:, 2].min() + .62 * np.ptp(v[:, 2]))) < .012)]; p = np.array([J[s + 'Ankle'][0], top[:, 1].max() + .002, top[:, 2].mean()])
            b, bf = tube(p + np.array([[-.017, 0, -.012], [.017, 0, -.012], [.017, -.007, .012], [-.017, -.007, .012], [-.017, 0, -.012]]), .0032, 4); parts.append(Part(b, bf, 'metal', 'trim', bone(len(b), (s + 'Ankle', 1))))

def lathe_rows(rows, n):
    """closed rows of n points -> faces turned outward"""
    v = np.concatenate(rows); f = tri(grid(n, len(rows), True)); c = np.repeat(np.array([r_.mean(0) for r_ in rows]), n, 0); return v, f if (normals(v, f) * (v - c)).sum() > 0 else f[:, ::-1]

def hair_root(capTM, cz, az, y_):
    """the point of the skull cap at this bearing and height, or the lowest above it (under the hairline the ray would reach the far side)"""
    d = np.array([math.sin(az), 0, math.cos(az)])
    for k in range(24):
        c = np.array([0, y_ + k * .004, cz[2]]); loc, *_ = capTM.ray.intersects_location([c + d * .3], [-d], multiple_hits=False)
        if len(loc) and (loc[0] - c) @ d > .02: return loc[0]
    return None

def comb_back(L):
    """a bare head: locks that start on the hairline and follow the skull, to the bun (women, middle parting) or to the nape"""
    cfg, parts, rng, capTM, cz, eyeC, faceTM = (L[k] for k in ('cfg', 'parts', 'rng', 'capTM', 'cz', 'eyeC', 'faceTM')); ey = eyeC['l'][1]; fem = cfg.get('female'); c = np.array([0, ey + .03, cz[2] + .012]); tm = trimesh.util.concatenate([capTM, faceTM]); VV, FF, CC, nb = [], [], [], 0
    end = unit(np.array([0, .18 if cfg['hat'] == 'bonnet' else .5, -1.])) if fem else None; N = 120 if fem else 150
    for k in range(N):
        az = (k + .5) / N * 2 - 1; sg = 1 if az > 0 else -1; az = az * (1.75 if fem else 1.7); a = abs(az)
        yh = .043 - .055 * ss(.55, 1.6, a) if fem else .052 + .010 * ss(.25, .6, a) - .062 * ss(.75, 1.55, a)
        d0 = unit(np.array([math.sin(az) * .083, yh - .03 + .004 * rng.random(), math.cos(az) * .083 - .004])); t = np.linspace(0, 1, 11)[:, None]
        if fem: dm = unit(np.array([sg * (.55 + .5 * min(1, a)), .75 - .62 * min(1, a / 1.1), .1 - .45 * min(1, a / 1.2)])); d1 = end
        else: dm = unit(np.array([math.sin(az) * 1.0, 1.05 - .75 * ss(.4, 1.5, a), -.15 - .3 * ss(.6, 1.5, a)])); d1 = unit(np.array([math.sin(az) * .75, -.35, -.9]))
        d = unit((1 - t) ** 2 * d0 + 2 * t * (1 - t) * dm + t ** 2 * d1); loc, ri, _ = tm.ray.intersects_location(c + d * .4, -d, multiple_hits=False)
        if len(ri) < 8: continue
        o = np.argsort(ri); pts = loc[o]; tt = t[ri[o], 0]; pts = pts + d[ri[o]] * (.0002 + .0042 * ss(0, .16, tt))[:, None]
        for _ in range(2): pts[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
        v, f = tube(pts, .0086 * (.16 + .84 * ss(0, .2, tt)) * (.8 + .45 * rng.random()), 6, .5); VV.append(v); FF.append(f + nb); nb += len(v); CC.append((.74 + .42 * rng.random()) * (.84 + .3 * (np.tile(np.arange(6), len(pts)) % 2)))
    v = np.concatenate(VV); parts.append(Part(v, np.concatenate(FF), 'hair', 'hair', bone(len(v), ('head', 1)), np.repeat(np.concatenate(CC)[:, None], 3, 1)))

def folk_hair(L):
    """women's hair put up in a chevron and a bun; the full wig of a governor, the bob wig of a clerk"""
    cfg, parts, rng, capTM, cz, eyeC, vF2, fF = (L[k] for k in ('cfg', 'parts', 'rng', 'capTM', 'cz', 'eyeC', 'vF2', 'fF')); ey = eyeC['l'][1]; VV, FF, CC, WW, nb = [], [], [], [], 0
    def add(pts, r_, nr=6, flat=.6, shade=1., fall=False):
        nonlocal nb
        pts = np.asarray(pts, float); v, f = tube(pts, r_, nr, flat); VV.append(v); FF.append(f + nb); nb += len(v); m = len(pts)
        CC.append(shade * (.84 + .3 * (np.tile(np.arange(nr), m) % 2))); w = bone(len(v), ('head', 1))
        if fall: dn = ss(1.62, 1.5, v[:, 1]) * .8; w[:, BI['head']] = 1 - dn; w[:, BI['chest']] = dn
        WW.append(w)
    def on_cap(az, y_):
        return hair_root(capTM, cz, az, y_)
    def over(az0, tt, lift):   # a path over the skull, from the parting down one side
        out = []
        for t_ in tt:
            d = np.array([math.sin(az0) * math.sin(t_), math.cos(t_), math.cos(az0) * math.sin(t_)]); c = np.array([0, ey + .03, cz[2]]); loc, *_ = capTM.ray.intersects_location([c + d * .4], [-d], multiple_hits=False)
            if len(loc): out.append(loc[0] + d * lift)
        return np.array(out)
    slot = 'hair'
    if cfg['hat'] in ('wig', 'bob'):
        slot = 'wig'; v, f = np.array(capTM.vertices), np.array(capTM.faces); lift = .017 if cfg['hat'] == 'wig' else .013; v = v + normals(v, f) * lift; part = np.exp(-(v[:, 0] / .012) ** 2) * (v[:, 1] > ey + .07); v[:, 1] -= .006 * part
        st = np.sin(np.arctan2(np.abs(v[:, 0]) + .02, v[:, 2] - cz[2]) * 34 + v[:, 1] * 60); parts.append(Part(v + normals(v, f) * (.0016 * st)[:, None], f, 'hair', slot, bone(len(v), ('head', 1)), np.repeat((.92 + .1 * st - .3 * part)[:, None], 3, 1)))
        if cfg['hat'] == 'wig':   # long curls, from the temples to the breast and down the back
            for k in range(cfg.get('curls', 84)):
                sg = 1 if k % 2 else -1; t = rng.random(); az = sg * (1.12 + 2.0 * t); p = on_cap(az, ey + .045 - .05 * rng.random())
                if p is None: continue
                out = np.array([math.sin(az), 0, math.cos(az)]); n_ = 26; s_ = np.linspace(0, 1, n_); Ln = (.27 + .05 * rng.random()) * (1 - .1 * t); ph = rng.random() * 6; am = .0095 * ss(.12, .4, s_); q = 2 * math.pi * (2.6 + .8 * rng.random()) * s_ + ph; sd = np.array([math.cos(az), 0, -math.sin(az)])
                pts = p + out * (.006 + (.022 + .02 * rng.random()) * ss(0, .3, s_) - .012 * ss(.55, 1, s_))[:, None] + np.array([0, -1., 0]) * (Ln * s_)[:, None] + out * (am * np.sin(q))[:, None] + sd * (am * np.cos(q))[:, None]
                pts[:, 2] += .035 * ss(.45, 1, s_) * max(0, math.cos(az) + .5); add(pts, .0185 * (.5 + .5 * ss(0, .3, s_)) * (1 - .45 * ss(.86, 1, s_)), 6, .8, .82 + .3 * rng.random(), True)
        else:   # two rolls over each ear, a tail tied behind
            for sg in (-1, 1):
                for k in range(3):
                    p = on_cap(sg * 1.66, ey + .018 - .034 * k)
                    if p is None: continue
                    a_ = np.linspace(0, 1, 7)[:, None]; add(p + np.array([sg * .013, 0, .034]) * (1 - a_) + np.array([sg * .013, 0, -.03]) * a_, .0165 * np.array([.5, .95, 1, 1, 1, .95, .5]), 10, 1., .98 - .03 * k)
            for k in range(16):
                a = (k + .5) / 16 * 2 - 1; p = on_cap(math.pi + a * 1.1, ey + .0)
                if p is not None: add([p, np.array([p[0] * .6, ey - .06, cz[2] - .088]), np.array([a * .012, ey - .115, cz[2] - .1]), np.array([a * .018, ey - .2, cz[2] - .11]), np.array([a * .006, ey - .27, cz[2] - .108])], np.array([.008, .011, .008, .012, .004]), 6, .7, .85 + .25 * rng.random(), True)
            v, f = tube([[-.05, ey - .12, cz[2] - .108], [0, ey - .115, cz[2] - .118], [.05, ey - .12, cz[2] - .108]], [.02, .009, .02], 8, .4); parts.append(Part(v, f, 'cloth', 'bow', bone(len(v), ('head', .4), ('chest', .6))))
    else:
        bun = np.array([0, ey + .035, cz[2] - .118]) if cfg['hat'] == 'bonnet' else np.array([0, ey + .075, cz[2] - .105])
        for k in range(9):    # the bun, wound
            a = k / 9 * 2 * math.pi; t_ = np.linspace(0, 1.15 * math.pi, 10); rr = .036; pts = bun + np.stack([np.cos(a + t_) * rr * (.4 + .6 * np.sin(t_ * .85)), np.sin(a + t_) * rr * (.4 + .6 * np.sin(t_ * .85)), -.028 * np.sin(t_ * .87) - .004], 1); add(pts, .0125, 6, .8, .85 + .25 * rng.random())
        add(bun + np.array([[0, 0, z_] for z_ in np.linspace(.01, -.03, 7)]), .03 * np.sqrt(np.maximum(.02, 1 - np.linspace(-1, 1, 7) ** 2)), 10, 1., .8)
        for sg in (-1, 1):    # ringlets by the cheek
            for j_ in range(cfg.get('ringlets', 2)):
                p = on_cap(sg * (1.42 + .16 * j_), ey - .0 + .01 * j_); s_ = np.linspace(0, 1, 30)
                if p is None: continue
                q = s_ * 2 * math.pi * 3.6 + j_ * 2; am = .0062 * ss(0, .15, s_); Ln = .105 + .03 * j_
                add(p + np.stack([sg * (.007 + .004 * s_) + am * np.cos(q), .004 - Ln * s_, .006 + am * np.sin(q)], 1), .0068 * (1 - .5 * ss(.75, 1, s_)), 5, .8, 1.05)
    if VV: parts.append(Part(np.concatenate(VV), np.concatenate(FF), 'hair', slot, np.concatenate(WW), np.repeat(np.concatenate(CC)[:, None], 3, 1)))
    if cfg['hat'] == 'bonnet':   # a mob cap: gathered crown, ribbon, frill round the face
        nu = 96; a_ = np.arange(nu) / nu * 2 * math.pi; side = np.abs(vF2[np.abs(vF2[:, 1] - ey - .05) < .01][:, 0]).max(); c = np.array([0, ey + .062, cz[2] - .004]); tl = axis_rot(np.array([1., 0, 0]), -.36); rx, rz = side + .02, .112
        ring = lambda k, h, pl=0.: np.stack([np.sin(a_) * rx * k * (1 + pl * np.cos(a_ * 24)), h + 0 * a_ + pl * .05 * np.sin(a_ * 24), np.cos(a_) * rz * k * (1 + pl * np.cos(a_ * 24))], 1) @ tl.T + c
        v, f = lathe_rows([ring(1.0, 0), ring(1.1, .022, .02), ring(1.13, .05, .016), ring(1.02, .082, .012), ring(.74, .104, .01), ring(.36, .114, .006), ring(.02, .116)], nu); parts.append(Part(v, f, 'cloth', 'linen', bone(len(v), ('head', 1)), np.repeat((.9 + .1 * np.tile(np.cos(a_ * 24), 7))[:, None], 3, 1)))
        v, f = lathe_rows([ring(1.0, .006), ring(1.09, -.006, .02), ring(1.2, -.02, .05)], nu); parts.append(Part(v, f, 'cloth', 'linen', bone(len(v), ('head', 1)), np.repeat((.9 + .12 * np.tile(np.cos(a_ * 24), 3))[:, None], 3, 1)))
        v, f = tube(np.vstack([ring(1.035, .008), ring(1.035, .008)[:1]]), .0062, 5); parts.append(Part(v, f, 'cloth', 'ribbon', bone(len(v), ('head', 1))))

def layer(ps):
    """the clothes worn so far, to lay another on them: front(x, y, out) -> points, round_(angle, y, out) -> points"""
    arms = [BI[b] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist')]; tm = trimesh.util.concatenate([trimesh.Trimesh(p.v, p.f[(p.w[:, arms].sum(1) < .5)[p.f].all(1)], process=False) for p in ps])
    def hit(o, d, far):
        loc, ri, _ = tm.ray.intersects_location(o, d, multiple_hits=False); r = np.full(len(o), np.nan); r[ri] = np.linalg.norm(loc - o[ri], axis=1); ok = ~np.isnan(r); return np.interp(np.arange(len(o)), np.flatnonzero(ok), r[ok]) if ok.any() else np.full(len(o), far)
    def front(x, yy, out=0.):
        x, yy = np.broadcast_arrays(np.asarray(x, float), np.asarray(yy, float)); o = np.stack([x, yy, 0 * x + .6], 1); return o + np.array([0, 0, -1.]) * (hit(o, np.tile([0, 0, -1.], (len(x), 1)), .45) - out)[:, None]
    def round_(a, yy, out=0.):
        d = np.stack([np.sin(a), 0 * a, np.cos(a)], 1); o = np.stack([0 * a, 0 * a + yy, 0 * a], 1) + d * .7; return o - d * (hit(o, -d, .54) - out)[:, None]
    return front, round_

torso_w = lambda v: (lambda k: np.eye(len(BONES))[BI['spine']] * (1 - k)[:, None] + np.eye(len(BONES))[BI['chest']] * k[:, None])(ss(1.16, 1.36, v[:, 1]))

def apron(parts, top=1.34, hem=.5, flare=.05, low='hips', half=.95, slot='apron'):
    """an apron tied at the waist: a pleated panel over the front, a bib unless top is None"""
    front, round_ = layer([p for p in parts if p.kind in ('cloth', 'metal') and p.slot not in ('stocking', 'linen')]); m, k = 45, 15; a = np.linspace(-half, half, m); r0 = None; rows, cc = [], []
    for t_ in np.linspace(0, 1, k):
        yy = 1.075 + (hem - 1.075) * t_; pl = np.sin(a * 17 + 1.2 * math.sin(t_ * 3)); p = round_(a, yy, .010); r = np.hypot(p[:, 0], p[:, 2])
        for _ in range(4): r[1:-1] = np.maximum(r[1:-1], (r[:-2] + r[2:]) / 2)
        r0 = r if r0 is None else np.maximum(np.maximum(r, r0 * .999), r0 + flare / k); r0 = r0.copy(); rr = r0 + .005 * pl * ss(0, .25, t_); rows.append(np.stack([np.sin(a) * rr, yy - .012 * np.cos(a) * t_ + 0 * a, np.cos(a) * rr], 1)); cc.append(1 - .16 * (.5 - .5 * pl) * ss(0, .3, t_))
    v = np.concatenate(rows); f = tri(grid(m, k)); f = f if normals(v, f)[:, 2].mean() > 0 else f[:, ::-1]; w = bone(len(v), (low, 1)); u = ss(1.0, 1.08, v[:, 1]); w *= (1 - u)[:, None]; w[:, BI['spine']] += u * .6; w[:, BI['hips']] += u * .4
    parts.append(Part(v, f, 'cloth', slot, w, np.repeat(np.concatenate(cc)[:, None], 3, 1)))
    if top:
        m, k = 17, 13; rows = []
        for yy in np.linspace(1.07, top, k): x = np.linspace(-1, 1, m) * (.115 - .018 * (yy - 1.07) / (top - 1.07)); q = front(x, np.full(m, yy), .012); z = q[:, 2]; z[:] = np.maximum(z, np.interp(x, [x[0], 0, x[-1]], [z[0], z[m // 2], z[-1]])); rows.append(q)
        v = laplace(np.concatenate(rows), tri(grid(m, k)), 2); f = tri(grid(m, k)); f = f if normals(v, f)[:, 2].mean() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'cloth', slot, torso_w(v), np.repeat((.95 + .06 * fbm(v * 30, 2))[:, None], 3, 1)))
        for sg in (-1, 1):   # the straps, over the shoulders
            x = np.linspace(.094, .088, 8) * sg; q = front(x, np.linspace(top - .012, 1.5, 8), .002); vv, ff = tube(q, .0085, 6, .35); parts.append(Part(vv, ff, 'cloth', slot, bone(len(vv), ('chest', 1))))
    a = np.linspace(0, 2 * math.pi, 60); q = round_(a, 1.08, .004); vv, ff = tube(q, .0125, 6, .45); parts.append(Part(vv, ff, 'cloth', slot, bone(len(vv), ('hips', .4), ('spine', .6)), np.full((len(vv), 3), .9)))

def folk_extras(L):
    """what a trade adds: apron, breastplate, morion, spectacles"""
    P, W, y, cfg, parts, dress, notarm, eyeC, vF2, fF = (L[k] for k in ('P', 'W', 'y', 'cfg', 'parts', 'dress', 'notarm', 'eyeC', 'vF2', 'fF')); ey = eyeC['l'][1]; hd = lambda v: bone(len(v), ('head', 1))
    if cfg.get('apron'): apron(parts, **(cfg['apron'] if isinstance(cfg['apron'], dict) else {}))
    if cfg.get('plate'):
        b = dress(notarm & (y > .9) & (y < 1.6), lambda p, a: .043 + .007 * ss(1.16, 1.04, p[:, 1]), 12, 'metal', 'steel', lambda v: 0 * v[:, 0], 0., sub=False, keep=[lambda v: v[:, 1] - 1.03, lambda v: np.maximum(np.hypot(v[:, 0], v[:, 2] + .012) - .112, 1.47 - v[:, 1]), lambda v: .178 - np.abs(v[:, 0]) + .03 * ss(1.3, 1.1, v[:, 1])])
        rg = np.exp(-(b.v[:, 0] / .016) ** 2) * (b.v[:, 2] > 0) * ss(1.45, 1.38, b.v[:, 1]); b.v[:, 2] += .016 * rg   # the ridge of a cuirass
        front, round_ = layer([b]); a = np.linspace(0, 2 * math.pi, 60)
        for yy, r_ in ((1.045, .0062), (1.062, .004)): v, f = tube(round_(a, yy, .002), r_, 6); parts.append(Part(v, f, 'metal', 'steel', bone(len(v), ('spine', 1)), np.full((len(v), 3), 1.1)))
        for sg in (-1, 1):
            for yy in (1.12, 1.42): button(parts, front(np.array([sg * .125]), np.array([yy]), .003)[0], np.array([sg * .4, 0, 1.]), .0085, torso_w)
            q = front(sg * np.linspace(.125, .118, 8), np.linspace(1.395, 1.475, 8), .002); v, f = tube(np.vstack([q, [[sg * .12, 1.55, .055], [sg * .12, 1.578, 0], [sg * .12, 1.56, -.06]]]), .013, 6, .25); parts.append(Part(v, f, 'leather', 'belt', bone(len(v), ('chest', 1))))
    if cfg['hat'] == 'morion':
        nu = 64; a_ = np.arange(nu) / nu * 2 * math.pi; hy = ey + .05; sd = vF2[np.abs(vF2[:, 1] - hy) < .012]; rx, rz = np.abs(sd[:, 0]).max() + .014, np.ptp(sd[:, 2]) / 2 + .016; c = np.array([0, hy, (sd[:, 2].max() + sd[:, 2].min()) / 2]); tl = axis_rot(np.array([1., 0, 0]), -.06); H_ = vF2[:, 1].max() - hy + .045
        rg = lambda k, h: np.stack([np.sin(a_) * rx * k, h + 0 * a_, np.cos(a_) * rz * k], 1)
        v, f = lathe_rows([rg(k, h * H_) @ tl.T + c for h, k in ((0, 1.03), (.12, 1.03), (.35, 1.0), (.58, .9), (.78, .72), (.92, .46), (1., .14), (1.01, .01))], nu); parts.append(Part(v, f, 'metal', 'steel', hd(v)))
        def brim(off):   # the boat: swept up to a point before and behind
            rows = []
            for t_ in np.linspace(0, 1, 8): fb = np.abs(np.cos(a_)); ln = .052 + .066 * fb ** 2.2; rows.append((np.stack([np.sin(a_) * (rx * 1.02 + ln * t_ * (1 - .25 * fb)), -.012 * t_ + (.078 * fb ** 2.6 - .022 * (1 - fb)) * t_ ** 1.5 - off, np.cos(a_) * (rz * 1.02 + ln * t_)], 1)) @ tl.T + c)
            return rows
        up = brim(0); v = np.concatenate(up); f = tri(grid(nu, 8, True)); f = f if normals(v, f)[:, 1].mean() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'metal', 'steel', hd(v))); v = np.concatenate(brim(.004)); parts.append(Part(v, f[:, ::-1], 'metal', 'steel', hd(v), np.full((len(v), 3), .8)))
        v, f = tube(np.vstack([up[-1], up[-1][:1]]), .0045, 6); parts.append(Part(v, f, 'metal', 'steel', hd(v), np.full((len(v), 3), 1.15)))
        t_ = np.linspace(-1, 1, 25); rows = []   # the comb
        for k in (0, 1, 2, 3, 4): u = [0, .5, 1, .5, 0][k]; w_ = [.007, .005, 0, -.005, -.007][k]; z = t_ * rz * .97; base = H_ * np.sqrt(np.maximum(0, 1 - (t_ * .99) ** 2)) ** .9 - .012; rows.append(np.stack([w_ + 0 * z, base + u * (.012 + .046 * np.sqrt(np.maximum(0, 1 - t_ ** 2))), z], 1) @ tl.T + c)
        v = np.concatenate(rows); f = tri(grid(25, 5)); f = f if (normals(v, f)[:25, 0].mean()) > 0 else f[:, ::-1]; parts.append(Part(v, f, 'metal', 'steel', hd(v)))
        for a in np.arange(12) / 12 * 2 * math.pi: d = np.array([math.sin(a), 0, math.cos(a)]); button(parts, (np.array([d[0] * rx * 1.035, .016, d[2] * rz * 1.035])) @ tl.T + c, d, .0055, hd)
        for sg in (-1, 1): v, f = tube([[sg * (rx - .004), hy - .0, c[2] + .012], [sg * (rx - .008), ey - .03, c[2] + .02], [sg * .052, ey - .1, c[2] + .05], [0, ey - .128, c[2] + .066]], .0062, 5, .4); parts.append(Part(v, f, 'leather', 'belt', hd(v)))
    if cfg.get('specs'):
        nz = L['nose']; cs = {s: eyeC[s] + [0, -.004, 0] for s in 'lr'}; z = max(eyeC['l'][2] + .021, nz[2] - .016)
        for s, sg in (('l', 1), ('r', -1)):
            a = np.linspace(0, 2 * math.pi, 25); v, f = tube(np.stack([cs[s][0] + .0185 * np.cos(a), cs[s][1] + .0165 * np.sin(a), z - .004 * np.abs(np.cos(a)) * (np.cos(a) * sg > 0)], 1), .0016, 5); parts.append(Part(v, f, 'metal', 'trim', hd(v)))
            v, f = tube([[cs[s][0] + sg * .0185, cs[s][1] + .002, z - .004], [sg * .072, cs[s][1] + .004, z - .035], [sg * .08, cs[s][1] + .004, z - .09]], .0013, 4); parts.append(Part(v, f, 'metal', 'trim', hd(v)))
        v, f = tube([[-.0135, cs['l'][1] + .002, z], [0, cs['l'][1] + .0075, z + .003], [.0135, cs['l'][1] + .002, z]], .0016, 5); parts.append(Part(v, f, 'metal', 'trim', hd(v)))

def woman_clothes(L):
    """a chemise with elbow sleeves, a laced bodice, a full skirt on the 'gown' bone; apron and kerchief, or a lady's open robe"""
    P, W, y, cfg, parts, dress, legW, headW, handW, notarm, front, cut, compact, armW, rng = (L[k] for k in ('P', 'W', 'y', 'cfg', 'parts', 'dress', 'legW', 'headW', 'handW', 'notarm', 'front', 'cut', 'compact', 'armW', 'rng')); lady = cfg.get('lady'); arms = [BI['lShoulder'], BI['rShoulder'], BI['lElbow'], BI['rElbow']]
    i, q = compact(cut((y > 1.33) & (y < 1.63) & (headW < .95) & (armW['l'] + armW['r'] < .3) & (np.abs(P[:, 0]) < .155))); c = np.ones((len(i), 3)) * [1.0, .95, .93]; parts.append(Part(P[i] - [0, 0, .0006], tri(q), 'skin', 'skin', W[i], c, ao=.8))
    neck = lambda v: np.maximum(np.hypot(v[:, 0] * .86, (v[:, 2] + .012) * (.92 if lady else 1.0)) - .108, np.where(v[:, 2] > 0, 1.43, 1.5) - v[:, 1])
    sl = 'coat' if lady else 'linen'
    dress((y > .98) & (y < 1.6) & (headW < .5) & (handW['l'] + handW['r'] < .5), lambda p, a: .006 + a * (.010 + .016 * ss(1.5, 1.44, p[:, 1]) + (.0 if lady else .012) * ss(1.4, 1.24, p[:, 1])), 3, 'cloth', sl, lambda v: .0006 + .003 * ss(.16, .19, np.abs(v[:, 0])), .2, keep=[neck, lambda v: v[:, 1] - 1.1, lambda v, w: np.maximum(v[:, 1] - 1.185, .3 - w[:, arms].sum(1))])
    dress(notarm & (y > 1.2) & (y < 1.5), .009, 3, 'cloth', sl, lambda v: 0 * v[:, 0], 0., keep=[neck, lambda v: v[:, 1] - 1.24], sub=False)   # closes the chemise under the arms
    dress(notarm & (y > .92) & (y < 1.52), lambda p, a: .0165 + .002 * ss(1.1, 1.0, p[:, 1]), 5, 'cloth', 'bodice', lambda v: .0003 + 0 * v[:, 0], .06, keep=[lambda v: np.where(v[:, 2] > -.02, 1.418 + .3 * np.maximum(0, np.abs(v[:, 0]) - .075), 1.47) - v[:, 1], lambda v: .134 + .12 * ss(1.415, 1.36, v[:, 1]) - np.abs(v[:, 0]), lambda v: v[:, 1] - 1.05 + .07 * np.exp(-(v[:, 0] / .05) ** 2) * (v[:, 2] > 0)])
    lay, round_ = layer([p for p in parts if p.kind == 'cloth']); sp = lambda v: bone(len(v), ('spine', .5), ('chest', .5))
    if lady:   # a stomacher edged with braid, bows down the front
        for sg in (-1, 1): yy = np.linspace(1.02, 1.41, 22); v, f = tube(lay(sg * (.012 + .075 * ss(1.0, 1.42, yy)), yy, .002), .0046, 6, .6); parts.append(Part(v, f, 'cloth', 'trim', torso_w(v)))
        for k, yy in enumerate((1.375, 1.30, 1.225, 1.15)):
            p = lay(np.array([0.]), np.array([yy]), .006)[0]; s_ = 1 - .13 * k
            for sg in (-1, 1): v, f = tube([p, p + [sg * .02 * s_, .009 * s_, .004], p + [sg * .036 * s_, .002, .001], p + [sg * .018 * s_, -.007 * s_, .003], p], [.004, .008, .009, .008, .004], 6, .5); parts.append(Part(v, f, 'cloth', 'ribbon', torso_w(v)))
            button(parts, p + [0, 0, .004], np.array([0, 0, 1.]), .006, torso_w)
    else:      # lacing
        yy = np.linspace(1.11, 1.40, 8)
        for k in range(7):
            for sg in (-1, 1): v, f = tube(lay(np.linspace(-sg, sg, 7) * .021, np.linspace(yy[k], yy[k + 1], 7), .0028), .0024, 4); parts.append(Part(v, f, 'cloth', 'linen', torso_w(v)))
        for sg in (-1, 1): v, f = tube(lay(np.full(16, sg * .026), np.linspace(1.09, 1.412, 16), .001), .0042, 5, .6); parts.append(Part(v, f, 'cloth', 'trim', torso_w(v)))
    # frill of the chemise along the neckline
    a = np.linspace(-1.02, 1.02, 90); yy = 1.418 + .3 * np.maximum(0, np.abs(np.sin(a)) * .14 - .075); b0 = round_(a, yy, .003); pl = np.cos(a * 44); rows = [b0 + [0, -.004, 0], b0 + unit(b0 * [1, 0, 1]) * (.004 + .003 * pl)[:, None] + [0, .008, 0], b0 + unit(b0 * [1, 0, 1]) * (.001 + .004 * pl)[:, None] + [0, .019, 0]]; v = np.concatenate(rows); f = tri(grid(90, 3)); f = f if (normals(v, f) * v * [1, 0, 1]).sum() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'lace', 'linen', bone(len(v), ('chest', 1)), np.repeat((.9 + .1 * np.tile(pl, 3))[:, None], 3, 1)))
    for s, sg in (('l', 1), ('r', -1)):   # frills at the elbows
        sv = np.concatenate([p.v[(p.w[:, BI[s + 'Elbow']] > .5) & (p.v[:, 1] < 1.21)] for p in parts if p.slot == sl]); cx, cz_ = sv[:, [0, 2]].mean(0); r0 = np.ptp(sv[:, 0]) / 2; k_ = 54; a = np.arange(k_) / k_ * 2 * math.pi; pl = np.cos(a * 9)
        v, f = lathe_rows([np.stack([cx + np.sin(a) * r_, yv + .003 * pl + 0 * a, cz_ + np.cos(a) * r_], 1) for yv, r_ in ((1.2, r0 - .004), (1.175, r0 + .008 + .004 * pl), (1.13, r0 + .02 + .009 * pl))], k_); parts.append(Part(v, f, 'lace', 'linen', bone(len(v), (s + 'Elbow', 1)), np.repeat((.88 + .14 * np.tile(pl, 3))[:, None], 3, 1)))
    # skirt: from the waist to the floor, over the hips, in deep folds
    prof = [(1.07, .13), (1.03, .15), (.97, .215 if lady else .175), (.86, .3 if lady else .222), (.7, .355 if lady else .27), (.5, .40 if lady else .32), (.28, .435 if lady else .37), (.1, .46 if lady else .405), (.022, .47 if lady else .415)]
    ys_, rs_ = np.array(prof).T; m = 132; a = np.arange(m) / m * 2 * math.pi; hem = 26
    def rows_(scale, nf, amp, ph, open_=None):
        out, cc = [], []
        for t_ in np.linspace(0, 1, hem):
            yv = 1.065 - 1.045 * t_; r = np.interp(-yv, -ys_, rs_) * scale; g = ss(0, .55, t_); fo = np.sin(a * nf + ph + .7 * np.sin(a * 3 + t_ * 2)) * (.6 + .4 * np.sin(a * 5 + ph)); ang = a if open_ is None else np.where(a <= math.pi, open_(t_) + a / math.pi * (math.pi - open_(t_)), 2 * math.pi - open_(t_) - (2 * math.pi - a) / math.pi * (math.pi - open_(t_)))
            rr = r * (1 + amp * fo * g) + .004; b = round_(ang, max(yv, 1.02), .006) if yv > .99 else None; rr = np.maximum(rr, np.hypot(b[:, 0], b[:, 2])) if b is not None else rr
            out.append(np.stack([np.sin(ang) * rr * 1.03, yv + 0 * a, np.cos(ang) * rr * .95], 1)); cc.append(1 - .3 * (.5 - .5 * fo) * g)
        v = np.concatenate(out); w = bone(len(v), ('gown', 1)); u = ss(.98, 1.05, v[:, 1]); w *= (1 - u)[:, None]; w[:, BI['spine']] += u * .5; w[:, BI['hips']] += u * .5; return v, np.repeat(np.concatenate(cc)[:, None], 3, 1), w
    v, c, w = rows_(1 if not lady else .955, 13, .055, .4); f = tri(grid(m, hem, True)); f = f if (normals(v, f) * v * [1, 0, 1]).sum() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'cloth', 'petticoat' if lady else 'coat', w, c, ao=.6))
    if lady:   # the robe opens in front on the petticoat, its edges braided
        op = lambda t_: .13 + .5 * t_; v, c, w = rows_(1.03, 15, .05, 1.3, op); g_ = grid(m, hem, True); g_ = g_[(np.arange(len(g_)) % m) != m - 1]; f = tri(g_); f = f if (normals(v, f) * v * [1, 0, 1]).sum() > 0 else f[:, ::-1]; parts.append(Part(v, f, 'cloth', 'coat', w, c, ao=.6))
        for j in (0, m - 1): e = v.reshape(hem, m, 3)[:, j]; vv, ff = tube(e, .011, 6, .5); ww = np.repeat(w.reshape(hem, m, -1)[:, j], 6, 0); parts.append(Part(vv, ff, 'cloth', 'trim', ww))
    else: apron(parts, top=None, hem=.3, flare=.02, low='gown', half=.8)
    hose(L); return parts

def bake_ao(parts):   # short rays from every vertex against the whole figure
    arm = [BI[b] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist')]
    for p in parts:   # a triangle joining the waist to a hanging sleeve would stretch into a thread
        a = p.w[:, arm].sum(1); k = a[p.f]; y_ = p.v[p.f][:, :, 1].mean(1); bad = (k.max(1) - k.min(1) > .6) & (y_ < 1.35) | (k.max(1) - k.min(1) > .3) & (y_ < 1.2); p.f = p.f[~bad]
    vs = np.concatenate([p.v for p in parts]); off = np.cumsum([0] + [len(p.v) for p in parts]); fs = np.concatenate([p.f + o for p, o in zip(parts, off)]); ns = np.concatenate([normals(p.v, p.f) for p in parts])
    from trimesh.ray.ray_pyembree import RayMeshIntersector; rm = RayMeshIntersector(trimesh.Trimesh(vs, fs, process=False)); occ = np.zeros(len(vs)); rg = np.random.default_rng(1); N = 40
    for _ in range(N):
        d = unit(rg.normal(size=vs.shape)); d *= np.sign((d * ns).sum(1, keepdims=True)) + 1e-9; d = unit(d + ns * .6); o = vs + ns * .0025
        loc, ri, _ = rm.intersects_location(o, d, multiple_hits=False); h = np.linalg.norm(loc - o[ri], axis=1); occ[ri] += np.clip(1 - h / .13, 0, 1)
    ao = np.clip(1 - 1.15 * occ / N, .12, 1)
    for i, p in enumerate(parts): p.ao = (1 - (1 - ao[off[i]:off[i + 1]]) * p.aoK) * getattr(p, 'aoMul', 1); p.n = ns[off[i]:off[i + 1]]
    return parts

def lite(parts, tris, step=4, lash=False):
    """the same figure for modest machines: one hair in four, thicker, and every other part simplified"""
    out = []
    for p in parts:
        if p.slot == 'lining' or p.slot == 'lash' and not lash: continue   # (the cloth is drawn on both sides)
        if hasattr(p, 'strand'):
            nr, m = p.strand; n = nr * m; step_ = step if not lash and step == 4 else {'lash': 1, 'brow': 2 if lash else 4}.get(p.slot, step); N = len(p.v) // n; keep = np.arange(0, N, step_); idx = (keep[:, None] * n + np.arange(n)).ravel(); fk = p.f[np.isin(p.f[:, 0] // n, keep)]; re = np.full(len(p.v), -1); re[idx] = np.arange(len(idx))
            v = p.v[idx].reshape(-1, nr, 3); c = v.mean(1, keepdims=True); q = Part((c + (v - c) * 1.9 * (step_ / 4) ** .5).reshape(-1, 3), re[fk], p.kind, p.slot, p.w[idx], p.col[idx], morph={a: b[idx] for a, b in p.morph.items()}); q.ao = p.ao[idx]; q.n = normals(q.v, q.f); out.append(q)
        else: out.append(p)
    free = sum(len(p.f) for p in out if hasattr(p, 'strand') or p.slot in ('brow', 'lash')); k = max(.05, (tris - free) / max(1, sum(len(p.f) for p in out) - free)); w = {'skin': 3. if lash else 2.2, 'eye': .6, 'hair': 1.8 if lash else 1.2}; ws = {'trim': 1.3 if lash else 2.6, 'lapel': 2., 'hat': 2., 'boot': .5}
    return [p if p.slot in ('brow', 'lash') else simplify(p, min(1, k * ws.get(p.slot, w.get(p.kind, 1)))) for p in out]

def simplify(p, k):
    import fast_simplification
    from scipy.spatial import cKDTree
    if len(p.f) * k < 40: return p
    v, f = fast_simplification.simplify(p.v.astype('f4'), p.f.astype('i4'), target_reduction=1 - k); d, j = cKDTree(p.v).query(v, 3); g_ = 1 / (d + 1e-5); g_ /= g_.sum(1, keepdims=True); mix = lambda a: (a[j] * g_.reshape(g_.shape + (1,) * (a.ndim - 1))).sum(1)
    w = p.w[j[:, 0]].copy(); n_ = unit(mix(p.n)); arm = [BI[b] for b in ('lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist')]; src = p.w[:, arm].sum(1) > .5; lab = src[j[:, 0]]; low = v[:, 1] < 1.33
    if p.slot in ('coat', 'shirt', 'linen') and low.any() and src.any() and (~src).any():   # sleeve and body hang close together: each piece takes its joints from its own side
        from scipy.sparse.csgraph import connected_components
        e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]]]); e = e[low[e].all(1)]; _, c = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(v), len(v))), directed=False); vote = np.bincount(c, lab) / np.bincount(c) > .5; lab = np.where(low, vote[c], lab)
        for side in (False, True): m = low & (lab == side); so = np.flatnonzero(src == side); i_ = so[cKDTree(p.v[so]).query(v[m])[1]]; w[m] = p.w[i_]; n_[m] = p.n[i_]
    q = Part(v, f, p.kind, p.slot, w, mix(p.col), morph={m: mix(x) for m, x in p.morph.items()}); q.ao = mix(p.ao); q.n = n_; return q

def export(cid, parts, prefix='captain'):
    head, blob, pos = {'bones': BONES, 'morphs': list(EXPR), 'kinds': {}}, [], 0
    def put(a):
        nonlocal pos
        b = a.tobytes(); b += b'\0' * (-len(b) % 4); blob.append(b); r = [pos, len(a.ravel())]; pos += len(b); return r
    by = {}
    for p in parts: by[p.kind + '/' + p.slot] = by.get(p.kind + '/' + p.slot, 0) + len(p.f)
    print('  ', dict(sorted(by.items(), key=lambda x: -x[1]))); tris = 0
    for kind in dict.fromkeys(p.kind for p in parts):
        ps = [p for p in parts if p.kind == kind]; v = np.concatenate([p.v for p in ps]); nn = np.concatenate([p.n for p in ps]); c = np.concatenate([p.col for p in ps]); a = np.concatenate([p.ao for p in ps])
        base = np.cumsum([0] + [len(p.v) for p in ps]); f = np.concatenate([p.f + b for p, b in zip(ps, base)]); W = np.concatenate([p.w for p in ps]); W = W / np.maximum(W.sum(1, keepdims=True), 1e-9); top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); w /= w.sum(1, keepdims=True); wq = np.round(w * 255); wq[:, 0] += 255 - wq.sum(1)
        lo, hi = v.min(0), v.max(0); K = {'n': len(v), 'lo': lo.tolist(), 'hi': hi.tolist(), 'cmax': float(max(1.6, c.max())), 'slots': [[p.slot, int(b), len(p.v)] for p, b in zip(ps, base)]}
        K['pos'] = put(np.round((v - lo) / (hi - lo) * 65535).astype('<u2')); K['nrm'] = put(np.round(nn * 127).astype('i1')); K['col'] = put(np.round(np.sqrt(np.clip(c, 0, None) / K['cmax']) * 255).astype('u1')); K['ao'] = put(np.round(a * 255).astype('u1')); K['si'] = put(top.astype('u1')); K['sw'] = put(wq.astype('u1')); K['idx'] = put(f.astype('<u4' if len(v) > 65535 else '<u2')); K['wide'] = len(v) > 65535
        if any(p.morph for p in ps):
            K['morph'] = []
            for m in EXPR: d = np.concatenate([p.morph.get(m, np.zeros_like(p.v)) for p in ps]); k = float(np.abs(d).max() or 1); K['morph'].append([k, put(np.round(d / k * 32767).astype('<i2'))])
        head['kinds'][kind] = K; tris += len(f)
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 8) % 4); data = gzip.compress(b'TOFC' + struct.pack('<I', len(h)) + h + b''.join(blob), 9, mtime=0); path = f'{A.out}/{prefix}-{cid}.bin'; os.makedirs(A.out, exist_ok=True); open(path, 'wb').write(data)
    print(f'{path}: {tris} triangles, {len(data) / 1024:.0f} KB')

CAPTAINS = {
    'player': dict(seed=3, age=.28, headScale=1.05, armed='r', stubble=.42, moustache=True, goatee=True, beard=False, queue=False, locks=84, epaulette=True, hat='tricorn', hatTilt=.0, hatCock=.05, plume=False, plumeSide=1, browLow=-.001, iris=[.1, .24, .36],
        face={'chin/chin-prominent-incr': .5, 'chin/chin-width-incr': .35, 'cheek/*-cheek-bones-incr': .6, 'cheek/*-cheek-volume-decr': .45, 'nose/nose-hump-incr': .35, 'nose/nose-scale-vert-incr': .15, 'eyebrows/eyebrows-trans-down': .35, 'eyebrows/eyebrows-angle-down': .3, 'head/head-rectangular': .35, 'eyes/*-eye-height2-incr': .45, 'forehead/forehead-temple-decr': .2}),
    'spanish': dict(seed=9, age=.5, headScale=1.06, armed='l', stubble=.85, moustache=True, goatee=False, beard=True, queue=True, locks=46, epaulette=True, hat='bicorne', hatTilt=-.02, hatCock=-.06, plume=True, plumeSide=1, browLow=-.0015, iris=[.16, .09, .04],
        face={'chin/chin-triangle': .4, 'cheek/*-cheek-bones-incr': .8, 'cheek/*-cheek-volume-decr': .7, 'nose/nose-hump-incr': .8, 'nose/nose-curve-convex': .5, 'nose/nose-scale-vert-incr': .4, 'eyebrows/eyebrows-trans-down': .5, 'eyebrows/eyebrows-angle-down': .5, 'head/head-oval': .3, 'head/head-scale-horiz-decr': .3, 'eyes/*-eye-bag-incr': .4, 'eyes/*-eye-height2-incr': .3}),
    'english': dict(seed=21, age=.62, headScale=1.06, armed='l', stubble=.18, moustache=False, goatee=False, beard=False, queue=True, locks=52, epaulette=True, hat='tricorn', hatTilt=.0, hatCock=-.03, plume=False, plumeSide=1, browLow=-.001, iris=[.2, .27, .3], fat=.22,
        face={'chin/chin-cleft-incr': .7, 'chin/chin-prominent-incr': .6, 'head/head-square': .6, 'nose/nose-scale-vert-incr': .5, 'nose/nose-width2-incr': .4, 'mouth/mouth-angles-down': .6, 'mouth/mouth-upperlip-height-decr': .5, 'eyebrows/eyebrows-trans-down': .4, 'eyes/*-eye-height2-incr': .3}),
    'french': dict(seed=33, age=.22, headScale=1.05, armed='l', stubble=.25, moustache=True, goatee=False, beard=False, queue=True, locks=50, epaulette=True, hat='tricorn', hatTilt=.0, hatCock=-.07, plume=True, plumeSide=1, browLow=0., iris=[.12, .2, .12],
        face={'head/head-oval': .7, 'chin/chin-width-decr': .5, 'chin/chin-height-incr': .4, 'nose/nose-scale-vert-incr': .6, 'nose/nose-point-up': .5, 'nose/nose-width3-decr': .4, 'cheek/*-cheek-bones-incr': .9, 'cheek/*-cheek-inner-decr': .5, 'eyebrows/eyebrows-angle-up': .5, 'eyes/*-eye-height2-incr': .4}),
    'dutch': dict(seed=45, age=.45, headScale=1.07, armed='l', stubble=.7, moustache=True, goatee=False, beard=True, beardLen=.7, queue=False, locks=70, epaulette=False, hat='wide', hatTilt=.02, hatCock=.0, plume=False, plumeSide=1, browLow=0., iris=[.22, .32, .38], fat=.35,
        face={'head/head-round': .7, 'cheek/*-cheek-volume-incr': .5, 'nose/nose-volume-incr': .5, 'nose/nose-scale-horiz-incr': .5, 'chin/chin-width-incr': .4, 'eyes/*-eye-height2-incr': .3}),
    'pirate': dict(seed=57, age=.7, headScale=1.07, armed='l', stubble=.9, moustache=True, goatee=False, beard=True, beardLen=1.9, queue=False, locks=90, epaulette=False, hat='wide', hatTilt=-.03, hatCock=.06, plume=True, plumeSide=-1, browLow=-.002, iris=[.2, .14, .05],
        face={'head/head-rectangular': .5, 'nose/nose-hump-incr': 1., 'nose/nose-width1-incr': .7, 'nose/nose-point-down': .5, 'cheek/*-cheek-volume-decr': .9, 'cheek/*-cheek-bones-incr': .7, 'eyes/*-eye-bag-incr': .8, 'eyebrows/eyebrows-trans-down': .7, 'eyebrows/eyebrows-angle-down': .7, 'eyes/*-eye-height2-incr': .3}),
}
_c = dict(crew=True, headScale=1.1, armed='lr', stubble=.5, moustache=False, goatee=False, beard=False, queue=False, locks=0, hatTilt=.0, hatCock=.0, plume=False, plumeSide=1, browLow=0., iris=[.14, .09, .05])
CREW = [
    _c | dict(seed=101, age=.6, beard=True, moustache=True, hat='bandana', vest=True, roll=1, bare=True, face={'nose/nose-volume-incr': .8, 'cheek/*-cheek-bones-incr': .7, 'eyebrows/eyebrows-trans-down': .5}),
    _c | dict(seed=102, age=.1, hat='cap', stubble=.2, face={'head/head-oval': .7, 'nose/nose-point-up': .7, 'chin/chin-width-decr': .4}),
    _c | dict(seed=103, age=.5, fat=.75, moustache=True, stubble=.7, hat='bandana', roll=1, face={'head/head-round': .8, 'nose/nose-scale-horiz-incr': .7, 'cheek/*-cheek-volume-incr': .6}),
    _c | dict(seed=104, age=.35, moustache=True, hat='tricorn', vest=True, face={'head/head-square': .6, 'chin/chin-prominent-incr': .7, 'nose/nose-hump-incr': .6}),
    _c | dict(seed=105, age=.4, beard=True, beardLen=.8, moustache=True, queue=True, locks=34, hat='none', roll=1, bare=True, face={'head/head-rectangular': .6, 'nose/nose-curve-convex': .8, 'cheek/*-cheek-volume-decr': .8}),
]
_f = dict(folk=True, headScale=1.08, armed='l', stubble=.3, moustache=False, goatee=False, beard=False, queue=False, locks=0, epaulette=False, hatTilt=.0, hatCock=.0, plume=False, plumeSide=1, browLow=0., iris=[.14, .09, .05], plain=True, hose=True)
SMILE = {'mouth-corner-puller': .5, 'eye-left-slit': .12, 'eye-right-slit': .12}
WOMAN = {'eyes/*-eye-scale-incr': .75, 'chin/chin-width-decr': .7, 'chin/chin-prominent-decr': .4, 'nose/nose-scale-horiz-decr': .5, 'nose/nose-scale-vert-decr': .35, 'nose/nose-hump-decr': .4, 'neck/neck-scale-horiz-decr': .8, 'neck/neck-scale-depth-decr': .5, 'mouth/mouth-lowerlip-volume-incr': .6, 'mouth/mouth-upperlip-volume-incr': .5, 'forehead/forehead-nubian-decr': .4}
FOLK = {   # townspeople of the ports: one file each, read by sculptFolk
    'maid': _f | dict(seed=201, age=.18, female=True, armed='', stubble=0, hat='bonnet', ringlets=2, headScale=1.1, rest=SMILE, iris=[.2, .13, .06], face=WOMAN | {'head/head-round': .35, 'cheek/*-cheek-bones-incr': .4, 'cheek/*-cheek-volume-incr': .35, 'nose/nose-point-up': .5}),
    'lady': _f | dict(seed=202, age=.3, female=True, armed='', stubble=0, hat='none', lady=True, ringlets=3, headScale=1.09, rest={'mouth-corner-puller': .15}, iris=[.12, .2, .26], face=WOMAN | {'head/head-oval': .7, 'cheek/*-cheek-bones-incr': .7, 'mouth/mouth-cupidsbow-incr': .5}),
    'governor': _f | dict(seed=203, age=.6, fat=.3, hat='wig', armed='', stubble=.05, rest={'mouth-corner-puller': .12}, iris=[.2, .27, .3], face={'head/head-oval': .4, 'nose/nose-hump-incr': .8, 'nose/nose-scale-vert-incr': .4, 'cheek/*-cheek-volume-incr': .4, 'eyes/*-eye-bag-incr': .6, 'chin/chin-prominent-incr': .4, 'eyebrows/eyebrows-angle-up': .3}),
    'clerk': _f | dict(seed=204, age=.55, hat='bob', stubble=.15, specs=True, face={'head/head-scale-horiz-decr': .5, 'head/head-rectangular': .4, 'nose/nose-point-down': .6, 'nose/nose-scale-vert-incr': .5, 'cheek/*-cheek-volume-decr': .8, 'chin/chin-width-decr': .5, 'mouth/mouth-scale-horiz-decr': .5}),
    'guard': _f | dict(seed=205, age=.35, hat='morion', stubble=.55, moustache=True, goatee=True, plate=True, hose=False, locks=26, browLow=-.0015, face={'head/head-square': .4, 'chin/chin-prominent-incr': .5, 'nose/nose-hump-incr': .6, 'cheek/*-cheek-bones-incr': .7, 'eyebrows/eyebrows-angle-down': .5, 'eyebrows/eyebrows-trans-down': .4}),
    'keeper': _f | dict(seed=206, age=.5, fat=.85, crew=True, hat='none', bald=True, stubble=.5, moustache=True, beard=True, beardLen=.8, vest=True, roll=1, rest=SMILE, apron=True, iris=[.12, .2, .12], face={'head/head-round': .7, 'nose/nose-volume-incr': .7, 'nose/nose-scale-horiz-incr': .5, 'cheek/*-cheek-volume-incr': .7, 'eyes/*-eye-bag-incr': .4}),
    'merchant': _f | dict(seed=207, age=.45, fat=.45, hat='wide', moustache=True, goatee=True, stubble=.3, queue=True, locks=30, rest=SMILE, apron=dict(top=1.32, flare=.06), face={'head/head-oval': .5, 'nose/nose-curve-convex': .6, 'nose/nose-scale-vert-incr': .3, 'cheek/*-cheek-bones-incr': .5, 'eyes/*-eye-height2-incr': .3}),
    'gent': _f | dict(seed=208, age=.42, hat='tricorn', stubble=.5, queue=True, locks=34, hose=False, iris=[.2, .27, .3], face={'head/head-rectangular': .5, 'nose/nose-scale-vert-incr': .4, 'nose/nose-hump-incr': .3, 'cheek/*-cheek-volume-decr': .4, 'chin/chin-cleft-incr': .5, 'chin/chin-width-incr': .4}),
    'wright': _f | dict(seed=209, age=.55, crew=True, hat='cap', vest=True, roll=1, moustache=True, beard=True, beardLen=1.1, stubble=.6, armed='l', face={'head/head-square': .5, 'nose/nose-volume-incr': .6, 'cheek/*-cheek-bones-incr': .5, 'eyebrows/eyebrows-trans-down': .3, 'eyes/*-eye-bag-incr': .5}),
    'mate': _f | dict(seed=210, age=.48, hat='none', stubble=.7, moustache=True, queue=False, locks=64, hose=False, armed='', keepMorphs=True, iris=[.12, .24, .32], browLow=-.0008, face={'head/head-square': .35, 'cheek/*-cheek-bones-incr': .6, 'nose/nose-scale-vert-incr': .4, 'nose/nose-hump-incr': .3, 'chin/chin-prominent-incr': .5, 'chin/chin-cleft-incr': .4, 'eyes/*-eye-bag-incr': .35, 'mouth/mouth-laugh-lines-in': .5}),
}
FOLK_TRIS, LITE_FOLK_TRIS = 15000, 7500
CREW_TRIS, LITE_TRIS, LITE_CREW_TRIS = 11000, 32000, 5000
for cid, cfg in CAPTAINS.items():
    if A.only and A.only != cid: continue
    ps = bake_ao(build(cfg)); export(cid, ps); export(cid + '-lite', lite(ps, LITE_TRIS))
if not A.only or A.only == 'crew':
    crew = [bake_ao(build(cfg)) for cfg in CREW]
    for name, tris in (('crew', CREW_TRIS), ('crew-lite', LITE_CREW_TRIS)):
        men = []
        for i, ps in enumerate(crew):
            k = min(1, tris / sum(len(p.f) for p in ps))
            for p in ps: q = simplify(p, min(1, k * (1.5 if p.kind == 'skin' else 1))); q = Part(q.v, q.f, f'man{i}', q.slot, q.w, q.col) if q is p else q; q.kind = f'man{i}'; q.morph = {}; q.ao = getattr(q, 'ao', p.ao); q.n = getattr(q, 'n', p.n); men.append(q)
        export(name, men)
for cid, cfg in FOLK.items():
    if A.only and A.only not in (cid, 'folk'): continue
    ps = bake_ao(build(cfg))
    for sfx, tris, step in (('', FOLK_TRIS, 4), ('-lite', LITE_FOLK_TRIS, 14)):
        qs = lite(ps, tris, step, not sfx)
        for q in qs:   # few draw calls: eyes (they shine), skin, metal, everything else
            q.kind = q.kind if q.kind in ('eye', 'skin') or q.kind == 'metal' and cfg.get('plate') else 'hair' if q.kind == 'hair' and not sfx else 'crew'
            if not cfg.get('keepMorphs'): q.morph = {}
        export(cid + sfx, qs, 'folk')
