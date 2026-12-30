import * as THREE from 'three';
import type { IkChainId, PoseDomain, PoseLimitMode, TemplateManifest } from './types';

export const STANDARD_RIG_ID = 'jg-human-rig';
export const STANDARD_RIG_VERSION = '2.0.0';

export type RigRegionId =
  | 'root'
  | 'headNeck'
  | 'spine'
  | 'leftArm'
  | 'rightArm'
  | 'leftHand'
  | 'rightHand'
  | 'leftLeg'
  | 'rightLeg';

export interface AxisBounds {
  x: [number, number];
  y: [number, number];
  z: [number, number];
}

export interface JointSpec {
  bone: string;
  semanticName: string;
  label: string;
  region: RigRegionId;
  side: 'center' | 'left' | 'right';
  mirrorBone: string;
  /** Mirror signs across sagittal YZ plane (+X Left, +Y Up, +Z Forward): pitch(+1), yaw(-1), roll(-1) */
  mirrorSign: [1 | -1, 1 | -1, 1 | -1];
  axisLabels: [string, string, string];
  /** If true, X angle twists smoothly around the real rest-pose limb longitudinal axis */
  twistSegment?: { parent: string; child: string; sign: 1 | -1 };
  /** Active degrees of freedom shown in inspector */
  dof: [boolean, boolean, boolean];
  limits: Record<PoseLimitMode, AxisBounds>;
}

export const RIG_REGION_LABELS: Record<RigRegionId, string> = {
  root: '全身根節點／骨盆',
  headNeck: '頭部與頸部',
  spine: '脊椎（胸腰分段）',
  leftArm: '左肩與左手臂',
  rightArm: '右肩與右手臂',
  leftHand: '左手掌與五指',
  rightHand: '右手掌與五指',
  leftLeg: '左腿與左腳掌',
  rightLeg: '右腿與右腳掌',
};

function makeLimits(
  rx: [number, number],
  ry: [number, number],
  rz: [number, number],
  stylizedScale = 1.28
): Record<PoseLimitMode, AxisBounds> {
  const expand = ([lo, hi]: [number, number]): [number, number] => [
    Math.max(-180, Math.round(lo * stylizedScale)),
    Math.min(180, Math.round(hi * stylizedScale)),
  ];
  return {
    realistic: { x: rx, y: ry, z: rz },
    stylized: { x: expand(rx), y: expand(ry), z: expand(rz) },
    free: { x: [-180, 180], y: [-180, 180], z: [-180, 180] },
  };
}

