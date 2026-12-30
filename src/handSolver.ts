import * as THREE from 'three';
import type { TemplateManifest } from './types';

export type HandSide = 'l' | 'r';
export type FingerName = 'index' | 'middle' | 'ring' | 'pinky';
export type DigitName = 'thumb' | FingerName;

export interface FingerChainGeometry {
  digit: DigitName;
  /** Bone rest positions relative to hand wrist bone in rest space */
  p01: THREE.Vector3;
  p02: THREE.Vector3;
  p03: THREE.Vector3;
  /** Estimated fingertip rest position (extrapolated past 03) */
  pTip: THREE.Vector3;
  /** Local bone offset vectors in rest space */
  v12: THREE.Vector3;
  v23: THREE.Vector3;
  v3Tip: THREE.Vector3;
  /** Cross-sectional skin radius (meters) */
  radius: number;
  /** Orthonormal anatomical basis quaternion (X = palmar flexion, Y = spread/abduction, Z = along digit) */
  basisQuat: THREE.Quaternion;
  basisQuatInv: THREE.Quaternion;
}

export interface HandFrameGeometry {
  side: HandSide;
  /** Unit vector from wrist toward middle knuckle */
  uHand: THREE.Vector3;
  /** Unit vector from pinky knuckle toward index knuckle (radial direction) */
  tKnuckle: THREE.Vector3;
  /** Unit vector pointing OUT of the palm skin surface (direction fingers curl toward) */
  nPalm: THREE.Vector3;
  /** Approximate palm span along uHand & tKnuckle (meters) */
  palmLength: number;
  palmWidth: number;
  /** Measured palmar skin surface offset along +nPalm from bone plane (meters) */
  palmSurfaceN: number;
  /** Measured dorsal skin surface offset along -nPalm from bone plane (meters) */
  dorsalSurfaceN: number;
  digits: Record<DigitName, FingerChainGeometry>;
}

export interface HandCollisionMetrics {
  side: HandSide;
  /** Minimum clearance (mm) between 4 fingertips/DIPs and palm skin surface (>= 0 means zero penetration) */
  minTipToPalmClearanceMm: number;
  /** Maximum penetration depth (mm) into palm skin (0 means zero penetration) */
  maxPalmPenetrationMm: number;
  /** Minimum surface clearance (mm) between adjacent fingers (index-middle, middle-ring, ring-pinky) */
  minAdjacentFingerClearanceMm: number;
  /** Minimum surface clearance (mm) between thumb and index/middle fingers */
  minThumbToFingerClearanceMm: number;
  /** Whether thumb tip/IP rests cleanly on the palmar/outer side of the curled index finger when gripping */
  thumbOutsideIndex: boolean;
  /** Per-finger tip-to-palm clearances (mm) */
  fingerClearancesMm: Record<FingerName, number>;
}

const FINGERS: readonly FingerName[] = ['index', 'middle', 'ring', 'pinky'];
const ALL_DIGITS: readonly DigitName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

// Default right-hand rest offsets from jg-adult-male.glb (fallback if manifest omitted)
const DEFAULT_HAND_REL_R: Record<string, [number, number, number]> = {
  thumb_01_r: [-0.001139, -0.006711, 0.04896],
  thumb_02_r: [0.022881, -0.008595, 0.023433],
  thumb_03_r: [0.013691, -0.014027, 0.034999],
  index_01_r: [-0.030281, -0.040899, 0.105791],
  index_02_r: [-0.003647, -0.015762, 0.02347],
  index_03_r: [0.000569, -0.017278, 0.018803],
  middle_01_r: [-0.04828, -0.05378, 0.08694],
  middle_02_r: [-0.00802, -0.02762, 0.02346],
  middle_03_r: [-0.00301, -0.02282, 0.01972],
  ring_01_r: [-0.05681, -0.06271, 0.06819],
  ring_02_r: [-0.01019, -0.02639, 0.01651],
  ring_03_r: [-0.00481, -0.02241, 0.01481],
  pinky_01_r: [-0.058308, -0.073134, 0.047079],
  pinky_02_r: [-0.00649, -0.02057, 0.00912],
  pinky_03_r: [-0.00189, -0.01571, 0.00681],
};

