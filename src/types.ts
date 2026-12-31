export type RenderStyle = 'toon3' | 'clay';
export type ProjectionMode = 'perspective' | 'orthographic';
export type QualityPreset = 'auto' | 'low' | 'medium' | 'high';
export type FontScalePercent = 100 | 120 | 140 | 150 | 170 | 200;
export type MobileSheetSnap = 'min' | 'mid' | 'full';
export type PropertyFilterTab = 'part' | 'all' | 'modified' | 'locked';
export type GarmentDisplayMode = 'athleticTee' | 'fittedTank' | 'baseSport' | 'none';
export type SculptStage = '3.0' | '3.1' | '3.2';

export type ShapeKey = 'shoulderWidth' | 'upperArm' | 'eyeSpacing' | 'noseProjection';
export type PoseKey = 'rightIndexPipDeg' | 'rightElbowDeg';
export type ControlKey = ShapeKey | PoseKey;

export type AnatomicalPartId =
  | 'human'
  | 'head'
  | 'headShape'
  | 'hair'
  | 'eyebrows'
  | 'eyes'
  | 'nose'
  | 'mouth'
  | 'ears'
  | 'jaw'
  | 'neck'
  | 'torso'
  | 'shoulders'
  | 'chest'
  | 'back'
  | 'abdomen'
  | 'pelvis'
  | 'leftArm'
  | 'rightArm'
  | 'leftHand'
  | 'rightHand'
  | 'leftLeg'
  | 'rightLeg'
  | 'leftFoot'
  | 'rightFoot'
  | 'outfit'
  | 'accessories';

export interface ShapeParams {
  shoulderWidth: number;
  upperArm: number;
  eyeSpacing: number;
  noseProjection: number;
}

export interface PoseParams {
  rightIndexPipDeg: number;
  rightElbowDeg: number;
}

/**
 * Legacy Phase 0 / 0.1 schema (v1) — preserved for 100% backward-compatible import & migration.
 */
export interface LegacyProjectV1 {
  schemaVersion: 1;
  templateId: string;
  templateVersion: string;
  shape: ShapeParams;
  pose: PoseParams;
  style: RenderStyle;
}

/**
 * 9 Independent Character Data Domains (Phase 1 long-term architecture).
 * Each domain carries its own schema version so shape, pose, expression, gaze,
 * outfit, material, rendering, motion, and camera remain strictly decoupled.
 */
export interface ShapeDomain {
  version: 1;
  params: ShapeParams;
  /** Phase 3 real parametric sculpting values (heightCm in cm; proportions, composition, local body & face in 0..100) */
  sculpt?: Record<string, number>;
  /** Per-parameter lock flags protecting parameters from randomization or batch reset */
  locks?: Record<string, boolean>;
  /** Left/Right symmetry editing toggle (default true) */
  symmetryEnabled?: boolean;
  /** Deterministic PRNG seed for reproducible character generation */
  randomSeed?: number;
  /** Active body preset identifier (e.g. 'standard', 'athletic', 'swimmer') */
  activePresetId?: string;
}

export type PoseLimitMode = 'realistic' | 'stylized' | 'free';
export type IkChainId = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export type GizmoSpace = 'local' | 'world';
export type StudioWorkMode = 'human' | 'pose';

export interface IkChainState {
  enabled: boolean;
  pinned: boolean;
  target: [number, number, number];
  poleOffset: [number, number, number];
}

export interface PoseDomain {
  version: 1;
  mode: PoseLimitMode;
  rigId?: string;
  rigVersion?: string;
  joints: PoseParams;
  /** Full-body per-bone local Euler rotations in degrees (standardized humanoid bones) */
  boneRotations?: Record<string, [number, number, number]>;
  /** Whole-body Root world displacement [x, y, z] in meters */
  rootPosition?: [number, number, number];
  /** Whole-body Root world Euler rotation [x, y, z] in degrees */
  rootRotation?: [number, number, number];
  /** Pelvis local offset [x, y, z] in meters (center of mass / crouch height) */
  pelvisOffset?: [number, number, number];
  /** Per-bone lock flags preventing FK/IK/reset edits */
  jointLocks?: Record<string, boolean>;
  /** Left-Right live symmetry editing flag */
  symmetryEnabled?: boolean;
  /** Analytic 2-bone IK chains for hands & feet */
  ikChains?: Partial<Record<IkChainId, IkChainState>>;
}

