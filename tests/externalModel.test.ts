import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  analyzeExternalModel,
  CANONICAL_BONE_PARENTS,
  CORE_BONE_NAMES,
  createExternalPoseDomain,
  gradeSkeleton,
  STANDARD_BONE_NAMES,
  type SkeletonGradeInput,
} from '../src/externalModel';
import { ExternalModelController } from '../src/externalRig';

function fullGradeInput(overrides: Partial<SkeletonGradeInput> = {}): SkeletonGradeInput {
  return {
    jointNames: [...STANDARD_BONE_NAMES],
    parentByJoint: { ...CANONICAL_BONE_PARENTS },
    ibmPresent: true,
    ibmMaxDeviationMm: 0.001,
    hasSkinnedMesh: true,
    ...overrides,
  };
}

describe('gradeSkeleton (A/B/C/D compatibility grading)', () => {
  it('grades a full 57-bone canonical rig with sane IBM as A', () => {
    const r = gradeSkeleton(fullGradeInput());
    expect(r.grade).toBe('A');
    expect(r.matchedBones).toHaveLength(57);
    expect(r.missingBones).toHaveLength(0);
    expect(r.hierarchyMismatches).toHaveLength(0);
  });

  it('downgrades to C when hierarchy differs even though all names match', () => {
    const parents = { ...CANONICAL_BONE_PARENTS, head: 'spine_03' };
    const r = gradeSkeleton(fullGradeInput({ parentByJoint: parents }));
    expect(r.grade).toBe('C');
    expect(r.hierarchyMismatches).toEqual([
      { bone: 'head', expectedParent: 'neck_01', actualParent: 'spine_03' },
    ]);
  });

  it('downgrades to C when IBM is missing or inconsistent', () => {
    expect(gradeSkeleton(fullGradeInput({ ibmPresent: false })).grade).toBe('C');
    expect(gradeSkeleton(fullGradeInput({ ibmMaxDeviationMm: 25 })).grade).toBe('C');
    expect(gradeSkeleton(fullGradeInput({ ibmMaxDeviationMm: null })).grade).toBe('C');
  });

  it('grades core-complete rigs missing finger bones as B and lists the missing bones', () => {
    const kept = STANDARD_BONE_NAMES.filter((n) => !/^(thumb|index|middle|ring|pinky)_/.test(n));
    const parents: Record<string, string | null> = {};
    for (const n of kept) parents[n] = CANONICAL_BONE_PARENTS[n];
    const r = gradeSkeleton(fullGradeInput({ jointNames: kept, parentByJoint: parents }));
    expect(r.grade).toBe('B');
    expect(r.missingBones).toHaveLength(30);
    for (const core of CORE_BONE_NAMES) expect(r.matchedBones).toContain(core);
  });

  it('grades foreign-named skeletons as C (manual mapping territory)', () => {
    const r = gradeSkeleton(
      fullGradeInput({
        jointNames: ['Hips', 'Spine', 'Head', 'LeftArm'],
        parentByJoint: { Hips: null, Spine: 'Hips', Head: 'Spine', LeftArm: 'Spine' },
      })
    );
    expect(r.grade).toBe('C');
    expect(r.matchedBones).toHaveLength(0);
  });

  it('grades models without a usable skeleton as D', () => {
    expect(gradeSkeleton(fullGradeInput({ jointNames: [], parentByJoint: {} })).grade).toBe('D');
    expect(gradeSkeleton(fullGradeInput({ hasSkinnedMesh: false })).grade).toBe('D');
  });
});

