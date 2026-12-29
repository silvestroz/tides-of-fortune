"""Export kit ship: builds one class with V2's ship kit (tools/blender/shipkit in the tides-of-fortune-v2 repository)
and writes it as the game loads it, public/data/ships/<class>.bin (gzip: a 4-byte header length, a JSON header, the
arrays). Same design, same file.

    <python with bpy and numpy> tools/export-kit-ship.py <v2 repository> brig
"""
import copy
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import bpy  # noqa: F401  (loaded first: Blender's own modules come with it)
import numpy as np

v2, name = Path(sys.argv[1]).resolve(), sys.argv[2]
sys.path.insert(0, str(v2 / "tools" / "blender"))
from shipkit import build, paint, palette, rig, stern                          # noqa: E402
from shipkit.designs import DESIGNS                                  # noqa: E402
from shipkit.lines import Lines                                     # noqa: E402

# The grain of her two paintable looks is set apart, to find their vertices again.
TAGS = {"SIDES": 0.4519, "UPPER": 0.4541}
design = copy.deepcopy(DESIGNS[name])
dress = palette.dress


def tagged(colours):
    dress(colours)
    for key, grain in TAGS.items():
        for look in (getattr(palette, key), getattr(palette, key + "_PART", None)):
            if look is not None:
                look.surface[3] = grain


palette.dress = tagged
# The game fires as many balls a side as she has gunports: V1's count, spread over the span of the design's guns.
PER_SIDE = {"sloop": [4], "schooner": [5], "brig": [7], "merchantman": [4], "frigate": [14], "galleon": [18]}       # of the six classes
if name in PER_SIDE:         # a design made for this game states its own gunports
    row = design["guns"]
    row["z"] = np.linspace(min(row["z"]), max(row["z"]), PER_SIDE[name][0]).round(2).tolist()
# The ensign flies from a staff on her taffrail: made fast inside it on her middle line, leaning aft over it.
LEAN = 0.24
lines = Lines(design)
carved = dict(part for part in design["stern"] if part[0] == "taffrail").get("taffrail", {})
base = float(lines.top(lines.z_aft)) - 0.02                         # as Stern.taffrail has them
crown = 0.09 + carved.get("rise", 0.62)
face = float(lines.stern(base)) + stern.ROUND
inside = lambda up: face - 0.38 + 0.18 * crown + LEAN * (up - crown)      # noqa: E731  (the taffrail itself leans 0.18)
# Her aftermost boom would sweep through the flag: a three-master's ends short of the staff, a smaller vessel's, which is
# half her looks, goes no farther past it than what swings clear of the flag close-hauled, and passes under it.
under, last = 0.0, design["masts"][-1]
if last.get("gaff"):
    boom = last["gaff"]
    reach = math.cos(boom["boom_up"]) * boom["boom_length"]
    jaws = last["z"] + boom["boom"] * last["rake"] + 0.3
    end = boom["boom"] + math.sin(boom["boom_up"]) * boom["boom_length"]
    staff = inside(end - base) - jaws
    room = staff + (-0.3 if len(design["masts"]) > 2 else min(1.5, 0.15 * staff))
    if reach > room:
        print("%s: boom %.1f m, cut to %.1f; gaff's end %.1f m abaft the mast" % (name, reach, room, math.cos(boom["peak_up"]) * boom["gaff_length"]))
        boom["boom_length"] *= room / reach
    if min(reach, room) > staff - 0.2:
        under = end + 0.3
ship = build.build(design)
lines, hull = ship.lines, ship.hull
blocks, at = [], 0


def put(array, kind):
    global at
    a = np.ascontiguousarray(array, dtype=kind)
    data = a.tobytes()
    data += b"\0" * (-len(data) % 4)
    blocks.append(data)
    at += len(data)
    return [at - len(data), a.size, a.dtype.name]


def breaks(b):
    """The kit's "goes with piece n of the rig" as the game's sail damage thresholds (10 + damage); 2 = never."""
    out = np.where(b < 1.5, b, 2.0)
    for piece, value in ((1, 10.8), (2, 10.9), (3, 10.97)):
        out = np.where(np.abs(b - (2.0 + piece) - 0.25) < 0.3, value, out)
    return out


