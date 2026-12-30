import type {
  AnatomicalPartId,
  AppearanceSettings,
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
 * Complete Phase 3 Declarative Parametric Sculpting Catalog (108 real geometric parameters).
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

  // Chest (9 — including L/R independent breast/chest fine bias)
  p('ribcageSize', '胸廓大小', 'chest', '3.1', ['torso', 'chest']),
  p('breastSize', '胸部大小', 'chest', '3.1', ['torso', 'chest']),
  p('breastShape', '胸部形狀', 'chest', '3.1', ['chest']),
  p('breastHeight', '胸部高度', 'chest', '3.1', ['chest']),
  p('breastSpacing', '胸部間距', 'chest', '3.1', ['chest']),
  p('pecThickness', '胸肌厚度', 'chest', '3.1', ['torso', 'chest']),
  p('pecWidth', '胸肌寬度', 'chest', '3.1', ['chest']),
  p('chestLeftBias', '左胸獨立微調', 'chest', '3.1', ['chest']),
  p('chestRightBias', '右胸獨立微調', 'chest', '3.1', ['chest']),

  // Back (4)
  p('backThickness', '背部厚度', 'back', '3.1', ['torso', 'back']),
  p('latissimus', '背闊肌（倒三角）', 'back', '3.1', ['torso', 'back']),
  p('scapulaContour', '肩胛區域輪廓', 'back', '3.1', ['back']),
  p('backCurvature', '上背與下背輪廓', 'back', '3.1', ['back']),

  // Abdomen (5)
  p('bellySize', '腹部大小', 'abdomen', '3.1', ['torso', 'abdomen']),
  p('bellyProtrusion', '腹部隆起', 'abdomen', '3.1', ['abdomen']),
  p('absDefinition', '腹肌明顯程度', 'abdomen', '3.1', ['abdomen']),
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

  // ==================== STAGE 3.2: STATIC FACIAL SCULPTING (43) ====================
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

  // Nose (8)
  p('noseSize', '鼻子大小', 'nose', '3.2', ['head', 'nose']),
  p('noseHeightPos', '鼻子上下位置', 'nose', '3.2', ['head', 'nose']),
  p('noseBridgeHeight', '鼻梁高度', 'nose', '3.2', ['head', 'nose']),
  p('noseBridgeWidth', '鼻梁寬度', 'nose', '3.2', ['head', 'nose']),
  p('noseWingSize', '鼻翼大小', 'nose', '3.2', ['head', 'nose']),
  p('noseWingWidth', '鼻翼寬度', 'nose', '3.2', ['head', 'nose']),
  p('noseTipAngle', '鼻尖角度（挺翹／下垂）', 'nose', '3.2', ['head', 'nose']),
  p('noseProjection', '鼻尖突出程度', 'nose', '3.2', ['head', 'nose'], { syncLegacyKey: 'noseProjection' }),

  // Mouth (7)
  p('mouthSize', '嘴巴大小', 'mouth', '3.2', ['head', 'mouth']),
  p('mouthHeightPos', '嘴巴上下位置', 'mouth', '3.2', ['head', 'mouth']),
  p('lipThickness', '嘴唇整體厚度', 'mouth', '3.2', ['head', 'mouth']),
  p('upperLipThickness', '上唇厚度', 'mouth', '3.2', ['head', 'mouth']),
  p('lowerLipThickness', '下唇厚度', 'mouth', '3.2', ['head', 'mouth']),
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
  return {
    skinPresetId: gender === 'female' ? 'fair-warm' : 'natural-east',
    skinHex: gender === 'female' ? '#e7c3ad' : '#d8b49c',
    skinHueShift: 0,
    skinSaturation: 0,
    skinLightness: 0,
    skinRoughness: 68,
    skinGloss: 22,
    hairColor: gender === 'female' ? '#251d1a' : '#171920',
    eyebrowColor: '#221c18',
    irisColor: gender === 'female' ? '#4a3525' : '#3a2b20',
    garmentMode: 'athleticTee',
  };
}

export interface SkinTonePreset {
  id: string;
  name: string;
  hex: string;
}

export const SKIN_TONE_PRESETS: readonly SkinTonePreset[] = [
  { id: 'porcelain', name: '白皙瓷肌', hex: '#f2d8c8' },
  { id: 'fair-warm', name: '自然偏白', hex: '#e7c3ad' },
  { id: 'natural-east', name: '自然暖膚', hex: '#d8b49c' },
  { id: 'wheat', name: '健康小麥', hex: '#c89b79' },
  { id: 'olive', name: '橄欖暖調', hex: '#bd9674' },
  { id: 'tan', name: '陽光古銅', hex: '#a97a58' },
  { id: 'deep-amber', name: '深琥珀肌', hex: '#865a3e' },
  { id: 'espresso', name: '深邃棕黑', hex: '#5f3d2b' },
];

