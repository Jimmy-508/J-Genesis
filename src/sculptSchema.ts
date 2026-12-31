import { BROW_STYLE_SHAPES } from './toonBrows';
import type {
  AnatomicalPartId,
  AppearanceSettings,
  EyebrowStyleId,
  FacialHairStyleId,
  HairStyleId,
  JModelDocument,
  SculptStage,
  ShapeDomain,
  ShapeKey,
  TemplateManifest,
} from './types';

export type SculptCategoryId =
  | 'proportions'
  | 'composition'
  | 'neckShoulder'
  | 'chest'
  | 'back'
  | 'abdomen'
  | 'arms'
  | 'hands'
  | 'lowerBody'
  | 'headFace'
  | 'eyes'
  | 'nose'
  | 'mouth'
  | 'ears';

export interface SculptParamDef {
  key: string;
  label: string;
  category: SculptCategoryId;
  stage: SculptStage;
  min: number;
  neutral: number;
  max: number;
  step: number;
  unit: string;
  anatomyParts: AnatomicalPartId[];
  /** Optional legacy ShapeKey synced bidirectionally (shoulderWidth / upperArm / eyeSpacing / noseProjection) */
  syncLegacyKey?: ShapeKey;
}

export const SCULPT_CATEGORY_LABELS: Record<SculptCategoryId, string> = {
  proportions: '整體人體比例',
  composition: '身體組成外觀（肌肉／體脂）',
  neckShoulder: '頸部與肩膀',
  chest: '胸部與胸廓',
  back: '背部與背闊肌',
  abdomen: '腹部與腰線',
  arms: '手臂與肌群',
  hands: '手掌與手指',
  lowerBody: '骨盆、臀部與下肢',
  headFace: '頭型與臉型',
  eyes: '眼睛與眼瞼',
  nose: '鼻子與鼻翼',
  mouth: '嘴巴與嘴唇',
  ears: '耳朵與耳垂',
};

const p = (
  key: string,
  label: string,
  category: SculptCategoryId,
  stage: SculptStage,
  anatomyParts: AnatomicalPartId[],
  opts?: { min?: number; neutral?: number; max?: number; step?: number; unit?: string; syncLegacyKey?: ShapeKey }
): SculptParamDef => ({
  key,
  label,
  category,
  stage,
  min: opts?.min ?? 0,
  neutral: opts?.neutral ?? 50,
  max: opts?.max ?? 100,
  step: opts?.step ?? 1,
  unit: opts?.unit ?? '%',
  anatomyParts,
  syncLegacyKey: opts?.syncLegacyKey,
});

/**
 * Complete Phase 3 Declarative Parametric Sculpting Catalog (118 real geometric parameters).
 * Every single parameter is connected to real 3D mesh + 57-bone deformation in src/parametricSculpt.ts!
 */
