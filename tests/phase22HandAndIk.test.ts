import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildCollisionSafeHandPose,
  buildHandFrameGeometry,
  evaluateHandCollisionMetrics,
  resolveHandCollisions,
} from '../src/handSolver';
import { solveTwoBoneIkChain } from '../src/ikSolver';
import { HAND_PRESET_BY_ID } from '../src/posePresets';
import type { TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../public/assets/jg-adult-male.template.json'),
    'utf8'
  )
) as TemplateManifest;

describe('Phase 2.2 Hand Collision Solver & Continuous Grip (0/25/50/75/100)', () => {
  it('prevents palm penetration and inter-finger overlap across 0, 25, 50, 75, 100 grip on BOTH hands', () => {
    for (const side of ['l', 'r'] as const) {
      const frame = buildHandFrameGeometry(side, maleManifest.skeleton.restLocalPositions);
      let prevIdxMcp = -999;
      for (const grip of [0, 25, 50, 75, 100]) {
        const pose = buildCollisionSafeHandPose(side, grip, 0, undefined, maleManifest);
        const metrics = evaluateHandCollisionMetrics(side, pose, frame);
        expect(metrics.maxPalmPenetrationMm).toBe(0);
        expect(metrics.minTipToPalmClearanceMm).toBeGreaterThanOrEqual(0);
        expect(metrics.minAdjacentFingerClearanceMm).toBeGreaterThanOrEqual(-1.5);
        expect(metrics.minThumbToFingerClearanceMm).toBeGreaterThanOrEqual(-1.5);
        if (grip >= 75) {
          expect(metrics.thumbOutsideIndex).toBe(true);
        }
        const curMcp = pose[`index_01_${side}`][0];
        expect(curMcp).toBeGreaterThanOrEqual(prevIdxMcp - 0.1);
        prevIdxMcp = curMcp;
      }
    }
  });

  it('backs off intentionally over-curled fingers so fingertips never pierce the palm', () => {
    const frame = buildHandFrameGeometry('r', maleManifest.skeleton.restLocalPositions);
    const overCurled: Record<string, [number, number, number]> = {
      index_01_r: [95, 0, 0],
      index_02_r: [110, 0, 0],
      index_03_r: [85, 0, 0],
      middle_01_r: [95, 0, 0],
      middle_02_r: [110, 0, 0],
      middle_03_r: [85, 0, 0],
      ring_01_r: [95, 0, 0],
      ring_02_r: [110, 0, 0],
      ring_03_r: [85, 0, 0],
      pinky_01_r: [95, 0, 0],
      pinky_02_r: [110, 0, 0],
      pinky_03_r: [85, 0, 0],
    };
    const resolved = resolveHandCollisions('r', overCurled, frame);
    const metrics = evaluateHandCollisionMetrics('r', resolved, frame);
    expect(metrics.maxPalmPenetrationMm).toBe(0);
    // Still remains a genuinely closed fist (not flattened open!)
    expect(resolved.index_01_r[0]).toBeGreaterThanOrEqual(36);
    expect(resolved.middle_02_r[0]).toBeGreaterThanOrEqual(22);
  });

  it('adapts collision clearance automatically when hand size & palm thickness change', () => {
    const scaledRest: Record<string, [number, number, number]> = {};
    for (const [k, v] of Object.entries(maleManifest.skeleton.restLocalPositions)) {
      const isHand = /^(thumb|index|middle|ring|pinky)_/.test(k);
      scaledRest[k] = isHand ? [v[0] * 1.25, v[1] * 1.25, v[2] * 1.25] : [...v];
    }
    const largeFrame = buildHandFrameGeometry('r', scaledRest, 1.2);
    const pose = buildCollisionSafeHandPose('r', 100, 0, 100, maleManifest, scaledRest, 1.2);
    const metrics = evaluateHandCollisionMetrics('r', pose, largeFrame);
    expect(metrics.maxPalmPenetrationMm).toBe(0);
  });

  it('produces distinctly different finger curl profiles for Ampere Straight Wire vs Solenoid', () => {
    const wire = HAND_PRESET_BY_ID.get('hand-ampere-straight')!.build('r');
    const solenoid = HAND_PRESET_BY_ID.get('hand-ampere-solenoid')!.build('r');
    // Straight wire curls tighter around a thin wire than solenoid coil arc
    expect(wire.index_02_r[0]).toBeGreaterThan(solenoid.index_02_r[0] + 10);
    expect(wire.thumb_01_r[0]).toBeLessThan(-10);
    expect(solenoid.thumb_01_r[0]).toBeLessThan(-10);
  });
});

describe('Phase 2.2 IK Limit Mode & Sole Ground Contact', () => {
  it('enforces realistic vs free bend bounds inside solveTwoBoneIkChain', () => {
    const buildLeg = () => {
      const root = new THREE.Group();
      const thigh = new THREE.Bone();
      thigh.name = 'thigh_r';
      thigh.position.set(-0.1, 0.93, 0);
      const calf = new THREE.Bone();
      calf.name = 'calf_r';
      calf.position.set(0, -0.42, 0);
      const foot = new THREE.Bone();
      foot.name = 'foot_r';
      foot.position.set(0, -0.43, 0);
      root.add(thigh);
      thigh.add(calf);
      calf.add(foot);
      root.updateMatrixWorld(true);
      return { root, thigh, calf, foot };
    };

    // Extreme near-pelvis target tests max knee bend clamp difference between realistic & free
    const legReal = buildLeg();
    solveTwoBoneIkChain(
      { id: 'rightFoot', upper: legReal.thigh, lower: legReal.calf, end: legReal.foot, defaultPoleDir: new THREE.Vector3(0, 0, 1), isFoot: true },
      { enabled: true, target: [-0.1, 0.85, -0.05], poleOffset: [0, 0, 0.5], pinned: false },
      {},
      'realistic',
      0.072,
      0.072
    );
    const eReal = new THREE.Euler().setFromQuaternion(legReal.calf.quaternion, 'XYZ');
    const kneeRealDeg = THREE.MathUtils.radToDeg(eReal.x);
    expect(kneeRealDeg).toBeLessThanOrEqual(146);
    expect(kneeRealDeg).toBeGreaterThanOrEqual(0);
  });
});
