import * as THREE from 'three';
import type { SkullFitMetrics } from './hairLibrary';
import { HAIR_CLUMP_RECIPES } from './hairRecipes';
import type { HairStyleId } from './types';

/**
 * Solid-clump hair engine (Jimmy ruling 2026-12-31: ALL hairstyles are
 * rebuilt on this mechanism; the ribbon system in hairLibrary.ts is
 * retired).
 *
 * Why clumps: Jimmy's live verdict on the ribbon system was 「像西瓜皮」 —
 * the defects are structural to ribbons + base shell: an equal-thickness
 * shell reads as a watermelon rind, ~190 parallel narrow ribbons read as
 * stripes, shell rim + ribbon rows form horizontal seam bands, and ribbon
 * tips end in an equidistant row of teeth. The clump mechanism (figurine /
 * anime-figure approach) replaces it outright:
 *
 * - NO base shell, NO ribbons. A hairstyle is ~60–105 chunky SOLID clumps:
 *   each is a swept volume with a teardrop-hexagon cross-section — thick at
 *   the root, tapering along its length, ending in a true point.
 * - Coverage comes from the clumps themselves: wide roots are planted
 *   slightly inside the skull and overlap their neighbours. The crown is a
 *   SINGLE layer (Jimmy ruling 2026-12-31): the old stacked whorl plug
 *   read as a coconut-tree / bun bump on top, so it is gone. The single
 *   layer must still not read as a CAP (Jimmy 2026-12-31, second ruling:
 *   頭頂花椰菜）: crown roots spread over a small disc instead of one
 *   convergence point, crown bodies are wide and thin with a low,
 *   gradually-descending loft profile, and crown tips FLOW long into the
 *   fringe / side / back zones (direction-graded, widely scattered) so
 *   there is no tip ring, no boundary edge and no radial groove fan.
 * - Every clump differs in width, thickness, length, sweep and shade
 *   (fixed-seed PRNG per recipe): no repeated spacing, no teeth row, no
 *   seam ring — root polar angles are staggered per clump.
 * - Medium/long styles leave the skull surface: after the surface tip a
 *   clump may DROP — fall vertically with an inward pull (bob hem curl)
 *   and an optional lateral wave (long-wave). The drop is part of the same
 *   swept volume, never a separate pasted-on piece.
 *
 * A hairstyle = a RECIPE (see hairRecipes.ts): flow field per zone
 * (fringe / crown / side / rear-side / back rows / nape point),
 * per-zone base lengths, parting position, clump width/density character.
 * On top of the recipe sit four USER parameters (appearance, 0..100,
 * 50 = neutral) — Jimmy's ruling: 瀏海、側髮、後髮 length and 髮量 must be
 * user-adjustable:
 *
 * - Length scale curve (per zone): s(p) = 0.45 + (p/100) * 1.10, so
 *   p=0 -> 0.45x (明顯短）, p=50 -> 1.00x (recipe base length),
 *   p=100 -> 1.55x （明顯長）. The scale multiplies the root->tip ARC of
 *   the zone's clumps. Each zone has a polar cap for the SCALED tip
 *   (fringe FRINGE_PHI_CAP — the lower eyelid, see below; side 2.15; back
 *   2.42); arc length that would exceed the cap converts into drop length
 *   instead (x0.9 * skull ry), so "longer" on a long style means the hem
 *   falls further. A recipe's own phiCap only clamps the UNSCALED base
 *   tip, so neutral (50) rendering is never changed by the slider caps.
 * - Fringe reach (Jimmy ruling 2026-12-31): the old brow-line clamp
 *   (1.53 rad, "never over the eyes") is abolished — at fringeLength=100
 *   the tips must be able to fall to the LOWER EYELID. FRINGE_PHI_CAP
 *   (1.75 rad) is that polar angle on the standard skull fit
 *   (eyeLowerY = centre.y - 0.019 -> phi ~= 1.75).
 * - Volume: clump-count multiplier 0.72 + (v/100) * 0.56 (0 -> 0.72x,
 *   50 -> 1.00x, 100 -> 1.28x) and width multiplier
 *   0.85 + (v/100) * 0.30.
 * - Crown tips are not user-scaled: they are the top mass flow, not a
 *   hemline. The three length parameters govern the three hemlines
 *   Jimmy named: fringe, sides, back.
 *
 * Deterministic: fixed seed per recipe, same (recipe, params, fit) ->
 * same geometry, so slider drags rebuild identically and files round-trip.
 */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic PRNG (mulberry32) — same discipline as hairLibrary. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ================= User parameters ================= */

