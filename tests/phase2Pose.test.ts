import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildHandMacroRotations,
  clampJointEulerDeg,
  getDefaultIkChains,
  JOINT_SPEC_BY_BONE,
  JOINT_SPECS,
  jointDegToQuaternion,
  mirrorPoseDomain,
  quaternionToJointDeg,
} from '../src/rigSchema';
import { solveTwoBoneIkChain } from '../src/ikSolver';
import {
  applyJPoseToPoseDomain,
  BUILTIN_HAND_PRESETS,
  BUILTIN_POSE_PRESETS,
  exportPoseToJPose,
  parseAndValidateJPose,
} from '../src/posePresets';
import { createStudioProject, parseAndValidateStudioProjectJson } from '../src/projectSchema';
import type { PoseDomain, TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../public/assets/jg-adult-male.template.json'),
    'utf8'
  )
) as TemplateManifest;

const neutralManifest = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../public/assets/jg-adult-demo.template.json'),
    'utf8'
  )
) as TemplateManifest;

describe('Phase 2 Rig Schema & 57-Bone Articulation', () => {
  it('defines all 57 standardized humanoid joints matching the upgraded male GLB', () => {
    expect(JOINT_SPECS.length).toBe(57);
    expect(maleManifest.skeleton.boneCount).toBe(57);
    for (const bone of maleManifest.skeleton.bones) {
      expect(JOINT_SPEC_BY_BONE.has(bone)).toBe(true);
    }
    // Includes 4 progressive arm twist bones for forearm pronation/supination & upperarm twist
    expect(JOINT_SPEC_BY_BONE.has('lowerarm_twist_l')).toBe(true);
    expect(JOINT_SPEC_BY_BONE.has('lowerarm_twist_r')).toBe(true);
    expect(JOINT_SPEC_BY_BONE.has('upperarm_twist_l')).toBe(true);
    expect(JOINT_SPEC_BY_BONE.has('upperarm_twist_r')).toBe(true);
  });

  it('enforces realistic, stylized, and free joint angle limits properly', () => {
    const realisticKnee = clampJointEulerDeg('calf_r', [200, 45, -30], 'realistic');
    expect(realisticKnee[0]).toBeLessThanOrEqual(145);
    expect(realisticKnee[0]).toBeGreaterThanOrEqual(0);
    expect(Math.abs(realisticKnee[1])).toBeLessThanOrEqual(15);
    expect(realisticKnee[2]).toBe(0);

    const stylizedKnee = clampJointEulerDeg('calf_r', [155, 0, 0], 'stylized');
    expect(stylizedKnee[0]).toBe(155);

    const freeKnee = clampJointEulerDeg('calf_r', [170, 20, -15], 'free');
    expect(freeKnee).toEqual([170, 20, -15]);

    // Sanitizes NaN / Infinity safely even in free mode
    const bad = clampJointEulerDeg('head', [Number.NaN, Number.POSITIVE_INFINITY, -999], 'free');
    expect(bad).toEqual([0, 0, -180]);
  });

  it('round-trips Euler degrees <-> Quaternion accurately including longitudinal forearm twist', () => {
    const q1 = jointDegToQuaternion('head', [18, -32, 12]);
    const e1 = quaternionToJointDeg('head', q1);
    expect(Math.abs(e1[0] - 18)).toBeLessThan(0.5);
    expect(Math.abs(e1[1] - -32)).toBeLessThan(0.5);
    expect(Math.abs(e1[2] - 12)).toBeLessThan(0.5);

    // Forearm twist rotates around longitudinal limb axis (deg[0]) rather than raw world Y
    const qTwist = jointDegToQuaternion('lowerarm_twist_r', [72, 0, 0]);
    const eTwist = quaternionToJointDeg('lowerarm_twist_r', qTwist);
    expect(Math.abs(eTwist[0] - 72)).toBeLessThan(0.5);
  });

  it('mirrors left and right pose joints accurately across sagittal plane', () => {
    const base = createStudioProject('jg-adult-male', '0.1.0').pose;
    base.boneRotations = {
      head: [10, 25, -8],
      upperarm_r: [-60, 15, -20],
      lowerarm_r: [-85, 0, 0],
      lowerarm_twist_r: [45, 0, 0],
    };
    const mirrored = mirrorPoseDomain(base);
    expect(mirrored.boneRotations?.head).toEqual([10, -25, 8]);
    expect(mirrored.boneRotations?.upperarm_l).toEqual([-60, -15, 20]);
    expect(mirrored.boneRotations?.lowerarm_l).toEqual([-85, 0, 0]);
    expect(mirrored.boneRotations?.lowerarm_twist_l).toEqual([-45, 0, 0]);
  });

  it('generates whole-hand macro rotations covering all 5 fingers & thumb opposition', () => {
    const fistR = buildHandMacroRotations('r', 1.0, 0, 0.9);
    expect(Object.keys(fistR).length).toBeGreaterThanOrEqual(15);
    expect(fistR.index_01_r[0]).toBeGreaterThan(70);
    expect(fistR.thumb_01_r[1]).not.toBe(0);
  });
});

