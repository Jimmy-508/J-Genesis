import * as THREE from 'three';
import { getSculptNeutralValue } from './sculptSchema';
import type { TemplateManifest } from './types';

/**
 * Muscle line layer — cel-style ink geometry for torso muscle separation.
 *
 * Jimmy's ruling (2026-12-31): the custom abs/pec separation morph keys are
 * capped by the base mesh's abdominal vertex density — their displacement
 * cannot READ as separation on screen, and strengthening the same delta is
 * not the answer. Manga/cel production solves this with drawn lines, so the
 * separation is carried by an ink layer (the eyelash treatment, Task J):
 *
 * - Paths are defined parametrically over the torso (linea alba, tendinous
 *   grooves, semilunar edges, oblique "Apollo belt" lines, pec under-edge /
 *   female under-bust arcs) and anchored to the NEAREST Body vertices.
 * - The ribbon geometry is rebuilt from the CURRENT (post-sculpt) Body
 *   positions + normals on every sculpt change, so the lines hug the
 *   surface through any morph combination — the same transfer contract the
 *   garment shells use, sampled exactly instead of approximately.
 * - Skinning attributes are copied from the anchor vertices and the mesh is
 *   bound to the Body skeleton, so poses carry the lines with the torso.
 * - Strength comes from the existing sculpt params (absSeparation /
 *   pecSeparation / obliques + muscleDefinition), attenuated by body fat
 *   with the same soften curve the sculpt engine uses: under high fat the
 *   lines honestly fade instead of drawing a six-pack on a soft belly.
 * - The geometric morph deltas stay untouched: geometry carries volume,
 *   the ink carries the separation read.
 */

export interface MuscleLineLandmarks {
  hipY: number;
  pelvisY: number;
  waistY: number;
  chestY: number;
  shoulderY: number;
  neckY: number;
}

export type MuscleLineGroupId = 'abs' | 'groove3' | 'obliques' | 'pecs';

export interface MuscleLinePath {
  group: MuscleLineGroupId;
  /** Body vertex indices the ribbon spine snaps to (rest-anchored). */
  anchors: number[];
  /** Full ribbon width in metres at the spine's widest. */
  widthM: number;
}

