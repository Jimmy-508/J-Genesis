#!/usr/bin/env python3
"""
J-Genesis P5 expression morph pack (jg-expression-morphs.bin/.json).

SEPARATE pack in the identical sparse format as the official MPFB2 pack
(record = uint16 vertexIndex + int16 dx/dy/dz, 1 unit = 1e-5 m), so the
official 186-entry pack stays byte-identical and the runtime engine
(accumulateMpfbMorphs) applies expression deltas through the same lookup
path, additively on top of the sculpt accumulation.

Contents (49 keys):
  * 34 official CC0-1.0 MPFB2 FACS expression units
    (targets/expression/units/asian/*, pinned commit below). The asian
    variant is packed: REN (JG-M001) is an East-Asian character and the
    expression domain has no ethnicity switch; african/caucasian variants
    are NOT packed (documented in ASSETS.csv).
  * 12 L/R split keys: six symmetric mouth units split by an X-axis
    smoothstep partition of unity (maskL + maskR == 1 at every vertex, so
    _L + _R at weight 1 reconstructs the original unit up to the 0.01 mm
    quantization), per EXPRESSION_EDITOR.md section 2.3.
  * 3 project-original procedural cheek units (jg-cheek-raiser AU6,
    jg-cheek-puff AU34, jg-cheek-suck AU35): MPFB2 ships no FACS cheek
    units, so these are authored here on the CC0 base mesh. The cheek
    region itself is derived from the official cheek volume targets'
    affected vertices (artist-authored anatomy), not hand-guessed.
    License: project original, TBD by owner (see ASSETS.csv).

Usage: python3 scripts/build-expression-morph-pack.py
Requires: numpy. Downloads missing official targets from the pinned
MPFB2 commit (same source as scripts/fetch-and-pack-mpfb2-morphs.mjs).
"""
import gzip
import json
import struct
import sys
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
COMMIT = "33c2ef9af463d4e3c245026dfb5e27902584102c"
RAW_BASE = f"https://raw.githubusercontent.com/makehumancommunity/mpfb2/{COMMIT}/src/mpfb/data/targets/"
TARGETS_ROOT = ROOT / "assets/source/mpfb2/targets"
OBJ_PATH = ROOT / "assets/source/mpfb2/3dobjs/base.obj"
BIN_PATH = ROOT / "public/assets/jg-expression-morphs.bin"
IDX_PATH = ROOT / "public/assets/jg-expression-morphs.json"
Q_PER_DM = 10000.0  # int16 units per decimeter (1 unit = 1e-5 m = 0.01 mm)

# 34 official FACS units (asian variant), file stems == pack keys.
UNITS = [
    # eyes (6)
    "eye-left-closure", "eye-right-closure",
    "eye-left-opened-up", "eye-right-opened-up",
    "eye-left-slit", "eye-right-slit",
    # eyebrows (8)
    "eyebrows-left-down", "eyebrows-right-down",
    "eyebrows-left-up", "eyebrows-right-up",
    "eyebrows-left-inner-up", "eyebrows-right-inner-up",
    "eyebrows-left-extern-up", "eyebrows-right-extern-up",
    # mouth (13)
    "mouth-open", "mouth-corner-puller", "mouth-pursing", "mouth-protusion",
    "mouth-compression", "mouth-depression", "mouth-depression-retraction",
    "mouth-elevation", "mouth-eversion", "mouth-retraction",
    "mouth-upward-retraction", "mouth-parling", "mouth-part-later",
    # nose (6) + neck (1)
    "nose-compression", "nose-depression",
    "nose-left-dilatation", "nose-right-dilatation",
    "nose-left-elevation", "nose-right-elevation",
    "neck-platysma",
]

# Symmetric mouth units split into _L/_R pairs (EXPRESSION_EDITOR.md 2.3).
SPLIT_UNITS = [
    "mouth-corner-puller",
    "mouth-depression",
    "mouth-depression-retraction",
    "mouth-retraction",
    "mouth-part-later",
    "mouth-upward-retraction",
]
SPLIT_FEATHER_DM = 0.05  # +-5 mm smoothstep feather across the midline


def ensure_downloaded(rel_path: str) -> Path:
    local = TARGETS_ROOT / rel_path
    if local.exists() and local.stat().st_size > 20:
        return local
    local.parent.mkdir(parents=True, exist_ok=True)
    url = RAW_BASE + rel_path
    print(f"  downloading {rel_path}")
    with urllib.request.urlopen(url, timeout=60) as res:
        data = res.read()
    local.write_bytes(data)
    return local


