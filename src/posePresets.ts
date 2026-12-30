import * as THREE from 'three';
import {
  ALLOWED_BONE_NAMES,
  buildHandMacroRotations,
  clampJointEulerDeg,
  jointDegToQuaternion,
  quaternionToJointDeg,
  STANDARD_BONE_MAPPING,
  STANDARD_RIG_ID,
  STANDARD_RIG_VERSION,
} from './rigSchema';
import type { JPoseDocument, PoseDomain, TemplateManifest } from './types';

export interface BuiltinPosePreset {
  id: string;
  name: string;
  category: 'basic' | 'action' | 'combat';
  description: string;
  pose: Partial<PoseDomain>;
}

export interface BuiltinHandPreset {
  id: string;
  name: string;
  description: string;
  build: (side: 'l' | 'r') => Record<string, [number, number, number]>;
}

// Helper merging hand macros cleanly into full-body bone rotation maps
function withHands(
  base: Record<string, [number, number, number]>,
  leftHand?: Record<string, [number, number, number]>,
  rightHand?: Record<string, [number, number, number]>
): Record<string, [number, number, number]> {
  return { ...base, ...(leftHand ?? {}), ...(rightHand ?? {}) };
}

/**
 * 10 Built-in Hand Gestures (independently applicable to Left or Right hand — Phase 2.1 Section II).
 */
export const BUILTIN_HAND_PRESETS: readonly BuiltinHandPreset[] = [
  {
    id: 'hand-relaxed',
    name: '自然放鬆',
    description: '自然微曲放鬆手勢',
    build: (s) => buildHandMacroRotations(s, 0.22, 0.05, 0.15),
  },
  {
    id: 'hand-open',
    name: '完全張開',
    description: '五指伸直並自然張開',
    build: (s) => buildHandMacroRotations(s, -0.1, 0.9, -0.15),
  },
  {
    id: 'hand-fist',
    name: '握拳',
    description: '四指收緊握拳、拇指壓於指節外側',
    build: (s) => buildHandMacroRotations(s, 0.98, -0.25, 0.85),
  },
  {
    id: 'hand-thumbs-up',
    name: '比讚',
    description: '四指握拳、大拇指豎起伸直',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      return {
        ...buildHandMacroRotations(s, 0.96, -0.2, 0.0),
        [`thumb_01_${s}`]: [-22, -10 * sign, 36 * sign],
        [`thumb_02_${s}`]: [-8, 0, 0],
        [`thumb_03_${s}`]: [-5, 0, 0],
      };
    },
  },
  {
    id: 'hand-point-index',
    name: '食指指向',
    description: '食指伸直指向前方，其餘三指收攏',
    build: (s) => ({
      ...buildHandMacroRotations(s, 0.92, -0.15, 0.55),
      [`index_01_${s}`]: [-4, 0, 0],
      [`index_02_${s}`]: [0, 0, 0],
      [`index_03_${s}`]: [0, 0, 0],
    }),
  },
  {
    id: 'hand-victory',
    name: '勝利手勢',
    description: '食指與中指伸直張開成 V 字',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      return {
        ...buildHandMacroRotations(s, 0.95, -0.1, 0.65),
        [`index_01_${s}`]: [-4, -14 * sign, 0],
        [`index_02_${s}`]: [0, 0, 0],
        [`index_03_${s}`]: [0, 0, 0],
        [`middle_01_${s}`]: [-4, 14 * sign, 0],
        [`middle_02_${s}`]: [0, 0, 0],
        [`middle_03_${s}`]: [0, 0, 0],
      };
    },
  },
  {
    id: 'hand-ok',
    name: 'OK 手勢',
    description: '拇指與食指指尖相觸成環，其餘三指自然展開',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      return {
        ...buildHandMacroRotations(s, 0.05, 0.45, 0.85),
        [`index_01_${s}`]: [52, 8 * sign, 0],
        [`index_02_${s}`]: [68, 0, 0],
        [`index_03_${s}`]: [46, 0, 0],
        [`thumb_01_${s}`]: [42, 48 * sign, -18 * sign],
        [`thumb_02_${s}`]: [34, 0, 0],
        [`thumb_03_${s}`]: [38, 0, 0],
      };
    },
  },
  {
    id: 'hand-cylinder-grip',
    name: '抓握圓柱',
    description: '握持棍棒、球拍或武器握柄姿勢',
    build: (s) => buildHandMacroRotations(s, 0.66, -0.05, 0.72),
  },
  {
    id: 'hand-ampere-straight',
    name: '安培右手定則（直導線）',
    description: '大拇指伸直指向電流方向，四指彎曲環繞代表磁場方向',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      return {
        ...buildHandMacroRotations(s, 0.78, -0.1, 0.0),
        [`thumb_01_${s}`]: [-24, -12 * sign, 42 * sign],
        [`thumb_02_${s}`]: [-6, 0, 0],
        [`thumb_03_${s}`]: [-4, 0, 0],
      };
    },
  },
  {
    id: 'hand-ampere-solenoid',
    name: '安培右手定則（螺線管）',
    description: '四指順線圈電流方向彎曲包覆，大拇指伸直指向 N 極磁場方向',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      return {
        ...buildHandMacroRotations(s, 0.62, -0.08, 0.05),
        [`thumb_01_${s}`]: [-28, -8 * sign, 48 * sign],
        [`thumb_02_${s}`]: [-4, 0, 0],
        [`thumb_03_${s}`]: [0, 0, 0],
      };
    },
  },
];

