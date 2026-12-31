import * as THREE from 'three';
import { regionIdForBone, regionStrength } from './externalRegions';
import type { ExternalCalibration } from './types';

/**
 * Generic local mesh sculpting for external models without morph targets
 * (V2.0 Phase B, spec §7.2).
 *
 * Method: vertices are displaced in BIND space along the radial direction
 * around their influencing bone's axis segment (bind position -> primary
 * child bind position). Region assignment comes from skin weights (Phase C
 * automatic regions, honouring calibration overrides and per-region
 * strength). Falloff is smooth along the segment (sin bumps), and every
 * apply recomputes from the ORIGINAL bind positions — no accumulation.
 *
 * Muscle / fat parameters are an APPEARANCE SIMULATION only; they do not
 * estimate body weight, body-fat percentage or any physiological quantity.
 */

export interface SculptParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
}

export const SCULPT_PARAMS: readonly SculptParamDef[] = [
  { key: 'muscle', label: '全身肌肉量', min: -50, max: 50 },
  { key: 'fat', label: '體脂外觀', min: -50, max: 50 },
  { key: 'deltoid', label: '肩部・三角肌', min: -50, max: 50 },
  { key: 'chest', label: '胸肌', min: -50, max: 50 },
  { key: 'back', label: '背闊・背部厚度', min: -50, max: 50 },
  { key: 'abdomen', label: '腹肌・腹部突出', min: -50, max: 50 },
  { key: 'biceps', label: '二頭肌・上臂圍', min: -50, max: 50 },
  { key: 'forearm', label: '前臂圍度', min: -50, max: 50 },
  { key: 'thigh', label: '大腿圍度', min: -50, max: 50 },
  { key: 'calf', label: '小腿圍度', min: -50, max: 50 },
];

export function sculptValue(values: Record<string, number>, key: string): number {
  const raw = values[key];
  if (raw === undefined || !Number.isFinite(raw)) return 0;
  return Math.max(-50, Math.min(50, raw));
}

export function sculptIsNeutral(values: Record<string, number>): boolean {
  return SCULPT_PARAMS.every((p) => sculptValue(values, p.key) === 0);
}

interface BoneAxis {
  a: THREE.Vector3;
  b: THREE.Vector3;
}

interface SculptMeshData {
  mesh: THREE.SkinnedMesh;
  originalPositions: Float32Array;
  bindPositions: Float32Array;
  bindMatrixInverse: THREE.Matrix4;
  /** Flattened [boneIndex, weight] pairs per vertex (weight > 0.03 only). */
  influences: Array<Array<[number, number]>>;
  boneNames: string[];
}

/** Bind-space axis segment for every bone of a skeleton. */
export function computeBoneAxes(skeleton: THREE.Skeleton): BoneAxis[] {
  const bindPos: THREE.Vector3[] = skeleton.bones.map((bone, i) => {
    const inv = skeleton.boneInverses[i];
    const m = inv ? inv.clone().invert() : bone.matrixWorld.clone();
    return new THREE.Vector3().setFromMatrixPosition(m);
  });
  return skeleton.bones.map((bone, i) => {
    const a = bindPos[i];
    const kids = bone.children.filter((c) => (c as THREE.Bone).isBone) as THREE.Bone[];
    let best: THREE.Vector3 | null = null;
    let bestLen = -1;
    for (const kid of kids) {
      const ki = skeleton.bones.indexOf(kid);
      if (ki < 0) continue;
      const len = bindPos[ki].distanceToSquared(a);
      const prefer = !/_(l|r)$/.test(kid.name) ? 1e9 : 0; // chain child beats sided child
      if (len + prefer > bestLen) {
        bestLen = len + prefer;
        best = bindPos[ki];
      }
    }
    if (best) return { a: a.clone(), b: best.clone() };
    // Terminal bone: extend along the incoming direction.
    const parent = bone.parent as THREE.Bone | null;
    const pi = parent && (parent as THREE.Bone).isBone ? skeleton.bones.indexOf(parent) : -1;
    if (pi >= 0) {
      const dir = a.clone().sub(bindPos[pi]);
      const l = dir.length() || 0.05;
      return { a: a.clone(), b: a.clone().add(dir.normalize().multiplyScalar(Math.max(0.03, l * 0.6))) };
    }
    return { a: a.clone(), b: a.clone().add(new THREE.Vector3(0, 0.05, 0)) };
  });
}

