import type { AnatomicalPartId, ControlKey } from './types';

export interface AnatomyNode {
  id: AnatomicalPartId;
  label: string;
  parentId: AnatomicalPartId | null;
  children: AnatomicalPartId[];
  controls: ControlKey[];
  /** Primary reference bone(s) used to compute live focus center & selection reticle */
  focusBones: string[];
  /** Extra vertical/forward offset in meters relative to focus bone centroid */
  focusOffset?: [number, number, number];
  /** Camera distance in meters when double-clicked to focus */
  focusDistance: number;
  /** Optional azimuth/elevation hint in degrees when focusing */
  focusViewAngles?: { azDeg: number; elDeg: number };
  /** Description shown when a part has no editable parameters in Phase 1 */
  statusNote?: string;
}

export const ANATOMY_NODES: Record<AnatomicalPartId, AnatomyNode> = {
  human: {
    id: 'human',
    label: '人體',
    parentId: null,
    children: [
      'head',
      'neck',
      'torso',
      'leftArm',
      'rightArm',
      'leftHand',
      'rightHand',
      'leftLeg',
      'rightLeg',
      'leftFoot',
      'rightFoot',
      'outfit',
      'accessories',
    ],
    controls: [
      'shoulderWidth',
      'upperArm',
      'eyeSpacing',
      'noseProjection',
      'rightIndexPipDeg',
      'rightElbowDeg',
    ],
    focusBones: ['spine_02'],
    focusDistance: 3.35,
  },
  head: {
    id: 'head',
    label: '頭部',
    parentId: 'human',
    children: ['headShape', 'hair', 'eyebrows', 'eyes', 'nose', 'mouth', 'ears', 'jaw'],
    controls: ['eyeSpacing', 'noseProjection'],
    focusBones: ['head'],
    focusOffset: [0, 0.04, 0.05],
    focusDistance: 0.68,
  },
  headShape: {
    id: 'headShape',
    label: '頭型',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, 0.06, 0.03],
    focusDistance: 0.66,
    statusNote: '頭型精細塑形將於 Phase 3 開放，目前支援選取與雙擊聚焦檢視。',
  },
  hair: {
    id: 'hair',
    label: '頭髮',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, 0.11, 0.01],
    focusDistance: 0.64,
    focusViewAngles: { azDeg: 32, elDeg: 20 },
    statusNote: '獨立可替換髮型部件（66 束分層短髮）；髮型替換與染色將於 Phase 5 開放。',
  },
  eyebrows: {
    id: 'eyebrows',
    label: '眉毛',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, 0.06, 0.09],
    focusDistance: 0.50,
    statusNote: '眉形塑形與表情控制將於 Phase 3／Phase 4 開放。',
  },
  eyes: {
    id: 'eyes',
    label: '眼睛',
    parentId: 'head',
    children: [],
    controls: ['eyeSpacing'],
    focusBones: ['head'],
    focusOffset: [0, 0.04, 0.09],
    focusDistance: 0.48,
  },
  nose: {
    id: 'nose',
    label: '鼻子',
    parentId: 'head',
    children: [],
    controls: ['noseProjection'],
    focusBones: ['head'],
    focusOffset: [0, 0.01, 0.11],
    focusDistance: 0.48,
    focusViewAngles: { azDeg: -55, elDeg: 4 },
  },
  mouth: {
    id: 'mouth',
    label: '嘴巴',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, -0.025, 0.10],
    focusDistance: 0.48,
    statusNote: '唇形塑形與口腔表情系統將於 Phase 3／Phase 4 開放。',
  },
  ears: {
    id: 'ears',
    label: '耳朵',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, 0.03, 0.01],
    focusDistance: 0.56,
    focusViewAngles: { azDeg: -82, elDeg: 4 },
    statusNote: '耳廓細部參數將於 Phase 3 開放，目前支援選取與聚焦。',
  },
  jaw: {
    id: 'jaw',
    label: '下顎',
    parentId: 'head',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusOffset: [0, -0.055, 0.07],
    focusDistance: 0.52,
    focusViewAngles: { azDeg: -35, elDeg: -5 },
    statusNote: '下顎輪廓塑形將於 Phase 3 開放，下顎張合骨架將於 Phase 4 擴充。',
  },
  neck: {
    id: 'neck',
    label: '頸部',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['neck_01'],
    focusOffset: [0, 0.02, 0.02],
    focusDistance: 0.65,
    statusNote: '頸圍、頸長與頸椎多段姿勢將於 Phase 2／Phase 3 開放。',
  },
  torso: {
    id: 'torso',
    label: '軀幹',
    parentId: 'human',
    children: ['shoulders', 'chest', 'back', 'abdomen', 'pelvis'],
    controls: ['shoulderWidth'],
    focusBones: ['spine_02'],
    focusOffset: [0, 0.08, 0.02],
    focusDistance: 1.45,
  },
  shoulders: {
    id: 'shoulders',
    label: '肩膀',
    parentId: 'torso',
    children: [],
    controls: ['shoulderWidth'],
    focusBones: ['upperarm_l', 'upperarm_r'],
    focusOffset: [0, 0.02, 0.02],
    focusDistance: 1.15,
  },
  chest: {
    id: 'chest',
    label: '胸部',
    parentId: 'torso',
    children: [],
    controls: ['shoulderWidth'],
    focusBones: ['spine_03'],
    focusOffset: [0, 0.14, 0.07],
    focusDistance: 1.10,
  },
  back: {
    id: 'back',
    label: '背部',
    parentId: 'torso',
    children: [],
    controls: ['shoulderWidth'],
    focusBones: ['spine_03'],
    focusOffset: [0, 0.14, -0.08],
    focusDistance: 1.15,
    focusViewAngles: { azDeg: 180, elDeg: 6 },
  },
  abdomen: {
    id: 'abdomen',
    label: '腹部',
    parentId: 'torso',
    children: [],
    controls: [],
    focusBones: ['spine_02'],
    focusOffset: [0, 0.0, 0.08],
    focusDistance: 1.05,
    statusNote: '腰圍與腹肌線條獨立滑桿將於 Phase 3 開放。',
  },
  pelvis: {
    id: 'pelvis',
    label: '骨盆',
    parentId: 'torso',
    children: [],
    controls: [],
    focusBones: ['pelvis'],
    focusOffset: [0, -0.04, 0.02],
    focusDistance: 1.10,
    statusNote: '骨盆傾斜姿勢與臀圍參數將於 Phase 2／Phase 3 開放。',
  },
  leftArm: {
    id: 'leftArm',
    label: '左手臂',
    parentId: 'human',
    children: [],
    controls: ['upperArm'],
    focusBones: ['upperarm_l', 'lowerarm_l'],
    focusDistance: 0.95,
    focusViewAngles: { azDeg: 28, elDeg: 8 },
  },
  rightArm: {
    id: 'rightArm',
    label: '右手臂',
    parentId: 'human',
    children: [],
    controls: ['upperArm', 'rightElbowDeg'],
    focusBones: ['upperarm_r', 'lowerarm_r'],
    focusDistance: 0.95,
    focusViewAngles: { azDeg: -28, elDeg: 8 },
  },
  leftHand: {
    id: 'leftHand',
    label: '左手掌',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['hand_l', 'index_02_l'],
    focusDistance: 0.44,
    focusViewAngles: { azDeg: 35, elDeg: 10 },
    statusNote: '左手完整 15 根手指骨骼已就緒，全手指姿勢控制將於 Phase 2 開放。',
  },
  rightHand: {
    id: 'rightHand',
    label: '右手掌',
    parentId: 'human',
    children: [],
    controls: ['rightIndexPipDeg'],
    focusBones: ['hand_r', 'index_02_r'],
    focusDistance: 0.44,
    focusViewAngles: { azDeg: -35, elDeg: 10 },
  },
  leftLeg: {
    id: 'leftLeg',
    label: '左腿',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['thigh_l', 'calf_l'],
    focusDistance: 1.35,
    focusViewAngles: { azDeg: 20, elDeg: 4 },
    statusNote: '腿長、腿圍與膝髖骨架控制將於 Phase 2／Phase 3 開放。',
  },
  rightLeg: {
    id: 'rightLeg',
    label: '右腿',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['thigh_r', 'calf_r'],
    focusDistance: 1.35,
    focusViewAngles: { azDeg: -20, elDeg: 4 },
    statusNote: '腿長、腿圍與膝髖骨架控制將於 Phase 2／Phase 3 開放。',
  },
  leftFoot: {
    id: 'leftFoot',
    label: '左腳掌',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['foot_l', 'ball_l'],
    focusDistance: 0.58,
    focusViewAngles: { azDeg: 25, elDeg: 18 },
    statusNote: '雙足與十趾幾何已具備，腳掌尺寸與腳趾骨架將於 Phase 2／Phase 3 開放。',
  },
  rightFoot: {
    id: 'rightFoot',
    label: '右腳掌',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['foot_r', 'ball_r'],
    focusDistance: 0.58,
    focusViewAngles: { azDeg: -25, elDeg: 18 },
    statusNote: '雙足與十趾幾何已具備，腳掌尺寸與腳趾骨架將於 Phase 2／Phase 3 開放。',
  },
  outfit: {
    id: 'outfit',
    label: '服裝',
    parentId: 'human',
    children: [],
    controls: ['shoulderWidth', 'upperArm'],
    focusBones: ['spine_02'],
    focusOffset: [0, 0.05, 0.02],
    focusDistance: 1.75,
    statusNote: '示範運動短袖與短褲會隨肩寬與上臂變形同步連動；服裝替換系統將於 Phase 5 開放。',
  },
  accessories: {
    id: 'accessories',
    label: '配件',
    parentId: 'human',
    children: [],
    controls: [],
    focusBones: ['head'],
    focusDistance: 1.80,
    statusNote: '目前尚未掛載配件；獨立配件槽位將於 Phase 5 開放。',
  },
};