/** Builds a small synthetic skinned character with the canonical 57-bone rig. */
function buildSyntheticCharacter(missing: string[] = []): THREE.Group {
  const group = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  const order = [...STANDARD_BONE_NAMES].filter((n) => !missing.includes(n));
  // Create in canonical dependency order (parents first).
  const created = new Set<string>();
  const pending = [...order];
  while (pending.length > 0) {
    const name = pending.shift()!;
    const parentName = CANONICAL_BONE_PARENTS[name];
    if (parentName && !created.has(parentName) && !missing.includes(parentName)) {
      pending.push(name);
      continue;
    }
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(0, name === 'pelvis' ? 0.95 : 0.08, 0);
    bones.set(name, bone);
    created.add(name);
    if (parentName && bones.has(parentName)) bones.get(parentName)!.add(bone);
    else group.add(bone);
  }
  const boneList = order.map((n) => bones.get(n)!).filter(Boolean);

  const geo = new THREE.BoxGeometry(0.4, 1.8, 0.25, 1, 4, 1);
  const posCount = geo.getAttribute('position').count;
  const skinIndex = new Uint16Array(posCount * 4);
  const skinWeight = new Float32Array(posCount * 4);
  const pelvisIdx = Math.max(0, boneList.findIndex((b) => b.name === 'pelvis'));
  for (let v = 0; v < posCount; v++) {
    skinIndex[v * 4] = pelvisIdx;
    skinWeight[v * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const mesh = new THREE.SkinnedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xcc8866, emissive: 0x110022 })
  );
  mesh.add(bones.get('Root') ?? boneList[0]);
  mesh.bind(new THREE.Skeleton(boneList));
  group.add(mesh);
  group.updateMatrixWorld(true);
  return group;
}

describe('analyzeExternalModel + ExternalModelController', () => {
  it('analyzes a synthetic canonical rig as grade A with measured counts', () => {
    const scene = buildSyntheticCharacter();
    const info = analyzeExternalModel(scene, {
      displayName: 'Synthetic',
      fileName: 'synthetic.glb',
      format: 'GLB',
      byteLength: 1234,
    });
    expect(info.grade).toBe('A');
    expect(info.boneCount).toBe(57);
    expect(info.materialCount).toBe(1);
    expect(info.triangleCount).toBeGreaterThan(0);
    expect(info.poseCapable).toBe(true);
    expect(info.sculptCapable).toBe(false);
    expect(info.ibmPresent).toBe(true);
    expect(info.ibmMaxDeviationMm).not.toBeNull();
    expect(info.ibmMaxDeviationMm!).toBeLessThan(2);
    const pelvis = info.joints.find((j) => j.name === 'pelvis');
    expect(pelvis?.weightedVertexCount).toBeGreaterThan(0);
  });

  it('applies FK pose rotations to the model own bones and resets cleanly', () => {
    const controller = ExternalModelController.fromScene(buildSyntheticCharacter(), {
      displayName: 'Synthetic',
      fileName: 'synthetic.glb',
      format: 'GLB',
      byteLength: 10,
    });
    const pose = createExternalPoseDomain();
    pose.boneRotations = { head: [0, 40, 0], lowerarm_r: [55, 0, 0] };
    controller.applyPose(pose);
    const head = controller.bonesByName.get('head')!;
    const e = new THREE.Euler().setFromQuaternion(head.quaternion, 'XYZ');
    expect(THREE.MathUtils.radToDeg(e.y)).toBeCloseTo(40, 0);
    controller.applyPose(createExternalPoseDomain());
    const e2 = new THREE.Euler().setFromQuaternion(head.quaternion, 'XYZ');
    expect(Math.abs(THREE.MathUtils.radToDeg(e2.y))).toBeLessThan(0.01);
    controller.dispose();
  });

  it('restores the exact original material instances after clay/wireframe detours', () => {
    const controller = ExternalModelController.fromScene(buildSyntheticCharacter(), {
      displayName: 'Synthetic',
      fileName: 'synthetic.glb',
      format: 'GLB',
      byteLength: 10,
    });
    const mesh = controller.meshes[0];
    const original = mesh.material;
    controller.setViewMode('clay');
    expect(mesh.material).not.toBe(original);
    controller.setViewMode('wireframe');
    expect((mesh.material as THREE.Material).type).not.toBe((original as THREE.Material).type);
    controller.setViewMode('skeleton');
    expect(mesh.material).toBe(original);
    controller.setViewMode('original');
    expect(mesh.material).toBe(original);
    controller.dispose();
  });

  it('grades a fingerless variant as B and keeps pose capability', () => {
    const missing = STANDARD_BONE_NAMES.filter((n) => /^(thumb|index|middle|ring|pinky)_/.test(n));
    const info = analyzeExternalModel(buildSyntheticCharacter(missing), {
      displayName: 'NoFingers',
      fileName: 'nofingers.glb',
      format: 'GLB',
      byteLength: 10,
    });
    expect(info.grade).toBe('B');
    expect(info.boneCount).toBe(27);
    expect(info.missingBones).toHaveLength(30);
  });
});