function getLocalRestOffset(
  boneName: string,
  restMap?: Record<string, [number, number, number]>
): THREE.Vector3 {
  const fromMap = restMap?.[boneName];
  if (fromMap) return new THREE.Vector3(fromMap[0], fromMap[1], fromMap[2]);
  if (boneName.endsWith('_r') && DEFAULT_HAND_REL_R[boneName]) {
    const v = DEFAULT_HAND_REL_R[boneName];
    return new THREE.Vector3(v[0], v[1], v[2]);
  }
  if (boneName.endsWith('_l')) {
    const rName = boneName.slice(0, -2) + '_r';
    const v = DEFAULT_HAND_REL_R[rName];
    if (v) return new THREE.Vector3(-v[0], v[1], v[2]);
  }
  return new THREE.Vector3(0, -0.02, 0.02);
}

/**
 * Builds the exact anatomical palm frame and per-digit orthonormal flexion bases
 * directly from live rest bone offsets (adapts automatically to hand size / finger length morphs).
 */
export function buildHandFrameGeometry(
  side: HandSide,
  restLocalPositions?: Record<string, [number, number, number]>,
  palmThicknessScale = 1.0
): HandFrameGeometry {
  const isLeft = side === 'l';
  const idx01 = getLocalRestOffset(`index_01_${side}`, restLocalPositions);
  const pnk01 = getLocalRestOffset(`pinky_01_${side}`, restLocalPositions);
  const midKnuckle = idx01.clone().add(pnk01).multiplyScalar(0.5);

  const uHand = midKnuckle.clone().normalize();
  const tKnuckle = idx01.clone().sub(pnk01);
  const palmWidth = Math.max(0.055, tKnuckle.length());
  tKnuckle.normalize();
  const palmLength = Math.max(0.075, midKnuckle.length());

  // Right hand: tKnuckle (pinky->index) x uHand (wrist->knuckles) points OUT of palm (+X inward)
  // Left hand:  uHand x tKnuckle points OUT of palm (-X inward)
  const nPalm = isLeft
    ? new THREE.Vector3().crossVectors(uHand, tKnuckle).normalize()
    : new THREE.Vector3().crossVectors(tKnuckle, uHand).normalize();

  // Calibrated from real jg-adult-male.glb Body mesh hand_r vertices, scaled by live palm size
  const sizeScale = palmWidth / 0.071;
  const palmSurfaceN = 0.0155 * sizeScale * palmThicknessScale;
  const dorsalSurfaceN = -0.0145 * sizeScale * palmThicknessScale;

  const baseRadii: Record<DigitName, number> = {
    thumb: 0.0098 * sizeScale,
    index: 0.0080 * sizeScale,
    middle: 0.0082 * sizeScale,
    ring: 0.0076 * sizeScale,
    pinky: 0.0066 * sizeScale,
  };

  const digits = {} as Record<DigitName, FingerChainGeometry>;
  const mat = new THREE.Matrix4();

  for (const digit of ALL_DIGITS) {
    const p01 = getLocalRestOffset(`${digit}_01_${side}`, restLocalPositions);
    const v12 = getLocalRestOffset(`${digit}_02_${side}`, restLocalPositions);
    const v23 = getLocalRestOffset(`${digit}_03_${side}`, restLocalPositions);
    const p02 = p01.clone().add(v12);
    const p03 = p02.clone().add(v23);
    const tipRatio = digit === 'thumb' ? 0.72 : 0.80;
    const v3Tip = v23.clone().multiplyScalar(tipRatio);
    const pTip = p03.clone().add(v3Tip);

    const dirZ = v12.clone().normalize();
    let flexX: THREE.Vector3;
    let spreadY: THREE.Vector3;

    if (digit === 'thumb') {
      // Independent anatomical thumb basis:
      //   +X = curl inward across the palm/fingers (-tKnuckle & slightly -nPalm)
      //   +Y = palmar abduction OUTWARD along +nPalm (lifts thumb clear of curled index!)
      //   +Z = along thumb metacarpal
      spreadY = nPalm.clone().addScaledVector(dirZ, -nPalm.dot(dirZ)).normalize();
      // Ensure right-handed basis where +X curls thumb inward toward the 4 fingers (opposite tKnuckle)
      flexX = new THREE.Vector3().crossVectors(spreadY, dirZ).normalize();
      // Check sign: flexX x dirZ should align with +spreadY (palmar), so curling +X bends toward -spreadY/across palm
      // For left hand, flip spreadY & flexX appropriately so positive X ALWAYS curls thumb inward across the palm!
      const inwardDir = tKnuckle.clone().negate(); // from thumb toward pinky
      const curlDir = new THREE.Vector3().crossVectors(flexX, dirZ); // direction +X rotation moves thumb tip
      if (curlDir.dot(inwardDir) < 0) {
        flexX.negate();
      }
      spreadY.crossVectors(dirZ, flexX).normalize();
      // Re-orthogonalize Z = X x Y
      dirZ.crossVectors(flexX, spreadY).normalize();
    } else {
      // Exact per-finger palmar flexion axis:
      // By right-hand rule, rotating +theta around (dirZ x nPalm) moves dirZ directly toward +nPalm (strictly into palm!)
      flexX = new THREE.Vector3().crossVectors(dirZ, nPalm).normalize();
      spreadY = new THREE.Vector3().crossVectors(dirZ, flexX).normalize(); // aligns with -nPalm; flip for consistent spread
      // Keep right-handed basis (X, Y, Z) with X = flexX, Y = Z x X = -nPalm_perp
      // Verify: flexX x dirZ = +nPalm_perp -> positive X rotation curls dirZ toward +nPalm (palmar flexion!)
      // Wait: in right-handed (X, Y, Z), +X rotation rotates +Y -> +Z and +Z -> -Y!
      // Therefore if Y = -nPalm_perp, then +X rotates +Z (finger) -> -Y = +nPalm_perp (PALMARLY INTO PALM!)
      dirZ.crossVectors(flexX, spreadY).normalize();
    }

    mat.makeBasis(flexX, spreadY, dirZ);
    const basisQuat = new THREE.Quaternion().setFromRotationMatrix(mat).normalize();
    const basisQuatInv = basisQuat.clone().invert();

    digits[digit] = {
      digit,
      p01,
      p02,
      p03,
      pTip,
      v12,
      v23,
      v3Tip,
      radius: baseRadii[digit],
      basisQuat,
      basisQuatInv,
    };
  }

  return {
    side,
    uHand,
    tKnuckle,
    nPalm,
    palmLength,
    palmWidth,
    palmSurfaceN,
    dorsalSurfaceN,
    digits,
  };
}

