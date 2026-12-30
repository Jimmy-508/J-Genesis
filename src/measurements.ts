import * as THREE from 'three';
import type { MeasurementsMm, TemplateManifest } from './types';

/**
 * Slices a SkinnedMesh's live morphed/rest triangle mesh with a horizontal plane Y = planeY
 * inside torso lateral envelope |x| <= maxAbsX, and computes the TRUE closed-loop cross-section
 * circumference (mm) — NEVER a naive 2-point straight-line distance!
 */
export function measureHorizontalCircumferenceMm(
  mesh: THREE.SkinnedMesh,
  planeY: number,
  maxAbsX: number,
  centerZHint = 0.01
): number {
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  const idxAttr = geo.getIndex();
  if (!posAttr) return 0;

  // Read live morphed rest positions cleanly (without pose distortion so circumference reflects true body shape!)
  const vCount = posAttr.count;
  const morphPos = geo.morphAttributes.position;
  const infl = mesh.morphTargetInfluences;

  const getP = (vi: number, out: THREE.Vector3): THREE.Vector3 => {
    let x = posAttr.getX(vi);
    let y = posAttr.getY(vi);
    let z = posAttr.getZ(vi);
    if (morphPos && infl) {
      for (let m = 0; m < morphPos.length; m++) {
        const w = infl[m];
        if (!w || Math.abs(w) < 1e-6) continue;
        const ma = morphPos[m];
        x += ma.getX(vi) * w;
        y += ma.getY(vi) * w;
        z += ma.getZ(vi) * w;
      }
    }
    return out.set(x, y, z);
  };

  const triCount = idxAttr ? idxAttr.count / 3 : Math.floor(vCount / 3);
  const pts: Array<{ x: number; z: number }> = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();

  const tryEdge = (p0: THREE.Vector3, p1: THREE.Vector3) => {
    const d0 = p0.y - planeY;
    const d1 = p1.y - planeY;
    if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0) || Math.abs(d1 - d0) < 1e-9) return;
    const t = -d0 / (d1 - d0);
    if (t < 0 || t > 1) return;
    const ix = p0.x + (p1.x - p0.x) * t;
    const iz = p0.z + (p1.z - p0.z) * t;
    if (Math.abs(ix) <= maxAbsX) {
      pts.push({ x: ix, z: iz });
    }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    getP(i0, a);
    getP(i1, b);
    getP(i2, c);
    const minY = Math.min(a.y, b.y, c.y);
    const maxY = Math.max(a.y, b.y, c.y);
    if (planeY < minY || planeY > maxY) continue;
    tryEdge(a, b);
    tryEdge(b, c);
    tryEdge(c, a);
  }

  if (pts.length < 8) return 0;

  // Compute centroid & bin points into 48 angular sectors around the torso loop for clean outer contour perimeter
  let cx = 0;
  let cz = 0;
  for (const p of pts) {
    cx += p.x;
    cz += p.z;
  }
  cx /= pts.length;
  cz = pts.length > 0 ? cz / pts.length : centerZHint;

  const BINS = 48;
  const binR = new Float64Array(BINS);
  const binX = new Float64Array(BINS);
  const binZ = new Float64Array(BINS);
  const binHas = new Uint8Array(BINS);

  for (const p of pts) {
    const dx = p.x - cx;
    const dz = p.z - cz;
    const r = Math.hypot(dx, dz);
    let ang = Math.atan2(dz, dx);
    if (ang < 0) ang += Math.PI * 2;
    const bi = Math.min(BINS - 1, Math.floor((ang / (Math.PI * 2)) * BINS));
    if (!binHas[bi] || r > binR[bi]) {
      binHas[bi] = 1;
      binR[bi] = r;
      binX[bi] = p.x;
      binZ[bi] = p.z;
    }
  }

  const ring: Array<[number, number]> = [];
  for (let i = 0; i < BINS; i++) {
    if (binHas[i]) ring.push([binX[i], binZ[i]]);
  }
  if (ring.length < 6) return 0;

  let perimM = 0;
  for (let i = 0; i < ring.length; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % ring.length];
    perimM += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  }
  return +(perimM * 1000).toFixed(1);
}