export class ExternalSculptEngine {
  private readonly meshData: SculptMeshData[] = [];
  private readonly axesBySkeleton = new Map<THREE.Skeleton, BoneAxis[]>();

  constructor(meshes: THREE.SkinnedMesh[]) {
    for (const mesh of meshes) {
      if (!mesh.skeleton) continue;
      const geo = mesh.geometry;
      const pos = geo.getAttribute('position');
      const si = geo.getAttribute('skinIndex');
      const sw = geo.getAttribute('skinWeight');
      if (!pos || !si || !sw) continue;
      if (!this.axesBySkeleton.has(mesh.skeleton)) {
        this.axesBySkeleton.set(mesh.skeleton, computeBoneAxes(mesh.skeleton));
      }
      const originalPositions = new Float32Array(pos.array);
      const bindPositions = new Float32Array(pos.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
        bindPositions[i * 3] = v.x;
        bindPositions[i * 3 + 1] = v.y;
        bindPositions[i * 3 + 2] = v.z;
      }
      const influences: Array<Array<[number, number]>> = new Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const list: Array<[number, number]> = [];
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w > 0.03) list.push([si.getComponent(i, k), w]);
        }
        influences[i] = list;
      }
      this.meshData.push({
        mesh,
        originalPositions,
        bindPositions,
        bindMatrixInverse: mesh.bindMatrixInverse.clone(),
        influences,
        boneNames: mesh.skeleton.bones.map((b) => b.name),
      });
    }
  }

  get hasData(): boolean {
    return this.meshData.length > 0;
  }

  /**
   * Recomputes geometry positions from the original bind positions plus the
   * current sculpt values. With all-neutral values the original positions
   * are restored exactly.
   */
  apply(values: Record<string, number>, calibration: ExternalCalibration, recomputeNormals: boolean): void {
    const active = SCULPT_PARAMS.map((p) => ({ key: p.key, value: sculptValue(values, p.key) })).filter(
      (p) => p.value !== 0
    );
    const _v = new THREE.Vector3();
    const _axis = new THREE.Vector3();
    const _closest = new THREE.Vector3();
    const _radial = new THREE.Vector3();
    const _disp = new THREE.Vector3();
    const _out = new THREE.Vector3();

    for (const data of this.meshData) {
      const geo = data.mesh.geometry;
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const axes = this.axesBySkeleton.get(data.mesh.skeleton!)!;
      if (active.length === 0) {
        (posAttr.array as Float32Array).set(data.originalPositions);
        posAttr.needsUpdate = true;
        if (recomputeNormals) geo.computeVertexNormals();
        continue;
      }
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < posAttr.count; i++) {
        _v.set(data.bindPositions[i * 3], data.bindPositions[i * 3 + 1], data.bindPositions[i * 3 + 2]);
        _disp.set(0, 0, 0);
        for (const [boneIdx, weight] of data.influences[i]) {
          const axis = axes[boneIdx];
          if (!axis) continue;
          const boneName = data.boneNames[boneIdx];
          const region = regionIdForBone(boneName, calibration);
          const strength = regionStrength(region, calibration);
          if (strength === 0) continue;
          _axis.subVectors(axis.b, axis.a);
          const lenSq = _axis.lengthSq();
          let t = 0;
          if (lenSq > 1e-10) {
            t = Math.max(0, Math.min(1, _v.clone().sub(axis.a).dot(_axis) / lenSq));
          }
          _closest.copy(axis.a).addScaledVector(_axis, t);
          _radial.subVectors(_v, _closest);
          const radialLen = _radial.length();
          if (radialLen < 1e-6) continue;
          _radial.divideScalar(radialLen);
          for (const p of active) {
            const d = paramDisplacement(p.key, p.value, region, t, _radial, radialLen);
            if (d !== 0) _disp.addScaledVector(_radial, d * weight * strength);
          }
        }
        _out.copy(_v).add(_disp).applyMatrix4(data.bindMatrixInverse);
        arr[i * 3] = _out.x;
        arr[i * 3 + 1] = _out.y;
        arr[i * 3 + 2] = _out.z;
      }
      posAttr.needsUpdate = true;
      if (recomputeNormals) geo.computeVertexNormals();
    }
  }

  /** Max absolute bind-space displacement for a single param (measurement / tests). */
  measureMaxDisplacement(
    key: string,
    value: number,
    calibration: ExternalCalibration
  ): number {
    let max = 0;
    const probe: Record<string, number> = { [key]: value };
    const _v = new THREE.Vector3();
    const _axis = new THREE.Vector3();
    const _closest = new THREE.Vector3();
    const _radial = new THREE.Vector3();
    for (const data of this.meshData) {
      const axes = this.axesBySkeleton.get(data.mesh.skeleton!)!;
      const pos = data.mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        _v.set(data.bindPositions[i * 3], data.bindPositions[i * 3 + 1], data.bindPositions[i * 3 + 2]);
        let disp = 0;
        for (const [boneIdx, weight] of data.influences[i]) {
          const axis = axes[boneIdx];
          if (!axis) continue;
          const region = regionIdForBone(data.boneNames[boneIdx], calibration);
          const strength = regionStrength(region, calibration);
          _axis.subVectors(axis.b, axis.a);
          const lenSq = _axis.lengthSq();
          let t = 0;
          if (lenSq > 1e-10) t = Math.max(0, Math.min(1, _v.clone().sub(axis.a).dot(_axis) / lenSq));
          _closest.copy(axis.a).addScaledVector(_axis, t);
          _radial.subVectors(_v, _closest);
          const radialLen = _radial.length();
          if (radialLen < 1e-6) continue;
          _radial.divideScalar(radialLen);
          const d = paramDisplacement(key, sculptValue(probe, key), region, t, _radial, radialLen);
          disp += d * weight * strength;
        }
        if (Math.abs(disp) > max) max = Math.abs(disp);
      }
    }
    return max;
  }
}

