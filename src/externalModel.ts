import * as THREE from 'three';
import { JOINT_SPECS } from './rigSchema';
import type {
  ExternalCompatGrade,
  PoseDomain,
  TemplateManifest,
} from './types';

/**
 * External Model Import & Shared Skeleton System — Phase 1 analysis layer.
 *
 * Pure analysis over a loaded glTF scene: skeleton inventory, hierarchy
 * verification against the canonical J-Genesis 57-bone game rig, inverse-bind
 * sanity, geometry/material/morph/animation inventory, and an A/B/C/D
 * compatibility grade. Nothing here mutates the model.
 */

export const STANDARD_BONE_NAMES: readonly string[] = JOINT_SPECS.map((s) => s.bone);

/**
 * Canonical parent map of the J-Genesis 57-bone rig (MPFB2 game rig).
 * Verified byte-for-byte against the built-in jg-adult-male.glb hierarchy and
 * both Phase-1 acceptance models. `null` = scene-level root joint.
 */
export const CANONICAL_BONE_PARENTS: Readonly<Record<string, string | null>> = {
  Root: null,
  pelvis: 'Root',
  spine_01: 'pelvis',
  spine_02: 'spine_01',
  spine_03: 'spine_02',
  neck_01: 'spine_03',
  head: 'neck_01',
  clavicle_l: 'spine_03',
  clavicle_r: 'spine_03',
  upperarm_l: 'clavicle_l',
  upperarm_r: 'clavicle_r',
  lowerarm_l: 'upperarm_l',
  lowerarm_r: 'upperarm_r',
  hand_l: 'lowerarm_l',
  hand_r: 'lowerarm_r',
  upperarm_twist_l: 'upperarm_l',
  upperarm_twist_r: 'upperarm_r',
  lowerarm_twist_l: 'lowerarm_l',
  lowerarm_twist_r: 'lowerarm_r',
  thigh_l: 'pelvis',
  thigh_r: 'pelvis',
  calf_l: 'thigh_l',
  calf_r: 'thigh_r',
  foot_l: 'calf_l',
  foot_r: 'calf_r',
  ball_l: 'foot_l',
  ball_r: 'foot_r',
  thumb_01_l: 'hand_l',
  thumb_02_l: 'thumb_01_l',
  thumb_03_l: 'thumb_02_l',
  thumb_01_r: 'hand_r',
  thumb_02_r: 'thumb_01_r',
  thumb_03_r: 'thumb_02_r',
  index_01_l: 'hand_l',
  index_02_l: 'index_01_l',
  index_03_l: 'index_02_l',
  index_01_r: 'hand_r',
  index_02_r: 'index_01_r',
  index_03_r: 'index_02_r',
  middle_01_l: 'hand_l',
  middle_02_l: 'middle_01_l',
  middle_03_l: 'middle_02_l',
  middle_01_r: 'hand_r',
  middle_02_r: 'middle_01_r',
  middle_03_r: 'middle_02_r',
  ring_01_l: 'hand_l',
  ring_02_l: 'ring_01_l',
  ring_03_l: 'ring_02_l',
  ring_01_r: 'hand_r',
  ring_02_r: 'ring_01_r',
  ring_03_r: 'ring_02_r',
  pinky_01_l: 'hand_l',
  pinky_02_l: 'pinky_01_l',
  pinky_03_l: 'pinky_02_l',
  pinky_01_r: 'hand_r',
  pinky_02_r: 'pinky_01_r',
  pinky_03_r: 'pinky_02_r',
};

/** Bones that must all be present for at least partial (B) pose compatibility. */
export const CORE_BONE_NAMES: readonly string[] = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'head',
  'clavicle_l',
  'clavicle_r',
  'upperarm_l',
  'upperarm_r',
  'lowerarm_l',
  'lowerarm_r',
  'hand_l',
  'hand_r',
  'thigh_l',
  'thigh_r',
  'calf_l',
  'calf_r',
  'foot_l',
  'foot_r',
];