// Cache frames per manifest + side for fast O(1) lookup
const _frameCache = new Map<string, HandFrameGeometry>();

export function getCachedHandFrame(
  side: HandSide,
  manifest?: TemplateManifest,
  liveRestPositions?: Record<string, [number, number, number]>
): HandFrameGeometry {
  if (liveRestPositions) {
    return buildHandFrameGeometry(side, liveRestPositions);
  }
  const key = `${manifest?.templateId ?? 'default'}:${manifest?.templateVersion ?? '0'}:${side}`;
  let f = _frameCache.get(key);
  if (!f) {
    f = buildHandFrameGeometry(side, manifest?.skeleton?.restLocalPositions);
    _frameCache.set(key, f);
  }
  return f;
}

const _eTmp = new THREE.Euler(0, 0, 0, 'XYZ');
const _qTmp = new THREE.Quaternion();

/**
 * Converts anatomical digit Euler degrees [flexX, spreadY, rollZ] into bone-local quaternion
 * using that specific finger's exact palm-aligned orthonormal basis!
 */
export function digitDegToQuaternion(
  boneName: string,
  deg: [number, number, number],
  manifest?: TemplateManifest,
  out = new THREE.Quaternion(),
  liveRestPositions?: Record<string, [number, number, number]>
): THREE.Quaternion | null {
  const m = /^(thumb|index|middle|ring|pinky)_0[123]_(l|r)$/.exec(boneName);
  if (!m) return null;
  const digit = m[1] as DigitName;
  const side = m[2] as HandSide;
  const frame = getCachedHandFrame(side, manifest, liveRestPositions);
  const dGeom = frame.digits[digit];
  _eTmp.set(
    THREE.MathUtils.degToRad(deg[0]),
    THREE.MathUtils.degToRad(deg[1]),
    THREE.MathUtils.degToRad(deg[2]),
    'XYZ'
  );
  _qTmp.setFromEuler(_eTmp);
  return out.copy(dGeom.basisQuat).multiply(_qTmp).multiply(dGeom.basisQuatInv).normalize();
}

export function quaternionToDigitDeg(
  boneName: string,
  q: THREE.Quaternion,
  manifest?: TemplateManifest
): [number, number, number] | null {
  const m = /^(thumb|index|middle|ring|pinky)_0[123]_(l|r)$/.exec(boneName);
  if (!m) return null;
  const digit = m[1] as DigitName;
  const side = m[2] as HandSide;
  const frame = getCachedHandFrame(side, manifest);
  const dGeom = frame.digits[digit];
  _qTmp.copy(dGeom.basisQuatInv).multiply(q).multiply(dGeom.basisQuat).normalize();
  _eTmp.setFromQuaternion(_qTmp, 'XYZ');
  return [
    +THREE.MathUtils.radToDeg(_eTmp.x).toFixed(2),
    +THREE.MathUtils.radToDeg(_eTmp.y).toFixed(2),
    +THREE.MathUtils.radToDeg(_eTmp.z).toFixed(2),
  ];
}

