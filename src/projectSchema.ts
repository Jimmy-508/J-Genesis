import { ALLOWED_BONE_NAMES, getDefaultIkChains, STANDARD_RIG_ID, STANDARD_RIG_VERSION } from './rigSchema';
import { EXPRESSION_AU_KEY_SET, EXPRESSION_PRESET_BY_ID } from './expressionPresets';
import { BROW_STYLE_SHAPES } from './toonBrows';
import {
  clampSculptValue,
  createDefaultAppearance,
  SCULPT_PARAM_BY_KEY,
} from './sculptSchema';
import type {
  AppearanceSettings,
  BackgroundMode,
  CelStepMode,
  EditableModelSnapshot,
  EyebrowStyleId,
  FacialHairStyleId,
  GarmentDisplayMode,
  HairStyleId,
  IkChainId,
  LegacyProjectV1,
  LightingPresetId,
  PoseKey,
  RenderStyle,
  ShapeKey,
  StudioProjectDocument,
  TemplateManifest,
} from './types';

export const LEGACY_SCHEMA_VERSION = 1 as const;
export const STUDIO_SCHEMA_VERSION = 2 as const;
export const SUPPORTED_SCHEMA_VERSION = 1 as const;

export const LEGACY_TOP_LEVEL_KEYS = [
  'schemaVersion',
  'templateId',
  'templateVersion',
  'shape',
  'pose',
  'style',
] as const;

export const STUDIO_TOP_LEVEL_KEYS = [
  'schemaVersion',
  'projectId',
  'projectName',
  'templateId',
  'templateVersion',
  'createdAt',
  'updatedAt',
  'shape',
  'pose',
  'expression',
  'gaze',
  'outfit',
  'material',
  'rendering',
  'motion',
  'camera',
  // Legacy key: the Adult Anatomy Module was removed on 2026-12-31 (owner
  // decision). The key stays whitelisted as KNOWN-BUT-IGNORED so project
  // files saved while the module existed still load; the value is dropped
  // during sanitisation and never carried into the document.
  'adultAnatomy',
] as const;

export const SHAPE_KEYS: readonly ShapeKey[] = [
  'shoulderWidth',
  'upperArm',
  'eyeSpacing',
  'noseProjection',
];

export const POSE_KEYS: readonly PoseKey[] = ['rightIndexPipDeg', 'rightElbowDeg'];

export const VALID_STYLES: readonly RenderStyle[] = ['toon3', 'clay'];
export const VALID_QUALITY_PRESETS = ['auto', 'low', 'medium', 'high'] as const;
export const VALID_PROJECTIONS = ['perspective', 'orthographic'] as const;

export const DEFAULT_LIMITS: Record<
  ShapeKey | PoseKey,
  { min: number; neutral: number; max: number }
> = {
  shoulderWidth: { min: 0, neutral: 50, max: 100 },
  upperArm: { min: 0, neutral: 50, max: 100 },
  eyeSpacing: { min: 0, neutral: 50, max: 100 },
  noseProjection: { min: 0, neutral: 50, max: 100 },
  rightIndexPipDeg: { min: 0, neutral: 0, max: 75 },
  rightElbowDeg: { min: 0, neutral: 0, max: 100 },
};

export interface AllowedTemplateRef {
  templateId: string;
  templateVersion: string;
}

export interface ValidationFailure {
  ok: false;
  error: string;
  field?: string;
}

export interface StudioValidationSuccess {
  ok: true;
  migratedFromV1: boolean;
  data: StudioProjectDocument;
}

export type StudioValidationResult = StudioValidationSuccess | ValidationFailure;

export interface LegacyValidationSuccess {
  ok: true;
  data: LegacyProjectV1;
}

export type ValidationResult = LegacyValidationSuccess | ValidationFailure;

export function generateProjectId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `jg-${Date.now().toString(36)}-${rand}`;
}

export function createNeutralProject(
  templateId = 'jg-adult-male',
  templateVersion = '0.1.0'
): LegacyProjectV1 {
  return {
    schemaVersion: LEGACY_SCHEMA_VERSION,
    templateId,
    templateVersion,
    shape: {
      shoulderWidth: 50,
      upperArm: 50,
      eyeSpacing: 50,
      noseProjection: 50,
    },
    pose: {
      rightIndexPipDeg: 0,
      rightElbowDeg: 0,
    },
    style: 'toon3',
  };
}