/**
 * Evaluates live model-space anatomical distances, real polyline limb lengths,
 * and TRUE closed-loop horizontal cross-section circumferences (mm).
 */
export function computeModelMeasurementsMm(
  meshesByName: Map<string, THREE.SkinnedMesh>,
  manifest: TemplateManifest,
  bonesByName?: Map<string, THREE.Bone>,
  restBoneWorldPos?: Map<string, THREE.Vector3>
): MeasurementsMm {
  const body = meshesByName.get(manifest.landmarks.bodyMesh);
  const eyes = meshesByName.get(manifest.landmarks.eyesMesh);
  if (!body || !eyes) {
    return {
      shoulderWidthMm: 0,
      upperArmWidthMm: 0,
      eyeSpacingMm: 0,
      noseProjectionMm: 0,
    };
  }

  const getMorphedRestVertex = (mesh: THREE.SkinnedMesh, vi: number, out: THREE.Vector3): THREE.Vector3 => {
    const posAttr = mesh.geometry.getAttribute('position');
    let x = posAttr.getX(vi);
    let y = posAttr.getY(vi);
    let z = posAttr.getZ(vi);
    const morphPos = mesh.geometry.morphAttributes.position;
    const infl = mesh.morphTargetInfluences;
    if (morphPos && infl) {
      for (let m = 0; m < morphPos.length; m++) {
        const w = infl[m];
        if (!w || Math.abs(w) < 1e-6) continue;
        const ma = morphPos[m];
        x += ma.getX(vi) * w;
        y += ma.getY(vi) * w;
        z += ma.getZ(vi) * w;
      }
    }
    return out.set(x, y, z);
  };

  const pLSh = getMorphedRestVertex(body, manifest.landmarks.leftShoulderVertex, new THREE.Vector3());
  const pRSh = getMorphedRestVertex(body, manifest.landmarks.rightShoulderVertex, new THREE.Vector3());
  const shoulderWidthMm = +(pLSh.distanceTo(pRSh) * 1000).toFixed(1);

  // Upper-arm cross-section diameter at mid-bicep landmark ring
  const tmp = new THREE.Vector3();
  const armPts: THREE.Vector3[] = [];
  for (const vi of manifest.landmarks.rightUpperArmRingVertices) {
    armPts.push(getMorphedRestVertex(body, vi, new THREE.Vector3()));
  }
  let maxArmDiam = 0;
  for (let i = 0; i < armPts.length; i++) {
    for (let j = i + 1; j < armPts.length; j++) {
      const d = armPts[i].distanceTo(armPts[j]);
      if (d > maxArmDiam) maxArmDiam = d;
    }
  }
  const upperArmWidthMm = +(maxArmDiam * 1000).toFixed(1);

  // Eye center-to-center spacing
  const lEyeCenter = new THREE.Vector3();
  for (const vi of manifest.landmarks.leftEyeVertices) {
    lEyeCenter.add(getMorphedRestVertex(eyes, vi, tmp));
  }
  lEyeCenter.divideScalar(Math.max(1, manifest.landmarks.leftEyeVertices.length));

  const rEyeCenter = new THREE.Vector3();
  for (const vi of manifest.landmarks.rightEyeVertices) {
    rEyeCenter.add(getMorphedRestVertex(eyes, vi, tmp));
  }
  rEyeCenter.divideScalar(Math.max(1, manifest.landmarks.rightEyeVertices.length));
  const eyeSpacingMm = +(lEyeCenter.distanceTo(rEyeCenter) * 1000).toFixed(1);

  // Nose tip forward projection from facial reference plane
  const noseTip = getMorphedRestVertex(body, manifest.landmarks.noseTipVertex, new THREE.Vector3());
  let refZ = 0;
  for (const vi of manifest.landmarks.headRefPlaneVertices) {
    refZ += getMorphedRestVertex(body, vi, tmp).z;
  }
  refZ /= Math.max(1, manifest.landmarks.headRefPlaneVertices.length);
  const noseProjectionMm = +((noseTip.z - refZ) * 1000).toFixed(1);

  // Compute live height (barefoot body mesh minY -> maxY), head height, and cross-section planes
  const posAttr = body.geometry.getAttribute('position');
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const heightM = Math.max(0.5, maxY - minY);
  const heightMm = +(heightM * 1000).toFixed(1);

  // Determine exact anatomical section Y heights from live rest bones or proportional landmarks
  const getRestBonePos = (bName: string): THREE.Vector3 | null => {
    if (restBoneWorldPos?.has(bName)) return restBoneWorldPos.get(bName)!;
    if (bonesByName?.has(bName)) {
      const b = bonesByName.get(bName)!;
      return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    }
    return null;
  };

  const pPelvis = getRestBonePos('pelvis');
  const pSpine2 = getRestBonePos('spine_02');
  const pSpine3 = getRestBonePos('spine_03');
  const pNeck = getRestBonePos('neck_01');
  const pShR = getRestBonePos('upperarm_r');
  const pElbR = getRestBonePos('lowerarm_r');
  const pHandR = getRestBonePos('hand_r');
  const pMid3R = getRestBonePos('middle_03_r');
  const pThighR = getRestBonePos('thigh_r');
  const pCalfR = getRestBonePos('calf_r');
  const pFootR = getRestBonePos('foot_r');
  const pBallR = getRestBonePos('ball_r');

  const chestY = pSpine3 && pNeck ? pSpine3.y + (pNeck.y - pSpine3.y) * 0.42 : minY + heightM * 0.725;
  const waistY = pPelvis && pSpine2 ? pPelvis.y + (pSpine2.y - pPelvis.y) * 0.75 : minY + heightM * 0.615;
  const hipY = pPelvis ? pPelvis.y - heightM * 0.022 : minY + heightM * 0.52;

  // Torso X envelope excludes arms hanging at shoulder sides
  const torsoHalfX = Math.max(0.16, (shoulderWidthMm / 1000) * 0.44);
  const chestCircumferenceMm = measureHorizontalCircumferenceMm(body, chestY, torsoHalfX);
  const waistCircumferenceMm = measureHorizontalCircumferenceMm(body, waistY, torsoHalfX * 0.96);
  const hipCircumferenceMm = measureHorizontalCircumferenceMm(body, hipY, torsoHalfX * 1.15);

  // Polyline anatomical limb lengths (shoulder -> elbow -> wrist; hip -> knee -> ankle -> sole)
  const armLengthMm =
    pShR && pElbR && pHandR
      ? +((pShR.distanceTo(pElbR) + pElbR.distanceTo(pHandR)) * 1000).toFixed(1)
      : +(heightM * 0.33 * 1000).toFixed(1);

  const legLengthMm =
    pThighR && pCalfR && pFootR
      ? +((pThighR.distanceTo(pCalfR) + pCalfR.distanceTo(pFootR) + Math.max(0.04, pFootR.y - minY)) * 1000).toFixed(1)
      : +(heightM * 0.52 * 1000).toFixed(1);

  const handLengthMm =
    pHandR && pMid3R
      ? +((pHandR.distanceTo(pMid3R) * 1.18) * 1000).toFixed(1)
      : +(heightM * 0.11 * 1000).toFixed(1);

  const footLengthMm =
    pFootR && pBallR
      ? +((pFootR.distanceTo(pBallR) * 1.92) * 1000).toFixed(1)
      : +(heightM * 0.15 * 1000).toFixed(1);

  // Head height: chin (roughly neck_01.y + 0.025) to vertex crown maxY
  const chinY = pNeck ? pNeck.y + heightM * 0.015 : maxY - heightM / 7.7;
  const headHeightM = Math.max(0.16, maxY - chinY);
  const headBodyRatio = +(heightM / headHeightM).toFixed(2);

  return {
    shoulderWidthMm,
    upperArmWidthMm,
    eyeSpacingMm,
    noseProjectionMm,
    heightMm,
    chestCircumferenceMm,
    waistCircumferenceMm,
    hipCircumferenceMm,
    armLengthMm,
    legLengthMm,
    handLengthMm,
    footLengthMm,
    headBodyRatio,
  };
}