function fingerSpecs(side: 'l' | 'r'): JointSpec[] {
  const isL = side === 'l';
  const opp = isL ? 'r' : 'l';
  const region: RigRegionId = isL ? 'leftHand' : 'rightHand';
  const sideName = isL ? '左' : '右';
  const sSide: 'left' | 'right' = isL ? 'left' : 'right';
  const specs: JointSpec[] = [];

  // Thumb (CMC opposition + MCP + IP)
  specs.push(
    {
      bone: `thumb_01_${side}`,
      semanticName: `${sSide}ThumbProximal`,
      label: `${sideName}拇指根（對掌）`,
      region,
      side: sSide,
      mirrorBone: `thumb_01_${opp}`,
      mirrorSign: [1, -1, -1],
      axisLabels: ['屈伸 (X)', '對掌內旋 (Y)', '外展張合 (Z)'],
      dof: [true, true, true],
      limits: makeLimits([-35, 70], [-55, 65], [-55, 55]),
    },
    {
      bone: `thumb_02_${side}`,
      semanticName: `${sSide}ThumbIntermediate`,
      label: `${sideName}拇指中節`,
      region,
      side: sSide,
      mirrorBone: `thumb_02_${opp}`,
      mirrorSign: [1, -1, -1],
      axisLabels: ['彎曲 (X)', '微旋 (Y)', '微偏 (Z)'],
      dof: [true, false, true],
      limits: makeLimits([-15, 75], [-10, 10], [-20, 20]),
    },
    {
      bone: `thumb_03_${side}`,
      semanticName: `${sSide}ThumbDistal`,
      label: `${sideName}拇指末節`,
      region,
      side: sSide,
      mirrorBone: `thumb_03_${opp}`,
      mirrorSign: [1, -1, -1],
      axisLabels: ['彎曲 (X)', '', ''],
      dof: [true, false, false],
      limits: makeLimits([-15, 80], [0, 0], [0, 0]),
    }
  );

  const fingers: Array<{ key: string; zh: string; sem: string }> = [
    { key: 'index', zh: '食指', sem: 'Index' },
    { key: 'middle', zh: '中指', sem: 'Middle' },
    { key: 'ring', zh: '無名指', sem: 'Ring' },
    { key: 'pinky', zh: '小指', sem: 'Pinky' },
  ];

  for (const f of fingers) {
    specs.push(
      {
        bone: `${f.key}_01_${side}`,
        semanticName: `${sSide}${f.sem}Proximal`,
        label: `${sideName}${f.zh}根節`,
        region,
        side: sSide,
        mirrorBone: `${f.key}_01_${opp}`,
        mirrorSign: [1, -1, -1],
        axisLabels: ['彎曲／伸展 (X)', '張開／併攏 (Y)', '軸旋 (Z)'],
        dof: [true, true, false],
        limits: makeLimits([-20, 95], [-25, 25], [-10, 10]),
      },
      {
        bone: `${f.key}_02_${side}`,
        semanticName: `${sSide}${f.sem}Intermediate`,
        label: `${sideName}${f.zh}中節`,
        region,
        side: sSide,
        mirrorBone: `${f.key}_02_${opp}`,
        mirrorSign: [1, -1, -1],
        axisLabels: ['彎曲 (X)', '', ''],
        dof: [true, false, false],
        limits: makeLimits([0, 105], [0, 0], [0, 0]),
      },
      {
        bone: `${f.key}_03_${side}`,
        semanticName: `${sSide}${f.sem}Distal`,
        label: `${sideName}${f.zh}末節`,
        region,
        side: sSide,
        mirrorBone: `${f.key}_03_${opp}`,
        mirrorSign: [1, -1, -1],
        axisLabels: ['彎曲 (X)', '', ''],
        dof: [true, false, false],
        limits: makeLimits([0, 85], [0, 0], [0, 0]),
      }
    );
  }
  return specs;
}