describe('Phase 2 Analytic 2-Bone IK Solver', () => {
  function buildTestArmChain(): {
    root: THREE.Group;
    upper: THREE.Bone;
    lower: THREE.Bone;
    end: THREE.Bone;
  } {
    const root = new THREE.Group();
    const upper = new THREE.Bone();
    upper.name = 'upperarm_r';
    upper.position.set(-0.2, 1.4, 0);
    const lower = new THREE.Bone();
    lower.name = 'lowerarm_r';
    lower.position.set(-0.28, -0.05, 0);
    const end = new THREE.Bone();
    end.name = 'hand_r';
    end.position.set(-0.26, -0.04, 0);
    root.add(upper);
    upper.add(lower);
    lower.add(end);
    root.updateMatrixWorld(true);
    return { root, upper, lower, end };
  }

  it('reaches a valid target accurately without bone stretching', () => {
    const { root, upper, lower, end } = buildTestArmChain();
    const l1Before = lower.position.length();
    const l2Before = end.position.length();

    const target: [number, number, number] = [-0.45, 1.25, 0.25];
    const ok = solveTwoBoneIkChain(
      {
        id: 'rightHand',
        upper,
        lower,
        end,
        defaultPoleDir: new THREE.Vector3(0, -0.25, -1),
        isFoot: false,
      },
      { enabled: true, target, poleOffset: [0, -0.25, -0.5], pinned: false },
      {},
      'realistic',
      0.08
    );
    expect(ok).toBe(true);
    root.updateMatrixWorld(true);

    const endPos = new THREE.Vector3();
    end.getWorldPosition(endPos);
    const err = endPos.distanceTo(new THREE.Vector3(...target));
    expect(err).toBeLessThan(0.015);
    // Zero bone stretching
    expect(Math.abs(lower.position.length() - l1Before)).toBeLessThan(1e-6);
    expect(Math.abs(end.position.length() - l2Before)).toBeLessThan(1e-6);
  });

  it('handles unreachable IK targets safely without NaN or collapse', () => {
    const { root, upper, lower, end } = buildTestArmChain();
    const ok = solveTwoBoneIkChain(
      {
        id: 'rightHand',
        upper,
        lower,
        end,
        defaultPoleDir: new THREE.Vector3(0, -0.25, -1),
        isFoot: false,
      },
      { enabled: true, target: [-8.0, 6.0, 5.0], poleOffset: [0, -0.2, -0.5], pinned: false },
      {},
      'realistic',
      0.08
    );
    expect(ok).toBe(true);
    root.updateMatrixWorld(true);
    expect(Number.isFinite(upper.quaternion.x)).toBe(true);
    expect(Number.isFinite(lower.quaternion.w)).toBe(true);
    const endPos = new THREE.Vector3();
    end.getWorldPosition(endPos);
    expect(Number.isFinite(endPos.x) && Number.isFinite(endPos.y) && Number.isFinite(endPos.z)).toBe(true);
  });

  it('clamps pinned foot IK target above ground level (Y >= restFootY)', () => {
    const root = new THREE.Group();
    const thigh = new THREE.Bone();
    thigh.position.set(-0.1, 0.9, 0);
    const calf = new THREE.Bone();
    calf.position.set(0, -0.43, 0);
    const foot = new THREE.Bone();
    foot.position.set(0, -0.41, 0);
    root.add(thigh);
    thigh.add(calf);
    calf.add(foot);
    root.updateMatrixWorld(true);

    solveTwoBoneIkChain(
      {
        id: 'rightFoot',
        upper: thigh,
        lower: calf,
        end: foot,
        defaultPoleDir: new THREE.Vector3(0, 0, 1),
        isFoot: true,
      },
      { enabled: true, target: [-0.1, -0.5, 0.15], poleOffset: [0, 0, 0.5], pinned: true },
      {},
      'realistic',
      0.06
    );
    root.updateMatrixWorld(true);
    const footPos = new THREE.Vector3();
    foot.getWorldPosition(footPos);
    expect(footPos.y).toBeGreaterThanOrEqual(0.05);
  });
});

