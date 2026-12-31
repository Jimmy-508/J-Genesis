import * as THREE from 'three';
import { getSculptNeutralValue } from './sculptSchema';
import {
  accumulateMpfbMorphs,
  type LoadedMpfbMorphPack,
  type LoadedPrototypeVmap,
} from './mpfbMorphPack';
import type { TemplateManifest } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-7) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(dist: number, sigma: number): number {
  const s = dist / Math.max(1e-5, sigma);
  return Math.exp(-0.5 * s * s);
}

interface LimbSeg {
  start: THREE.Vector3;
  end: THREE.Vector3;
  dir: THREE.Vector3;
  len: number;
  lat: THREE.Vector3;
  ant: THREE.Vector3;
}

function makeSeg(a: THREE.Vector3, b: THREE.Vector3, refAnt: THREE.Vector3): LimbSeg {
  const dir = b.clone().sub(a);
  const len = Math.max(1e-4, dir.length());
  dir.divideScalar(len);
  const ant = refAnt.clone().addScaledVector(dir, -refAnt.dot(dir));
  if (ant.lengthSq() < 1e-5) ant.set(0, 0, 1);
  ant.normalize();
  const lat = new THREE.Vector3().crossVectors(dir, ant).normalize();
  return { start: a.clone(), end: b.clone(), dir, len, lat, ant };
}

interface RegionWeights {
  head: Float32Array;
  neck: Float32Array;
  torso: Float32Array;
  armL: Float32Array;
  armR: Float32Array;
  handL: Float32Array;
  handR: Float32Array;
  fingerL: Float32Array;
  fingerR: Float32Array;
  legL: Float32Array;
  legR: Float32Array;
  footL: Float32Array;
  footR: Float32Array;
}

interface CachedMeshRest {
  mesh: THREE.SkinnedMesh;
  name: string;
  restPos: Float32Array;
  weights: RegionWeights;
  isBody: boolean;
}

interface Landmarks {
  height: number;
  minY: number;
  maxY: number;
  footY: number;
  kneeY: number;
  hipY: number;
  pelvisY: number;
  waistY: number;
  chestY: number;
  shoulderY: number;
  neckY: number;
  headY: number;
  headCenter: THREE.Vector3;
  eyeL: THREE.Vector3;
  eyeR: THREE.Vector3;
  noseTip: THREE.Vector3;
  mouthCenter: THREE.Vector3;
  earL: THREE.Vector3;
  earR: THREE.Vector3;
  chinPos: THREE.Vector3;
  shoulderL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  shHalfWidth: number;
  hipHalfWidth: number;
  upperArmL: LimbSeg;
  upperArmR: LimbSeg;
  lowerArmL: LimbSeg;
  lowerArmR: LimbSeg;
  handL: LimbSeg;
  handR: LimbSeg;
  thighL: LimbSeg;
  thighR: LimbSeg;
  calfL: LimbSeg;
  calfR: LimbSeg;
}

export interface SculptApplyResult {
  changed: boolean;
  /** Adaptive thickness multiplier for Phase 2.2 Hand Collision Solver */
  palmThicknessScale: number;
  /** Updated rest local bone positions (after parametric + MPFB2 morph deformation) */
  sculptedBoneLocalPos: Record<string, [number, number, number]>;
  /** Effective muscle normal-map strength (automatically softened as bodyFat rises!) */
  effectiveMuscleNormalStrength: number;
  /** Live head scale & offset relative to rest head bone so modular hairstyles stay locked to skull */
  headFitScale: [number, number, number];
  headFitOffset: [number, number, number];
  /** Live face sphere center in world/model space (for Phase 3.8 face-specific normal softening) */
  faceCenterWorld: [number, number, number];
}

const HEAD_BONES = new Set(['head']);
const NECK_BONES = new Set(['neck_01']);
const TORSO_BONES = new Set(['Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']);
const ARM_L_BONES = new Set(['upperarm_l', 'upperarm_twist_l', 'lowerarm_l', 'lowerarm_twist_l']);
const ARM_R_BONES = new Set(['upperarm_r', 'upperarm_twist_r', 'lowerarm_r', 'lowerarm_twist_r']);
const HAND_L_BONES = new Set(['hand_l']);
const HAND_R_BONES = new Set(['hand_r']);
const LEG_L_BONES = new Set(['thigh_l', 'calf_l']);
const LEG_R_BONES = new Set(['thigh_r', 'calf_r']);
const FOOT_L_BONES = new Set(['foot_l', 'ball_l']);
const FOOT_R_BONES = new Set(['foot_r', 'ball_r']);

function isFingerBone(name: string, side: 'l' | 'r'): boolean {
  return /^(thumb|index|middle|ring|pinky)_0[123]_/.test(name) && name.endsWith(`_${side}`);
}

/**
 * Hybrid Anatomical Sculpting Engine (Phase 3.4 – 3.6 Overhaul):
 *
 * Layer 1 (Primary): Applies 186 REAL artist-sculpted CC0-1.0 MPFB2 anatomical morph targets
 *   directly to the hm08 base vertex space (including true bilinear 4-corner Muscle x Fat
 *   interpolation so high body fat genuinely softens muscle contours!) and transfers exact
 *   deltas via `*.vmap.bin` to Body, Eyes, Eyelashes, MouthInterior, TShirt, Shorts + all 57
 *   skeleton joint centroids!
 *
 * Layer 2 (Secondary): Applies gentle, smooth C² anatomical proportioning ONLY for allometric
 *   `heightCm`, `headBodyRatio`, `sittingHeight`, L/R chest micro-bias, Adam's apple, palm
 *   dimensions, and fallback support on legacy templates without vmap.bin.
 */
export class ParametricSculptEngine {
  private readonly manifest: TemplateManifest;
  private readonly meshes: CachedMeshRest[] = [];
  private readonly restBoneWorldPos = new Map<string, THREE.Vector3>();
  private readonly boneParentName = new Map<string, string | null>();
  private readonly boneOrder: string[] = [];
  private readonly lm: Landmarks;
  private readonly morphPack: LoadedMpfbMorphPack | null;
  private readonly expressionPack: LoadedMpfbMorphPack | null;
  private readonly vmap: LoadedPrototypeVmap | null;
  private readonly hm08DeltaBuf = new Float32Array(19158 * 3);
  private readonly headSampleVerts: number[] = [];
  private readonly restHeadBox = { minX: -0.08, maxX: 0.08, minY: 1.50, maxY: 1.74, minZ: -0.06, maxZ: 0.14 };

  private lastSignature = '__INIT__';
  private lastResult: SculptApplyResult;