export const JOINT_SPECS: readonly JointSpec[] = [
  // Root & Pelvis
  {
    bone: 'Root',
    semanticName: 'root',
    label: '全身根節點',
    region: 'root',
    side: 'center',
    mirrorBone: 'Root',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前傾／後仰 (X)', '整體轉向 (Y)', '側傾 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-180, 180], [-180, 180], [-180, 180], 1),
  },
  {
    bone: 'pelvis',
    semanticName: 'hips',
    label: '骨盆（重心）',
    region: 'root',
    side: 'center',
    mirrorBone: 'pelvis',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前後傾斜 (X)', '水平旋轉 (Y)', '左右傾斜 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-55, 65], [-65, 65], [-40, 40]),
  },

  // Multi-segment Spine
  {
    bone: 'spine_01',
    semanticName: 'spineLower',
    label: '下脊椎（腰椎）',
    region: 'spine',
    side: 'center',
    mirrorBone: 'spine_01',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前彎／後仰 (X)', '腰部扭轉 (Y)', '左右側彎 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-30, 45], [-35, 35], [-28, 28]),
  },
  {
    bone: 'spine_02',
    semanticName: 'spineMid',
    label: '中脊椎（下胸椎）',
    region: 'spine',
    side: 'center',
    mirrorBone: 'spine_02',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前彎／後仰 (X)', '胸腰扭轉 (Y)', '左右側彎 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-28, 40], [-38, 38], [-25, 25]),
  },
  {
    bone: 'spine_03',
    semanticName: 'chest',
    label: '上脊椎（胸椎）',
    region: 'spine',
    side: 'center',
    mirrorBone: 'spine_03',
    mirrorSign: [1, -1, -1],
    axisLabels: ['挺胸／駝背 (X)', '胸椎旋轉 (Y)', '左右側傾 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-25, 35], [-40, 40], [-25, 25]),
  },

  // Neck & Head
  {
    bone: 'neck_01',
    semanticName: 'neck',
    label: '頸部',
    region: 'headNeck',
    side: 'center',
    mirrorBone: 'neck_01',
    mirrorSign: [1, -1, -1],
    axisLabels: ['頸部前伸／後仰 (X)', '頸部轉動 (Y)', '頸部側傾 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-35, 42], [-45, 45], [-32, 32]),
  },
  {
    bone: 'head',
    semanticName: 'head',
    label: '頭部',
    region: 'headNeck',
    side: 'center',
    mirrorBone: 'head',
    mirrorSign: [1, -1, -1],
    axisLabels: ['低頭／抬頭 (X)', '左右轉頭 (Y)', '左右側傾 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-42, 48], [-70, 70], [-38, 38]),
  },

  // Left Arm (Clavicle, UpperArm, Twist, LowerArm/Elbow, ForearmTwist, Wrist/Hand)
  {
    bone: 'clavicle_l',
    semanticName: 'leftShoulder',
    label: '左鎖骨（聳肩／前後）',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'clavicle_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['軸微旋 (X)', '前伸／後收 (Y)', '聳肩／壓肩 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-15, 15], [-25, 30], [-15, 32]),
  },
  {
    bone: 'upperarm_l',
    semanticName: 'leftUpperArm',
    label: '左肩關節（上臂）',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'upperarm_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前舉／後伸 (X)', '內旋／外旋 (Y)', '外展／內收 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-165, 85], [-100, 100], [-65, 115]),
  },
  {
    bone: 'upperarm_twist_l',
    semanticName: 'leftUpperArmTwist',
    label: '左上臂漸進扭轉',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'upperarm_twist_r',
    mirrorSign: [-1, 1, 1],
    axisLabels: ['上臂軸旋 (扭轉)', '', ''],
    twistSegment: { parent: 'upperarm_l', child: 'lowerarm_l', sign: 1 },
    dof: [true, false, false],
    limits: makeLimits([-75, 75], [0, 0], [0, 0]),
  },
  {
    bone: 'lowerarm_l',
    semanticName: 'leftLowerArm',
    label: '左手肘（前臂屈伸）',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'lowerarm_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['手肘屈曲 (X)', '前臂轉向 (Y)', '手肘內收屈曲 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-145, 5], [-145, 35], [-20, 145]),
  },
  {
    bone: 'lowerarm_twist_l',
    semanticName: 'leftForearmTwist',
    label: '左前臂旋前／旋後',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'lowerarm_twist_r',
    mirrorSign: [-1, 1, 1],
    axisLabels: ['旋前／旋後 (前臂軸)', '', ''],
    twistSegment: { parent: 'lowerarm_l', child: 'hand_l', sign: 1 },
    dof: [true, false, false],
    limits: makeLimits([-90, 90], [0, 0], [0, 0]),
  },
  {
    bone: 'hand_l',
    semanticName: 'leftHand',
    label: '左手腕／手掌',
    region: 'leftArm',
    side: 'left',
    mirrorBone: 'hand_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['手腕上下屈伸 (X)', '手腕左右偏移 (Y)', '掌部微旋 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-75, 75], [-38, 38], [-45, 45]),
  },

  // Right Arm
  {
    bone: 'clavicle_r',
    semanticName: 'rightShoulder',
    label: '右鎖骨（聳肩／前後）',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'clavicle_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['軸微旋 (X)', '前伸／後收 (Y)', '壓肩／聳肩 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-15, 15], [-30, 25], [-32, 15]),
  },
  {
    bone: 'upperarm_r',
    semanticName: 'rightUpperArm',
    label: '右肩關節（上臂）',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'upperarm_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['前舉／後伸 (X)', '內旋／外旋 (Y)', '內收／外展 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-165, 85], [-100, 100], [-115, 65]),
  },
  {
    bone: 'upperarm_twist_r',
    semanticName: 'rightUpperArmTwist',
    label: '右上臂漸進扭轉',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'upperarm_twist_l',
    mirrorSign: [-1, 1, 1],
    axisLabels: ['上臂軸旋 (扭轉)', '', ''],
    twistSegment: { parent: 'upperarm_r', child: 'lowerarm_r', sign: 1 },
    dof: [true, false, false],
    limits: makeLimits([-75, 75], [0, 0], [0, 0]),
  },
  {
    bone: 'lowerarm_r',
    semanticName: 'rightLowerArm',
    label: '右手肘（前臂屈伸）',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'lowerarm_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['手肘屈曲 (X)', '前臂轉向 (Y)', '手肘內收屈曲 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-145, 5], [-35, 145], [-145, 20]),
  },
  {
    bone: 'lowerarm_twist_r',
    semanticName: 'rightForearmTwist',
    label: '右前臂旋前／旋後',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'lowerarm_twist_l',
    mirrorSign: [-1, 1, 1],
    axisLabels: ['旋前／旋後 (前臂軸)', '', ''],
    twistSegment: { parent: 'lowerarm_r', child: 'hand_r', sign: 1 },
    dof: [true, false, false],
    limits: makeLimits([-90, 90], [0, 0], [0, 0]),
  },
  {
    bone: 'hand_r',
    semanticName: 'rightHand',
    label: '右手腕／手掌',
    region: 'rightArm',
    side: 'right',
    mirrorBone: 'hand_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['手腕上下屈伸 (X)', '手腕左右偏移 (Y)', '掌部微旋 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-75, 75], [-38, 38], [-45, 45]),
  },

  // Left & Right 15-bone Hands
  ...fingerSpecs('l'),
  ...fingerSpecs('r'),

  // Left Leg & Foot
  {
    bone: 'thigh_l',
    semanticName: 'leftUpperLeg',
    label: '左髖關節（大腿）',
    region: 'leftLeg',
    side: 'left',
    mirrorBone: 'thigh_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['抬腿／後伸 (X)', '內旋／外旋 (Y)', '外展／內收 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-130, 45], [-50, 50], [-30, 95]),
  },
  {
    bone: 'calf_l',
    semanticName: 'leftLowerLeg',
    label: '左膝蓋（小腿）',
    region: 'leftLeg',
    side: 'left',
    mirrorBone: 'calf_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['膝蓋彎曲 (X)', '小腿微旋 (Y)', ''],
    dof: [true, true, false],
    limits: makeLimits([0, 145], [-15, 15], [0, 0]),
  },
  {
    bone: 'foot_l',
    semanticName: 'leftFoot',
    label: '左腳踝',
    region: 'leftLeg',
    side: 'left',
    mirrorBone: 'foot_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['背屈／蹠屈 (X)', '腳掌旋轉 (Y)', '內翻／外翻 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-45, 55], [-35, 35], [-35, 35]),
  },
  {
    bone: 'ball_l',
    semanticName: 'leftToes',
    label: '左前腳掌／腳趾',
    region: 'leftLeg',
    side: 'left',
    mirrorBone: 'ball_r',
    mirrorSign: [1, -1, -1],
    axisLabels: ['腳趾屈伸 (X)', '', ''],
    dof: [true, false, false],
    limits: makeLimits([-50, 45], [0, 0], [0, 0]),
  },

  // Right Leg & Foot
  {
    bone: 'thigh_r',
    semanticName: 'rightUpperLeg',
    label: '右髖關節（大腿）',
    region: 'rightLeg',
    side: 'right',
    mirrorBone: 'thigh_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['抬腿／後伸 (X)', '內旋／外旋 (Y)', '內收／外展 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-130, 45], [-50, 50], [-95, 30]),
  },
  {
    bone: 'calf_r',
    semanticName: 'rightLowerLeg',
    label: '右膝蓋（小腿）',
    region: 'rightLeg',
    side: 'right',
    mirrorBone: 'calf_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['膝蓋彎曲 (X)', '小腿微旋 (Y)', ''],
    dof: [true, true, false],
    limits: makeLimits([0, 145], [-15, 15], [0, 0]),
  },
  {
    bone: 'foot_r',
    semanticName: 'rightFoot',
    label: '右腳踝',
    region: 'rightLeg',
    side: 'right',
    mirrorBone: 'foot_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['背屈／蹠屈 (X)', '腳掌旋轉 (Y)', '外翻／內翻 (Z)'],
    dof: [true, true, true],
    limits: makeLimits([-45, 55], [-35, 35], [-35, 35]),
  },
  {
    bone: 'ball_r',
    semanticName: 'rightToes',
    label: '右前腳掌／腳趾',
    region: 'rightLeg',
    side: 'right',
    mirrorBone: 'ball_l',
    mirrorSign: [1, -1, -1],
    axisLabels: ['腳趾屈伸 (X)', '', ''],
    dof: [true, false, false],
    limits: makeLimits([-50, 45], [0, 0], [0, 0]),
  },
];