export interface HairParams {
  fringeLength: number; // 0..100, 50 neutral — 瀏海長度
  sideLength: number;   // 0..100, 50 neutral — 側髮長度
  backLength: number;   // 0..100, 50 neutral — 後髮長度
  volume: number;       // 0..100, 50 neutral — 髮量
}

export const NEUTRAL_HAIR_PARAMS: HairParams = {
  fringeLength: 50,
  sideLength: 50,
  backLength: 50,
  volume: 50,
};

export function normalizeHairParams(raw?: Partial<HairParams> | null): HairParams {
  const one = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), 0, 100) : 50;
  return {
    fringeLength: one(raw?.fringeLength),
    sideLength: one(raw?.sideLength),
    backLength: one(raw?.backLength),
    volume: one(raw?.volume),
  };
}

/** Extracts engine params from an AppearanceSettings-shaped record (the
 *  appearance fields carry the hair* prefix; the engine uses short names). */
export function hairParamsFromAppearance(
  app:
    | {
        hairFringeLength?: number;
        hairSideLength?: number;
        hairBackLength?: number;
        hairVolume?: number;
      }
    | null
    | undefined
): HairParams {
  if (!app) return { ...NEUTRAL_HAIR_PARAMS };
  return normalizeHairParams({
    fringeLength: app.hairFringeLength,
    sideLength: app.hairSideLength,
    backLength: app.hairBackLength,
    volume: app.hairVolume,
  });
}

/** Length scale curve: 0 -> 0.45x, 50 -> 1.00x, 100 -> 1.55x. */
export function hairLengthScale(p: number): number {
  return 0.45 + (clamp(p, 0, 100) / 100) * 1.1;
}

/** Volume -> clump count multiplier: 0 -> 0.72x, 50 -> 1.00x, 100 -> 1.28x. */
export function hairVolumeCountMul(v: number): number {
  return 0.72 + (clamp(v, 0, 100) / 100) * 0.56;
}

/** Volume -> clump width multiplier: 0 -> 0.85x, 50 -> 1.00x, 100 -> 1.15x. */
export function hairVolumeWidthMul(v: number): number {
  return 0.85 + (clamp(v, 0, 100) / 100) * 0.3;
}

/**
 * Polar cap for the SCALED fringe tip = the lower eyelid (Jimmy ruling
 * 2026-12-31: fringe at 100% reaches the lower edge of the eyes; the old
 * brow-line avoidance clamp is abolished). On the standard skull fit the
 * lower eyelid sits at centre.y - 0.019, which is phi ~= 1.75 at the tip
 * loft. The recipe-level FringeRecipe.phiCap still clamps the unscaled
 * base tip, so neutral-50 rendering is unaffected.
 */
export const FRINGE_PHI_CAP = 1.75;

/* ================= Recipe types ================= */

export type FringeMode = 'separated' | 'swept' | 'curtain' | 'tousled';

export interface FringeRecipe {
  mode: FringeMode;
  count: number;
  rootPhi: number;
  rootStagger: number; // alternate-root polar offset (breaks root bands)
  rootJitter: number;
  thetaSpan: number;   // root azimuth half-span for separated/tousled/curtain
  thetaJitter: number;
  /** Tip polar angle at the distribution centre (separated/curtain: u=part). */
  tipCenter: number;
  /** Tip polar angle at the distribution edge. */
  tipEdge: number;
  tipPow: number;      // grading exponent across the distribution
  tipFloor: number;    // tips never shorter than this phi
  phiCap: number;      // ceiling for the UNSCALED base tip (recipe character);
                       // the scaled slider reach is capped by FRINGE_PHI_CAP
  scatter: number;     // ± tip scatter (full (rng-0.5) range)
  sweepBase: number;   // azimuth drift at centre
  sweepSlope: number;  // azimuth drift change per unit u (or per reach)
  width: number;
  widthEdge: number;
  widthJitter: number;
  thick: number;
  loft: number;
  loftJitter: number;
  shade: number;
  /** Extra vertical fall (m) for outer face-framing strands, at scale 1. */
  sideDrop: number;
}