export const HAND_PRESET_BY_ID = new Map(BUILTIN_HAND_PRESETS.map((h) => [h.id, h]));

/**
 * 18+ Built-in Full-Body Pose Presets (Phase 2.1 Section I + Phase 2 required capture poses).
 * All poses are pure joint/root/pelvis transforms — never alter shape, face, or outfit!
 */
export const BUILTIN_POSE_PRESETS: readonly BuiltinPosePreset[] = [
  {
    id: 'natural-stand',
    name: '自然站立',
    category: 'basic',
    description: '放鬆直立、雙臂自然垂放於身體兩側',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [-2, 0, 0],
          upperarm_l: [4, -4, -36],
          upperarm_r: [4, 4, 36],
          lowerarm_l: [-12, -10, 6],
          lowerarm_r: [-12, 10, -6],
          hand_l: [0, 0, -6],
          hand_r: [0, 0, 6],
        },
        buildHandMacroRotations('l', 0.22, 0.05, 0.15),
        buildHandMacroRotations('r', 0.22, 0.05, 0.15)
      ),
    },
  },
  {
    id: 'a-pose',
    name: '標準 A-Pose',
    category: 'basic',
    description: '中立基準綁定姿勢（全關節歸零）',
    pose: { mode: 'realistic', pelvisOffset: [0, 0, 0], boneRotations: {} },
  },
  {
    id: 't-pose',
    name: '標準 T-Pose',
    category: 'basic',
    description: '雙臂水平展開之標準檢視 T-Pose',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: {
        upperarm_l: [0, 0, 44],
        upperarm_r: [0, 0, -44],
        lowerarm_l: [0, 0, 0],
        lowerarm_r: [0, 0, 0],
      },
    },
  },
  {
    id: 'hands-on-hips',
    name: '雙手叉腰',
    category: 'basic',
    description: '自信雙手叉腰站姿',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [-4, 0, 0],
          head: [-3, 0, 0],
          clavicle_l: [0, 0, -4],
          clavicle_r: [0, 0, 4],
          upperarm_l: [14, -22, -6],
          upperarm_r: [14, 22, 6],
          lowerarm_l: [-20, -28, -74],
          lowerarm_r: [-20, 28, 74],
          lowerarm_twist_l: [22, 0, 0],
          lowerarm_twist_r: [-22, 0, 0],
          hand_l: [8, 0, -20],
          hand_r: [8, 0, 20],
        },
        buildHandMacroRotations('l', 0.35, -0.1, 0.25),
        buildHandMacroRotations('r', 0.35, -0.1, 0.25)
      ),
    },
  },
  {
    id: 'arms-crossed',
    name: '雙手抱胸',
    category: 'basic',
    description: '雙臂交疊於胸前之沉穩站姿',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [-3, 0, 0],
          upperarm_l: [-36, -16, -28],
          upperarm_r: [-40, 16, 28],
          lowerarm_l: [-28, -32, -72],
          lowerarm_r: [-24, 32, 72],
          lowerarm_twist_l: [35, 0, 0],
          lowerarm_twist_r: [-35, 0, 0],
        },
        buildHandMacroRotations('l', 0.3, -0.1, 0.2),
        buildHandMacroRotations('r', 0.3, -0.1, 0.2)
      ),
    },
  },
  {
    id: 'wave-hand',
    name: '單手揮手',
    category: 'basic',
    description: '舉起右手微笑揮手致意',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [-4, -10, 6],
          spine_03: [0, -6, 4],
          upperarm_l: [4, 0, -34],
          lowerarm_l: [-12, -8, 6],
          clavicle_r: [0, 0, -14],
          upperarm_r: [-22, -28, -58],
          lowerarm_r: [-58, 34, -46],
          lowerarm_twist_r: [42, 0, 0],
          hand_r: [-12, 8, 0],
        },
        buildHandMacroRotations('l', 0.22, 0, 0.1),
        buildHandMacroRotations('r', -0.08, 0.75, -0.1)
      ),
    },
  },
  {
    id: 'touch-head-right',
    name: '右手摸頭',
    category: 'basic',
    description: '右手上舉輕觸頭側（驗收測試姿勢）',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [5, 8, -8],
          neck_01: [4, 4, -4],
          upperarm_l: [4, 0, -34],
          lowerarm_l: [-12, -8, 4],
          clavicle_r: [0, 0, -18],
          upperarm_r: [-44, -22, -62],
          lowerarm_r: [-66, 62, -64],
          lowerarm_twist_r: [-35, 0, 0],
        },
        buildHandMacroRotations('l', 0.22, 0, 0.1),
        buildHandMacroRotations('r', 0.28, 0.15, 0.2)
      ),
    },
  },
  {
    id: 'index-point',
    name: '食指指向',
    category: 'basic',
    description: '右手前伸以食指清楚指向目標',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_03: [0, 12, 0],
          head: [0, -10, 0],
          upperarm_l: [4, 0, -34],
          lowerarm_l: [-14, -8, 6],
          upperarm_r: [-76, 18, 20],
          lowerarm_r: [-10, 12, -4],
          lowerarm_twist_r: [-55, 0, 0],
        },
        buildHandMacroRotations('l', 0.25, 0, 0.15),
        HAND_PRESET_BY_ID.get('hand-point-index')!.build('r')
      ),
    },
  },
  {
    id: 'double-fist',
    name: '雙手握拳',
    category: 'action',
    description: '雙臂蓄力屈肘緊握雙拳',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [4, 0, 0],
          upperarm_l: [-26, -10, -32],
          upperarm_r: [-26, 10, 32],
          lowerarm_l: [-76, -18, -12],
          lowerarm_r: [-76, 18, 12],
          lowerarm_twist_l: [-35, 0, 0],
          lowerarm_twist_r: [35, 0, 0],
        },
        buildHandMacroRotations('l', 0.98, -0.25, 0.85),
        buildHandMacroRotations('r', 0.98, -0.25, 0.85)
      ),
    },
  },
  {
    id: 'sitting',
    name: '坐姿',
    category: 'basic',
    description: '自然端坐姿態，大腿水平前伸、雙膝 90° 彎曲',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.39, -0.06],
      boneRotations: withHands(
        {
          pelvis: [-4, 0, 0],
          spine_01: [4, 0, 0],
          spine_02: [2, 0, 0],
          thigh_l: [-88, 6, 4],
          thigh_r: [-88, -6, -4],
          calf_l: [88, 0, 0],
          calf_r: [88, 0, 0],
          foot_l: [2, 0, 0],
          foot_r: [2, 0, 0],
          upperarm_l: [-22, -12, -32],
          upperarm_r: [-22, 12, 32],
          lowerarm_l: [-24, -24, 14],
          lowerarm_r: [-24, 24, -14],
        },
        buildHandMacroRotations('l', 0.28, 0, 0.15),
        buildHandMacroRotations('r', 0.28, 0, 0.15)
      ),
    },
  },
  {
    id: 'squat',
    name: '蹲姿',
    category: 'action',
    description: '重心下沉之穩固深蹲姿勢，雙腳踏實接地',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.34, -0.10],
      boneRotations: withHands(
        {
          pelvis: [14, 0, 0],
          spine_01: [12, 0, 0],
          spine_02: [8, 0, 0],
          head: [-14, 0, 0],
          thigh_l: [-96, 12, 12],
          thigh_r: [-96, -12, -12],
          calf_l: [112, 0, 0],
          calf_r: [112, 0, 0],
          foot_l: [-28, 0, 0],
          foot_r: [-28, 0, 0],
          upperarm_l: [-58, -10, -24],
          upperarm_r: [-58, 10, 24],
          lowerarm_l: [-24, -16, 10],
          lowerarm_r: [-24, 16, -10],
        },
        buildHandMacroRotations('l', 0.4, 0, 0.25),
        buildHandMacroRotations('r', 0.4, 0, 0.25)
      ),
    },
  },
  {
    id: 'lunge',
    name: '弓箭步',
    category: 'action',
    description: '左腳前踏屈膝、右腿後蹬伸展之動態弓箭步',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.19, 0.04],
      boneRotations: withHands(
        {
          pelvis: [6, -12, 0],
          spine_02: [6, 10, 0],
          head: [-6, 4, 0],
          thigh_l: [-68, 4, 4],
          calf_l: [74, 0, 0],
          foot_l: [-10, 0, 0],
          thigh_r: [36, -6, -4],
          calf_r: [22, 0, 0],
          foot_r: [26, 0, 0],
          ball_r: [-32, 0, 0],
          upperarm_l: [-48, -12, -26],
          lowerarm_l: [-42, -32, 18],
          upperarm_r: [24, 14, 28],
          lowerarm_r: [-52, 26, -18],
        },
        buildHandMacroRotations('l', 0.85, -0.15, 0.7),
        buildHandMacroRotations('r', 0.85, -0.15, 0.7)
      ),
    },
  },
  {
    id: 'run-ready',
    name: '跑步預備',
    category: 'action',
    description: '身體前傾、對側擺臂與起跑跨步預備姿態',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.12, 0.04],
      boneRotations: withHands(
        {
          pelvis: [12, 14, 0],
          spine_01: [10, -8, 0],
          spine_02: [8, -10, 0],
          head: [-16, 4, 0],
          thigh_l: [-48, 0, 4],
          calf_l: [58, 0, 0],
          foot_l: [-14, 0, 0],
          thigh_r: [32, 0, -4],
          calf_r: [46, 0, 0],
          foot_r: [18, 0, 0],
          upperarm_l: [36, 12, -28],
          lowerarm_l: [-54, -22, 14],
          upperarm_r: [-54, -14, 26],
          lowerarm_r: [-56, 26, -16],
        },
        buildHandMacroRotations('l', 0.72, -0.1, 0.6),
        buildHandMacroRotations('r', 0.72, -0.1, 0.6)
      ),
    },
  },
  {
    id: 'combat-ready',
    name: '格鬥準備',
    category: 'combat',
    description: '經典半側身格鬥警戒站姿，雙拳護面、膝微屈',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.08, 0],
      boneRotations: withHands(
        {
          pelvis: [4, -26, 0],
          spine_01: [4, -8, 0],
          spine_02: [4, -6, 0],
          spine_03: [4, 6, 0],
          neck_01: [-2, 14, 0],
          head: [4, 20, -4],
          thigh_l: [-32, 12, 10],
          calf_l: [36, 0, 0],
          foot_l: [-6, 0, 0],
          thigh_r: [18, -14, -14],
          calf_r: [24, 0, 0],
          foot_r: [12, 0, 0],
          upperarm_l: [-64, -24, -16],
          lowerarm_l: [-58, -52, 34],
          lowerarm_twist_l: [30, 0, 0],
          upperarm_r: [-56, 26, 18],
          lowerarm_r: [-68, 56, -38],
          lowerarm_twist_r: [-36, 0, 0],
        },
        buildHandMacroRotations('l', 0.98, -0.25, 0.85),
        buildHandMacroRotations('r', 0.98, -0.25, 0.85)
      ),
    },
  },
  {
    id: 'left-jab',
    name: '左直拳',
    category: 'combat',
    description: '左臂快速前衝出拳、右拳護顎、腰肩順勢轉動',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.09, 0.04],
      boneRotations: withHands(
        {
          pelvis: [5, -18, 0],
          spine_02: [4, -16, 0],
          spine_03: [4, -18, 0],
          head: [2, 36, 0],
          thigh_l: [-34, 10, 8],
          calf_l: [38, 0, 0],
          thigh_r: [20, -12, -12],
          calf_r: [22, 0, 0],
          clavicle_l: [0, 14, 4],
          upperarm_l: [-84, -12, -16],
          lowerarm_l: [-4, -8, 4],
          lowerarm_twist_l: [65, 0, 0],
          upperarm_r: [-52, 26, 22],
          lowerarm_r: [-74, 58, -42],
        },
        buildHandMacroRotations('l', 0.98, -0.25, 0.85),
        buildHandMacroRotations('r', 0.98, -0.25, 0.85)
      ),
    },
  },
  {
    id: 'right-straight',
    name: '右直拳',
    category: 'combat',
    description: '右拳全力前擊、旋腰送肩、左拳收護下顎',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.10, 0.05],
      boneRotations: withHands(
        {
          pelvis: [6, 16, 0],
          spine_02: [5, 18, 0],
          spine_03: [4, 22, 0],
          head: [2, -38, 0],
          thigh_l: [-36, 8, 8],
          calf_l: [40, 0, 0],
          thigh_r: [24, -10, -12],
          calf_r: [26, 0, 0],
          clavicle_r: [0, -16, -4],
          upperarm_r: [-86, 14, 18],
          lowerarm_r: [-4, 10, -4],
          lowerarm_twist_r: [-68, 0, 0],
          upperarm_l: [-54, -24, -20],
          lowerarm_l: [-76, -58, 40],
        },
        buildHandMacroRotations('l', 0.98, -0.25, 0.85),
        buildHandMacroRotations('r', 0.98, -0.25, 0.85)
      ),
    },
  },
  {
    id: 'guard-stance',
    name: '防禦姿勢',
    category: 'combat',
    description: '雙前臂收緊護頭與胸肋、低重心格擋姿勢',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.12, -0.02],
      boneRotations: withHands(
        {
          pelvis: [8, -16, 0],
          spine_02: [10, -6, 0],
          spine_03: [8, 4, 0],
          head: [10, 14, 0],
          thigh_l: [-38, 10, 10],
          calf_l: [44, 0, 0],
          thigh_r: [12, -12, -12],
          calf_r: [32, 0, 0],
          upperarm_l: [-62, -16, -24],
          lowerarm_l: [-88, -16, -24],
          upperarm_r: [-58, 16, 24],
          lowerarm_r: [-88, 16, 24],
        },
        buildHandMacroRotations('l', 0.96, -0.2, 0.82),
        buildHandMacroRotations('r', 0.96, -0.2, 0.82)
      ),
    },
  },
  {
    id: 'high-knee-lift',
    name: '抬腿',
    category: 'combat',
    description: '左腳支撐站穩、右膝高抬蓄力準備前踢',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.02, 0],
      boneRotations: withHands(
        {
          pelvis: [-4, 10, 6],
          spine_02: [4, -8, -4],
          head: [0, -6, 0],
          thigh_l: [-6, 4, 2],
          calf_l: [10, 0, 0],
          thigh_r: [-102, -8, -8],
          calf_r: [98, 0, 0],
          foot_r: [24, 0, 0],
          upperarm_l: [-54, -22, -16],
          lowerarm_l: [-62, -48, 28],
          upperarm_r: [-44, 20, 22],
          lowerarm_r: [-68, 52, -32],
        },
        buildHandMacroRotations('l', 0.96, -0.2, 0.8),
        buildHandMacroRotations('r', 0.96, -0.2, 0.8)
      ),
    },
  },
  {
    id: 'side-kick',
    name: '側踢',
    category: 'combat',
    description: '左腿支撐、上身順勢側傾、右腿橫向有力側踢',
    pose: {
      mode: 'stylized',
      pelvisOffset: [0, -0.03, 0],
      boneRotations: withHands(
        {
          pelvis: [0, -28, 26],
          spine_01: [0, 8, 12],
          spine_02: [0, 10, 10],
          head: [0, -34, -22],
          thigh_l: [-8, 16, -22],
          calf_l: [12, 0, 0],
          foot_l: [0, 0, 16],
          thigh_r: [-12, -24, -86],
          calf_r: [8, 0, 0],
          foot_r: [-18, 0, 18],
          upperarm_l: [-52, -18, -14],
          lowerarm_l: [-64, -46, 30],
          upperarm_r: [-46, 18, 28],
          lowerarm_r: [-66, 48, -32],
        },
        buildHandMacroRotations('l', 0.96, -0.2, 0.82),
        buildHandMacroRotations('r', 0.96, -0.2, 0.82)
      ),
    },
  },
  {
    id: 'ampere-right-hand-demo',
    name: '安培右手定則（教學示範）',
    category: 'action',
    description: '舉起右手呈現安培右手定則（大拇指朝上指電流、四指環繞示磁場）',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [4, -14, 0],
          upperarm_l: [4, 0, -34],
          lowerarm_l: [-12, -8, 6],
          upperarm_r: [-58, 12, 22],
          lowerarm_r: [-58, 16, 14],
          lowerarm_twist_r: [-32, 0, 0],
          hand_r: [4, -10, 8],
        },
        buildHandMacroRotations('l', 0.22, 0, 0.15),
        HAND_PRESET_BY_ID.get('hand-ampere-straight')!.build('r')
      ),
    },
  },
];

