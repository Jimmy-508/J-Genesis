export type RenderStyle = 'toon3' | 'clay';

export type ShapeKey = 'shoulderWidth' | 'upperArm' | 'eyeSpacing' | 'noseProjection';
export type PoseKey = 'rightIndexPipDeg' | 'rightElbowDeg';
export type ControlKey = ShapeKey | PoseKey;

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

export interface ProjectData {
  schemaVersion: 1;
  templateId: string;
  templateVersion: string;
  shape: ShapeParams;
  pose: PoseParams;
  style: RenderStyle;
}

export interface RenderOptions {
  outlineEnabled: boolean;
  outlineThickness: number; // UI scale 0.5 .. 3.0 (mapped to meters in shader)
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
}

export interface MeasurementsMm {
  shoulderWidthMm: number;
  upperArmWidthMm: number;
  eyeSpacingMm: number;
  noseProjectionMm: number;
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
  | 'faceFront'
  | 'faceSide'
  | 'hairCloseup'
  | 'upperBody'
  | 'rightHand'
  | 'rightArmBend'
  | 'shoulderTopDown'
  | 'feet';