export function createStudioProject(
  templateId = 'jg-adult-male',
  templateVersion = '0.1.0',
  projectName = '未命名人物專案'
): StudioProjectDocument {
  const now = new Date().toISOString();
  const isMale = templateId === 'jg-adult-male' || templateId === 'jg-custom-human';
  const isFemale = templateId === 'jg-adult-female';
  const genderPreset: TemplateManifest['genderPreset'] = isFemale ? 'female' : isMale ? 'male' : 'neutral';
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    projectId: generateProjectId(),
    projectName,
    templateId,
    templateVersion,
    createdAt: now,
    updatedAt: now,
    shape: {
      version: 1,
      params: {
        shoulderWidth: 50,
        upperArm: 50,
        eyeSpacing: 50,
        noseProjection: 50,
      },
      sculpt: {},
      locks: {},
      symmetryEnabled: true,
      randomSeed: 1042,
      activePresetId: 'standard',
    },
    pose: {
      version: 1,
      mode: 'realistic',
      rigId: STANDARD_RIG_ID,
      rigVersion: STANDARD_RIG_VERSION,
      joints: {
        rightIndexPipDeg: 0,
        rightElbowDeg: 0,
      },
      boneRotations: {},
      rootPosition: [0, 0, 0],
      rootRotation: [0, 0, 0],
      pelvisOffset: [0, 0, 0],
      jointLocks: {},
      symmetryEnabled: false,
      ikChains: getDefaultIkChains(),
    },
    expression: {
      version: 1,
      preset: 'neutral',
      symmetryLocked: true,
      weights: {},
    },
    gaze: {
      version: 1,
      mode: 'neutral',
      yawDeg: 0,
      pitchDeg: 0,
    },
    outfit: {
      version: 1,
      slots: {
        top: isFemale ? 'athletic-tee-female' : isMale ? 'athletic-tee-navy' : 'demo-tee-slate',
        bottom: isFemale ? 'athletic-shorts-female' : isMale ? 'athletic-shorts-charcoal' : 'demo-shorts-slate',
        hair: isFemale ? 'female-layered-bob-01' : isMale ? 'male-short-layered-01' : 'demo-hair-cap',
        accessories: [],
      },
    },
    material: {
      version: 1,
      overrides: {},
      appearance: createDefaultAppearance(genderPreset),
    },
    rendering: {
      version: 1,
      style: 'toon3',
      wireframe: false,
      outlineEnabled: true,
      outlineThickness: 1.4,
      interiorLines: true,
      creaseThreshold: 0.16,
      showGrid: true,
      showShadow: true,
      showAxes: false,
      backgroundColor: '#1b1f28',
      backgroundMode: 'darkGraphite',
      celSteps: 3,
      lightingPreset: 'studio',
      faceShadowSoftness: 56,
      qualityPreset: 'auto',
    },
    motion: {
      version: 1,
      clipId: null,
      fps: 30,
      keyframes: [],
    },
    camera: {
      version: 1,
      projection: 'perspective',
      preset: 'front',
      position: [0, 0.93, 3.45],
      target: [0, 0.88, 0.04],
    },
  };
}

export function cloneStudioProject(doc: StudioProjectDocument): StudioProjectDocument {
  return JSON.parse(JSON.stringify(doc)) as StudioProjectDocument;
}

export function cloneProject(project: LegacyProjectV1): LegacyProjectV1 {
  return {
    schemaVersion: project.schemaVersion,
    templateId: project.templateId,
    templateVersion: project.templateVersion,
    shape: { ...project.shape },
    pose: { ...project.pose },
    style: project.style,
  };
}

export function extractEditableSnapshot(doc: StudioProjectDocument): EditableModelSnapshot {
  return JSON.parse(
    JSON.stringify({
      templateId: doc.templateId,
      templateVersion: doc.templateVersion,
      shape: doc.shape,
      pose: doc.pose,
      expression: doc.expression,
      gaze: doc.gaze,
      outfit: doc.outfit,
      material: doc.material,
      rendering: doc.rendering,
      motion: doc.motion,
    })
  ) as EditableModelSnapshot;
}

export function applyEditableSnapshot(
  doc: StudioProjectDocument,
  snap: EditableModelSnapshot
): StudioProjectDocument {
  const next = cloneStudioProject(doc);
  next.templateId = snap.templateId;
  next.templateVersion = snap.templateVersion;
  next.shape = JSON.parse(JSON.stringify(snap.shape));
  next.pose = JSON.parse(JSON.stringify(snap.pose));
  next.expression = JSON.parse(JSON.stringify(snap.expression));
  next.gaze = JSON.parse(JSON.stringify(snap.gaze));
  next.outfit = JSON.parse(JSON.stringify(snap.outfit));
  next.material = JSON.parse(JSON.stringify(snap.material));
  next.rendering = JSON.parse(JSON.stringify(snap.rendering));
  next.motion = JSON.parse(JSON.stringify(snap.motion));
  next.updatedAt = new Date().toISOString();
  return next;
}

export function migrateV1ToStudioProject(
  v1: LegacyProjectV1,
  projectName = '匯入的舊版專案'
): StudioProjectDocument {
  const doc = createStudioProject(v1.templateId, v1.templateVersion, projectName);
  doc.shape.params = { ...v1.shape };
  doc.pose.joints = { ...v1.pose };
  doc.rendering.style = v1.style;
  return doc;
}

export function toLegacyV1(doc: StudioProjectDocument): LegacyProjectV1 {
  return {
    schemaVersion: 1,
    templateId: doc.templateId,
    templateVersion: doc.templateVersion,
    shape: { ...doc.shape.params },
    pose: { ...doc.pose.joints },
    style: doc.rendering.style,
  };
}