export const POSE_PRESET_BY_ID = new Map(BUILTIN_POSE_PRESETS.map((p) => [p.id, p]));

// ==================== .jpose PORTABLE SERIALIZATION & VALIDATION ====================

export function exportPoseToJPose(
  pose: PoseDomain,
  poseName: string,
  manifest?: TemplateManifest,
  options?: {
    poseId?: string;
    category?: JPoseDocument['metadata']['category'];
    favorite?: boolean;
    thumbnailDataUrl?: string;
    description?: string;
  }
): JPoseDocument {
  const now = new Date().toISOString();
  const localRotations: Record<string, [number, number, number, number]> = {};
  const srcRot = pose.boneRotations ?? {};
  const qTmp = new THREE.Quaternion();

  for (const [bone, deg] of Object.entries(srcRot)) {
    if (!ALLOWED_BONE_NAMES.has(bone)) continue;
    if (Math.abs(deg[0]) < 1e-4 && Math.abs(deg[1]) < 1e-4 && Math.abs(deg[2]) < 1e-4) continue;
    jointDegToQuaternion(bone, deg, manifest, qTmp);
    localRotations[bone] = [
      +qTmp.x.toFixed(6),
      +qTmp.y.toFixed(6),
      +qTmp.z.toFixed(6),
      +qTmp.w.toFixed(6),
    ];
  }

  const rDeg = pose.rootRotation ?? [0, 0, 0];
  const rQuat = jointDegToQuaternion('Root', rDeg, manifest, new THREE.Quaternion());

  return {
    formatVersion: 1,
    poseId: options?.poseId ?? `jpose-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    poseName: poseName.trim().slice(0, 80) || '自訂姿勢',
    rigId: manifest?.skeleton.rigId ?? pose.rigId ?? STANDARD_RIG_ID,
    rigVersion: manifest?.skeleton.rigVersion ?? pose.rigVersion ?? STANDARD_RIG_VERSION,
    boneMapping: { ...STANDARD_BONE_MAPPING },
    localRotations,
    rootTransform: {
      position: pose.rootPosition ? [...pose.rootPosition] : [0, 0, 0],
      rotation: [+rQuat.x.toFixed(6), +rQuat.y.toFixed(6), +rQuat.z.toFixed(6), +rQuat.w.toFixed(6)],
      pelvisOffset: pose.pelvisOffset ? [...pose.pelvisOffset] : [0, 0, 0],
    },
    ikTargets: pose.ikChains ? JSON.parse(JSON.stringify(pose.ikChains)) : {},
    jointLocks: pose.jointLocks ? { ...pose.jointLocks } : {},
    metadata: {
      category: options?.category ?? 'custom',
      createdAt: now,
      updatedAt: now,
      favorite: Boolean(options?.favorite),
      thumbnailDataUrl: options?.thumbnailDataUrl,
      description: options?.description,
    },
  };
}

export type JPoseValidationResult =
  | { ok: true; data: JPoseDocument }
  | { ok: false; error: string; field?: string };

const ALLOWED_JPOSE_TOP_KEYS = new Set([
  'formatVersion',
  'poseId',
  'poseName',
  'rigId',
  'rigVersion',
  'boneMapping',
  'localRotations',
  'rootTransform',
  'ikTargets',
  'jointLocks',
  'metadata',
]);

export function parseAndValidateJPose(rawText: string): JPoseValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      field: 'json',
      error: `姿勢檔 (.jpose) JSON 語法損壞（${err instanceof Error ? err.message : String(err)}）。`,
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, field: 'root', error: '姿勢檔根節點必須為 JSON 物件。' };
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_JPOSE_TOP_KEYS.has(key)) {
      return {
        ok: false,
        field: key,
        error: `姿勢檔包含不允許欄位「${key}」（禁止夾帶外觀、五官、服裝或遠端資源）。`,
      };
    }
  }
  if (obj.formatVersion !== 1) {
    return { ok: false, field: 'formatVersion', error: `不支援的 .jpose 格式版本：${String(obj.formatVersion)}。` };
  }
  if (typeof obj.rigId !== 'string' || obj.rigId !== STANDARD_RIG_ID) {
    return {
      ok: false,
      field: 'rigId',
      error: `骨架不相容：姿勢檔骨架識別為「${String(obj.rigId)}」，目前工作室僅支援相容骨架「${STANDARD_RIG_ID}」，已停止套用避免變形損壞。`,
    };
  }
  if (typeof obj.localRotations !== 'object' || obj.localRotations === null || Array.isArray(obj.localRotations)) {
    return { ok: false, field: 'localRotations', error: '缺少有效的 localRotations 骨骼旋轉表。' };
  }

  const cleanRot: Record<string, [number, number, number, number]> = {};
  for (const [bone, val] of Object.entries(obj.localRotations as Record<string, unknown>)) {
    if (!ALLOWED_BONE_NAMES.has(bone)) continue;
    if (!Array.isArray(val) || val.length !== 4 || !val.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      return { ok: false, field: `localRotations.${bone}`, error: `骨骼 ${bone} 四元數格式無效。` };
    }
    const q = new THREE.Quaternion(val[0], val[1], val[2], val[3]).normalize();
    cleanRot[bone] = [+q.x.toFixed(6), +q.y.toFixed(6), +q.z.toFixed(6), +q.w.toFixed(6)];
  }

  const rt = (obj.rootTransform ?? {}) as Record<string, unknown>;
  const pos =
    Array.isArray(rt.position) && rt.position.length === 3 && rt.position.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? ([rt.position[0], rt.position[1], rt.position[2]] as [number, number, number])
      : ([0, 0, 0] as [number, number, number]);
  const rot =
    Array.isArray(rt.rotation) && rt.rotation.length === 4 && rt.rotation.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? ([rt.rotation[0], rt.rotation[1], rt.rotation[2], rt.rotation[3]] as [number, number, number, number])
      : ([0, 0, 0, 1] as [number, number, number, number]);
  const pelvisOffset =
    Array.isArray(rt.pelvisOffset) && rt.pelvisOffset.length === 3 && rt.pelvisOffset.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? ([rt.pelvisOffset[0], rt.pelvisOffset[1], rt.pelvisOffset[2]] as [number, number, number])
      : ([0, 0, 0] as [number, number, number]);

  const meta = (obj.metadata ?? {}) as Record<string, unknown>;
  const now = new Date().toISOString();

  return {
    ok: true,
    data: {
      formatVersion: 1,
      poseId: typeof obj.poseId === 'string' && obj.poseId.trim() ? obj.poseId.trim().slice(0, 64) : `jpose-${Date.now().toString(36)}`,
      poseName: typeof obj.poseName === 'string' && obj.poseName.trim() ? obj.poseName.trim().slice(0, 80) : '匯入姿勢',
      rigId: STANDARD_RIG_ID,
      rigVersion: typeof obj.rigVersion === 'string' ? obj.rigVersion : STANDARD_RIG_VERSION,
      boneMapping: typeof obj.boneMapping === 'object' && obj.boneMapping !== null ? (obj.boneMapping as Record<string, string>) : { ...STANDARD_BONE_MAPPING },
      localRotations: cleanRot,
      rootTransform: { position: pos, rotation: rot, pelvisOffset },
      ikTargets: typeof obj.ikTargets === 'object' && obj.ikTargets !== null ? (obj.ikTargets as JPoseDocument['ikTargets']) : {},
      jointLocks: typeof obj.jointLocks === 'object' && obj.jointLocks !== null ? (obj.jointLocks as Record<string, boolean>) : {},
      metadata: {
        category:
          meta.category === 'fullbody' || meta.category === 'hand-left' || meta.category === 'hand-right' || meta.category === 'custom'
            ? meta.category
            : 'custom',
        createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : now,
        updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : now,
        favorite: Boolean(meta.favorite),
        thumbnailDataUrl:
          typeof meta.thumbnailDataUrl === 'string' && meta.thumbnailDataUrl.startsWith('data:image/')
            ? meta.thumbnailDataUrl
            : undefined,
        description: typeof meta.description === 'string' ? meta.description.slice(0, 200) : undefined,
      },
    },
  };
}

/**
 * Applies a validated .jpose document cleanly onto an existing PoseDomain.
 * Preserves target character's Shape/Face/Proportions 100%, gracefully skips any bones
 * absent in an older 53-bone template (e.g. twist bones when applying 57-bone pose to 53-bone neutral rig!).
 */
export function applyJPoseToPoseDomain(
  current: PoseDomain,
  jpose: JPoseDocument,
  manifest?: TemplateManifest
): { pose: PoseDomain; skippedBones: string[] } {
  const available = manifest ? new Set(manifest.skeleton.bones) : ALLOWED_BONE_NAMES;
  const nextRot: Record<string, [number, number, number]> = {};
  const skippedBones: string[] = [];

  for (const [bone, qArr] of Object.entries(jpose.localRotations)) {
    if (!available.has(bone)) {
      skippedBones.push(bone);
      continue;
    }
    const q = new THREE.Quaternion(qArr[0], qArr[1], qArr[2], qArr[3]).normalize();
    const deg = quaternionToJointDeg(bone, q, manifest);
    nextRot[bone] = clampJointEulerDeg(bone, deg, current.mode);
  }

  const rQ = new THREE.Quaternion(
    jpose.rootTransform.rotation[0],
    jpose.rootTransform.rotation[1],
    jpose.rootTransform.rotation[2],
    jpose.rootTransform.rotation[3]
  ).normalize();
  const rootRot = quaternionToJointDeg('Root', rQ, manifest);

  // Scale pelvis vertical crouch proportionally to character height so 1.74m & 1.666m characters both stay grounded!
  const heightScale = manifest ? manifest.heightMeters / 1.74 : 1.0;
  const rawPelvis = jpose.rootTransform.pelvisOffset ?? [0, 0, 0];
  const pelvisOffset: [number, number, number] = [
    +(rawPelvis[0] * heightScale).toFixed(4),
    +(rawPelvis[1] * heightScale).toFixed(4),
    +(rawPelvis[2] * heightScale).toFixed(4),
  ];

  return {
    pose: {
      ...current,
      rigId: manifest?.skeleton.rigId ?? STANDARD_RIG_ID,
      rigVersion: manifest?.skeleton.rigVersion ?? STANDARD_RIG_VERSION,
      joints: { rightElbowDeg: 0, rightIndexPipDeg: 0 },
      boneRotations: nextRot,
      rootPosition: [...jpose.rootTransform.position],
      rootRotation: rootRot,
      pelvisOffset,
      jointLocks: jpose.jointLocks ? { ...jpose.jointLocks } : {},
      ikChains: jpose.ikTargets ? JSON.parse(JSON.stringify(jpose.ikTargets)) : current.ikChains,
    },
    skippedBones,
  };
}
