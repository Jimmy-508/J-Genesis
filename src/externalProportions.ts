import * as THREE from 'three';

/**
 * External skeleton proportion engine (V2.0 Phase A, spec §7.1).
 *
 * Everything is recomputed from the ORIGINAL rest bind data on every apply —
 * no accumulated deformation, and the imported binary is never touched.
 *
 * Method (documented per spec review requirement — one scheme, stated plainly):
 *
 * - LENGTH of a segment is changed by scaling the CHILD joint's rest local
 *   position (the child offset vector IS the segment). Length never uses
 *   bone scale, so a length change cannot be double-applied by a parent.
 * - GIRTH （粗細） is changed by scaling the bone in a local FRAME whose Y axis
 *   is the bone's own direction (toward its primary child joint): the two
 *   perpendicular axes take the girth factors, the axial component stays 1,
 *   so girth alone never changes segment length. The frame rotation Q is
 *   folded into the bone's pre-pose quaternion, and every child compensates
 *   with Q⁻¹ on its position/quaternion and a component-wise division by the
 *   parent's frame scale — this is the anti-double-scale compensation:
 *   child anatomical positions are preserved exactly, only the bone's own
 *   skinned vertices swell radially.
 * - Terminal bones (head / hand / foot tip segments) may also scale along
 *   their axis or uniformly; the hand is marked `noCompensate` so finger
 *   base offsets intentionally follow hand size/width changes.
 * - Posture-level proportion deltas (shoulder slope, pelvis tilt) are
 *   rest-level rotation deltas composed as rest · delta · pose.
 *
 * Final local transform per bone (before the pose delta is multiplied in):
 *   position   = Qparent⁻¹ · (restPos · lengthFactor + offset) / scaleParent
 *   quaternion = Qparent⁻¹ · restQuat · rotDelta · Qown
 *   scale      = frameScale (diagonal in the bone's own frame)
 */

export interface ProportionParamDef {
  key: string;
  label: string;
  group: string;
  min: number;
  max: number;
  /** Paired params exist per side; values are stored as `<key>_l` / `<key>_r`. */
  sided?: boolean;
}

const F = (key: string, label: string, group: string, min: number, max: number, sided = false): ProportionParamDef => ({
  key,
  label,
  group,
  min,
  max,
  sided,
});

