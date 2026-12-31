import * as THREE from 'three';
import type { EyebrowStyleId } from './types';

/**
 * Cel-shaded eyebrows — procedural SOLID ink geometry.
 *
 * The old brow was a per-pixel Gaussian band painted into the face texture:
 * zero volume, a sine-wave "grain" that read as stripes, and — worse — it was
 * anchored to rest-pose landmarks, so the browHeight / browAngle /
 * browProtrusion sculpt morphs moved the brow-ridge skin while the painted
 * brow stayed behind (diagnosed 2026-12-31). Jimmy's ruling: brows join the
 * same visual language as the ink lashes and the solid hair clumps.
 *
 * This builder derives each brow's spine from the CURRENT (post-sculpt) Body
 * surface — per x-column it takes the surface-most vertex of the brow band —
 * so every brow morph carries the ink brow with it. Along the spine it sweeps
 * a closed lens-shaped cross-section (embedded back, raised crest): a tapered
 * solid, thick through the front third, pointed at the tail. Skinning is
 * copied from each column's anchor vertex, exactly like the toon lashes, so
 * the brow tracks head motion and sculpt edits.
 *
 * The four styles are recipes over the same sweep (width / arch lift / tail
 * rise / straightening). Density honestly drives the shape: it scales the
 * cross-section width here and the material opacity in the rig — at zero the
 * rig hides the mesh entirely.
 */

export interface ToonBrowSource {
  positions: Float32Array;
  normals: Float32Array;
  skinIndex: Uint16Array | Uint32Array | null;
  skinWeight: Float32Array | null;
}

export interface ToonBrowOptions {
  style: EyebrowStyleId;
  /** 0..1 — scales cross-section width (rig also maps it to opacity). */
  density01: number;
  /** Eye centre height (rest landmarks are fine — used only as a band gate). */
  eyeY: number;
  /** Head centre z (band gate: only front-surface vertices qualify). */
  headCenterZ: number;
}

export interface ToonBrowGeometryData {
  positions: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Spine points per brow (columns), for tests/QA. */
  columnsPerBrow: number;
  /** Max cross-section half-height actually emitted (m), for tests/QA. */
  maxHalfHeightM: number;
}

interface BrowRecipe {
  /** Peak half-height of the lens section (m) at density 1. */
  maxHalfH: number;
  /** Extra arch lift at mid-brow (m, + raises). */
  archLift: number;
  /** Progressive lift toward the tail (m at t=1). */
  tailRise: number;
  /** 0..1 — blend the spine toward the straight head→tail line. */
  straighten: number;
}

export const BROW_RECIPES: Record<EyebrowStyleId, BrowRecipe> = {
  natural: { maxHalfH: 0.0026, archLift: 0, tailRise: 0, straighten: 0 },
  thick: { maxHalfH: 0.0039, archLift: -0.0006, tailRise: 0, straighten: 0.15 },
  thin: { maxHalfH: 0.0015, archLift: 0.0012, tailRise: 0.0006, straighten: 0 },
  sword: { maxHalfH: 0.0029, archLift: -0.0004, tailRise: 0.0042, straighten: 0.55 },
};

const COLUMNS = 16;
/** Brow band along |x| (m): inner head → outer tail. */
const BROW_X0 = 0.0105;
const BROW_X1 = 0.061;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Cross-section half-height profile along the brow: blunt head (~55%),
 * fullest around 40%, tapering to a point at the tail.
 */
export function browWidthProfile(t: number): number {
  const grow = 0.55 + 0.45 * smoothstep(0, 0.38, t);
  const tail = 1 - smoothstep(0.68, 1, t);
  return grow * tail;
}

