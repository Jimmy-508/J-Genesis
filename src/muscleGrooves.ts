import * as THREE from 'three';
import { getSculptNeutralValue } from './sculptSchema';
import type { TemplateManifest } from './types';
import type { CreaseGuideGroove } from './creaseLines';

/**
 * Muscle grooves — guide input for the interior crease-line system.
 *
 * History: v1/v2 drew the abs/pec separation as a SEPARATE ribbon layer
 * (muscleLines.ts) floating over the skin. Jimmy's ruling (2026-12-31):
 * the ribbons + shadow bands read as stickers pasted onto the model —
 * ugly. The separation must come from the model's OWN interior-line
 * system (creaseLines.ts: the per-vertex `aCrease` metric rendered by the
 * inverted-hull outline pass), so the groove lines share the exact same
 * material, thickness uniform and threshold as every other interior line
 * (lip seam, garment rims, nose folds). One visual language; no layer,
 * no translucent patches, no shadow bands.
 *
 * What lives here is only the ANATOMY + STRENGTH side:
 * - Parametric groove paths over the torso (linea alba, tendinous
 *   grooves, semilunar edges, oblique "Apollo belt" lines, pec
 *   under-edge / female under-bust arcs) as smooth splines through
 *   anatomical control points — the same definitions the ribbon layer
 *   used, minus width/shadow (line width is the hull system's business).
 * - On every sculpt commit the paths are re-fitted to the CURRENT
 *   (post-sculpt) Body surface and handed to `refreshCreaseAttribute`
 *   as guide grooves: the crease computation stamps them into `aCrease`
 *   on the deformed geometry, under the same anchoring contract as the
 *   geometry-derived metric itself.
 * - Strength comes from the existing sculpt params (absSeparation /
 *   pecSeparation / obliques + muscleDefinition), attenuated by body fat
 *   with the same soften curve the sculpt engine uses: under high fat
 *   the grooves honestly fade instead of drawing a six-pack on a soft
 *   belly.
 * - The geometric morph deltas stay untouched: geometry carries volume,
 *   the crease system carries the separation read.
 */

export interface MuscleGrooveLandmarks {
  hipY: number;
  pelvisY: number;
  waistY: number;
  chestY: number;
  shoulderY: number;
  neckY: number;
}

export type MuscleGrooveGroupId = 'abs' | 'groove3' | 'obliques' | 'pecs';