  constructor(
    manifest: TemplateManifest,
    meshesByName: Map<string, THREE.SkinnedMesh>,
    bonesByName: Map<string, THREE.Bone>,
    root: THREE.Group,
    morphPack: LoadedMpfbMorphPack | null = null,
    vmap: LoadedPrototypeVmap | null = null,
    expressionPack: LoadedMpfbMorphPack | null = null
  ) {
    this.manifest = manifest;
    this.morphPack = morphPack;
    this.expressionPack = expressionPack;
    this.vmap = vmap;
    root.updateMatrixWorld(true);

    // 1. Snapshot exact rest world positions & hierarchy of all bones
    const seen = new Set<string>();
    const visitBone = (b: THREE.Bone) => {
      if (seen.has(b.name)) return;
      seen.add(b.name);
      const p = new THREE.Vector3();
      b.getWorldPosition(p);
      this.restBoneWorldPos.set(b.name, p);
      const parent = b.parent && (b.parent as THREE.Bone).isBone ? (b.parent as THREE.Bone).name : null;
      this.boneParentName.set(b.name, parent);
      this.boneOrder.push(b.name);
      for (const ch of b.children) {
        if ((ch as THREE.Bone).isBone) visitBone(ch as THREE.Bone);
      }
    };
    const rootBone = bonesByName.get('Root');
    if (rootBone) visitBone(rootBone);
    for (const b of bonesByName.values()) visitBone(b);

    // 2. Snapshot exact rest vertex positions & skin-derived region weights
    for (const [name, mesh] of meshesByName.entries()) {
      const posAttr = mesh.geometry.getAttribute('position');
      if (!posAttr) continue;
      const count = posAttr.count;
      const restPos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        restPos[i * 3] = posAttr.getX(i);
        restPos[i * 3 + 1] = posAttr.getY(i);
        restPos[i * 3 + 2] = posAttr.getZ(i);
      }
      const weights = this.buildRegionWeights(mesh);
      this.meshes.push({
        mesh,
        name,
        restPos,
        weights,
        isBody: name === manifest.landmarks.bodyMesh,
      });
    }

    this.lm = this.extractLandmarks(meshesByName);

    // Record cranium vertices on Body so modular hairstyles track exact head bounding box
    const bodyCached = this.meshes.find((m) => m.isBody);
    if (bodyCached) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const n = bodyCached.restPos.length / 3;
      for (let i = 0; i < n; i++) {
        const y = bodyCached.restPos[i * 3 + 1];
        if (y > this.lm.headY + 0.01 && bodyCached.weights.head[i] > 0.7) {
          this.headSampleVerts.push(i);
          const x = bodyCached.restPos[i * 3];
          const z = bodyCached.restPos[i * 3 + 2];
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
      }
      if (Number.isFinite(minX)) {
        this.restHeadBox = { minX, maxX, minY, maxY, minZ, maxZ };
      }
    }

