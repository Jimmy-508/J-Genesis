import type {
  PoseKey,
  ProjectData,
  RenderStyle,
  ShapeKey,
  TemplateManifest,
} from './types';

export const SUPPORTED_SCHEMA_VERSION = 1 as const;

export const TOP_LEVEL_KEYS = [
  'schemaVersion',
  'templateId',
  'templateVersion',
  'shape',
  'pose',
  'style',
] as const;

export const SHAPE_KEYS: readonly ShapeKey[] = [
  'shoulderWidth',
  'upperArm',
  'eyeSpacing',
  'noseProjection',
];

export const POSE_KEYS: readonly PoseKey[] = ['rightIndexPipDeg', 'rightElbowDeg'];

export const VALID_STYLES: readonly RenderStyle[] = ['toon3', 'clay'];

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

export interface ValidationSuccess {
  ok: true;
  data: ProjectData;
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

export function createNeutralProject(
  templateId = 'jg-adult-male',
  templateVersion = '0.1.0'
): ProjectData {
  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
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

export function cloneProject(project: ProjectData): ProjectData {
  return {
    schemaVersion: project.schemaVersion,
    templateId: project.templateId,
    templateVersion: project.templateVersion,
    shape: { ...project.shape },
    pose: { ...project.pose },
    style: project.style,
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

/**
 * Validates raw UTF-8 JSON text against Phase 0/0.1 project schema, supported template versions,
 * field whitelist, finite number types, and parameter ranges.
 * Supports multi-template backward compatibility when `allowedTemplates` is provided.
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
    return {
      ok: false,
      field: 'root',
      error: '專案檔根節點必須為 JSON 物件。已保留原作品。',
    };
  }

  const allowedTop = new Set<string>(TOP_LEVEL_KEYS);
  for (const key of Object.keys(input)) {
    if (!allowedTop.has(key)) {
      return {
        ok: false,
        field: key,
        error: `欄位「${key}」不在允許白名單內（禁止未宣告或遠端資源欄位）。已保留原作品。`,
      };
    }
  }

  if (input.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    return {
      ok: false,
      field: 'schemaVersion',
      error: `不支援的專案格式版本 schemaVersion=${String(input.schemaVersion)}（預期 ${SUPPORTED_SCHEMA_VERSION}）。已保留原作品。`,
    };
  }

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

  if (!isPlainObject(input.shape)) {
    return {
      ok: false,
      field: 'shape',
      error: '缺少有效的 shape 物件。已保留原作品。',
    };
  }
  const allowedShape = new Set<string>(SHAPE_KEYS);
  for (const key of Object.keys(input.shape)) {
    if (!allowedShape.has(key)) {
      return {
        ok: false,
        field: `shape.${key}`,
        error: `shape.${key} 不在允許的形態參數白名單內。已保留原作品。`,
      };
    }
  }

  const shapeOut = {} as Record<ShapeKey, number>;
  for (const key of SHAPE_KEYS) {
    const raw = input.shape[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return {
        ok: false,
        field: `shape.${key}`,
        error: `欄位 shape.${key} 必須為有限數值（收到 ${String(raw)}）。已保留原作品。`,
      };
    }
    const lim = manifest ? manifest.shapeControls[key] : DEFAULT_LIMITS[key];
    if (raw < lim.min || raw > lim.max) {
      return {
        ok: false,
        field: `shape.${key}`,
        error: `欄位 shape.${key}=${raw} 超出允許範圍 [${lim.min}, ${lim.max}]。已保留原作品。`,
      };
    }
    shapeOut[key] = raw;
  }

  if (!isPlainObject(input.pose)) {
    return {
      ok: false,
      field: 'pose',
      error: '缺少有效的 pose 物件。已保留原作品。',
    };
  }
  const allowedPose = new Set<string>(POSE_KEYS);
  for (const key of Object.keys(input.pose)) {
    if (!allowedPose.has(key)) {
      return {
        ok: false,
        field: `pose.${key}`,
        error: `pose.${key} 不在允許的骨架參數白名單內。已保留原作品。`,
      };
    }
  }

  const poseOut = {} as Record<PoseKey, number>;
  for (const key of POSE_KEYS) {
    const raw = input.pose[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return {
        ok: false,
        field: `pose.${key}`,
        error: `欄位 pose.${key} 必須為有限數值（收到 ${String(raw)}）。已保留原作品。`,
      };
    }
    const lim = manifest ? manifest.poseControls[key] : DEFAULT_LIMITS[key];
    if (raw < lim.min || raw > lim.max) {
      return {
        ok: false,
        field: `pose.${key}`,
        error: `欄位 pose.${key}=${raw} 超出允許範圍 [${lim.min}, ${lim.max}]。已保留原作品。`,
      };
    }
    poseOut[key] = raw;
  }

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
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      templateId: input.templateId,
      templateVersion: input.templateVersion,
      shape: shapeOut,
      pose: poseOut,
      style: input.style as RenderStyle,
    },
  };
}

export function serializeProjectJson(project: ProjectData): string {
  return JSON.stringify(project, null, 2) + '\n';
}

export function computeMorphTargetWeights(
  project: ProjectData,
  manifest: TemplateManifest
): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const name of manifest.morphTargetNames) {
    weights[name] = 0;
  }

  for (const key of SHAPE_KEYS) {
    const def = manifest.shapeControls[key];
    const value = project.shape[key];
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
