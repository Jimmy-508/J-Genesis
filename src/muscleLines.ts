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
 *   female under-bust arcs) as smooth splines through anatomical control
 *   points.
 * - The ribbon geometry is rebuilt from the CURRENT (post-sculpt) Body
 *   positions + normals on every sculpt change: each spline sample is
 *   fitted to the surface by a Gaussian-weighted average of the nearby
 *   front vertices, so the lines hug the surface through any morph
 *   combination without tessellation jitter.
 * - Skinning attributes are copied from each sample's nearest vertex and
 *   the mesh is bound to the Body skeleton, so poses carry the lines with
 *   the torso.
 * - Strength comes from the existing sculpt params (absSeparation /
 *   pecSeparation / obliques + muscleDefinition), attenuated by body fat
 *   with the same soften curve the sculpt engine uses: under high fat the
 *   lines honestly fade instead of drawing a six-pack on a soft belly.
 * - The geometric morph deltas stay untouched: geometry carries volume,
 *   the ink carries the separation read.
 *
 * v2 (2026-12-31, Jimmy: v1 read as cheap scratches — equal width, too
 * thin, micro-jitter from anchor snapping):
 * - BRUSH PROFILE: every stroke's width follows a brush taper (points at
 *   both ends, fullest mid-stroke) and the base widths grow one grade.
 * - SHADOW SHAPES: groove lines (abs tendinous grooves) and the pec /
 *   under-bust arcs carry a cel shadow band on their lower side — the
 *   separation reads as line + shadow, not a lone scratch. The band uses
 *   a warm skin-shadow tone with a clean inner edge under the ink and an
 *   alpha falloff toward its outer edge.
 * - SMOOTH PATHS: spines are Catmull-Rom splines through the anatomical
 *   control points, fitted to the surface by local weighted averaging —
 *   no per-vertex chaining, so the mesh-grid quantisation jitter is gone.
 * - INK COLOUR: deep brown-black (MUSCLE_INK_COLOR), the same ink family
 *   as the cel eyelashes (0x11141c).
 * - The face is NOT part of this layer (facial crease noise belongs to
 *   the interior crease-line system, a separate concern).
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
  /** Spline control points in torso space (x = lateral, y = height). */
  points: Array<[number, number]>;
  /** Full ribbon width in metres at the stroke's widest (brush profile peak). */
  widthM: number;
  /** True for groove / under-edge lines that carry a cel shadow band. */
  shadow: boolean;
}