export interface MuscleGroovePath {
  group: MuscleGrooveGroupId;
  /** Spline control points in torso space (x = lateral, y = height). */
  points: Array<[number, number]>;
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

const FRONT_Z_MIN = 0.012;
/** Stamp radius around a guide centreline (surface metres). */
export const GROOVE_RADIUS_M = 0.009;
/** Groups weaker than this stamp nothing at all. */
export const GROOVE_MIN_STRENGTH = 0.02;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Maps a 0..1 group strength to the peak `aCrease` value stamped at the
 * groove centreline. Calibrated against the shared interior-line
 * threshold (default 0.16, full hull expansion from threshold + 0.12):
 * a full-strength groove peaks at 0.75 — the same range as the strong
 * geometric folds (lip seam ≈ 0.8) — while a faint 0.2 strength peaks at
 * 0.31, just over the full-expansion point, so it reads as a hairline.
 */
export function grooveCreasePeak(strength: number): number {
  if (strength <= 0) return 0;
  return Math.min(1, 0.2 + 0.55 * clamp01(strength));
}

/**
 * Maps the existing sculpt params to groove strengths. `sculpt` values
 * are the raw 0..100 panel values; missing keys fall back to their schema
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

/** Resolves the boolean groove3 gate into a per-group strength record. */
export function resolveGroupStrengths(s: MuscleStrengths): Record<MuscleGrooveGroupId, number> {
  return {
    abs: s.abs,
    groove3: s.groove3 ? s.abs : 0,
    obliques: s.obliques,
    pecs: s.pecs,
  };
}

/**
 * Torso half-width in 2mm height buckets. The templates rest in an
 * A-pose: at torso heights the ARMS' front surfaces sit far lateral of
 * the torso (hands reach |x| ≈ 0.52 at waist height), so a plain max-|x|
 * profile measures the arms, not the torso — every width-scaled path
 * then lands on the arms. Per bucket, keep only the contiguous run of
 * front vertices that contains the centre: the torso front is one
 * continuous sheet through x≈0, while the arm runs are separated from
 * it by the armpit/side gap (> 25mm).
 */
export function buildTorsoWidthProfile(positions: Float32Array): Map<number, number> {
  const byBucket = new Map<number, number[]>();
  const n = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (z < FRONT_Z_MIN) continue;
    const key = Math.round(y / 0.002);
    const arr = byBucket.get(key);
    if (arr) arr.push(x);
    else byBucket.set(key, [x]);
  }
  const buckets = new Map<number, number>();
  for (const [key, xs] of byBucket) {
    xs.sort((a, b) => a - b);
    let mid = 0;
    let bd = Infinity;
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(xs[i]);
      if (d < bd) {
        bd = d;
        mid = i;
      }
    }
    let lo = mid;
    let hi = mid;
    while (lo > 0 && xs[lo] - xs[lo - 1] <= 0.025) lo--;
    while (hi < xs.length - 1 && xs[hi + 1] - xs[hi] <= 0.025) hi++;
    buckets.set(key, Math.max(Math.abs(xs[lo]), Math.abs(xs[hi])));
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
 * Builds the groove paths (spline control points) from the REST Body
 * geometry's width profile. The paths are anatomical definitions; the
 * surface fitting happens per-rebuild in buildMuscleGrooveGuides.
 */
export function buildMuscleGroovePaths(
  restPositions: Float32Array,
  lm: MuscleGrooveLandmarks,
  genderPreset: TemplateManifest['genderPreset']
): MuscleGroovePath[] {
  const female = genderPreset === 'female';
  const profile = buildTorsoWidthProfile(restPositions);
  const W = (y: number): number => torsoHalfWidthAt(profile, y);

  const paths: MuscleGroovePath[] = [];
  const addPath = (group: MuscleGrooveGroupId, points: Array<[number, number]>): void => {
    if (points.length >= 2) paths.push({ group, points });
  };

  const waist = lm.waistY;
  const chest = lm.chestY;
  const pelvis = lm.pelvisY;
  const absH = Math.max(0.05, chest - waist);

  // --- Linea alba: sternum base down the centre to just above the pubis.
  addPath('abs', [[0, chest - 0.012], [0, waist + absH * 0.45], [0, waist - 0.01], [0, pelvis + 0.038]]);

  // --- Tendinous grooves: shallow arcs across the rectus width (kept low
  // in the abdomen so the top groove never crowds the pec arcs).
  const groove = (group: MuscleGrooveGroupId, gy: number): void => {
    const w = W(gy) * 0.62;
    addPath(group, [
      [-w, gy - 0.0012],
      [-w * 0.5, gy + 0.0006],
      [0, gy + 0.0012],
      [w * 0.5, gy + 0.0006],
      [w, gy - 0.0012],
    ]);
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
      pts.push([s * W(y) * 0.6, y]);
    }
    addPath('abs', pts);
  }

  // --- Obliques: Apollo-belt V lines + one shorter parallel above.
  for (const s of [1, -1]) {
    addPath('obliques', [
      [s * W(chest - 0.055) * 0.93, chest - 0.055],
      [s * W(waist) * 0.78, waist + 0.01],
      [s * W(pelvis + 0.05) * 0.34, pelvis + 0.048],
    ]);
    addPath('obliques', [
      [s * W(chest - 0.028) * 0.97, chest - 0.028],
      [s * W(waist + 0.03) * 0.84, waist + 0.032],
      [s * W(pelvis + 0.08) * 0.44, pelvis + 0.082],
    ]);
  }

  // --- Chest: pec under-edge arcs + sternum midline (male), or softer
  // under-bust arcs (female; centred lower, following the bust underside).
  if (!female) {
    for (const s of [1, -1]) {
      addPath('pecs', [
        [s * 0.008, chest + 0.016],
        [s * W(chest - 0.01) * 0.38, chest - 0.006],
        [s * W(chest - 0.035) * 0.68, chest - 0.032],
        [s * W(chest - 0.055) * 0.9, chest - 0.052],
      ]);
    }
    addPath('pecs', [[0, chest + 0.052], [0, chest + 0.018], [0, chest - 0.012]]);
  } else {
    for (const s of [1, -1]) {
      addPath('pecs', [
        [s * 0.01, chest - 0.028],
        [s * W(chest - 0.055) * 0.4, chest - 0.058],
        [s * W(chest - 0.07) * 0.72, chest - 0.07],
        [s * W(chest - 0.075) * 0.92, chest - 0.066],
      ]);
    }
  }