export interface MuscleLineGeometryData {
  positions: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

export interface MuscleStrengths {
  /** 0..1 visibility strengths per group (already fat-attenuated). */
  abs: number;
  obliques: number;
  pecs: number;
  /** Third (top) tendinous groove joins only at higher abs strength. */
  groove3: boolean;
  fatFactor: number;
}

const LINE_OFFSET_M = 0.0016;
const FRONT_Z_MIN = 0.012;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Maps the existing sculpt params to line strengths. `sculpt` values are
 * the raw 0..100 panel values; missing keys fall back to their schema
 * neutrals (same convention as ParametricSculptEngine).
 */
export function computeMuscleStrengths(
  sculpt: Record<string, number> | undefined,
  manifest: TemplateManifest
): MuscleStrengths {
  const raw = (k: string): number => {
    const v = sculpt?.[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : getSculptNeutralValue(k, manifest);
  };
  const d = (k: string): number => Math.max(-1, Math.min(1, (raw(k) - 50) / 50));
  // Same fat-soften curve as the sculpt engine (bodyFat + subcutaneousFat).
  const fatSoften = Math.max(
    0.08,
    Math.min(1, 1 - Math.max(0, d('bodyFat') * 0.75 + d('subcutaneousFat') * 0.35) * 0.85)
  );
  // Gate on the soften curve: full strength while the sculpt deltas still
  // read (fatSoften ≳ 0.63), fading to a ghost at the engine's floor.
  const fatFactor = clamp01((fatSoften - 0.08) / 0.55);
  const ramp = (v: number): number => clamp01((v - 35) / 55);
  const absBase = ramp(raw('absSeparation') * 0.65 + raw('muscleDefinition') * 0.35);
  const oblBase = ramp(Math.max(raw('absSeparation'), raw('obliques')) * 0.7 + raw('muscleDefinition') * 0.3);
  const pecBase = ramp(raw('pecSeparation') * 0.6 + raw('muscleDefinition') * 0.4);
  const female = manifest.genderPreset === 'female';
  return {
    abs: absBase * fatFactor,
    obliques: oblBase * fatFactor,
    // Female templates: the under-bust arcs are deliberately softer.
    pecs: pecBase * fatFactor * (female ? 0.55 : 1),
    groove3: absBase >= 0.45,
    fatFactor,
  };
}

/** Torso half-width (max |x| of front verts) in 2mm height buckets. */
export function buildTorsoWidthProfile(positions: Float32Array): Map<number, number> {
  const buckets = new Map<number, number>();
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (z < FRONT_Z_MIN) continue;
    const key = Math.round(y / 0.002);
    const w = Math.abs(x);
    if (w > (buckets.get(key) ?? 0)) buckets.set(key, w);
  }
  return buckets;
}

export function torsoHalfWidthAt(profile: Map<number, number>, y: number): number {
  // Average over a ±8mm window for a stable width under tessellation noise.
  let sum = 0;
  let count = 0;
  for (let dy = -0.008; dy <= 0.008; dy += 0.002) {
    const w = profile.get(Math.round((y + dy) / 0.002));
    if (w !== undefined) {
      sum += w;
      count++;
    }
  }
  return count > 0 ? sum / count : 0.09;
}

/**
 * Builds the anchored line paths from the REST Body geometry. Anchor search
 * prefers vertices at nearly the same height (anisotropic metric), which
 * keeps horizontal grooves on one tessellation row band instead of zig-zag.
 */
export function buildMuscleLinePaths(
  restPositions: Float32Array,
  lm: MuscleLineLandmarks,
  genderPreset: TemplateManifest['genderPreset']
): MuscleLinePath[] {
  const female = genderPreset === 'female';
  const profile = buildTorsoWidthProfile(restPositions);
  const n = restPositions.length / 3;
  const frontIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    if (restPositions[i * 3 + 2] >= FRONT_Z_MIN) frontIdx.push(i);
  }
  const nearestAnchor = (tx: number, ty: number): number => {
    let best = -1;
    let bd = Infinity;
    for (const i of frontIdx) {
      const dx = (restPositions[i * 3] - tx) / 0.006;
      const dy = (restPositions[i * 3 + 1] - ty) / 0.016;
      const dd = dx * dx + dy * dy;
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    return best;
  };

  const paths: MuscleLinePath[] = [];
  const addPath = (
    group: MuscleLineGroupId,
    samples: Array<[number, number]>,
    widthM: number
  ): void => {
    const anchors: number[] = [];
    for (const [x, y] of samples) {
      const a = nearestAnchor(x, y);
      if (a >= 0 && anchors[anchors.length - 1] !== a) anchors.push(a);
    }
    if (anchors.length >= 3) paths.push({ group, anchors, widthM });
  };
  const W = (y: number): number => torsoHalfWidthAt(profile, y);
  const line = (
    group: MuscleLineGroupId,
    pts: Array<[number, number]>,
    widthM: number,
    subdiv = 14
  ): void => {
    // Catmull-Rom through the control points for smooth spines.
    const samples: Array<[number, number]> = [];
    const P = [pts[0], ...pts, pts[pts.length - 1]];
    for (let s = 0; s < P.length - 3; s++) {
      for (let k = 0; k < subdiv; k++) {
        const t = k / subdiv;
        const p = (i: number): [number, number] => P[s + i];
        const cr = (a: number, b: number, c: number, d: number): number =>
          0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
        samples.push([cr(p(0)[0], p(1)[0], p(2)[0], p(3)[0]), cr(p(0)[1], p(1)[1], p(2)[1], p(3)[1])]);
      }
    }
    samples.push(pts[pts.length - 1]);
    addPath(group, samples, widthM);
  };

  const waist = lm.waistY;
  const chest = lm.chestY;
  const pelvis = lm.pelvisY;
  const absH = Math.max(0.05, chest - waist);

  // --- Linea alba: sternum base down the centre to just above the pubis.
  line('abs', [[0, chest - 0.012], [0, waist + absH * 0.45], [0, waist - 0.01], [0, pelvis + 0.038]], 0.0026, 10);

  // --- Tendinous grooves: shallow arcs across the rectus width (kept low
  // in the abdomen so the top groove never crowds the pec arcs).
  const groove = (group: MuscleLineGroupId, gy: number): void => {
    const w = W(gy) * 0.62;
    line(
      group,
      [
        [-w, gy - 0.0012],
        [-w * 0.5, gy + 0.0006],
        [0, gy + 0.0012],
        [w * 0.5, gy + 0.0006],
        [w, gy - 0.0012],
      ],
      0.0030,
      8
    );
  };
  groove('abs', waist + absH * 0.26);
  groove('abs', waist + absH * 0.52);
  groove('groove3', waist + absH * 0.78);

  // --- Semilunar edges: the lateral border of the rectus sheath.
  for (const s of [1, -1]) {
    const pts: Array<[number, number]> = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const y = pelvis + 0.045 + (chest - 0.035 - (pelvis + 0.045)) * t;
      pts.push([s * W(y) * 0.60, y]);
    }
    line('abs', pts, 0.0024, 6);
  }

  // --- Obliques: Apollo-belt V lines + one shorter parallel above.
  for (const s of [1, -1]) {
    line(
      'obliques',
      [
        [s * W(chest - 0.055) * 0.93, chest - 0.055],
        [s * W(waist) * 0.78, waist + 0.01],
        [s * W(pelvis + 0.05) * 0.34, pelvis + 0.048],
      ],
      0.0028,
      12
    );
    line(
      'obliques',
      [
        [s * W(chest - 0.028) * 0.97, chest - 0.028],
        [s * W(waist + 0.03) * 0.84, waist + 0.032],
        [s * W(pelvis + 0.08) * 0.44, pelvis + 0.082],
      ],
      0.0022,
      12
    );
  }