export interface MuscleLineGeometryData {
  positions: Float32Array;
  indices: Uint32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

export interface MuscleLineShadowData extends MuscleLineGeometryData {
  /** RGBA per vertex (shadow tone + across-band alpha profile). */
  colors: Float32Array;
}

export interface MuscleLineBuildResult {
  lines: MuscleLineGeometryData;
  shadows: MuscleLineShadowData;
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

/** Deep brown-black ink, same family as the cel eyelash ink (0x11141c). */
export const MUSCLE_INK_COLOR = 0x171310;
/** Warm skin-shadow tone for the cel shadow bands (linear-ish RGB 0..1). */
export const MUSCLE_SHADOW_RGB: readonly [number, number, number] = [0.4, 0.25, 0.17];

const LINE_OFFSET_M = 0.0016;
const SHADOW_OFFSET_M = 0.0011;
const FRONT_Z_MIN = 0.012;
/** v2 brush grade: base stroke widths grow ~45% over the v1 scratch lines. */
const BRUSH_WIDTH_SCALE = 1.45;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(a: number, b: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/**
 * Brush width profile along a stroke: true points at both ends, swelling
 * to full width mid-stroke (a slight mid swell keeps long strokes from
 * reading as uniform tubes). t is the normalised arc-length position.
 */
export function brushProfile(t: number): number {
  const taper = smoothstep(0, 0.2, t) * (1 - smoothstep(0.8, 1, t));
  return Math.max(0.04, Math.pow(taper, 0.75) * (0.86 + 0.14 * Math.sin(Math.PI * t)));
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

/**
 * Torso half-width in 2mm height buckets. The templates rest in an
 * A-pose: at torso heights the ARMS' front surfaces sit far lateral of
 * the torso (hands reach |x| ≈ 0.52 at waist height), so a plain max-|x|
 * profile measures the arms, not the torso — every width-scaled path
 * then lands on the arms (v1's paths spanned ±0.46 in bind space; the
 * defect was only masked by v1's thin scratch lines). Per bucket, keep
 * only the contiguous run of front vertices that contains the centre:
 * the torso front is one continuous sheet through x≈0, while the arm
 * runs are separated from it by the armpit/side gap (> 25mm).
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
 * Builds the line paths (spline control points) from the REST Body
 * geometry's width profile. The paths are anatomical definitions; the
 * surface fitting happens per-rebuild in buildMuscleLineGeometry.
 */
export function buildMuscleLinePaths(
  restPositions: Float32Array,
  lm: MuscleLineLandmarks,
  genderPreset: TemplateManifest['genderPreset']
): MuscleLinePath[] {
  const female = genderPreset === 'female';
  const profile = buildTorsoWidthProfile(restPositions);
  const W = (y: number): number => torsoHalfWidthAt(profile, y);

  const paths: MuscleLinePath[] = [];
  const addPath = (
    group: MuscleLineGroupId,
    points: Array<[number, number]>,
    widthM: number,
    shadow: boolean
  ): void => {
    if (points.length >= 2) {
      paths.push({ group, points, widthM: widthM * BRUSH_WIDTH_SCALE, shadow });
    }
  };

  const waist = lm.waistY;
  const chest = lm.chestY;
  const pelvis = lm.pelvisY;
  const absH = Math.max(0.05, chest - waist);

  // --- Linea alba: sternum base down the centre to just above the pubis.
  addPath('abs', [[0, chest - 0.012], [0, waist + absH * 0.45], [0, waist - 0.01], [0, pelvis + 0.038]], 0.0026, false);

  // --- Tendinous grooves: shallow arcs across the rectus width (kept low
  // in the abdomen so the top groove never crowds the pec arcs). Each
  // carries a cel shadow band on its lower side.
  const groove = (group: MuscleLineGroupId, gy: number): void => {
    const w = W(gy) * 0.62;
    addPath(
      group,
      [
        [-w, gy - 0.0012],
        [-w * 0.5, gy + 0.0006],
        [0, gy + 0.0012],
        [w * 0.5, gy + 0.0006],
        [w, gy - 0.0012],
      ],
      0.003,
      true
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
      pts.push([s * W(y) * 0.6, y]);
    }
    addPath('abs', pts, 0.0024, false);
  }

  // --- Obliques: Apollo-belt V lines + one shorter parallel above.
  for (const s of [1, -1]) {
    addPath(
      'obliques',
      [
        [s * W(chest - 0.055) * 0.93, chest - 0.055],
        [s * W(waist) * 0.78, waist + 0.01],
        [s * W(pelvis + 0.05) * 0.34, pelvis + 0.048],
      ],
      0.0028,
      false
    );
    addPath(
      'obliques',
      [
        [s * W(chest - 0.028) * 0.97, chest - 0.028],
        [s * W(waist + 0.03) * 0.84, waist + 0.032],
        [s * W(pelvis + 0.08) * 0.44, pelvis + 0.082],
      ],
      0.0022,
      false
    );
  }

  // --- Chest: pec under-edge arcs + sternum midline (male), or softer
  // under-bust arcs (female; centred lower, following the bust underside).
  // The arcs carry a cel shadow band on their lower side.
  if (!female) {
    for (const s of [1, -1]) {
      addPath(
        'pecs',
        [
          [s * 0.008, chest + 0.016],
          [s * W(chest - 0.01) * 0.38, chest - 0.006],
          [s * W(chest - 0.035) * 0.68, chest - 0.032],
          [s * W(chest - 0.055) * 0.9, chest - 0.052],
        ],
        0.003,
        true
      );
    }
    addPath('pecs', [[0, chest + 0.052], [0, chest + 0.018], [0, chest - 0.012]], 0.0024, false);
  } else {
    for (const s of [1, -1]) {
      addPath(
        'pecs',
        [
          [s * 0.01, chest - 0.028],
          [s * W(chest - 0.055) * 0.4, chest - 0.058],
          [s * W(chest - 0.07) * 0.72, chest - 0.07],
          [s * W(chest - 0.075) * 0.92, chest - 0.066],
        ],
        0.0026,
        true
      );
    }
  }

  return paths;
}

/** Catmull-Rom spline through the control points, resampled uniformly by
 *  arc length (~5.5mm steps) so the brush profile parameter is even. */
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
  /** Nearest body vertex (skin attribute source). */
  anchor: number;
}

/**
 * Rebuilds the ink ribbons + shadow bands from the CURRENT Body arrays.
 * Each spline sample is fitted to the surface by a Gaussian-weighted
 * average of nearby front vertices (positions AND normals), which removes
 * the tessellation quantisation that made v1 lines jitter; skinning is
 * copied from each sample's nearest vertex so poses carry the layer.
 */
export function buildMuscleLineGeometry(
  body: {
    positions: Float32Array;
    normals: Float32Array;
    skinIndex: Uint16Array | Uint32Array | null;
    skinWeight: Float32Array | null;
  },
  paths: MuscleLinePath[]
): MuscleLineBuildResult {
  const P = body.positions;
  const N = body.normals;
  const vertCount = P.length / 3;

  // Front-vertex bucket grid (2cm cells over x/y) for local surface fits.
  const CELL = 0.02;
  const cellKey = (x: number, y: number): string => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const grid = new Map<string, number[]>();
  const frontIdx: number[] = [];
  for (let i = 0; i < vertCount; i++) {
    if (P[i * 3 + 2] < FRONT_Z_MIN) continue;
    frontIdx.push(i);
    const k = cellKey(P[i * 3], P[i * 3 + 1]);
    const arr = grid.get(k);
    if (arr) arr.push(i);
    else grid.set(k, [i]);
  }

  const fitSurface = (tx: number, ty: number): SurfaceFit | null => {
    // Anisotropic candidate metric (x tight, y loose — the same preference
    // the v1 anchor search used): at the torso's edge the fit must prefer
    // a same-column torso vertex over a closer-in-y arm/shoulder vertex,
    // or the strip teleports onto the arm and posing drags it to the hand.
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
      return { pos, nrm: nrm.normalize(), anchor: nearest };
    }
    // Sparse region (surface curving away at the silhouette edge): snap to
    // the nearest front vertex ONLY if it is genuinely close — otherwise
    // drop the sample and let the strip bridge the gap. A far fallback is
    // how v2's first cut streaked lines onto the arms.
    if (nearest >= 0 && nearestD2 <= 9) {
      const dx = P[nearest * 3] - tx;
      const dy = P[nearest * 3 + 1] - ty;
      if (dx * dx + dy * dy <= 0.022 * 0.022) {
        const pos = new THREE.Vector3(P[nearest * 3], P[nearest * 3 + 1], P[nearest * 3 + 2]);
        const nrm = new THREE.Vector3(N[nearest * 3], N[nearest * 3 + 1], N[nearest * 3 + 2]);
        if (nrm.lengthSq() < 1e-8) nrm.set(0, 0, 1);
        return { pos, nrm: nrm.normalize(), anchor: nearest };
      }
    }
    return null;
  };

  const linePos: number[] = [];
  const lineIdx: number[] = [];
  const lineSkinI: number[] = [];
  const lineSkinW: number[] = [];
  const shPos: number[] = [];
  const shIdx: number[] = [];
  const shSkinI: number[] = [];
  const shSkinW: number[] = [];
  const shCol: number[] = [];

  const pushSkin = (skinI: number[], skinW: number[], anchor: number): void => {
    if (body.skinIndex && body.skinWeight) {
      for (let k = 0; k < 4; k++) {
        skinI.push(body.skinIndex[anchor * 4 + k]);
        skinW.push(body.skinWeight[anchor * 4 + k]);
      }
    } else {
      skinI.push(0, 0, 0, 0);
      skinW.push(1, 0, 0, 0);
    }
  };

  const down = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();

  for (const path of paths) {
    const samples = sampleSpline(path.points);
    const fits: SurfaceFit[] = [];
    for (const [x, y] of samples) {
      const f = fitSurface(x, y);
      if (f) fits.push(f);
    }
    if (fits.length < 3) continue;
    // One light smoothing pass over the fitted spine (endpoints fixed):
    // candidate sets change discretely along the path, and this irons the
    // remaining sub-mm steps without leaving the surface (the normal
    // offset keeps the ribbon seated).
    for (let i = 1; i < fits.length - 1; i++) {
      fits[i].pos
        .multiplyScalar(0.5)
        .addScaledVector(fits[i - 1].pos, 0.25)
        .addScaledVector(fits[i + 1].pos, 0.25);
    }
    const n = fits.length;
    const lineBase = linePos.length / 3;
    const shBase = shPos.length / 3;
    for (let i = 0; i < n; i++) {
      const fit = fits[i];
      const t = i / (n - 1);
      const prof = brushProfile(t);
      const hw = (path.widthM / 2) * prof;
      const prev = fits[Math.max(0, i - 1)];
      const next = fits[Math.min(n - 1, i + 1)];
      tan.subVectors(next.pos, prev.pos);
      if (tan.lengthSq() < 1e-10) tan.set(0, 1, 0);
      tan.normalize();
      side.crossVectors(fit.nrm, tan);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      const cx = fit.pos.x + fit.nrm.x * LINE_OFFSET_M;
      const cy = fit.pos.y + fit.nrm.y * LINE_OFFSET_M;
      const cz = fit.pos.z + fit.nrm.z * LINE_OFFSET_M;
      linePos.push(cx - side.x * hw, cy - side.y * hw, cz - side.z * hw);
      pushSkin(lineSkinI, lineSkinW, fit.anchor);
      linePos.push(cx + side.x * hw, cy + side.y * hw, cz + side.z * hw);
      pushSkin(lineSkinI, lineSkinW, fit.anchor);
      if (i > 0) {
        const pl = lineBase + (i - 1) * 2;
        const pr = pl + 1;
        const l = lineBase + i * 2;
        const r = l + 1;
        lineIdx.push(pl, l, pr, pr, l, r);
      }
      if (path.shadow) {
        // Surface-projected world-down: the band hangs on the line's lower
        // side. Inner edge tucks just under the ink (clean edge), outer
        // edge fades out through the vertex alpha.
        down.set(0, -1, 0).addScaledVector(fit.nrm, -fit.nrm.y);
        if (down.lengthSq() < 0.04) down.set(0, -1, 0);
        down.normalize();
        const innerOff = hw * 0.45;
        const shadowW = path.widthM * 1.6 * (0.3 + 0.7 * prof);
        const bx = fit.pos.x + fit.nrm.x * SHADOW_OFFSET_M;
        const by = fit.pos.y + fit.nrm.y * SHADOW_OFFSET_M;
        const bz = fit.pos.z + fit.nrm.z * SHADOW_OFFSET_M;
        shPos.push(bx + down.x * innerOff, by + down.y * innerOff, bz + down.z * innerOff);
        pushSkin(shSkinI, shSkinW, fit.anchor);
        shCol.push(MUSCLE_SHADOW_RGB[0], MUSCLE_SHADOW_RGB[1], MUSCLE_SHADOW_RGB[2], 0.8);
        shPos.push(
          bx + down.x * (innerOff + shadowW),
          by + down.y * (innerOff + shadowW),
          bz + down.z * (innerOff + shadowW)
        );
        pushSkin(shSkinI, shSkinW, fit.anchor);
        shCol.push(MUSCLE_SHADOW_RGB[0], MUSCLE_SHADOW_RGB[1], MUSCLE_SHADOW_RGB[2], 0);
        if (i > 0) {
          const pl = shBase + (i - 1) * 2;
          const pr = pl + 1;
          const l = shBase + i * 2;
          const r = l + 1;
          shIdx.push(pl, l, pr, pr, l, r);
        }
      }
    }
  }

  return {
    lines: {
      positions: new Float32Array(linePos),
      indices: new Uint32Array(lineIdx),
      skinIndex: new Uint16Array(lineSkinI),
      skinWeight: new Float32Array(lineSkinW),
    },
    shadows: {
      positions: new Float32Array(shPos),
      indices: new Uint32Array(shIdx),
      skinIndex: new Uint16Array(shSkinI),
      skinWeight: new Float32Array(shSkinW),
      colors: new Float32Array(shCol),
    },
  };
}