export interface JointInventoryEntry {
  name: string;
  /** Name of the parent joint, or the parent node name when it is not a joint; null at scene root. */
  parentName: string | null;
  parentIsJoint: boolean;
  /** Rest local translation (meters). */
  restLocalPosition: [number, number, number];
  /** True when the rest local rotation is (near-)identity, like the built-in rig. */
  restRotationIdentity: boolean;
  /** Number of skinned vertices influenced by this bone (0 = kept but unweighted). */
  weightedVertexCount: number;
}

export interface SkeletonGradeInput {
  jointNames: string[];
  /** joint name -> parent joint/node name (null at root) */
  parentByJoint: Record<string, string | null>;
  ibmPresent: boolean;
  /** Max |bindWorld x IBM - I| translation deviation in millimeters; null when not measurable. */
  ibmMaxDeviationMm: number | null;
  hasSkinnedMesh: boolean;
}

export interface SkeletonGradeResult {
  grade: ExternalCompatGrade;
  matchedBones: string[];
  missingBones: string[];
  hierarchyMismatches: Array<{ bone: string; expectedParent: string | null; actualParent: string | null }>;
  reasons: string[];
}

const IBM_TOLERANCE_MM = 2.0;

/**
 * Grades a skeleton against the canonical 57-bone rig. Name equality alone is
 * never enough: hierarchy and bind matrices must also check out, otherwise the
 * grade drops so poses are never applied to a rig that would twist or explode.
 */
export function gradeSkeleton(input: SkeletonGradeInput): SkeletonGradeResult {
  const reasons: string[] = [];
  const jointSet = new Set(input.jointNames);
  const matchedBones = STANDARD_BONE_NAMES.filter((n) => jointSet.has(n));
  const missingBones = STANDARD_BONE_NAMES.filter((n) => !jointSet.has(n));
  const hierarchyMismatches: SkeletonGradeResult['hierarchyMismatches'] = [];
  for (const bone of matchedBones) {
    const expected = CANONICAL_BONE_PARENTS[bone] ?? null;
    const actual = input.parentByJoint[bone] ?? null;
    if (expected !== actual) hierarchyMismatches.push({ bone, expectedParent: expected, actualParent: actual });
  }
  const ibmConsistent =
    input.ibmPresent && input.ibmMaxDeviationMm !== null && input.ibmMaxDeviationMm <= IBM_TOLERANCE_MM;

  if (input.jointNames.length === 0 || !input.hasSkinnedMesh) {
    reasons.push('未偵測到可用骨架或蒙皮網格，僅能以靜態模型顯示。');
    return { grade: 'D', matchedBones, missingBones, hierarchyMismatches, reasons };
  }

  if (!input.ibmPresent) reasons.push('缺少 Inverse Bind Matrices，綁定姿勢無法驗證。');
  else if (!ibmConsistent)
    reasons.push(
      `Inverse Bind Matrices 與 Rest Pose 不一致（最大偏差 ${input.ibmMaxDeviationMm?.toFixed(2) ?? '?'} mm），套用姿勢可能扭曲。`
    );
  if (hierarchyMismatches.length > 0)
    reasons.push(
      `${hierarchyMismatches.length} 根骨骼的父子階層與 J-Genesis 標準骨架不同（例：${hierarchyMismatches[0].bone}）。`
    );

  if (
    matchedBones.length === STANDARD_BONE_NAMES.length &&
    hierarchyMismatches.length === 0 &&
    ibmConsistent
  ) {
    reasons.push('57 根骨骼名稱、階層與綁定矩陣皆與 J-Genesis 標準骨架完全相容。');
    return { grade: 'A', matchedBones, missingBones, hierarchyMismatches, reasons };
  }

  const corePresent = CORE_BONE_NAMES.every((n) => jointSet.has(n));
  if (
    corePresent &&
    matchedBones.length >= CORE_BONE_NAMES.length &&
    hierarchyMismatches.length === 0 &&
    ibmConsistent
  ) {
    reasons.push(
      `核心骨骼完整、階層與綁定正確；缺少 ${missingBones.length} 根非核心骨骼（${missingBones.slice(0, 6).join('、')}${missingBones.length > 6 ? '…' : ''}），相關部位控制停用。`
    );
    return { grade: 'B', matchedBones, missingBones, hierarchyMismatches, reasons };
  }

  if (matchedBones.length === 0) {
    reasons.push('骨骼命名與 J-Genesis 標準骨架完全不同，需要手動骨骼映射（二期功能），本期先以靜態方式顯示。');
  } else if (corePresent === false) {
    reasons.push('核心骨骼不完整，無法安全套用既有姿勢系統，本期先以靜態方式顯示。');
  } else if (reasons.length === 0) {
    reasons.push('骨架結構與標準骨架有差異，需要人工確認後才能啟用姿勢控制。');
  }
  return { grade: 'C', matchedBones, missingBones, hierarchyMismatches, reasons };
}