export interface CrownRecipe {
  count: number;
  rootPhi: number;
  /** Per-clump root polar stagger (k % 3 steps): roots spread over a small
   *  disc instead of converging on ONE pole point — a single convergence
   *  point is what made the crown read as a pumpkin stem / cauliflower. */
  rootStagger: number;
  rootJitter: number;
  thetaOffset: number;
  /** ABSOLUTE tip polar angles by direction: front / side / back. Crown
   *  tips FLOW into the neighbouring zones (fringe / side / back roots
   *  start at phi 0.38–0.5, so tips at 1.1–1.55 cross the old crown
   *  boundary and interleave with those zones) — the previous design ended
   *  every tip on one ring at phi ~0.74–1.08, which drew a visible cap
   *  boundary around a raised dome (Jimmy 2026-12-31: 頭頂花椰菜）. */
  tipFront: number;
  tipSide: number;
  tipBack: number;
  scatter: number;
  swirl: number;    // consistent tangential drift (whorl flow)
  swirlJitter: number;
  width: number;
  widthJitter: number;
  thick: number;
  loft: number;
  /** Crown loft profile: the third control point rides at loft -
   *  loftMidDrop and the tip settles at loftTip (~on the skull), so the
   *  clump DESCENDS gradually along its whole length instead of bulging at
   *  peak loft and diving at the end — no dome, silhouette stays one
   *  continuous arc with the neighbouring zones. */
  loftMidDrop: number;
  loftTip: number;
  shade: number;
}

export interface SideRecipe {
  count: number; // per side, including the sideburn clump (j = 0)
  rootTheta: number;
  thetaSpan: number;
  rootPhi: number;
  rootStagger: number;
  rootJitter: number;
  tipFront: number;
  tipBack: number;
  sideburnTip: number;
  scatter: number;
  driftBase: number;
  driftSlope: number;
  width: number;
  sideburnWidth: number;
  widthJitter: number;
  thick: number;
  loft: number;
  shade: number;
  /** Vertical fall (m) at scale 1: front-most / back-most grading. */
  dropFront: number;
  drop: number;
}

export interface RearSideRecipe {
  count: number; // per side
  thetaStart: number;
  thetaStep: number;
  rootPhiStart: number;
  rootPhiStep: number;
  tipBase: number;
  tipStep: number;
  scatter: number;
  drift: number;
  width: number;
  widthJitter: number;
  thick: number;
  loft: number;
  shade: number;
}

export interface BackRecipe {
  upCount: number;
  upSpan: number;
  upRootPhi: number;
  upRootStagger: number;
  upTip: number;
  upTipCenterBonus: number;
  upScatter: number;
  upDrift: number;
  lowCount: number;
  lowSpan: number;
  lowRootPhi: number;
  lowTipCenter: number;
  lowTipEdge: number;
  lowScatter: number;
  lowTipFloor: number;
  lowTipCap: number; // recipe-level cap on the base tip (before user scaling)
  width: number;
  lowWidth: number;
  widthJitter: number;
  thick: number;
  lowThick: number;
  loft: number;
  lowLoft: number;
  shade: number;
  lowShade: number;
  /** Vertical fall (m) of the lower row at scale 1 (long styles). */
  drop: number;
  napePoint: boolean;
  napeRootPhi: number;
  napeTip: number;
  napeWidth: number;
}

export interface ClumpRecipe {
  seed: number;
  /** Parting position in u units (-1..1); 0 = centre. Fringe roots bias
   *  toward the part and the sweep field flips across it. */
  part: number;
  fringe: FringeRecipe;
  crown: CrownRecipe;
  side: SideRecipe;
  rearSide: RearSideRecipe;
  back: BackRecipe;
  /** Inward pull (m) across any drop — bob hem curl. */
  dropInward: number;
  /** Lateral wave on dropped clumps (long-wave). */
  waveAmp: number;
  waveFreq: number;
  widthMul: number;
  thickMul: number;
  shadeJitter: number;
}

/* ================= Clump geometry ================= */

