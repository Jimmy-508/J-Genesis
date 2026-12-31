#!/usr/bin/env python3
"""
J-Genesis original anatomical definition morphs (jg-*).

Five procedurally-authored morph targets in the SAME sparse format as the
official MPFB2 pack (jg-mpfb2-morphs.bin/.json), so the runtime engine
(accumulateMpfbMorphs) applies them through the identical lookup path:

  record = uint16 vertexIndex + int16 dx + int16 dy + int16 dz   (8 bytes)
  delta_meters = int16 * scaleMetersPerUnit (1e-5 m)

Authored on the CC0 MPFB2 base mesh (assets/source/mpfb2/3dobjs/base.obj,
decimeters, Y-up, +Z front) with anatomical masks + smooth falloffs.
Displacements are defined as functions of |x| (mirrored directions), so the
fields are left/right symmetric by construction; the script verifies this
against a mirror map and fails loudly if symmetry or spacing checks break.

Keys (weight +1 = full definition; negative weight inverts, like eyebrow-fwd):
  jg-jaw-angle-sharp  gonion corner emphasis (Mexican-hat around the jaw angle)
  jg-brow-ridge       brow ridge ledge profile (peak + supra/sub grooves)
  jg-jawline-define   submandibular tuck below the jawline curve
  jg-abs-define       linea alba + tendinous intersections + semilunaris grooves
  jg-pec-define       sternum groove + lower pec edge groove + belly lift

Re-running is idempotent: the pack tail belonging to jg-* entries is truncated
and re-appended; official entries are never touched.

Usage: python3 scripts/build-jg-custom-morphs.py
Requires: numpy.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OBJ_PATH = ROOT / "assets/source/mpfb2/3dobjs/base.obj"
BIN_PATH = ROOT / "public/assets/jg-mpfb2-morphs.bin"
IDX_PATH = ROOT / "public/assets/jg-mpfb2-morphs.json"
Q_PER_DM = 10000.0  # int16 units per decimeter (1 unit = 1e-5 m = 0.01 mm)


def load_obj(path):
    verts, faces = [], []
    for line in open(path):
        if line.startswith("v "):
            p = line.split()
            verts.append([float(p[1]), float(p[2]), float(p[3])])
        elif line.startswith("f "):
            idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            # base.obj faces are quads: fan-triangulate (a,b,c)+(a,c,d) — taking
            # only the first 3 indices would corrupt normals and break symmetry.
            for k in range(1, len(idx) - 1):
                faces.append([idx[0], idx[k], idx[k + 1]])
    return np.array(verts, dtype=np.float64), np.array(faces, dtype=np.int64)


def vertex_normals(V, F):
    N = np.zeros_like(V)
    tri = V[F]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    n = np.linalg.norm(N, axis=1, keepdims=True)
    n[n == 0] = 1.0
    return N / n


def gauss(d, sigma):
    return np.exp(-((d / sigma) ** 2))


def valley_profile(d, width, depth, rim):
    """Groove cross-section with real relief: a smooth cos^2 valley whose
    floor sits `depth` below the surface, flanked by raised lips (`rim`)
    just outside the valley walls. The old abs/pec keys used narrow
    gaussian notches (sigma ~5mm, ~2mm deep) on a tessellation whose
    groove-band vertex spacing is 7-13mm — most groove vertices sampled
    near-zero displacement, the cross-section stayed smooth, and the
    inverted-hull interior lines (which only cross the surface at real
    folds) measured 0px wide. A valley ~20mm wide and ~3.5mm deep puts
    whole vertex rows on its slopes, so the tessellated cross-section
    genuinely folds (slope angles ~20 deg) and the crease system bites.
    """
    ad = np.abs(d)
    half = width / 2.0
    core = np.where(ad < half, -depth * np.cos(np.pi * d / width) ** 2, 0.0)
    lip = rim * gauss(ad - (half + 0.02), 0.045)
    return core + lip


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def main():
    V, F = load_obj(OBJ_PATH)
    N = vertex_normals(V, F)
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    ax = np.abs(x)
    nV = len(V)
    print(f"base mesh: {nV} verts, {len(F)} faces")

    # ---- landmarks (decimeters) -------------------------------------------------
    chin_sel = (ax < 0.12) & (z > 1.15) & (y > 6.3) & (y < 6.95)
    chin_i = np.argmin(np.where(chin_sel, y, 99.0))
    CHIN = V[chin_i]
    GONION = np.array([0.83, 7.03, 0.40])  # posterolateral mandible corner (per side)
    print(f"chin landmark: {CHIN.round(3)}  gonion: ±{GONION}")

    keys = {}

    # ---- 1. jg-jaw-angle-sharp ---------------------------------------------------
    # Mexican-hat around each gonion: bump AT the corner along the surface normal,
    # shallow moat around it -> a corner point with an edge, not a round bulge.
    D = np.zeros((nV, 3))
    for s in (1.0, -1.0):
        G = GONION * np.array([s, 1.0, 1.0])
        d = np.linalg.norm(V - G, axis=1)
        amp = 0.017 * gauss(d, 0.13) - 0.0075 * gauss(d - 0.30, 0.12)
        D += amp[:, None] * N
    keys["jg-jaw-angle-sharp"] = D

    # ---- 2. jg-brow-ridge ---------------------------------------------------------
    # Peaked profile across the brow band: ridge line pushes forward, shallow
    # grooves above (ledge shadow) and below (deepens the socket top).
    ridge = (
        0.018 * gauss(y - 7.465, 0.055)
        - 0.008 * gauss(y - 7.60, 0.070)
        - 0.006 * gauss(y - 7.335, 0.050)
    )
    brow_w = (
        smoothstep(0.80, 0.58, ax)
        * smoothstep(7.24, 7.34, y)
        * smoothstep(7.70, 7.62, y)
        * smoothstep(1.05, 1.30, z)
        * np.clip(N[:, 2], 0.0, 1.0)
    )
    keys["jg-brow-ridge"] = (ridge * brow_w)[:, None] * N

    # ---- 3. jg-jawline-define ------------------------------------------------------
    # Tuck the tissue just BELOW the jawline curve (chin -> mid-jaw -> gonion)
    # inward along -N; a whisper of +N on the line itself keeps the edge crisp.
    def bezier(p0, p1, p2, t):
        return ((1 - t) ** 2)[:, None] * p0 + (2 * (1 - t) * t)[:, None] * p1 + (t**2)[:, None] * p2

    ts = np.linspace(0, 1, 25)
    D = np.zeros((nV, 3))
    for s in (1.0, -1.0):
        mid = np.array([0.80 * s, 6.80, 0.92])
        gon = GONION * np.array([s, 1.0, 1.0])
        curve = bezier(CHIN, mid, gon, ts)
        # nearest curve sample per vertex
        d2 = ((V[:, None, :] - curve[None, :, :]) ** 2).sum(-1)
        j = np.argmin(d2, axis=1)
        dist = np.sqrt(d2[np.arange(nV), j])
        below = curve[j][:, 1] - y  # >0 when the vertex sits below the jawline
        tuck = np.exp(-(((below - 0.10) / 0.13) ** 2)) * smoothstep(0.55, 0.30, dist)
        tuck *= smoothstep(6.02, 6.18, y) * smoothstep(1.55, 1.30, z)
        edge = 0.004 * gauss(dist, 0.045) * smoothstep(0.10, 0.03, np.abs(below))
        cand = (-0.016 * tuck + edge)[:, None] * N
        # max-combine the two sides (they overlap near the chin): keep the stronger
        take = np.linalg.norm(cand, axis=1) > np.linalg.norm(D, axis=1)
        D[take] = cand[take]
    keys["jg-jawline-define"] = D

    # ---- 4. jg-abs-define -----------------------------------------------------------
    # Rectus grooves as REAL valleys (see valley_profile): the groove centres
    # sit on actual vertex rows/columns of the base tessellation (rows at
    # y ~= 3.93/4.28/4.62, centre column x = 0, semilunar columns |x| ~= 0.56),
    # so a ~0.20 dm wide, ~3.5mm deep valley folds the surface for the
    # interior-line system instead of merely shading it. Displacements are
    # clamped so crossings (alba x tendinous) never over-dig.
    ywin = smoothstep(3.50, 3.66, y) * smoothstep(5.02, 4.88, y)
    front_w = np.clip(N[:, 2], 0.0, 1.0) * smoothstep(0.80, 1.05, z) * smoothstep(0.70, 0.58, ax)
    disp = np.zeros(nV)
    disp += valley_profile(x, 0.20, 0.034, 0.016)  # linea alba
    for gy in (4.62, 4.28, 3.94):  # tendinous intersections
        disp += valley_profile(y - gy, 0.21, 0.036, 0.017) * smoothstep(0.58, 0.46, ax)
    disp += valley_profile(ax - 0.55, 0.20, 0.028, 0.013)  # semilunar lines
    disp += 0.011 * smoothstep(0.58, 0.40, ax)  # rectus bellies between grooves
    disp = np.clip(disp, -0.042, 0.034)
    keys["jg-abs-define"] = (disp * ywin * front_w)[:, None] * N

    # ---- 5. jg-pec-define -------------------------------------------------------------
    # Same valley treatment: sternum groove on the x=0 column and the lower
    # pec edge as a curved valley with raised lips, over a lifted pec plate.
    ywin = smoothstep(4.80, 4.95, y) * smoothstep(5.80, 5.66, y)
    front_w = np.clip(N[:, 2], 0.0, 1.0) * smoothstep(0.75, 1.00, z) * smoothstep(1.35, 1.15, ax)
    sternum = valley_profile(x, 0.20, 0.030, 0.014) * smoothstep(4.92, 5.05, y) * smoothstep(5.70, 5.58, y)
    edge_y = 5.02 + 0.35 * np.clip((ax - 0.15) / 0.95, 0.0, 1.0) ** 2
    lower = valley_profile(y - edge_y, 0.22, 0.032, 0.015) * smoothstep(0.06, 0.16, ax) * smoothstep(1.22, 1.05, ax)
    belly = (
        0.013
        * smoothstep(0.18, 0.30, ax)
        * smoothstep(1.08, 0.92, ax)
        * smoothstep(5.02, 5.16, y)
        * smoothstep(5.68, 5.54, y)
    )
    disp = np.clip(belly + sternum + lower, -0.040, 0.032)
    keys["jg-pec-define"] = (disp * ywin * front_w)[:, None] * N

    # ---- symmetrization ---------------------------------------------------------------
    # Mirror-average every field: fields defined from |x| are already symmetric, but
    # the jawline max-combine picks per-vertex winners from discretised curves, which
    # can break symmetry at the chin overlap. Averaging each field with its mirror
    # makes symmetry exact by construction (and is a no-op where it already holds).
    key_of = {}
    for i in range(nV):
        key_of[(round(float(x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4))] = i
    mir = np.arange(nV)
    for i in range(nV):
        j = key_of.get((round(float(-x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4)))
        if j is not None:
            mir[i] = j
    flip = np.array([-1.0, 1.0, 1.0])
    for name in keys:
        keys[name] = 0.5 * (keys[name] + keys[name][mir] * flip)

    # ---- verification ---------------------------------------------------------------
    pos_dev = 0.0
    for i in range(nV):
        j = key_of.get((round(float(-x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4)))
        if j is not None:
            pos_dev = max(pos_dev, float(np.linalg.norm(V[j] - np.array([-x[i], y[i], z[i]]))))
    print(f"base position mirror deviation: {pos_dev*100:.4f} mm")
    # per-vertex local spacing = median length of incident edges
    E = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    elen = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1)
    incident = [[] for _ in range(nV)]
    for (a, b), L in zip(E, elen):
        incident[a].append(L)
        incident[b].append(L)
    local_spacing = np.array([np.median(v) if v else 0.0 for v in incident])

    report = {}
    ok = True
    for name, D in keys.items():
        mag = np.linalg.norm(D, axis=1)
        aff = mag > 0.0005
        # symmetry: compare vertex i (x>0) with its mirror
        asym = 0.0
        for i in np.where(aff & (x > 0.01))[0]:
            j = key_of.get((round(float(-x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4)))
            if j is None:
                continue
            dm = D[i] - D[j] * np.array([-1.0, 1.0, 1.0])
            asym = max(asym, float(np.linalg.norm(dm)))
        spacing = float(np.median(local_spacing[aff])) if aff.any() else 0.0
        bbox = (V[aff].min(0).round(2).tolist(), V[aff].max(0).round(2).tolist())
        report[name] = {
            "affected": int(aff.sum()),
            "maxDeltaMm": round(float(mag.max()) * 100.0, 2),
            "maxAsymMm": round(asym * 100.0, 3),
            "localSpacingMm": round(spacing * 100.0, 1),
            "bboxDm": bbox,
        }
        print(f"{name}: affected={aff.sum()} max={mag.max()*100:.2f}mm asym<={asym*100:.3f}mm localSpacing~{spacing*100:.1f}mm bbox={bbox}")
        if mag.max() > 0.5 * spacing:
            print(f"  !! max delta exceeds 50% of local vertex spacing — self-intersection risk")
            ok = False
        if asym > 0.002:
            print(f"  !! asymmetry above 0.2mm")
            ok = False
    if not ok:
        print("VERIFICATION FAILED — pack not modified")
        return 1

    # ---- quantize + append ------------------------------------------------------------
    idx = json.loads(IDX_PATH.read_text())
    bin_bytes = bytearray(BIN_PATH.read_bytes())
    official_end = 0
    for nm, e in idx["morphs"].items():
        if not nm.startswith("jg-"):
            official_end = max(official_end, e["byteOffset"] + e["count"] * 8)
    del bin_bytes[official_end:]
    idx["morphs"] = {k: v for k, v in idx["morphs"].items() if not k.startswith("jg-")}

    for name, D in keys.items():
        q = np.round(D * Q_PER_DM).astype(np.int64)
        mag = np.abs(q).max(axis=1)
        rows = []
        for vi in np.where(mag >= 1)[0]:
            dx, dy, dz = (int(np.clip(q[vi, k], -32768, 32767)) for k in range(3))
            rows.append(struct.pack("<Hhhh", int(vi), dx, dy, dz))
        offset = len(bin_bytes)
        bin_bytes += b"".join(rows)
        idx["morphs"][name] = {"byteOffset": offset, "count": len(rows)}
        print(f"{name}: {len(rows)} sparse records @ {offset}")

    idx["morphCount"] = len(idx["morphs"])
    idx["customMorphs"] = {
        "origin": "J-Genesis original — procedurally authored on the CC0 base mesh (not MPFB2 data); license to be decided by the project owner",
        "generator": "scripts/build-jg-custom-morphs.py",
        "names": list(keys.keys()),
    }
    BIN_PATH.write_bytes(bytes(bin_bytes))
    IDX_PATH.write_text(json.dumps(idx, indent=1, ensure_ascii=False) + "\n")
    print(f"pack updated: {idx['morphCount']} morphs, bin {len(bin_bytes)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
