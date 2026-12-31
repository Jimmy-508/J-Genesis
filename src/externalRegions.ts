import * as THREE from 'three';
import type { ExternalCalibration } from './types';

/**
 * Body-region system for external models (V2.0 Phase C).
 *
 * Regions are derived automatically from skin weights: every vertex belongs
 * (by dominant influence) to the region of its bone. The bone -> region map
 * below is the automatic assignment; users may reassign individual bones and
 * tune per-region strength in the calibration panel (Phase C v1). Brush /
 * box-selection tools are explicitly NOT in this round (see spec doc).
 */

export interface RegionDef {
  id: string;
  label: string;
  bones: string[];
}

function sideRegions(side: 'l' | 'r'): RegionDef[] {
  const s = side === 'l' ? '左' : '右';
  return [
    { id: `upperArm_${side}`, label: `${s}上臂`, bones: [`upperarm_${side}`, `upperarm_twist_${side}`] },
    { id: `forearm_${side}`, label: `${s}前臂`, bones: [`lowerarm_${side}`, `lowerarm_twist_${side}`] },
    { id: `hand_${side}`, label: `${s}手掌`, bones: [`hand_${side}`] },
    {
      id: `fingers_${side}`,
      label: `${s}手指`,
      bones: ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [
        `${f}_01_${side}`,
        `${f}_02_${side}`,
        `${f}_03_${side}`,
      ]),
    },
    { id: `thigh_${side}`, label: `${s}大腿`, bones: [`thigh_${side}`] },
    { id: `calf_${side}`, label: `${s}小腿`, bones: [`calf_${side}`] },
    { id: `foot_${side}`, label: `${s}腳掌`, bones: [`foot_${side}`, `ball_${side}`] },
  ];
}

export const REGION_DEFS: readonly RegionDef[] = [
  { id: 'root', label: '根節點', bones: ['Root'] },
  { id: 'pelvis', label: '骨盆', bones: ['pelvis'] },
  { id: 'waist', label: '腰腹', bones: ['spine_01', 'spine_02'] },
  { id: 'chest', label: '胸廓', bones: ['spine_03', 'clavicle_l', 'clavicle_r'] },
  { id: 'neck', label: '頸部', bones: ['neck_01'] },
  { id: 'head', label: '頭部', bones: ['head'] },
  ...sideRegions('l'),
  ...sideRegions('r'),
];

export const REGION_BY_ID: ReadonlyMap<string, RegionDef> = new Map(REGION_DEFS.map((r) => [r.id, r]));

export const DEFAULT_BONE_REGION: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const region of REGION_DEFS) for (const bone of region.bones) map.set(bone, region.id);
  return map;
})();

/** Region of a bone after user calibration overrides. Unknown bones -> 'root'. */
export function regionIdForBone(boneName: string, calibration?: ExternalCalibration): string {
  const override = calibration?.boneRegionOverrides?.[boneName];
  if (override && REGION_BY_ID.has(override)) return override;
  return DEFAULT_BONE_REGION.get(boneName) ?? 'root';
}

/** Per-region strength multiplier from calibration (default 1, clamped 0..2). */
export function regionStrength(regionId: string, calibration?: ExternalCalibration): number {
  const raw = calibration?.regionStrength?.[regionId];
  if (raw === undefined || !Number.isFinite(raw)) return 1;
  return Math.max(0, Math.min(2, raw));
}

export interface RegionStats {
  id: string;
  label: string;
  bones: string[];
  vertexCount: number;
  /** Centroid of dominant-region vertices in bind (scene) space, meters. */
  centroid: [number, number, number];
  /** Axis-aligned bounds in bind space, meters. */
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
}

export interface RegionMeshInput {
  geometry: THREE.BufferGeometry;
  /** Maps geometry-local positions into bind (scene) space. */
  bindMatrix: THREE.Matrix4;
  skeleton: THREE.Skeleton;
}

/**
 * Computes per-region statistics from skin weights (dominant influence wins).
 * Used for the regions.json exchange data and the calibration panel.
 */
export function analyzeRegions(meshes: RegionMeshInput[], calibration?: ExternalCalibration): RegionStats[] {
  const acc = new Map<
    string,
    { count: number; sum: THREE.Vector3; min: THREE.Vector3; max: THREE.Vector3; bones: Set<string> }
  >();
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const si = mesh.geometry.getAttribute('skinIndex');
    const sw = mesh.geometry.getAttribute('skinWeight');
    if (!pos || !si || !sw) continue;
    const boneNames = mesh.skeleton.bones.map((b) => b.name);
    for (let i = 0; i < pos.count; i++) {
      let bestBone = -1;
      let bestW = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bestW) {
          bestW = w;
          bestBone = si.getComponent(i, k);
        }
      }
      if (bestBone < 0 || bestW <= 0) continue;
      const boneName = boneNames[bestBone];
      if (!boneName) continue;
      const regionId = regionIdForBone(boneName, calibration);
      let entry = acc.get(regionId);
      if (!entry) {
        entry = {
          count: 0,
          sum: new THREE.Vector3(),
          min: new THREE.Vector3(Infinity, Infinity, Infinity),
          max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
          bones: new Set(),
        };
        acc.set(regionId, entry);
      }
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
      entry.count++;
      entry.sum.add(v);
      entry.min.min(v);
      entry.max.max(v);
      entry.bones.add(boneName);
    }
  }
  const out: RegionStats[] = [];
  for (const def of REGION_DEFS) {
    const entry = acc.get(def.id);
    if (!entry || entry.count === 0) continue;
    const c = entry.sum.clone().divideScalar(entry.count);
    out.push({
      id: def.id,
      label: def.label,
      bones: [...entry.bones].sort(),
      vertexCount: entry.count,
      centroid: [+c.x.toFixed(4), +c.y.toFixed(4), +c.z.toFixed(4)],
      boundsMin: [+entry.min.x.toFixed(4), +entry.min.y.toFixed(4), +entry.min.z.toFixed(4)],
      boundsMax: [+entry.max.x.toFixed(4), +entry.max.y.toFixed(4), +entry.max.z.toFixed(4)],
    });
  }
  return out;
}

export function createEmptyCalibration(): ExternalCalibration {
  return { boneRegionOverrides: {}, regionStrength: {} };
}