export const SCULPT_PARAM_DEFS: readonly SculptParamDef[] = [
  // ==================== STAGE 3.0: OVERALL BODY PROPORTIONS (22) ====================
  p('heightCm', '身高（公分）', 'proportions', '3.0', ['human', 'torso'], { min: 145, neutral: 174, max: 210, step: 0.5, unit: 'cm' }),
  p('headSize', '頭部大小', 'proportions', '3.0', ['human', 'head', 'headShape']),
  p('headBodyRatio', '頭身比例', 'proportions', '3.0', ['human', 'head']),
  p('sittingHeight', '坐高比例', 'proportions', '3.0', ['human', 'torso', 'pelvis']),
  p('torsoLength', '軀幹長度', 'proportions', '3.0', ['human', 'torso', 'abdomen']),
  p('neckLength', '頸部長度', 'proportions', '3.0', ['human', 'neck']),
  p('neckThickness', '頸部粗細', 'proportions', '3.0', ['human', 'neck']),
  p('shoulderWidth', '肩膀寬度', 'proportions', '3.0', ['human', 'torso', 'shoulders'], { syncLegacyKey: 'shoulderWidth' }),
  p('chestWidth', '胸廓寬度', 'proportions', '3.0', ['human', 'torso', 'chest']),
  p('chestDepth', '胸廓厚度', 'proportions', '3.0', ['human', 'torso', 'chest']),
  p('waistWidth', '腰部寬度', 'proportions', '3.0', ['human', 'torso', 'abdomen']),
  p('waistDepth', '腰部厚度', 'proportions', '3.0', ['human', 'torso', 'abdomen']),
  p('pelvisWidth', '骨盆寬度', 'proportions', '3.0', ['human', 'torso', 'pelvis']),
  p('pelvisDepth', '骨盆深度', 'proportions', '3.0', ['human', 'torso', 'pelvis']),
  p('hipSize', '臀部大小', 'proportions', '3.0', ['human', 'torso', 'pelvis']),
  p('armLength', '手臂總長', 'proportions', '3.0', ['human', 'leftArm', 'rightArm']),
  p('upperArmLength', '上臂長度', 'proportions', '3.0', ['human', 'leftArm', 'rightArm']),
  p('forearmLength', '前臂長度', 'proportions', '3.0', ['human', 'leftArm', 'rightArm']),
  p('handSize', '手掌大小', 'proportions', '3.0', ['human', 'leftHand', 'rightHand']),
  p('thighLength', '大腿長度', 'proportions', '3.0', ['human', 'leftLeg', 'rightLeg']),
  p('calfLength', '小腿長度', 'proportions', '3.0', ['human', 'leftLeg', 'rightLeg']),
  p('footSize', '腳掌大小', 'proportions', '3.0', ['human', 'leftFoot', 'rightFoot']),

  // ==================== STAGE 3.1: BODY COMPOSITION (6) ====================
  p('muscleMass', '全身肌肉量', 'composition', '3.1', ['human', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']),
  p('bodyFat', '全身體脂外觀', 'composition', '3.1', ['human', 'torso', 'abdomen', 'pelvis']),
  p('skeletalFrame', '骨架粗細', 'composition', '3.1', ['human', 'torso', 'shoulders', 'pelvis']),
  p('muscleFullness', '肌肉飽滿度', 'composition', '3.1', ['human', 'torso', 'chest', 'leftArm', 'rightArm']),
  p('muscleDefinition', '肌肉線條明顯程度', 'composition', '3.1', ['human', 'torso', 'abdomen', 'leftArm', 'rightArm']),
  p('subcutaneousFat', '皮下脂肪外觀', 'composition', '3.1', ['human', 'torso', 'abdomen', 'leftLeg', 'rightLeg']),

  // ==================== STAGE 3.1: LOCAL BODY SCULPTING (37) ====================
  // Neck & Shoulders (5)
  p('trapezius', '斜方肌', 'neckShoulder', '3.1', ['neck', 'shoulders']),
  p('deltoids', '三角肌', 'neckShoulder', '3.1', ['shoulders', 'leftArm', 'rightArm']),
  p('shoulderThickness', '肩膀厚度', 'neckShoulder', '3.1', ['shoulders']),
  p('shoulderContour', '肩膀輪廓（平肩／斜肩）', 'neckShoulder', '3.1', ['shoulders']),
  p('adamsApple', '喉結突出程度', 'neckShoulder', '3.1', ['neck']),

  // Chest (10 — including L/R independent breast/chest fine bias)
  p('ribcageSize', '胸廓大小', 'chest', '3.1', ['torso', 'chest']),
  p('breastSize', '胸部大小', 'chest', '3.1', ['torso', 'chest']),
  p('breastShape', '胸部形狀', 'chest', '3.1', ['chest']),
  p('breastHeight', '胸部高度', 'chest', '3.1', ['chest']),
  p('breastSpacing', '胸部間距', 'chest', '3.1', ['chest']),
  p('pecThickness', '胸肌厚度', 'chest', '3.1', ['torso', 'chest']),
  p('pecWidth', '胸肌寬度', 'chest', '3.1', ['chest']),
  p('pecSeparation', '胸肌分離', 'chest', '3.1', ['torso', 'chest']),
  p('chestLeftBias', '左胸獨立微調', 'chest', '3.1', ['chest']),
  p('chestRightBias', '右胸獨立微調', 'chest', '3.1', ['chest']),

  // Back (4)
  p('backThickness', '背部厚度', 'back', '3.1', ['torso', 'back']),
  p('latissimus', '背闊肌（倒三角）', 'back', '3.1', ['torso', 'back']),
  p('scapulaContour', '肩胛區域輪廓', 'back', '3.1', ['back']),
  p('backCurvature', '上背與下背輪廓', 'back', '3.1', ['back']),

  // Abdomen (6)
  p('bellySize', '腹部大小', 'abdomen', '3.1', ['torso', 'abdomen']),
  p('bellyProtrusion', '腹部隆起', 'abdomen', '3.1', ['abdomen']),
  p('absDefinition', '腹肌明顯程度', 'abdomen', '3.1', ['abdomen']),
  p('absSeparation', '腹肌分離', 'abdomen', '3.1', ['abdomen']),
  p('waistCurve', '腰部曲線收窄', 'abdomen', '3.1', ['torso', 'abdomen']),
  p('obliques', '側腹（腹外斜肌）輪廓', 'abdomen', '3.1', ['abdomen']),

  // Arms (5)
  p('upperArm', '上臂粗細', 'arms', '3.1', ['leftArm', 'rightArm'], { syncLegacyKey: 'upperArm' }),
  p('forearmThickness', '前臂粗細', 'arms', '3.1', ['leftArm', 'rightArm']),
  p('biceps', '肱二頭肌', 'arms', '3.1', ['leftArm', 'rightArm']),
  p('triceps', '肱三頭肌', 'arms', '3.1', ['leftArm', 'rightArm']),
  p('wristThickness', '手腕粗細', 'arms', '3.1', ['leftArm', 'rightArm', 'leftHand', 'rightHand']),

  // Hands (5 — triggers live HandFrameGeometry & fist collision recomputation!)
  p('palmLength', '手掌長度', 'hands', '3.1', ['leftHand', 'rightHand']),
  p('palmWidth', '手掌寬度', 'hands', '3.1', ['leftHand', 'rightHand']),
  p('palmThickness', '手掌厚度', 'hands', '3.1', ['leftHand', 'rightHand']),
  p('fingerLength', '手指長度', 'hands', '3.1', ['leftHand', 'rightHand']),
  p('fingerThickness', '手指粗細', 'hands', '3.1', ['leftHand', 'rightHand']),

  // Lower Body (9)
  p('gluteHeight', '臀部高度', 'lowerBody', '3.1', ['pelvis']),
  p('gluteProjection', '臀部突出程度', 'lowerBody', '3.1', ['pelvis']),
  p('thighThickness', '大腿粗細', 'lowerBody', '3.1', ['leftLeg', 'rightLeg']),
  p('thighMuscle', '大腿肌肉（股四頭肌）', 'lowerBody', '3.1', ['leftLeg', 'rightLeg']),
  p('calfThickness', '小腿粗細', 'lowerBody', '3.1', ['leftLeg', 'rightLeg']),
  p('calfMuscle', '小腿肌肉（腓腸肌）', 'lowerBody', '3.1', ['leftLeg', 'rightLeg']),
  p('ankleThickness', '腳踝粗細', 'lowerBody', '3.1', ['leftLeg', 'rightLeg', 'leftFoot', 'rightFoot']),
  p('footLength', '腳掌長度', 'lowerBody', '3.1', ['leftFoot', 'rightFoot']),
  p('footWidth', '腳掌寬度', 'lowerBody', '3.1', ['leftFoot', 'rightFoot']),

  // ==================== STAGE 3.2: STATIC FACIAL SCULPTING (48) ====================
  // Head & Face (14)
  p('headWidth', '頭部寬度', 'headFace', '3.2', ['head', 'headShape']),
  p('headHeight', '頭部高度', 'headFace', '3.2', ['head', 'headShape']),
  p('foreheadHeight', '前額高度', 'headFace', '3.2', ['head', 'headShape']),
  p('foreheadProtrusion', '前額突出', 'headFace', '3.2', ['head', 'headShape']),
  p('craniumDepth', '頭顱深度', 'headFace', '3.2', ['head', 'headShape']),
  p('cheekboneHeight', '顴骨高度', 'headFace', '3.2', ['head', 'headShape']),
  p('cheekboneWidth', '顴骨寬度', 'headFace', '3.2', ['head', 'headShape']),
  p('cheekFullness', '臉頰飽滿度', 'headFace', '3.2', ['head', 'headShape']),
  p('cheekHollow', '臉頰凹陷程度', 'headFace', '3.2', ['head', 'headShape']),
  p('jawWidth', '下顎寬度', 'headFace', '3.2', ['head', 'jaw']),
  p('jawAngle', '下顎角度', 'headFace', '3.2', ['head', 'jaw']),
  p('jawAngleSharp', '下顎角銳利度', 'headFace', '3.2', ['head', 'jaw']),
  p('jawlineDefine', '下顎線分離', 'headFace', '3.2', ['head', 'jaw']),
  p('chinLength', '下巴長度', 'headFace', '3.2', ['head', 'jaw']),
  p('chinWidth', '下巴寬度', 'headFace', '3.2', ['head', 'jaw']),
  p('chinProtrusion', '下巴突出程度', 'headFace', '3.2', ['head', 'jaw']),

  // Eyes (9 geometric + iris color in Appearance)
  p('eyeSize', '眼睛大小', 'eyes', '3.2', ['head', 'eyes']),
  p('eyeWidth', '眼睛寬度', 'eyes', '3.2', ['head', 'eyes']),
  p('eyeHeight', '眼睛高度', 'eyes', '3.2', ['head', 'eyes']),
  p('eyeSpacing', '眼睛間距', 'eyes', '3.2', ['head', 'eyes'], { syncLegacyKey: 'eyeSpacing' }),
  p('eyeAngle', '眼睛角度（上揚／下垂）', 'eyes', '3.2', ['head', 'eyes']),
  p('eyeSocketDepth', '眼窩深度', 'eyes', '3.2', ['head', 'eyes']),
  p('eyelidThickness', '眼皮厚度', 'eyes', '3.2', ['head', 'eyes']),
  p('doubleEyelid', '雙眼皮程度', 'eyes', '3.2', ['head', 'eyes']),
  p('irisSize', '虹膜大小', 'eyes', '3.2', ['head', 'eyes']),

  // Brows (4 — REAL MPFB2 eyebrow targets that shipped in the morph pack but were never wired until now, + JG original brow ridge)
  p('browProtrusion', '眉骨前突', 'eyes', '3.2', ['head', 'eyebrows']),
  p('browHeight', '眉毛高低', 'eyes', '3.2', ['head', 'eyebrows']),
  p('browAngle', '眉角角度（上揚／下壓）', 'eyes', '3.2', ['head', 'eyebrows']),
  p('browRidge', '眉骨稜線', 'eyes', '3.2', ['head', 'eyebrows']),

  // Nose (8)
  p('noseSize', '鼻子大小', 'nose', '3.2', ['head', 'nose']),
  p('noseHeightPos', '鼻子上下位置', 'nose', '3.2', ['head', 'nose']),
  p('noseBridgeHeight', '鼻梁高度', 'nose', '3.2', ['head', 'nose']),
  p('noseBridgeWidth', '鼻梁寬度', 'nose', '3.2', ['head', 'nose']),
  p('noseWingSize', '鼻翼大小', 'nose', '3.2', ['head', 'nose']),
  p('noseWingWidth', '鼻翼寬度', 'nose', '3.2', ['head', 'nose']),
  p('noseTipAngle', '鼻尖角度（挺翹／下垂）', 'nose', '3.2', ['head', 'nose']),
  p('noseProjection', '鼻尖突出程度', 'nose', '3.2', ['head', 'nose'], { syncLegacyKey: 'noseProjection' }),

  // Mouth (9)
  p('mouthSize', '嘴巴大小', 'mouth', '3.2', ['head', 'mouth']),
  p('mouthHeightPos', '嘴巴上下位置', 'mouth', '3.2', ['head', 'mouth']),
  p('lipThickness', '嘴唇整體厚度', 'mouth', '3.2', ['head', 'mouth']),
  p('upperLipThickness', '上唇厚度', 'mouth', '3.2', ['head', 'mouth']),
  p('lowerLipThickness', '下唇厚度', 'mouth', '3.2', ['head', 'mouth']),
  p('cupidBow', '唇峰明顯程度', 'mouth', '3.2', ['head', 'mouth']),
  p('philtrumDepth', '人中深度', 'mouth', '3.2', ['head', 'mouth']),
  p('mouthCornerPos', '嘴角位置（微笑／微沉）', 'mouth', '3.2', ['head', 'mouth']),
  p('mouthProtrusion', '嘴部突出程度', 'mouth', '3.2', ['head', 'mouth']),

  // Ears (5)
  p('earSize', '耳朵大小', 'ears', '3.2', ['head', 'ears']),
  p('earHeightPos', '耳朵高度', 'ears', '3.2', ['head', 'ears']),
  p('earAngle', '耳朵角度', 'ears', '3.2', ['head', 'ears']),
  p('earlobeLength', '耳垂長度', 'ears', '3.2', ['head', 'ears']),
  p('earProtrusion', '耳朵突出程度', 'ears', '3.2', ['head', 'ears']),
];

export const SCULPT_PARAM_BY_KEY = new Map(SCULPT_PARAM_DEFS.map((d) => [d.key, d]));

const STAGE_ORDER: Record<SculptStage, number> = { '3.0': 0, '3.1': 1, '3.2': 2 };

export function getSculptParamsUpToStage(maxStage: SculptStage): SculptParamDef[] {
  const lim = STAGE_ORDER[maxStage];
  return SCULPT_PARAM_DEFS.filter((d) => STAGE_ORDER[d.stage] <= lim);
}

export function getSculptNeutralValue(key: string, manifest?: TemplateManifest): number {
  if (key === 'heightCm') {
    return manifest ? +(manifest.heightMeters * 100).toFixed(1) : 174;
  }
  return SCULPT_PARAM_BY_KEY.get(key)?.neutral ?? 50;
}

export function clampSculptValue(key: string, raw: number, manifest?: TemplateManifest): number {
  const def = SCULPT_PARAM_BY_KEY.get(key);
  if (!def) return 50;
  if (!Number.isFinite(raw)) return getSculptNeutralValue(key, manifest);
  const clamped = Math.max(def.min, Math.min(def.max, raw));
  return def.step < 1 ? +clamped.toFixed(1) : Math.round(clamped);
}

export function createDefaultAppearance(gender: TemplateManifest['genderPreset'] = 'male'): AppearanceSettings {
  const isFemale = gender === 'female';
  return {
    skinPresetId: isFemale ? 'fair-warm' : 'natural-east',
    skinHex: isFemale ? '#ecc9b6' : '#dfb9a0',
    skinHueShift: 0,
    skinSaturation: 0,
    skinLightness: 0,
    skinRoughness: 64,
    skinGloss: 26,
    skinDetail: 45,
    skinColorVariation: isFemale ? 68 : 58,
    hairStyleId: isFemale ? 'medium-layered' : 'ren-clump',
    hairColor: isFemale ? '#2b201c' : '#1b1d24',
    hairFringeLength: 50,
    hairSideLength: 50,
    hairBackLength: 50,
    hairVolume: 50,
    eyebrowStyleId: isFemale ? 'thin' : 'natural',
    eyebrowColor: '#251e1a',
    eyebrowDensity: isFemale ? 80 : 88,
    browArch: isFemale ? 66 : 56,
    browTailRise: isFemale ? 58 : 52,
    browStraighten: isFemale ? 22 : 30,
    browLength: isFemale ? 44 : 50,
    facialHairStyleId: 'none',
    facialHairColor: '#221c18',
    facialHairDensity: 72,
    facialHairLength: 50,
    bodyHair: { chest: 0, abdomen: 0, arms: 0, legs: 0 },
    irisColor: isFemale ? '#543b28' : '#3e2d20',
    garmentMode: 'athleticTee',
  };
}



export interface SkinTonePreset {
  id: string;
  name: string;
  hex: string;
}

export const SKIN_TONE_PRESETS: readonly SkinTonePreset[] = [
  { id: 'porcelain', name: '白皙瓷肌', hex: '#f4dfd2' },
  { id: 'fair-warm', name: '自然偏白', hex: '#ecc9b6' },
  { id: 'natural-east', name: '自然暖膚', hex: '#dfb9a0' },
  { id: 'wheat', name: '健康小麥', hex: '#ce9f7d' },
  { id: 'olive', name: '橄欖暖調', hex: '#c29976' },
  { id: 'tan', name: '陽光古銅', hex: '#ae7e5a' },
  { id: 'deep-amber', name: '深琥珀肌', hex: '#895c3f' },
  { id: 'espresso', name: '深邃棕黑', hex: '#613e2c' },
];

// ==================== 8 CURATED FACE PRESETS (4 ADULT MALE + 4 ADULT FEMALE, Phase 3.5) ====================
export interface FacePresetDef {
  id: string;
  gender: 'male' | 'female';
  name: string;
  description: string;
  values: Record<string, number>;
  eyebrowStyleId?: EyebrowStyleId;
  facialHairStyleId?: FacialHairStyleId;
}

export const FACE_PRESETS: readonly FacePresetDef[] = [
  // 4 Distinct Adult Male Faces
  {
    id: 'male-hero-balanced',
    gender: 'male',
    name: '男臉 01：俊朗平衡型',
    description: '立體鵝蛋臉型、挺直鼻梁與柔和深邃雙眼',
    eyebrowStyleId: 'natural',
    facialHairStyleId: 'none',
    values: {
      headWidth: 48, headHeight: 52, foreheadHeight: 52, cheekboneHeight: 56, cheekboneWidth: 54,
      jawWidth: 52, jawAngle: 50, chinLength: 52, chinWidth: 48, chinProtrusion: 54,
      eyeSize: 54, eyeHeight: 52, eyeAngle: 54, eyeSocketDepth: 58, doubleEyelid: 62,
      noseBridgeHeight: 60, noseBridgeWidth: 44, noseWingWidth: 46, noseProjection: 54,
      mouthSize: 50, lipThickness: 52, upperLipThickness: 50, lowerLipThickness: 54, mouthCornerPos: 52,
    },
  },
  {
    id: 'male-sharp-fighter',
    gender: 'male',
    name: '男臉 02：銳利格鬥型',
    description: '稜角下顎線、深眼窩劍眉與精悍高顴骨',
    eyebrowStyleId: 'sword',
    facialHairStyleId: 'stubble',
    values: {
      headWidth: 56, headHeight: 54, foreheadProtrusion: 64, cheekboneHeight: 66, cheekboneWidth: 64,
      cheekHollow: 68, cheekFullness: 36, jawWidth: 74, jawAngle: 68, chinLength: 58, chinWidth: 64, chinProtrusion: 66,
      eyeSize: 44, eyeHeight: 42, eyeAngle: 66, eyeSocketDepth: 74, eyelidThickness: 44, doubleEyelid: 68,
      noseSize: 56, noseBridgeHeight: 72, noseBridgeWidth: 48, noseWingWidth: 52, noseProjection: 64, noseTipAngle: 46,
      mouthSize: 54, lipThickness: 42, mouthCornerPos: 46, earAngle: 46,
    },
  },
  {
    id: 'male-youth-soft',
    gender: 'male',
    name: '男臉 03：清爽青年型',
    description: '柔和流暢窄顎、清秀大眼與溫和唇角',
    eyebrowStyleId: 'natural',
    facialHairStyleId: 'none',
    values: {
      headWidth: 42, headHeight: 48, foreheadHeight: 56, cheekboneHeight: 54, cheekboneWidth: 44,
      cheekFullness: 56, jawWidth: 34, jawAngle: 36, chinLength: 46, chinWidth: 34, chinProtrusion: 46,
      eyeSize: 66, eyeHeight: 64, eyeAngle: 52, eyeSocketDepth: 48, doubleEyelid: 72, irisSize: 58,
      noseSize: 44, noseBridgeHeight: 56, noseBridgeWidth: 38, noseWingSize: 42, noseWingWidth: 40, noseTipAngle: 56,
      mouthSize: 46, lipThickness: 58, upperLipThickness: 56, lowerLipThickness: 60, mouthCornerPos: 58,
    },
  },
  {
    id: 'male-mature-rugged',
    gender: 'male',
    name: '男臉 04：沉穩剛毅型',
    description: '厚實骨感寬顎、濃眉深目與堅毅鼻翼輪廓',
    eyebrowStyleId: 'thick',
    facialHairStyleId: 'goatee',
    values: {
      headWidth: 64, headHeight: 56, craniumDepth: 58, foreheadProtrusion: 68,
      cheekboneHeight: 58, cheekboneWidth: 68, cheekHollow: 62,
      jawWidth: 80, jawAngle: 72, chinLength: 64, chinWidth: 72, chinProtrusion: 68,
      eyeSize: 42, eyeHeight: 40, eyeSpacing: 46, eyeAngle: 46, eyeSocketDepth: 78, eyelidThickness: 58,
      noseSize: 64, noseBridgeHeight: 68, noseBridgeWidth: 62, noseWingSize: 64, noseWingWidth: 62, noseProjection: 62,
      mouthSize: 58, lipThickness: 48, lowerLipThickness: 54, mouthCornerPos: 45, earSize: 56,
    },
  },
  // 4 Distinct Adult Female Faces
  {
    id: 'female-grace-oval',
    gender: 'female',
    name: '女臉 01：柔美鵝蛋型',
    description: '經典比例鵝蛋臉、清澈杏眼與柔潤花瓣唇',
    eyebrowStyleId: 'thin',
    facialHairStyleId: 'none',
    values: {
      headWidth: 46, headHeight: 50, foreheadHeight: 52, cheekboneHeight: 56, cheekboneWidth: 48,
      cheekFullness: 54, jawWidth: 38, jawAngle: 40, chinLength: 48, chinWidth: 38, chinProtrusion: 48,
      eyeSize: 62, eyeHeight: 60, eyeAngle: 56, eyeSocketDepth: 52, doubleEyelid: 72, irisSize: 58,
      noseSize: 44, noseBridgeHeight: 58, noseBridgeWidth: 38, noseWingWidth: 40, noseTipAngle: 56,
      mouthSize: 48, lipThickness: 60, upperLipThickness: 58, lowerLipThickness: 64, mouthCornerPos: 56,
    },
  },
  {
    id: 'female-cool-sharp',
    gender: 'female',
    name: '女臉 02：英氣冷豔型',
    description: '微揚鳳眼、俐落高顴與修長立體尖下巴',
    eyebrowStyleId: 'sword',
    facialHairStyleId: 'none',
    values: {
      headWidth: 44, headHeight: 54, foreheadHeight: 56, cheekboneHeight: 68, cheekboneWidth: 60,
      cheekHollow: 64, cheekFullness: 38, jawWidth: 34, jawAngle: 48, chinLength: 56, chinWidth: 30, chinProtrusion: 58,
      eyeSize: 56, eyeWidth: 62, eyeHeight: 50, eyeAngle: 72, eyeSocketDepth: 64, doubleEyelid: 76,
      noseSize: 46, noseBridgeHeight: 70, noseBridgeWidth: 34, noseWingWidth: 36, noseProjection: 58, noseTipAngle: 58,
      mouthSize: 50, lipThickness: 52, upperLipThickness: 54, lowerLipThickness: 54, mouthCornerPos: 48,
    },
  },
  {
    id: 'female-gentle-warm',
    gender: 'female',
    name: '女臉 03：溫婉甜美型',
    description: '圓潤大眼、飽滿蘋果肌與柔和親切微笑唇',
    eyebrowStyleId: 'natural',
    facialHairStyleId: 'none',
    values: {
      headWidth: 52, headHeight: 46, foreheadHeight: 48, cheekboneHeight: 54, cheekboneWidth: 50,
      cheekFullness: 68, jawWidth: 42, jawAngle: 34, chinLength: 42, chinWidth: 40, chinProtrusion: 44,
      eyeSize: 72, eyeHeight: 72, eyeAngle: 46, eyeSocketDepth: 44, doubleEyelid: 76, irisSize: 64,
      noseSize: 40, noseBridgeHeight: 50, noseBridgeWidth: 42, noseWingWidth: 44, noseTipAngle: 62, noseProjection: 46,
      mouthSize: 44, lipThickness: 66, upperLipThickness: 62, lowerLipThickness: 70, mouthCornerPos: 64,
    },
  },
  {
    id: 'female-athletic-modern',
    gender: 'female',
    name: '女臉 04：俐落時尚型',
    description: '清晰現代感下顎線、深邃眼眸與自信五官比例',
    eyebrowStyleId: 'natural',
    facialHairStyleId: 'none',
    values: {
      headWidth: 52, headHeight: 52, foreheadProtrusion: 56, cheekboneHeight: 62, cheekboneWidth: 62,
      cheekHollow: 58, jawWidth: 56, jawAngle: 58, chinLength: 52, chinWidth: 46, chinProtrusion: 56,
      eyeSize: 58, eyeHeight: 54, eyeAngle: 58, eyeSocketDepth: 66, doubleEyelid: 68,
      noseSize: 48, noseBridgeHeight: 64, noseBridgeWidth: 40, noseWingWidth: 44, noseProjection: 56,
      mouthSize: 54, lipThickness: 62, upperLipThickness: 60, lowerLipThickness: 66, mouthCornerPos: 54,
    },
  },
];

// ==================== 10 REAL MPFB2-CALIBRATED PARAMETRIC BODY PRESETS (Phase 3.6) ====================
export interface BodyPresetDef {
  id: string;
  name: string;
  description: string;
  values: Record<string, number>;
}

export const BODY_PRESETS: readonly BodyPresetDef[] = [
  {
    id: 'standard',
    name: '01. 標準型',
    description: '均衡勻稱之原型基準體態',
    values: {},
  },
  {
    id: 'slim',
    name: '02. 纖瘦型',
    description: '修長纖細骨架、低肌肉低體脂',
    values: {
      skeletalFrame: 34, muscleMass: 24, bodyFat: 22, subcutaneousFat: 22, muscleDefinition: 42,
      shoulderWidth: 40, chestWidth: 38, chestDepth: 40, waistWidth: 38, waistDepth: 38,
      pelvisWidth: 42, hipSize: 38, upperArm: 34, forearmThickness: 36,
      thighThickness: 36, calfThickness: 38, neckThickness: 40,
    },
  },
  {
    id: 'lean',
    name: '03. 精實型',
    description: '低體脂、流暢肌肉線條與俐落比例',
    values: {
      skeletalFrame: 48, muscleMass: 62, bodyFat: 20, subcutaneousFat: 22, muscleDefinition: 74,
      shoulderWidth: 58, chestWidth: 56, waistWidth: 44, waistCurve: 58, absDefinition: 74,
      upperArm: 58, biceps: 62, triceps: 60, deltoids: 62, thighMuscle: 64, calfMuscle: 62,
    },
  },
  {
    id: 'athletic',
    name: '04. 運動型',
    description: '自然倒三角、肩背與四肢肌力平衡發達',
    values: {
      skeletalFrame: 56, muscleMass: 72, bodyFat: 28, muscleFullness: 66, muscleDefinition: 70,
      shoulderWidth: 64, deltoids: 66, trapezius: 60, pecThickness: 66, latissimus: 68,
      waistWidth: 48, absDefinition: 68, upperArm: 66, biceps: 68, forearmThickness: 62,
      thighThickness: 62, thighMuscle: 70, calfMuscle: 66, gluteProjection: 60,
    },
  },
  {
    id: 'gymnast',
    name: '05. 體操選手型',
    description: '緊湊爆發力肩背與核心、高肌肉分離度',
    values: {
      headBodyRatio: 44, torsoLength: 46, thighLength: 46, calfLength: 46,
      skeletalFrame: 54, muscleMass: 78, bodyFat: 18, muscleFullness: 72, muscleDefinition: 84,
      shoulderWidth: 68, deltoids: 74, trapezius: 68, pecThickness: 70, latissimus: 72,
      waistWidth: 46, absDefinition: 82, upperArm: 72, biceps: 76, triceps: 74, forearmThickness: 70,
      thighMuscle: 70, calfMuscle: 70,
    },
  },
  {
    id: 'swimmer',
    name: '06. 游泳選手型',
    description: '寬肩長臂修長流線、背闊肌舒展、腰臀緊實',
    values: {
      headBodyRatio: 62, armLength: 62, upperArmLength: 60, forearmLength: 60, handSize: 58, footSize: 60,
      skeletalFrame: 58, muscleMass: 66, bodyFat: 24, muscleDefinition: 72,
      shoulderWidth: 74, chestWidth: 68, latissimus: 76, backThickness: 62,
      waistWidth: 46, pelvisWidth: 46, hipSize: 46, absDefinition: 70, upperArm: 60, thighMuscle: 62,
    },
  },
  {
    id: 'bodybuilder',
    name: '07. 健美型',
    description: '高肌肉量＋低體脂、飽滿立體肌群與均衡倒三角',
    values: {
      skeletalFrame: 64, muscleMass: 90, bodyFat: 16, subcutaneousFat: 16, muscleFullness: 86, muscleDefinition: 90,
      neckThickness: 68, trapezius: 76, deltoids: 82, shoulderWidth: 76, shoulderThickness: 72,
      chestWidth: 72, chestDepth: 72, pecThickness: 82, pecWidth: 74, latissimus: 80, backThickness: 74,
      waistWidth: 52, waistCurve: 56, absDefinition: 88, obliques: 68,
      upperArm: 82, biceps: 84, triceps: 82, forearmThickness: 74,
      thighThickness: 76, thighMuscle: 84, calfThickness: 72, calfMuscle: 80, gluteProjection: 68,
    },
  },
  {
    id: 'powerlifter',
    name: '08. 重量級力量型',
    description: '厚實寬大骨架、高肌肉量與充沛核心力量感',
    values: {
      // 稽核修正（Task I）：原值骨架/肩/胸多項 74–80 疊乘，肩寬/身高比 0.388、
      // 胸圍 1621mm 超出人類範圍；收斂疊乘項，保留厚實核心與四肢的力量感。
      skeletalFrame: 62, muscleMass: 86, bodyFat: 64, subcutaneousFat: 60, muscleFullness: 72, muscleDefinition: 38,
      neckThickness: 76, trapezius: 74, deltoids: 58, shoulderWidth: 60, shoulderThickness: 70,
      ribcageSize: 58, chestWidth: 54, chestDepth: 54, pecThickness: 68, backThickness: 74, latissimus: 72,
      waistWidth: 72, waistDepth: 72, bellySize: 64, pelvisWidth: 68, hipSize: 70,
      upperArm: 80, forearmThickness: 76, wristThickness: 72,
      thighThickness: 80, thighMuscle: 76, calfThickness: 74, ankleThickness: 68,
    },
  },
  {
    id: 'stocky',
    name: '09. 壯碩型',
    description: '厚實穩重骨架與自然飽滿四肢軀幹',
    values: {
      skeletalFrame: 72, muscleMass: 70, bodyFat: 56, subcutaneousFat: 54, muscleDefinition: 40,
      neckThickness: 66, shoulderWidth: 70, chestWidth: 70, chestDepth: 68,
      waistWidth: 66, waistDepth: 64, pelvisWidth: 64, hipSize: 66,
      upperArm: 70, forearmThickness: 68, thighThickness: 70, calfThickness: 68,
    },
  },
  {
    id: 'curvyRound',
    name: '10. 圓潤型',
    description: '柔和豐潤高體脂曲線、自然柔化肌群輪廓',
    values: {
      // 稽核修正（Task I）：原值腰圍 1186mm（男）/1136mm（女）、腰臀比 0.95/0.90
      // 已達病態肥胖範圍，超出「圓潤」意圖；收斂腰腹與胸廓，保留高體脂柔潤曲線。
      skeletalFrame: 56, muscleMass: 32, bodyFat: 80, subcutaneousFat: 78, muscleDefinition: 14,
      neckThickness: 62, cheekFullness: 70, jawWidth: 58,
      chestWidth: 50, chestDepth: 52, breastSize: 68,
      waistWidth: 54, waistDepth: 56, bellySize: 54, bellyProtrusion: 48,
      pelvisWidth: 68, pelvisDepth: 68, hipSize: 72, gluteProjection: 68,
      upperArm: 66, forearmThickness: 60, thighThickness: 68, calfThickness: 66,
    },
  },
];

export const BODY_PRESET_BY_ID = new Map(BODY_PRESETS.map((b) => [b.id, b]));

// ==================== DETERMINISTIC SEEDED PRNG RANDOMIZER ====================
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type RandomizeScope = 'all' | 'bodyKeepFace' | 'faceKeepBody' | 'keepSkinHair';

const FACE_CATEGORIES = new Set<SculptCategoryId>(['headFace', 'eyes', 'nose', 'mouth', 'ears']);

/**
 * Generates deterministic seeded random shape & appearance variations while STRICTLY respecting locked parameters!
 */
export function generateRandomizedCharacter(
  currentShape: ShapeDomain,
  currentAppearance: AppearanceSettings,
  manifest: TemplateManifest,
  scope: RandomizeScope,
  seed: number,
  intensity = 0.65, // 0.2..1.0 range span around neutral
  maxStage: SculptStage = '3.2'
): { shape: ShapeDomain; appearance: AppearanceSettings } {
  const rng = mulberry32(seed);
  const locks = currentShape.locks ?? {};
  const nextSculpt: Record<string, number> = { ...(currentShape.sculpt ?? {}) };
  const nextParams = { ...currentShape.params };
  const activeDefs = getSculptParamsUpToStage(maxStage);

  for (const def of activeDefs) {
    if (locks[def.key]) continue;
    const isFace = FACE_CATEGORIES.has(def.category);
    if (scope === 'bodyKeepFace' && isFace) continue;
    if (scope === 'faceKeepBody' && !isFace) continue;

    const neutral = getSculptNeutralValue(def.key, manifest);
    const halfSpan = Math.min(neutral - def.min, def.max - neutral) * Math.max(0.15, Math.min(0.95, intensity));
    // Gaussian-like average of 2 uniforms for believable, diverse anatomical variation
    const u = (rng() + rng()) - 1.0; // [-1, 1]
    const nextVal = clampSculptValue(def.key, neutral + u * halfSpan, manifest);
    nextSculpt[def.key] = nextVal;
    if (def.syncLegacyKey) {
      nextParams[def.syncLegacyKey] = nextVal;
    }
  }

  const nextAppearance: AppearanceSettings = { ...currentAppearance };
  if (scope === 'all' || scope === 'faceKeepBody') {
    const skinPick = SKIN_TONE_PRESETS[Math.floor(rng() * SKIN_TONE_PRESETS.length)];
    if (!locks['skinHex']) {
      nextAppearance.skinPresetId = skinPick.id;
      nextAppearance.skinHex = skinPick.hex;
    }
    const hairPalette = ['#171920', '#2b1e19', '#4a3122', '#6f4b2f', '#a67b4b', '#333742', '#7a2e2e'];
    const irisPalette = ['#2e2118', '#4b3423', '#5c4c30', '#2f4e45', '#2c466b', '#4d4f59'];
    if (!locks['hairColor']) nextAppearance.hairColor = hairPalette[Math.floor(rng() * hairPalette.length)];
    if (!locks['irisColor']) nextAppearance.irisColor = irisPalette[Math.floor(rng() * irisPalette.length)];
  }

  return {
    shape: {
      ...currentShape,
      params: nextParams,
      sculpt: nextSculpt,
      randomSeed: seed,
      activePresetId: 'custom',
    },
    appearance: nextAppearance,
  };
}

// ==================== .jmodel PERMANENT CHARACTER ASSET CODEC (Phase 3.3) ====================
const ALLOWED_JMODEL_KEYS = new Set([
  'formatVersion',
  'characterId',
  'characterName',
  'templateId',
  'templateVersion',
  'rigId',
  'rigVersion',
  'locked',
  'shape',
  'appearance',
  // Legacy key: the Adult Anatomy Module was removed on 2026-12-31 (owner
  // decision). The key stays whitelisted as KNOWN-BUT-IGNORED so character
  // files saved while the module existed still import cleanly; the value is
  // dropped during sanitisation and never carried into the document.
  'adultAnatomy',
  'assetDependencies',
  'createdAt',
  'updatedAt',
  'thumbnailDataUrl',
]);

export function exportCharacterToJModel(
  characterName: string,
  shape: ShapeDomain,
  appearance: AppearanceSettings,
  manifest: TemplateManifest,
  options?: { characterId?: string; locked?: boolean; thumbnailDataUrl?: string }
): JModelDocument {
  const now = new Date().toISOString();
  return {
    formatVersion: 1,
    characterId: options?.characterId ?? `jmodel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    characterName: characterName.trim().slice(0, 80) || '未命名原創角色',
    templateId: manifest.templateId,
    templateVersion: manifest.templateVersion,
    rigId: manifest.skeleton.rigId ?? 'jg-human-rig',
    rigVersion: manifest.skeleton.rigVersion ?? '2.0.0',
    locked: Boolean(options?.locked),
    shape: JSON.parse(JSON.stringify(shape)),
    appearance: { ...appearance },
    assetDependencies: {
      baseAssetPath: manifest.assetPath,
      license: manifest.source.license,
    },
    createdAt: now,
    updatedAt: now,
    thumbnailDataUrl: options?.thumbnailDataUrl,
  };
}

export type JModelValidationResult =
  | { ok: true; data: JModelDocument }
  | { ok: false; error: string; field?: string };

export function parseAndValidateJModel(rawText: string): JModelValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      field: 'json',
      error: `角色檔 (.jmodel) JSON 語法損壞（${err instanceof Error ? err.message : String(err)}）。`,
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, field: 'root', error: '角色檔根節點必須為 JSON 物件。' };
  }
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_JMODEL_KEYS.has(key)) {
      return {
        ok: false,
        field: key,
        error: `角色檔包含不允許欄位「${key}」（已拒絕匯入以保護目前作品）。`,
      };
    }
  }
  if (obj.formatVersion !== 1) {
    return { ok: false, field: 'formatVersion', error: `不支援的 .jmodel 版本：${String(obj.formatVersion)}。` };
  }
  if (typeof obj.templateId !== 'string' || typeof obj.templateVersion !== 'string') {
    return { ok: false, field: 'templateId', error: '角色檔缺少有效的原型識別（templateId / templateVersion）。' };
  }
  const sh = obj.shape as Record<string, unknown> | undefined;
  if (!sh || typeof sh !== 'object' || typeof sh.params !== 'object' || sh.params === null) {
    return { ok: false, field: 'shape', error: '角色檔缺少有效的身材與五官參數（shape.params）。' };
  }

  // Sanitize sculpt map strictly against SCULPT_PARAM_BY_KEY whitelist
  const cleanSculpt: Record<string, number> = {};
  if (sh.sculpt && typeof sh.sculpt === 'object' && !Array.isArray(sh.sculpt)) {
    for (const [k, v] of Object.entries(sh.sculpt as Record<string, unknown>)) {
      if (!SCULPT_PARAM_BY_KEY.has(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        cleanSculpt[k] = clampSculptValue(k, v);
      }
    }
  }
  const cleanLocks: Record<string, boolean> = {};
  if (sh.locks && typeof sh.locks === 'object' && !Array.isArray(sh.locks)) {
    for (const [k, v] of Object.entries(sh.locks as Record<string, unknown>)) {
      if (typeof v === 'boolean') cleanLocks[k] = v;
    }
  }

  const pObj = sh.params as Record<string, unknown>;
  const safeNum = (v: unknown, fb = 50) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fb);
  const appRaw = (obj.appearance ?? {}) as Record<string, unknown>;
  const defApp = createDefaultAppearance();
  // Brow-shape fallback for legacy models without the shape keys: the shape
  // preset of the model's own brow style (styles are shape starting points).
  const browStyleFb: EyebrowStyleId =
    typeof appRaw.eyebrowStyleId === 'string' && ['natural', 'thick', 'thin', 'sword'].includes(appRaw.eyebrowStyleId)
      ? (appRaw.eyebrowStyleId as EyebrowStyleId)
      : defApp.eyebrowStyleId ?? 'natural';
  const browShapeFb = BROW_STYLE_SHAPES[browStyleFb];
  const safeHex = (v: unknown, fb: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fb);
  const now = new Date().toISOString();
  // NOTE: a legacy `adultAnatomy` field (removed module) is tolerated by the
  // key whitelist above and intentionally NOT copied into the document.

  return {
    ok: true,
    data: {
      formatVersion: 1,
      characterId: typeof obj.characterId === 'string' && obj.characterId.trim() ? obj.characterId.trim().slice(0, 64) : `jmodel-${Date.now().toString(36)}`,
      characterName: typeof obj.characterName === 'string' && obj.characterName.trim() ? obj.characterName.trim().slice(0, 80) : '匯入角色',
      templateId: obj.templateId,
      templateVersion: obj.templateVersion,
      rigId: typeof obj.rigId === 'string' ? obj.rigId : 'jg-human-rig',
      rigVersion: typeof obj.rigVersion === 'string' ? obj.rigVersion : '2.0.0',
      locked: Boolean(obj.locked),
      shape: {
        version: 1,
        params: {
          shoulderWidth: safeNum(pObj.shoulderWidth),
          upperArm: safeNum(pObj.upperArm),
          eyeSpacing: safeNum(pObj.eyeSpacing),
          noseProjection: safeNum(pObj.noseProjection),
        },
        sculpt: cleanSculpt,
        locks: cleanLocks,
        symmetryEnabled: typeof sh.symmetryEnabled === 'boolean' ? sh.symmetryEnabled : true,
        randomSeed: typeof sh.randomSeed === 'number' && Number.isFinite(sh.randomSeed) ? sh.randomSeed : undefined,
        activePresetId: typeof sh.activePresetId === 'string' ? sh.activePresetId.slice(0, 40) : undefined,
      },
      appearance: {
        skinPresetId: typeof appRaw.skinPresetId === 'string' ? appRaw.skinPresetId.slice(0, 40) : defApp.skinPresetId,
        skinHex: safeHex(appRaw.skinHex, defApp.skinHex),
        skinHueShift: typeof appRaw.skinHueShift === 'number' && Number.isFinite(appRaw.skinHueShift) ? Math.max(-30, Math.min(30, appRaw.skinHueShift)) : 0,
        skinSaturation: typeof appRaw.skinSaturation === 'number' && Number.isFinite(appRaw.skinSaturation) ? Math.max(-40, Math.min(40, appRaw.skinSaturation)) : 0,
        skinLightness: typeof appRaw.skinLightness === 'number' && Number.isFinite(appRaw.skinLightness) ? Math.max(-30, Math.min(30, appRaw.skinLightness)) : 0,
        skinRoughness: safeNum(appRaw.skinRoughness, defApp.skinRoughness),
        skinGloss: safeNum(appRaw.skinGloss, defApp.skinGloss),
        skinDetail: safeNum(appRaw.skinDetail, defApp.skinDetail ?? 45),
        skinColorVariation: safeNum(appRaw.skinColorVariation, defApp.skinColorVariation ?? 60),
        hairStyleId:
          typeof appRaw.hairStyleId === 'string' &&
          ['short-crisp', 'short-natural', 'side-part', 'textured-fluffy', 'medium-layered', 'long-flowing', 'ren-layered', 'ren-clump', 'urban-crisp', 'deep-side-part', 'tousled-volume', 'curtain-medium', 'shoulder-bob', 'long-straight', 'long-wave'].includes(appRaw.hairStyleId)
            ? (appRaw.hairStyleId as HairStyleId)
            : defApp.hairStyleId,
        hairColor: safeHex(appRaw.hairColor, defApp.hairColor),
        hairFringeLength: safeNum(appRaw.hairFringeLength, defApp.hairFringeLength ?? 50),
        hairSideLength: safeNum(appRaw.hairSideLength, defApp.hairSideLength ?? 50),
        hairBackLength: safeNum(appRaw.hairBackLength, defApp.hairBackLength ?? 50),
        hairVolume: safeNum(appRaw.hairVolume, defApp.hairVolume ?? 50),
        eyebrowStyleId:
          typeof appRaw.eyebrowStyleId === 'string' && ['natural', 'thick', 'thin', 'sword'].includes(appRaw.eyebrowStyleId)
            ? (appRaw.eyebrowStyleId as EyebrowStyleId)
            : defApp.eyebrowStyleId,
        eyebrowColor: safeHex(appRaw.eyebrowColor, defApp.eyebrowColor),
        eyebrowDensity: safeNum(appRaw.eyebrowDensity, defApp.eyebrowDensity ?? 85),
        browArch: safeNum(appRaw.browArch, browShapeFb.arch),
        browTailRise: safeNum(appRaw.browTailRise, browShapeFb.tail),
        browStraighten: safeNum(appRaw.browStraighten, browShapeFb.straighten),
        browLength: safeNum(appRaw.browLength, browShapeFb.length),
        facialHairStyleId:
          typeof appRaw.facialHairStyleId === 'string' && ['none', 'stubble', 'mustache', 'goatee', 'fullBeard'].includes(appRaw.facialHairStyleId)
            ? (appRaw.facialHairStyleId as FacialHairStyleId)
            : 'none',
        facialHairColor: safeHex(appRaw.facialHairColor, defApp.facialHairColor ?? '#221c18'),
        facialHairDensity: safeNum(appRaw.facialHairDensity, defApp.facialHairDensity ?? 72),
        facialHairLength: safeNum(appRaw.facialHairLength, defApp.facialHairLength ?? 50),
        bodyHair: (() => {
          const bh = (appRaw.bodyHair ?? {}) as Record<string, unknown>;
          return {
            chest: safeNum(bh.chest, 0),
            abdomen: safeNum(bh.abdomen, 0),
            arms: safeNum(bh.arms, 0),
            legs: safeNum(bh.legs, 0),
          };
        })(),
        irisColor: safeHex(appRaw.irisColor, defApp.irisColor),
        garmentMode:
          appRaw.garmentMode === 'fittedTank' ||
          appRaw.garmentMode === 'baseSport' ||
          appRaw.garmentMode === 'none'
            ? appRaw.garmentMode
            : 'athleticTee',
      },
      assetDependencies: {
        baseAssetPath:
          typeof (obj.assetDependencies as Record<string, unknown> | undefined)?.baseAssetPath === 'string'
            ? String((obj.assetDependencies as Record<string, unknown>).baseAssetPath)
            : `./assets/${obj.templateId}.glb`,
        license: 'CC0-1.0',
      },
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
      thumbnailDataUrl:
        typeof obj.thumbnailDataUrl === 'string' && obj.thumbnailDataUrl.startsWith('data:image/')
          ? obj.thumbnailDataUrl
          : undefined,
    },
  };
}