const MUSCLE_REGIONS = new Set(['chest', 'waist', 'pelvis', 'upperArm_l', 'upperArm_r', 'forearm_l', 'forearm_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r']);
const ARM_REGIONS = new Set(['upperArm_l', 'upperArm_r']);
const FOREARM_REGIONS = new Set(['forearm_l', 'forearm_r']);
const THIGH_REGIONS = new Set(['thigh_l', 'thigh_r']);
const CALF_REGIONS = new Set(['calf_l', 'calf_r']);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Radial displacement (meters) contributed by one sculpt parameter for one
 * vertex influence. `t` = position along the bone axis segment (0 at joint,
 * 1 at child joint); `radialDir` points away from the axis in bind space
 * (models face +Z, so radialDir.z > 0 is the front of the body).
 */
function paramDisplacement(
  key: string,
  value: number,
  region: string,
  t: number,
  radialDir: THREE.Vector3,
  radialLen: number
): number {
  const n = value / 50; // -1..1
  const axialBump = Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, t))), 0.8);
  switch (key) {
    case 'muscle':
      if (!MUSCLE_REGIONS.has(region)) return 0;
      return radialLen * 0.3 * n * axialBump;
    case 'fat':
      if (!MUSCLE_REGIONS.has(region) && region !== 'neck') return 0;
      return 0.018 * n * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, t))), 0.35);
    case 'deltoid':
      if (!ARM_REGIONS.has(region)) return 0;
      return radialLen * 0.38 * n * Math.pow(1 - t, 1.4);
    case 'chest': {
      if (region !== 'chest') return 0;
      const front = smoothstep(-0.15, 0.55, radialDir.z);
      return radialLen * 0.36 * n * axialBump * front;
    }
    case 'back': {
      if (region !== 'chest' && region !== 'waist') return 0;
      const backBias = smoothstep(-0.15, 0.55, -radialDir.z);
      return radialLen * 0.3 * n * axialBump * backBias;
    }
    case 'abdomen': {
      if (region !== 'waist' && region !== 'pelvis') return 0;
      const front = smoothstep(-0.1, 0.5, radialDir.z);
      const base = region === 'pelvis' ? 0.6 : 1;
      return 0.022 * n * axialBump * front * base;
    }
    case 'biceps':
      if (!ARM_REGIONS.has(region)) return 0;
      return radialLen * 0.32 * n * axialBump;
    case 'forearm':
      if (!FOREARM_REGIONS.has(region)) return 0;
      return radialLen * 0.3 * n * axialBump;
    case 'thigh':
      if (!THIGH_REGIONS.has(region)) return 0;
      return radialLen * 0.3 * n * axialBump;
    case 'calf':
      if (!CALF_REGIONS.has(region)) return 0;
      return radialLen * 0.32 * n * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, 0.12 + 0.88 * t))), 0.8);
    default:
      return 0;
  }
}