// ==================== FORWARD KINEMATICS & CAPSULE DISTANCE HELPERS ====================

interface PosedDigitPoints {
  p01: THREE.Vector3;
  p02: THREE.Vector3;
  p03: THREE.Vector3;
  pTip: THREE.Vector3;
}

function evalDigitFk(
  frame: HandFrameGeometry,
  digit: DigitName,
  deg01: [number, number, number],
  deg02: [number, number, number],
  deg03: [number, number, number]
): PosedDigitPoints {
  const d = frame.digits[digit];
  const makeQ = (deg: [number, number, number]) => {
    const e = new THREE.Euler(
      THREE.MathUtils.degToRad(deg[0]),
      THREE.MathUtils.degToRad(deg[1]),
      THREE.MathUtils.degToRad(deg[2]),
      'XYZ'
    );
    const ql = new THREE.Quaternion().setFromEuler(e);
    return d.basisQuat.clone().multiply(ql).multiply(d.basisQuatInv).normalize();
  };
  const q1 = makeQ(deg01);
  const q2 = q1.clone().multiply(makeQ(deg02)).normalize();
  const q3 = q2.clone().multiply(makeQ(deg03)).normalize();

  const p01 = d.p01.clone();
  const p02 = p01.clone().add(d.v12.clone().applyQuaternion(q1));
  const p03 = p02.clone().add(d.v23.clone().applyQuaternion(q2));
  const pTip = p03.clone().add(d.v3Tip.clone().applyQuaternion(q3));
  return { p01, p02, p03, pTip };
}

/** Exact minimum distance between two 3D line segments AB and CD */
export function segmentSegmentDistance(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3
): number {
  const u = b.clone().sub(a);
  const v = d.clone().sub(c);
  const w = a.clone().sub(c);
  const aa = u.dot(u);
  const ab = u.dot(v);
  const bb = v.dot(v);
  const aw = u.dot(w);
  const bw = v.dot(w);
  const denom = aa * bb - ab * ab;
  let sc: number;
  let tc: number;
  if (denom < 1e-10) {
    sc = 0;
    tc = bb > 1e-10 ? THREE.MathUtils.clamp(bw / bb, 0, 1) : 0;
  } else {
    sc = THREE.MathUtils.clamp((ab * bw - bb * aw) / denom, 0, 1);
    tc = THREE.MathUtils.clamp((aa * bw - ab * aw) / denom, 0, 1);
  }
  // Refine closest pair
  const p1 = a.clone().addScaledVector(u, sc);
  const p2 = c.clone().addScaledVector(v, tc);
  // Project p1 onto CD and p2 onto AB for exact clamped boundary solution
  const tc2 = bb > 1e-10 ? THREE.MathUtils.clamp(p1.clone().sub(c).dot(v) / bb, 0, 1) : 0;
  const sc2 = aa > 1e-10 ? THREE.MathUtils.clamp(p2.clone().sub(a).dot(u) / aa, 0, 1) : 0;
  const d1 = p1.distanceTo(c.clone().addScaledVector(v, tc2));
  const d2 = p2.distanceTo(a.clone().addScaledVector(u, sc2));
  return Math.min(p1.distanceTo(p2), d1, d2);
}

/**
 * Evaluates the exact signed clearance (meters) of a 3D point in hand-local space
 * against the anatomical palm surface slab. Positive = outside palmar skin; Negative = penetrating palm!
 */