export function buildToonBrowGeometry(
  body: ToonBrowSource,
  opts: ToonBrowOptions
): ToonBrowGeometryData | null {
  const pos = body.positions;
  const nor = body.normals;
  const count = pos.length / 3;
  if (count < 100) return null;
  const recipe = BROW_RECIPES[opts.style];
  const densityWidth = 0.45 + 0.55 * Math.min(1, Math.max(0, opts.density01));

  const positions: number[] = [];
  const indices: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  let maxHalfHeightM = 0;
  let columnsPerBrow = 0;

  const pushVert = (p: THREE.Vector3, srcIdx: number): number => {
    positions.push(p.x, p.y, p.z);
    if (body.skinIndex && body.skinWeight) {
      for (let k = 0; k < 4; k++) {
        skinIndex.push(body.skinIndex[srcIdx * 4 + k]);
        skinWeight.push(body.skinWeight[srcIdx * 4 + k]);
      }
    } else {
      skinIndex.push(0, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    return positions.length / 3 - 1;
  };

  for (const side of [1, -1]) {
    // --- spine: per |x| column, take the CENTROID of the surface-most vertex
    // cluster of the brow band. A single argmax vertex jumps between mesh
    // rows column-to-column and shreds the sweep into zigzag shards; the
    // front-cluster centroid traces the smooth brow ridge instead.
    const rawSpine: (THREE.Vector3 | null)[] = [];
    const rawN: (THREE.Vector3 | null)[] = [];
    const rawSrc: number[] = [];
    for (let col = 0; col < COLUMNS; col++) {
      const t = col / (COLUMNS - 1);
      const targetX = side * (BROW_X0 + (BROW_X1 - BROW_X0) * t);
      let cand: number[] = [];
      for (const xTol of [0.0042, 0.0075]) {
        cand = [];
        for (let i = 0; i < count; i++) {
          const x = pos[i * 3];
          if (Math.sign(x) !== side || Math.abs(x) < 0.006) continue;
          if (Math.abs(x - targetX) > xTol) continue;
          const y = pos[i * 3 + 1];
          if (y < opts.eyeY + 0.003 || y > opts.eyeY + 0.054) continue;
          const z = pos[i * 3 + 2];
          if (z < opts.headCenterZ + 0.04) continue;
          cand.push(i);
        }
        if (cand.length >= 3) break;
      }
      if (cand.length === 0) {
        rawSpine.push(null);
        rawN.push(null);
        rawSrc.push(-1);
        continue;
      }
      let zMax = -Infinity;
      for (const i of cand) zMax = Math.max(zMax, pos[i * 3 + 2]);
      const cluster = cand.filter((i) => pos[i * 3 + 2] >= zMax - 0.0035);
      const c = new THREE.Vector3();
      const cn = new THREE.Vector3();
      for (const i of cluster) {
        c.x += pos[i * 3]; c.y += pos[i * 3 + 1]; c.z += pos[i * 3 + 2];
        cn.x += nor[i * 3]; cn.y += nor[i * 3 + 1]; cn.z += nor[i * 3 + 2];
      }
      c.multiplyScalar(1 / cluster.length);
      cn.normalize();
      let src = cluster[0];
      let bd = Infinity;
      for (const i of cluster) {
        const dx = pos[i * 3] - c.x, dy = pos[i * 3 + 1] - c.y, dz = pos[i * 3 + 2] - c.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; src = i; }
      }
      rawSpine.push(c);
      rawN.push(cn);
      rawSrc.push(src);
    }
    // fill missing columns by interpolation / nearest edge
    const spine: THREE.Vector3[] = [];
    const spineN: THREE.Vector3[] = [];
    const spineSrc: number[] = [];
    for (let col = 0; col < COLUMNS; col++) {
      if (rawSpine[col]) {
        spine.push(rawSpine[col]!);
        spineN.push(rawN[col]!);
        spineSrc.push(rawSrc[col]);
        continue;
      }
      let lo = col - 1;
      while (lo >= 0 && !rawSpine[lo]) lo--;
      let hi = col + 1;
      while (hi < COLUMNS && !rawSpine[hi]) hi++;
      if (lo < 0 && hi >= COLUMNS) break;
      if (lo < 0) {
        spine.push(rawSpine[hi]!.clone()); spineN.push(rawN[hi]!.clone()); spineSrc.push(rawSrc[hi]);
      } else if (hi >= COLUMNS) {
        spine.push(rawSpine[lo]!.clone()); spineN.push(rawN[lo]!.clone()); spineSrc.push(rawSrc[lo]);
      } else {
        const f = (col - lo) / (hi - lo);
        spine.push(rawSpine[lo]!.clone().lerp(rawSpine[hi]!, f));
        spineN.push(rawN[lo]!.clone().lerp(rawN[hi]!, f).normalize());
        spineSrc.push(f < 0.5 ? rawSrc[lo] : rawSrc[hi]);
      }
    }
    if (spine.length < 6) continue;
    columnsPerBrow = spine.length;

    // smoothing, two passes (endpoints preserved) — the ridge is a smooth
    // bump; any residual column noise must not reach the sweep.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < spine.length - 1; i++) {
        spine[i]
          .multiplyScalar(0.5)
          .addScaledVector(spine[i - 1], 0.25)
          .addScaledVector(spine[i + 1], 0.25);
      }
    }

    // --- style shaping: arch lift / tail rise / straightening (y only) ---
    const head = spine[0].clone();
    const tail = spine[spine.length - 1].clone();
    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      if (recipe.straighten > 0) {
        const lineY = head.y + (tail.y - head.y) * t;
        spine[i].y += (lineY - spine[i].y) * recipe.straighten * 0.6;
      }
      spine[i].y += recipe.archLift * Math.sin(Math.PI * t) + recipe.tailRise * Math.pow(t, 2.2);
    }

    // --- sweep the lens cross-section along the spine ---
    // Section loop (5 pts): back-bottom, front-bottom, crest, front-top,
    // back-top. The back edge is embedded into the skin; the crest gives the
    // brow real volume so it keeps a silhouette at grazing angles.
    const EMBED = 0.0009;
    const sections: number[][] = [];
    const tmpT = new THREE.Vector3();
    const tmpU = new THREE.Vector3();
    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      const p = spine[i];
      const n = spineN[i];
      const pPrev = spine[Math.max(0, i - 1)];
      const pNext = spine[Math.min(spine.length - 1, i + 1)];
      tmpT.subVectors(pNext, pPrev).normalize();
      tmpU.crossVectors(n, tmpT).normalize(); // in-surface "up" along the face
      if (tmpU.y < 0) tmpU.multiplyScalar(-1);
      const halfH = recipe.maxHalfH * browWidthProfile(t) * densityWidth;
      maxHalfHeightM = Math.max(maxHalfHeightM, halfH);
      const lift = halfH * 0.55 + 0.0006; // front face stands off the skin
      const crest = lift + halfH * 0.55; // crest stands prouder — the volume
      const at = (uScale: number, nOff: number) =>
        p.clone().addScaledVector(tmpU, uScale * halfH).addScaledVector(n, nOff);
      const ring = [
        pushVert(at(-1, -EMBED), spineSrc[i]),
        pushVert(at(-0.92, lift), spineSrc[i]),
        pushVert(at(0, crest), spineSrc[i]),
        pushVert(at(0.92, lift), spineSrc[i]),
        pushVert(at(1, -EMBED), spineSrc[i]),
      ];
      sections.push(ring);
      if (i > 0) {
        const prev = sections[i - 1];
        for (let k = 0; k < 5; k++) {
          const k2 = (k + 1) % 5;
          indices.push(prev[k], ring[k], prev[k2], prev[k2], ring[k], ring[k2]);
        }
      }
    }
    // end caps: fan to the section centroid
    for (const endIdx of [0, sections.length - 1]) {
      const ring = sections[endIdx];
      const c = new THREE.Vector3();
      for (const vi of ring) c.add(new THREE.Vector3(positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2]));
      c.multiplyScalar(1 / ring.length);
      const ci = pushVert(c, spineSrc[endIdx === 0 ? 0 : spineSrc.length - 1]);
      for (let k = 0; k < 5; k++) {
        const k2 = (k + 1) % 5;
        if (endIdx === 0) indices.push(ci, ring[k2], ring[k]);
        else indices.push(ci, ring[k], ring[k2]);
      }
    }
  }

  if (positions.length === 0) return null;
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
    columnsPerBrow,
    maxHalfHeightM,
  };
}