    const initLocal: Record<string, [number, number, number]> = {};
    for (const [bName, loc] of Object.entries(manifest.skeleton.restLocalPositions)) {
      initLocal[bName] = [loc[0], loc[1], loc[2]];
    }
    this.lastResult = {
      changed: false,
      palmThicknessScale: 1,
      sculptedBoneLocalPos: initLocal,
      effectiveMuscleNormalStrength: manifest.genderPreset === 'female' ? 0.16 : 0.35,
      headFitScale: [1, 1, 1],
      headFitOffset: [0, 0, 0],
      faceCenterWorld: [this.lm.headCenter.x, this.lm.headCenter.y - 0.01, this.lm.headCenter.z + 0.02],
    };
  }

  getLandmarks(): Landmarks {
    return this.lm;
  }

  private buildRegionWeights(mesh: THREE.SkinnedMesh): RegionWeights {
    const pos = mesh.geometry.getAttribute('position');
    const n = pos.count;
    const w: RegionWeights = {
      head: new Float32Array(n),
      neck: new Float32Array(n),
      torso: new Float32Array(n),
      armL: new Float32Array(n),
      armR: new Float32Array(n),
      handL: new Float32Array(n),
      handR: new Float32Array(n),
      fingerL: new Float32Array(n),
      fingerR: new Float32Array(n),
      legL: new Float32Array(n),
      legR: new Float32Array(n),
      footL: new Float32Array(n),
      footR: new Float32Array(n),
    };
    const skel = mesh.skeleton;
    const sIdx = mesh.geometry.getAttribute('skinIndex');
    const sWgt = mesh.geometry.getAttribute('skinWeight');
    if (!skel || !sIdx || !sWgt) {
      w.torso.fill(1);
      return w;
    }
    const bNames = skel.bones.map((b) => b.name);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const bi = sIdx.getComponent(i, k);
        const wt = sWgt.getComponent(i, k);
        if (wt <= 1e-5) continue;
        const bn = bNames[bi];
        if (!bn) continue;
        if (HEAD_BONES.has(bn)) w.head[i] += wt;
        else if (NECK_BONES.has(bn)) w.neck[i] += wt;
        else if (TORSO_BONES.has(bn)) w.torso[i] += wt;
        else if (ARM_L_BONES.has(bn)) w.armL[i] += wt;
        else if (ARM_R_BONES.has(bn)) w.armR[i] += wt;
        else if (HAND_L_BONES.has(bn)) w.handL[i] += wt;
        else if (HAND_R_BONES.has(bn)) w.handR[i] += wt;
        else if (isFingerBone(bn, 'l')) { w.handL[i] += wt; w.fingerL[i] += wt; }
        else if (isFingerBone(bn, 'r')) { w.handR[i] += wt; w.fingerR[i] += wt; }
        else if (LEG_L_BONES.has(bn)) w.legL[i] += wt;
        else if (LEG_R_BONES.has(bn)) w.legR[i] += wt;
        else if (FOOT_L_BONES.has(bn)) w.footL[i] += wt;
        else if (FOOT_R_BONES.has(bn)) w.footR[i] += wt;
        else w.torso[i] += wt;
      }
    }
    return w;
  }

  private getBoneWeightForPoint(boneName: string) {
    const out = {
      head: 0, neck: 0, torso: 0,
      armL: 0, armR: 0, handL: 0, handR: 0, fingerL: 0, fingerR: 0,
      legL: 0, legR: 0, footL: 0, footR: 0,
    };
    if (HEAD_BONES.has(boneName)) out.head = 1;
    else if (NECK_BONES.has(boneName)) out.neck = 1;
    else if (TORSO_BONES.has(boneName)) out.torso = 1;
    else if (ARM_L_BONES.has(boneName)) out.armL = 1;
    else if (ARM_R_BONES.has(boneName)) out.armR = 1;
    else if (HAND_L_BONES.has(boneName)) out.handL = 1;
    else if (HAND_R_BONES.has(boneName)) out.handR = 1;
    else if (isFingerBone(boneName, 'l')) { out.handL = 1; out.fingerL = 1; }
    else if (isFingerBone(boneName, 'r')) { out.handR = 1; out.fingerR = 1; }
    else if (LEG_L_BONES.has(boneName)) out.legL = 1;
    else if (LEG_R_BONES.has(boneName)) out.legR = 1;
    else if (FOOT_L_BONES.has(boneName)) out.footL = 1;
    else if (FOOT_R_BONES.has(boneName)) out.footR = 1;
    else out.torso = 1;
    return out;
  }

  private extractLandmarks(meshesByName: Map<string, THREE.SkinnedMesh>): Landmarks {
    const b = (name: string, fb: [number, number, number]): THREE.Vector3 =>
      (this.restBoneWorldPos.get(name) ?? new THREE.Vector3(fb[0], fb[1], fb[2])).clone();

    const bodyCached = this.meshes.find((m) => m.isBody);
    let minY = 0;
    let maxY = this.manifest.heightMeters;
    if (bodyCached) {
      minY = Infinity;
      maxY = -Infinity;
      const arr = bodyCached.restPos;
      for (let i = 1; i < arr.length; i += 3) {
        if (arr[i] < minY) minY = arr[i];
        if (arr[i] > maxY) maxY = arr[i];
      }
    }
    const height = Math.max(1.0, maxY - minY);
    const pelvis = b('pelvis', [0, height * 0.54, 0.01]);
    const spine2 = b('spine_02', [0, height * 0.65, -0.02]);
    const spine3 = b('spine_03', [0, height * 0.72, -0.01]);
    const neck = b('neck_01', [0, height * 0.85, 0.01]);
    const head = b('head', [0, height * 0.90, 0.03]);
    const shL = b('upperarm_l', [0.19, height * 0.81, -0.01]);
    const shR = b('upperarm_r', [-0.19, height * 0.81, -0.01]);
    const elL = b('lowerarm_l', [0.34, height * 0.65, -0.02]);
    const elR = b('lowerarm_r', [-0.34, height * 0.65, -0.02]);
    const wrL = b('hand_l', [0.47, height * 0.52, 0.01]);
    const wrR = b('hand_r', [-0.47, height * 0.52, 0.01]);
    const midL = b('middle_02_l', [wrL.x + 0.07, wrL.y - 0.09, wrL.z + 0.02]);
    const midR = b('middle_02_r', [wrR.x - 0.07, wrR.y - 0.09, wrR.z + 0.02]);
    const thL = b('thigh_l', [0.095, height * 0.51, 0.01]);
    const thR = b('thigh_r', [-0.095, height * 0.51, 0.01]);
    const knL = b('calf_l', [0.09, height * 0.28, 0.01]);
    const knR = b('calf_r', [-0.09, height * 0.28, 0.01]);
    const ftL = b('foot_l', [0.09, height * 0.045, -0.02]);
    const ftR = b('foot_r', [-0.09, height * 0.045, -0.02]);

    const eyeL = new THREE.Vector3(0.032, head.y + 0.045, head.z + 0.085);
    const eyeR = new THREE.Vector3(-0.032, head.y + 0.045, head.z + 0.085);
    const eyesMesh = meshesByName.get(this.manifest.landmarks.eyesMesh);
    if (eyesMesh && this.manifest.landmarks.leftEyeVertices.length > 0) {
      const pos = eyesMesh.geometry.getAttribute('position');
      eyeL.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.leftEyeVertices) {
        eyeL.x += pos.getX(vi); eyeL.y += pos.getY(vi); eyeL.z += pos.getZ(vi);
      }
      eyeL.divideScalar(this.manifest.landmarks.leftEyeVertices.length);
      eyeR.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.rightEyeVertices) {
        eyeR.x += pos.getX(vi); eyeR.y += pos.getY(vi); eyeR.z += pos.getZ(vi);
      }
      eyeR.divideScalar(this.manifest.landmarks.rightEyeVertices.length);
    }

    const noseTip = new THREE.Vector3(0, (eyeL.y + eyeR.y) * 0.5 - 0.032, Math.max(eyeL.z, eyeR.z) + 0.026);
    if (bodyCached && this.manifest.landmarks.noseTipVertex >= 0) {
      const vi = this.manifest.landmarks.noseTipVertex * 3;
      if (vi + 2 < bodyCached.restPos.length) {
        noseTip.set(bodyCached.restPos[vi], bodyCached.restPos[vi + 1], bodyCached.restPos[vi + 2]);
      }
    }

    const headCenter = new THREE.Vector3(0, (head.y + maxY) * 0.5 - 0.01, head.z + 0.01);
    const mouthCenter = new THREE.Vector3(0, noseTip.y - 0.032, noseTip.z - 0.018);
    const chinPos = new THREE.Vector3(0, mouthCenter.y - 0.034, mouthCenter.z - 0.008);
    const earL = new THREE.Vector3(0.078, (eyeL.y + noseTip.y) * 0.5, headCenter.z - 0.005);
    const earR = new THREE.Vector3(-0.078, (eyeR.y + noseTip.y) * 0.5, headCenter.z - 0.005);

    const refAnt = new THREE.Vector3(0, 0, 1);
    return {
      height, minY, maxY,
      footY: (ftL.y + ftR.y) * 0.5,
      kneeY: (knL.y + knR.y) * 0.5,
      hipY: (thL.y + thR.y) * 0.5,
      pelvisY: pelvis.y,
      waistY: (pelvis.y + spine2.y) * 0.5 + 0.02,
      chestY: (spine3.y + shL.y) * 0.5 - 0.01,
      shoulderY: (shL.y + shR.y) * 0.5,
      neckY: neck.y,
      headY: head.y,
      headCenter, eyeL, eyeR, noseTip, mouthCenter, earL, earR, chinPos,
      shoulderL: shL, shoulderR: shR,
      shHalfWidth: Math.max(0.12, (Math.abs(shL.x) + Math.abs(shR.x)) * 0.5),
      hipHalfWidth: Math.max(0.07, (Math.abs(thL.x) + Math.abs(thR.x)) * 0.5),
      upperArmL: makeSeg(shL, elL, refAnt),
      upperArmR: makeSeg(shR, elR, refAnt),
      lowerArmL: makeSeg(elL, wrL, refAnt),
      lowerArmR: makeSeg(elR, wrR, refAnt),
      handL: makeSeg(wrL, midL, refAnt),
      handR: makeSeg(wrR, midR, refAnt),
      thighL: makeSeg(thL, knL, refAnt),
      thighR: makeSeg(thR, knR, refAnt),
      calfL: makeSeg(knL, ftL, refAnt),
      calfR: makeSeg(knR, ftR, refAnt),
    };
  }

  /**
   * Maps our 113 declarative sculpt parameters cleanly onto the 186 official CC0-1.0 MPFB2
   * artist-sculpted anatomical morph targets!
   * Includes true bilinear 4-corner Muscle x Fat blending so high body fat naturally softens muscles.
   */
  private buildMpfbMorphWeights(d: (k: string) => number): Record<string, number> {
    const w: Record<string, number> = {};
    const addBi = (posKey: string, negKey: string, val: number, scale = 1.0) => {
      const s = val * scale;
      if (s > 1e-4) w[posKey] = (w[posKey] ?? 0) + s;
      else if (s < -1e-4) w[negKey] = (w[negKey] ?? 0) - s;
    };

    const isFemale = this.manifest.genderPreset === 'female';
    const g = isFemale ? 'female' : 'male';

    // ===== 1. TRUE BILINEAR 4-CORNER MUSCLE x BODY FAT ANATOMICAL BLENDING =====
    // Converts normalized muscle [-1..1] & fat [-1..1] to u, v in [0..1]
    const muscleMass = d('muscleMass');
    const muscleFullness = d('muscleFullness');
    const bodyFat = d('bodyFat');
    const subcutaneousFat = d('subcutaneousFat');
    const skeletalFrame = d('skeletalFrame');

    const u = clamp(0.5 + muscleMass * 0.48 + muscleFullness * 0.16, 0, 1);
    const v = clamp(0.5 + bodyFat * 0.48 + subcutaneousFat * 0.18, 0, 1);

    // Rest prototype baseline coordinates (male base is ~0.77M/0.23W; female base is ~0.66M/0.34W)
    const u0 = isFemale ? 0.62 : 0.72;
    const v0 = isFemale ? 0.38 : 0.28;

    if (Math.abs(u - 0.5) > 1e-3 || Math.abs(v - 0.5) > 1e-3) {
      // Shift cleanly from (u0, v0) toward requested (u, v) via exact bilinear corner difference!
      const c00 = (1 - u) * (1 - v) - (1 - u0) * (1 - v0);
      const c01 = (1 - u) * v - (1 - u0) * v0;
      const c10 = u * (1 - v) - u0 * (1 - v0);
      const c11 = u * v - u0 * v0;
      const gain = 0.88;
      w[`macro-${g}-minM-minW`] = c00 * gain;
      w[`macro-${g}-minM-maxW`] = c01 * gain;
      w[`macro-${g}-maxM-minW`] = c10 * gain;
      w[`macro-${g}-maxM-maxW`] = c11 * gain;
    }

    // Soften local sculpted muscle grooves smoothly as bodyFat rises (authentic anatomy!)
    const fatSoftenFactor = clamp(1 - Math.max(0, bodyFat * 0.7 + subcutaneousFat * 0.3) * 0.68, 0.28, 1.0);

    // ===== 2. TORSO, NECK, CHEST, BACK, ABDOMEN, PELVIS, HIPS =====
    addBi('neck-circ-incr', 'neck-circ-decr', d('neckThickness') + skeletalFrame * 0.25, 0.85);
    addBi('neck-height-incr', 'neck-height-decr', d('neckLength'), 0.85);
    addBi('chest-width-incr', 'chest-width-decr', d('chestWidth') + d('ribcageSize') * 0.45 + skeletalFrame * 0.35, 0.82);
    addBi('chest-depth-incr', 'chest-depth-decr', d('chestDepth') + d('ribcageSize') * 0.35 + skeletalFrame * 0.22, 0.82);
    addBi('torso-vert-incr', 'torso-vert-decr', d('torsoLength') + d('sittingHeight') * 0.45, 0.80);
    addBi('torso-vshape-incr', 'torso-vshape-decr', d('latissimus') * 0.75 - d('waistCurve') * 0.15 + d('waistCurve') * 0.35, 0.85);
    addBi('pec-muscle-incr', 'pec-muscle-decr', (d('pecThickness') + d('pecWidth') * 0.45 + muscleFullness * 0.3) * fatSoftenFactor, 0.90);
    // JG original definition morphs (procedurally authored — scripts/build-jg-custom-morphs.py).
    // Single signed targets: negative weights honestly soften the definition (same
    // signed pattern as 'eyebrow-fwd' below), so no fake counterpart target is needed.
    // EXCEPTION — the two groove keys (abs/pec separation) are ONE-SIDED: groove
    // depth is meaningless below neutral, and an inverted valley delta carves
    // ridges + moats that the crease system reads as folds, so groove lines
    // would appear at LOW settings. Jimmy's spec: separation 0..50 flattens
    // to nothing, depth grows only above neutral.
    const pecSepAmt = Math.max(0, d('pecSeparation')) * fatSoftenFactor;
    if (Math.abs(pecSepAmt) > 1e-4) w['jg-pec-define'] = (w['jg-pec-define'] ?? 0) + pecSepAmt * 1.10;
    addBi('dorsi-muscle-incr', 'dorsi-muscle-decr', (d('latissimus') * 0.7 + d('backThickness') * 0.65) * fatSoftenFactor, 0.90);
    addBi('waist-circ-incr', 'waist-circ-decr', d('waistWidth') * 0.75 + d('waistDepth') * 0.45 - d('waistCurve') * 0.55 + d('bellySize') * 0.45, 0.82);
    addBi('hips-circ-incr', 'hips-circ-decr', d('hipSize') * 0.75 + d('pelvisWidth') * 0.45, 0.82);
    addBi('hip-horiz-incr', 'hip-horiz-decr', d('pelvisWidth') * 0.70 + skeletalFrame * 0.30, 0.80);
    addBi('hip-depth-incr', 'hip-depth-decr', d('pelvisDepth') * 0.75 + d('gluteProjection') * 0.35, 0.80);
    addBi('buttocks-vol-incr', 'buttocks-vol-decr', d('gluteProjection') * 0.85 + d('hipSize') * 0.35, 0.88);
    addBi('stomach-tone-incr', 'stomach-tone-decr', (d('absDefinition') * 0.75 + d('muscleDefinition') * 0.35) * fatSoftenFactor - d('bellySize') * 0.45, 0.88);
    if (d('bellyProtrusion') > 0.01) w['stomach-protrude-incr'] = d('bellyProtrusion') * 0.48;
    addBi('pelvis-tone-incr', 'pelvis-tone-decr', (d('obliques') * 0.6 + d('absDefinition') * 0.35) * fatSoftenFactor, 0.75);
    const absSepAmt = Math.max(0, d('absSeparation')) * fatSoftenFactor;
    if (Math.abs(absSepAmt) > 1e-4) w['jg-abs-define'] = (w['jg-abs-define'] ?? 0) + absSepAmt * 1.10;

    // Breast controls (real official CC0 MPFB2 breast targets!)
    addBi('breast-cup-incr', 'breast-cup-decr', d('breastSize'), isFemale ? 0.90 : 0.45);
    addBi('breast-firm-incr', 'breast-firm-decr', d('breastShape'), 0.80);
    addBi('breast-up', 'breast-down', d('breastHeight'), 0.85);
    addBi('breast-dist-incr', 'breast-dist-decr', d('breastSpacing'), 0.85);
    addBi('breast-point-incr', 'breast-point-decr', d('breastShape') * 0.45 + d('breastSize') * 0.25, 0.65);

    // ===== 3. ARMS, HANDS, LEGS, FEET =====
    addBi('deltoid-muscle-incr', 'deltoid-muscle-decr', (d('deltoids') * 0.85 + d('shoulderThickness') * 0.45 + muscleFullness * 0.25) * fatSoftenFactor, 0.92);
    addBi('upperarm-muscle-incr', 'upperarm-muscle-decr', (d('biceps') * 0.55 + d('triceps') * 0.55 + muscleFullness * 0.3) * fatSoftenFactor, 0.92);
    addBi('upperarm-fat-incr', 'upperarm-fat-decr', bodyFat * 0.4 + subcutaneousFat * 0.35, 0.65);
    addBi('lowerarm-muscle-incr', 'lowerarm-muscle-decr', (d('forearmThickness') * 0.85 + muscleFullness * 0.25) * fatSoftenFactor, 0.90);
    addBi('upperarm-len-incr', 'upperarm-len-decr', d('upperArmLength') + d('armLength') * 0.65, 0.85);
    addBi('lowerarm-len-incr', 'lowerarm-len-decr', d('forearmLength') + d('armLength') * 0.65, 0.85);
    addBi('wrist-circ-incr', 'wrist-circ-decr', d('wristThickness') + skeletalFrame * 0.35, 0.88);
    addBi('hand-scale-incr', 'hand-scale-decr', d('handSize'), 0.88);
    addBi('finger-len-incr', 'finger-len-decr', d('fingerLength'), 0.88);
    addBi('finger-diam-incr', 'finger-diam-decr', d('fingerThickness'), 0.85);

    addBi('thigh-muscle-incr', 'thigh-muscle-decr', (d('thighMuscle') * 0.9 + muscleFullness * 0.25) * fatSoftenFactor, 0.92);
    addBi('thigh-circ-incr', 'thigh-circ-decr', d('thighThickness') * 0.85, 0.82);
    addBi('thigh-len-incr', 'thigh-len-decr', d('thighLength') - d('sittingHeight') * 0.42, 0.85);
    addBi('calf-muscle-incr', 'calf-muscle-decr', (d('calfMuscle') * 0.9 + muscleFullness * 0.25) * fatSoftenFactor, 0.92);
    addBi('calf-circ-incr', 'calf-circ-decr', d('calfThickness') * 0.85, 0.82);
    addBi('calf-len-incr', 'calf-len-decr', d('calfLength') - d('sittingHeight') * 0.42, 0.85);
    addBi('ankle-circ-incr', 'ankle-circ-decr', d('ankleThickness') + skeletalFrame * 0.35, 0.85);
    addBi('foot-scale-incr', 'foot-scale-decr', d('footSize'), 0.85);
    addBi('foot-depth-incr', 'foot-depth-decr', d('footLength'), 0.85);
    addBi('foot-horiz-incr', 'foot-horiz-decr', d('footWidth'), 0.85);

    // ===== 4. ALL 48 STATIC FACIAL SCULPTING PARAMS (100% REAL ARTIST-SCULPTED MPFB2 TARGETS!) =====
    addBi('head-horiz-incr', 'head-horiz-decr', d('headWidth'), 1.25);
    addBi('head-vert-incr', 'head-vert-decr', d('headHeight'), 1.20);
    addBi('head-depth-incr', 'head-depth-decr', d('craniumDepth'), 1.15);
    addBi('forehead-vert-incr', 'forehead-vert-decr', d('foreheadHeight'), 1.15);
    addBi('forehead-fwd', 'forehead-back', d('foreheadProtrusion'), 1.20);

    addBi('cheek-up', 'cheek-down', d('cheekboneHeight'), 1.25);
    addBi('cheek-bones-incr', 'cheek-bones-decr', d('cheekboneWidth'), 1.25);
    addBi('cheek-vol-incr', 'cheek-vol-decr', d('cheekFullness') - d('cheekHollow') * 0.65 + bodyFat * 0.30, 1.15);
    if (d('cheekHollow') > 0.01) w['cheek-inner-decr'] = d('cheekHollow') * 1.10;

    addBi('jaw-bones-incr', 'jaw-bones-decr', d('jawWidth'), 1.35);
    addBi('jaw-drop-incr', 'jaw-drop-decr', d('jawAngle'), 1.25);
    // JG original jaw definition morphs (signed single targets, as above)
    const jawSharpAmt = d('jawAngleSharp');
    if (Math.abs(jawSharpAmt) > 1e-4) w['jg-jaw-angle-sharp'] = (w['jg-jaw-angle-sharp'] ?? 0) + jawSharpAmt * 1.15;
    const jawlineAmt = d('jawlineDefine');
    if (Math.abs(jawlineAmt) > 1e-4) w['jg-jawline-define'] = (w['jg-jawline-define'] ?? 0) + jawlineAmt * 1.15;
    addBi('chin-height-incr', 'chin-height-decr', d('chinLength'), 1.30);
    addBi('chin-width-incr', 'chin-width-decr', d('chinWidth'), 1.30);
    addBi('chin-prom-incr', 'chin-prom-decr', d('chinProtrusion'), 1.25);

    addBi('eye-scale-incr', 'eye-scale-decr', d('eyeSize') + d('eyeWidth') * 0.45, 1.20);
    addBi('eye-height-incr', 'eye-height-decr', d('eyeHeight'), 1.20);
    addBi('eye-corner-up', 'eye-corner-down', d('eyeAngle'), 1.30);
    addBi('eye-socket-in', 'eye-socket-out', d('eyeSocketDepth'), 1.20);
    addBi('eyefold-down', 'eyefold-up', d('eyelidThickness'), 1.15);
    addBi('eyefold-concave', 'eyefold-convex', d('doubleEyelid'), 1.20);

    // Eyebrows (REAL MPFB2 eyebrow targets — shipped in the pack but never wired until now!)
    // 'eyebrow-fwd' has no '-back' counterpart target; accumulateMpfbMorphs accepts negative
    // weights, so this single target honestly drives protrusion (+) AND recession (−).
    const browFwdAmt = d('browProtrusion');
    if (Math.abs(browFwdAmt) > 1e-4) w['eyebrow-fwd'] = (w['eyebrow-fwd'] ?? 0) + browFwdAmt * 1.25;
    addBi('eyebrow-up', 'eyebrow-down', d('browHeight'), 1.20);
    addBi('eyebrow-angle-up', 'eyebrow-angle-down', d('browAngle'), 1.30);
    // JG original brow ridge: browProtrusion moves the whole brow forward; this one
    // carves the ridge ledge profile (signed single target, as above).
    const browRidgeAmt = d('browRidge');
    if (Math.abs(browRidgeAmt) > 1e-4) w['jg-brow-ridge'] = (w['jg-brow-ridge'] ?? 0) + browRidgeAmt * 1.20;

    addBi('nose-horiz-incr', 'nose-horiz-decr', d('noseSize') * 0.55 + d('noseWingWidth') * 0.45, 1.20);
    addBi('nose-vert-incr', 'nose-vert-decr', d('noseSize') * 0.65, 1.20);
    addBi('nose-up', 'nose-down', d('noseHeightPos'), 1.20);
    addBi('nose-bridge-incr', 'nose-bridge-decr', d('noseBridgeHeight'), 1.30);
    addBi('nose-width1-incr', 'nose-width1-decr', d('noseBridgeWidth'), 1.25);
    addBi('nose-wing-incr', 'nose-wing-decr', d('noseWingSize'), 1.25);
    addBi('nose-nostril-incr', 'nose-nostril-decr', d('noseWingWidth'), 1.25);
    addBi('nose-point-up', 'nose-point-down', d('noseTipAngle'), 1.25);

    addBi('mouth-horiz-incr', 'mouth-horiz-decr', d('mouthSize'), 1.25);
    addBi('mouth-up', 'mouth-down', d('mouthHeightPos'), 1.15);
    addBi('upperlip-vol-incr', 'upperlip-vol-decr', d('lipThickness') * 0.65 + d('upperLipThickness') * 0.75, 1.25);
    addBi('lowerlip-vol-incr', 'lowerlip-vol-decr', d('lipThickness') * 0.65 + d('lowerLipThickness') * 0.75, 1.25);
    addBi('mouth-angle-up', 'mouth-angle-down', d('mouthCornerPos'), 1.20);
    addBi('mouth-fwd', 'mouth-back', d('mouthProtrusion'), 1.15);
    // Cupid's bow & philtrum ship as '-incr'-only targets (same one-sided pattern as stomach-protrude above)
    if (d('cupidBow') > 0.01) w['mouth-cupid-incr'] = d('cupidBow') * 1.20;
    if (d('philtrumDepth') > 0.01) w['mouth-philtrum-incr'] = d('philtrumDepth') * 1.20;

    addBi('ear-scale-incr', 'ear-scale-decr', d('earSize'), 1.15);
    addBi('ear-up', 'ear-down', d('earHeightPos'), 1.15);
    addBi('ear-rot-fwd', 'ear-rot-back', d('earAngle'), 1.15);
    addBi('ear-lobe-incr', 'ear-lobe-decr', d('earlobeLength'), 1.15);
    addBi('ear-flap-incr', 'ear-flap-decr', d('earProtrusion'), 1.15);

    return w;
  }

  applySculpt(
    sculpt: Record<string, number> | undefined,
    bonesByName: Map<string, THREE.Bone>,
    expressionWeights?: Record<string, number>
  ): SculptApplyResult {
    const entries = sculpt
      ? Object.entries(sculpt)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
          .sort((a, b) => a[0].localeCompare(b[0]))
      : [];
    const exprEntries = expressionWeights
      ? Object.entries(expressionWeights)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > 1e-4)
          .sort((a, b) => a[0].localeCompare(b[0]))
      : [];
    const hasExpression = exprEntries.length > 0;
    const sig =
      entries.map(([k, v]) => `${k}:${v.toFixed(2)}`).join('|') +
      '§' +
      exprEntries.map(([k, v]) => `${k}:${v.toFixed(3)}`).join('|');
    if (sig === this.lastSignature) {
      return { ...this.lastResult, changed: false };
    }
    this.lastSignature = sig;

    const raw = (k: string): number => {
      const v = sculpt?.[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : getSculptNeutralValue(k, this.manifest);
    };
    const d = (k: string): number => clamp((raw(k) - 50) / 50, -1, 1);

    const baseHeightCm = this.manifest.heightMeters * 100;
    const targetHeightCm = raw('heightCm');
    const heightRequested = Math.abs(targetHeightCm - baseHeightCm) > 0.05;
    const hScale = clamp(targetHeightCm / Math.max(100, baseHeightCm), 0.78, 1.32);

    const muscleMass = d('muscleMass');
    const bodyFat = d('bodyFat');
    const muscleDefinition = d('muscleDefinition');
    const subcutaneousFat = d('subcutaneousFat');
    const fatSoften = clamp(1 - Math.max(0, bodyFat * 0.75 + subcutaneousFat * 0.35) * 0.85, 0.08, 1.0);
    const baseNormalM = this.manifest.genderPreset === 'female' ? 0.16 : 0.34;
    const effectiveMuscleNormalStrength = clamp(
      (baseNormalM + muscleDefinition * 0.38 + muscleMass * 0.22) * fatSoften,
      0.04,
      0.85
    );

    const headSize = d('headSize');
    const headBodyRatio = d('headBodyRatio');
    const trapezius = d('trapezius');
    const shoulderContour = d('shoulderContour');
    const adamsApple = d('adamsApple');
    const chestLeftBias = d('chestLeftBias');
    const chestRightBias = d('chestRightBias');
    const scapulaContour = d('scapulaContour');
    const backCurvature = d('backCurvature');
    const obliques = d('obliques');
    const palmLength = d('palmLength');
    const palmWidth = d('palmWidth');
    const palmThickness = d('palmThickness');
    const fingerLength = d('fingerLength');
    const fingerThickness = d('fingerThickness');
    const handSize = d('handSize');
    const gluteHeight = d('gluteHeight');

    // Check if completely neutral (an active expression forbids the
    // exact-rest fast path even when every sculpt param is neutral —
    // the expression layer must still be applied on top)
    const isNeutral = !hasExpression && (entries.length === 0 || (
      !heightRequested &&
      entries.every(([k, v]) => Math.abs(v - getSculptNeutralValue(k, this.manifest)) < 1e-4)
    ));

    if (isNeutral) {
      for (const m of this.meshes) {
        const pos = m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        (pos.array as Float32Array).set(m.restPos);
        pos.needsUpdate = true;
        m.mesh.geometry.computeVertexNormals();
      }
      const restLocal: Record<string, [number, number, number]> = {};
      for (const [bName, loc] of Object.entries(this.manifest.skeleton.restLocalPositions)) {
        restLocal[bName] = [loc[0], loc[1], loc[2]];
      }
      this.lastResult = {
        changed: true,
        palmThicknessScale: 1,
        sculptedBoneLocalPos: restLocal,
        effectiveMuscleNormalStrength,
        headFitScale: [1, 1, 1],
        headFitOffset: [0, 0, 0],
        faceCenterWorld: [this.lm.headCenter.x, this.lm.headCenter.y - 0.01, this.lm.headCenter.z + 0.02],
      };
      return this.lastResult;
    }

    const useRealMpfb = Boolean(this.morphPack && this.vmap);
    if (useRealMpfb) {
      const mpfbWeights = this.buildMpfbMorphWeights(d);
      accumulateMpfbMorphs(this.morphPack!, mpfbWeights, this.hm08DeltaBuf);
      // P5 expression layer: AU deltas from the separate expression pack,
      // accumulated ADDITIVELY into the same hm08 buffer (incremental over
      // the sculpted shape — zero weights contribute exactly zero delta).
      if (hasExpression && this.expressionPack) {
        accumulateMpfbMorphs(this.expressionPack, expressionWeights!, this.hm08DeltaBuf, false);
      }
    }

    const lm = this.lm;
    const headScaleUniform = 1 + headSize * 0.13 - headBodyRatio * 0.10;
    const hScaleXZ = Math.pow(hScale, 0.72);
    const hScaleHead = Math.pow(hScale, 0.45);
    const hasSubtlePost =
      heightRequested ||
      Math.abs(headSize) + Math.abs(headBodyRatio) + Math.abs(trapezius) + Math.abs(shoulderContour) +
      Math.abs(adamsApple) + Math.abs(chestLeftBias) + Math.abs(chestRightBias) + Math.abs(scapulaContour) +
      Math.abs(backCurvature) + Math.abs(obliques) + Math.abs(palmLength) + Math.abs(palmWidth) +
      Math.abs(palmThickness) + Math.abs(gluteHeight) > 1e-4;

    // Gentle secondary C² adjustment for non-MPFB2 sub-params & allometric heightCm
    const applySecondaryDeform = (
      xIn: number,
      yIn: number,
      zIn: number,
      x0: number,
      y0: number,
      z0: number,
      wHead: number,
      wNeck: number,
      wTorso: number,
      wHandL: number,
      wHandR: number,
      wFingerL: number,
      wFingerR: number,
      out: [number, number, number]
    ) => {
      let x = xIn;
      let y = yIn;
      let z = zIn;

      if (hasSubtlePost) {
        // Head size & head-to-body ratio around headCenter
        if (Math.abs(headScaleUniform - 1) > 1e-4 && (wHead > 1e-3 || y0 > lm.neckY)) {
          const hw = clamp(wHead + smoothstep(lm.neckY + 0.02, lm.headY + 0.02, y0) * 0.5, 0, 1);
          const s = (headScaleUniform - 1) * hw;
          x += (x - lm.headCenter.x) * s;
          y += (y - lm.headCenter.y) * s;
          z += (z - lm.headCenter.z) * s;
        }

        // Adam's apple
        if (Math.abs(adamsApple) > 1e-4 && (wNeck > 1e-3 || (y0 > lm.shoulderY && y0 < lm.headY)) && z0 > 0.02) {
          const aa = gauss(y0 - (lm.neckY - 0.014), 0.016) * gauss(x0, 0.016) * smoothstep(0.015, 0.055, z0);
          z += adamsApple * 0.009 * aa;
        }

        // Trapezius & shoulder slope contour
        if (Math.abs(trapezius) > 1e-4 || Math.abs(shoulderContour) > 1e-4) {
          const trapM = gauss(y0 - (lm.shoulderY + 0.028), 0.052) * smoothstep(0.03, 0.11, Math.abs(x0)) * smoothstep(lm.shHalfWidth + 0.04, lm.shHalfWidth - 0.04, Math.abs(x0));
          y += trapezius * 0.022 * trapM;
          const shEdge = gauss(y0 - lm.shoulderY, 0.060) * smoothstep(0.06, lm.shHalfWidth, Math.abs(x0));
          y += shoulderContour * 0.020 * shEdge;
        }

        // Independent L/R chest micro-bias
        if ((Math.abs(chestLeftBias) > 1e-4 || Math.abs(chestRightBias) > 1e-4) && wTorso > 0.1 && z0 > 0.01) {
          const sideBias = x0 >= 0 ? chestLeftBias : chestRightBias;
          const sideSign = x0 >= 0 ? 1 : -1;
          const bDist = Math.hypot((x0 - sideSign * 0.088) * 1.15, (y0 - (lm.chestY - 0.022)) * 1.25);
          z += sideBias * 0.018 * gauss(bDist, 0.072) * smoothstep(0.0, 0.05, z0) * wTorso;
        }

        // Scapula, back curvature, obliques, glute height
        if (Math.abs(scapulaContour) > 1e-4 && z0 < -0.02 && wTorso > 0.1) {
          const sm = gauss(y0 - (lm.shoulderY - 0.06), 0.060) * gauss(Math.abs(x0) - 0.085, 0.045) * smoothstep(0.0, -0.05, z0);
          z -= scapulaContour * 0.014 * sm * wTorso;
        }
        if (Math.abs(backCurvature) > 1e-4 && z0 < -0.01 && wTorso > 0.1) {
          z += backCurvature * 0.016 * gauss(y0 - lm.waistY, 0.10) * smoothstep(0.0, -0.04, z0) * wTorso;
        }
        if (Math.abs(obliques) > 1e-4 && wTorso > 0.1) {
          x += x0 * obliques * 0.055 * gauss(y0 - lm.waistY, 0.075) * wTorso;
        }
        if (Math.abs(gluteHeight) > 1e-4 && z0 < -0.01 && wTorso > 0.1) {
          y += gluteHeight * 0.022 * gauss(y0 - (lm.pelvisY - 0.055), 0.085) * smoothstep(0.0, -0.05, z0) * wTorso;
        }

        // Palm L/W/T local sculpt around wrist joint (strictly isolated to hand weights!)
        if (Math.abs(palmLength) + Math.abs(palmWidth) + Math.abs(palmThickness) > 1e-4) {
          const doHand = (wH: number, wF: number, ha: LimbSeg) => {
            if (wH < 1e-3) return;
            const hx = x0 - ha.start.x;
            const hy = y0 - ha.start.y;
            const hz = z0 - ha.start.z;
            const pLen = hx * ha.dir.x + hy * ha.dir.y + hz * ha.dir.z;
            const pAnt = hx * ha.ant.x + hy * ha.ant.y + hz * ha.ant.z;
            const pLat = hx * ha.lat.x + hy * ha.lat.y + hz * ha.lat.z;
            const pm = (1 - wF * 0.45) * wH;
            const dLen = pLen * palmLength * 0.14 * pm;
            const dAnt = pAnt * palmWidth * 0.16 * pm;
            const dLat = pLat * palmThickness * 0.20 * pm;
            x += ha.dir.x * dLen + ha.ant.x * dAnt + ha.lat.x * dLat;
            y += ha.dir.y * dLen + ha.ant.y * dAnt + ha.lat.y * dLat;
            z += ha.dir.z * dLen + ha.ant.z * dAnt + ha.lat.z * dLat;
          };
          doHand(wHandL, wFingerL, lm.handL);
          doHand(wHandR, wFingerR, lm.handR);
        }

        // Allometric heightCm scaling (proportional human anatomy, never flat Y stretch!)
        if (heightRequested) {
          const headW = clamp(wHead + smoothstep(lm.neckY + 0.01, lm.headY + 0.02, y0) * 0.5, 0, 1);
          const effXZ = hScaleXZ * (1 - headW) + hScaleHead * headW;
          x *= effXZ;
          z *= effXZ;
          y *= hScale;
        }
      }

      out[0] = x;
      out[1] = y;
      out[2] = z;
    };

    // Pass 1: Apply real MPFB2 sparse morph deltas + secondary deform across all meshes
    const tmp: [number, number, number] = [0, 0, 0];
    let bodyMinY = Infinity;
    let bodyMaxY = -Infinity;
    const deformedBuffers = new Map<string, Float32Array>();

    for (const m of this.meshes) {
      const rest = m.restPos;
      const n = rest.length / 3;
      const dst = new Float32Array(rest.length);
      const w = m.weights;
      const vm = useRealMpfb ? this.vmap!.meshes.get(m.name) : undefined;
      const hd = this.hm08DeltaBuf;

      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const x0 = rest[i3];
        const y0 = rest[i3 + 1];
        const z0 = rest[i3 + 2];
        let x = x0;
        let y = y0;
        let z = z0;

        if (vm && i < vm.count) {
          const a = vm.vi0[i] * 3;
          const b = vm.vi1[i] * 3;
          const c = vm.vi2[i] * 3;
          const wa = vm.w0[i];
          const wb = vm.w1[i];
          const wc = vm.w2[i];
          x += hd[a] * wa + hd[b] * wb + hd[c] * wc;
          y += hd[a + 1] * wa + hd[b + 1] * wb + hd[c + 1] * wc;
          z += hd[a + 2] * wa + hd[b + 2] * wb + hd[c + 2] * wc;
        }

        applySecondaryDeform(
          x, y, z, x0, y0, z0,
          w.head[i], w.neck[i], w.torso[i],
          w.handL[i], w.handR[i], w.fingerL[i], w.fingerR[i],
          tmp
        );
        dst[i3] = tmp[0];
        dst[i3 + 1] = tmp[1];
        dst[i3 + 2] = tmp[2];
        if (m.isBody) {
          if (tmp[1] < bodyMinY) bodyMinY = tmp[1];
          if (tmp[1] > bodyMaxY) bodyMaxY = tmp[1];
        }
      }
      deformedBuffers.set(m.name, dst);
    }

    const currentH = Math.max(0.5, bodyMaxY - bodyMinY);
    const fineHeightScale = heightRequested ? (targetHeightCm / 100) / currentH : 1.0;

    // Commit deformed positions, ground soles cleanly at Y = 0.000m, and recompute smooth normals
    let liveHeadMinX = Infinity, liveHeadMaxX = -Infinity;
    let liveHeadMinY = Infinity, liveHeadMaxY = -Infinity;
    let liveHeadMinZ = Infinity, liveHeadMaxZ = -Infinity;

    for (const m of this.meshes) {
      const dst = deformedBuffers.get(m.name)!;
      const n = dst.length / 3;
      for (let i = 0; i < n; i++) {
        dst[i * 3 + 1] = (dst[i * 3 + 1] - bodyMinY) * fineHeightScale;
      }
      if (m.isBody) {
        for (const hi of this.headSampleVerts) {
          const x = dst[hi * 3];
          const y = dst[hi * 3 + 1];
          const z = dst[hi * 3 + 2];
          if (x < liveHeadMinX) liveHeadMinX = x; if (x > liveHeadMaxX) liveHeadMaxX = x;
          if (y < liveHeadMinY) liveHeadMinY = y; if (y > liveHeadMaxY) liveHeadMaxY = y;
          if (z < liveHeadMinZ) liveHeadMinZ = z; if (z > liveHeadMaxZ) liveHeadMaxZ = z;
        }
      }
      const pos = m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      (pos.array as Float32Array).set(dst);
      pos.needsUpdate = true;
      m.mesh.geometry.computeVertexNormals();
    }

    // Pass 2: Refit ALL 57 skeleton bones via exact MPFB2 jointVertexGroups centroids + secondary deform!
    const newBoneWorld = new Map<string, THREE.Vector3>();
    const jvg = this.vmap?.jointVertexGroups ?? {};
    const hd = this.hm08DeltaBuf;

    for (const bName of this.boneOrder) {
      const restW = this.restBoneWorldPos.get(bName);
      if (!restW) continue;
      if (bName === 'Root') {
        newBoneWorld.set(bName, new THREE.Vector3(0, 0, 0));
        continue;
      }

      let dx = 0, dy = 0, dz = 0;
      const grp = useRealMpfb ? jvg[bName] : undefined;
      if (grp && grp.length > 0) {
        for (const vi of grp) {
          const i3 = vi * 3;
          dx += hd[i3]; dy += hd[i3 + 1]; dz += hd[i3 + 2];
        }
        dx /= grp.length; dy /= grp.length; dz /= grp.length;
      }

      const bw = this.getBoneWeightForPoint(bName);
      applySecondaryDeform(
        restW.x + dx, restW.y + dy, restW.z + dz,
        restW.x, restW.y, restW.z,
        bw.head, bw.neck, bw.torso,
        bw.handL, bw.handR, bw.fingerL, bw.fingerR,
        tmp
      );
      newBoneWorld.set(bName, new THREE.Vector3(tmp[0], (tmp[1] - bodyMinY) * fineHeightScale, tmp[2]));
    }

    // Recompute 4 progressive twist bones cleanly at exact midpoints of their parent & child bones
    const twistPairs: Array<[string, string, string]> = [
      ['upperarm_twist_l', 'upperarm_l', 'lowerarm_l'],
      ['upperarm_twist_r', 'upperarm_r', 'lowerarm_r'],
      ['lowerarm_twist_l', 'lowerarm_l', 'hand_l'],
      ['lowerarm_twist_r', 'lowerarm_r', 'hand_r'],
    ];
    for (const [tw, a, b] of twistPairs) {
      const pa = newBoneWorld.get(a);
      const pb = newBoneWorld.get(b);
      if (pa && pb && newBoneWorld.has(tw)) {
        newBoneWorld.set(tw, pa.clone().lerp(pb, 0.5));
      }
    }

    const sculptedBoneLocalPos: Record<string, [number, number, number]> = {};
    for (const bName of this.boneOrder) {
      const wPos = newBoneWorld.get(bName);
      if (!wPos) continue;
      const pName = this.boneParentName.get(bName);
      const pPos = pName ? newBoneWorld.get(pName) : null;
      if (pPos) {
        sculptedBoneLocalPos[bName] = [wPos.x - pPos.x, wPos.y - pPos.y, wPos.z - pPos.z];
      } else {
        const origLocal = this.manifest.skeleton.restLocalPositions[bName];
        sculptedBoneLocalPos[bName] = origLocal ? [origLocal[0], origLocal[1], origLocal[2]] : [wPos.x, wPos.y, wPos.z];
      }
      if (!bonesByName.has(bName)) delete sculptedBoneLocalPos[bName];
    }

    // Compute exact live head bounding box scale/offset relative to head bone for modular hairstyles
    let headFitScale: [number, number, number] = [1, 1, 1];
    let headFitOffset: [number, number, number] = [0, 0, 0];
    let faceCenterWorld: [number, number, number] = [this.lm.headCenter.x, this.lm.headCenter.y - 0.01, this.lm.headCenter.z + 0.02];
    const restHeadBone = this.restBoneWorldPos.get('head');
    const liveHeadBone = newBoneWorld.get('head');
    if (Number.isFinite(liveHeadMinX) && restHeadBone && liveHeadBone) {
      const rb = this.restHeadBox;
      const sx = clamp((liveHeadMaxX - liveHeadMinX) / Math.max(0.05, rb.maxX - rb.minX), 0.78, 1.32);
      const sy = clamp((liveHeadMaxY - liveHeadMinY) / Math.max(0.05, rb.maxY - rb.minY), 0.78, 1.32);
      const sz = clamp((liveHeadMaxZ - liveHeadMinZ) / Math.max(0.05, rb.maxZ - rb.minZ), 0.78, 1.32);
      headFitScale = [sx, sy, sz];
      const restRelCx = (rb.minX + rb.maxX) * 0.5 - restHeadBone.x;
      const restRelCy = (rb.minY + rb.maxY) * 0.5 - restHeadBone.y;
      const restRelCz = (rb.minZ + rb.maxZ) * 0.5 - restHeadBone.z;
      const liveRelCx = (liveHeadMinX + liveHeadMaxX) * 0.5 - liveHeadBone.x;
      const liveRelCy = (liveHeadMinY + liveHeadMaxY) * 0.5 - liveHeadBone.y;
      const liveRelCz = (liveHeadMinZ + liveHeadMaxZ) * 0.5 - liveHeadBone.z;
      headFitOffset = [liveRelCx - restRelCx * sx, liveRelCy - restRelCy * sy, liveRelCz - restRelCz * sz];
      faceCenterWorld = [
        (liveHeadMinX + liveHeadMaxX) * 0.5,
        (liveHeadMinY + liveHeadMaxY) * 0.5 - 0.015,
        (liveHeadMinZ + liveHeadMaxZ) * 0.5 + 0.015,
      ];
    }

    const palmThicknessScale = clamp(
      (1 + handSize * 0.16 + palmThickness * 0.24 + fingerThickness * 0.12 + fingerLength * 0.05) * Math.pow(hScale, 0.72),
      0.72,
      1.55
    );

    this.lastResult = {
      changed: true,
      palmThicknessScale,
      sculptedBoneLocalPos,
      effectiveMuscleNormalStrength,
      headFitScale,
      headFitOffset,
      faceCenterWorld,
    };
    return this.lastResult;
  }
}
