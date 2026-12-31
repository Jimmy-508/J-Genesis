import * as THREE from 'three';
import type { FacialHairStyleId } from './types';

/**
 * Cel-shaded beard — procedural SOLID shell geometry.
 *
 * The stroke-field beard (mangaHair) read as cat scratches on the chin in
 * Jimmy's live screenshot (2026-12-31): scattered thin slivers over a faint
 * mass shadow are not a beard shape. This module replaces it with the same
 * solid language as the hair clumps and the ink brows: a thin shell PATCH
 * extracted from the Body mesh's own triangles in the beard region, offset
 * along the surface normals, with a deterministically fringed boundary so
 * the silhouette ends in natural uneven teeth instead of a clean mask edge.
 * Because the patch IS a subset of Body triangles, skinning copies 1:1 from
 * the source vertices and every sculpt morph carries the shell with it.
 *
 * Styles are region recipes in cylindrical face space (sx = arc length from
 * the face centre line, y = height), the same space the skin texture uses:
 *  - mustache 上唇鬍: an ellipse over the upper lip with a philtrum notch
 *  - goatee 下巴鬍: mustache + soul patch + chin mass
 *  - fullBeard 落腮鬍: goatee + the jaw band rising toward the sideburns
 *  - stubble 短鬍渣: full coverage, but a whisper-thin shell with a much
 *    stronger fringe and per-vertex thickness jitter (never stroke lines)
 * Density honestly drives coverage extent (region scales toward its anchor)
 * AND shell thickness; length extends the lower edges. No fake sliders.
 */

export interface ToonBeardSource {
  positions: Float32Array;
  normals: Float32Array;
  skinIndex: Uint16Array | Uint32Array | null;
  skinWeight: Float32Array | null;
  /** Triangle index (null = non-indexed triples). */
  index: Uint32Array | Uint16Array | null;
}

export interface ToonBeardLandmarks {
  mouthY: number;
  chinY: number;
  /** Head centre for the cylindrical projection (x/z). */
  headCenterX: number;
  headCenterZ: number;
  /** Head radius approx (m) — sx = angle × radius, as in the skin engine. */
  radius: number;
}

export interface ToonBeardOptions {
  style: FacialHairStyleId;
  density01: number;
  length01: number;
}

