import * as THREE from 'three';
import {
  buildCollisionSafeHandPose,
  getCachedHandFrame,
  resolveHandCollisions,
} from './handSolver';
import {
  ALLOWED_BONE_NAMES,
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

function withHands(
  base: Record<string, [number, number, number]>,
  leftHand?: Record<string, [number, number, number]>,
  rightHand?: Record<string, [number, number, number]>
): Record<string, [number, number, number]> {
  return { ...base, ...(leftHand ?? {}), ...(rightHand ?? {}) };
}

/**
 * 10 Built-in Hand Gestures (Phase 2.2 collision-verified, independently applicable to L/R).
 * Every gesture passes through resolveHandCollisions() so fingertips never pierce palm or neighboring fingers.
 */
export const BUILTIN_HAND_PRESETS: readonly BuiltinHandPreset[] = [
  {
    id: 'hand-relaxed',
    name: '自然放鬆',
    description: '自然微曲放鬆手勢（食指至小指漸進自然弧度）',
    build: (s) => buildCollisionSafeHandPose(s, 25, 0, 25),
  },
  {
    id: 'hand-open',
    name: '完全張開',
    description: '五指伸直並自然張開',
    build: (s) => buildCollisionSafeHandPose(s, 0, 75, 0),
  },
  {
    id: 'hand-fist',
    name: '握拳',
    description: '四指貼合掌面緊握、拇指自然扣於食指與中指外側（零穿模）',
    build: (s) => buildCollisionSafeHandPose(s, 100, -15, 100),
  },
  {
    id: 'hand-thumbs-up',
    name: '比讚',
    description: '四指貼掌收攏、大拇指筆直豎起',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      const base = buildCollisionSafeHandPose(s, 96, -12, 10);
      base[`thumb_01_${s}`] = [-22, -26 * sign, -14 * sign];
      base[`thumb_02_${s}`] = [-6, 0, 0];
      base[`thumb_03_${s}`] = [-4, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
  {
    id: 'hand-point-index',
    name: '食指指向',
    description: '食指筆直伸出指向目標，中指、無名指、小指收攏貼掌',
    build: (s) => {
      const base = buildCollisionSafeHandPose(s, 94, -10, 82);
      base[`index_01_${s}`] = [-4, 0, 0];
      base[`index_02_${s}`] = [0, 0, 0];
      base[`index_03_${s}`] = [0, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
  {
    id: 'hand-victory',
    name: '勝利手勢',
    description: '食指與中指伸直分開成 V 字，無名指與小指收攏由拇指輕壓',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      const base = buildCollisionSafeHandPose(s, 96, -10, 88);
      base[`index_01_${s}`] = [-4, -14 * sign, 0];
      base[`index_02_${s}`] = [0, 0, 0];
      base[`index_03_${s}`] = [0, 0, 0];
      base[`middle_01_${s}`] = [-4, 14 * sign, 0];
      base[`middle_02_${s}`] = [0, 0, 0];
      base[`middle_03_${s}`] = [0, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
  {
    id: 'hand-ok',
    name: 'OK 手勢',
    description: '大拇指與食指指尖精準對觸成圓環，其餘三指自然展開',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      const base = buildCollisionSafeHandPose(s, 12, 48, 72);
      base[`index_01_${s}`] = [48, 6 * sign, 0];
      base[`index_02_${s}`] = [66, 0, 0];
      base[`index_03_${s}`] = [44, 0, 0];
      base[`thumb_01_${s}`] = [44, 24 * sign, 26 * sign];
      base[`thumb_02_${s}`] = [32, 0, 0];
      base[`thumb_03_${s}`] = [34, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
  {
    id: 'hand-cylinder-grip',
    name: '抓握圓柱',
    description: '自然半握圓柱狀握柄（球拍／棍棒／把手）',
    build: (s) => buildCollisionSafeHandPose(s, 58, 4, 62),
  },
  {
    id: 'hand-ampere-straight',
    name: '安培右手定則（直導線）',
    description: '大拇指筆直伸出指電流方向，四指緊密環繞假想細直導線示磁場方向',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      // Tight circular ring around thin straight conductor (grip 82%), thumb straight along wire axis!
      const base = buildCollisionSafeHandPose(s, 82, -12, 0);
      base[`thumb_01_${s}`] = [-26, -24 * sign, -16 * sign];
      base[`thumb_02_${s}`] = [-6, 0, 0];
      base[`thumb_03_${s}`] = [-4, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
  {
    id: 'hand-ampere-solenoid',
    name: '安培右手定則（螺線管）',
    description: '四指呈寬弧形順線圈電流方向包覆螺線管，大拇指筆直側伸指向 N 極磁場',
    build: (s) => {
      const sign = s === 'l' ? 1 : -1;
      // Distinct wider cylinder arc (52% grip, parallel evenly-spaced fingers) wrapping a solenoid tube, thumb straight along N-pole!
      const base = buildCollisionSafeHandPose(s, 52, -18, 0);
      base[`index_01_${s}`] = [44, -2 * sign, 0];
      base[`index_02_${s}`] = [54, 0, 0];
      base[`index_03_${s}`] = [34, 0, 0];
      base[`middle_01_${s}`] = [46, 0, 0];
      base[`middle_02_${s}`] = [56, 0, 0];
      base[`middle_03_${s}`] = [36, 0, 0];
      base[`ring_01_${s}`] = [46, 2 * sign, 0];
      base[`ring_02_${s}`] = [56, 0, 0];
      base[`ring_03_${s}`] = [36, 0, 0];
      base[`pinky_01_${s}`] = [48, 4 * sign, 0];
      base[`pinky_02_${s}`] = [54, 0, 0];
      base[`pinky_03_${s}`] = [34, 0, 0];
      base[`thumb_01_${s}`] = [-30, -18 * sign, -24 * sign];
      base[`thumb_02_${s}`] = [-4, 0, 0];
      base[`thumb_03_${s}`] = [0, 0, 0];
      return resolveHandCollisions(s, base, getCachedHandFrame(s));
    },
  },
];

export const HAND_PRESET_BY_ID = new Map(BUILTIN_HAND_PRESETS.map((h) => [h.id, h]));

/**
 * 20 Built-in Full-Body Pose Presets (Phase 2.2 mathematically calibrated).
 * Every standing/sitting/squat/combat pose is calibrated for true ground sole contact (Y ≈ 0)
 * and anatomically accurate body-part contact (hands on lateral waist, forearms genuinely crossed, etc.).
 */
export const BUILTIN_POSE_PRESETS: readonly BuiltinPosePreset[] = [
  {
    id: 'natural-stand',
    name: '自然站立',
    category: 'basic',
    description: '雙腳貼地自然放鬆站立、雙臂自然垂放、手指微曲',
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
        buildCollisionSafeHandPose('l', 25, 0, 25),
        buildCollisionSafeHandPose('r', 25, 0, 25)
      ),
    },
  },
  {
    id: 'a-pose',
    name: '標準 A-Pose',
    category: 'basic',
    description: '中立基準綁定姿勢（全關節歸零）',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: {},
    },
  },
  {
    id: 't-pose',
    name: '標準 T-Pose',
    category: 'basic',
    description: '雙臂水平展開之標準檢視 T-Pose',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          upperarm_l: [0, 0, 44],
          upperarm_r: [0, 0, -44],
          lowerarm_l: [0, -18, 0],
          lowerarm_r: [0, 18, 0],
        },
        buildCollisionSafeHandPose('l', 0, 20, 0),
        buildCollisionSafeHandPose('r', 0, 20, 0)
      ),
    },
  },
  {
    id: 'hands-on-hips',
    name: '雙手叉腰',
    category: 'basic',
    description: '雙手掌穩貼腰際兩側、手肘自然外展、雙肩放鬆',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [-3, 0, 0],
          head: [-2, 0, 0],
          clavicle_l: [0, 0, 2],
          clavicle_r: [0, 0, -2],
          // Mathematically calibrated so hand_l/r land at [±0.17, 1.00, +0.02] (lateral waist!) with elbows flared!
          upperarm_l: [42, -26, -28],
          upperarm_r: [42, 26, 28],
          lowerarm_l: [-28, -23, -5],
          lowerarm_r: [-28, 23, 5],
          lowerarm_twist_l: [24, 0, 0],
          lowerarm_twist_r: [-24, 0, 0],
          hand_l: [12, 0, -18],
          hand_r: [12, 0, 18],
        },
        buildCollisionSafeHandPose('l', 34, -5, 30),
        buildCollisionSafeHandPose('r', 34, -5, 30)
      ),
    },
  },
  {
    id: 'arms-crossed',
    name: '雙手抱胸',
    category: 'basic',
    description: '雙前臂於胸前真實左右交疊、手掌分觸對側上臂、不穿胸亦不相撞',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [-3, 0, 0],
          head: [3, -6, 0],
          // Right forearm inner layer (z≈0.173) reaching left upperarm (x≈+0.12);
          // Left forearm outer layer (z≈0.202) reaching right upperarm (x≈-0.12) — zero collision!
          upperarm_r: [-46, 47, 62],
          lowerarm_r: [-10, 47, 15],
          lowerarm_twist_r: [-24, 0, 0],
          hand_r: [6, 0, 8],
          upperarm_l: [-49, -47, -62],
          lowerarm_l: [-3, -35, -20],
          lowerarm_twist_l: [24, 0, 0],
          hand_l: [6, 0, -8],
        },
        buildCollisionSafeHandPose('l', 36, -10, 28),
        buildCollisionSafeHandPose('r', 36, -10, 28)
      ),
    },
  },
  {
    id: 'wave-hand',
    name: '單手揮手',
    category: 'basic',
    description: '舉起右手自然揮手致意、五指舒展',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [-4, -10, 5],
          spine_03: [0, -5, 3],
          upperarm_l: [4, -4, -36],
          lowerarm_l: [-12, -8, 6],
          clavicle_r: [0, 0, -14],
          upperarm_r: [-14, -18, -58],
          lowerarm_r: [-52, 20, -24],
          lowerarm_twist_r: [30, 0, 0],
          hand_r: [-10, 8, 0],
        },
        buildCollisionSafeHandPose('l', 25, 0, 25),
        buildCollisionSafeHandPose('r', 0, 68, 0)
      ),
    },
  },
  {
    id: 'touch-head-right',
    name: '右手摸頭',
    category: 'basic',
    description: '右手上舉、掌心自然輕覆頭頂側（零穿入頭顱）',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [4, 8, -7],
          neck_01: [3, 4, -3],
          upperarm_l: [4, -4, -36],
          lowerarm_l: [-12, -8, 4],
          // H-audit recalibrated: wrist sits outside the upper-right skull
          // ([-0.119, 1.699, +0.073]) and the palm drapes over the crown side —
          // fingers lie along the skull instead of spearing across it.
          clavicle_r: [0, 0, -12],
          upperarm_r: [-44, 38, -62],
          lowerarm_r: [-14, 30, -78],
          lowerarm_twist_r: [-25, 0, 0],
          hand_r: [-15, 0, -65],
        },
        buildCollisionSafeHandPose('l', 25, 0, 25),
        buildCollisionSafeHandPose('r', 28, 12, 22)
      ),
    },
  },
  {
    id: 'index-point',
    name: '食指指向',
    category: 'basic',
    description: '右手前伸以食指筆直指向前方目標',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_03: [0, 10, 0],
          head: [0, -8, 0],
          upperarm_l: [4, -4, -36],
          lowerarm_l: [-14, -8, 6],
          upperarm_r: [-66, 14, 18],
          lowerarm_r: [-2, 10, -4],
          lowerarm_twist_r: [-48, 0, 0],
          hand_r: [42, 0, 0],
        },
        buildCollisionSafeHandPose('l', 25, 0, 25),
        HAND_PRESET_BY_ID.get('hand-point-index')!.build('r')
      ),
    },
  },
  {
    id: 'double-fist',
    name: '雙手握拳',
    category: 'action',
    description: '雙臂屈肘蓄力緊握雙拳，展示零穿模自然拳形與前臂線條',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          spine_02: [3, 0, 0],
          upperarm_l: [-28, -16, -30],
          upperarm_r: [-28, 16, 30],
          lowerarm_l: [-68, -28, -10],
          lowerarm_r: [-68, 28, 10],
          lowerarm_twist_l: [-34, 0, 0],
          lowerarm_twist_r: [34, 0, 0],
          hand_l: [4, 0, 0],
          hand_r: [4, 0, 0],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'sitting',
    name: '坐姿',
    category: 'basic',
    description: '端正坐姿、大腿水平、雙膝 90° 彎曲且雙腳底平貼地面',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.463, -0.05],
      boneRotations: withHands(
        {
          pelvis: [-4, 0, 0],
          spine_01: [4, 0, 0],
          spine_02: [2, 0, 0],
          thigh_l: [-88, 4, 4],
          calf_l: [92, 0, 0],
          foot_l: [-4, 0, 0],
          thigh_r: [-88, -4, -4],
          calf_r: [92, 0, 0],
          foot_r: [-4, 0, 0],
          upperarm_l: [-10, -3, -46],
          lowerarm_l: [-12, -4, 0],
          upperarm_r: [-10, 3, 46],
          lowerarm_r: [-12, 4, 0],
        },
        buildCollisionSafeHandPose('l', 25, 0, 25),
        buildCollisionSafeHandPose('r', 25, 0, 25)
      ),
    },
  },
  {
    id: 'squat',
    name: '蹲姿',
    category: 'action',
    description: '運動深蹲姿勢、重心穩落雙足中心、雙腳底穩貼地面',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.4385, -0.04],
      boneRotations: withHands(
        {
          pelvis: [14, 0, 0],
          spine_01: [10, 0, 0],
          spine_02: [10, 0, 0],
          head: [-22, 0, 0],
          thigh_l: [-96, 8, 10],
          calf_l: [110, 0, 0],
          foot_l: [-28, 0, 0],
          thigh_r: [-96, -8, -10],
          calf_r: [110, 0, 0],
          foot_r: [-28, 0, 0],
          upperarm_l: [-68, -12, -24],
          lowerarm_l: [-22, -16, 4],
          upperarm_r: [-68, 12, 24],
          lowerarm_r: [-22, 16, -4],
        },
        buildCollisionSafeHandPose('l', 40, 0, 35),
        buildCollisionSafeHandPose('r', 40, 0, 35)
      ),
    },
  },
  {
    id: 'lunge',
    name: '弓箭步',
    category: 'action',
    description: '左腿前弓、右腿後蹬、重心沉穩且前後雙腳貼地',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.2455, 0.02],
      boneRotations: withHands(
        {
          pelvis: [8, -8, 0],
          spine_02: [6, 8, 0],
          head: [-8, 0, 0],
          thigh_l: [-68, 4, 4],
          calf_l: [72, 0, 0],
          foot_l: [-12, 0, 0],
          thigh_r: [44, -4, -4],
          calf_r: [28, 0, 0],
          foot_r: [-24, 0, 0],
          ball_r: [-44, 0, 0],
          upperarm_l: [-36, -16, -24],
          lowerarm_l: [-66, -32, 12],
          upperarm_r: [24, 14, 24],
          lowerarm_r: [-74, 34, -12],
        },
        buildCollisionSafeHandPose('l', 85, -10, 82),
        buildCollisionSafeHandPose('r', 85, -10, 82)
      ),
    },
  },
  {
    id: 'run-ready',
    name: '跑步預備',
    category: 'action',
    description: '身體微前傾、對側擺臂之動態奔跑起跑姿態',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.1281, 0.02],
      boneRotations: withHands(
        {
          pelvis: [12, 12, 0],
          spine_01: [8, -8, 0],
          spine_02: [8, -10, 0],
          head: [-16, 6, 0],
          thigh_l: [-48, 4, 4],
          calf_l: [54, 0, 0],
          foot_l: [-14, 0, 0],
          thigh_r: [34, -6, -4],
          calf_r: [24, 0, 0],
          foot_r: [-22, 0, 0],
          ball_r: [-36, 0, 0],
          upperarm_l: [36, -10, -24],
          lowerarm_l: [-76, -24, 10],
          upperarm_r: [-48, 18, 22],
          lowerarm_r: [-78, 30, -10],
        },
        buildCollisionSafeHandPose('l', 80, -8, 75),
        buildCollisionSafeHandPose('r', 80, -8, 75)
      ),
    },
  },
  {
    id: 'combat-ready',
    name: '格鬥準備',
    category: 'combat',
    description: '前後平衡站姿、雙膝微彎、雙腳實貼地面、雙拳護於胸臉前方、手肘內收',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.0466, 0],
      boneRotations: withHands(
        {
          pelvis: [4, -22, 0],
          spine_01: [4, 6, 0],
          spine_02: [6, 8, 0],
          spine_03: [4, 6, 0],
          head: [4, 6, 0],
          // Balanced stance where BOTH front left foot and rear right foot plant squarely on Y=0!
          thigh_l: [-24, 10, 8],
          calf_l: [30, 0, 0],
          foot_l: [-10, 0, 0],
          thigh_r: [16, -12, -8],
          calf_r: [12, 0, 0],
          foot_r: [-20, 0, 0],
          ball_r: [-12, 0, 0],
          // Calibrated compact combat guard fists in front of upper torso/chin, elbows tucked!
          upperarm_l: [-42, -26, -34],
          lowerarm_l: [-62, -48, -14],
          lowerarm_twist_l: [28, 0, 0],
          upperarm_r: [-32, 23, 32],
          lowerarm_r: [-69, 54, 16],
          lowerarm_twist_r: [-32, 0, 0],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'left-jab',
    name: '左直拳',
    category: 'combat',
    description: '左肩前送順勢揮出筆直刺拳（手肘自然微留餘度不反折）、右手護顎、雙腳穩踏',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.0556, 0],
      boneRotations: withHands(
        {
          pelvis: [5, -18, 0],
          spine_01: [4, -6, 0],
          spine_02: [6, -12, 0],
          spine_03: [4, -10, 0],
          head: [4, 38, 0],
          thigh_l: [-28, 8, 8],
          calf_l: [34, 0, 0],
          foot_l: [-10, 0, 0],
          thigh_r: [18, -12, -8],
          calf_r: [12, 0, 0],
          foot_r: [-22, 0, 0],
          ball_r: [-14, 0, 0],
          clavicle_l: [0, 14, 4],
          upperarm_l: [-62, -78, -22],
          lowerarm_l: [-6, 18, 2],
          lowerarm_twist_l: [60, 0, 0],
          hand_l: [4, 0, 0],
          upperarm_r: [-44, 24, 38],
          lowerarm_r: [-74, 54, 16],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'right-straight',
    name: '右直拳',
    category: 'combat',
    description: '蹬轉後腳帶動骨盆與胸椎扭轉、右重拳筆直貫出（零手肘反折）、左手回拉護顎',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.081, 0],
      boneRotations: withHands(
        {
          pelvis: [6, 20, 0],
          spine_01: [4, 10, 0],
          spine_02: [6, 14, 0],
          spine_03: [4, 10, 0],
          head: [4, -44, 0],
          thigh_l: [-30, 8, 8],
          calf_l: [36, 0, 0],
          foot_l: [-12, 0, 0],
          thigh_r: [22, -12, -8],
          calf_r: [12, 0, 0],
          foot_r: [-24, 0, 0],
          ball_r: [-16, 0, 0],
          clavicle_r: [0, -14, -4],
          upperarm_r: [-62, 78, 22],
          lowerarm_r: [-6, -18, -2],
          lowerarm_twist_r: [-60, 0, 0],
          hand_r: [4, 0, 0],
          upperarm_l: [-46, -24, -38],
          lowerarm_l: [-74, -54, -16],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'guard-stance',
    name: '防禦姿勢',
    category: 'combat',
    description: '下巴略收、雙前臂貼近護臉護肋（零穿頭）、雙膝微彎重心沉穩',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, -0.0636, 0],
      boneRotations: withHands(
        {
          pelvis: [6, -14, 0],
          spine_02: [8, -4, 0],
          spine_03: [6, 4, 0],
          head: [10, 12, 0],
          thigh_l: [-30, 8, 8],
          calf_l: [36, 0, 0],
          foot_l: [-12, 0, 0],
          thigh_r: [14, -10, -8],
          calf_r: [18, 0, 0],
          foot_r: [-22, 0, 0],
          ball_r: [-14, 0, 0],
          // Calibrated to hand_l/r at [±0.116, 1.48, +0.21] — cleanly protecting cheeks with zero skull clipping!
          upperarm_l: [-51, -26, -42],
          lowerarm_l: [-71, -56, -16],
          upperarm_r: [-51, 26, 42],
          lowerarm_r: [-71, 56, 16],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'high-knee-lift',
    name: '抬腿',
    category: 'combat',
    description: '左支撐腳穩踏地面、重心略移左髖、右膝高抬蓄力準備踢擊',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0.055, -0.032, 0],
      boneRotations: withHands(
        {
          pelvis: [-4, 8, 4],
          spine_02: [4, -8, -4],
          head: [0, -4, 0],
          thigh_l: [-8, 4, 2],
          calf_l: [12, 0, 0],
          foot_l: [-2, 0, 0],
          thigh_r: [-96, -8, -8],
          calf_r: [94, 0, 0],
          foot_r: [20, 0, 0],
          upperarm_l: [-42, -24, -34],
          lowerarm_l: [-66, -48, -14],
          upperarm_r: [-36, 22, 32],
          lowerarm_r: [-68, 50, 14],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'side-kick',
    name: '側踢',
    category: 'combat',
    description: '左支撐腳外轉貼地、右腿水平側伸至髖高、軀幹反向傾斜平衡、頭轉向踢擊方向（刀鋒腳）',
    pose: {
      mode: 'stylized',
      pelvisOffset: [0.02, -0.076, 0],
      boneRotations: withHands(
        {
          pelvis: [0, 0, 16],
          spine_01: [0, 6, 10],
          spine_02: [0, 8, 8],
          head: [0, -38, -6],
          thigh_l: [-4, 8, -2],
          calf_l: [10, 0, 0],
          foot_l: [-12, 24, 0],
          thigh_r: [-4, 0, -100],
          calf_r: [0, 0, 0],
          foot_r: [-26, 0, 6],
          upperarm_l: [-44, -22, -32],
          lowerarm_l: [-66, -46, -14],
          upperarm_r: [-38, 20, 32],
          lowerarm_r: [-66, 48, 14],
        },
        buildCollisionSafeHandPose('l', 100, -15, 100),
        buildCollisionSafeHandPose('r', 100, -15, 100)
      ),
    },
  },
  {
    id: 'ampere-right-hand-demo',
    name: '安培右手定則（教學示範）',
    category: 'action',
    description: '右手前舉清晰呈現安培右手定則（大拇指朝上指傳統電流、四指環繞示磁場方向）',
    pose: {
      mode: 'realistic',
      pelvisOffset: [0, 0, 0],
      boneRotations: withHands(
        {
          head: [4, -14, 0],
          upperarm_l: [4, -4, -36],
          lowerarm_l: [-12, -8, 6],
          upperarm_r: [-31, 15, 31],
          lowerarm_r: [-47, 27, 15],
          lowerarm_twist_r: [-34, 0, 0],
          hand_r: [4, -8, 6],
        },
        buildCollisionSafeHandPose('l', 25, 0, 25),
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
