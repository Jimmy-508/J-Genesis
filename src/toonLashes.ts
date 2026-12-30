import * as THREE from 'three';

/**
 * Cel-shaded eyelashes — procedural ink geometry.
 *
 * The stock MPFB "Eyelashes" mesh is a semi-realistic strip that renders as
 * a grey smudge band above the eye (Jimmy: 「像沒貼好的雙眼皮貼」). In toon
 * style it is replaced by ink geometry derived from the strip itself:
 * a tapered ribbon follows the lash line (the strip edge closest to the
 * eyeball), thick through the outer third, finishing in a pointed wing
 * flick; three short separated strokes sit on the lower lid. The geometry
 * is rebuilt from the CURRENT (post-sculpt) strip positions whenever the
 * sculpt changes, and inherits skinning from the nearest strip vertex, so
 * it tracks eye shape edits and head motion exactly.
 */

export interface ToonLashSource {
  positions: Float32Array;
  skinIndex: Uint16Array | Uint32Array | null;
  skinWeight: Float32Array | null;
}

export interface ToonLashGeometryData {
  positions: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** ribbon spine points per eye (for tests/QA) */
  spineCountPerEye: number;
  lowerStrokesPerEye: number;
}

const COLUMNS = 16;
const MAX_LASH_WIDTH_M = 0.0036;
const LOWER_STROKE_U = [0.3, 0.52, 0.74];

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Lash width profile: near-zero at the inner corner (the stock strip's
 * pointed canthus end must not become a hook), fullest at ~60% out, easing
 * into the wing. */
export function lashWidthProfile(t: number): number {
  const grow = 0.14 + 0.86 * smoothstep(0, 0.5, t);
  const tail = 1 - 0.5 * smoothstep(0.86, 1, t);
  return grow * tail;
}