export const JOINT_SPEC_BY_BONE: ReadonlyMap<string, JointSpec> = new Map(
  JOINT_SPECS.map((s) => [s.bone, s])
);

export const ALLOWED_BONE_NAMES: ReadonlySet<string> = new Set(JOINT_SPECS.map((s) => s.bone));

export const STANDARD_BONE_MAPPING: Record<string, string> = Object.fromEntries(
  JOINT_SPECS.map((s) => [s.semanticName, s.bone])
);

export function getJointsByRegion(region: RigRegionId): JointSpec[] {
  return JOINT_SPECS.filter((s) => s.region === region);
}

export function clampJointEulerDeg(
  bone: string,
  deg: [number, number, number],
  mode: PoseLimitMode
): [number, number, number] {
  const spec = JOINT_SPEC_BY_BONE.get(bone);
  if (!spec) {
    return [
      Number.isFinite(deg[0]) ? Math.max(-180, Math.min(180, deg[0])) : 0,
      Number.isFinite(deg[1]) ? Math.max(-180, Math.min(180, deg[1])) : 0,
      Number.isFinite(deg[2]) ? Math.max(-180, Math.min(180, deg[2])) : 0,
    ];
  }
  const lim = spec.limits[mode];
  const clampAxis = (v: number, [lo, hi]: [number, number], enabled: boolean): number => {
    if (!Number.isFinite(v)) return 0;
    if (!enabled && mode !== 'free') return 0;
    return +Math.max(lo, Math.min(hi, v)).toFixed(2);
  };
  return [
    clampAxis(deg[0], lim.x, spec.dof[0]),
    clampAxis(deg[1], lim.y, spec.dof[1]),
    clampAxis(deg[2], lim.z, spec.dof[2]),
  ];
}