  return paths;
}

/** Catmull-Rom spline through the control points, resampled uniformly by
 *  arc length (~5.5mm steps) so guide samples are evenly spaced. */
function sampleSpline(points: Array<[number, number]>): Array<[number, number]> {
  const P = [points[0], ...points, points[points.length - 1]];
  const dense: Array<[number, number]> = [];
  const SUB = 16;
  const cr = (a: number, b: number, c: number, d: number, t: number): number =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let s = 0; s < P.length - 3; s++) {
    for (let k = 0; k < SUB; k++) {
      const t = k / SUB;
      dense.push([
        cr(P[s][0], P[s + 1][0], P[s + 2][0], P[s + 3][0], t),
        cr(P[s][1], P[s + 1][1], P[s + 2][1], P[s + 3][1], t),
      ]);
    }
  }
  dense.push(points[points.length - 1]);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  }
  const total = cum[cum.length - 1];
  if (total < 1e-6) return dense.slice(0, 2);
  const count = Math.max(10, Math.min(72, Math.round(total / 0.0055)));
  const out: Array<[number, number]> = [];
  let seg = 1;
  for (let i = 0; i <= count; i++) {
    const target = (i / count) * total;
    while (seg < cum.length - 1 && cum[seg] < target) seg++;
    const segLen = cum[seg] - cum[seg - 1] || 1;
    const f = (target - cum[seg - 1]) / segLen;
    out.push([
      dense[seg - 1][0] + (dense[seg][0] - dense[seg - 1][0]) * f,
      dense[seg - 1][1] + (dense[seg][1] - dense[seg - 1][1]) * f,
    ]);
  }
  return out;
}

interface SurfaceFit {
  pos: THREE.Vector3;
  nrm: THREE.Vector3;
}

/**
 * Fits the groove paths to the CURRENT Body surface and returns them as
 * crease guide grooves for `refreshCreaseAttribute`. Each spline sample
 * is fitted by a Gaussian-weighted local plane over the nearby front
 * vertices — the spine keeps the spline's exact (x, y) and only the
 * surface height comes from the fit — so the guides hug the deformed
 * surface through any morph combination without tessellation jitter,
 * under the same contract the old ribbon layer used.
 */