/** Portable .jpose file format (Phase 2.1 — strictly decoupled from shape/face/skin/outfit) */
export interface JPoseDocument {
  formatVersion: 1;
  poseId: string;
  poseName: string;
  rigId: string;
  rigVersion: string;
  boneMapping: Record<string, string>;
  /** Per-bone local rotation as normalized Quaternion [x, y, z, w] */
  localRotations: Record<string, [number, number, number, number]>;
  rootTransform: {
    position: [number, number, number];
    rotation: [number, number, number, number];
    pelvisOffset?: [number, number, number];
  };
  ikTargets?: Partial<Record<IkChainId, IkChainState>>;
  jointLocks?: Record<string, boolean>;
  metadata: {
    category: 'fullbody' | 'hand-left' | 'hand-right' | 'custom';
    createdAt: string;
    updatedAt: string;
    favorite?: boolean;
    thumbnailDataUrl?: string;
    description?: string;
  };
}

export interface ExpressionDomain {
  version: 1;
  /** Strongest active quick preset id (display/legacy fallback; see presets). */
  preset: string;
  symmetryLocked: boolean;
  /** Raw AU weights, 0..1 per AU key (fine layer; see expressionPresets.ts). */
  weights: Record<string, number>;
  /** Quick-expression preset strengths, 0..100 per preset id. Optional for
   *  backward compatibility: older documents only carry `preset`. */
  presets?: Record<string, number>;
}

export interface GazeDomain {
  version: 1;
  mode: 'neutral' | 'angles' | 'target';
  yawDeg: number;
  pitchDeg: number;
}

export interface OutfitDomain {
  version: 1;
  slots: {
    top: string;
    bottom: string;
    hair: string;
    accessories: string[];
  };
}

export type HairStyleId =
  | 'short-crisp'
  | 'short-natural'
  | 'side-part'
  | 'textured-fluffy'
  | 'medium-layered'
  | 'long-flowing'
  | 'ren-layered'
  // 2026-12-31: solid-clump mechanism (hairClumps.ts), Jimmy-approved
  // 定版 as REN's official style and the male default.
  | 'ren-clump'
  // 2026-12-30 catalog redesign (Task G): strand-system styles at ren-layered's
  // generation grade. Old six stay available; retirement awaits Jimmy's pick.
  | 'urban-crisp'
  | 'deep-side-part'
  | 'tousled-volume'
  | 'curtain-medium'
  | 'shoulder-bob'
  | 'long-straight'
  | 'long-wave';

export type EyebrowStyleId = 'natural' | 'thick' | 'thin' | 'sword';
export type FacialHairStyleId = 'none' | 'stubble' | 'mustache' | 'goatee' | 'fullBeard';
export type LightingPresetId = 'studio' | 'portrait' | 'combat' | 'modeling';
export type BackgroundMode = 'darkGraphite' | 'neutralGray' | 'lightGray' | 'transparentPreview';
export type CelStepMode = 3 | 4;

export interface BodyHairSettings {
  chest: number;    // 0..100
  abdomen: number;  // 0..100
  arms: number;     // 0..100
  legs: number;     // 0..100
}