export function getAncestorIds(partId: AnatomicalPartId): AnatomicalPartId[] {
  const out: AnatomicalPartId[] = [];
  let cur = ANATOMY_NODES[partId]?.parentId ?? null;
  while (cur) {
    out.push(cur);
    cur = ANATOMY_NODES[cur]?.parentId ?? null;
  }
  return out;
}

export interface HitClassificationInput {
  meshName: string;
  dominantBone: string;
  hitWorld: [number, number, number];
  headWorld: [number, number, number];
  leftEyeWorld: [number, number, number];
  rightEyeWorld: [number, number, number];
  shoulderY: number;
  chestMidY: number;
  pelvisY: number;
  torsoCenterZ: number;
}

/**
 * Pure anatomical classifier mapping a 3D raycast hit (mesh + dominant bone + live world coords)
 * to the exact AnatomicalPartId. Works seamlessly through clothing (TShirt & Shorts) and preserves
 * exact anatomical left (+X) vs right (-X) identification.
 */
export function classifyHitToAnatomicalPart(input: HitClassificationInput): AnatomicalPartId {
  const { meshName, dominantBone, hitWorld, headWorld, leftEyeWorld, rightEyeWorld } = input;
  const [hx, hy, hz] = hitWorld;

  // Direct sub-mesh fast paths
  if (meshName === 'Hair') return 'hair';
  if (meshName === 'Eyes' || meshName === 'Eyelashes') return 'eyes';
  if (meshName === 'MouthInterior') return 'mouth';

  // Hands & individual fingers (left vs right)
  if (/^(hand|thumb|index|middle|ring|pinky)_.*_l$|^hand_l$/.test(dominantBone)) return 'leftHand';
  if (/^(hand|thumb|index|middle|ring|pinky)_.*_r$|^hand_r$/.test(dominantBone)) return 'rightHand';

  // Feet
  if (dominantBone === 'foot_l' || dominantBone === 'ball_l') return 'leftFoot';
  if (dominantBone === 'foot_r' || dominantBone === 'ball_r') return 'rightFoot';

  // Legs (works on bare legs AND through Shorts covering upper thighs!)
  if (dominantBone === 'thigh_l' || dominantBone === 'calf_l') {
    return hy > input.pelvisY - 0.04 && Math.abs(hx) < 0.14 ? 'pelvis' : 'leftLeg';
  }
  if (dominantBone === 'thigh_r' || dominantBone === 'calf_r') {
    return hy > input.pelvisY - 0.04 && Math.abs(hx) < 0.14 ? 'pelvis' : 'rightLeg';
  }

  // Shoulders & Arms (works on bare arms AND through TShirt sleeves/deltoids!)
  if (dominantBone === 'clavicle_l' || dominantBone === 'clavicle_r') {
    return 'shoulders';
  }
  if (dominantBone === 'upperarm_l' || dominantBone === 'lowerarm_l') {
    if (dominantBone === 'upperarm_l' && hy >= input.shoulderY - 0.065) {
      return 'shoulders';
    }
    return 'leftArm';
  }
  if (dominantBone === 'upperarm_r' || dominantBone === 'lowerarm_r') {
    if (dominantBone === 'upperarm_r' && hy >= input.shoulderY - 0.065) {
      return 'shoulders';
    }
    return 'rightArm';
  }

  // Pelvis / Hips (through Shorts or Body)
  if (dominantBone === 'pelvis') {
    return 'pelvis';
  }

  // Torso (through TShirt or Body): distinguish shoulders, chest, back, abdomen
  if (dominantBone === 'spine_03' || dominantBone === 'spine_02' || dominantBone === 'spine_01') {
    if (hy >= input.shoulderY - 0.04 && Math.abs(hx) >= 0.11) {
      return 'shoulders';
    }
    const isBack = hz < input.torsoCenterZ - 0.015;
    if (isBack) return 'back';
    if (hy < input.chestMidY - 0.02 || dominantBone === 'spine_01') {
      return 'abdomen';
    }
    return 'chest';
  }

  // Neck
  if (dominantBone === 'neck_01') {
    return 'neck';
  }

  // Head & detailed facial sub-regions
  if (dominantBone === 'head') {
    const eyeY = (leftEyeWorld[1] + rightEyeWorld[1]) * 0.5;
    const eyeZ = (leftEyeWorld[2] + rightEyeWorld[2]) * 0.5;
    const ax = Math.abs(hx - headWorld[0]);
    const dyEye = hy - eyeY;
    const dzFront = hz - eyeZ;

    // Ears: lateral sides behind eye plane
    if (ax >= 0.066 && dyEye > -0.055 && dyEye < 0.035 && dzFront < -0.02) {
      return 'ears';
    }

    // Front facial features (facing +Z)
    if (dzFront > -0.035) {
      // Nose: central vertical bridge & tip
      if (ax < 0.026 && dyEye <= 0.012 && dyEye >= -0.052 && dzFront > 0.005) {
        return 'nose';
      }
      // Eyes: orbital zone around both eye centers
      if (ax >= 0.014 && ax <= 0.062 && dyEye >= -0.022 && dyEye <= 0.018 && dzFront > -0.02) {
        return 'eyes';
      }
      // Eyebrows: supraorbital ridge right above eyes
      if (ax >= 0.010 && ax <= 0.064 && dyEye > 0.018 && dyEye <= 0.044 && dzFront > -0.02) {
        return 'eyebrows';
      }
      // Mouth: lip region below nose
      if (ax <= 0.038 && dyEye < -0.052 && dyEye >= -0.088 && dzFront > -0.015) {
        return 'mouth';
      }
      // Jaw / Chin: lower face below mouth or lateral jawline
      if (dyEye < -0.068) {
        return 'jaw';
      }
    }

    // Lower lateral mandible
    if (dyEye < -0.075) {
      return 'jaw';
    }

    return 'headShape';
  }

  return 'human';
}