describe('Phase 2.1 Pose Library & .jpose Portable Format', () => {
  it('includes at least 18 built-in full-body poses and 10 L/R hand gesture presets', () => {
    expect(BUILTIN_POSE_PRESETS.length).toBeGreaterThanOrEqual(18);
    expect(BUILTIN_HAND_PRESETS.length).toBe(10);
    const handIds = BUILTIN_HAND_PRESETS.map((p) => p.id);
    expect(handIds).toContain('hand-ampere-straight');
    expect(handIds).toContain('hand-ampere-solenoid');
    // Both left and right hand builders work cleanly
    for (const hp of BUILTIN_HAND_PRESETS) {
      expect(Object.keys(hp.build('l')).length).toBeGreaterThan(0);
      expect(Object.keys(hp.build('r')).length).toBeGreaterThan(0);
    }
  });

  it('exports pure pose-only .jpose with Quaternions and transfers cleanly across 57-bone <-> 53-bone rigs', () => {
    const maleProj = createStudioProject('jg-adult-male', '0.1.0');
    maleProj.shape.params.shoulderWidth = 88;
    maleProj.pose.boneRotations = {
      head: [-6, 18, 0],
      upperarm_r: [-70, 12, -14],
      lowerarm_r: [-80, 0, 0],
      lowerarm_twist_r: [60, 0, 0],
    };
    maleProj.pose.pelvisOffset = [0, -0.18, 0];

    const exported = exportPoseToJPose(maleProj.pose, '測試戰鬥姿勢', maleManifest);
    // Pure pose data: must NOT contain shape/outfit/material/skin fields
    expect('shape' in (exported as unknown as Record<string, unknown>)).toBe(false);
    expect('outfit' in (exported as unknown as Record<string, unknown>)).toBe(false);
    expect(exported.localRotations.upperarm_r).toHaveLength(4);

    const parsed = parseAndValidateJPose(JSON.stringify(exported));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Apply to 53-bone neutral prototype: twist bone safely skipped, pelvis offset scaled by height ratio
    const neutralProj = createStudioProject('jg-adult-demo', '0.2.0');
    neutralProj.shape.params.shoulderWidth = 35;
    const applied = applyJPoseToPoseDomain(neutralProj.pose, parsed.data, neutralManifest);
    expect(applied.skippedBones).toContain('lowerarm_twist_r');
    expect(applied.pose.boneRotations?.upperarm_r?.[0]).toBeCloseTo(-70, 0);
    expect(applied.pose.pelvisOffset?.[1]).toBeCloseTo(-0.18 * (neutralManifest.heightMeters / 1.74), 3);
    // Original body shape stays strictly intact
    expect(neutralProj.shape.params.shoulderWidth).toBe(35);
  });

  it('rejects malformed or incompatible-rig .jpose files cleanly', () => {
    const badRig = parseAndValidateJPose(
      JSON.stringify({
        formatVersion: 1,
        poseId: 'bad-1',
        poseName: '四足動物姿勢',
        rigId: 'quadruped-dog-rig',
        rigVersion: '1.0.0',
        localRotations: {},
      })
    );
    expect(badRig.ok).toBe(false);

    const badJson = parseAndValidateJPose('{not valid json');
    expect(badJson.ok).toBe(false);
  });

  it('preserves Phase 2 pose data through StudioProjectDocument v2 JSON round-trip', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.pose.mode = 'stylized';
    doc.pose.boneRotations = {
      spine_02: [12, -15, 0],
      thigh_r: [-75, 0, 5],
      calf_r: [90, 0, 0],
    };
    doc.pose.ikChains = getDefaultIkChains();
    doc.pose.ikChains.rightHand.enabled = true;
    doc.pose.ikChains.rightHand.target = [-0.35, 1.32, 0.38];

    const parsed = parseAndValidateStudioProjectJson(
      JSON.stringify(doc),
      'jg-adult-male',
      '0.1.0',
      maleManifest
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restoredPose: PoseDomain = parsed.data.pose;
    expect(restoredPose.mode).toBe('stylized');
    expect(restoredPose.boneRotations?.calf_r).toEqual([90, 0, 0]);
    expect(restoredPose.ikChains?.rightHand.enabled).toBe(true);
    expect(restoredPose.ikChains?.rightHand.target).toEqual([-0.35, 1.32, 0.38]);
  });
});