export function buildMuscleGrooveGuides(
  body: { positions: Float32Array; normals: Float32Array },
  paths: MuscleGroovePath[],
  groupStrengths: Record<MuscleGrooveGroupId, number>
): CreaseGuideGroove[] {
  const P = body.positions;
  const N = body.normals;
  const vertCount = P.length / 3;

  // Front-vertex bucket grid (2cm cells over x/y) for local surface fits.
  const CELL = 0.02;
  const cellKey = (x: number, y: number): string => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < vertCount; i++) {
    if (P[i * 3 + 2] < FRONT_Z_MIN) continue;
    const k = cellKey(P[i * 3], P[i * 3 + 1]);
    const arr = grid.get(k);
    if (arr) arr.push(i);
    else grid.set(k, [i]);
  }

  const fitSurface = (tx: number, ty: number): SurfaceFit | null => {
    // Anisotropic candidate metric (x tight, y loose): at the torso's
    // edge the fit must prefer a same-column torso vertex over a
    // closer-in-y arm/shoulder vertex, or the path teleports onto the
    // arm (the v1 ribbon layer's defect).
    const cx = Math.floor(tx / CELL);
    const cy = Math.floor(ty / CELL);
    let wSum = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    // Weighted least-squares plane z = a*x + b*y + c over the candidates.
    let sxx = 0;
    let sxy = 0;
    let sx = 0;
    let syy = 0;
    let sy = 0;
    let sxz = 0;
    let syz = 0;
    let sz = 0;
    let nearest = -1;
    let nearestD2 = Infinity;
    let avgZ = 0;
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        const arr = grid.get(`${gx},${gy}`);
        if (!arr) continue;
        for (const i of arr) {
          const vx = P[i * 3];
          const vy = P[i * 3 + 1];
          const vz = P[i * 3 + 2];
          const dx = vx - tx;
          const dy = vy - ty;
          const d2 = (dx / 0.007) * (dx / 0.007) + (dy / 0.018) * (dy / 0.018);
          if (d2 < nearestD2) {
            nearestD2 = d2;
            nearest = i;
          }
          if (d2 > 4) continue;
          const w = Math.exp(-d2 / 2);
          wSum += w;
          nx += N[i * 3] * w;
          ny += N[i * 3 + 1] * w;
          nz += N[i * 3 + 2] * w;
          sxx += w * dx * dx;
          sxy += w * dx * dy;
          sx += w * dx;
          syy += w * dy * dy;
          sy += w * dy;
          sxz += w * dx * vz;
          syz += w * dy * vz;
          sz += w * vz;
          avgZ += vz * w;
        }
      }
    }
    if (nearest >= 0 && wSum >= 0.5) {
      // Solve the 3x3 normal equations (centred on the sample, so the
      // plane's value at (tx, ty) is the intercept). The spine keeps the
      // spline's exact (x, y) — only the surface height comes from the
      // fit — so designed paths stay smooth instead of wobbling with the
      // mesh's irregular vertex distribution.
      avgZ /= wSum;
      const m00 = sxx + 1e-9;
      const m01 = sxy;
      const m02 = sx;
      const m11 = syy + 1e-9;
      const m12 = sy;
      const m22 = wSum;
      const det =
        m00 * (m11 * m22 - m12 * m12) - m01 * (m01 * m22 - m12 * m02) + m02 * (m01 * m12 - m11 * m02);
      let zFit = avgZ;
      if (Math.abs(det) > 1e-10 * wSum * wSum * wSum) {
        const c =
          (sxz * (m01 * m12 - m11 * m02) + syz * (m01 * m02 - m00 * m12) + sz * (m00 * m11 - m01 * m01)) / det;
        // Safety clamp: at the silhouette edge the candidate set is
        // one-sided and the plane can extrapolate metres off the body
        // (near-singular system). The true surface height at the sample
        // stays within a few mm of the local weighted average — accept
        // the plane only inside that envelope.
        if (Number.isFinite(c) && Math.abs(c - avgZ) <= 0.006) zFit = c;
      }
      const pos = new THREE.Vector3(tx, ty, zFit);
      const nrm = new THREE.Vector3(nx, ny, nz);
      if (nrm.lengthSq() < 1e-8) nrm.set(0, 0, 1);
      return { pos, nrm: nrm.normalize() };
    }
    // Sparse region (surface curving away at the silhouette edge): snap
    // to the nearest front vertex ONLY if it is genuinely close —
    // otherwise drop the sample and let the path bridge the gap. A far
    // fallback is how the old layer streaked lines onto the arms.
    if (nearest >= 0 && nearestD2 <= 9) {
      const dx = P[nearest * 3] - tx;
      const dy = P[nearest * 3 + 1] - ty;
      if (dx * dx + dy * dy <= 0.022 * 0.022) {
        const pos = new THREE.Vector3(P[nearest * 3], P[nearest * 3 + 1], P[nearest * 3 + 2]);
        const nrm = new THREE.Vector3(N[nearest * 3], N[nearest * 3 + 1], N[nearest * 3 + 2]);
        if (nrm.lengthSq() < 1e-8) nrm.set(0, 0, 1);
        return { pos, nrm: nrm.normalize() };
      }
    }
    return null;
  };

  const guides: CreaseGuideGroove[] = [];
  for (const path of paths) {
    const strength = groupStrengths[path.group] ?? 0;
    if (strength < GROOVE_MIN_STRENGTH) continue;
    const samples = sampleSpline(path.points);
    const fits: SurfaceFit[] = [];
    for (const [x, y] of samples) {
      const f = fitSurface(x, y);
      if (f) fits.push(f);
    }
    if (fits.length < 3) continue;
    // One light smoothing pass over the fitted spine (endpoints fixed):
    // candidate sets change discretely along the path, and this irons
    // the remaining sub-mm steps without leaving the surface.
    for (let i = 1; i < fits.length - 1; i++) {
      fits[i].pos
        .multiplyScalar(0.5)
        .addScaledVector(fits[i - 1].pos, 0.25)
        .addScaledVector(fits[i + 1].pos, 0.25);
    }
    const points = new Float32Array(fits.length * 3);
    for (let i = 0; i < fits.length; i++) {
      points[i * 3] = fits[i].pos.x;
      points[i * 3 + 1] = fits[i].pos.y;
      points[i * 3 + 2] = fits[i].pos.z;
    }
    guides.push({ points, strength: grooveCreasePeak(strength), radiusM: GROOVE_RADIUS_M });
  }
  return guides;
}