const _eulerTmp = new THREE.Euler(0, 0, 0, 'XYZ');
const _axisTmp = new THREE.Vector3();
const _axisSpreadTmp = new THREE.Vector3();
const _axisRollTmp = new THREE.Vector3();
const _matFingerTmp = new THREE.Matrix4();
const _qLocalTmp = new THREE.Quaternion();
const _qBasisTmp = new THREE.Quaternion();
const _qBasisInvTmp = new THREE.Quaternion();

/**
 * Computes an exact anatomical local basis quaternion for MPFB2 A-pose finger/thumb bones,
 * so +X rotation ALWAYS curls palmarly into the palm and Y spreads in the palm plane.
 */
function getDigitBasisQuaternion(bone: string, out: THREE.Quaternion): boolean {
  const m = /^(thumb|index|middle|ring|pinky)_0[123]_(l|r)$/.exec(bone);
  if (!m) return false;
  const digit = m[1];
  const isLeft = m[2] === 'l';
  if (digit === 'thumb') {
    // Right thumb curls inward/down across palm; left mirrors axial vector (ax, -ay, -az)
    _axisTmp.set(0.55, isLeft ? 0.45 : -0.45, isLeft ? 0.70 : -0.70).normalize();
    _axisRollTmp.set(isLeft ? -0.68 : 0.68, -0.25, 0.69).normalize();
  } else {
    // Verified MPFB2 palmar flexion axis from jg-adult-male.template.json rightIndexPipDeg
    _axisTmp.set(0.586506, isLeft ? -0.605154 : 0.605154, isLeft ? -0.53833 : 0.53833).normalize();
    _axisRollTmp.set(isLeft ? 0.13 : -0.13, -0.55, 0.82).normalize();
  }
  _axisSpreadTmp.crossVectors(_axisRollTmp, _axisTmp).normalize();
  _axisRollTmp.crossVectors(_axisTmp, _axisSpreadTmp).normalize();
  _matFingerTmp.makeBasis(_axisTmp, _axisSpreadTmp, _axisRollTmp);
  out.setFromRotationMatrix(_matFingerTmp);
  return true;
}

/**
 * Computes the local bone quaternion from anatomical Euler degrees.
 * - For limb twist bones (upperarm_twist_l/r, lowerarm_twist_l/r), rotates purely around rest longitudinal limb vector.
 * - For finger/thumb bones, conjugates into the verified anatomical palmar-flexion basis so +X curls cleanly into the palm!
 */
