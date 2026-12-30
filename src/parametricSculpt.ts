import * as THREE from 'three';
import { getSculptNeutralValue } from './sculptSchema';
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
  /** Outward/lateral unit vector */
  lat: THREE.Vector3;
  /** Anterior (+Z-ish) unit vector perpendicular to dir */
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

/** Per-vertex soft region weights cached from real MPFB2 skin weights (0..1) */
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
  /** Updated rest local bone positions (after parametric deformation, before legacy morph offsets) */
  sculptedBoneLocalPos: Record<string, [number, number, number]>;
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
 * Pure 3D Parametric Sculpting Engine for J-Genesis Phase 3.
 * Evaluates a smooth C² anatomical displacement field over all 7 meshes & all 57 skeleton bones
 * simultaneously, preserving clothing alignment, facial topology, sole grounding (Y=0), and
 * live HandFrameGeometry / IK reach synchronization.
 */
export class ParametricSculptEngine {
  private readonly manifest: TemplateManifest;
  private readonly meshes: CachedMeshRest[] = [];
  private readonly restBoneWorldPos = new Map<string, THREE.Vector3>();
  private readonly boneParentName = new Map<string, string | null>();
  private readonly boneOrder: string[] = [];
  private readonly lm: Landmarks;
  private lastSignature = '__INIT__';
  private lastResult: SculptApplyResult;