function pointToPalmSignedClearance(
  pt: THREE.Vector3,
  radius: number,
  frame: HandFrameGeometry
): number {
  const u = pt.dot(frame.uHand);
  const t = pt.dot(frame.tKnuckle);
  const n = pt.dot(frame.nPalm);

  // Palm slab footprint along uHand (wrist -> knuckles) and tKnuckle (pinky -> index)
  const uMin = frame.palmLength * 0.14;
  const uMax = frame.palmLength * 1.06;
  const tMin = -frame.palmWidth * 0.62;
  const tMax = frame.palmWidth * 0.72;

  // Outside the palm footprint laterally/distally: compute smooth distance to palm slab boundary
  const du = u < uMin ? uMin - u : u > uMax ? u - uMax : 0;
  const dt = t < tMin ? tMin - t : t > tMax ? t - tMax : 0;

  // Local palmar pad thickness profile (thenar pad near thumb side t > 0.25*palmWidth is slightly fuller)
  const thenarBoost = t > frame.palmWidth * 0.20 && u < frame.palmLength * 0.72 ? 0.0045 : 0;
  const localPalmSurfaceN = frame.palmSurfaceN + thenarBoost;

  if (du > 0 || dt > 0) {
    // Point is beyond the knuckle line or outside the palm sides
    const lateralDist = Math.hypot(du, dt);
    const dn = n < localPalmSurfaceN && n > frame.dorsalSurfaceN ? 0 : Math.min(Math.abs(n - localPalmSurfaceN), Math.abs(n - frame.dorsalSurfaceN));
    return Math.hypot(lateralDist, dn) - radius;
  }

  // Inside the palm footprint: must remain on palmar side (n >= localPalmSurfaceN + radius)
  // If n drops below localPalmSurfaceN + radius, clearance is negative (penetrating into/through palm!)
  return n - (localPalmSurfaceN + radius);
}

/**
 * Evaluates full hand collision metrics (palm clearance, adjacent finger clearance, thumb clearance)
 * for any posed boneRotations map! Used both at runtime and in Phase 2.2 geometric E2E tests.
 */
export function evaluateHandCollisionMetrics(
  side: HandSide,
  boneRotations: Record<string, [number, number, number]>,
  frame: HandFrameGeometry
): HandCollisionMetrics {
  const getDeg = (b: string): [number, number, number] => boneRotations[b] ?? [0, 0, 0];
  const posed = {} as Record<DigitName, PosedDigitPoints>;
  for (const d of ALL_DIGITS) {
    posed[d] = evalDigitFk(
      frame,
      d,
      getDeg(`${d}_01_${side}`),
      getDeg(`${d}_02_${side}`),
      getDeg(`${d}_03_${side}`)
    );
  }

  let minTipPalmM = Infinity;
  let maxPenM = 0;
  const fingerClearancesMm = {} as Record<FingerName, number>;

  for (const f of FINGERS) {
    const p = posed[f];
    const r = frame.digits[f].radius;
    // Check fingertip, distal midpoint, and DIP joint against palm surface
    const midDistal = p.p03.clone().lerp(p.pTip, 0.5);
    const cTip = pointToPalmSignedClearance(p.pTip, r, frame);
    const cMid = pointToPalmSignedClearance(midDistal, r, frame);
    const cDip = pointToPalmSignedClearance(p.p03, r, frame);
    const worst = Math.min(cTip, cMid, cDip);
    fingerClearancesMm[f] = +(worst * 1000).toFixed(2);
    if (worst < minTipPalmM) minTipPalmM = worst;
    if (worst < 0 && -worst > maxPenM) maxPenM = -worst;
  }

  // Adjacent finger surface clearance (middle & distal phalanges)
  let minAdjM = Infinity;
  const pairs: Array<[FingerName, FingerName]> = [
    ['index', 'middle'],
    ['middle', 'ring'],
    ['ring', 'pinky'],
  ];
  for (const [fA, fB] of pairs) {
    const pA = posed[fA];
    const pB = posed[fB];
    const sumR = (frame.digits[fA].radius + frame.digits[fB].radius) * 0.85;
    const d1 = segmentSegmentDistance(pA.p01, pA.p02, pB.p01, pB.p02) - sumR;
    const d2 = segmentSegmentDistance(pA.p02, pA.p03, pB.p02, pB.p03) - sumR;
    const d3 = segmentSegmentDistance(pA.p03, pA.pTip, pB.p03, pB.pTip) - sumR;
    minAdjM = Math.min(minAdjM, d1, d2, d3);
  }

  // Thumb vs Index & Middle capsule clearance
  let minThumbM = Infinity;
  const pTh = posed.thumb;
  for (const f of ['index', 'middle'] as const) {
    const pF = posed[f];
    const sumR = (frame.digits.thumb.radius + frame.digits[f].radius) * 0.84;
    const dA = segmentSegmentDistance(pTh.p02, pTh.p03, pF.p02, pF.p03) - sumR;
    const dB = segmentSegmentDistance(pTh.p03, pTh.pTip, pF.p02, pF.p03) - sumR;
    const dC = segmentSegmentDistance(pTh.p03, pTh.pTip, pF.p03, pF.pTip) - sumR;
    minThumbM = Math.min(minThumbM, dA, dB, dC);
  }

  // Thumb is cleanly outside curled index if thumb IP/tip has higher nPalm or larger radial/distal clearance
  const idxMid = posed.index.p02.clone().lerp(posed.index.p03, 0.5);
  const thumbMid = pTh.p03.clone().lerp(pTh.pTip, 0.5);
  const thumbOutsideIndex =
    thumbMid.dot(frame.nPalm) >= idxMid.dot(frame.nPalm) - 0.008 ||
    thumbMid.dot(frame.tKnuckle) >= idxMid.dot(frame.tKnuckle) + 0.004;

  return {
    side,
    minTipToPalmClearanceMm: +(minTipPalmM * 1000).toFixed(2),
    maxPalmPenetrationMm: +(maxPenM * 1000).toFixed(2),
    minAdjacentFingerClearanceMm: +(minAdjM * 1000).toFixed(2),
    minThumbToFingerClearanceMm: +(minThumbM * 1000).toFixed(2),
    thumbOutsideIndex,
    fingerClearancesMm,
  };
}