export function jointDegToQuaternion(
  bone: string,
  deg: [number, number, number],
  manifest?: TemplateManifest,
  out = new THREE.Quaternion()
): THREE.Quaternion {
  const spec = JOINT_SPEC_BY_BONE.get(bone);
  if (spec?.twistSegment && manifest) {
    const childLocal = manifest.skeleton.restLocalPositions[spec.twistSegment.child];
    if (childLocal) {
      _axisTmp.set(childLocal[0], childLocal[1], childLocal[2]);
      if (_axisTmp.lengthSq() > 1e-8) {
        _axisTmp.normalize().multiplyScalar(spec.twistSegment.sign);
        return out.setFromAxisAngle(_axisTmp, THREE.MathUtils.degToRad(deg[0]));
      }
    }
  }
  if (getDigitBasisQuaternion(bone, _qBasisTmp)) {
    _eulerTmp.set(
      THREE.MathUtils.degToRad(deg[0]),
      THREE.MathUtils.degToRad(deg[1]),
      THREE.MathUtils.degToRad(deg[2]),
      'XYZ'
    );
    _qLocalTmp.setFromEuler(_eulerTmp);
    _qBasisInvTmp.copy(_qBasisTmp).invert();
    return out.copy(_qBasisTmp).multiply(_qLocalTmp).multiply(_qBasisInvTmp).normalize();
  }
  _eulerTmp.set(
    THREE.MathUtils.degToRad(deg[0]),
    THREE.MathUtils.degToRad(deg[1]),
    THREE.MathUtils.degToRad(deg[2]),
    'XYZ'
  );
  return out.setFromEuler(_eulerTmp);
}

export function quaternionToJointDeg(
  bone: string,
  q: THREE.Quaternion,
  manifest?: TemplateManifest
): [number, number, number] {
  const spec = JOINT_SPEC_BY_BONE.get(bone);
  if (spec?.twistSegment && manifest) {
    const childLocal = manifest.skeleton.restLocalPositions[spec.twistSegment.child];
    if (childLocal) {
      _axisTmp.set(childLocal[0], childLocal[1], childLocal[2]).normalize().multiplyScalar(spec.twistSegment.sign);
      // Signed twist angle around longitudinal axis
      const dotV = q.x * _axisTmp.x + q.y * _axisTmp.y + q.z * _axisTmp.z;
      const angleRad = 2 * Math.atan2(dotV, q.w);
      let deg = THREE.MathUtils.radToDeg(angleRad);
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      return [+deg.toFixed(2), 0, 0];
    }
  }
  if (getDigitBasisQuaternion(bone, _qBasisTmp)) {
    _qBasisInvTmp.copy(_qBasisTmp).invert();
    _qLocalTmp.copy(_qBasisInvTmp).multiply(q).multiply(_qBasisTmp).normalize();
    _eulerTmp.setFromQuaternion(_qLocalTmp, 'XYZ');
    return [
      +THREE.MathUtils.radToDeg(_eulerTmp.x).toFixed(2),
      +THREE.MathUtils.radToDeg(_eulerTmp.y).toFixed(2),
      +THREE.MathUtils.radToDeg(_eulerTmp.z).toFixed(2),
    ];
  }
  _eulerTmp.setFromQuaternion(q, 'XYZ');
  return [
    +THREE.MathUtils.radToDeg(_eulerTmp.x).toFixed(2),
    +THREE.MathUtils.radToDeg(_eulerTmp.y).toFixed(2),
    +THREE.MathUtils.radToDeg(_eulerTmp.z).toFixed(2),
  ];
}

/**
 * Mirrors an entire PoseDomain across the left/right sagittal plane cleanly.
 */
export function mirrorPoseDomain(pose: PoseDomain): PoseDomain {
  const src = pose.boneRotations ?? {};
  const nextRot: Record<string, [number, number, number]> = {};
  for (const spec of JOINT_SPECS) {
    const orig = src[spec.bone];
    if (!orig) continue;
    const [sx, sy, sz] = spec.mirrorSign;
    nextRot[spec.mirrorBone] = [
      +(orig[0] * sx).toFixed(2),
      +(orig[1] * sy).toFixed(2),
      +(orig[2] * sz).toFixed(2),
    ];
  }
  const rootPos = pose.rootPosition ? ([-pose.rootPosition[0], pose.rootPosition[1], pose.rootPosition[2]] as [number, number, number]) : undefined;
  const rootRot = pose.rootRotation ? ([pose.rootRotation[0], -pose.rootRotation[1], -pose.rootRotation[2]] as [number, number, number]) : undefined;
  const pelvisOff = pose.pelvisOffset ? ([-pose.pelvisOffset[0], pose.pelvisOffset[1], pose.pelvisOffset[2]] as [number, number, number]) : undefined;

  // Swap IK targets L <-> R and mirror X
  const nextIk: PoseDomain['ikChains'] = {};
  if (pose.ikChains) {
    const swapMap: Record<IkChainId, IkChainId> = {
      leftHand: 'rightHand',
      rightHand: 'leftHand',
      leftFoot: 'rightFoot',
      rightFoot: 'leftFoot',
    };
    for (const [k, v] of Object.entries(pose.ikChains) as Array<[IkChainId, NonNullable<PoseDomain['ikChains']>[IkChainId]]>) {
      if (!v) continue;
      const dst = swapMap[k];
      nextIk[dst] = {
        enabled: v.enabled,
        pinned: v.pinned,
        target: [-v.target[0], v.target[1], v.target[2]],
        poleOffset: [-v.poleOffset[0], v.poleOffset[1], v.poleOffset[2]],
      };
    }
  }

  return {
    ...pose,
    joints: { ...pose.joints, rightElbowDeg: 0, rightIndexPipDeg: 0 },
    boneRotations: nextRot,
    rootPosition: rootPos,
    rootRotation: rootRot,
    pelvisOffset: pelvisOff,
    ikChains: Object.keys(nextIk).length > 0 ? nextIk : pose.ikChains,
  };
}