export interface ExternalModelInfo {
  displayName: string;
  fileName: string;
  format: 'GLB' | 'GLTF';
  byteLength: number;
  triangleCount: number;
  vertexCount: number;
  meshCount: number;
  boneCount: number;
  materialCount: number;
  textureCount: number;
  morphTargetCount: number;
  morphTargetNames: string[];
  animationClips: Array<{ name: string; durationSec: number }>;
  /** World-space bounding box size in meters (rest pose). */
  sizeMeters: [number, number, number];
  heightMeters: number;
  joints: JointInventoryEntry[];
  grade: ExternalCompatGrade;
  gradeReasons: string[];
  matchedBones: string[];
  missingBones: string[];
  extraBoneCount: number;
  ibmPresent: boolean;
  ibmMaxDeviationMm: number | null;
  poseCapable: boolean;
  /** True only when the model carries native J-Genesis (MPFB) morph sculpt data. */
  sculptCapable: boolean;
  /** Per-capability verdicts (V2.0 §5); replaces any blanket editability label. */
  capabilities: CapabilityEntry[];
  loadTimeMs: number;
}

export type CapabilityStatus = 'full' | 'partial' | 'calibration' | 'unsupported';

export interface CapabilityEntry {
  id: string;
  label: string;
  status: CapabilityStatus;
  note: string;
}

export const CAPABILITY_STATUS_LABELS: Record<CapabilityStatus, string> = {
  full: '完整支援',
  partial: '部分支援',
  calibration: '需要校準',
  unsupported: '尚未支援',
};

/**
 * Per-capability analysis (V2.0 §5). Every capability is judged on its own
 * evidence — an external model is never blanket-labelled "not sculptable":
 * skeleton-proportion sculpting (Phase A) and weight-based local sculpting
 * (Phase B) work on the model's own skeleton even without native morph data.
 */
