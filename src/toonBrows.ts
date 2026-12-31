import * as THREE from 'three';
import type { EyebrowStyleId } from './types';

/**
 * Cel-shaded eyebrows — procedural SOLID ink geometry.
 *
 * The brow spine is derived from the CURRENT (post-sculpt) Body surface —
 * per x-column it takes the centroid of the surface-most vertex cluster of
 * the brow band — so every brow morph carries the ink brow with it. Along
 * the spine it sweeps a closed lens-shaped cross-section (embedded back,
 * low crest): a tapered solid whose head is full and whose tail fades to
 * a point. Skinning is copied from each column's anchor vertex, exactly
 * like the toon lashes, so the brow tracks head motion and sculpt edits.
 *
 * 2026-12-31 second redo (Jimmy, live screenshot verdict): the first ink
 * brows were uniform-thickness arched sweeps that read as two fat black
 * caterpillars floating on the brow ridge. This pass:
 *  - the cross-section is MUCH thinner and flatter (a low decal-like solid,
 *    ~1.4 mm crest instead of ~3.4 mm), dropped 1.5 mm down the ridge slope
 *    so it hugs the bone instead of riding the crest;
 *  - the width profile is full at the head and tapers over the whole outer
 *    half to a vanishing point at the tail;
 *  - SHAPE is no longer a hidden recipe: four user parameters (arch, tail
 *    rise, straightness, length) drive the spine, each over a range that is
 *    plainly visible in a face close-up. The four style buttons are merely
 *    starting points that SET those parameters — density alone controls
 *    thickness/opacity, so "style" can no longer be a thickness in disguise.
 */

export interface ToonBrowSource {
  positions: Float32Array;
  normals: Float32Array;
  skinIndex: Uint16Array | Uint32Array | null;
  skinWeight: Float32Array | null;
}

/** Resolved brow shape in physical units, consumed by the sweep. */
export interface BrowShapeParams {
  /** Arch bump at mid-brow (m, + raises, − presses below the chord). */
  archMm: number;
  /** Tail lift at t=1 (m, + sweeps up, − presses down). */
  tailMm: number;
  /** 0 = follow the brow-ridge curve, 1 = ruler-straight chord. */
  straighten01: number;
  /** Band length multiplier around the inner anchor (1 = stock span). */
  lengthSpan: number;
}

/** Brow shape in UI slider units (0..100), the appearance-layer currency. */
export interface BrowStyleShape {
  arch: number;
  tail: number;
  straighten: number;
  length: number;
}

/**
 * Style buttons are SHAPE STARTING POINTS: pressing one writes these values
 * into the brow-shape sliders. The four shapes differ in angle and tail
 * attitude — not in thickness (density owns thickness). Values are chosen
 * far enough apart that each reads differently in a face close-up.
 */
export const BROW_STYLE_SHAPES: Record<EyebrowStyleId, BrowStyleShape> = {
  // Gentle natural curve, tail level, medium length.
  natural: { arch: 56, tail: 52, straighten: 30, length: 50 },
  // Low, straight, tail pressed slightly down — a heavy straight brow.
  thick: { arch: 40, tail: 42, straighten: 62, length: 56 },
  // Higher soft arch, tail floating up a touch, shorter band.
  thin: { arch: 66, tail: 58, straighten: 22, length: 44 },
  // Near-straight blade with a hard upward-swept tail, longest band.
  sword: { arch: 46, tail: 88, straighten: 78, length: 62 },
};

/**
 * Slider → physical mapping. 50 is neutral for arch/tail/length.
 * Arch: −3 mm (pressed flat) … +4 mm (high bow). Tail: −3 mm … +3.5 mm.
 * Straighten is direct 0..1. Length: 0.82× … 1.18× span.
 */
export function browShapeFromSliders(s: BrowStyleShape): BrowShapeParams {
  const signed = (v: number, neg: number, pos: number) =>
    v <= 50 ? ((v - 50) / 50) * neg : ((v - 50) / 50) * pos;
  return {
    archMm: signed(s.arch, 0.003, 0.004),
    tailMm: signed(s.tail, 0.003, 0.0035),
    straighten01: Math.min(1, Math.max(0, s.straighten / 100)),
    lengthSpan: 0.82 + (Math.min(100, Math.max(0, s.length)) / 100) * 0.36,
  };
}

export interface ToonBrowOptions {
  shape: BrowShapeParams;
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
  /** Post-shaping spine points (both brows, x/y/z per column), for tests/QA. */
  spinePoints: Float32Array;
  /** Max cross-section half-height actually emitted (m), for tests/QA. */
  maxHalfHeightM: number;
}