/**
 * Generates clean anatomically-coordinated 15-bone hand rotations for whole-hand Fist/Open/Spread/Thumb-Opposition macros.
 * Finger flexion curls cleanly along each digit's natural palmar flexion direction.
 */
export function buildHandMacroRotations(
  side: 'l' | 'r',
  curl: number, // -0.25 (hyper-open) .. 0 (relaxed) .. 1.0 (full fist)
  spread = 0, // -0.5 (closed together) .. 1.0 (wide open spread)
  thumbOpp = 0 // 0 (relaxed) .. 1.0 (full thumb opposition across palm)
): Record<string, [number, number, number]> {
  const s = side === 'l' ? 1 : -1;
  const out: Record<string, [number, number, number]> = {};
  const c = Math.max(-0.25, Math.min(1.1, curl));
  const sp = Math.max(-0.6, Math.min(1.0, spread));
  const to = Math.max(-0.3, Math.min(1.0, thumbOpp));

  // Four fingers curl inward (+X flexion bends palmarly because rest fingers point +Z and slightly -Y)
  const fingerMap: Array<{ name: string; spreadMul: number; curlBias: number }> = [
    { name: 'index', spreadMul: -1.0, curlBias: 0.96 },
    { name: 'middle', spreadMul: -0.2, curlBias: 1.0 },
    { name: 'ring', spreadMul: 0.6, curlBias: 1.03 },
    { name: 'pinky', spreadMul: 1.2, curlBias: 1.06 },
  ];
  for (const f of fingerMap) {
    const fc = c * f.curlBias;
    out[`${f.name}_01_${side}`] = [+(fc * 82).toFixed(1), +(sp * f.spreadMul * 18 * s).toFixed(1), 0];
    out[`${f.name}_02_${side}`] = [+(Math.max(0, fc) * 95).toFixed(1), 0, 0];
    out[`${f.name}_03_${side}`] = [+(Math.max(0, fc) * 72).toFixed(1), 0, 0];
  }

  // Thumb opposition & curl
  out[`thumb_01_${side}`] = [
    +(to * 42 + Math.max(0, c) * 18).toFixed(1),
    +((to * 48 + Math.max(0, c) * 14) * s).toFixed(1),
    +((-to * 24 + sp * 20) * s).toFixed(1),
  ];
  out[`thumb_02_${side}`] = [+(Math.max(0, c) * 52 + to * 18).toFixed(1), 0, 0];
  out[`thumb_03_${side}`] = [+(Math.max(0, c) * 58).toFixed(1), 0, 0];
  return out;
}

export function getDefaultIkChains(): Record<IkChainId, { enabled: boolean; pinned: boolean; target: [number, number, number]; poleOffset: [number, number, number] }> {
  return {
    leftHand: { enabled: false, pinned: false, target: [0.51, 1.04, 0.20], poleOffset: [0.15, -0.15, -0.45] },
    rightHand: { enabled: false, pinned: false, target: [-0.51, 1.04, 0.20], poleOffset: [-0.15, -0.15, -0.45] },
    leftFoot: { enabled: false, pinned: true, target: [0.20, 0.072, 0.015], poleOffset: [0.05, 0.0, 0.55] },
    rightFoot: { enabled: false, pinned: true, target: [-0.20, 0.072, 0.015], poleOffset: [-0.05, 0.0, 0.55] },
  };
}