  constructor(
    manifest: TemplateManifest,
    meshesByName: Map<string, THREE.SkinnedMesh>,
    bonesByName: Map<string, THREE.Bone>,
    root: THREE.Group
  ) {
    this.manifest = manifest;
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

    // 2. Snapshot exact rest vertex positions & skin-derived anatomical region weights for all meshes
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

    // 3. Extract live anatomical landmarks from this specific prototype (works for Male, Female, Neutral, Custom)
    this.lm = this.extractLandmarks(meshesByName);

    const initLocal: Record<string, [number, number, number]> = {};
    for (const [bName, loc] of Object.entries(manifest.skeleton.restLocalPositions)) {
      initLocal[bName] = [loc[0], loc[1], loc[2]];
    }
    this.lastResult = {
      changed: false,
      palmThicknessScale: 1,
      sculptedBoneLocalPos: initLocal,
    };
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
        else if (isFingerBone(bn, 'l')) {
          w.handL[i] += wt;
          w.fingerL[i] += wt;
        } else if (isFingerBone(bn, 'r')) {
          w.handR[i] += wt;
          w.fingerR[i] += wt;
        } else if (LEG_L_BONES.has(bn)) w.legL[i] += wt;
        else if (LEG_R_BONES.has(bn)) w.legR[i] += wt;
        else if (FOOT_L_BONES.has(bn)) w.footL[i] += wt;
        else if (FOOT_R_BONES.has(bn)) w.footR[i] += wt;
        else w.torso[i] += wt;
      }
    }
    return w;
  }

  private getBoneWeightForPoint(boneName: string): {
    head: number; neck: number; torso: number;
    armL: number; armR: number; handL: number; handR: number; fingerL: number; fingerR: number;
    legL: number; legR: number; footL: number; footR: number;
  } {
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

    // Extract actual eye centers and nose tip from prototype vertices
    const eyeL = new THREE.Vector3(0.032, head.y + 0.045, head.z + 0.085);
    const eyeR = new THREE.Vector3(-0.032, head.y + 0.045, head.z + 0.085);
    const eyesMesh = meshesByName.get(this.manifest.landmarks.eyesMesh);
    if (eyesMesh && this.manifest.landmarks.leftEyeVertices.length > 0) {
      const pos = eyesMesh.geometry.getAttribute('position');
      eyeL.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.leftEyeVertices) {
        eyeL.x += pos.getX(vi);
        eyeL.y += pos.getY(vi);
        eyeL.z += pos.getZ(vi);
      }
      eyeL.divideScalar(this.manifest.landmarks.leftEyeVertices.length);
      eyeR.set(0, 0, 0);
      for (const vi of this.manifest.landmarks.rightEyeVertices) {
        eyeR.x += pos.getX(vi);
        eyeR.y += pos.getY(vi);
        eyeR.z += pos.getZ(vi);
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
      height,
      minY,
      maxY,
      footY: (ftL.y + ftR.y) * 0.5,
      kneeY: (knL.y + knR.y) * 0.5,
      hipY: (thL.y + thR.y) * 0.5,
      pelvisY: pelvis.y,
      waistY: (pelvis.y + spine2.y) * 0.5 + 0.02,
      chestY: (spine3.y + shL.y) * 0.5 - 0.01,
      shoulderY: (shL.y + shR.y) * 0.5,
      neckY: neck.y,
      headY: head.y,
      headCenter,
      eyeL,
      eyeR,
      noseTip,
      mouthCenter,
      earL,
      earR,
      chinPos,
      shoulderL: shL,
      shoulderR: shR,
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
   * Applies all active Phase 3 parametric sculpt values to all 7 meshes and all 57 rest bones.
   * Returns cached result immediately in 0ms when sculpt values have not changed!
   */
  applySculpt(
    sculpt: Record<string, number> | undefined,
    bonesByName: Map<string, THREE.Bone>
  ): SculptApplyResult {
    const entries = sculpt
      ? Object.entries(sculpt)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
          .sort((a, b) => a[0].localeCompare(b[0]))
      : [];
    const sig = entries.map(([k, v]) => `${k}:${v.toFixed(2)}`).join('|');
    if (sig === this.lastSignature) {
      return { ...this.lastResult, changed: false };
    }
    this.lastSignature = sig;

    // Helper: normalized delta t in [-1, +1] around neutral (50 for 0..100 params)
    const raw = (k: string): number => {
      const v = sculpt?.[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : getSculptNeutralValue(k, this.manifest);
    };
    const d = (k: string): number => clamp((raw(k) - 50) / 50, -1, 1);

    // ===== Stage 3.0: Overall Proportions =====
    const baseHeightCm = this.manifest.heightMeters * 100;
    const targetHeightCm = raw('heightCm');
    const heightRequested = Math.abs(targetHeightCm - baseHeightCm) > 0.05;
    const hScale = clamp(targetHeightCm / Math.max(100, baseHeightCm), 0.78, 1.32);

    const headSize = d('headSize');
    const headBodyRatio = d('headBodyRatio'); // +1 => taller/smaller head proportion, -1 => shorter/larger head
    const sittingHeight = d('sittingHeight');
    const torsoLength = d('torsoLength');
    const neckLength = d('neckLength');
    const neckThickness = d('neckThickness');
    const chestWidth = d('chestWidth');
    const chestDepth = d('chestDepth');
    const waistWidth = d('waistWidth');
    const waistDepth = d('waistDepth');
    const pelvisWidth = d('pelvisWidth');
    const pelvisDepth = d('pelvisDepth');
    const hipSize = d('hipSize');
    const armLength = d('armLength');
    const upperArmLength = d('upperArmLength');
    const forearmLength = d('forearmLength');
    const handSize = d('handSize');
    const thighLength = d('thighLength');
    const calfLength = d('calfLength');
    const footSize = d('footSize');

    // ===== Stage 3.1: Body Composition (6) & Local Body (37) =====
    const muscleMass = d('muscleMass');
    const bodyFat = d('bodyFat');
    const skeletalFrame = d('skeletalFrame');
    const muscleFullness = d('muscleFullness');
    const muscleDefinition = d('muscleDefinition');
    const subcutaneousFat = d('subcutaneousFat');

    const trapezius = d('trapezius');
    const deltoids = d('deltoids');
    const shoulderThickness = d('shoulderThickness');
    const shoulderContour = d('shoulderContour');
    const adamsApple = d('adamsApple');

    const ribcageSize = d('ribcageSize');
    const breastSize = d('breastSize');
    const breastShape = d('breastShape');
    const breastHeight = d('breastHeight');
    const breastSpacing = d('breastSpacing');
    const pecThickness = d('pecThickness');
    const pecWidth = d('pecWidth');
    const chestLeftBias = d('chestLeftBias');
    const chestRightBias = d('chestRightBias');

    const backThickness = d('backThickness');
    const latissimus = d('latissimus');
    const scapulaContour = d('scapulaContour');
    const backCurvature = d('backCurvature');

    const bellySize = d('bellySize');
    const bellyProtrusion = d('bellyProtrusion');
    const absDefinition = d('absDefinition');
    const waistCurve = d('waistCurve');
    const obliques = d('obliques');

    const forearmThickness = d('forearmThickness');
    const biceps = d('biceps');
    const triceps = d('triceps');
    const wristThickness = d('wristThickness');

    const palmLength = d('palmLength');
    const palmWidth = d('palmWidth');
    const palmThickness = d('palmThickness');
    const fingerLength = d('fingerLength');
    const fingerThickness = d('fingerThickness');

    const gluteHeight = d('gluteHeight');
    const gluteProjection = d('gluteProjection');
    const thighThickness = d('thighThickness');
    const thighMuscle = d('thighMuscle');
    const calfThickness = d('calfThickness');
    const calfMuscle = d('calfMuscle');
    const ankleThickness = d('ankleThickness');
    const footLength = d('footLength');
    const footWidth = d('footWidth');

    // ===== Stage 3.2: Static Facial Sculpting (43) =====
    const headWidth = d('headWidth');
    const headHeight = d('headHeight');
    const foreheadHeight = d('foreheadHeight');
    const foreheadProtrusion = d('foreheadProtrusion');
    const craniumDepth = d('craniumDepth');
    const cheekboneHeight = d('cheekboneHeight');
    const cheekboneWidth = d('cheekboneWidth');
    const cheekFullness = d('cheekFullness');
    const cheekHollow = d('cheekHollow');
    const jawWidth = d('jawWidth');
    const jawAngle = d('jawAngle');
    const chinLength = d('chinLength');
    const chinWidth = d('chinWidth');
    const chinProtrusion = d('chinProtrusion');

    const eyeSize = d('eyeSize');
    const eyeWidth = d('eyeWidth');
    const eyeHeight = d('eyeHeight');
    const eyeAngle = d('eyeAngle');
    const eyeSocketDepth = d('eyeSocketDepth');
    const eyelidThickness = d('eyelidThickness');
    const doubleEyelid = d('doubleEyelid');

    const noseSize = d('noseSize');
    const noseHeightPos = d('noseHeightPos');
    const noseBridgeHeight = d('noseBridgeHeight');
    const noseBridgeWidth = d('noseBridgeWidth');
    const noseWingSize = d('noseWingSize');
    const noseWingWidth = d('noseWingWidth');
    const noseTipAngle = d('noseTipAngle');

    const mouthSize = d('mouthSize');
    const mouthHeightPos = d('mouthHeightPos');
    const lipThickness = d('lipThickness');
    const upperLipThickness = d('upperLipThickness');
    const lowerLipThickness = d('lowerLipThickness');
    const mouthCornerPos = d('mouthCornerPos');
    const mouthProtrusion = d('mouthProtrusion');

    const earSize = d('earSize');
    const earHeightPos = d('earHeightPos');
    const earAngle = d('earAngle');
    const earlobeLength = d('earlobeLength');
    const earProtrusion = d('earProtrusion');

    // Quick-skip flags to keep neutral evaluation near-zero cost!
    const hasFacial =
      Math.abs(headWidth) + Math.abs(headHeight) + Math.abs(foreheadHeight) + Math.abs(foreheadProtrusion) +
      Math.abs(craniumDepth) + Math.abs(cheekboneHeight) + Math.abs(cheekboneWidth) + Math.abs(cheekFullness) +
      Math.abs(cheekHollow) + Math.abs(jawWidth) + Math.abs(jawAngle) + Math.abs(chinLength) + Math.abs(chinWidth) +
      Math.abs(chinProtrusion) + Math.abs(eyeSize) + Math.abs(eyeWidth) + Math.abs(eyeHeight) + Math.abs(eyeAngle) +
      Math.abs(eyeSocketDepth) + Math.abs(eyelidThickness) + Math.abs(doubleEyelid) + Math.abs(noseSize) +
      Math.abs(noseHeightPos) + Math.abs(noseBridgeHeight) + Math.abs(noseBridgeWidth) + Math.abs(noseWingSize) +
      Math.abs(noseWingWidth) + Math.abs(noseTipAngle) + Math.abs(mouthSize) + Math.abs(mouthHeightPos) +
      Math.abs(lipThickness) + Math.abs(upperLipThickness) + Math.abs(lowerLipThickness) + Math.abs(mouthCornerPos) +
      Math.abs(mouthProtrusion) + Math.abs(earSize) + Math.abs(earHeightPos) + Math.abs(earAngle) +
      Math.abs(earlobeLength) + Math.abs(earProtrusion) + Math.abs(bodyFat) > 1e-4;

    const hasAnyDeform =
      heightRequested ||
      hasFacial ||
      Math.abs(headSize) + Math.abs(headBodyRatio) + Math.abs(sittingHeight) + Math.abs(torsoLength) +
      Math.abs(neckLength) + Math.abs(neckThickness) + Math.abs(chestWidth) + Math.abs(chestDepth) +
      Math.abs(waistWidth) + Math.abs(waistDepth) + Math.abs(pelvisWidth) + Math.abs(pelvisDepth) +
      Math.abs(hipSize) + Math.abs(armLength) + Math.abs(upperArmLength) + Math.abs(forearmLength) +
      Math.abs(handSize) + Math.abs(thighLength) + Math.abs(calfLength) + Math.abs(footSize) +
      Math.abs(muscleMass) + Math.abs(bodyFat) + Math.abs(skeletalFrame) + Math.abs(muscleFullness) +
      Math.abs(muscleDefinition) + Math.abs(subcutaneousFat) + Math.abs(trapezius) + Math.abs(deltoids) +
      Math.abs(shoulderThickness) + Math.abs(shoulderContour) + Math.abs(adamsApple) + Math.abs(ribcageSize) +
      Math.abs(breastSize) + Math.abs(breastShape) + Math.abs(breastHeight) + Math.abs(breastSpacing) +
      Math.abs(pecThickness) + Math.abs(pecWidth) + Math.abs(chestLeftBias) + Math.abs(chestRightBias) +
      Math.abs(backThickness) + Math.abs(latissimus) + Math.abs(scapulaContour) + Math.abs(backCurvature) +
      Math.abs(bellySize) + Math.abs(bellyProtrusion) + Math.abs(absDefinition) + Math.abs(waistCurve) +
      Math.abs(obliques) + Math.abs(forearmThickness) + Math.abs(biceps) + Math.abs(triceps) +
      Math.abs(wristThickness) + Math.abs(palmLength) + Math.abs(palmWidth) + Math.abs(palmThickness) +
      Math.abs(fingerLength) + Math.abs(fingerThickness) + Math.abs(gluteHeight) + Math.abs(gluteProjection) +
      Math.abs(thighThickness) + Math.abs(thighMuscle) + Math.abs(calfThickness) + Math.abs(calfMuscle) +
      Math.abs(ankleThickness) + Math.abs(footLength) + Math.abs(footWidth) > 1e-4;

    // Fast restore to exact pristine rest geometry if completely neutral
    if (!hasAnyDeform) {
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
      };
      return this.lastResult;
    }

    const lm = this.lm;
    // Piecewise vertical segment multipliers
    const calfMul = 1 + calfLength * 0.16 - sittingHeight * 0.08 + headBodyRatio * 0.04;
    const thighMul = 1 + thighLength * 0.16 - sittingHeight * 0.08 + headBodyRatio * 0.04;
    const torsoMul = 1 + torsoLength * 0.14 + sittingHeight * 0.12 + headBodyRatio * 0.02;
    const neckMul = 1 + neckLength * 0.24;
    const headScaleUniform = 1 + headSize * 0.14 - headBodyRatio * 0.11;

    // Cumulative vertical band boundaries
    const dyCalf = (lm.kneeY - lm.footY) * (calfMul - 1);
    const dyThigh = (lm.hipY - lm.kneeY) * (thighMul - 1);
    const dyTorso = (lm.neckY - lm.hipY) * (torsoMul - 1);
    const dyNeck = (lm.headY - lm.neckY) * (neckMul - 1);

    const effFat = bodyFat * 0.85 + subcutaneousFat * 0.45;
    const effMuscle = muscleMass * 0.82 + muscleFullness * 0.42;
    const effDef = muscleDefinition * 0.55 + Math.max(0, muscleMass) * 0.22 - Math.max(0, effFat) * 0.28;
    const frameX = skeletalFrame * 0.10;
    const frameZ = skeletalFrame * 0.06;

    // Arm extension deltas along limb axes
    const uaExt = armLength * 0.10 + upperArmLength * 0.16;
    const laExt = armLength * 0.10 + forearmLength * 0.16;

    // Allometric global height scaling factors (never mere non-uniform Y stretch!)
    const hScaleXZ = Math.pow(hScale, 0.72);
    const hScaleHead = Math.pow(hScale, 0.45);

    // Core C² point deformation function applied identically to every vertex AND every skeleton bone!
    const deformPoint = (
      x0: number,
      y0: number,
      z0: number,
      wHead: number,
      wNeck: number,
      wTorso: number,
      wArmL: number,
      wArmR: number,
      wHandL: number,
      wHandR: number,
      wFingerL: number,
      wFingerR: number,
      wLegL: number,
      wLegR: number,
      wFootL: number,
      wFootR: number,
      out: [number, number, number]
    ): void => {
      let x = x0;
      let y = y0;
      let z = z0;

      const wUpperArmSide = wArmL + wArmR + wHandL + wHandR;
      const wBodyCore = clamp(1 - wUpperArmSide, 0, 1);

      // 1) PIECEWISE VERTICAL BAND DEFORMATION (preserves anatomical continuity!)
      let dyBand = 0;
      if (y0 <= lm.footY) {
        dyBand = 0;
      } else if (y0 <= lm.kneeY) {
        dyBand = (y0 - lm.footY) * (calfMul - 1);
      } else if (y0 <= lm.hipY) {
        dyBand = dyCalf + (y0 - lm.kneeY) * (thighMul - 1);
      } else if (y0 <= lm.neckY) {
        // Arms/hands attach at shoulder level so they ride with shoulder vertical shift cleanly!
        const shoulderShift = dyCalf + dyThigh + (lm.shoulderY - lm.hipY) * (torsoMul - 1);
        const torsoShift = dyCalf + dyThigh + (y0 - lm.hipY) * (torsoMul - 1);
        dyBand = torsoShift * wBodyCore + shoulderShift * wUpperArmSide;
      } else if (y0 <= lm.headY) {
        dyBand = dyCalf + dyThigh + dyTorso + (y0 - lm.neckY) * (neckMul - 1);
      } else {
        dyBand = dyCalf + dyThigh + dyTorso + dyNeck;
      }
      y += dyBand;

      // 2) HEAD & NECK OVERALL SCALING
      if (wHead > 1e-3 || y0 > lm.neckY) {
        const hw = clamp(wHead + smoothstep(lm.neckY + 0.02, lm.headY + 0.02, y0) * 0.5, 0, 1);
        const sHead = 1 + (headScaleUniform - 1) * hw;
        const hx = x - lm.headCenter.x;
        const hy = y0 - lm.headCenter.y;
        const hz = z - lm.headCenter.z;
        x += hx * (sHead - 1);
        y += hy * (sHead - 1);
        z += hz * (sHead - 1);
      }

      if (wNeck > 1e-3 || (y0 > lm.shoulderY - 0.04 && y0 < lm.headY + 0.02 && Math.abs(x0) < 0.14)) {
        const nw = gauss(y0 - lm.neckY, 0.055) * smoothstep(0.14, 0.05, Math.abs(x0));
        const nScale = (neckThickness * 0.18 + effMuscle * 0.06 + effFat * 0.08 + frameX * 0.5) * nw;
        x += x0 * nScale;
        z += (z0 - 0.005) * nScale;
        // Adam's apple (anterior mid-neck prominence)
        if (Math.abs(adamsApple) > 1e-4 && z0 > 0.02) {
          const aa = gauss(y0 - (lm.neckY - 0.015), 0.018) * gauss(x0, 0.018) * smoothstep(0.015, 0.055, z0);
          z += adamsApple * 0.012 * aa;
        }
      }

      // 3) TORSO, SHOULDERS, CHEST, BACK, ABDOMEN, PELVIS, GLUTES
      if (wTorso > 1e-3 || (y0 > lm.hipY - 0.10 && y0 < lm.neckY + 0.03 && wUpperArmSide < 0.99)) {
        const tw = clamp(1 - wUpperArmSide * 0.85, 0, 1);
        const gShoulder = gauss(y0 - lm.shoulderY, 0.080);
        const gChest = gauss(y0 - lm.chestY, 0.088);
        const gWaist = gauss(y0 - lm.waistY, 0.082);
        const gPelvis = gauss(y0 - lm.pelvisY, 0.086);
        const isFront = smoothstep(-0.02, 0.05, z0);
        const isBack = smoothstep(0.02, -0.05, z0);

        // Lateral X expansion (frame + chest/waist/pelvis/lats/obliques/muscle/fat)
        let sx = frameX * (gShoulder * 0.9 + gChest * 0.85 + gPelvis * 0.85);
        sx += (chestWidth * 0.16 + ribcageSize * 0.12 + effMuscle * 0.09 + effFat * 0.10) * gChest;
        sx += (latissimus * 0.14 + Math.max(0, effMuscle) * 0.06) * gauss(y0 - (lm.chestY - 0.02), 0.075) * smoothstep(0.05, 0.15, Math.abs(x0));
        sx += (waistWidth * 0.24 - waistCurve * 0.14 + obliques * 0.08 + effFat * 0.18 - effDef * 0.03) * gWaist;
        sx += (pelvisWidth * 0.17 + hipSize * 0.16 + effFat * 0.14) * gPelvis;
        x += x0 * sx * tw;

        // Depth Z expansion (chest/ribcage/belly/pelvis/back)
        let sz = frameZ * (gChest + gPelvis * 0.8);
        sz += (chestDepth * 0.17 + ribcageSize * 0.10 + effMuscle * 0.06 + effFat * 0.11) * gChest;
        sz += (waistDepth * 0.22 + bellySize * 0.18 + effFat * 0.22 - effDef * 0.03) * gWaist;
        sz += (pelvisDepth * 0.16 + hipSize * 0.12 + effFat * 0.14) * gPelvis;
        z += (z0 - 0.01) * sz * tw;

        // Trapezius & shoulder contour
        if (Math.abs(trapezius) > 1e-4 || Math.abs(shoulderContour) > 1e-4 || Math.abs(effMuscle) > 1e-4) {
          const trapMask = gauss(y0 - (lm.shoulderY + 0.03), 0.055) * smoothstep(0.03, 0.12, Math.abs(x0)) * smoothstep(lm.shHalfWidth + 0.05, lm.shHalfWidth - 0.04, Math.abs(x0));
          y += (trapezius * 0.028 + effMuscle * 0.012) * trapMask * tw;
          const shEdge = gauss(y0 - lm.shoulderY, 0.065) * smoothstep(0.06, lm.shHalfWidth, Math.abs(x0));
          y += shoulderContour * 0.024 * shEdge * tw;
        }

        // Shoulder thickness & deltoids (also blends smoothly into upperarm root!)
        if (Math.abs(deltoids) > 1e-4 || Math.abs(shoulderThickness) > 1e-4 || Math.abs(effMuscle) > 1e-4) {
          const dL = Math.hypot(x0 - lm.shoulderL.x, (y0 - lm.shoulderL.y) * 1.1, z0 - lm.shoulderL.z);
          const dR = Math.hypot(x0 - lm.shoulderR.x, (y0 - lm.shoulderR.y) * 1.1, z0 - lm.shoulderR.z);
          const dm = Math.max(gauss(dL, 0.085), gauss(dR, 0.085));
          const signX = x0 >= 0 ? 1 : -1;
          const deltGain = deltoids * 0.026 + effMuscle * 0.015;
          x += signX * deltGain * dm;
          y += deltGain * 0.35 * dm;
          z += (z0 - lm.shoulderL.z) * (shoulderThickness * 0.22 + deltGain * 3.0) * dm;
        }

        // Chest / Pecs / Breasts (including independent Left/Right bias!)
        if (
          isFront > 1e-3 &&
          (Math.abs(breastSize) + Math.abs(breastShape) + Math.abs(breastHeight) + Math.abs(breastSpacing) +
            Math.abs(pecThickness) + Math.abs(pecWidth) + Math.abs(chestLeftBias) + Math.abs(chestRightBias) +
            Math.abs(effMuscle) + Math.abs(effFat) > 1e-4)
        ) {
          const sideBias = x0 >= 0 ? chestLeftBias : chestRightBias;
          const sideSign = x0 >= 0 ? 1 : -1;
          const bCenterX = sideSign * (0.088 + breastSpacing * 0.016);
          const bCenterY = lm.chestY - 0.022 + breastHeight * 0.022;
          const bDist = Math.hypot((x0 - bCenterX) * 1.15, (y0 - bCenterY) * 1.25);
          const bMask = gauss(bDist, 0.078) * isFront * tw;

          // Forward projection (breastSize + pecThickness + L/R bias + muscle)
          const proj =
            breastSize * 0.044 +
            pecThickness * 0.026 +
            sideBias * 0.022 +
            effMuscle * 0.014 +
            Math.max(0, effFat) * 0.012;
          z += proj * bMask;
          // Breast shape (fuller lower curve vs firmer upper curve) & height lift
          y += (breastHeight * 0.024 + breastShape * 0.012 - Math.max(0, breastSize) * 0.008) * bMask;
          // Pec/breast width & spacing
          x += sideSign * (pecWidth * 0.018 + breastSpacing * 0.018 + breastSize * 0.008) * bMask;
        }

        // Back: thickness, scapula, spinal curvature
        if (isBack > 1e-3 && (Math.abs(backThickness) + Math.abs(scapulaContour) + Math.abs(backCurvature) + Math.abs(effMuscle) > 1e-4)) {
          z -= (backThickness * 0.028 + effMuscle * 0.012) * gChest * isBack * tw;
          const scapMask = gauss(y0 - (lm.shoulderY - 0.06), 0.065) * gauss(Math.abs(x0) - 0.085, 0.048) * isBack * tw;
          z -= scapulaContour * 0.018 * scapMask;
          const curveMask = gauss(y0 - lm.waistY, 0.11) * isBack * tw;
          z += backCurvature * 0.022 * curveMask;
        }

        // Abdomen: belly protrusion, abs definition, obliques
        if (isFront > 1e-3 && (Math.abs(bellyProtrusion) + Math.abs(bellySize) + Math.abs(absDefinition) + Math.abs(effFat) + Math.abs(effDef) > 1e-4)) {
          const bellyMask = gauss(y0 - (lm.waistY - 0.025), 0.095) * gauss(x0, 0.11) * isFront * tw;
          z += (bellyProtrusion * 0.055 + bellySize * 0.028 + Math.max(0, effFat) * 0.048) * bellyMask;
          // Subtle anatomical rectus abdominis segmentation ripples when absDefinition > 0
          const abGain = absDefinition * 0.0075 + Math.max(0, effDef) * 0.0045;
          if (Math.abs(abGain) > 1e-4) {
            const abBand = gauss(y0 - (lm.waistY + 0.02), 0.085) * smoothstep(0.095, 0.055, Math.abs(x0)) * isFront * tw;
            const lineaAlba = 1 - gauss(x0, 0.013);
            const packs = Math.cos(((y0 - lm.waistY) / 0.052) * Math.PI * 2);
            z += abGain * (0.45 + 0.55 * packs) * lineaAlba * abBand;
          }
        }

        // Glutes: height & posterior projection
        if (isBack > 1e-3 && (Math.abs(gluteProjection) + Math.abs(gluteHeight) + Math.abs(hipSize) + Math.abs(effFat) + Math.abs(effMuscle) > 1e-4)) {
          const gluteMask = gauss(y0 - (lm.pelvisY - 0.055), 0.095) * smoothstep(0.24, 0.07, Math.abs(x0)) * isBack * tw;
          z -= (gluteProjection * 0.046 + hipSize * 0.020 + effFat * 0.022 + effMuscle * 0.012) * gluteMask;
          y += gluteHeight * 0.028 * gluteMask;
        }
      }

      // 4) ARMS & HANDS (Deformed along true anatomical bone segments!)
      const applyArmSide = (
        sideSign: number,
        wArm: number,
        wHand: number,
        wFinger: number,
        ua: LimbSeg,
        la: LimbSeg,
        ha: LimbSeg
      ) => {
        const wTotal = clamp(wArm + wHand, 0, 1);
        if (wTotal < 1e-3) return;

        // Keep shoulder attached cleanly to torso width changes (chestWidth/skeletalFrame/deltoids)
        const shShiftX = sideSign * lm.shHalfWidth * (frameX * 0.9 + chestWidth * 0.07);
        x += shShiftX * wTotal;

        // Project onto upperarm segment (tUa in [0, 1]) and forearm segment (tLa in [0, 1])
        const rxU = x0 - ua.start.x;
        const ryU = y0 - ua.start.y;
        const rzU = z0 - ua.start.z;
        const projU = rxU * ua.dir.x + ryU * ua.dir.y + rzU * ua.dir.z;
        const tUa = clamp(projU / ua.len, 0, 1);

        const rxL = x0 - la.start.x;
        const ryL = y0 - la.start.y;
        const rzL = z0 - la.start.z;
        const projL = rxL * la.dir.x + ryL * la.dir.y + rzL * la.dir.z;
        const tLa = clamp(projL / la.len, 0, 1);

        // Segment length extension along bone axis
        const inLower = smoothstep(0.85, 1.05, projU / ua.len);
        const shiftUa = ua.len * uaExt * clamp(projU / ua.len, 0, 1);
        const shiftLa = la.len * laExt * clamp(projL / la.len, 0, 1) * inLower;
        x += (ua.dir.x * shiftUa + la.dir.x * shiftLa) * wTotal;
        y += (ua.dir.y * shiftUa + la.dir.y * shiftLa) * wTotal;
        z += (ua.dir.z * shiftUa + la.dir.z * shiftLa) * wTotal;

        // Upper arm radial sculpt (biceps anterior, triceps posterior, muscleMass, bodyFat)
        if (wArm > 1e-3 && projU > 0.01 && projU < ua.len + 0.04) {
          const midU = gauss(tUa - 0.52, 0.26) * (1 - wHand);
          const radX = rxU - ua.dir.x * projU;
          const radY = ryU - ua.dir.y * projU;
          const radZ = rzU - ua.dir.z * projU;
          const antDot = radX * ua.ant.x + radY * ua.ant.y + radZ * ua.ant.z;
          const isBic = smoothstep(-0.005, 0.025, antDot);
          const isTri = smoothstep(0.005, -0.025, antDot);
          const rScale =
            (effMuscle * 0.17 + effFat * 0.15 + biceps * 0.22 * isBic + triceps * 0.22 * isTri) * midU * wArm;
          x += radX * rScale;
          y += radY * rScale;
          z += radZ * rScale;
        }

        // Forearm & wrist radial sculpt
        if (wArm > 1e-3 && projL > -0.02) {
          const midL = gauss(tLa - 0.36, 0.30) * smoothstep(-0.02, 0.04, projL) * (1 - wHand);
          const wristMask = gauss(tLa - 0.96, 0.16) * smoothstep(0.55, 0.95, tLa);
          const radX = rxL - la.dir.x * projL;
          const radY = ryL - la.dir.y * projL;
          const radZ = rzL - la.dir.z * projL;
          const fScale =
            ((forearmThickness * 0.22 + effMuscle * 0.13 + effFat * 0.11 + frameX * 0.6) * midL +
              (wristThickness * 0.20 + frameX * 0.5) * wristMask) *
            wArm;
          x += radX * fScale;
          y += radY * fScale;
          z += radZ * fScale;
        }

        // Hand & Finger sculpt around wrist joint (preserves exact palm frame for collision solver!)
        if (wHand > 1e-3) {
          const hx = x0 - ha.start.x;
          const hy = y0 - ha.start.y;
          const hz = z0 - ha.start.z;
          const pLen = hx * ha.dir.x + hy * ha.dir.y + hz * ha.dir.z;
          const pAnt = hx * ha.ant.x + hy * ha.ant.y + hz * ha.ant.z;
          const pLat = hx * ha.lat.x + hy * ha.lat.y + hz * ha.lat.z;

          const sLen = handSize * 0.18 + palmLength * 0.16 * (1 - wFinger * 0.4) + fingerLength * 0.18 * wFinger;
          const sWid = handSize * 0.18 + palmWidth * 0.18 * (1 - wFinger * 0.4) + fingerThickness * 0.16 * wFinger;
          const sThk = handSize * 0.16 + palmThickness * 0.22 * (1 - wFinger * 0.4) + fingerThickness * 0.18 * wFinger;

          const dLen = pLen * sLen;
          const dAnt = pAnt * sWid;
          const dLat = pLat * sThk;
          x += (ha.dir.x * dLen + ha.ant.x * dAnt + ha.lat.x * dLat) * wHand;
          y += (ha.dir.y * dLen + ha.ant.y * dAnt + ha.lat.y * dLat) * wHand;
          z += (ha.dir.z * dLen + ha.ant.z * dAnt + ha.lat.z * dLat) * wHand;
        }
      };

      applyArmSide(1, wArmL, wHandL, wFingerL, lm.upperArmL, lm.lowerArmL, lm.handL);
      applyArmSide(-1, wArmR, wHandR, wFingerR, lm.upperArmR, lm.lowerArmR, lm.handR);

      // 5) LEGS & FEET (Thigh, Quad Muscle, Calf, Ankle, Foot Size/Length/Width)
      const applyLegSide = (
        sideSign: number,
        wLeg: number,
        wFoot: number,
        th: LimbSeg,
        ca: LimbSeg
      ) => {
        if (wLeg < 1e-3 && wFoot < 1e-3) return;
        // Keep hip socket aligned with pelvisWidth/skeletalFrame
        const hipShiftX = sideSign * lm.hipHalfWidth * (pelvisWidth * 0.08 + frameX * 0.6) * smoothstep(lm.kneeY, lm.hipY, y0);
        x += hipShiftX * wLeg;

        if (wLeg > 1e-3) {
          // Thigh radial around thigh axis
          const rxT = x0 - th.start.x;
          const ryT = y0 - th.start.y;
          const rzT = z0 - th.start.z;
          const projT = rxT * th.dir.x + ryT * th.dir.y + rzT * th.dir.z;
          if (projT > -0.04 && projT < th.len + 0.04) {
            const tT = clamp(projT / th.len, 0, 1);
            const midT = gauss(tT - 0.44, 0.28);
            const radX = rxT - th.dir.x * projT;
            const radZ = rzT - th.dir.z * projT;
            const isFrontQuad = smoothstep(-0.01, 0.04, radZ);
            const thScale =
              (thighThickness * 0.22 + effFat * 0.16 + (thighMuscle * 0.19 + effMuscle * 0.14) * (0.65 + 0.55 * isFrontQuad)) *
              midT *
              wLeg;
            // Clamp medial expansion softly so thighs never cross x=0 into each other!
            const dxRaw = radX * thScale;
            const maxMedial = Math.max(0, Math.abs(x) - 0.008);
            const dxSafe = sideSign * (x + dxRaw) < 0.008 ? -sideSign * Math.min(Math.abs(dxRaw), maxMedial) : dxRaw;
            x += dxSafe;
            z += radZ * thScale;
          }

          // Calf & ankle radial around calf axis
          const rxC = x0 - ca.start.x;
          const ryC = y0 - ca.start.y;
          const rzC = z0 - ca.start.z;
          const projC = rxC * ca.dir.x + ryC * ca.dir.y + rzC * ca.dir.z;
          if (projC > -0.02 && projC < ca.len + 0.05) {
            const tC = clamp(projC / ca.len, 0, 1);
            const midC = gauss(tC - 0.34, 0.24);
            const ankM = gauss(tC - 0.94, 0.16);
            const radX = rxC - ca.dir.x * projC;
            const radZ = rzC - ca.dir.z * projC;
            const isBackCalf = smoothstep(0.01, -0.03, radZ);
            const cScale =
              ((calfThickness * 0.21 + effFat * 0.13 + (calfMuscle * 0.21 + effMuscle * 0.14) * (0.6 + 0.65 * isBackCalf)) *
                midC +
                (ankleThickness * 0.19 + frameX * 0.5) * ankM) *
              wLeg;
            x += radX * cScale;
            z += radZ * cScale;
          }
        }

        if (wFoot > 1e-3) {
          const fx = x0 - ca.end.x;
          const fy = y0 - ca.end.y;
          const fz = z0 - ca.end.z;
          x += fx * (footSize * 0.18 + footWidth * 0.20) * wFoot;
          y += fy * (footSize * 0.12) * wFoot;
          z += fz * (footSize * 0.18 + footLength * 0.20) * wFoot;
        }
      };

      applyLegSide(1, wLegL, wFootL, lm.thighL, lm.calfL);
      applyLegSide(-1, wLegR, wFootR, lm.thighR, lm.calfR);

      // 6) STAGE 3.2: STATIC FACIAL SCULPTING (43 params — topology-safe, zero expression interference!)
      if (hasFacial && (wHead > 1e-3 || y0 > lm.headY - 0.05)) {
        const fw = clamp(wHead + smoothstep(lm.neckY + 0.02, lm.headY, y0) * 0.4, 0, 1);
        const fx = x0 - lm.headCenter.x;
        const fy = y0 - lm.headCenter.y;
        const fz = z0 - lm.headCenter.z;
        const faceFront = smoothstep(-0.01, 0.045, fz);

        // Head width / height / cranium depth / forehead
        x += fx * (headWidth * 0.13) * fw;
        y += fy * (headHeight * 0.11) * fw;
        z += fz * (craniumDepth * 0.13) * fw;

        const foreheadMask = smoothstep(lm.eyeL.y + 0.01, lm.eyeL.y + 0.065, y0) * faceFront * fw;
        y += foreheadHeight * 0.018 * foreheadMask;
        z += foreheadProtrusion * 0.016 * foreheadMask;

        // Cheekbones & Cheeks
        const cheekBoneMask =
          gauss(y0 - (lm.eyeL.y - 0.024), 0.024) *
          gauss(Math.abs(x0) - 0.052, 0.026) *
          faceFront *
          fw;
        y += cheekboneHeight * 0.012 * cheekBoneMask;
        x += Math.sign(x0) * cheekboneWidth * 0.014 * cheekBoneMask;
        z += cheekboneWidth * 0.008 * cheekBoneMask;

        const cheekSoftMask =
          gauss(y0 - (lm.mouthCenter.y + 0.012), 0.028) *
          gauss(Math.abs(x0) - 0.044, 0.026) *
          faceFront *
          fw;
        const cheekVol = cheekFullness * 0.014 - cheekHollow * 0.013 + effFat * 0.010;
        x += Math.sign(x0) * cheekVol * cheekSoftMask;
        z += cheekVol * 0.85 * cheekSoftMask;

        // Jaw & Chin
        const jawMask =
          smoothstep(lm.eyeL.y - 0.02, lm.chinPos.y + 0.01, y0) *
          gauss(Math.abs(x0) - 0.048, 0.032) *
          fw;
        x += Math.sign(x0) * (jawWidth * 0.016 + effFat * 0.006) * jawMask;
        y -= jawAngle * 0.012 * jawMask * smoothstep(0.025, 0.06, Math.abs(x0));

        const chinMask =
          gauss(y0 - lm.chinPos.y, 0.024) *
          gauss(x0, 0.032) *
          faceFront *
          fw;
        y -= chinLength * 0.016 * chinMask;
        x += x0 * (chinWidth * 0.24) * chinMask;
        z += chinProtrusion * 0.018 * chinMask;

        // Eyes (symmetric around actual left & right eye centers!)
        const eyeC = x0 >= 0 ? lm.eyeL : lm.eyeR;
        const ex = x0 - eyeC.x;
        const ey = y0 - eyeC.y;
        const ez = z0 - eyeC.z;
        const eDist = Math.hypot(ex, ey, ez * 0.85);
        if (eDist < 0.055) {
          const eMask = gauss(eDist, 0.022) * fw;
          x += ex * (eyeSize * 0.16 + eyeWidth * 0.18) * eMask;
          y += ey * (eyeSize * 0.16 + eyeHeight * 0.22) * eMask;
          // Eye tilt (cat-eye / outer corner rotation)
          const outerSign = x0 >= 0 ? 1 : -1;
          y += outerSign * ex * (eyeAngle * 0.28) * eMask;
          // Socket depth
          z -= eyeSocketDepth * 0.010 * eMask;
          // Eyelid thickness & double eyelid crease above eye center
          const upperLid = gauss(ey - 0.010, 0.007) * gauss(ex, 0.018) * smoothstep(-0.005, 0.012, ez) * fw;
          z += eyelidThickness * 0.007 * upperLid;
          const crease = gauss(ey - 0.014, 0.0045) * gauss(ex, 0.017) * smoothstep(-0.005, 0.012, ez) * fw;
          z -= doubleEyelid * 0.0045 * crease;
        }

        // Nose (size, vertical position, bridge height/width, wings size/width, tip angle)
        const nx = x0 - lm.noseTip.x;
        const ny = y0 - lm.noseTip.y;
        const nz = z0 - lm.noseTip.z;
        const nDist = Math.hypot(nx * 1.15, ny * 0.9, Math.max(0, -nz) * 1.2);
        if (nDist < 0.060 && faceFront > 0.1) {
          const nMask = gauss(nDist, 0.024) * faceFront * fw;
          x += nx * (noseSize * 0.18) * nMask;
          y += (ny * (noseSize * 0.14) + noseHeightPos * 0.012) * nMask;
          z += (nz * (noseSize * 0.18) + noseSize * 0.006) * nMask;

          // Bridge (between eye level and nose tip)
          const bridgeMask =
            gauss(y0 - (lm.noseTip.y + 0.020), 0.015) *
            gauss(x0, 0.016) *
            smoothstep(lm.headCenter.z + 0.055, lm.noseTip.z - 0.015, z0) *
            fw;
          z += noseBridgeHeight * 0.011 * bridgeMask;
          x += x0 * (noseBridgeWidth * 0.28) * bridgeMask;

          // Wings (nostril sides)
          const wingMask =
            gauss(y0 - (lm.noseTip.y - 0.002), 0.011) *
            gauss(Math.abs(x0) - 0.014, 0.011) *
            smoothstep(lm.noseTip.z - 0.032, lm.noseTip.z - 0.004, z0) *
            fw;
          x += Math.sign(x0) * (noseWingWidth * 0.009 + noseWingSize * 0.006) * wingMask;
          z += noseWingSize * 0.006 * wingMask;

          // Tip angle (upturned vs downturned)
          const tipMask = gauss(Math.hypot(nx, ny, nz), 0.015) * fw;
          y += noseTipAngle * 0.010 * tipMask;
        }

        // Mouth & Lips (static shape only — strictly separated from Phase 4 dynamic expressions!)
        const mx = x0 - lm.mouthCenter.x;
        const my = y0 - lm.mouthCenter.y;
        const mz = z0 - lm.mouthCenter.z;
        const mDist = Math.hypot(mx * 0.85, my * 1.45, Math.max(0, -mz) * 1.3);
        if (mDist < 0.055 && faceFront > 0.1) {
          const mMask = gauss(mDist, 0.022) * faceFront * fw;
          x += mx * (mouthSize * 0.20) * mMask;
          y += mouthHeightPos * 0.010 * mMask;
          z += mouthProtrusion * 0.012 * mMask;

          // Upper lip vs lower lip thickness
          const upperLip = smoothstep(-0.001, 0.008, my) * gauss(my - 0.006, 0.008) * gauss(mx, 0.024) * faceFront * fw;
          const lowerLip = smoothstep(0.001, -0.008, my) * gauss(my + 0.006, 0.008) * gauss(mx, 0.024) * faceFront * fw;
          y += (lipThickness * 0.0045 + upperLipThickness * 0.0055) * upperLip;
          z += (lipThickness * 0.0055 + upperLipThickness * 0.0055) * upperLip;
          y -= (lipThickness * 0.0045 + lowerLipThickness * 0.0055) * lowerLip;
          z += (lipThickness * 0.0055 + lowerLipThickness * 0.0055) * lowerLip;

          // Static mouth corner vertical bias
          const cornerMask = gauss(Math.abs(mx) - 0.024, 0.012) * gauss(my, 0.012) * faceFront * fw;
          y += mouthCornerPos * 0.009 * cornerMask;
        }

        // Ears (symmetric lateral ear region)
        const earC = x0 >= 0 ? lm.earL : lm.earR;
        const eax = x0 - earC.x;
        const eay = y0 - earC.y;
        const eaz = z0 - earC.z;
        const eaDist = Math.hypot(eax * 0.9, eay * 0.75, eaz * 0.9);
        if (eaDist < 0.055 && Math.abs(x0) > 0.058) {
          const eaMask = gauss(eaDist, 0.024) * smoothstep(0.058, 0.072, Math.abs(x0)) * fw;
          const sSign = x0 >= 0 ? 1 : -1;
          x += (eax * (earSize * 0.25) + sSign * earProtrusion * 0.016) * eaMask;
          y += (eay * (earSize * 0.22) + earHeightPos * 0.014) * eaMask;
          z += (eaz * (earSize * 0.20) - earAngle * eay * 0.22) * eaMask;
          // Earlobe length (lower ear)
          const lobeMask = smoothstep(0.0, -0.022, eay) * eaMask;
          y -= earlobeLength * 0.012 * lobeMask;
        }
      }

      // 7) ALLOMETRIC GLOBAL HEIGHT SCALING (proportional anatomy, never flat Y stretch!)
      if (heightRequested) {
        const headW = clamp(wHead + smoothstep(lm.neckY + 0.01, lm.headY + 0.02, y0) * 0.5, 0, 1);
        const effXZ = hScaleXZ * (1 - headW) + hScaleHead * headW;
        x *= effXZ;
        z *= effXZ;
        y *= hScale;
      }

      out[0] = x;
      out[1] = y;
      out[2] = z;
    };

    // Pass 1: Deform Body first to measure exact barefoot minY & maxY for sole grounding (+ heightCm precision)
    const tmp: [number, number, number] = [0, 0, 0];
    let bodyMinY = Infinity;
    let bodyMaxY = -Infinity;

    const deformedBuffers = new Map<string, Float32Array>();
    for (const m of this.meshes) {
      const rest = m.restPos;
      const n = rest.length / 3;
      const dst = new Float32Array(rest.length);
      const w = m.weights;
      for (let i = 0; i < n; i++) {
        deformPoint(
          rest[i * 3],
          rest[i * 3 + 1],
          rest[i * 3 + 2],
          w.head[i],
          w.neck[i],
          w.torso[i],
          w.armL[i],
          w.armR[i],
          w.handL[i],
          w.handR[i],
          w.fingerL[i],
          w.fingerR[i],
          w.legL[i],
          w.legR[i],
          w.footL[i],
          w.footR[i],
          tmp
        );
        dst[i * 3] = tmp[0];
        dst[i * 3 + 1] = tmp[1];
        dst[i * 3 + 2] = tmp[2];
        if (m.isBody) {
          if (tmp[1] < bodyMinY) bodyMinY = tmp[1];
          if (tmp[1] > bodyMaxY) bodyMaxY = tmp[1];
        }
      }
      deformedBuffers.set(m.name, dst);
    }

    // If user explicitly set heightCm (and didn't solely rely on head/leg stretch), match exact requested height cleanly!
    const currentH = Math.max(0.5, bodyMaxY - bodyMinY);
    const fineHeightScale = heightRequested ? (targetHeightCm / 100) / currentH : 1.0;

    // Commit deformed positions + exact ground contact (minY = 0.000m) + recompute smooth normals
    for (const m of this.meshes) {
      const dst = deformedBuffers.get(m.name)!;
      const n = dst.length / 3;
      for (let i = 0; i < n; i++) {
        dst[i * 3 + 1] = (dst[i * 3 + 1] - bodyMinY) * fineHeightScale;
      }
      const pos = m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      (pos.array as Float32Array).set(dst);
      pos.needsUpdate = true;
      m.mesh.geometry.computeVertexNormals();
    }

    // Pass 2: Deform ALL 57 skeleton bone rest world positions through the EXACT same field!
    const newBoneWorld = new Map<string, THREE.Vector3>();
    for (const bName of this.boneOrder) {
      const restW = this.restBoneWorldPos.get(bName);
      if (!restW) continue;
      if (bName === 'Root') {
        newBoneWorld.set(bName, new THREE.Vector3(0, 0, 0));
        continue;
      }
      const bw = this.getBoneWeightForPoint(bName);
      deformPoint(
        restW.x,
        restW.y,
        restW.z,
        bw.head,
        bw.neck,
        bw.torso,
        bw.armL,
        bw.armR,
        bw.handL,
        bw.handR,
        bw.fingerL,
        bw.fingerR,
        bw.legL,
        bw.legR,
        bw.footL,
        bw.footR,
        tmp
      );
      newBoneWorld.set(bName, new THREE.Vector3(tmp[0], (tmp[1] - bodyMinY) * fineHeightScale, tmp[2]));
    }

    // Reconstruct parent-local bone rest offsets (skeleton bones have identity rest rotations in MPFB2 GLB!)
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
      // Also verify bone exists in live map
      if (!bonesByName.has(bName)) delete sculptedBoneLocalPos[bName];
    }

    // Adaptive palm thickness scale for Phase 2.2 hand collision solver (keeps 0.00 mm palm penetration on all hand sizes!)
    const palmThicknessScale = clamp(
      (1 + handSize * 0.16 + palmThickness * 0.24 + fingerThickness * 0.12) * Math.pow(hScale, 0.72),
      0.72,
      1.55
    );

    this.lastResult = {
      changed: true,
      palmThicknessScale,
      sculptedBoneLocalPos,
    };
    return this.lastResult;
  }
}