export interface AppearanceSettings {
  skinPresetId: string;
  skinHex: string;
  skinHueShift: number;     // -30..+30 deg
  skinSaturation: number;   // -40..+40 %
  skinLightness: number;    // -30..+30 %
  skinRoughness: number;    // 0..100
  skinGloss: number;        // 0..100
  skinDetail?: number;      // 0..100 micro-pore & anatomical texture detail
  skinColorVariation?: number; // 0..100 subtle blush / tonal zone variation
  hairStyleId?: HairStyleId;
  hairColor: string;
  /** User-adjustable hair shape parameters (0..100, 50 = recipe-neutral).
   *  Applied by the solid-clump hair engine as per-zone length scaling and
   *  clump volume; see hairClumps.ts hairLengthScale(). Optional so legacy
   *  files without them sanitize to the neutral 50. */
  hairFringeLength?: number; // 瀏海長度
  hairSideLength?: number;   // 側髮長度
  hairBackLength?: number;   // 後髮長度
  hairVolume?: number;       // 髮量 (clump count + width)
  eyebrowStyleId?: EyebrowStyleId;
  eyebrowColor: string;
  eyebrowDensity?: number;  // 0..100
  /** Real brow-SHAPE parameters (0..100; 50 = neutral for arch/tail/length,
   *  straighten is direct 0..1×100). The style buttons are starting points
   *  that write these; density alone owns thickness. Optional so legacy
   *  files sanitize to the active style's shape preset (see toonBrows.ts
   *  BROW_STYLE_SHAPES). */
  browArch?: number;       // 眉形弧度 (−3mm 壓平 .. +4mm 高弓)
  browTailRise?: number;   // 眉尾揚度 (−3mm .. +3.5mm)
  browStraighten?: number; // 眉形直彎 (0 = 順眉骨彎, 100 = 筆直)
  browLength?: number;     // 眉長 (0.82× .. 1.18×)
  facialHairStyleId?: FacialHairStyleId;
  facialHairColor?: string;
  facialHairDensity?: number; // 0..100
  facialHairLength?: number;  // 0..100
  bodyHair?: BodyHairSettings;
  irisColor: string;
  garmentMode: GarmentDisplayMode;
}

export interface MaterialDomain {
  version: 1;
  overrides: Record<string, { colorHex?: string }>;
  appearance?: AppearanceSettings;
}

/** Portable .jmodel permanent character identity & appearance asset format (Phase 3.3+) */
export interface JModelDocument {
  formatVersion: 1;
  characterId: string;
  characterName: string;
  templateId: string;
  templateVersion: string;
  rigId: string;
  rigVersion: string;
  locked: boolean;
  shape: ShapeDomain;
  appearance: AppearanceSettings;
  assetDependencies: {
    baseAssetPath: string;
    license: string;
  };
  createdAt: string;
  updatedAt: string;
  thumbnailDataUrl?: string;
  /**
   * External-model provenance (External Import Phase 1). Absent = built-in
   * native character. When present, the character's geometry lives in the
   * IndexedDB `modelAssets` store under `assetId` (binary kept separate from
   * this settings record so pose saves never rewrite the whole model).
   */
  source?: ExternalModelSourceInfo;
  /** Live external-session state (pose / view mode / root transform). */
  external?: ExternalCharacterData;
}

/** Skeleton compatibility grade for imported models (A full / B partial / C hetero / D static). */
export type ExternalCompatGrade = 'A' | 'B' | 'C' | 'D';

/** Display modes for imported models. `original` must restore materials exactly. */
export type ExternalViewMode = 'original' | 'clay' | 'wireframe' | 'skeleton';

export interface ExternalModelSourceInfo {
  kind: 'external';
  assetId: string;
  fileName: string;
  format: 'GLB' | 'GLTF';
  byteLength: number;
  grade: ExternalCompatGrade;
  boneCount: number;
  triangleCount: number;
}

export interface ExternalRootTransform {
  position: [number, number, number];
  rotationDeg: [number, number, number];
  scale: number;
}

export interface ExternalCharacterData {
  pose: PoseDomain;
  viewMode: ExternalViewMode;
  rootTransform: ExternalRootTransform;
  /**
   * V2.0 non-destructive edit state (proportions / local sculpt / material
   * overrides / region calibration). Absent = model in its original state.
   * Everything is recomputed from the original bind data on every apply;
   * the imported binary is never modified.
   */
  edit?: ExternalEditState;
}

/**
 * Per-material appearance override (Phase D). Only fields present are
 * overridden; restoring removes the override and writes back the exact
 * snapshotted original property values.
 */
export interface ExternalMaterialOverride {
  color?: string;
  roughness?: number;
  metalness?: number;
  emissiveIntensity?: number;
  visible?: boolean;
}