interface ClumpSpec {
  theta0: number;
  phi0: number;
  dTheta: number;
  phi1: number;
  halfWidth: number;
  halfThick: number;
  peakLoft: number;
  /** Optional explicit loft profile [root, peak, mid, tip] for the four
   *  centreline control points; default derives from peakLoft. The crown
   *  uses it to hug the skull with a gradual descent (anti-dome). */
  loftProfile?: [number, number, number, number];
  shadeMul: number;
  dropLen: number;
  dropInward: number;
  waveAmp: number;
  waveFreq: number;
  wavePhase: number;
}

const RING_SIDES = 6; // teardrop hexagon cross-section
const RING_COUNT = 7; // stations along the clump before the apex

function appendClump(
  spec: ClumpSpec,
  skullPt: (theta: number, phi: number, loft: number) => THREE.Vector3,
  skullCenter: THREE.Vector3,
  outPos: number[],
  outCol: number[],
  outIdx: number[]
): void {
  const startVert = outPos.length / 3;

  // Centreline: root embedded just under the surface, body riding proud at
  // peakLoft, tip settling back toward the head so the point lands ON the
  // hair mass instead of floating off it. With a drop, two more control
  // points leave the surface and fall vertically (inward pull + wave).
  const lofts = spec.loftProfile ?? [0.992, spec.peakLoft, spec.peakLoft - 0.018, 1.018];
  const ctrl: THREE.Vector3[] = [];
  const spans = [0, 0.38, 0.72, 1];
  for (let i = 0; i < 4; i++) {
    const t = spans[i];
    ctrl.push(
      skullPt(
        spec.theta0 + spec.dTheta * t,
        spec.phi0 + (spec.phi1 - spec.phi0) * t,
        lofts[i]
      )
    );
  }
  if (spec.dropLen > 0.001) {
    const tip = ctrl[3];
    const inw = new THREE.Vector3(skullCenter.x - tip.x, 0, skullCenter.z - tip.z);
    if (inw.lengthSq() < 1e-8) inw.set(0, 0, -1);
    inw.normalize();
    const sideDir = new THREE.Vector3(-inw.z, 0, inw.x);
    const p4 = tip
      .clone()
      .addScaledVector(inw, spec.dropInward * 0.45)
      .addScaledVector(sideDir, Math.sin(spec.wavePhase) * spec.waveAmp * 0.55);
    p4.y -= spec.dropLen * 0.45;
    const p5 = tip
      .clone()
      .addScaledVector(inw, spec.dropInward)
      .addScaledVector(sideDir, Math.sin(spec.wavePhase + spec.waveFreq * 1.9) * spec.waveAmp);
    p5.y -= spec.dropLen;
    ctrl.push(p4, p5);
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const outDir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const v = new THREE.Vector3();

  // Rings up to t=0.93, then a single apex vertex at t=1 (a true point).
  for (let s = 0; s < RING_COUNT; s++) {
    const t = (s / (RING_COUNT - 1)) * 0.93;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();
    outDir.copy(pt).sub(skullCenter);
    outDir.addScaledVector(tan, -outDir.dot(tan));
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, 1);
    outDir.normalize();
    side.crossVectors(tan, outDir).normalize();

    // Chunky profile: stays near full until ~60% then tapers fast to the tip.
    const prof = Math.pow(1 - t, 0.45);
    const hw = spec.halfWidth * prof;
    const ht = spec.halfThick * prof;

    for (let k = 0; k < RING_SIDES; k++) {
      const ang = (k / RING_SIDES) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Teardrop: fuller on the outside (+out), flatter against the head.
      const outScale = sa > 0 ? 1.12 : 0.78;
      v.copy(pt)
        .addScaledVector(side, ca * hw)
        .addScaledVector(outDir, sa * ht * outScale);
      outPos.push(v.x, v.y, v.z);
      const shade =
        clamp(
          (0.52 + (1.0 - 0.52) * t) * spec.shadeMul * (0.92 + 0.14 * Math.max(0, sa)),
          0.34,
          1.2
        );
      outCol.push(shade, shade, shade);
    }
  }
  // Apex.
  curve.getPoint(1, pt);
  outPos.push(pt.x, pt.y, pt.z);
  const tipShade = clamp(1.02 * spec.shadeMul, 0.34, 1.2);
  outCol.push(tipShade, tipShade, tipShade);
  const apex = startVert + RING_COUNT * RING_SIDES;

  for (let s = 0; s < RING_COUNT - 1; s++) {
    const r0 = startVert + s * RING_SIDES;
    const r1 = r0 + RING_SIDES;
    for (let k = 0; k < RING_SIDES; k++) {
      const k1 = (k + 1) % RING_SIDES;
      outIdx.push(r0 + k, r1 + k, r0 + k1, r0 + k1, r1 + k, r1 + k1);
    }
  }
  const lastRing = startVert + (RING_COUNT - 1) * RING_SIDES;
  for (let k = 0; k < RING_SIDES; k++) {
    const k1 = (k + 1) % RING_SIDES;
    outIdx.push(lastRing + k, apex, lastRing + k1);
  }
}