  // --- Chest: pec under-edge arcs + sternum midline (male), or softer
  // under-bust arcs (female; centred lower, following the bust underside).
  if (!female) {
    for (const s of [1, -1]) {
      line(
        'pecs',
        [
          [s * 0.008, chest + 0.016],
          [s * W(chest - 0.01) * 0.38, chest - 0.006],
          [s * W(chest - 0.035) * 0.68, chest - 0.032],
          [s * W(chest - 0.055) * 0.90, chest - 0.052],
        ],
        0.0030,
        10
      );
    }
    line('pecs', [[0, chest + 0.052], [0, chest + 0.018], [0, chest - 0.012]], 0.0024, 8);
  } else {
    for (const s of [1, -1]) {
      line(
        'pecs',
        [
          [s * 0.010, chest - 0.028],
          [s * W(chest - 0.055) * 0.40, chest - 0.058],
          [s * W(chest - 0.07) * 0.72, chest - 0.070],
          [s * W(chest - 0.075) * 0.92, chest - 0.066],
        ],
        0.0026,
        10
      );
    }
  }

  return paths;
}

/**
 * Rebuilds one group's ribbon geometry from the CURRENT Body arrays.
 * Spine points sit exactly on anchor vertices (offset along the current
 * vertex normal), so the ribbon can neither float nor sink under any
 * morph/pose combination; skin attributes are copied from the anchors.
 */
export function buildMuscleLineGeometry(
  body: {
    positions: Float32Array;
    normals: Float32Array;
    skinIndex: Uint16Array | Uint32Array | null;
    skinWeight: Float32Array | null;
  },
  paths: MuscleLinePath[]
): MuscleLineGeometryData {
  const positions: number[] = [];
  const indices: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const P = body.positions;
  const N = body.normals;

  const pushVert = (x: number, y: number, z: number, anchor: number): number => {
    positions.push(x, y, z);
    if (body.skinIndex && body.skinWeight) {
      for (let k = 0; k < 4; k++) {
        skinIndex.push(body.skinIndex[anchor * 4 + k]);
        skinWeight.push(body.skinWeight[anchor * 4 + k]);
      }
    } else {
      skinIndex.push(0, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    return positions.length / 3 - 1;
  };

  const spine = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const prev = new THREE.Vector3();
  const next = new THREE.Vector3();

  for (const path of paths) {
    const pts = path.anchors;
    if (pts.length < 3) continue;
    // Spine positions/normals sampled at the anchors, then lightly smoothed
    // (endpoints fixed): anchor snapping quantises the spine to the mesh's
    // tessellation rows, which reads as a zig-zag on shallow arcs. Two
    // 0.25/0.5/0.25 passes remove the steps while moving points by ≲1mm —
    // the normal offset keeps the ribbon seated on the surface.
    const spinePts: THREE.Vector3[] = [];
    const spineNrm: THREE.Vector3[] = [];
    for (const a of pts) {
      spinePts.push(new THREE.Vector3(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]));
      const nv = new THREE.Vector3(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]);
      if (nv.lengthSq() < 1e-8) nv.set(0, 0, 1);
      spineNrm.push(nv.normalize());
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < spinePts.length - 1; i++) {
        spinePts[i]
          .multiplyScalar(0.5)
          .addScaledVector(spinePts[i - 1], 0.25)
          .addScaledVector(spinePts[i + 1], 0.25);
        spineNrm[i]
          .multiplyScalar(0.5)
          .addScaledVector(spineNrm[i - 1], 0.25)
          .addScaledVector(spineNrm[i + 1], 0.25)
          .normalize();
      }
    }
    const base: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      spine.copy(spinePts[i]);
      nrm.copy(spineNrm[i]);
      if (nrm.lengthSq() < 1e-8) nrm.set(0, 0, 1);
      nrm.normalize();
      const aPrev = pts[Math.max(0, i - 1)];
      const aNext = pts[Math.min(pts.length - 1, i + 1)];
      prev.set(P[aPrev * 3], P[aPrev * 3 + 1], P[aPrev * 3 + 2]);
      next.set(P[aNext * 3], P[aNext * 3 + 1], P[aNext * 3 + 2]);
      tan.subVectors(next, prev);
      if (tan.lengthSq() < 1e-10) tan.set(0, 1, 0);
      tan.normalize();
      side.crossVectors(nrm, tan);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      // Tapered ends: the ink stroke fades out instead of cutting off.
      const endT = Math.min(i, pts.length - 1 - i) / Math.max(1, Math.floor(pts.length * 0.22));
      const taper = Math.max(0.3, Math.min(1, endT));
      const hw = (path.widthM / 2) * taper;
      const cx = spine.x + nrm.x * LINE_OFFSET_M;
      const cy = spine.y + nrm.y * LINE_OFFSET_M;
      const cz = spine.z + nrm.z * LINE_OFFSET_M;
      const l = pushVert(cx - side.x * hw, cy - side.y * hw, cz - side.z * hw, a);
      const r = pushVert(cx + side.x * hw, cy + side.y * hw, cz + side.z * hw, a);
      base.push(l, r);
      if (i > 0) {
        const pl = base[(i - 1) * 2];
        const pr = base[(i - 1) * 2 + 1];
        indices.push(pl, l, pr, pr, l, r);
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
  };
}