/**
 * Region calibration (Phase C v1): bone -> region reassignment plus a
 * per-region strength multiplier consumed by the local sculpt engine.
 */
export interface ExternalCalibration {
  boneRegionOverrides: Record<string, string>;
  regionStrength: Record<string, number>;
}

/**
 * Full non-destructive edit state of an external character (V2.0 A–D).
 * `proportions.values` maps proportion keys (see externalProportions.ts)
 * to multiplicative factors where 1 = neutral. `localSculpt` maps sculpt
 * keys to -50..50 values where 0 = neutral.
 */
export interface ExternalEditState {
  version: 1;
  proportions: {
    symmetry: boolean;
    values: Record<string, number>;
  };
  localSculpt: Record<string, number>;
  materials: Record<string, ExternalMaterialOverride>;
  calibration: ExternalCalibration;
}

export interface RenderingDomain {
  version: 1;
  style: RenderStyle;
  wireframe: boolean;
  outlineEnabled: boolean;
  outlineThickness: number;
  interiorLines?: boolean;
  creaseThreshold?: number;
  celSteps?: CelStepMode;
  lightingPreset?: LightingPresetId;
  backgroundMode?: BackgroundMode;
  faceShadowSoftness?: number; // 0..100
  showGrid: boolean;
  showShadow: boolean;
  showAxes: boolean;
  backgroundColor: string;
  qualityPreset: QualityPreset;
}

export interface MotionDomain {
  version: 1;
  clipId: string | null;
  fps: number;
  keyframes: Array<{ timeSec: number; pose?: Partial<PoseParams> }>;
}

export interface CameraDomain {
  version: 1;
  projection: ProjectionMode;
  preset: CameraPreset;
  position: [number, number, number];
  target: [number, number, number];
}

export interface StudioProjectDocument {
  schemaVersion: 2;
  projectId: string;
  projectName: string;
  templateId: string;
  templateVersion: string;
  createdAt: string;
  updatedAt: string;
  shape: ShapeDomain;
  pose: PoseDomain;
  expression: ExpressionDomain;
  gaze: GazeDomain;
  outfit: OutfitDomain;
  material: MaterialDomain;
  rendering: RenderingDomain;
  motion: MotionDomain;
  camera: CameraDomain;
}

/**
 * Model-only editable snapshot used by Undo/Redo history.
 * Strictly excludes camera movement and transient UI state.
 */
export interface EditableModelSnapshot {
  templateId: string;
  templateVersion: string;
  shape: ShapeDomain;
  pose: PoseDomain;
  expression: ExpressionDomain;
  gaze: GazeDomain;
  outfit: OutfitDomain;
  material: MaterialDomain;
  rendering: RenderingDomain;
  motion: MotionDomain;
}

export interface RenderOptions {
  outlineEnabled: boolean;
  outlineThickness: number;
  wireframe: boolean;
  /** Interior toon lines from geometry creases (Task J2). */
  interiorLines: boolean;
  /** Crease threshold 0.05..0.8 — higher = fewer, only the sharpest folds. */
  creaseThreshold: number;
}

export interface TemplateRegistryEntry {
  templateId: string;
  templateVersion: string;
  label: string;
  manifestUrl: string;
  isDefault?: boolean;
}

export interface TargetWeightBinding {
  target: string;
  weightScale: number;
}

export interface ShapeControlDef {
  label: string;
  min: number;
  neutral: number;
  max: number;
  unit: string;
  formula: string;
  negativeTargets: TargetWeightBinding[];
  positiveTargets: TargetWeightBinding[];
  affectedMeshes: string[];
}

export interface PoseControlDef {
  label: string;
  bone: string;
  min: number;
  neutral: number;
  max: number;
  unit: string;
  localAxis: [number, number, number];
}