def quantise(v):
    lo, hi = v.min(0), v.max(0)
    step = np.maximum(hi - lo, 1e-6) / 65535.0
    return {"data": put(np.round((v - lo) / step), np.uint16), "min": lo.tolist(), "step": step.tolist()}


def mesh(level):
    surface = level["surface"]
    tag = np.where(np.abs(surface[:, 3] - TAGS["SIDES"]) < 1e-4, 1, np.where(np.abs(surface[:, 3] - TAGS["UPPER"]) < 1e-4, 2, 0))
    small = len(level["position"]) < 65536
    return {"n": len(level["position"]),
            "position": quantise(level["position"]),
            "normal": put(np.round(level["normal"] * 127), np.int8),
            "uv": put(level["uv"], np.float32),
            "color": put(level["colour"], np.float16),
            "surf": put(surface, np.float16),
            "tag": put(tag, np.uint8),
            "breaks": put(sheltered(breaks(level["breaks"]), level["position"]), np.float32),
            "pivot": put(level["pivot"], np.float16),
            "index": put(level["faces"], np.uint16 if small else np.uint32)}


def sails(store):
    a = ship.sails.arrays(store)
    keys = {"position": "position", "normal": "normal", "uv": "uv", "color": "color", "sail": "aSail", "billow": "aDir",
            "anchor": "aAnchor", "along": "aTu", "down": "aTv", "pivot": "aPiv"}
    out = {js: put(a[k], np.float16) for k, js in keys.items()}
    out["aBreak"] = put(breaks(a["breaks"]), np.float32)
    out["index"] = put(a["index"], np.uint16)
    return out


# Where things are on her, for the game.
half = lambda z, y: float(lines.half(lines.s_at(z, y), y))           # noqa: E731
# Inside her: her half-breadth less the thickness of a plank, by z and by height over her waterline, and her cap rail.
# Her deck is low enough for the crest of a wave: the sea is not drawn in there (src/world/ocean/dryHulls.js).
COLUMNS, ROWS, LOW, STEP = 64, 9, -1.0, 0.5
dry = np.zeros((ROWS, COLUMNS, 2))
for i, z in enumerate(np.linspace(lines.z_bow, lines.z_aft, COLUMNS)):
    for j in range(ROWS):
        y = min(LOW + STEP * j, float(lines.top(z)))
        dry[j, i] = (max(0.0, half(z, y) - 0.05) if lines.stem(y) + 0.1 < z < lines.stern(y) - 0.15 else 0.0), float(lines.top(z))


def within(p):
    """Whether these points are inside her (deck, gear, bulwarks from within), after the same table."""
    u = np.clip((p[:, 2] - lines.z_bow) / (lines.z_aft - lines.z_bow), 0, 1) * (COLUMNS - 1)
    v = np.clip((p[:, 1] - LOW) / STEP, 0, ROWS - 1)
    i, j = np.minimum(u.astype(int), COLUMNS - 2), np.minimum(v.astype(int), ROWS - 2)
    a, b = (u - i)[:, None], (v - j)[:, None]
    side, rail = ((dry[j, i] * (1 - a) + dry[j, i + 1] * a) * (1 - b) + (dry[j + 1, i] * (1 - a) + dry[j + 1, i + 1] * a) * b).T
    return (np.abs(p[:, 0]) < side - 0.03) & (p[:, 1] < rail + 0.05) & (p[:, 1] > -0.5)


def sheltered(b, p):
    """2.1: never breaks, and no sea touches it, whatever the wave outside (src/ships/art/materials.js)."""
    return np.where((b == 2.0) & within(p), 2.1, b)


ports = [[half(z, y), float(y), float(z)] for z, y in hull.ports]
near = ship.levels["n"]
glow = near["position"][near["surface"][:, 2] > 1.4]
lamps = []
for p in glow:
    for lamp in lamps:
        if np.linalg.norm(p - lamp[0] / lamp[1]) < 1.0:
            lamp[0] += p
            lamp[1] += 1
            break
    else:
        lamps.append([p.copy(), 1])