export const PROPORTION_PARAMS: readonly ProportionParamDef[] = [
  F('height', '身高', '整體', 0.8, 1.25),
  F('headBodyRatio', '頭身比', '整體', 0.8, 1.3),
  F('headSize', '頭部大小', '頭頸', 0.7, 1.4),
  F('headWidth', '頭部寬度', '頭頸', 0.75, 1.3),
  F('headHeight', '頭部高度', '頭頸', 0.75, 1.3),
  F('headDepth', '頭部深度', '頭頸', 0.75, 1.3),
  F('neckLength', '頸部長度', '頭頸', 0.7, 1.4),
  F('neckGirth', '頸部粗細', '頭頸', 0.7, 1.4),
  F('shoulderWidth', '肩寬', '肩・胸廓', 0.7, 1.3),
  F('shoulderHeight', '肩高', '肩・胸廓', 0.85, 1.15),
  F('shoulderSlope', '肩部傾斜', '肩・胸廓', 0.7, 1.3),
  F('chestWidth', '胸廓寬度', '肩・胸廓', 0.75, 1.3),
  F('chestDepth', '胸廓厚度', '肩・胸廓', 0.75, 1.3),
  F('chestHeight', '胸廓高度', '肩・胸廓', 0.8, 1.25),
  F('waistLength', '腰部長度', '腰・骨盆', 0.8, 1.25),
  F('waistWidth', '腰部寬度', '腰・骨盆', 0.75, 1.3),
  F('waistDepth', '腰部厚度', '腰・骨盆', 0.75, 1.3),
  F('pelvisWidth', '骨盆寬度', '腰・骨盆', 0.75, 1.3),
  F('pelvisHeight', '骨盆高度', '腰・骨盆', 0.8, 1.25),
  F('pelvisTilt', '骨盆傾斜', '腰・骨盆', 0.7, 1.3),
  F('upperArmLength', '上臂長度', '手臂', 0.75, 1.3, true),
  F('upperArmGirth', '上臂粗細', '手臂', 0.7, 1.45, true),
  F('forearmLength', '前臂長度', '手臂', 0.75, 1.3, true),
  F('forearmGirth', '前臂粗細', '手臂', 0.7, 1.45, true),
  F('handSize', '手掌大小', '手部', 0.7, 1.4, true),
  F('handWidth', '手掌寬度', '手部', 0.75, 1.3, true),
  F('handThickness', '手掌厚度', '手部', 0.75, 1.3, true),
  F('fingerLength_thumb', '拇指長度', '手指', 0.7, 1.4, true),
  F('fingerGirth_thumb', '拇指粗細', '手指', 0.7, 1.4, true),
  F('fingerLength_index', '食指長度', '手指', 0.7, 1.4, true),
  F('fingerGirth_index', '食指粗細', '手指', 0.7, 1.4, true),
  F('fingerLength_middle', '中指長度', '手指', 0.7, 1.4, true),
  F('fingerGirth_middle', '中指粗細', '手指', 0.7, 1.4, true),
  F('fingerLength_ring', '無名指長度', '手指', 0.7, 1.4, true),
  F('fingerGirth_ring', '無名指粗細', '手指', 0.7, 1.4, true),
  F('fingerLength_pinky', '小指長度', '手指', 0.7, 1.4, true),
  F('fingerGirth_pinky', '小指粗細', '手指', 0.7, 1.4, true),
  F('thighLength', '大腿長度', '腿部', 0.75, 1.3, true),
  F('thighGirth', '大腿粗細', '腿部', 0.7, 1.45, true),
  F('calfLength', '小腿長度', '腿部', 0.75, 1.3, true),
  F('calfGirth', '小腿粗細', '腿部', 0.7, 1.45, true),
  F('footLength', '腳掌長度', '足部', 0.75, 1.35, true),
  F('footWidth', '腳掌寬度', '足部', 0.75, 1.3, true),
  F('footThickness', '腳掌厚度', '足部', 0.75, 1.3, true),
];

export const PROPORTION_PARAM_BY_KEY: ReadonlyMap<string, ProportionParamDef> = new Map(
  PROPORTION_PARAMS.map((p) => [p.key, p])
);

/** Reads a proportion factor (1 = neutral) with clamping to the def range. */
export function proportionFactor(values: Record<string, number>, key: string): number {
  const def = PROPORTION_PARAM_BY_KEY.get(key);
  const raw = values[key];
  if (raw === undefined || !Number.isFinite(raw)) return 1;
  if (!def) return raw;
  return Math.max(def.min, Math.min(def.max, raw));
}

function sidedFactor(values: Record<string, number>, base: string, side: 'l' | 'r'): number {
  return proportionFactor(values, `${base}_${side}`);
}

export interface ProportionBoneInput {
  name: string;
  parentName: string | null;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
}

export interface ProportionResult {
  /** Final local positions (frame-compensated), ready to assign to bones. */
  positions: Map<string, THREE.Vector3>;
  /** Pre-pose local quaternions: Qparent⁻¹ · rest · rotDelta · Qown. */
  quaternions: Map<string, THREE.Quaternion>;
  /** Diagonal scale in each bone's own frame. */
  scales: Map<string, THREE.Vector3>;
  /** Anatomical (pre-compensation) local positions — feed to pose math as live rest positions. */
  anatomicalPositions: Map<string, THREE.Vector3>;
}

export interface ProportionMeasurements {
  /** Rest total height (bounding box) in meters. */
  totalHeight: number;
  /** Rest head-mesh height above the head joint, in meters. */
  headHeightAboveJoint: number;
}

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const SIDES = ['l', 'r'] as const;

/** Bones whose children intentionally follow their scale (no compensation). */
const NO_COMPENSATE = new Set(['hand_l', 'hand_r']);

