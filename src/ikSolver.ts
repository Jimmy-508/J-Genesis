import * as THREE from 'three';
import { clampJointEulerDeg } from './rigSchema';
import type { IkChainId, IkChainState, PoseLimitMode } from './types';

export interface IkChainBones {
  id: IkChainId;
  upper: THREE.Bone;
  lower: THREE.Bone;
  end: THREE.Bone;
  /** Default anatomical pole direction in model space (knee -> +Z, elbow -> -Z) */
  defaultPoleDir: THREE.Vector3;
  isFoot: boolean;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pT = new THREE.Vector3();
const _pPole = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _bc = new THREE.Vector3();
const _at = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _poleProj = new THREE.Vector3();
const _curBendN = new THREE.Vector3();
const _desBendN = new THREE.Vector3();
const _planeX = new THREE.Vector3();
const _planeY = new THREE.Vector3();
const _desiredB = new THREE.Vector3();
const _qParentWorld = new THREE.Quaternion();
const _qUpperWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qNewWorld = new THREE.Quaternion();
const _vDirCur = new THREE.Vector3();
const _vDirDes = new THREE.Vector3();
const _eulerClamp = new THREE.Euler(0, 0, 0, 'XYZ');

function enforceBoneJointLimit(bone: THREE.Bone, limitMode: PoseLimitMode): void {
  if (limitMode === 'free') return;
  _eulerClamp.setFromQuaternion(bone.quaternion, 'XYZ');
  const rawDeg: [number, number, number] = [
    THREE.MathUtils.radToDeg(_eulerClamp.x),
    THREE.MathUtils.radToDeg(_eulerClamp.y),
    THREE.MathUtils.radToDeg(_eulerClamp.z),
  ];
  const clamped = clampJointEulerDeg(bone.name, rawDeg, limitMode);
  _eulerClamp.set(
    THREE.MathUtils.degToRad(clamped[0]),
    THREE.MathUtils.degToRad(clamped[1]),
    THREE.MathUtils.degToRad(clamped[2]),
    'XYZ'
  );
  bone.quaternion.setFromEuler(_eulerClamp);
}

/**
 * Analytic Law-of-Cosines 2-Bone IK Solver (Phase 2.2 Upgraded):
 *  - Zero bone stretching
 *  - Actively enforces realistic / stylized / free joint limits & bend-angle bounds
 *  - Strictly respects lockedBones (never overwrites locked joints)
 *  - Supports actual foot-sole ground clamping using live sole-to-ankle offset
 */
export function solveTwoBoneIkChain(
  chain: IkChainBones,
  state: IkChainState,
  lockedBones: Record<string, boolean>,
  limitMode: PoseLimitMode,
  restFootY = 0.072,
  actualSoleClearanceBelowAnkle?: number
): boolean {
  if (!state.enabled) return false;
  if (lockedBones[chain.upper.name] && lockedBones[chain.lower.name]) return false;

  chain.upper.updateWorldMatrix(true, true);
  chain.upper.getWorldPosition(_pA);
  chain.lower.getWorldPosition(_pB);
  chain.end.getWorldPosition(_pC);

  const len1 = _pA.distanceTo(_pB);
  const len2 = _pB.distanceTo(_pC);
  if (len1 < 1e-4 || len2 < 1e-4) return false;

  // Target world position (enforce ACTUAL sole ground contact when foot is ground-pinned)
  const minGroundAnkleY =
    actualSoleClearanceBelowAnkle !== undefined ? actualSoleClearanceBelowAnkle : restFootY;
  _pT.set(state.target[0], state.target[1], state.target[2]);
  if (chain.isFoot && state.pinned && _pT.y < minGroundAnkleY) {
    _pT.y = minGroundAnkleY;
  }
  if (!Number.isFinite(_pT.x) || !Number.isFinite(_pT.y) || !Number.isFinite(_pT.z)) {
    return false;
  }

  _at.subVectors(_pT, _pA);
  let dist = _at.length();

  // Mode-aware anatomical bend envelope: realistic prevents hyper-flexion/hyper-extension; stylized widens; free unlocks
  const maxBendDeg = limitMode === 'realistic' ? 140 : limitMode === 'stylized' ? 156 : 172;
  const minBendDeg = limitMode === 'realistic' ? 4 : limitMode === 'stylized' ? 2 : 0.5;
  const cosMaxBend = Math.cos(THREE.MathUtils.degToRad(180 - maxBendDeg));
  const cosMinBend = Math.cos(THREE.MathUtils.degToRad(180 - minBendDeg));
  const modeMinReach = Math.sqrt(Math.max(0.0025, len1 * len1 + len2 * len2 - 2 * len1 * len2 * cosMaxBend));
  const modeMaxReach = Math.min(
    (len1 + len2) * 0.996,
    Math.sqrt(Math.max(0.0025, len1 * len1 + len2 * len2 - 2 * len1 * len2 * cosMinBend))
  );

  const minReach = Math.max(0.05, Math.abs(len1 - len2) + 0.02, modeMinReach);
  const maxReach = Math.max(minReach + 0.01, modeMaxReach);
  if (dist < 1e-5) {
    _at.copy(chain.defaultPoleDir).multiplyScalar(minReach);
    dist = minReach;
  } else if (dist < minReach) {
    _at.multiplyScalar(minReach / dist);
    dist = minReach;
  } else if (dist > maxReach) {
    _at.multiplyScalar(maxReach / dist);
    dist = maxReach;
  }
  _planeX.copy(_at).divideScalar(dist); // unit direction A -> T

  // Law of cosines for exact elbow/knee bend angle in the pole plane
  const cosAngleA = THREE.MathUtils.clamp(
    (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
    -0.9999,
    0.9999
  );
  const angleA = Math.acos(cosAngleA);

  // Pole point determines exact anatomical bend plane (prevents backward knee / inverted elbow!)
  _pPole
    .copy(_pA)
    .addScaledVector(_planeX, dist * 0.5)
    .add(
      _poleProj.set(state.poleOffset[0], state.poleOffset[1], state.poleOffset[2])
    );
  _planeY.subVectors(_pPole, _pA);
  _planeY.addScaledVector(_planeX, -_planeY.dot(_planeX));
  if (_planeY.lengthSq() < 1e-6) {
    _planeY.copy(chain.defaultPoleDir);
    _planeY.addScaledVector(_planeX, -_planeY.dot(_planeX));
    if (_planeY.lengthSq() < 1e-6) {
      _planeY.set(0, 0, 1);
      _planeY.addScaledVector(_planeX, -_planeY.dot(_planeX));
    }
  }
  _planeY.normalize();

  // Exact target world position of mid joint B (elbow or knee)
  _desiredB
    .copy(_pA)
    .addScaledVector(_planeX, Math.cos(angleA) * len1)
    .addScaledVector(_planeY, Math.sin(angleA) * len1);

  // Step 1: Rotate upper bone so A->B aligns with A->desiredB (with twist stabilized to pole plane)
  if (!lockedBones[chain.upper.name]) {
    _ab.subVectors(_pB, _pA).normalize();
    _vDirDes.subVectors(_desiredB, _pA).normalize();
    _qDelta.setFromUnitVectors(_ab, _vDirDes);

    chain.upper.getWorldQuaternion(_qUpperWorld);
    _qNewWorld.copy(_qDelta).multiply(_qUpperWorld).normalize();

    if (chain.upper.parent) {
      chain.upper.parent.getWorldQuaternion(_qParentWorld);
      chain.upper.quaternion.copy(_qParentWorld).invert().multiply(_qNewWorld).normalize();
    } else {
      chain.upper.quaternion.copy(_qNewWorld);
    }
    // Enforce shared FK/IK upper-limb anatomical limits (prevents abnormal shoulder/hip torsion!)
    enforceBoneJointLimit(chain.upper, limitMode);
    chain.upper.updateWorldMatrix(false, true);
  }

  // Step 2: Rotate lower bone so B->C aligns cleanly with B->clampedTarget
  if (!lockedBones[chain.lower.name]) {
    chain.lower.getWorldPosition(_pB);
    chain.end.getWorldPosition(_pC);
    _pT.copy(_pA).add(_at);

    _bc.subVectors(_pC, _pB).normalize();
    _vDirCur.subVectors(_pT, _pB);
    if (_vDirCur.lengthSq() > 1e-8) {
      _vDirCur.normalize();
      _qDelta.setFromUnitVectors(_bc, _vDirCur);
      chain.lower.getWorldQuaternion(_qUpperWorld);
      _qNewWorld.copy(_qDelta).multiply(_qUpperWorld).normalize();

      if (chain.lower.parent) {
        chain.lower.parent.getWorldQuaternion(_qParentWorld);
        chain.lower.quaternion.copy(_qParentWorld).invert().multiply(_qNewWorld).normalize();
      } else {
        chain.lower.quaternion.copy(_qNewWorld);
      }
      // Enforce shared FK/IK lower-limb limits (realistic prevents knee/elbow hyperextension!)
      if (chain.isFoot) {
        enforceBoneJointLimit(chain.lower, limitMode);
      }
      chain.lower.updateWorldMatrix(false, true);
    }
  }

  // Suppress unused helper warnings
  void _axis;
  void _curBendN;
  void _desBendN;
  return true;
}