export function analyzeCapabilities(input: {
  grade: ExternalCompatGrade;
  boneCount: number;
  hasSkinnedMesh: boolean;
  morphTargetCount: number;
  animationClipCount: number;
  materialCount: number;
  ibmConsistent: boolean;
}): CapabilityEntry[] {
  const poseGrade = input.grade === 'A' || input.grade === 'B';
  const hetero = input.grade === 'C';
  return [
    {
      id: 'mesh',
      label: '網格資料',
      status: 'full',
      note: '原始幾何完整保留，不合併、不降面數。',
    },
    {
      id: 'skeleton',
      label: '骨架辨識',
      status: poseGrade ? 'full' : hetero ? 'calibration' : 'unsupported',
      note: poseGrade
        ? '骨骼名稱、階層與綁定矩陣通過檢核。'
        : hetero
          ? '骨架存在但與標準骨架有差異，需手動映射後才能完整控制。'
          : '未偵測到可用骨架。',
    },
    {
      id: 'pose',
      label: '姿勢控制',
      status: poseGrade ? 'full' : hetero ? 'calibration' : 'unsupported',
      note: poseGrade
        ? 'FK、姿勢庫、.jpose、鏡像皆可驅動模型自身骨骼。'
        : hetero
          ? '完成骨骼映射校準後可啟用（映射 UI 列後續階段）。'
          : '無可用骨架，僅靜態展示。',
    },
    {
      id: 'proportions',
      label: '骨架比例塑形',
      status: poseGrade ? 'full' : hetero ? 'calibration' : 'unsupported',
      note: poseGrade
        ? '依規格 §7.1 開放全部位比例調整，自原始綁定重算。'
        : hetero
          ? '需先完成骨骼映射校準。'
          : '無骨架可供比例調整。',
    },
    {
      id: 'localSculpt',
      label: '局部網格塑形',
      status: input.hasSkinnedMesh ? (poseGrade ? 'full' : 'partial') : 'unsupported',
      note: input.hasSkinnedMesh
        ? '以模型自身 Skin Weight 自動分區做徑向形變（外觀模擬）。'
        : '無蒙皮網格，無法以權重分區形變。',
    },
    {
      id: 'morphTargets',
      label: 'Morph 表情資料',
      status: input.morphTargetCount > 0 ? 'partial' : 'unsupported',
      note:
        input.morphTargetCount > 0
          ? `偵測到 ${input.morphTargetCount} 組 Morph Target，資料保留；表情編輯 UI 列後續階段（H）。`
          : '模型未攜帶 Morph Target。',
    },
    {
      id: 'materials',
      label: '材質編輯',
      status: input.materialCount > 0 ? 'full' : 'unsupported',
      note: '可逐材質調整顏色、粗糙度、金屬度、發光與顯隱，並一鍵還原原始值。',
    },
    {
      id: 'animation',
      label: '動畫播放',
      status: 'unsupported',
      note:
        input.animationClipCount > 0
          ? `偵測到 ${input.animationClipCount} 段內嵌動畫，資料保留；播放功能列後續階段（I）。`
          : '模型未攜帶內嵌動畫；播放功能列後續階段（I）。',
    },
    {
      id: 'exchangeData',
      label: 'J-Genesis 交換資料',
      status: 'unsupported',
      note: '未偵測到 JGENESIS_MODEL_SPEC 交換資料；通用編輯與手動校準仍可使用。',
    },
  ];
}

export interface ExternalModelMeta {
  displayName: string;
  fileName: string;
  format: 'GLB' | 'GLTF';
  byteLength: number;
  animationClips?: Array<{ name: string; durationSec: number }>;
  loadTimeMs?: number;
}

const _tmpMat = new THREE.Matrix4();
const _identMat = new THREE.Matrix4();

function measureIbmDeviation(root: THREE.Object3D, skeletons: THREE.Skeleton[]): number | null {
  if (skeletons.length === 0) return null;
  root.updateMatrixWorld(true);
  let maxDev = 0;
  let measured = false;
  for (const skel of skeletons) {
    for (let i = 0; i < skel.bones.length; i++) {
      const inv = skel.boneInverses[i];
      if (!inv) continue;
      _tmpMat.copy(skel.bones[i].matrixWorld).multiply(inv);
      const e = _tmpMat.elements;
      const ie = _identMat.elements;
      let dev = 0;
      for (let k = 0; k < 16; k++) dev = Math.max(dev, Math.abs(e[k] - ie[k]));
      // Translation column deviation in mm dominates the sanity signal.
      const transMm = Math.hypot(e[12], e[13], e[14]) * 1000;
      maxDev = Math.max(maxDev, transMm, dev * 100);
      measured = true;
    }
  }
  return measured ? maxDev : null;
}

/**
 * Full inventory + grading of a loaded glTF scene. Call before the scene is
 * added to any transformed parent so world matrices reflect the bind pose.
 */