// ==================== 10 REAL PARAMETRIC BODY PRESETS (Phase 3.3) ====================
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
    description: '骨架修長纖細、低肌肉低體脂',
    values: {
      skeletalFrame: 32, muscleMass: 30, bodyFat: 20, subcutaneousFat: 22,
      shoulderWidth: 38, chestWidth: 36, chestDepth: 36, waistWidth: 34, waistDepth: 34,
      pelvisWidth: 40, hipSize: 36, upperArm: 30, forearmThickness: 34,
      thighThickness: 34, calfThickness: 36, neckThickness: 38,
    },
  },
  {
    id: 'lean',
    name: '03. 精實型',
    description: '低體脂、線條俐落精幹',
    values: {
      skeletalFrame: 48, muscleMass: 64, bodyFat: 18, subcutaneousFat: 20, muscleDefinition: 78,
      shoulderWidth: 58, chestWidth: 56, waistWidth: 40, waistCurve: 64, absDefinition: 78,
      upperArm: 58, biceps: 66, triceps: 64, deltoids: 64, thighMuscle: 66, calfMuscle: 66,
    },
  },
  {
    id: 'athletic',
    name: '04. 運動型',
    description: '自然倒三角、四肢肌力平衡發達',
    values: {
      skeletalFrame: 56, muscleMass: 72, bodyFat: 26, muscleFullness: 68, muscleDefinition: 72,
      shoulderWidth: 66, deltoids: 70, trapezius: 64, pecThickness: 68, latissimus: 72,
      waistWidth: 44, absDefinition: 70, upperArm: 68, biceps: 72, forearmThickness: 64,
      thighThickness: 64, thighMuscle: 74, calfMuscle: 70, gluteProjection: 62,
    },
  },
  {
    id: 'gymnast',
    name: '05. 體操選手型',
    description: '緊湊爆發力上肢與核心、高肌肉分離度',
    values: {
      headBodyRatio: 44, torsoLength: 46, legLength: 46, thighLength: 44, calfLength: 46,
      skeletalFrame: 54, muscleMass: 78, bodyFat: 16, muscleFullness: 74, muscleDefinition: 88,
      shoulderWidth: 70, deltoids: 80, trapezius: 72, pecThickness: 72, latissimus: 76,
      waistWidth: 42, absDefinition: 86, upperArm: 74, biceps: 80, triceps: 78, forearmThickness: 74,
      thighMuscle: 72, calfMuscle: 72,
    },
  },
  {
    id: 'swimmer',
    name: '06. 游泳選手型',
    description: '寬肩長臂修長流線、背闊肌發達、腰臀緊收',
    values: {
      headBodyRatio: 64, armLength: 66, upperArmLength: 62, forearmLength: 62, handSize: 62, footSize: 64,
      skeletalFrame: 60, muscleMass: 68, bodyFat: 22, muscleDefinition: 74,
      shoulderWidth: 78, chestWidth: 72, latissimus: 82, backThickness: 64,
      waistWidth: 40, pelvisWidth: 42, hipSize: 44, absDefinition: 72, upperArm: 62, thighMuscle: 64,
    },
  },
  {
    id: 'bodybuilder',
    name: '07. 健美型',
    description: '高肌肉量＋極低體脂、極致倒三角與飽和肌群',
    values: {
      skeletalFrame: 66, muscleMass: 94, bodyFat: 12, subcutaneousFat: 12, muscleFullness: 92, muscleDefinition: 95,
      neckThickness: 72, trapezius: 86, deltoids: 92, shoulderWidth: 84, shoulderThickness: 80,
      chestWidth: 80, chestDepth: 78, pecThickness: 90, pecWidth: 84, latissimus: 92, backThickness: 80,
      waistWidth: 42, waistCurve: 74, absDefinition: 94, obliques: 82,
      upperArm: 90, biceps: 94, triceps: 92, forearmThickness: 80,
      thighThickness: 84, thighMuscle: 92, calfThickness: 78, calfMuscle: 88, gluteProjection: 72,
    },
  },
  {
    id: 'powerlifter',
    name: '08. 重量級力量型',
    description: '粗壯骨架＋高肌肉量＋中偏高體脂、厚實胸腹背腿',
    values: {
      skeletalFrame: 86, muscleMass: 88, bodyFat: 64, subcutaneousFat: 62, muscleFullness: 84, muscleDefinition: 42,
      neckThickness: 82, trapezius: 88, deltoids: 80, shoulderWidth: 84, shoulderThickness: 84,
      ribcageSize: 82, chestWidth: 84, chestDepth: 84, pecThickness: 82, backThickness: 86, latissimus: 80,
      waistWidth: 76, waistDepth: 76, bellySize: 70, pelvisWidth: 74, hipSize: 76,
      upperArm: 86, forearmThickness: 84, wristThickness: 78,
      thighThickness: 88, thighMuscle: 82, calfThickness: 82, ankleThickness: 74,
    },
  },
  {
    id: 'stocky',
    name: '09. 壯碩型',
    description: '厚實穩重骨架與飽滿四肢軀幹',
    values: {
      skeletalFrame: 76, muscleMass: 72, bodyFat: 56, subcutaneousFat: 54,
      neckThickness: 70, shoulderWidth: 74, chestWidth: 74, chestDepth: 72,
      waistWidth: 68, waistDepth: 66, pelvisWidth: 68, hipSize: 68,
      upperArm: 74, forearmThickness: 72, thighThickness: 74, calfThickness: 72,
    },
  },
  {
    id: 'curvyRound',
    name: '10. 圓潤型',
    description: '低中肌肉、較高體脂與柔和豐潤曲線',
    values: {
      skeletalFrame: 58, muscleMass: 34, bodyFat: 84, subcutaneousFat: 86, muscleDefinition: 16,
      neckThickness: 66, cheekFullness: 76, jawWidth: 64,
      chestWidth: 70, chestDepth: 74, breastSize: 72,
      waistWidth: 80, waistDepth: 82, bellySize: 84, bellyProtrusion: 80,
      pelvisWidth: 76, pelvisDepth: 76, hipSize: 82, gluteProjection: 74,
      upperArm: 72, forearmThickness: 64, thighThickness: 80, calfThickness: 72,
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
  const safeHex = (v: unknown, fb: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fb);
  const now = new Date().toISOString();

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
        hairColor: safeHex(appRaw.hairColor, defApp.hairColor),
        eyebrowColor: safeHex(appRaw.eyebrowColor, defApp.eyebrowColor),
        irisColor: safeHex(appRaw.irisColor, defApp.irisColor),
        garmentMode:
          appRaw.garmentMode === 'fittedTank' || appRaw.garmentMode === 'baseSport'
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