export function clampControlValue(
  key: ShapeKey | PoseKey,
  value: number,
  manifest?: TemplateManifest
): number {
  const limits = manifest
    ? key in manifest.shapeControls
      ? manifest.shapeControls[key as ShapeKey]
      : manifest.poseControls[key as PoseKey]
    : DEFAULT_LIMITS[key];
  if (!Number.isFinite(value)) return limits.neutral;
  return Math.max(limits.min, Math.min(limits.max, value));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateTemplateIdentity(
  input: Record<string, unknown>,
  expectedTemplateId: string,
  expectedTemplateVersion: string,
  allowedTemplates?: readonly AllowedTemplateRef[]
): ValidationFailure | { ok: true; templateId: string; templateVersion: string } {
  const allowedList: readonly AllowedTemplateRef[] =
    allowedTemplates && allowedTemplates.length > 0
      ? allowedTemplates
      : [{ templateId: expectedTemplateId, templateVersion: expectedTemplateVersion }];

  if (typeof input.templateId !== 'string') {
    return {
      ok: false,
      field: 'templateId',
      error: `模板識別型別錯誤 templateId=${String(input.templateId)}。已保留原作品。`,
    };
  }
  const matchingIdEntries = allowedList.filter((t) => t.templateId === input.templateId);
  if (matchingIdEntries.length === 0) {
    return {
      ok: false,
      field: 'templateId',
      error: `不支援的模板識別 templateId=${input.templateId}（目前支援：${allowedList.map((t) => t.templateId).join(', ')}）。已保留原作品。`,
    };
  }
  if (
    typeof input.templateVersion !== 'string' ||
    !matchingIdEntries.some((t) => t.templateVersion === input.templateVersion)
  ) {
    return {
      ok: false,
      field: 'templateVersion',
      error: `原型版本不符 templateVersion=${String(input.templateVersion)}（模板 ${input.templateId} 預期 ${matchingIdEntries.map((t) => t.templateVersion).join(' / ')}）。已保留原作品。`,
    };
  }
  return { ok: true, templateId: input.templateId, templateVersion: input.templateVersion };
}

function validateShapeParams(
  rawObj: unknown,
  fieldPrefix: string,
  manifest?: TemplateManifest
): ValidationFailure | { ok: true; params: Record<ShapeKey, number> } {
  if (!isPlainObject(rawObj)) {
    return { ok: false, field: fieldPrefix, error: `缺少有效的 ${fieldPrefix} 物件。已保留原作品。` };
  }
  const allowed = new Set<string>(SHAPE_KEYS);
  for (const key of Object.keys(rawObj)) {
    if (!allowed.has(key)) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `${fieldPrefix}.${key} 不在允許的形態參數白名單內。已保留原作品。`,
      };
    }
  }
  const out = {} as Record<ShapeKey, number>;
  for (const key of SHAPE_KEYS) {
    const raw = rawObj[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `欄位 ${fieldPrefix}.${key} 必須為有限數值（收到 ${String(raw)}）。已保留原作品。`,
      };
    }
    const lim = manifest ? manifest.shapeControls[key] : DEFAULT_LIMITS[key];
    if (raw < lim.min || raw > lim.max) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `欄位 ${fieldPrefix}.${key}=${raw} 超出允許範圍 [${lim.min}, ${lim.max}]。已保留原作品。`,
      };
    }
    out[key] = raw;
  }
  return { ok: true, params: out };
}

function validatePoseParams(
  rawObj: unknown,
  fieldPrefix: string,
  manifest?: TemplateManifest
): ValidationFailure | { ok: true; joints: Record<PoseKey, number> } {
  if (!isPlainObject(rawObj)) {
    return { ok: false, field: fieldPrefix, error: `缺少有效的 ${fieldPrefix} 物件。已保留原作品。` };
  }
  const allowed = new Set<string>(POSE_KEYS);
  for (const key of Object.keys(rawObj)) {
    if (!allowed.has(key)) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `${fieldPrefix}.${key} 不在允許的骨架參數白名單內。已保留原作品。`,
      };
    }
  }
  const out = {} as Record<PoseKey, number>;
  for (const key of POSE_KEYS) {
    const raw = rawObj[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `欄位 ${fieldPrefix}.${key} 必須為有限數值（收到 ${String(raw)}）。已保留原作品。`,
      };
    }
    const lim = manifest ? manifest.poseControls[key] : DEFAULT_LIMITS[key];
    if (raw < lim.min || raw > lim.max) {
      return {
        ok: false,
        field: `${fieldPrefix}.${key}`,
        error: `欄位 ${fieldPrefix}.${key}=${raw} 超出允許範圍 [${lim.min}, ${lim.max}]。已保留原作品。`,
      };
    }
    out[key] = raw;
  }
  return { ok: true, joints: out };
}