export function computeProportionTransforms(
  bones: ProportionBoneInput[],
  values: Record<string, number>,
  measurements: ProportionMeasurements
): ProportionResult {
  const byName = new Map(bones.map((b) => [b.name, b]));
  const childrenOf = new Map<string, string[]>();
  for (const b of bones) {
    if (b.parentName && byName.has(b.parentName)) {
      const arr = childrenOf.get(b.parentName) ?? [];
      arr.push(b.name);
      childrenOf.set(b.parentName, arr);
    }
  }

  // ---- working state -------------------------------------------------------
  const posFactor = new Map<string, number>(); // multiplies this bone's rest local position
  const posOffset = new Map<string, THREE.Vector3>(); // added in parent anatomical frame
  const frameScale = new Map<string, [number, number, number]>(); // [u, axial, v]
  const rotDelta = new Map<string, THREE.Quaternion>();
  const len = (bone: string, f: number) => {
    if (!byName.has(bone) || f === 1) return;
    posFactor.set(bone, (posFactor.get(bone) ?? 1) * f);
  };
  const offset = (bone: string, v: THREE.Vector3) => {
    if (!byName.has(bone)) return;
    const cur = posOffset.get(bone) ?? new THREE.Vector3();
    cur.add(v);
    posOffset.set(bone, cur);
  };
  const frame = (bone: string, u: number, axial: number, v: number) => {
    if (!byName.has(bone)) return;
    const cur = frameScale.get(bone) ?? [1, 1, 1];
    frameScale.set(bone, [cur[0] * u, cur[1] * axial, cur[2] * v]);
  };
  const rot = (bone: string, q: THREE.Quaternion) => {
    if (!byName.has(bone)) return;
    const cur = rotDelta.get(bone) ?? new THREE.Quaternion();
    cur.multiply(q);
    rotDelta.set(bone, cur);
  };
  const axisAngle = (x: number, y: number, z: number, deg: number) =>
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), THREE.MathUtils.degToRad(deg));

  // ---- overall -------------------------------------------------------------
  const heightF = proportionFactor(values, 'height');
  const ratioF = proportionFactor(values, 'headBodyRatio');
  // Head-body ratio: head scales by 1/f; the height chain scales by g so the
  // total height stays (approximately) constant while the ratio changes.
  let chainF = heightF;
  if (ratioF !== 1 && measurements.totalHeight > 0 && measurements.headHeightAboveJoint > 0) {
    const headH = measurements.headHeightAboveJoint;
    const H = measurements.totalHeight;
    const g = (H - headH / ratioF) / Math.max(0.05, H - headH);
    chainF *= Math.max(0.5, Math.min(1.8, g));
  }
  if (chainF !== 1) {
    for (const seg of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'calf_l', 'calf_r', 'foot_l', 'foot_r']) {
      len(seg, chainF);
    }
  }

  // ---- head & neck -----------------------------------------------------------
  const headSize = proportionFactor(values, 'headSize') * (ratioF !== 1 ? 1 / ratioF : 1);
  if (headSize !== 1) frame('head', headSize, headSize, headSize);
  const hw = proportionFactor(values, 'headWidth');
  const hh = proportionFactor(values, 'headHeight');
  const hd = proportionFactor(values, 'headDepth');
  if (hw !== 1 || hh !== 1 || hd !== 1) frame('head', hw, hh, hd);
  len('head', proportionFactor(values, 'neckLength'));
  const neckG = proportionFactor(values, 'neckGirth');
  if (neckG !== 1) frame('neck_01', neckG, 1, neckG);

  // ---- shoulders & chest -----------------------------------------------------
  const shoulderW = proportionFactor(values, 'shoulderWidth');
  len('upperarm_l', shoulderW);
  len('upperarm_r', shoulderW);
  const shoulderH = proportionFactor(values, 'shoulderHeight');
  if (shoulderH !== 1) {
    for (const side of SIDES) {
      const clav = byName.get(`clavicle_${side}`);
      if (clav) offset(`clavicle_${side}`, new THREE.Vector3(0, (shoulderH - 1) * Math.abs(clav.restPos.y), 0));
    }
  }
  const slope = proportionFactor(values, 'shoulderSlope');
  if (slope !== 1) {
    const deg = (slope - 1) * 25;
    rot('clavicle_l', axisAngle(0, 0, 1, deg));
    rot('clavicle_r', axisAngle(0, 0, 1, -deg));
  }
  const chestW = proportionFactor(values, 'chestWidth');
  const chestD = proportionFactor(values, 'chestDepth');
  if (chestW !== 1 || chestD !== 1) frame('spine_03', chestW, 1, chestD);
  len('spine_03', proportionFactor(values, 'chestHeight'));

  // ---- waist & pelvis ----------------------------------------------------------
  len('spine_02', proportionFactor(values, 'waistLength'));
  const waistW = proportionFactor(values, 'waistWidth');
  const waistD = proportionFactor(values, 'waistDepth');
  if (waistW !== 1 || waistD !== 1) frame('spine_01', waistW, 1, waistD);
  const pelvisW = proportionFactor(values, 'pelvisWidth');
  if (pelvisW !== 1) {
    frame('pelvis', pelvisW, 1, 1);
    for (const side of SIDES) {
      const thigh = byName.get(`thigh_${side}`);
      if (thigh) {
        const dir = side === 'l' ? 1 : -1;
        offset(`thigh_${side}`, new THREE.Vector3(dir * (pelvisW - 1) * Math.abs(thigh.restPos.x), 0, 0));
      }
    }
  }
  const pelvisH = proportionFactor(values, 'pelvisHeight');
  if (pelvisH !== 1) frame('pelvis', 1, pelvisH, 1);
  const tilt = proportionFactor(values, 'pelvisTilt');
  if (tilt !== 1) rot('pelvis', axisAngle(1, 0, 0, (tilt - 1) * 30));

  // ---- arms, hands, fingers -----------------------------------------------------
  for (const side of SIDES) {
    len(`lowerarm_${side}`, sidedFactor(values, 'upperArmLength', side));
    const uag = sidedFactor(values, 'upperArmGirth', side);
    if (uag !== 1) frame(`upperarm_${side}`, uag, 1, uag);
    len(`hand_${side}`, sidedFactor(values, 'forearmLength', side));
    const fag = sidedFactor(values, 'forearmGirth', side);
    if (fag !== 1) frame(`lowerarm_${side}`, fag, 1, fag);

    const hs = sidedFactor(values, 'handSize', side);
    if (hs !== 1) frame(`hand_${side}`, hs, hs, hs);
    const hwd = sidedFactor(values, 'handWidth', side);
    const hth = sidedFactor(values, 'handThickness', side);
    if (hwd !== 1 || hth !== 1) frame(`hand_${side}`, hwd, 1, hth);

    for (const finger of FINGERS) {
      const fl = sidedFactor(values, `fingerLength_${finger}`, side);
      const fg = sidedFactor(values, `fingerGirth_${finger}`, side);
      if (fl !== 1) {
        len(`${finger}_02_${side}`, fl);
        len(`${finger}_03_${side}`, fl);
        frame(`${finger}_03_${side}`, 1, fl, 1);
      }
      if (fg !== 1) {
        frame(`${finger}_01_${side}`, fg, 1, fg);
        frame(`${finger}_02_${side}`, fg, 1, fg);
        frame(`${finger}_03_${side}`, fg, 1, fg);
      }
    }

    // ---- legs & feet -------------------------------------------------------------
    len(`calf_${side}`, sidedFactor(values, 'thighLength', side));
    const tg = sidedFactor(values, 'thighGirth', side);
    if (tg !== 1) frame(`thigh_${side}`, tg, 1, tg);
    len(`foot_${side}`, sidedFactor(values, 'calfLength', side));
    const cg = sidedFactor(values, 'calfGirth', side);
    if (cg !== 1) frame(`calf_${side}`, cg, 1, cg);
    const fl2 = sidedFactor(values, 'footLength', side);
    if (fl2 !== 1) {
      len(`ball_${side}`, fl2);
      frame(`ball_${side}`, 1, fl2, 1);
    }
    const fw = sidedFactor(values, 'footWidth', side);
    const ft = sidedFactor(values, 'footThickness', side);
    if (fw !== 1 || ft !== 1) frame(`foot_${side}`, fw, 1, ft);
  }

  // ---- frames ---------------------------------------------------------------------
  const frameQuat = new Map<string, THREE.Quaternion>();
  const identityQ = new THREE.Quaternion();
  for (const b of bones) {
    const fs = frameScale.get(b.name);
    if (!fs || (fs[0] === 1 && fs[1] === 1 && fs[2] === 1)) {
      frameQuat.set(b.name, identityQ.clone());
      continue;
    }
    if (fs[0] === fs[1] && fs[1] === fs[2]) {
      frameQuat.set(b.name, identityQ.clone()); // uniform scale needs no frame
      continue;
    }
    const kids = (childrenOf.get(b.name) ?? [])
      .map((n) => byName.get(n)!)
      .filter(Boolean)
      .sort((a, c) => c.restPos.lengthSq() - a.restPos.lengthSq());
    // Axis = direction toward the chain-continuing child: prefer a non-sided
    // child (e.g. pelvis -> spine_01, not thigh_l) over a longer sided one.
    const chainKid = kids.find((k) => !/_(l|r)$/.test(k.name));
    const axisSource = chainKid ?? kids[0];
    const axis = axisSource ? axisSource.restPos.clone().normalize() : new THREE.Vector3(0, 1, 0);
    let u = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), axis);
    if (u.lengthSq() < 0.01) u = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), axis);
    u.normalize();
    const v = new THREE.Vector3().crossVectors(u, axis).normalize();
    const m = new THREE.Matrix4().makeBasis(u, axis, v);
    frameQuat.set(b.name, new THREE.Quaternion().setFromRotationMatrix(m));
  }

  // ---- tree walk with parent-frame compensation --------------------------------------
  const positions = new Map<string, THREE.Vector3>();
  const quaternions = new Map<string, THREE.Quaternion>();
  const scales = new Map<string, THREE.Vector3>();
  const anatomicalPositions = new Map<string, THREE.Vector3>();

  const walk = (name: string, parentQ: THREE.Quaternion, parentScale: THREE.Vector3) => {
    const input = byName.get(name)!;
    const anatomical = input.restPos
      .clone()
      .multiplyScalar(posFactor.get(name) ?? 1)
      .add(posOffset.get(name) ?? new THREE.Vector3());
    anatomicalPositions.set(name, anatomical.clone());

    const invParentQ = parentQ.clone().invert();
    const local = anatomical.clone().applyQuaternion(invParentQ);
    local.set(local.x / parentScale.x, local.y / parentScale.y, local.z / parentScale.z);
    positions.set(name, local);

    const ownQ = frameQuat.get(name) ?? identityQ;
    const q = invParentQ
      .clone()
      .multiply(input.restQuat)
      .multiply(rotDelta.get(name) ?? identityQ)
      .multiply(ownQ);
    quaternions.set(name, q);

    const fs = frameScale.get(name) ?? [1, 1, 1];
    const scaleVec = new THREE.Vector3(fs[0], fs[1], fs[2]);
    scales.set(name, scaleVec);

    const childQ = NO_COMPENSATE.has(name) ? identityQ : ownQ;
    const childScale = NO_COMPENSATE.has(name) ? new THREE.Vector3(1, 1, 1) : scaleVec;
    for (const child of childrenOf.get(name) ?? []) walk(child, childQ, childScale);
  };

  for (const b of bones) {
    if (!b.parentName || !byName.has(b.parentName)) {
      walk(b.name, identityQ, new THREE.Vector3(1, 1, 1));
    }
  }

  return { positions, quaternions, scales, anatomicalPositions };
}

/** True when every stored factor is neutral (fast path / reset checks). */
export function proportionsAreNeutral(values: Record<string, number>): boolean {
  for (const [k, v] of Object.entries(values)) {
    if (k === 'symmetry') continue;
    if (typeof v === 'number' && Math.abs(v - 1) > 1e-6) return false;
  }
  return true;
}

export function createEmptyProportions(): { symmetry: boolean; values: Record<string, number> } {
  return { symmetry: true, values: {} };
}