lamps = [(lamp[0] / lamp[1]).tolist() for lamp in lamps]
AFT = design["length"] / 3          # stern lanterns stand farther aft than this
masts = design["masts"]
head = lambda m, y: [0.0, float(y), float(m["z"] + y * m["rake"])]   # noqa: E731
b = design["bowsprit"]
sprit = np.array([0.0, math.sin(b["steeve"]), -math.cos(b["steeve"])])
sprit_end = np.array([0.0, *b["heel"]]) + sprit * b["out"]
# From `clear` up nothing of the taffrail nor of its lantern is in the way of the flag, which is as large as her length asks for.
clear = max([base + crown + 0.35, under] + [lamp[1] + 0.75 for lamp in lamps if abs(lamp[0]) < 0.6 and lamp[2] > AFT])
tall = clear + 0.62 * (2.2 + 0.15 * design["length"]) + 0.12
ensign = [[0.0, base - 0.55, inside(-0.55)], [0.0, tall, inside(tall - base)], clear]
waterline = []
for i in range(65):
    s = min(0.999, max(0.001, i / 64))
    waterline.append([float(v) for y in (0.03, 0.28) for v in (lines.half(s, y), lines.z(s, y))])
crew = []
for work, *places in design["crew"]:
    if places and isinstance(places[-1], dict):
        places = places[:-1]
    if work == "haulers":
        mast, _, hands = places
        crew += [["haul", x, z, math.atan2(-x, masts[mast]["z"] - z)] for x, z, _ in hands]
    elif work not in ("in_the_top", "climbing"):
        x, z, turn = places
        crew.append([work, x, z, turn])
spots = [["idle" if work == "tiller" else work, x, float(lines.upper_deck(z)), z, turn] for work, x, z, turn in crew]
picture = paint.skin(hull, ship.marks)

header = {
    "type": name, "length": design["length"], "beam": design["beam"], "draft": design["draught"],
    "skinRange": [float(v) for v in hull.skin_range()], "clearDeck": [float(v) for v in ship.clear_deck()],
    "deckHeight": float(lines.deck(0.0)),
    "paint": {"hull": [float(v) for v in palette.SIDES.colour], "trim": [float(v) for v in palette.UPPER.colour]},
    "pivots": [[float(v) for v in p] for p in ship.pivots],
    "ports": ports, "lamps": lamps, "spots": spots,
    "tops": [head(m, m["top"]) for m in masts],
    "trucks": [head(m, m["truck"]) for m in masts],
    "aft": AFT,
    "pennantGone": [2.0 if rig.Mast(ship, i).stages < 2 else (0.8 if i == 0 else 0.9) for i in range(len(masts))],
    "bowsprit": (sprit_end + sprit * b["jibboom"]).tolist(),
    "jack": (sprit_end + np.array([0.0, 2.85, 0.02])).tolist() if b["ropes"].get("jack", 1) else None,       # some have no staff there
    "ensign": ensign,
    "waterline": waterline,
    "near": mesh(ship.levels["n"]), "far": mesh(ship.levels["f"]), "distant": mesh(ship.levels["d"]),
    "sails": sails("near"),
    "skin": {"width": picture.shape[1], "height": picture.shape[0], "data": put(picture, np.uint8)},
}
# (last in the file)
header["inside"] = {"z": [lines.z_bow, lines.z_aft], "data": put(dry, np.float16)}
text = json.dumps(header).encode()
text += b" " * (-len(text) % 4)
out = Path(__file__).resolve().parents[1] / "public" / "data" / "ships" / (name + ".bin")
out.write_bytes(gzip.compress(struct.pack("<I", len(text)) + text + b"".join(blocks), 9, mtime=0))
print("%s: %d and %d triangles, %.0f kB" % (name, len(ship.levels["n"]["faces"]), len(ship.levels["f"]["faces"]), out.stat().st_size / 1024))
