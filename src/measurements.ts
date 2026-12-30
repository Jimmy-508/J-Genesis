import * as THREE from 'three';
import type { MeasurementsMm, TemplateManifest } from './types';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _lSh = new THREE.Vector3();
const _rSh = new THREE.Vector3();
const _ringCenter = new THREE.Vector3();
const _lEye = new THREE.Vector3();
const _rEye = new THREE.Vector3();

/**
 * Evaluates a skinned & morphed vertex position in model space using Three.js's
 * built-in SkinnedMesh.getVertexPosition (applies morphTargets + linear blend skinning).
 */
function getModelVertex(mesh: THREE.SkinnedMesh, index: number, out: THREE.Vector3): THREE.Vector3 {
  mesh.getVertexPosition(index, out);
  return out;
}

function getCentroid(
  mesh: THREE.SkinnedMesh,
  indices: number[],
  out: THREE.Vector3
): THREE.Vector3 {
  out.set(0, 0, 0);
  if (indices.length === 0) return out;
  for (const idx of indices) {
    getModelVertex(mesh, idx, _v);
    out.add(_v);
  }
  out.divideScalar(indices.length);
  return out;
}

/**
 * Computes live model-coordinate geometric measurements (in millimeters) directly
 * from the deformed & skinned 3D meshes.
 */
export function computeModelMeasurementsMm(
  meshesByName: Map<string, THREE.SkinnedMesh>,
  manifest: TemplateManifest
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

  // 1. Shoulder width: distance between left & right acromion landmarks (mm)
  const lSh = getModelVertex(body, manifest.landmarks.leftShoulderVertex, _lSh);
  const rSh = getModelVertex(body, manifest.landmarks.rightShoulderVertex, _rSh);
  const shoulderWidthMm = lSh.distanceTo(rSh) * 1000;

  // 2. Right upper arm mid-section cross-sectional diameter (2 * mean radial distance from ring centroid, mm)
  const ring = manifest.landmarks.rightUpperArmRingVertices;
  const ringCenter = getCentroid(body, ring, _ringCenter);
  let sumRad = 0;
  for (const idx of ring) {
    getModelVertex(body, idx, _v);
    sumRad += _v.distanceTo(ringCenter);
  }
  const upperArmWidthMm = ring.length > 0 ? (2 * (sumRad / ring.length)) * 1000 : 0;

  // 3. Eye spacing (inter-pupillary / eyeball center-to-center distance, mm)
  const lEye = getCentroid(eyes, manifest.landmarks.leftEyeVertices, _lEye);
  const rEye = getCentroid(eyes, manifest.landmarks.rightEyeVertices, _rEye);
  const eyeSpacingMm = lEye.distanceTo(rEye) * 1000;

  // 4. Nose tip projection: Z distance from head reference plane to nose tip (mm)
  const refCenter = getCentroid(body, manifest.landmarks.headRefPlaneVertices, _acc);
  getModelVertex(body, manifest.landmarks.noseTipVertex, _v2);
  const noseProjectionMm = (_v2.z - refCenter.z) * 1000;

  return {
    shoulderWidthMm: +shoulderWidthMm.toFixed(2),
    upperArmWidthMm: +upperArmWidthMm.toFixed(2),
    eyeSpacingMm: +eyeSpacingMm.toFixed(2),
    noseProjectionMm: +noseProjectionMm.toFixed(2),
  };
}