/**
 * Validates either v2 (StudioProjectDocument with 9 independent domains)
 * or legacy v1 (Phase 0 / 0.1 project JSON, seamlessly migrated to v2).
 * Enforces strict field whitelists and prohibits remote resource URLs.
 */
export function parseAndValidateStudioProjectJson(
  rawText: string,
  expectedTemplateId: string,
  expectedTemplateVersion: string,
  manifest?: TemplateManifest,
  allowedTemplates?: readonly AllowedTemplateRef[]
): StudioValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      field: 'json',
      error: `JSON 語法損壞，無法解析（${detail}）。已保留原作品。`,
    };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, field: 'root', error: '專案檔根節點必須為 JSON 物件。已保留原作品。' };
  }

  if (parsed.schemaVersion === LEGACY_SCHEMA_VERSION) {
    const v1 = validateProjectObject(
      parsed,
      expectedTemplateId,
      expectedTemplateVersion,
      manifest,
      allowedTemplates
    );
    if (!v1.ok) return v1;
    return {
      ok: true,
      migratedFromV1: true,
      data: migrateV1ToStudioProject(v1.data),
    };
  }

  // A .jmodel character recipe dropped onto the project importer carries
  // formatVersion + shape/appearance but no schemaVersion. Recognise it and point
  // the user at the recipe import entries instead of the generic version error.
  if (
    parsed.schemaVersion === undefined &&
    typeof parsed.formatVersion === 'number' &&
    (isPlainObject(parsed.shape) || isPlainObject(parsed.appearance))
  ) {
    return {
      ok: false,
      field: 'schemaVersion',
      error: '這是 .jmodel 角色配方檔，不是專案檔。請改到右側面板『參數表 → 匯入角色參數 JSON』或『角色庫 → 匯入 .jmodel』匯入。',
    };
  }

  if (parsed.schemaVersion !== STUDIO_SCHEMA_VERSION) {
    return {
      ok: false,
      field: 'schemaVersion',
      error: `不支援的專案格式版本 schemaVersion=${String(parsed.schemaVersion)}（支援版本 1 或 2）。已保留原作品。`,
    };
  }

  const allowedTop = new Set<string>(STUDIO_TOP_LEVEL_KEYS);
  for (const key of Object.keys(parsed)) {
    if (!allowedTop.has(key)) {
      return {
        ok: false,
        field: key,
        error: `欄位「${key}」不在允許白名單內（禁止未宣告或遠端資源欄位）。已保留原作品。`,
      };
    }
  }

  const tpl = validateTemplateIdentity(
    parsed,
    expectedTemplateId,
    expectedTemplateVersion,
    allowedTemplates
  );
  if (!tpl.ok) return tpl;

  if (!isPlainObject(parsed.shape) || parsed.shape.version !== 1) {
    return { ok: false, field: 'shape', error: 'shape 領域格式或版本無效。已保留原作品。' };
  }
  const shapeRes = validateShapeParams(parsed.shape.params, 'shape.params', manifest);
  if (!shapeRes.ok) return shapeRes;

  if (!isPlainObject(parsed.pose) || parsed.pose.version !== 1) {
    return { ok: false, field: 'pose', error: 'pose 領域格式或版本無效。已保留原作品。' };
  }
  const poseRes = validatePoseParams(parsed.pose.joints, 'pose.joints', manifest);
  if (!poseRes.ok) return poseRes;

  if (!isPlainObject(parsed.rendering) || parsed.rendering.version !== 1) {
    return { ok: false, field: 'rendering', error: 'rendering 領域格式或版本無效。已保留原作品。' };
  }
  const styleRaw = parsed.rendering.style;
  if (typeof styleRaw !== 'string' || !VALID_STYLES.includes(styleRaw as RenderStyle)) {
    return {
      ok: false,
      field: 'rendering.style',
      error: `不支援的渲染樣式 rendering.style=${String(styleRaw)}（僅允許 toon3 或 clay）。已保留原作品。`,
    };
  }

  const base = createStudioProject(
    tpl.templateId,
    tpl.templateVersion,
    typeof parsed.projectName === 'string' && parsed.projectName.trim()
      ? parsed.projectName.trim().slice(0, 80)
      : '已匯入專案'
  );
  if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
    base.projectId = parsed.projectId.trim().slice(0, 64);
  }
  if (typeof parsed.createdAt === 'string') base.createdAt = parsed.createdAt;
  if (typeof parsed.updatedAt === 'string') base.updatedAt = parsed.updatedAt;

  base.shape.params = shapeRes.params;
  if (isPlainObject(parsed.shape.sculpt)) {
    const cleanSculpt: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed.shape.sculpt)) {
      if (!SCULPT_PARAM_BY_KEY.has(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        cleanSculpt[k] = clampSculptValue(k, v, manifest);
      }
    }
    base.shape.sculpt = cleanSculpt;
  }
  if (isPlainObject(parsed.shape.locks)) {
    const cleanLocks: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed.shape.locks)) {
      if (SCULPT_PARAM_BY_KEY.has(k) && typeof v === 'boolean') cleanLocks[k] = v;
    }
    base.shape.locks = cleanLocks;
  }
  if (typeof parsed.shape.symmetryEnabled === 'boolean') {
    base.shape.symmetryEnabled = parsed.shape.symmetryEnabled;
  }
  if (typeof parsed.shape.randomSeed === 'number' && Number.isFinite(parsed.shape.randomSeed)) {
    base.shape.randomSeed = Math.floor(parsed.shape.randomSeed);
  }
  if (typeof parsed.shape.activePresetId === 'string') {
    base.shape.activePresetId = parsed.shape.activePresetId.slice(0, 64);
  }

  base.pose.joints = poseRes.joints;
  if (
    parsed.pose.mode === 'realistic' ||
    parsed.pose.mode === 'stylized' ||
    parsed.pose.mode === 'free'
  ) {
    base.pose.mode = parsed.pose.mode;
  }
  if (typeof parsed.pose.rigId === 'string') base.pose.rigId = parsed.pose.rigId.slice(0, 64);
  if (typeof parsed.pose.rigVersion === 'string') base.pose.rigVersion = parsed.pose.rigVersion.slice(0, 32);
  if (typeof parsed.pose.symmetryEnabled === 'boolean') {
    base.pose.symmetryEnabled = parsed.pose.symmetryEnabled;
  }
  if (isPlainObject(parsed.pose.boneRotations)) {
    const cleanRots: Record<string, [number, number, number]> = {};
    for (const [bName, arr] of Object.entries(parsed.pose.boneRotations)) {
      if (!ALLOWED_BONE_NAMES.has(bName)) continue;
      if (Array.isArray(arr) && arr.length === 3 && arr.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        cleanRots[bName] = [
          Math.max(-180, Math.min(180, arr[0])),
          Math.max(-180, Math.min(180, arr[1])),
          Math.max(-180, Math.min(180, arr[2])),
        ];
      }
    }
    base.pose.boneRotations = cleanRots;
  }
  const parseVec3 = (raw: unknown, maxAbs = 360): [number, number, number] | null => {
    if (Array.isArray(raw) && raw.length === 3 && raw.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      return [
        Math.max(-maxAbs, Math.min(maxAbs, raw[0])),
        Math.max(-maxAbs, Math.min(maxAbs, raw[1])),
        Math.max(-maxAbs, Math.min(maxAbs, raw[2])),
      ];
    }
    return null;
  };
  const rPos = parseVec3(parsed.pose.rootPosition, 10);
  if (rPos) base.pose.rootPosition = rPos;
  const rRot = parseVec3(parsed.pose.rootRotation, 180);
  if (rRot) base.pose.rootRotation = rRot;
  const pOff = parseVec3(parsed.pose.pelvisOffset, 2);
  if (pOff) base.pose.pelvisOffset = pOff;

  if (isPlainObject(parsed.pose.jointLocks)) {
    const locks: Record<string, boolean> = {};
    for (const [bName, flag] of Object.entries(parsed.pose.jointLocks)) {
      if (ALLOWED_BONE_NAMES.has(bName) && typeof flag === 'boolean') locks[bName] = flag;
    }
    base.pose.jointLocks = locks;
  }
  if (isPlainObject(parsed.pose.ikChains)) {
    const validChains: IkChainId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
    const defaults = getDefaultIkChains();
    for (const cid of validChains) {
      const c = parsed.pose.ikChains[cid];
      if (!isPlainObject(c)) continue;
      const t = parseVec3(c.target, 10);
      const po = parseVec3(c.poleOffset, 5);
      defaults[cid] = {
        enabled: Boolean(c.enabled),
        pinned: Boolean(c.pinned),
        target: t ?? defaults[cid].target,
        poleOffset: po ?? defaults[cid].poleOffset,
      };
    }
    base.pose.ikChains = defaults;
  }

  // NOTE: a legacy `adultAnatomy` field (removed module) is tolerated by the
  // top-level key whitelist above and intentionally NOT copied into the doc.

  base.rendering.style = styleRaw as RenderStyle;
  if (typeof parsed.rendering.wireframe === 'boolean') {
    base.rendering.wireframe = parsed.rendering.wireframe;
  }
  if (typeof parsed.rendering.outlineEnabled === 'boolean') {
    base.rendering.outlineEnabled = parsed.rendering.outlineEnabled;
  }
  if (
    typeof parsed.rendering.outlineThickness === 'number' &&
    Number.isFinite(parsed.rendering.outlineThickness)
  ) {
    if (parsed.rendering.outlineThickness < 0.5 || parsed.rendering.outlineThickness > 3.0) {
      return {
        ok: false,
        field: 'rendering.outlineThickness',
        error: `欄位 rendering.outlineThickness=${parsed.rendering.outlineThickness} 超出範圍 [0.5, 3.0]。已保留原作品。`,
      };
    }
    base.rendering.outlineThickness = parsed.rendering.outlineThickness;
  }
  if (typeof parsed.rendering.interiorLines === 'boolean') {
    base.rendering.interiorLines = parsed.rendering.interiorLines;
  }
  if (
    typeof parsed.rendering.creaseThreshold === 'number' &&
    Number.isFinite(parsed.rendering.creaseThreshold)
  ) {
    if (parsed.rendering.creaseThreshold < 0.05 || parsed.rendering.creaseThreshold > 0.8) {
      return {
        ok: false,
        field: 'rendering.creaseThreshold',
        error: `欄位 rendering.creaseThreshold=${parsed.rendering.creaseThreshold} 超出範圍 [0.05, 0.8]。已保留原作品。`,
      };
    }
    base.rendering.creaseThreshold = parsed.rendering.creaseThreshold;
  }
  if (typeof parsed.rendering.showGrid === 'boolean') base.rendering.showGrid = parsed.rendering.showGrid;
  if (typeof parsed.rendering.showShadow === 'boolean') base.rendering.showShadow = parsed.rendering.showShadow;
  if (typeof parsed.rendering.showAxes === 'boolean') base.rendering.showAxes = parsed.rendering.showAxes;
  if (
    typeof parsed.rendering.backgroundColor === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(parsed.rendering.backgroundColor)
  ) {
    base.rendering.backgroundColor = parsed.rendering.backgroundColor;
  }
  if (
    parsed.rendering.backgroundMode === 'darkGraphite' ||
    parsed.rendering.backgroundMode === 'neutralGray' ||
    parsed.rendering.backgroundMode === 'lightGray' ||
    parsed.rendering.backgroundMode === 'transparentPreview'
  ) {
    base.rendering.backgroundMode = parsed.rendering.backgroundMode as BackgroundMode;
  }
  if (parsed.rendering.celSteps === 3 || parsed.rendering.celSteps === 4) {
    base.rendering.celSteps = parsed.rendering.celSteps as CelStepMode;
  }
  if (
    parsed.rendering.lightingPreset === 'studio' ||
    parsed.rendering.lightingPreset === 'portrait' ||
    parsed.rendering.lightingPreset === 'combat' ||
    parsed.rendering.lightingPreset === 'modeling'
  ) {
    base.rendering.lightingPreset = parsed.rendering.lightingPreset as LightingPresetId;
  }
  if (
    typeof parsed.rendering.faceShadowSoftness === 'number' &&
    Number.isFinite(parsed.rendering.faceShadowSoftness)
  ) {
    base.rendering.faceShadowSoftness = Math.max(0, Math.min(100, parsed.rendering.faceShadowSoftness));
  }
  if (
    typeof parsed.rendering.qualityPreset === 'string' &&
    (VALID_QUALITY_PRESETS as readonly string[]).includes(parsed.rendering.qualityPreset)
  ) {
    base.rendering.qualityPreset = parsed.rendering.qualityPreset as StudioProjectDocument['rendering']['qualityPreset'];
  }

  if (isPlainObject(parsed.expression) && parsed.expression.version === 1) {
    if (typeof parsed.expression.preset === 'string') base.expression.preset = parsed.expression.preset;
    if (typeof parsed.expression.symmetryLocked === 'boolean') {
      base.expression.symmetryLocked = parsed.expression.symmetryLocked;
    }
    // P5: AU weights and preset strengths are real data now — previously
    // this branch silently dropped `weights`, losing every saved
    // expression on load. Keys are validated against the known AU /
    // preset catalogues and values clamped; unknown keys are dropped.
    if (isPlainObject(parsed.expression.weights)) {
      const weights: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.expression.weights)) {
        if (!EXPRESSION_AU_KEY_SET.has(k)) continue;
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const clamped = Math.max(0, Math.min(1, v));
        if (clamped > 1e-4) weights[k] = clamped;
      }
      base.expression.weights = weights;
    }
    if (isPlainObject(parsed.expression.presets)) {
      const presets: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.expression.presets)) {
        if (!EXPRESSION_PRESET_BY_ID.has(k) || k === 'neutral') continue;
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const clamped = Math.max(0, Math.min(100, v));
        if (clamped > 0.05) presets[k] = clamped;
      }
      if (Object.keys(presets).length > 0) base.expression.presets = presets;
    }
  }
  if (isPlainObject(parsed.gaze) && parsed.gaze.version === 1) {
    if (
      parsed.gaze.mode === 'neutral' ||
      parsed.gaze.mode === 'angles' ||
      parsed.gaze.mode === 'target'
    ) {
      base.gaze.mode = parsed.gaze.mode;
    }
    if (typeof parsed.gaze.yawDeg === 'number' && Number.isFinite(parsed.gaze.yawDeg)) {
      base.gaze.yawDeg = Math.max(-45, Math.min(45, parsed.gaze.yawDeg));
    }
    if (typeof parsed.gaze.pitchDeg === 'number' && Number.isFinite(parsed.gaze.pitchDeg)) {
      base.gaze.pitchDeg = Math.max(-35, Math.min(35, parsed.gaze.pitchDeg));
    }
  }
  if (isPlainObject(parsed.material) && parsed.material.version === 1) {
    if (isPlainObject(parsed.material.appearance)) {
      const a = parsed.material.appearance;
      const cur: AppearanceSettings = base.material.appearance ?? createDefaultAppearance('male');
      const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
      const validGarment = (v: unknown): v is GarmentDisplayMode =>
        v === 'athleticTee' || v === 'fittedTank' || v === 'baseSport' || v === 'none';
      const validHair: readonly HairStyleId[] = [
        'short-crisp', 'short-natural', 'side-part', 'textured-fluffy', 'medium-layered', 'long-flowing', 'ren-layered', 'ren-clump',
        'urban-crisp', 'deep-side-part', 'tousled-volume', 'curtain-medium', 'shoulder-bob', 'long-straight', 'long-wave',
      ];
      const validBrow: readonly EyebrowStyleId[] = ['natural', 'thick', 'thin', 'sword'];
      const validBeard: readonly FacialHairStyleId[] = ['none', 'stubble', 'mustache', 'goatee', 'fullBeard'];
      const bhIn = isPlainObject(a.bodyHair) ? a.bodyHair : null;
      const clamp0100 = (v: unknown, fb: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fb;
      // Brow-shape fallback for files without the shape keys: the shape
      // preset of the file's own brow style (styles are shape starting points).
      const browStyleFb: EyebrowStyleId =
        typeof a.eyebrowStyleId === 'string' && (validBrow as readonly string[]).includes(a.eyebrowStyleId)
          ? (a.eyebrowStyleId as EyebrowStyleId)
          : cur.eyebrowStyleId ?? 'natural';
      const browShapeFb = BROW_STYLE_SHAPES[browStyleFb];

      base.material.appearance = {
        skinPresetId: typeof a.skinPresetId === 'string' ? a.skinPresetId.slice(0, 48) : cur.skinPresetId,
        skinHex: isHex(a.skinHex) ? a.skinHex : cur.skinHex,
        skinHueShift: typeof a.skinHueShift === 'number' && Number.isFinite(a.skinHueShift) ? Math.max(-30, Math.min(30, a.skinHueShift)) : cur.skinHueShift,
        skinSaturation: typeof a.skinSaturation === 'number' && Number.isFinite(a.skinSaturation) ? Math.max(-50, Math.min(50, a.skinSaturation)) : cur.skinSaturation,
        skinLightness: typeof a.skinLightness === 'number' && Number.isFinite(a.skinLightness) ? Math.max(-40, Math.min(40, a.skinLightness)) : cur.skinLightness,
        skinRoughness: clamp0100(a.skinRoughness, cur.skinRoughness),
        skinGloss: clamp0100(a.skinGloss, cur.skinGloss),
        skinDetail: clamp0100(a.skinDetail, cur.skinDetail ?? 45),
        skinColorVariation: clamp0100(a.skinColorVariation, cur.skinColorVariation ?? 60),
        hairStyleId:
          typeof a.hairStyleId === 'string' && (validHair as readonly string[]).includes(a.hairStyleId)
            ? (a.hairStyleId as HairStyleId)
            : cur.hairStyleId,
        hairColor: isHex(a.hairColor) ? a.hairColor : cur.hairColor,
        hairFringeLength: clamp0100(a.hairFringeLength, cur.hairFringeLength ?? 50),
        hairSideLength: clamp0100(a.hairSideLength, cur.hairSideLength ?? 50),
        hairBackLength: clamp0100(a.hairBackLength, cur.hairBackLength ?? 50),
        hairVolume: clamp0100(a.hairVolume, cur.hairVolume ?? 50),
        eyebrowStyleId:
          typeof a.eyebrowStyleId === 'string' && (validBrow as readonly string[]).includes(a.eyebrowStyleId)
            ? (a.eyebrowStyleId as EyebrowStyleId)
            : cur.eyebrowStyleId,
        eyebrowColor: isHex(a.eyebrowColor) ? a.eyebrowColor : cur.eyebrowColor,
        eyebrowDensity: clamp0100(a.eyebrowDensity, cur.eyebrowDensity ?? 75),
        browArch: clamp0100(a.browArch, browShapeFb.arch),
        browTailRise: clamp0100(a.browTailRise, browShapeFb.tail),
        browStraighten: clamp0100(a.browStraighten, browShapeFb.straighten),
        browLength: clamp0100(a.browLength, browShapeFb.length),
        facialHairStyleId:
          typeof a.facialHairStyleId === 'string' && (validBeard as readonly string[]).includes(a.facialHairStyleId)
            ? (a.facialHairStyleId as FacialHairStyleId)
            : cur.facialHairStyleId,
        facialHairColor: isHex(a.facialHairColor) ? a.facialHairColor : cur.facialHairColor,
        facialHairDensity: clamp0100(a.facialHairDensity, cur.facialHairDensity ?? 65),
        facialHairLength: clamp0100(a.facialHairLength, cur.facialHairLength ?? 50),
        bodyHair: {
          chest: clamp0100(bhIn?.chest, cur.bodyHair?.chest ?? 0),
          abdomen: clamp0100(bhIn?.abdomen, cur.bodyHair?.abdomen ?? 0),
          arms: clamp0100(bhIn?.arms, cur.bodyHair?.arms ?? 0),
          legs: clamp0100(bhIn?.legs, cur.bodyHair?.legs ?? 0),
        },
        irisColor: isHex(a.irisColor) ? a.irisColor : cur.irisColor,
        garmentMode: validGarment(a.garmentMode) ? a.garmentMode : cur.garmentMode,
      };
    }
  }
  if (isPlainObject(parsed.camera) && parsed.camera.version === 1) {
    if (
      typeof parsed.camera.projection === 'string' &&
      (VALID_PROJECTIONS as readonly string[]).includes(parsed.camera.projection)
    ) {
      base.camera.projection = parsed.camera.projection as StudioProjectDocument['camera']['projection'];
    }
  }

  return { ok: true, migratedFromV1: false, data: base };
}