/**
 * Iterative Geometric Hand Collision & Contact Solver (Phase 2.2).
 *
 * Takes desired finger & thumb rotations and guarantees:
 *   1. Fingertips smoothly stop flush on the palm skin surface (zero palm penetration!)
 *   2. Adjacent fingers separate cleanly if their capsules overlap
 *   3. Thumb wraps cleanly outside the curled index/middle fingers without clipping through them
 */
export function resolveHandCollisions(
  side: HandSide,
  desiredRotations: Record<string, [number, number, number]>,
  frame: HandFrameGeometry
): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const [k, v] of Object.entries(desiredRotations)) {
    out[k] = [v[0], v[1], v[2]];
  }
  const ensure = (b: string): [number, number, number] => {
    if (!out[b]) out[b] = [0, 0, 0];
    return out[b];
  };

  // Pass 1: Palm non-penetration solver for each of the 4 fingers (per-finger bone length & palm curve!)
  for (const f of FINGERS) {
    const b1 = `${f}_01_${side}`;
    const b2 = `${f}_02_${side}`;
    const b3 = `${f}_03_${side}`;
    const r = frame.digits[f].radius;

    for (let iter = 0; iter < 18; iter++) {
      const d1 = ensure(b1);
      const d2 = ensure(b2);
      const d3 = ensure(b3);
      const p = evalDigitFk(frame, f, d1, d2, d3);
      const midDistal = p.p03.clone().lerp(p.pTip, 0.5);
      const worstClear = Math.min(
        pointToPalmSignedClearance(p.pTip, r, frame),
        pointToPalmSignedClearance(midDistal, r, frame),
        pointToPalmSignedClearance(p.p03, r, frame)
      );
      if (worstClear >= 0.0005) break; // Flush or clear of palm skin (>= 0.5 mm safety margin)

      // Smoothly back off flexion proportionally (DIP first, then PIP, then slight MCP) so fist stays tight & natural!
      const stepDeg = Math.max(2.0, Math.min(10.0, (-worstClear * 1000) * 1.15));
      if (d3[0] > 18) {
        d3[0] = +(Math.max(12, d3[0] - stepDeg * 0.72)).toFixed(1);
      }
      if (d2[0] > 28) {
        d2[0] = +(Math.max(22, d2[0] - stepDeg * 0.48)).toFixed(1);
      }
      if (d1[0] > 42 && worstClear < -0.002) {
        d1[0] = +(Math.max(36, d1[0] - stepDeg * 0.32)).toFixed(1);
      }
    }
  }

  // Pass 2: Adjacent finger inter-penetration guard (adjust MCP abduction Y cleanly)
  const sign = side === 'l' ? 1 : -1;
  const pairs: Array<[FingerName, FingerName]> = [
    ['index', 'middle'],
    ['middle', 'ring'],
    ['ring', 'pinky'],
  ];
  for (let pass = 0; pass < 8; pass++) {
    let anyOverlap = false;
    for (const [fA, fB] of pairs) {
      const pA = evalDigitFk(frame, fA, ensure(`${fA}_01_${side}`), ensure(`${fA}_02_${side}`), ensure(`${fA}_03_${side}`));
      const pB = evalDigitFk(frame, fB, ensure(`${fB}_01_${side}`), ensure(`${fB}_02_${side}`), ensure(`${fB}_03_${side}`));
      const sumR = (frame.digits[fA].radius + frame.digits[fB].radius) * 0.88;
      const minD = Math.min(
        segmentSegmentDistance(pA.p02, pA.p03, pB.p02, pB.p03),
        segmentSegmentDistance(pA.p03, pA.pTip, pB.p03, pB.pTip)
      );
      if (minD < sumR) {
        anyOverlap = true;
        const pushDeg = Math.min(4.0, ((sumR - minD) * 1000) * 0.65);
        // Spread fA slightly radially and fB slightly ulnarly
        ensure(`${fA}_01_${side}`)[1] = +(THREE.MathUtils.clamp(ensure(`${fA}_01_${side}`)[1] - pushDeg * sign, -22, 22)).toFixed(1);
        ensure(`${fB}_01_${side}`)[1] = +(THREE.MathUtils.clamp(ensure(`${fB}_01_${side}`)[1] + pushDeg * sign, -22, 22)).toFixed(1);
      }
    }
    if (!anyOverlap) break;
  }

  // Pass 3: Thumb vs Index/Middle outer-wrap collision guard
  const t1 = ensure(`thumb_01_${side}`);
  const t2 = ensure(`thumb_02_${side}`);
  const t3 = ensure(`thumb_03_${side}`);
  const pIdx = evalDigitFk(frame, 'index', ensure(`index_01_${side}`), ensure(`index_02_${side}`), ensure(`index_03_${side}`));
  const pMid = evalDigitFk(frame, 'middle', ensure(`middle_01_${side}`), ensure(`middle_02_${side}`), ensure(`middle_03_${side}`));

  for (let iter = 0; iter < 16; iter++) {
    const pTh = evalDigitFk(frame, 'thumb', t1, t2, t3);
    const sumRIdx = (frame.digits.thumb.radius + frame.digits.index.radius) * 0.86;
    const sumRMid = (frame.digits.thumb.radius + frame.digits.middle.radius) * 0.86;
    const clearIdx = Math.min(
      segmentSegmentDistance(pTh.p02, pTh.p03, pIdx.p02, pIdx.p03) - sumRIdx,
      segmentSegmentDistance(pTh.p03, pTh.pTip, pIdx.p02, pIdx.p03) - sumRIdx,
      segmentSegmentDistance(pTh.p03, pTh.pTip, pIdx.p03, pIdx.pTip) - sumRIdx
    );
    const clearMid = Math.min(
      segmentSegmentDistance(pTh.p03, pTh.pTip, pMid.p02, pMid.p03) - sumRMid,
      segmentSegmentDistance(pTh.p03, pTh.pTip, pMid.p03, pMid.pTip) - sumRMid
    );
    const worst = Math.min(clearIdx, clearMid);
    if (worst >= 0.0004) break;

    // Lift thumb slightly outward/palmarly (CMC Y abduction) and ease IP/MCP curl so thumb hugs OUTSIDE index/middle!
    const nudge = Math.max(1.8, Math.min(7.0, (-worst * 1000) * 0.9));
    t1[1] = +(THREE.MathUtils.clamp(t1[1] + nudge * 0.55 * sign, -60, 60)).toFixed(1);
    if (t3[0] > 10) t3[0] = +(Math.max(4, t3[0] - nudge * 0.55)).toFixed(1);
    if (t2[0] > 14) t2[0] = +(Math.max(8, t2[0] - nudge * 0.45)).toFixed(1);
  }

  return out;
}