export interface TemplateManifest {
  templateId: string;
  templateVersion: string;
  displayName?: string;
  /** Prototype age category from the template manifest (e.g. 'adult'). */
  ageCategory?: string;
  genderPreset?: 'male' | 'female' | 'neutral' | 'custom';
  assetPath: string;
  source: {
    repository: string;
    commit: string;
    license: string;
    rig: string;
    weights: string;
    bakedBaseTargetsCount?: number;
    heightCalibrationTarget?: string;
    heightCalibrationWeight?: number;
  };
  units: string;
  axes: {
    up: string;
    front: string;
    characterLeft: string;
    handedness: string;
  };
  heightMeters: number;
  headHeightMeters?: number;
  headToBodyRatio?: number;
  hairSlot?: {
    meshName: string;
    styleId: string;
    colorHex: string;
    lockCount: number;
    replaceable: boolean;
  };
  meshes: Array<{ name: string; vertices: number; triangles: number }>;
  morphTargetNames: string[];
  shapeControls: Record<ShapeKey, ShapeControlDef>;
  poseControls: Record<PoseKey, PoseControlDef>;
  skeleton: {
    rigId?: string;
    rigVersion?: string;
    boneCount: number;
    bones: string[];
    restLocalPositions: Record<string, [number, number, number]>;
    morphJointLocalOffsets: Record<string, Record<string, [number, number, number]>>;
  };
  landmarks: {
    bodyMesh: string;
    eyesMesh: string;
    leftShoulderVertex: number;
    rightShoulderVertex: number;
    noseTipVertex: number;
    headRefPlaneVertices: number[];
    rightUpperArmRingVertices: number[];
    leftEyeVertices: number[];
    rightEyeVertices: number[];
  };
  morphTransfer?: {
    vmapPath: string;
    morphPackBinPath: string;
    morphPackIndexPath: string;
    meshes: Record<string, { byteOffset: number; count: number }>;
    bodyOutlineScale: { byteOffset: number; count: number };
    bodyFaceMask: { byteOffset: number; count: number };
    jointVertexGroups: Record<string, number[]>;
  };
}

export interface MeasurementsMm {
  shoulderWidthMm: number;
  upperArmWidthMm: number;
  eyeSpacingMm: number;
  noseProjectionMm: number;
  /** Phase 3 real geometric segment & closed-loop cross-section circumference measurements (mm) */
  heightMm?: number;
  chestCircumferenceMm?: number;
  waistCircumferenceMm?: number;
  hipCircumferenceMm?: number;
  armLengthMm?: number;
  legLengthMm?: number;
  handLengthMm?: number;
  footLengthMm?: number;
  headBodyRatio?: number;
}

export interface BindingValidationResult {
  ok: boolean;
  missingMeshes: string[];
  missingTargets: string[];
  missingBones: string[];
  meshCount: number;
  boneCount: number;
  targetCount: number;
}

export interface UiPreferences {
  fontScale: FontScalePercent;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  leftWidthPx: number;
  rightWidthPx: number;
  mobileSnap: MobileSheetSnap;
  showTechHud: boolean;
}

/**
 * Strictly decoupled workspace display flags (Phase 1.1 Section III).
 * Fullscreen mode NEVER locks or overrides panel open/closed state or toolbars.
 */
export interface WorkspaceViewState {
  isFullscreen: boolean;
  isFullscreenFallback: boolean;
  isLeftPanelOpen: boolean;
  isRightPanelOpen: boolean;
  isTopToolbarVisible: boolean;
  isBottomToolbarVisible: boolean;
  isPresentationMode: boolean;
}

export interface AppBuildInfo {
  appName: string;
  version: string;
  phase: string;
  buildDate: string;
  gitCommit: string;
}

export type CameraPreset =
  | 'front'
  | 'frontLeft45'
  | 'leftSide'
  | 'backLeft45'
  | 'back'
  | 'backRight45'
  | 'rightSide'
  | 'frontRight45'
  | 'side'
  | 'topDown'
  | 'bottomUp'
  | 'isometric'
  | 'faceFront'
  | 'faceSide'
  | 'hairCloseup'
  | 'upperBody'
  | 'rightHand'
  | 'leftHand'
  | 'rightArmBend'
  | 'shoulderTopDown'
  | 'feet';

// Compatibility alias for existing tests and helpers
export type ProjectData = LegacyProjectV1;