export function buildToonLashGeometry(
  lash: ToonLashSource,
  eyesPositions: Float32Array
): ToonLashGeometryData | null {
  const lp = lash.positions;
  const lashCount = lp.length / 3;
  if (lashCount < 24 || eyesPositions.length < 12) return null;

  const positions: number[] = [];
  const indices: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];

  const pushVert = (x: number, y: number, z: number, nearIdx: number) => {
    positions.push(x, y, z);
    if (lash.skinIndex && lash.skinWeight) {
      for (let k = 0; k < 4; k++) {
        skinIndex.push(lash.skinIndex[nearIdx * 4 + k]);
        skinWeight.push(lash.skinWeight[nearIdx * 4 + k]);
      }
    } else {
      skinIndex.push(0, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    return positions.length / 3 - 1;
  };

  let spineCountPerEye = 0;

  for (const side of [1, -1]) {
    // --- source verts for this eye ---
    const lashIdx: number[] = [];
    for (let i = 0; i < lashCount; i++) {
      const x = lp[i * 3];
      if (Math.sign(x) === side && Math.abs(x) > 0.003) lashIdx.push(i);
    }
    const eyeIdx: number[] = [];
    const ep = eyesPositions;
    for (let i = 0; i < ep.length / 3; i++) {
      const x = ep[i * 3];
      if (Math.sign(x) === side && Math.abs(x) > 0.003) eyeIdx.push(i);
    }
    if (lashIdx.length < 8 || eyeIdx.length < 4) continue;

    // Eyeball centre + extents
    const c = new THREE.Vector3();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const i of eyeIdx) {
      c.x += ep[i * 3]; c.y += ep[i * 3 + 1]; c.z += ep[i * 3 + 2];
      minX = Math.min(minX, ep[i * 3]); maxX = Math.max(maxX, ep[i * 3]);
      minY = Math.min(minY, ep[i * 3 + 1]); maxY = Math.max(maxY, ep[i * 3 + 1]);
      minZ = Math.min(minZ, ep[i * 3 + 2]); maxZ = Math.max(maxZ, ep[i * 3 + 2]);
    }
    c.multiplyScalar(1 / eyeIdx.length);
    const halfW = (maxX - minX) / 2;
    const rY = (maxY - minY) / 2;
    const rZ = (maxZ - minZ) / 2;

    const nearestLash = (p: THREE.Vector3): number => {
      let best = lashIdx[0];
      let bd = Infinity;
      for (const i of lashIdx) {
        const dx = lp[i * 3] - p.x, dy = lp[i * 3 + 1] - p.y, dz = lp[i * 3 + 2] - p.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    };

    // --- spine: per x-column, the strip vertex closest to the eyeball centre
    // (that edge is the lash line hugging the eye opening) ---
    const sorted = [...lashIdx].sort((a2, b2) => Math.abs(lp[a2 * 3]) - Math.abs(lp[b2 * 3]));
    const spine: THREE.Vector3[] = [];
    const spineSrc: number[] = [];
    for (let col = 0; col < COLUMNS; col++) {
      const from = Math.floor((col / COLUMNS) * sorted.length);
      const to = Math.max(from + 1, Math.floor(((col + 1) / COLUMNS) * sorted.length));
      let best = sorted[from];
      let bd = Infinity;
      for (let k = from; k < Math.min(to, sorted.length); k++) {
        const i = sorted[k];
        const dx = lp[i * 3] - c.x, dy = lp[i * 3 + 1] - c.y, dz = lp[i * 3 + 2] - c.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
      spine.push(new THREE.Vector3(lp[best * 3], lp[best * 3 + 1], lp[best * 3 + 2]));
      spineSrc.push(best);
    }
    // light smoothing (endpoints preserved)
    for (let i = 1; i < spine.length - 1; i++) {
      spine[i].multiplyScalar(0.5).addScaledVector(spine[i - 1], 0.25).addScaledVector(spine[i + 1], 0.25);
    }
    // Straighten the inner segment: the strip's pointed canthus end angles
    // down/inward; followed literally it hooks under the inner corner.
    // Rebuild the first points along the direction of the settled segment.
    if (spine.length > 4) {
      const anchor = spine[3];
      const dirIn = spine[3].clone().sub(spine[4]).normalize();
      for (let i = 2; i >= 0; i--) {
        const dist = Math.abs(spine[i].x - anchor.x) + Math.abs(spine[i].z - anchor.z) * 0.5;
        spine[i].copy(anchor).addScaledVector(dirIn, dist);
      }
    }
    spineCountPerEye = spine.length;

    // --- upper ribbon, seated spherically on the eyeball ---
    // The stock strip floats above the true lid margin, so the ribbon is
    // re-seated: each column's base sits on the eyeball surface (radius from
    // the nearest Eyes vertex) + a small clearance, and the top edge sweeps
    // up the sphere by the profile arc — the line hugs the eye opening at
    // every angle instead of hovering over the lid.
    const nearestEyeRadius = (p: THREE.Vector3): number => {
      let bd = Infinity;
      let radius = 0.014;
      for (const i of eyeIdx) {
        const dx = ep[i * 3] - p.x, dy = ep[i * 3 + 1] - p.y, dz = ep[i * 3 + 2] - p.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) {
          bd = d;
          radius = Math.hypot(ep[i * 3] - c.x, ep[i * 3 + 1] - c.y, ep[i * 3 + 2] - c.z);
        }
      }
      return radius;
    };
    const ribbonBase: number[] = [];
    const basePts: THREE.Vector3[] = [];
    const topPts: THREE.Vector3[] = [];
    const tmpDir = new THREE.Vector3();
    const tmpAxis = new THREE.Vector3();
    const UP = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      const s = spine[i];
      tmpDir.subVectors(s, c).normalize(); // radial direction
      const radius = nearestEyeRadius(s) + 0.001;
      const basePt = c.clone().addScaledVector(tmpDir, radius);
      tmpAxis.crossVectors(tmpDir, UP);
      if (tmpAxis.lengthSq() < 1e-8) tmpAxis.set(side, 0, 0);
      tmpAxis.normalize();
      const arc = (MAX_LASH_WIDTH_M * lashWidthProfile(t)) / Math.max(radius, 0.008);
      const topPt = basePt.clone().sub(c).applyAxisAngle(tmpAxis, arc).add(c);
      // slight outward flick at the tail columns
      topPt.x += side * 0.0006 * smoothstep(0.75, 1, t);
      // Outer columns: blend back to the strip itself — the strip wraps past
      // the eyeball edge around the outer corner, and the line must follow
      // it there instead of stopping at the sphere.
      const cornerBlend = smoothstep(0.55, 1, t) * 0.85;
      if (cornerBlend > 0) {
        const stripBase = s.clone().addScaledVector(tmpDir, 0.0011);
        const stripTop = stripBase
          .clone()
          .add(new THREE.Vector3(side * 0.55 * smoothstep(0.7, 1, t), 1, -0.38).normalize().multiplyScalar(MAX_LASH_WIDTH_M * lashWidthProfile(t)));
        basePt.lerp(stripBase, cornerBlend);
        topPt.lerp(stripTop, cornerBlend);
      }
      basePts.push(basePt);
      topPts.push(topPt);
      const base = pushVert(basePt.x, basePt.y, basePt.z, spineSrc[i]);
      const top = pushVert(topPt.x, topPt.y, topPt.z, spineSrc[i]);
      ribbonBase.push(base, top);
      if (i > 0) {
        const pb = ribbonBase[(i - 1) * 2];
        const pt = ribbonBase[(i - 1) * 2 + 1];
        indices.push(pb, base, pt, pt, base, top);
      }
    }
    // --- wing flick: pointed triangle beyond the outer corner ---
    const lastBase = ribbonBase[ribbonBase.length - 2];
    const lastTop = ribbonBase[ribbonBase.length - 1];
    const bLast = basePts[basePts.length - 1];
    const tLast = topPts[topPts.length - 1];
    const extBase = pushVert(
      bLast.x + side * 0.0019,
      bLast.y + 0.0004,
      bLast.z - 0.0003,
      spineSrc[spineSrc.length - 1]
    );
    const wingTip = pushVert(
      tLast.x + side * 0.0022,
      tLast.y + 0.0011,
      tLast.z - 0.0004,
      spineSrc[spineSrc.length - 1]
    );
    indices.push(lastBase, extBase, lastTop, lastTop, extBase, wingTip);

    // --- lower lash strokes (3 separated ink strokes, seated on the eyeball) ---
    for (const u of LOWER_STROKE_U) {
      const anchor = new THREE.Vector3(
        c.x + side * (u - 0.5) * 2 * halfW * 0.8,
        c.y - rY * 0.94,
        c.z + rZ * 0.52
      );
      const dirLow = anchor.clone().sub(c).normalize();
      // Lower lid skin sits ~2mm proud of the eyeball (lid + tear trough);
      // seat the strokes on the skin, not the eyeball, or they are occluded.
      const seated = c.clone().addScaledVector(dirLow, nearestEyeRadius(anchor) + 0.0021);
      const lx = seated.x;
      const ly = seated.y;
      const lz = seated.z;
      const src = nearestLash(seated);
      const dir = new THREE.Vector3(side * 0.28, -1, 0.3).normalize();
      const len = 0.0018;
      const hwStroke = 0.00022;
      const v0 = pushVert(lx - hwStroke, ly, lz, src);
      const v1 = pushVert(lx + hwStroke, ly, lz, src);
      const v2 = pushVert(lx + dir.x * len, ly + dir.y * len, lz + dir.z * len, src);
      indices.push(v0, v1, v2);
    }
  }

  if (positions.length === 0) return null;
  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
    spineCountPerEye,
    lowerStrokesPerEye: LOWER_STROKE_U.length,
  };
}