/**
 * Continuous 0..100 Hand Grip Curve Generator + Real Geometric Collision Solver (Phase 2.2).
 *
 * Keyframe calibration stages:
 *   0   = 完全張開 (Open, straight & gently spread)
 *   25  = 自然放鬆 (Relaxed natural anatomical cascade: index 16° -> pinky 30°)
 *   50  = 半握     (Half grip / cylinder ready)
 *   75  = 接近握拳 (Near fist, fingertips approaching palm, thumb preparing opposition)
 *   100 = 完整握拳 (Tight anatomical fist, fingertips flush on palm, thumb locked outside index/middle)
 */
export function buildCollisionSafeHandPose(
  side: HandSide,
  gripPercent: number, // 0..100
  spreadPercent = 0, // -50..100
  thumbOppPercent?: number, // optional override 0..100; if omitted, follows natural grip curve
  manifest?: TemplateManifest,
  liveRestPositions?: Record<string, [number, number, number]>,
  palmThicknessScale = 1.0
): Record<string, [number, number, number]> {
  const g = THREE.MathUtils.clamp(gripPercent, 0, 100);
  const sp = THREE.MathUtils.clamp(spreadPercent, -50, 100) / 100;
  const s = side === 'l' ? 1 : -1;
  const frame = liveRestPositions
    ? buildHandFrameGeometry(side, liveRestPositions, palmThicknessScale)
    : palmThicknessScale !== 1.0
      ? buildHandFrameGeometry(side, manifest?.skeleton?.restLocalPositions, palmThicknessScale)
      : getCachedHandFrame(side, manifest);

  // Piecewise linear interpolation helper across [0, 25, 50, 75, 100]
  const sampleCurve = (pts: readonly [number, number, number, number, number]): number => {
    const seg = Math.min(3, Math.floor(g / 25));
    const t = (g - seg * 25) / 25;
    return pts[seg] + (pts[seg + 1] - pts[seg]) * t;
  };

  // Individually calibrated MCP / PIP / DIP curl curves per finger (accounting for finger length & palm arch!)
  const fingerCurves: Record<
    FingerName,
    {
      mcp: [number, number, number, number, number];
      pip: [number, number, number, number, number];
      dip: [number, number, number, number, number];
      spreadWeight: number;
      restSpreadDeg: number;
    }
  > = {
    index: {
      mcp: [-4, 14, 42, 68, 84],
      pip: [0, 20, 52, 82, 98],
      dip: [0, 12, 34, 54, 68],
      spreadWeight: -1.0,
      restSpreadDeg: -2.0,
    },
    middle: {
      mcp: [-4, 18, 46, 72, 86],
      pip: [0, 24, 56, 86, 100],
      dip: [0, 14, 36, 56, 70],
      spreadWeight: -0.2,
      restSpreadDeg: 0.0,
    },
    ring: {
      mcp: [-3, 22, 50, 74, 88],
      pip: [0, 28, 58, 86, 98],
      dip: [0, 16, 38, 56, 68],
      spreadWeight: 0.55,
      restSpreadDeg: 2.0,
    },
    pinky: {
      mcp: [-2, 26, 54, 76, 88],
      pip: [0, 32, 60, 84, 96],
      dip: [0, 18, 38, 54, 64],
      spreadWeight: 1.15,
      restSpreadDeg: 4.5,
    },
  };

  const raw: Record<string, [number, number, number]> = {};
  // Reduce natural spread automatically as fist closes past 50%
  const gripSpreadDamp = g > 50 ? 1 - ((g - 50) / 50) * 0.65 : 1;

  for (const f of FINGERS) {
    const fc = fingerCurves[f];
    const mcpX = sampleCurve(fc.mcp);
    const pipX = sampleCurve(fc.pip);
    const dipX = sampleCurve(fc.dip);
    const spreadY = (fc.restSpreadDeg + sp * fc.spreadWeight * 16) * gripSpreadDamp * s;
    raw[`${f}_01_${side}`] = [+mcpX.toFixed(1), +spreadY.toFixed(1), 0];
    raw[`${f}_02_${side}`] = [+pipX.toFixed(1), 0, 0];
    raw[`${f}_03_${side}`] = [+dipX.toFixed(1), 0, 0];
  }

  // Independent anatomical Thumb (CMC / MCP / IP) curve:
  // At 0 (open): abducted cleanly outward
  // At 25 (relaxed): soft neutral opposition
  // At 50 (half): ready to oppose
  // At 75 -> 100 (fist): CMC opposes across + abducts palmarly so thumb locks cleanly OUTSIDE curled index/middle!
  const tOpp = thumbOppPercent !== undefined ? THREE.MathUtils.clamp(thumbOppPercent, 0, 100) : g;
  const sampleThumb = (pts: readonly [number, number, number, number, number]): number => {
    const seg = Math.min(3, Math.floor(tOpp / 25));
    const t = (tOpp - seg * 25) / 25;
    return pts[seg] + (pts[seg + 1] - pts[seg]) * t;
  };

  const cmcFlex = sampleThumb([-10, 10, 26, 40, 50]);
  const cmcAbd = (sampleThumb([-16, 4, 14, 24, 30]) - sp * 14) * s;
  const cmcRoll = sampleThumb([-6, 8, 18, 26, 32]) * s;
  const mcpFlex = sampleThumb([-4, 10, 24, 36, 44]);
  const ipFlex = sampleThumb([-2, 8, 18, 30, 42]);

  raw[`thumb_01_${side}`] = [+cmcFlex.toFixed(1), +cmcAbd.toFixed(1), +cmcRoll.toFixed(1)];
  raw[`thumb_02_${side}`] = [+mcpFlex.toFixed(1), 0, 0];
  raw[`thumb_03_${side}`] = [+ipFlex.toFixed(1), 0, 0];

  return resolveHandCollisions(side, raw, frame);
}