/**
 * Legacy v1 parser kept intact for Phase 0 / 0.1 unit test compatibility.
 */
export function parseAndValidateProjectJson(
  rawText: string,
  expectedTemplateId: string,
  expectedTemplateVersion: string,
  manifest?: TemplateManifest,
  allowedTemplates?: readonly AllowedTemplateRef[]
): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      field: 'json',
      error: `JSON 語法損壞，無法解析（${detail}）。已保留原作品。`,
    };
  }

  return validateProjectObject(
    parsed,
    expectedTemplateId,
    expectedTemplateVersion,
    manifest,
    allowedTemplates
  );
}

export function validateProjectObject(
  input: unknown,
  expectedTemplateId: string,
  expectedTemplateVersion: string,
  manifest?: TemplateManifest,
  allowedTemplates?: readonly AllowedTemplateRef[]
): ValidationResult {
  if (!isPlainObject(input)) {
    return { ok: false, field: 'root', error: '專案檔根節點必須為 JSON 物件。已保留原作品。' };
  }

  const allowedTop = new Set<string>(LEGACY_TOP_LEVEL_KEYS);
  for (const key of Object.keys(input)) {
    if (!allowedTop.has(key)) {
      return {
        ok: false,
        field: key,
        error: `欄位「${key}」不在允許白名單內（禁止未宣告或遠端資源欄位）。已保留原作品。`,
      };
    }
  }

  if (input.schemaVersion !== LEGACY_SCHEMA_VERSION) {
    return {
      ok: false,
      field: 'schemaVersion',
      error: `不支援的專案格式版本 schemaVersion=${String(input.schemaVersion)}（預期 ${LEGACY_SCHEMA_VERSION}）。已保留原作品。`,
    };
  }

  const tpl = validateTemplateIdentity(
    input,
    expectedTemplateId,
    expectedTemplateVersion,
    allowedTemplates
  );
  if (!tpl.ok) return tpl;

  const shapeRes = validateShapeParams(input.shape, 'shape', manifest);
  if (!shapeRes.ok) return shapeRes;

  const poseRes = validatePoseParams(input.pose, 'pose', manifest);
  if (!poseRes.ok) return poseRes;

  if (typeof input.style !== 'string' || !VALID_STYLES.includes(input.style as RenderStyle)) {
    return {
      ok: false,
      field: 'style',
      error: `不支援的渲染樣式 style=${String(input.style)}（僅允許 toon3 或 clay）。已保留原作品。`,
    };
  }

  return {
    ok: true,
    data: {
      schemaVersion: LEGACY_SCHEMA_VERSION,
      templateId: tpl.templateId,
      templateVersion: tpl.templateVersion,
      shape: shapeRes.params,
      pose: poseRes.joints,
      style: input.style as RenderStyle,
    },
  };
}

export function serializeProjectJson(project: LegacyProjectV1 | StudioProjectDocument): string {
  return JSON.stringify(project, null, 2) + '\n';
}

export function computeMorphTargetWeights(
  project: LegacyProjectV1 | StudioProjectDocument,
  manifest: TemplateManifest
): Record<string, number> {
  const shapeParams =
    project.schemaVersion === 2 ? project.shape.params : project.shape;
  const weights: Record<string, number> = {};
  for (const name of manifest.morphTargetNames) {
    weights[name] = 0;
  }

  for (const key of SHAPE_KEYS) {
    const def = manifest.shapeControls[key];
    const value = shapeParams[key];
    const span = Math.max(1e-6, def.max - def.neutral);
    const t = (value - def.neutral) / span;
    const negW = Math.max(0, -t);
    const posW = Math.max(0, t);

    for (const binding of def.negativeTargets) {
      weights[binding.target] = (weights[binding.target] ?? 0) + negW * binding.weightScale;
    }
    for (const binding of def.positiveTargets) {
      weights[binding.target] = (weights[binding.target] ?? 0) + posW * binding.weightScale;
    }
  }
  return weights;
}