export function analyzeExternalModel(sceneRoot: THREE.Object3D, meta: ExternalModelMeta): ExternalModelInfo {
  sceneRoot.updateMatrixWorld(true);

  const bonesByName = new Map<string, THREE.Bone>();
  const skeletons: THREE.Skeleton[] = [];
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let triangleCount = 0;
  let vertexCount = 0;
  let meshCount = 0;
  let morphTargetCount = 0;
  const morphNames = new Set<string>();
  let hasSkinnedMesh = false;

  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      if (!bonesByName.has(bone.name)) bonesByName.set(bone.name, bone);
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    if (pos) {
      vertexCount += pos.count;
      triangleCount += Math.round((geo.getIndex() ? geo.getIndex()!.count : pos.count) / 3);
    }
    const matList = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of matList) {
      materials.add(m);
      for (const key of Object.keys(m)) {
        const v = (m as unknown as Record<string, unknown>)[key];
        if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
      }
    }
    const morphs = geo.morphAttributes?.position?.length ?? 0;
    if (morphs > 0) {
      morphTargetCount += morphs;
      const dict = (mesh as THREE.SkinnedMesh).morphTargetDictionary;
      if (dict) for (const n of Object.keys(dict)) morphNames.add(n);
    }
    const skinned = mesh as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      if (!skeletons.includes(skinned.skeleton)) skeletons.push(skinned.skeleton);
      if (skinned.geometry.getAttribute('skinIndex') && skinned.geometry.getAttribute('skinWeight')) {
        hasSkinnedMesh = true;
      }
    }
  });

  // Weighted vertex counts per bone (proves which bones actually drive geometry).
  const weighted = new Map<string, number>();
  sceneRoot.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh;
    if (!skinned.isSkinnedMesh || !skinned.skeleton) return;
    const geo = skinned.geometry;
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    if (!si || !sw) return;
    for (let v = 0; v < si.count; v++) {
      for (let k = 0; k < 4; k++) {
        if (sw.getComponent(v, k) > 0.001) {
          const bone = skinned.skeleton.bones[si.getComponent(v, k)];
          if (bone) weighted.set(bone.name, (weighted.get(bone.name) ?? 0) + 1);
        }
      }
    }
  });

  const joints: JointInventoryEntry[] = [];
  const parentByJoint: Record<string, string | null> = {};
  for (const skel of skeletons) {
    for (const bone of skel.bones) {
      if (joints.some((j) => j.name === bone.name)) continue;
      // Hierarchy is judged by the nearest ANCESTOR JOINT: wrapper groups
      // (e.g. a "HumanRoot" node above the Root bone) are not joints.
      let ancestor: THREE.Object3D | null = bone.parent;
      let nearestJoint: THREE.Bone | null = null;
      while (ancestor) {
        if ((ancestor as THREE.Bone).isBone) {
          nearestJoint = ancestor as THREE.Bone;
          break;
        }
        ancestor = ancestor.parent;
      }
      const parentIsJoint = Boolean(bone.parent && (bone.parent as THREE.Bone).isBone);
      const parentName = nearestJoint ? nearestJoint.name : null;
      parentByJoint[bone.name] = parentName;
      joints.push({
        name: bone.name,
        parentName,
        parentIsJoint,
        restLocalPosition: [+bone.position.x.toFixed(6), +bone.position.y.toFixed(6), +bone.position.z.toFixed(6)],
        restRotationIdentity:
          Math.abs(bone.quaternion.x) < 1e-5 &&
          Math.abs(bone.quaternion.y) < 1e-5 &&
          Math.abs(bone.quaternion.z) < 1e-5 &&
          Math.abs(Math.abs(bone.quaternion.w) - 1) < 1e-5,
        weightedVertexCount: weighted.get(bone.name) ?? 0,
      });
    }
  }

  const ibmPresent = skeletons.some((s) => s.boneInverses && s.boneInverses.length === s.bones.length);
  const ibmMaxDeviationMm = ibmPresent ? measureIbmDeviation(sceneRoot, skeletons) : null;

  const graded = gradeSkeleton({
    jointNames: joints.map((j) => j.name),
    parentByJoint,
    ibmPresent,
    ibmMaxDeviationMm,
    hasSkinnedMesh,
  });

  const box = new THREE.Box3().setFromObject(sceneRoot);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) box.getSize(size);

  return {
    displayName: meta.displayName,
    fileName: meta.fileName,
    format: meta.format,
    byteLength: meta.byteLength,
    triangleCount,
    vertexCount,
    meshCount,
    boneCount: joints.length,
    materialCount: materials.size,
    textureCount: textures.size,
    morphTargetCount,
    morphTargetNames: [...morphNames],
    animationClips: meta.animationClips ?? [],
    sizeMeters: [+size.x.toFixed(3), +size.y.toFixed(3), +size.z.toFixed(3)],
    heightMeters: +size.y.toFixed(3),
    joints,
    grade: graded.grade,
    gradeReasons: graded.reasons,
    matchedBones: graded.matchedBones,
    missingBones: graded.missingBones,
    extraBoneCount: joints.filter((j) => !STANDARD_BONE_NAMES.includes(j.name)).length,
    ibmPresent,
    ibmMaxDeviationMm: ibmMaxDeviationMm !== null ? +ibmMaxDeviationMm.toFixed(3) : null,
    poseCapable: graded.grade === 'A' || graded.grade === 'B',
    sculptCapable: false,
    capabilities: analyzeCapabilities({
      grade: graded.grade,
      boneCount: joints.length,
      hasSkinnedMesh,
      morphTargetCount,
      animationClipCount: (meta.animationClips ?? []).length,
      materialCount: materials.size,
      ibmConsistent: ibmPresent && ibmMaxDeviationMm !== null && ibmMaxDeviationMm <= IBM_TOLERANCE_MM,
    }),
    loadTimeMs: Math.round(meta.loadTimeMs ?? 0),
  };
}

