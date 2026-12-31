import * as THREE from 'three';
import type { HairStyleId } from './types';
import { buildClumpHairstyle, NEUTRAL_HAIR_PARAMS, type HairParams } from './hairClumps';

/**
 * Hairstyle catalog + skull fitting.
 *
 * Generation mechanism (Jimmy ruling 2026-12-31): ALL styles are built by
 * the solid-clump engine (hairClumps.ts) from per-style recipes
 * (hairRecipes.ts), with four user parameters (fringe / side / back length
 * + volume) applied on top. The ribbon + base-shell builders that used to
 * live in this file are RETIRED — no catalog style routes through them any
 * more (Jimmy's verdict on ribbons: 像西瓜皮）. The 15 style ids are
 * unchanged, so legacy saves keep resolving to the same named styles.
 */

export interface HairStyleMeta {
  id: HairStyleId;
  name: string;
  description: string;
}

export const HAIR_STYLE_CATALOG: readonly HairStyleMeta[] = [
  { id: 'short-crisp', name: '俐落短髮', description: '清爽層次短剪與俐落斜拂前額瀏海' },
  { id: 'short-natural', name: '自然短髮', description: '柔和蓬鬆空氣感與自然額線碎瀏海' },
  { id: 'side-part', name: '側分短髮', description: '三七側分流暢髮流與斜掠大瀏海' },
  { id: 'textured-fluffy', name: '蓬鬆碎髮', description: '立體動感層次碎束與修飾鬢角' },
  { id: 'medium-layered', name: '中長髮', description: '及肩柔順層次內扣與臉側修飾長束' },
  { id: 'long-flowing', name: '長髮', description: '過肩垂墜分層長髮與柔美空氣瀏海' },
  { id: 'ren-layered', name: 'REN 層次短髮', description: 'JG-M001 REN 專屬：分束瀏海落至眉線、髮旋髮流、覆耳側束與漸短頸後' },
  { id: 'ren-clump', name: 'REN・束感層次', description: 'JG-M001 REN 定版：實心髮束塊——分束瀏海落至眉線、髮旋密合、側束覆耳下、後髮覆頸至頸部上段' },
  { id: 'urban-crisp', name: '都會俐落短髮', description: '緊貼頭型的短分束瀏海、兩側收淨、頸後漸短——俐落都會輪廓（新目錄）' },
  { id: 'deep-side-part', name: '三七深側分', description: '深側分大片斜掠瀏海、髮流單向收束、不對稱份量感（新目錄）' },
  { id: 'tousled-volume', name: '蓬鬆層次碎髮', description: '高聳髮量、多向碎束與髮旋動勢、瀏海長短錯落（新目錄）' },
  { id: 'curtain-medium', name: '中分簾幕中長髮', description: '中分簾幕瀏海沿臉頰垂至下顎、側後層次落至頸側（新目錄）' },
  { id: 'shoulder-bob', name: '及肩層次鮑伯', description: '鮑伯下襬內彎收至肩線、側邊髮片包覆臉側與耳際（新目錄）' },
  { id: 'long-straight', name: '長直垂墜', description: '長髮自後腦順直垂至背中、額前長束分落臉側（新目錄）' },
  { id: 'long-wave', name: '長捲波浪', description: '長髮波浪束帶起伏垂墜、側邊份量飽滿、簾幕瀏海（新目錄）' },
];

export interface SkullFitMetrics {
  /** Center of cranium relative to head bone origin (in meters) */
  center: THREE.Vector3;
  /** Radii of cranium ellipsoid (rx, ry, rz) in meters */
  rx: number;
  ry: number;
  rz: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Generates the solid-clump geometry for any catalog hairstyle, precisely
 * conformed to the active prototype's cranium (head-bone local
 * coordinates), with the user's four hair parameters applied.
 */
export function buildSculptedHairstyleGeometry(
  styleId: HairStyleId,
  fit: SkullFitMetrics,
  params: HairParams = NEUTRAL_HAIR_PARAMS
): THREE.BufferGeometry {
  return buildClumpHairstyle(styleId, fit, params).geometry;
}

/**
 * Estimates exact anatomical cranium ellipsoid in head-bone local space directly from Body rest vertices:
 * - center.y sits just above the eye line (real human cranium center!)
 * - center.y + ry === crown top (zero floating hair cap!)
 */
export function estimateSkullFitInHeadLocal(
  bodyMesh: THREE.SkinnedMesh,
  headBoneWorld: THREE.Vector3,
  eyeYWorld: number
): SkullFitMetrics {
  const pos = bodyMesh.geometry.getAttribute('position');
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < eyeYWorld - 0.01) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (y > maxY) maxY = y;
    // Measure cranium width & depth strictly above brow/ear level (excluding nose tip & ears!)
    if (y > eyeYWorld + 0.015) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxY)) {
    return { center: new THREE.Vector3(0, 0.055, -0.006), rx: 0.078, ry: 0.104, rz: 0.095 };
  }
  const skullCenterYWorld = eyeYWorld + 0.008;
  const cx = (minX + maxX) * 0.5 - headBoneWorld.x;
  const cy = skullCenterYWorld - headBoneWorld.y;
  const cz = (minZ + maxZ) * 0.5 - headBoneWorld.z - 0.004;
  const rx = clamp((maxX - minX) * 0.505, 0.068, 0.098);
  const ry = clamp(maxY - skullCenterYWorld, 0.088, 0.125);
  const rz = clamp((maxZ - minZ) * 0.505, 0.082, 0.118);
  return { center: new THREE.Vector3(cx, cy, cz), rx, ry, rz };
}