const COLUMNS = 16;
/** Brow band along |x| (m): inner head → outer tail (before length span). */
const BROW_X0 = 0.0105;
const BROW_X1 = 0.061;
/** Peak half-height of the lens section (m) at density 1 — a thin ink shape,
 *  not a caterpillar: ~3.4 mm total band height, ~1.4 mm crest. */
export const BROW_BASE_HALF_H = 0.0017;
/** How far the brow sits DOWN the ridge slope from the crest line (m). */
const BROW_DROP = 0.0015;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Cross-section half-height profile along the brow: solid head (82% at the
 * very root, full by 20%), then a long taper over the outer half that
 * vanishes exactly at the tail tip.
 */
export function browWidthProfile(t: number): number {
  const grow = 0.82 + 0.18 * smoothstep(0, 0.2, t);
  const tail = 1 - smoothstep(0.52, 1, t);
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
  const shape = opts.shape;
  const densityWidth = 0.5 + 0.5 * Math.min(1, Math.max(0, opts.density01));

  const positions: number[] = [];
  const indices: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const spinePoints: number[] = [];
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

  /**
   * Front-cluster sample around (targetX, [yLo, yHi]) on one side of the
   * face: centroid of the surface-most vertex cluster, its averaged normal,
   * how far the surface reaches in front of the centroid along that normal
   * (the centroid of a convex patch sits 1-2 mm BEHIND the skin), and the
   * cluster vertex nearest the centroid (skin-weight donor).
   */
  const sampleCluster = (
    side: number,
    targetX: number,
    yLo: number,
    yHi: number
  ): { c: THREE.Vector3; cn: THREE.Vector3; depth: number; src: number } | null => {
    let cand: number[] = [];
    for (const xTol of [0.0042, 0.0075]) {
      cand = [];
      for (let i = 0; i < count; i++) {
        const x = pos[i * 3];
        if (Math.sign(x) !== side || Math.abs(x) < 0.006) continue;
        if (Math.abs(x - targetX) > xTol) continue;
        const y = pos[i * 3 + 1];
        if (y < yLo || y > yHi) continue;
        const z = pos[i * 3 + 2];
        if (z < opts.headCenterZ + 0.04) continue;
        cand.push(i);
      }
      if (cand.length >= 3) break;
    }
    if (cand.length === 0) return null;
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
    let depth = 0;
    for (const i of cluster) {
      const d =
        (pos[i * 3] - c.x) * cn.x +
        (pos[i * 3 + 1] - c.y) * cn.y +
        (pos[i * 3 + 2] - c.z) * cn.z;
      if (d > depth) depth = d;
    }
    let src = cluster[0];
    let bd = Infinity;
    for (const i of cluster) {
      const dx = pos[i * 3] - c.x, dy = pos[i * 3 + 1] - c.y, dz = pos[i * 3 + 2] - c.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; src = i; }
    }
    return { c, cn, depth, src };
  };

  for (const side of [1, -1]) {
    // --- spine: per |x| column, take the CENTROID of the surface-most vertex
    // cluster of the brow band. A single argmax vertex jumps between mesh
    // rows column-to-column and shreds the sweep into zigzag shards; the
    // front-cluster centroid traces the smooth brow ridge instead.
    const rawSpine: (THREE.Vector3 | null)[] = [];
    const rawN: (THREE.Vector3 | null)[] = [];
    const rawSrc: number[] = [];
    const rawDepth: number[] = [];
    for (let col = 0; col < COLUMNS; col++) {
      const t = col / (COLUMNS - 1);
      const baseX = BROW_X0 + (BROW_X1 - BROW_X0) * t;
      const targetX = side * (BROW_X0 + (baseX - BROW_X0) * shape.lengthSpan);
      const s = sampleCluster(side, targetX, opts.eyeY + 0.003, opts.eyeY + 0.054);
      if (!s) {
        rawSpine.push(null);
        rawN.push(null);
        rawSrc.push(-1);
        rawDepth.push(0);
        continue;
      }
      rawSpine.push(s.c);
      rawN.push(s.cn);
      rawSrc.push(s.src);
      rawDepth.push(s.depth);
    }
    // fill missing columns by interpolation / nearest edge
    const spine: THREE.Vector3[] = [];
    const spineN: THREE.Vector3[] = [];
    const spineSrc: number[] = [];
    const spineDepth: number[] = [];
    for (let col = 0; col < COLUMNS; col++) {
      if (rawSpine[col]) {
        spine.push(rawSpine[col]!);
        spineN.push(rawN[col]!);
        spineSrc.push(rawSrc[col]);
        spineDepth.push(rawDepth[col]);
        continue;
      }
      let lo = col - 1;
      while (lo >= 0 && !rawSpine[lo]) lo--;
      let hi = col + 1;
      while (hi < COLUMNS && !rawSpine[hi]) hi++;
      if (lo < 0 && hi >= COLUMNS) break;
      if (lo < 0) {
        spine.push(rawSpine[hi]!.clone()); spineN.push(rawN[hi]!.clone()); spineSrc.push(rawSrc[hi]);
        spineDepth.push(rawDepth[hi]);
      } else if (hi >= COLUMNS) {
        spine.push(rawSpine[lo]!.clone()); spineN.push(rawN[lo]!.clone()); spineSrc.push(rawSrc[lo]);
        spineDepth.push(rawDepth[lo]);
      } else {
        const f = (col - lo) / (hi - lo);
        spine.push(rawSpine[lo]!.clone().lerp(rawSpine[hi]!, f));
        spineN.push(rawN[lo]!.clone().lerp(rawN[hi]!, f).normalize());
        spineSrc.push(f < 0.5 ? rawSrc[lo] : rawSrc[hi]);
        spineDepth.push(rawDepth[lo] + (rawDepth[hi] - rawDepth[lo]) * f);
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
        spineDepth[i] = spineDepth[i] * 0.5 + spineDepth[i - 1] * 0.25 + spineDepth[i + 1] * 0.25;
      }
    }

    // --- shape parameters shape the spine (y only) ---
    // Order matters: straighten first (it defines how much of the natural
    // ridge curve survives), then the deliberate arch bump, then tail rise —
    // so the arch/tail sliders stay effective even at full straighten.
    const head = spine[0].clone();
    const tail = spine[spine.length - 1].clone();
    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      const chordY = head.y + (tail.y - head.y) * t;
      spine[i].y += (chordY - spine[i].y) * shape.straighten01;
      spine[i].y += shape.archMm * Math.pow(Math.sin(Math.PI * t), 1.2);
      spine[i].y += shape.tailMm * Math.pow(t, 2.4);
    }
    for (const p of spine) spinePoints.push(p.x, p.y, p.z);

    // --- stable sweep frame -------------------------------------------------
    // The in-surface "up" (n × T) can flip sign column-to-column where the
    // ridge tangent twists; with the BROW_DROP offset riding on that vector,
    // a flip zigzags the whole ring centre and shreds the sweep into dots
    // (diagnosed from QA renders: low-straighten shapes dotted, high-
    // straighten shapes solid). Enforce sign CONTINUITY along the brow and
    // smooth the frame before any ring is built.
    const frameU: THREE.Vector3[] = [];
    {
      const tmpT = new THREE.Vector3();
      for (let i = 0; i < spine.length; i++) {
        const pPrev = spine[Math.max(0, i - 1)];
        const pNext = spine[Math.min(spine.length - 1, i + 1)];
        tmpT.subVectors(pNext, pPrev).normalize();
        const u = new THREE.Vector3().crossVectors(spineN[i], tmpT).normalize();
        if (frameU.length === 0) {
          if (u.y < 0) u.multiplyScalar(-1);
        } else if (u.dot(frameU[frameU.length - 1]) < 0) {
          u.multiplyScalar(-1);
        }
        frameU.push(u);
      }
      // one smoothing pass (endpoints preserved) to kill residual twist
      for (let i = 1; i < frameU.length - 1; i++) {
        frameU[i]
          .multiplyScalar(0.5)
          .addScaledVector(frameU[i - 1], 0.25)
          .addScaledVector(frameU[i + 1], 0.25)
          .normalize();
      }
    }

    // --- pass 2: re-anchor every column on the skin it actually lies on ---
    // Shaping (arch/tail) and the BROW_DROP move the brow OFF the sampled
    // ridge — onto forehead patches that can bulge ~2 mm further forward
    // (measured live on the REN sculpt, 2026-12-31: mid-brow crests sat up
    // to 1.9 mm UNDER the surface while head/tail columns cleared). So each
    // final target point gets its own front-cluster sample and the section
    // is based on THAT patch's centroid + depth. Fallback: the pass-1
    // spine point with its own depth.
    const centres: THREE.Vector3[] = [];
    const norms: THREE.Vector3[] = [];
    const ups: THREE.Vector3[] = [];
    const srcs: number[] = [];
    for (let i = 0; i < spine.length; i++) {
      const target = spine[i].clone().addScaledVector(frameU[i], -BROW_DROP);
      const s2 = sampleCluster(side, target.x, target.y - 0.005, target.y + 0.005);
      if (s2) {
        centres.push(s2.c.clone().addScaledVector(s2.cn, s2.depth + 0.0004));
        norms.push(s2.cn);
        srcs.push(s2.src);
      } else {
        centres.push(spine[i].clone().addScaledVector(spineN[i], spineDepth[i] + 0.0004).addScaledVector(frameU[i], -BROW_DROP));
        norms.push(spineN[i]);
        srcs.push(spineSrc[i]);
      }
      // section "up" from the (possibly re-anchored) normal, with the same
      // sign-continuity rule as the pass-1 frame
      const pPrev = spine[Math.max(0, i - 1)];
      const pNext = spine[Math.min(spine.length - 1, i + 1)];
      const tan = new THREE.Vector3().subVectors(pNext, pPrev).normalize();
      const u = new THREE.Vector3().crossVectors(norms[i], tan).normalize();
      if (ups.length === 0) {
        if (u.y < 0) u.multiplyScalar(-1);
      } else if (u.dot(ups[ups.length - 1]) < 0) {
        u.multiplyScalar(-1);
      }
      ups.push(u);
    }
    // Smooth the re-anchored centres: each column sampled its own patch, so
    // raw centres step between mesh rows and the brow renders as a zigzag
    // (QA 2026-12-31). Smoothing cuts chords into the surface, so any
    // inward movement along the normal is pushed back out — clearance is
    // preserved while the tangential jitter dies.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < centres.length - 1; i++) {
        const before = centres[i].clone();
        centres[i]
          .multiplyScalar(0.5)
          .addScaledVector(centres[i - 1], 0.25)
          .addScaledVector(centres[i + 1], 0.25);
        const inward = before.clone().sub(centres[i]).dot(norms[i]);
        if (inward > 0) centres[i].addScaledVector(norms[i], inward);
        norms[i]
          .multiplyScalar(0.5)
          .addScaledVector(norms[i - 1], 0.25)
          .addScaledVector(norms[i + 1], 0.25)
          .normalize();
      }
    }
    // rebuild section ups from the smoothed normals (continuity again)
    ups.length = 0;
    for (let i = 0; i < spine.length; i++) {
      const pPrev = spine[Math.max(0, i - 1)];
      const pNext = spine[Math.min(spine.length - 1, i + 1)];
      const tan = new THREE.Vector3().subVectors(pNext, pPrev).normalize();
      const u = new THREE.Vector3().crossVectors(norms[i], tan).normalize();
      if (ups.length === 0) {
        if (u.y < 0) u.multiplyScalar(-1);
      } else if (u.dot(ups[ups.length - 1]) < 0) {
        u.multiplyScalar(-1);
      }
      ups.push(u);
    }

    // --- sweep the lens cross-section along the anchored centres ---
    // Section loop (5 pts): back-bottom, front-bottom, crest, front-top,
    // back-top. The back edge is embedded into the skin; the low crest gives
    // the brow just enough volume to keep a silhouette at grazing angles.
    const EMBED = 0.0009;
    const sections: number[][] = [];
    const tmpU = new THREE.Vector3();
    for (let i = 0; i < spine.length; i++) {
      const t = i / (spine.length - 1);
      const n = norms[i];
      tmpU.copy(ups[i]);
      const centre = centres[i];
      const halfH = BROW_BASE_HALF_H * browWidthProfile(t) * densityWidth;
      maxHalfHeightM = Math.max(maxHalfHeightM, halfH);
      const lift = halfH * 0.3 + 0.00025; // front face stands just off the skin
      const crest = lift + halfH * 0.4; // low crest — decal-like, not a worm
      const at = (uScale: number, nOff: number) =>
        centre.clone().addScaledVector(tmpU, uScale * halfH).addScaledVector(n, nOff);
      const ring = [
        pushVert(at(-1, -EMBED), srcs[i]),
        pushVert(at(-0.92, lift), srcs[i]),
        pushVert(at(0, crest), srcs[i]),
        pushVert(at(0.92, lift), srcs[i]),
        pushVert(at(1, -EMBED), srcs[i]),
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
      const ci = pushVert(c, srcs[endIdx === 0 ? 0 : srcs.length - 1]);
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
    spinePoints: new Float32Array(spinePoints),
    maxHalfHeightM,
  };
}