/* ================= Engine ================= */

export interface ClumpHairResult {
  geometry: THREE.BufferGeometry;
  clumps: number;
}

const SIDE_PHI_CAP = 2.15;
const BACK_PHI_CAP = 2.42;

/**
 * Builds any catalog hairstyle from its clump recipe + user parameters.
 * Deterministic: same (recipe, params, fit) -> same geometry.
 */
export function buildClumpHair(
  fit: SkullFitMetrics,
  recipe: ClumpRecipe,
  params: HairParams = NEUTRAL_HAIR_PARAMS
): ClumpHairResult {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rng = mulberry32(recipe.seed);

  const sF = hairLengthScale(params.fringeLength);
  const sS = hairLengthScale(params.sideLength);
  const sB = hairLengthScale(params.backLength);
  const countMul = hairVolumeCountMul(params.volume);
  const widthMul = hairVolumeWidthMul(params.volume) * recipe.widthMul;
  const thickMul = recipe.thickMul;

  const c = fit.center;
  const skullPt = (theta: number, phi: number, loft: number): THREE.Vector3 => {
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    return new THREE.Vector3(
      c.x + Math.sin(theta) * sp * fit.rx * loft,
      c.y + cp * fit.ry * loft,
      c.z + Math.cos(theta) * sp * fit.rz * loft
    );
  };

  /**
   * Scales a root->tip arc by s, capping the tip at phiCap; arc length
   * beyond the cap converts to drop metres (arc rad * ry * 0.9).
   */
  const scaleTip = (
    phi0: number,
    tip: number,
    s: number,
    cap: number
  ): { tip: number; overflow: number } => {
    const span = (tip - phi0) * s;
    const maxSpan = cap - phi0;
    if (span <= maxSpan) return { tip: phi0 + span, overflow: 0 };
    return { tip: cap, overflow: (span - maxSpan) * fit.ry * 0.9 };
  };

  const specs: ClumpSpec[] = [];
  const push = (s: ClumpSpec) => specs.push(s);
  const baseSpec = (): ClumpSpec => ({
    theta0: 0,
    phi0: 0,
    dTheta: 0,
    phi1: 0,
    halfWidth: 0.016,
    halfThick: 0.007,
    peakLoft: 1.07,
    shadeMul: 0.95,
    dropLen: 0,
    dropInward: recipe.dropInward,
    waveAmp: recipe.waveAmp,
    waveFreq: recipe.waveFreq,
    wavePhase: specs.length * 1.93 + (recipe.seed % 7),
  });

  /* ---- 1) Fringe ---- */
  {
    const F = recipe.fringe;
    const n = Math.max(3, Math.round(F.count * countMul));
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1; // -1 right .. +1 left
      const absU = Math.abs(u);
      const phi0 = F.rootPhi + (i % 2) * F.rootStagger + rng() * F.rootJitter;
      let theta0: number;
      let dTheta: number;
      let tipBase: number;
      let dropFactor: number;
      if (F.mode === 'swept') {
        // Side-part: roots bias toward the part, strands sweep away from
        // it; length is earned by distance from the part.
        const part = recipe.part;
        const reach = Math.abs(u - part);
        const dirS = u < part ? -1 : 1;
        // Root spread 0.55 (was 0.38): with no base shell, 0.38 left the
        // forehead corner (theta 0.6..1.16) rootless and the crown tips
        // (phi ~0.74) could not cover it — a skin wedge showed at the
        // temple on side-part styles. 0.55 puts the outermost root at
        // theta ~0.69 so the fringe band reaches the corner.
        theta0 = part * 0.85 + (u - part) * 0.55 + (rng() - 0.5) * F.thetaJitter;
        const tipTheta = u * 1.1 + dirS * F.sweepBase * (0.3 + 0.7 * reach);
        dTheta = tipTheta - theta0;
        tipBase =
          F.tipCenter + reach * (F.tipEdge - F.tipCenter) + (rng() - 0.5) * F.scatter;
        dropFactor = clamp((reach - 0.4) / 0.6, 0, 1);
      } else if (F.mode === 'curtain') {
        // Centre part: strands sweep outward to the sides of the face;
        // anything still in front of the face is capped above the eyes
        // (the Sadako-curtain guard), length lives in the side strands.
        const rel = u - recipe.part;
        const aRel = Math.abs(rel);
        const sgn = rel >= 0 ? 1 : -1;
        theta0 = u * F.thetaSpan * 0.3 + (rng() - 0.5) * F.thetaJitter;
        const tipTheta = u * F.thetaSpan + sgn * (0.12 + aRel * F.sweepBase * 1.25);
        dTheta = tipTheta - theta0 + (rng() - 0.5) * 0.05;
        tipBase =
          F.tipCenter +
          Math.pow(aRel, F.tipPow) * (F.tipEdge - F.tipCenter) +
          (rng() - 0.5) * F.scatter;
        if (Math.abs(tipTheta) < 0.8) tipBase = Math.min(tipBase, 1.15);
        dropFactor = clamp((aRel - 0.55) / 0.45, 0, 1);
      } else if (F.mode === 'tousled') {
        theta0 = u * F.thetaSpan + (rng() - 0.5) * F.thetaJitter * 2;
        dTheta = (rng() - 0.5) * F.sweepBase * 2 + (u >= 0 ? 1 : -1) * F.sweepSlope;
        tipBase = F.tipCenter + rng() * (F.tipEdge - F.tipCenter);
        dropFactor = clamp((absU - 0.5) / 0.5, 0, 1);
      } else {
        // separated: graded spikes — centre value -> edge value by |u|^pow,
        // wide seeded scatter so the tip line is broken, never a curtain.
        theta0 = u * F.thetaSpan + (rng() - 0.5) * F.thetaJitter;
        dTheta = F.sweepBase + F.sweepSlope * u + (rng() - 0.5) * 0.06;
        tipBase =
          F.tipCenter +
          Math.pow(absU, F.tipPow) * (F.tipEdge - F.tipCenter) +
          (rng() - 0.5) * F.scatter;
        dropFactor = clamp((absU - 0.5) / 0.5, 0, 1);
      }
      tipBase = clamp(tipBase, F.tipFloor, F.phiCap);
      const scaled = scaleTip(phi0, tipBase, sF, FRINGE_PHI_CAP);
      const spec = baseSpec();
      spec.theta0 = theta0;
      spec.phi0 = phi0;
      spec.dTheta = dTheta;
      spec.phi1 = scaled.tip;
      // Overflow past the lower-eyelid cap becomes drop ONLY on strands
      // that have clearly reached the side of the face (|u| >= 0.6, capped
      // at 20mm): centre fringe tips pin AT the cap (the lower eyelid at
      // slider 100) instead of sliding further down the face. Curtain
      // styles carry their face-framing fall in sideDrop instead
      // (dropFactor already grades it in from the part).
      spec.dropLen =
        F.mode === 'curtain'
          ? (F.sideDrop * sF + scaled.overflow) * dropFactor
          : F.sideDrop * sF * dropFactor +
            Math.min(scaled.overflow, 0.02) * clamp((absU - 0.75) / 0.25, 0, 1);
      spec.halfWidth =
        (F.width + (F.widthEdge - F.width) * absU + rng() * F.widthJitter) * widthMul;
      spec.halfThick = F.thick * thickMul;
      spec.peakLoft = F.loft + rng() * F.loftJitter;
      spec.shadeMul = F.shade + rng() * recipe.shadeJitter;
      push(spec);
    }
  }

  /* ---- 2) Crown mass ---- */
  {
    const C = recipe.crown;
    const n = Math.max(4, Math.round(C.count * countMul));
    for (let k = 0; k < n; k++) {
      const baseTheta = (k / n) * Math.PI * 2 + C.thetaOffset;
      const frontness = Math.max(0, Math.cos(baseTheta));
      const backness = Math.max(0, -Math.cos(baseTheta));
      const sideness = 1 - frontness - backness;
      const spec = baseSpec();
      spec.theta0 = baseTheta + (rng() - 0.5) * 0.14;
      // Roots spread over a small disc (three stagger rings + jitter), not
      // one convergence point; root bodies are wide enough that the disc
      // still seals (see the crown-seal tests).
      spec.phi0 = C.rootPhi + (k % 3) * C.rootStagger + rng() * C.rootJitter;
      spec.dTheta = C.swirl + (rng() - 0.5) * C.swirlJitter;
      // Tips flow past the old crown boundary into the neighbouring zones,
      // direction-graded and widely scattered: no tip ring, no cap edge.
      spec.phi1 =
        C.tipSide * sideness +
        frontness * C.tipFront +
        backness * C.tipBack +
        (rng() - 0.5) * C.scatter;
      spec.halfWidth = (C.width + rng() * C.widthJitter) * widthMul;
      spec.halfThick = C.thick * thickMul;
      spec.peakLoft = C.loft;
      // Flat, gradual descent: peak sits with the neighbouring zones, the
      // mid station already steps down, the tip lands on the skull UNDER
      // the fringe / side / back bodies it overlaps.
      spec.loftProfile = [0.995, C.loft, C.loft - C.loftMidDrop, C.loftTip];
      spec.shadeMul = C.shade + rng() * recipe.shadeJitter;
      push(spec);
    }
  }

  /* ---- 3) Sides (per side, front -> back) ---- */
  {
    const S = recipe.side;
    const n = Math.max(3, Math.round(S.count * countMul));
    for (const s of [1, -1]) {
      for (let j = 0; j < n; j++) {
        const frac = n === 1 ? 0 : j / (n - 1);
        const isSideburn = j === 0;
        const phi0 = S.rootPhi + (j % 2) * S.rootStagger + rng() * S.rootJitter;
        const tipBase =
          (isSideburn
            ? S.sideburnTip
            : S.tipFront + (S.tipBack - S.tipFront) * frac) +
          (rng() - 0.5) * S.scatter;
        const scaled = scaleTip(phi0, tipBase, sS, SIDE_PHI_CAP);
        const spec = baseSpec();
        spec.theta0 = s * (S.rootTheta + frac * S.thetaSpan) + (rng() - 0.5) * 0.04;
        spec.phi0 = phi0;
        spec.dTheta = s * (S.driftBase + S.driftSlope * frac);
        spec.phi1 = scaled.tip;
        spec.dropLen =
          (S.dropFront + (S.drop - S.dropFront) * frac) * sS +
          scaled.overflow * (0.3 + 0.7 * frac);
        spec.halfWidth = (isSideburn ? S.sideburnWidth : S.width + rng() * S.widthJitter) * widthMul;
        spec.halfThick = S.thick * thickMul;
        spec.peakLoft = S.loft;
        spec.shadeMul = S.shade + rng() * recipe.shadeJitter;
        push(spec);
      }
    }
  }

  /* ---- 4) Rear-side locks (behind the ear, bridging side -> back) ---- */
  {
    const R = recipe.rearSide;
    const n = Math.max(0, Math.round(R.count * countMul));
    for (const s of [1, -1]) {
      for (let j = 0; j < n; j++) {
        const phi0 = R.rootPhiStart + j * R.rootPhiStep + rng() * 0.03;
        const tipBase = R.tipBase + j * R.tipStep + (rng() - 0.5) * R.scatter;
        const scaled = scaleTip(phi0, tipBase, sS, SIDE_PHI_CAP);
        const spec = baseSpec();
        spec.theta0 = s * (R.thetaStart + j * R.thetaStep) + (rng() - 0.5) * 0.04;
        spec.phi0 = phi0;
        spec.dTheta = s * R.drift;
        spec.phi1 = scaled.tip;
        spec.dropLen = scaled.overflow * 0.5;
        spec.halfWidth = (R.width + rng() * R.widthJitter) * widthMul;
        spec.halfThick = R.thick * thickMul;
        spec.peakLoft = R.loft;
        spec.shadeMul = R.shade + rng() * recipe.shadeJitter;
        push(spec);
      }
    }
  }

  /* ---- 5) Back upper row ---- */
  {
    const B = recipe.back;
    const n = Math.max(3, Math.round(B.upCount * countMul));
    for (let k = 0; k < n; k++) {
      const u = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
      const phi0 = B.upRootPhi + (k % 2) * B.upRootStagger + rng() * 0.03;
      const tipBase =
        B.upTip + (1 - Math.abs(u)) * B.upTipCenterBonus + (rng() - 0.5) * B.upScatter;
      const scaled = scaleTip(phi0, tipBase, sB, BACK_PHI_CAP);
      const spec = baseSpec();
      spec.theta0 = Math.PI + u * B.upSpan + (rng() - 0.5) * 0.04;
      spec.phi0 = phi0;
      spec.dTheta = u * B.upDrift;
      spec.phi1 = scaled.tip;
      spec.dropLen = B.drop * 0.35 * sB + scaled.overflow * 0.5;
      spec.halfWidth = (B.width + rng() * B.widthJitter) * widthMul;
      spec.halfThick = B.thick * thickMul;
      spec.peakLoft = B.loft;
      spec.shadeMul = B.shade + rng() * recipe.shadeJitter;
      push(spec);
    }
  }

  /* ---- 6) Back lower row (the nape hemline) ---- */
  {
    const B = recipe.back;
    const n = Math.max(3, Math.round(B.lowCount * countMul));
    for (let k = 0; k < n; k++) {
      const u = ((k + 0.5) / n) * 2 - 1; // staggered between the upper row
      const phi0 = B.lowRootPhi + rng() * 0.06;
      const tipBase = clamp(
        B.lowTipEdge + (B.lowTipCenter - B.lowTipEdge) * (1 - Math.abs(u)) +
          (rng() - 0.5) * B.lowScatter,
        B.lowTipFloor,
        B.lowTipCap
      );
      const scaled = scaleTip(phi0, tipBase, sB, BACK_PHI_CAP);
      const spec = baseSpec();
      spec.theta0 = Math.PI + u * B.lowSpan + (rng() - 0.5) * 0.04;
      spec.phi0 = phi0;
      spec.dTheta = u * 0.07;
      spec.phi1 = scaled.tip;
      spec.dropLen = B.drop * sB + scaled.overflow;
      spec.halfWidth = (B.lowWidth + rng() * B.widthJitter) * widthMul;
      spec.halfThick = B.lowThick * thickMul;
      spec.peakLoft = B.lowLoft;
      spec.shadeMul = B.lowShade + rng() * recipe.shadeJitter;
      push(spec);
    }
  }

  /* ---- 7) Centre nape point ---- */
  if (recipe.back.napePoint) {
    const B = recipe.back;
    const scaled = scaleTip(B.napeRootPhi, B.napeTip, sB, 2.45);
    const spec = baseSpec();
    spec.theta0 = Math.PI;
    spec.phi0 = B.napeRootPhi;
    spec.dTheta = 0;
    spec.phi1 = scaled.tip;
    spec.dropLen = scaled.overflow;
    spec.halfWidth = B.napeWidth * widthMul;
    spec.halfThick = 0.0058 * thickMul;
    spec.peakLoft = B.lowLoft + 0.008;
    spec.shadeMul = 0.97;
    push(spec);
  }

  for (const spec of specs) appendClump(spec, skullPt, c, pos, col, idx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geometry: geo, clumps: specs.length };
}

/**
 * Builds a catalog hairstyle by id from its clump recipe + user params.
 * This is the ONLY head-hair generation path (ribbon builders retired).
 */
export function buildClumpHairstyle(
  styleId: HairStyleId,
  fit: SkullFitMetrics,
  params: HairParams = NEUTRAL_HAIR_PARAMS
): ClumpHairResult {
  const recipe = HAIR_CLUMP_RECIPES[styleId];
  if (!recipe) throw new Error(`No clump recipe registered for hairstyle '${styleId}'`);
  return buildClumpHair(fit, recipe, params);
}

/**
 * REN's signature hairstyle — the original solid-clump build, now expressed
 * as the 'ren-clump' recipe at neutral params. Kept as the entry point for
 * the QA hook and the ren-clump unit tests.
 */
export function buildRenClumpHair(
  fit: SkullFitMetrics,
  params: HairParams = NEUTRAL_HAIR_PARAMS
): RenClumpHairResult {
  return buildClumpHairstyle('ren-clump', fit, params);
}

export interface RenClumpHairResult {
  geometry: THREE.BufferGeometry;
  clumps: number;
}