def parse_target_gz(path: Path) -> dict:
    """MPFB2 .target.gz -> {vertexIndex: [dx, dy, dz]} in decimeters."""
    txt = gzip.decompress(path.read_bytes()).decode("utf8")
    out = {}
    for line in txt.splitlines():
        t = line.strip()
        if not t or t.startswith("#"):
            continue
        parts = t.split()
        if len(parts) < 4:
            continue
        vi = int(parts[0])
        out[vi] = [float(parts[1]), float(parts[2]), float(parts[3])]
    return out


def load_obj(path):
    verts, faces = [], []
    for line in open(path):
        if line.startswith("v "):
            p = line.split()
            verts.append([float(p[1]), float(p[2]), float(p[3])])
        elif line.startswith("f "):
            idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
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


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def gauss(d, sigma):
    return np.exp(-((d / sigma) ** 2))


def main():
    V, F = load_obj(OBJ_PATH)
    N = vertex_normals(V, F)
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    nV = len(V)
    print(f"base mesh: {nV} verts, {len(F)} faces")

    keys = {}          # key -> dense delta field (nV, 3) in decimeters
    origin = {}        # key -> provenance tag for the index metadata

    # ---- 1. official units ------------------------------------------------
    print(f"ensuring {len(UNITS)} official CC0 expression units (asian variant)...")
    for unit in UNITS:
        path = ensure_downloaded(f"expression/units/asian/{unit}.target.gz")
        sparse = parse_target_gz(path)
        D = np.zeros((nV, 3))
        for vi, d in sparse.items():
            if vi < nV:
                D[vi] = d
        keys[unit] = D
        origin[unit] = "mpfb2-cc0"

    # ---- 2. L/R splits (partition of unity over the midline) --------------
    # Character left is +X on the hm08 base (left eye at +x). maskL is 1 on
    # the left, 0 on the right, smooth across +-SPLIT_FEATHER_DM.
    maskL = smoothstep(-SPLIT_FEATHER_DM, SPLIT_FEATHER_DM, x)
    maskR = 1.0 - maskL
    for unit in SPLIT_UNITS:
        keys[f"{unit}_L"] = keys[unit] * maskL[:, None]
        keys[f"{unit}_R"] = keys[unit] * maskR[:, None]
        origin[f"{unit}_L"] = "mpfb2-cc0-split"
        origin[f"{unit}_R"] = "mpfb2-cc0-split"
    # Verify partition of unity reconstructs the originals (pre-quantization).
    for unit in SPLIT_UNITS:
        rec = keys[f"{unit}_L"] + keys[f"{unit}_R"]
        err = float(np.abs(rec - keys[unit]).max()) * 100.0
        print(f"split {unit}: reconstruction max err {err:.4f} mm")
        if err > 0.01:
            print("VERIFICATION FAILED — split does not reconstruct original")
            return 1

    # ---- 3. procedural cheek units (project original) ----------------------
    # Cheek region from the OFFICIAL cheek volume targets: the union of the
    # l/r cheek-volume-incr affected vertices, weighted by their authored
    # displacement magnitude (normalized). This is the artists' cheek apple.
    cheek_w = np.zeros(nV)
    for side in ("l", "r"):
        sparse = parse_target_gz(TARGETS_ROOT / f"cheek/{side}-cheek-volume-incr.target.gz")
        for vi, d in sparse.items():
            if vi < nV:
                cheek_w[vi] = max(cheek_w[vi], float(np.linalg.norm(d)))
    if cheek_w.max() <= 0:
        print("VERIFICATION FAILED — cheek volume targets empty")
        return 1
    cheek_w /= cheek_w.max()
    cheek_w = np.clip(cheek_w * 1.35, 0.0, 1.0)  # widen the falloff a touch
    # Keep only front-facing cheek surface (normals toward +Z) so the back of
    # the head / inner mouth never gets dragged along.
    cheek_w *= np.clip(N[:, 2] * 1.6, 0.0, 1.0)
    print(f"cheek region: {(cheek_w > 0.05).sum()} verts weighted")

    up = np.array([0.0, 1.0, 0.0])
    # AU6 cheek raiser: tissue lifts toward the lower eyelid — mostly +Y with
    # a normal component so the apple rises instead of sliding inside the skull.
    raiser_dir = N * 0.45 + up * 0.89
    raiser_dir /= np.linalg.norm(raiser_dir, axis=1, keepdims=True)
    keys["jg-cheek-raiser"] = (cheek_w * 0.030)[:, None] * raiser_dir
    # AU34 cheek puff: inflate outward along the surface normal.
    keys["jg-cheek-puff"] = (cheek_w * 0.032)[:, None] * N
    # AU35 cheek suck: hollow INWARD, centred slightly below the apple
    # (buccinator region) via a downward-shifted weight.
    suck_w = cheek_w * smoothstep(7.42, 7.18, y) * smoothstep(6.62, 6.86, y)
    keys["jg-cheek-suck"] = (suck_w * -0.030)[:, None] * N
    for k in ("jg-cheek-raiser", "jg-cheek-puff", "jg-cheek-suck"):
        origin[k] = "jg-original"

    # Symmetrize the procedural fields exactly (mirror-average), same as the
    # jg custom morph pipeline, so L/R balance holds by construction.
    key_of = {}
    for i in range(nV):
        key_of[(round(float(x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4))] = i
    mir = np.arange(nV)
    for i in range(nV):
        j = key_of.get((round(float(-x[i]), 4), round(float(y[i]), 4), round(float(z[i]), 4)))
        if j is not None:
            mir[i] = j
    flip = np.array([-1.0, 1.0, 1.0])
    for k in ("jg-cheek-raiser", "jg-cheek-puff", "jg-cheek-suck"):
        keys[k] = 0.5 * (keys[k] + keys[k][mir] * flip)

    # ---- verification: displacement vs local vertex spacing -----------------
    E = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    elen = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1)
    incident = [[] for _ in range(nV)]
    for (a, b), L in zip(E, elen):
        incident[a].append(L)
        incident[b].append(L)
    local_spacing = np.array([np.median(v) if v else 0.0 for v in incident])

    ok = True
    report = {}
    for name, D in keys.items():
        mag = np.linalg.norm(D, axis=1)
        aff = mag > 0.0005
        spacing = float(np.median(local_spacing[aff])) if aff.any() else 0.0
        report[name] = {
            "affected": int(aff.sum()),
            "maxDeltaMm": round(float(mag.max()) * 100.0, 2),
            "localSpacingMm": round(spacing * 100.0, 1),
        }
        flag = ""
        if mag.max() > 0.6 * spacing:
            flag = "  !! max delta > 60% of local spacing (official authored data — noted, not blocking)"
        print(f"{name}: affected={aff.sum()} max={mag.max()*100:.2f}mm spacing~{spacing*100:.1f}mm{flag}")
    # Procedural keys must respect the spacing budget strictly.
    for k in ("jg-cheek-raiser", "jg-cheek-puff", "jg-cheek-suck"):
        mag = np.linalg.norm(keys[k], axis=1)
        aff = mag > 0.0005
        if aff.any() and float(mag.max()) > 0.5 * float(np.median(local_spacing[aff])):
            print(f"VERIFICATION FAILED — {k} exceeds 50% of local vertex spacing")
            ok = False
    if not ok:
        return 1

    # ---- quantize + write the separate pack ----------------------------------
    bin_bytes = bytearray()
    morphs = {}
    for name in sorted(keys.keys()):
        D = keys[name]
        q = np.round(D * Q_PER_DM).astype(np.int64)
        mag = np.abs(q).max(axis=1)
        rows = []
        for vi in np.where(mag >= 1)[0]:
            dx, dy, dz = (int(np.clip(q[vi, k], -32768, 32767)) for k in range(3))
            rows.append(struct.pack("<Hhhh", int(vi), dx, dy, dz))
        offset = len(bin_bytes)
        bin_bytes += b"".join(rows)
        morphs[name] = {"byteOffset": offset, "count": len(rows)}

    index = {
        "version": 1,
        "sourceCommit": COMMIT,
        "license": "CC0-1.0 (official MPFB2 units) + project-original jg-* cheek units (license TBD by owner)",
        "scaleMetersPerUnit": 1e-5,
        "morphCount": len(morphs),
        "sourceFileCount": len(UNITS),
        "variant": "asian",
        "morphs": morphs,
        "expressionPack": {
            "origin": origin,
            "splitUnits": SPLIT_UNITS,
            "splitFeatherDm": SPLIT_FEATHER_DM,
            "generator": "scripts/build-expression-morph-pack.py",
            "report": report,
        },
    }
    BIN_PATH.write_bytes(bytes(bin_bytes))
    IDX_PATH.write_text(json.dumps(index, indent=1, ensure_ascii=False) + "\n")
    print(f"expression pack written: {len(morphs)} morphs, bin {len(bin_bytes)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