/**
 * Builds the minimal TemplateManifest the existing pose math (jointDegToQuaternion,
 * handSolver digit bases, twist segments) needs, sourced from the imported
 * model's OWN rest local positions — so finger curl bases and twist axes follow
 * the imported skeleton, not the built-in human's proportions.
 */
export function buildVirtualManifest(
  info: ExternalModelInfo,
  restLocalPositions: Record<string, [number, number, number]>
): TemplateManifest {
  const partial = {
    templateId: `external-${info.fileName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
    templateVersion: '1.0.0',
    displayName: info.displayName,
    assetPath: info.fileName,
    source: {
      repository: 'external-import',
      commit: '',
      license: 'user-provided',
      rig: 'jg-human-rig',
      weights: 'original',
    },
    units: 'meters',
    axes: { up: '+Y', front: '+Z', characterLeft: '+X', handedness: 'right' },
    heightMeters: info.heightMeters || 1.74,
    meshes: [],
    morphTargetNames: info.morphTargetNames,
    shapeControls: {},
    poseControls: {},
    skeleton: {
      rigId: 'jg-human-rig',
      rigVersion: '2.0.0',
      boneCount: info.boneCount,
      bones: info.joints.map((j) => j.name),
      restLocalPositions,
      morphJointLocalOffsets: {},
    },
    landmarks: {},
  };
  return partial as unknown as TemplateManifest;
}

/** Neutral PoseDomain used as the starting pose for imported models. */
export function createExternalPoseDomain(): PoseDomain {
  return {
    version: 1,
    mode: 'realistic',
    rigId: 'jg-human-rig',
    rigVersion: '2.0.0',
    joints: { rightElbowDeg: 0, rightIndexPipDeg: 0 },
    boneRotations: {},
    rootPosition: [0, 0, 0],
    rootRotation: [0, 0, 0],
    pelvisOffset: [0, 0, 0],
    jointLocks: {},
    symmetryEnabled: true,
  };
}