export interface ToonBeardGeometryData {
  positions: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  vertexCount: number;
  triangleCount: number;
  /** Shell offset actually applied (m). */
  thicknessM: number;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

interface Zone {
  ax: number;
  ay: number;
  test: (sx: number, y: number) => boolean;
}

function buildZones(style: FacialHairStyleId, lm: ToonBeardLandmarks, len: number): Zone[] {
  const { mouthY, chinY } = lm;
  const zones: Zone[] = [];
  const superellipse = (cx: number, cy: number, rx: number, ry: number, p: number) =>
    (sx: number, y: number) =>
      Math.pow(Math.abs((sx - cx) / rx), p) + Math.pow(Math.abs((y - cy) / ry), p) <= 1;

  const mustache: Zone = {
    ax: 0,
    ay: mouthY + 0.0088,
    test: (sx, y) => {
      if (!superellipse(0, mouthY + 0.0088, 0.0315, 0.0042 + 0.0013 * len, 2.2)(sx, y)) return false;
      // Philtrum notch: the centre dips up, the wings carry the shape.
      if (Math.abs(sx) < 0.0048 && y < mouthY + 0.0078) return false;
      return true;
    },
  };
  const soul: Zone = {
    ax: 0,
    ay: mouthY - 0.0088,
    test: superellipse(0, mouthY - 0.0088, 0.009, 0.0042, 2),
  };
  const chinTop = mouthY - 0.0052;
  const chinBottom = chinY - 0.01 - 0.014 * len;
  const chin: Zone = {
    ax: 0,
    ay: chinY + 0.012,
    test: superellipse(0, (chinTop + chinBottom) / 2, 0.0305, (chinTop - chinBottom) / 2, 2.5),
  };
  const jaw: Zone = {
    ax: 0,
    ay: chinY + 0.004,
    test: (sx, y) => {
      const ax = Math.abs(sx);
      if (ax > 0.089) return false;
      const topY = mouthY + 0.002 + smoothstep(0.03, 0.082, ax) * 0.03 + 0.003 * len;
      const bottomY = chinY - 0.006 - 0.015 * len + smoothstep(0.02, 0.085, ax) * 0.03;
      return y >= bottomY && y <= topY;
    },
  };

  if (style === 'mustache') zones.push(mustache);
  else if (style === 'goatee') zones.push(mustache, soul, chin);
  else if (style === 'fullBeard' || style === 'stubble') zones.push(mustache, soul, chin, jaw);
  return zones;
}

/** Region membership in cylindrical face space (exported for tests). */
export function beardRegionContains(
  style: FacialHairStyleId,
  lm: ToonBeardLandmarks,
  density01: number,
  length01: number,
  sx: number,
  y: number
): boolean {
  if (style === 'none') return false;
  // Lip guard: never cover the lip parting band itself.
  if (Math.abs(sx) < 0.027 && Math.abs(y - lm.mouthY) < 0.0042) return false;
  if (y < lm.chinY - 0.055) return false;
  const cov = (0.6 + 0.4 * Math.min(1, Math.max(0, density01))) * (style === 'stubble' ? 0.94 : 1);
  for (const z of buildZones(style, lm, length01)) {
    const tx = z.ax + (sx - z.ax) / cov;
    const ty = z.ay + (y - z.ay) / cov;
    if (z.test(tx, ty)) return true;
  }
  return false;
}

const BASE_THICKNESS: Partial<Record<FacialHairStyleId, number>> = {
  mustache: 0.001,
  goatee: 0.0011,
  fullBeard: 0.0012,
  stubble: 0.0004,
};
const FRINGE_K: Partial<Record<FacialHairStyleId, number>> = {
  // The mustache patch is small and its boundary rides on coarse triangles;
  // full fringe there reads as sawteeth around the mouth (QA 2026-12-31),
  // so it gets only a whisper of edge break-up.
  mustache: 0.15,
  goatee: 0.5,
  fullBeard: 0.5,
  stubble: 0.95,
};

export function buildToonBeardGeometry(
  body: ToonBeardSource,
  lm: ToonBeardLandmarks,
  opts: ToonBeardOptions
): ToonBeardGeometryData | null {
  if (opts.style === 'none') return null;
  const pos = body.positions;
  const nor = body.normals;
  const vcount = pos.length / 3;
  if (vcount < 100) return null;
  const density01 = Math.min(1, Math.max(0, opts.density01));
  const thickness =
    (BASE_THICKNESS[opts.style] ?? 0.001) * (0.55 + 0.45 * density01);
  const fringeK = FRINGE_K[opts.style] ?? 0.5;

  // --- working mesh: one midpoint subdivision over a generous superset of
  // the beard area. The Body mesh has only ~3 triangles across the mustache
  // band, so a raw extraction stair-steps the region boundary into sawteeth
  // no fringe setting can hide (QA 2026-12-31). Subdividing first doubles
  // the boundary resolution; positions are edge midpoints (the shell's own
  // normal offset covers the small chord sag), normals/weights averaged.
  let wpos = pos;
  let wnor = nor;
  let wIndex: Uint32Array | Uint16Array | null = body.index ?? null;
  let wSkinIndex = body.skinIndex;
  let wSkinWeight = body.skinWeight;
  {
    const srcTris = body.index ? body.index.length / 3 : vcount / 3;
    const srcVert = (t: number, k: number) => (body.index ? body.index[t * 3 + k] : t * 3 + k);
    const inSuperset = (t: number): boolean => {
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < 3; k++) {
        const i = srcVert(t, k);
        cx += pos[i * 3]; cy += pos[i * 3 + 1]; cz += pos[i * 3 + 2];
      }
      cx /= 3; cy /= 3; cz /= 3;
      if (cy < lm.chinY - 0.085 || cy > lm.mouthY + 0.024) return false;
      const csx = Math.atan2(cx - lm.headCenterX, cz - lm.headCenterZ) * lm.radius;
      return Math.abs(csx) <= 0.105;
    };
    const candTris: number[] = [];
    for (let t = 0; t < srcTris; t++) if (inSuperset(t)) candTris.push(t);
    if (candTris.length > 0) {
      const P: number[] = Array.from(pos);
      const N: number[] = Array.from(nor);
      const SI: number[] = body.skinIndex ? Array.from(body.skinIndex) : [];
      const SW: number[] = body.skinWeight ? Array.from(body.skinWeight) : [];
      const midCache = new Map<string, number>();
      const midpoint = (a: number, b: number): number => {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const hit = midCache.get(key);
        if (hit !== undefined) return hit;
        const idx = P.length / 3;
        P.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2);
        let nx = nor[a * 3] + nor[b * 3], ny = nor[a * 3 + 1] + nor[b * 3 + 1], nz = nor[a * 3 + 2] + nor[b * 3 + 2];
        const nl = Math.hypot(nx, ny, nz) || 1;
        N.push(nx / nl, ny / nl, nz / nl);
        if (body.skinIndex && body.skinWeight) {
          const donor = body.skinWeight[a * 4] >= body.skinWeight[b * 4] ? a : b;
          for (let k = 0; k < 4; k++) SI.push(body.skinIndex[donor * 4 + k]);
          let wsum = 0;
          const ws: number[] = [];
          for (let k = 0; k < 4; k++) {
            const w = (body.skinWeight[a * 4 + k] + body.skinWeight[b * 4 + k]) / 2;
            ws.push(w); wsum += w;
          }
          for (let k = 0; k < 4; k++) SW.push(wsum > 0 ? ws[k] / wsum : k === 0 ? 1 : 0);
        }
        midCache.set(key, idx);
        return idx;
      };
      const outIdx: number[] = [];
      for (const t of candTris) {
        const a = srcVert(t, 0), b = srcVert(t, 1), c = srcVert(t, 2);
        const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
        outIdx.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      }
      wpos = new Float32Array(P);
      wnor = new Float32Array(N);
      wIndex = new Uint32Array(outIdx);
      wSkinIndex = body.skinIndex ? new Uint16Array(SI) : null;
      wSkinWeight = body.skinWeight ? new Float32Array(SW) : null;
    }
  }

  // --- triangle extraction on the working mesh: keep triangles whose
  // centroid is in-region
  const triCount = wIndex ? wIndex.length / 3 : wpos.length / 3;
  const triVert = (t: number, k: number) =>
    wIndex ? wIndex[t * 3 + k] : t * 3 + k;
  const included: number[] = [];
  const used = new Set<number>();
  for (let t = 0; t < triCount; t++) {
    const a = triVert(t, 0), b = triVert(t, 1), c = triVert(t, 2);
    const cx = (wpos[a * 3] + wpos[b * 3] + wpos[c * 3]) / 3;
    const cy = (wpos[a * 3 + 1] + wpos[b * 3 + 1] + wpos[c * 3 + 1]) / 3;
    const cz = (wpos[a * 3 + 2] + wpos[b * 3 + 2] + wpos[c * 3 + 2]) / 3;
    const csx = Math.atan2(cx - lm.headCenterX, cz - lm.headCenterZ) * lm.radius;
    if (!beardRegionContains(opts.style, lm, density01, opts.length01, csx, cy)) continue;
    included.push(a, b, c);
    used.add(a); used.add(b); used.add(c);
  }
  if (included.length === 0) return null;

  // --- boundary verts: edges owned by exactly one included triangle
  const edgeCount = new Map<string, number>();
  for (let i = 0; i < included.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = included[i + k];
      const b = included[i + ((k + 1) % 3)];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
    }
  }
  const boundary = new Set<number>();
  for (let i = 0; i < included.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = included[i + k];
      const b = included[i + ((k + 1) % 3)];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (edgeCount.get(key) === 1) {
        boundary.add(a);
        boundary.add(b);
      }
    }
  }

  // Patch centroid (fringe pulls boundary verts toward it, in-plane).
  const centroid = new THREE.Vector3();
  for (const i of used) centroid.add(new THREE.Vector3(wpos[i * 3], wpos[i * 3 + 1], wpos[i * 3 + 2]));
  centroid.multiplyScalar(1 / used.size);

  // --- emit shell verts: fringe displacement first, then normal offset
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const tmp = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (const i of used) {
    const p = new THREE.Vector3(wpos[i * 3], wpos[i * 3 + 1], wpos[i * 3 + 2]);
    nrm.set(wnor[i * 3], wnor[i * 3 + 1], wnor[i * 3 + 2]);
    if (boundary.has(i)) {
      tmp.subVectors(centroid, p);
      tmp.addScaledVector(nrm, -tmp.dot(nrm)); // keep it in the surface plane
      const dist = tmp.length();
      if (dist > 1e-6) {
        // Calm the fringe near the lip band: the boundary there borders the
        // lip guard, and full-strength teeth read as fangs around the mouth
        // (QA 2026-12-31). The chin/jaw silhouette keeps the full fringe.
        const lipCalm = 0.15 + 0.85 * smoothstep(0.002, 0.02, Math.abs(p.y - lm.mouthY));
        const step = Math.min(hash01(i * 3 + 1) * fringeK * dist * 0.35, 0.0042) * lipCalm;
        p.addScaledVector(tmp.normalize(), step);
      }
    }
    let t = thickness;
    if (opts.style === 'stubble') t *= 0.7 + 0.55 * hash01(i * 7 + 2);
    p.addScaledVector(nrm, t);
    remap.set(i, positions.length / 3);
    positions.push(p.x, p.y, p.z);
    if (wSkinIndex && wSkinWeight) {
      for (let k = 0; k < 4; k++) {
        skinIndex.push(wSkinIndex[i * 4 + k]);
        skinWeight.push(wSkinWeight[i * 4 + k]);
      }
    } else {
      skinIndex.push(0, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
  }
  const indices = new Uint32Array(included.map((i) => remap.get(i)!));

  return {
    positions: new Float32Array(positions),
    indices,
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    thicknessM: thickness,
  };
}
