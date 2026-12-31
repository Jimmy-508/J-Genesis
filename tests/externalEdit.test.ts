import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CANONICAL_BONE_PARENTS, STANDARD_BONE_NAMES, analyzeCapabilities } from '../src/externalModel';
import { ExternalModelController, createEmptyExternalEditState } from '../src/externalRig';
import { ExternalSculptEngine } from '../src/externalSculpt';
import { createEmptyCalibration } from '../src/externalRegions';
import type { ExternalEditState } from '../src/types';

/** Builds a small synthetic skinned character with the canonical 57-bone rig. */
function buildSyntheticCharacter(): THREE.Group {
  const group = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  const order = [...STANDARD_BONE_NAMES];
  const restOffsets: Record<string, [number, number, number]> = {
    Root: [0, 0, 0],
    pelvis: [0, 0.9386, 0.0043],
    spine_01: [0, 0.0777, -0.0318],
    spine_02: [0, 0.0595, 0.0084],
    spine_03: [0, 0.0554, -0.0096],
    neck_01: [0, 0.3572, 0.0393],
    head: [0, 0.0966, 0.0369],
    clavicle_l: [0.0227, 0.2828, 0.05],
    clavicle_r: [-0.0227, 0.2828, 0.05],
    upperarm_l: [0.1827, -0.0296, -0.0043],
    upperarm_r: [-0.1827, -0.0296, -0.0043],
    lowerarm_l: [0.17, -0.191, -0.0019],
    lowerarm_r: [-0.17, -0.191, -0.0019],
    hand_l: [0.1343, -0.1279, 0.1911],
    hand_r: [-0.1343, -0.1279, 0.1911],
    thigh_l: [0.1029, -0.0105, -0.0107],
    thigh_r: [-0.1029, -0.0105, -0.0107],
    calf_l: [0.0414, -0.4245, 0.0324],
    calf_r: [-0.0414, -0.4245, 0.0324],
    foot_l: [0.0522, -0.4324, -0.0121],
    foot_r: [-0.0522, -0.4324, -0.0121],
    ball_l: [0.0039, -0.0634, 0.1255],
    ball_r: [-0.0039, -0.0634, 0.1255],
  };
  const created = new Set<string>();
  const pending = [...order];
  while (pending.length > 0) {
    const name = pending.shift()!;
    const parentName = CANONICAL_BONE_PARENTS[name];
    if (parentName && !created.has(parentName)) {
      pending.push(name);
      continue;
    }
    const bone = new THREE.Bone();
    bone.name = name;
    const off = restOffsets[name] ?? [0, name.endsWith('_l') || name.endsWith('_r') ? 0.03 : 0.05, 0.02];
    bone.position.set(off[0], off[1], off[2]);
    bones.set(name, bone);
    created.add(name);
    if (parentName && bones.has(parentName)) bones.get(parentName)!.add(bone);
    else group.add(bone);
  }
  const boneList = order.map((n) => bones.get(n)!).filter(Boolean);
  const geo = new THREE.BoxGeometry(0.4, 1.8, 0.25, 1, 4, 1);
  geo.translate(0, 0.9, 0);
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
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xcc8866, emissive: 0x110022 }));
  mesh.add(bones.get('Root')!);
  mesh.bind(new THREE.Skeleton(boneList));
  group.add(mesh);
  group.updateMatrixWorld(true);
  return group;
}

function makeController(): ExternalModelController {
  return ExternalModelController.fromScene(buildSyntheticCharacter(), {
    displayName: 'Synthetic',
    fileName: 'synthetic.glb',
    format: 'GLB',
    byteLength: 10,
  });
}

function editWith(mutate: (e: ExternalEditState) => void): ExternalEditState {
  const e = createEmptyExternalEditState();
  mutate(e);
  return e;
}

function worldPos(c: ExternalModelController, bone: string): THREE.Vector3 {
  return c.bonesByName.get(bone)!.getWorldPosition(new THREE.Vector3());
}

describe('external proportions (Phase A)', () => {
  it('neutral proportions reproduce the rest pose exactly', () => {
    const c = makeController();
    const before = worldPos(c, 'head').clone();
    c.setEditState(createEmptyExternalEditState());
    const after = worldPos(c, 'head');
    expect(after.distanceTo(before)).toBeLessThan(1e-6);
    c.dispose();
  });

  it('height +10% scales the head height by ~10% (joint-chain measurement)', () => {
    const c = makeController();
    const restY = worldPos(c, 'head').y;
    const restFootY = worldPos(c, 'foot_l').y;
    c.setEditState(editWith((e) => (e.proportions.values.height = 1.1)));
    const newY = worldPos(c, 'head').y;
    // Chain above the foot scales; measure relative to the (ground-locked) foot.
    const ratio = (newY - worldPos(c, 'foot_l').y) / (restY - restFootY);
    expect(ratio).toBeGreaterThan(1.08);
    expect(ratio).toBeLessThan(1.12);
    c.dispose();
  });

  it('shoulder width +15% widens the shoulder joint distance by ~15%', () => {
    const c = makeController();
    const rest = worldPos(c, 'upperarm_l').distanceTo(worldPos(c, 'upperarm_r'));
    c.setEditState(editWith((e) => (e.proportions.values.shoulderWidth = 1.15)));
    const widened = worldPos(c, 'upperarm_l').distanceTo(worldPos(c, 'upperarm_r'));
    const ratio = widened / rest;
    expect(ratio).toBeGreaterThan(1.13);
    expect(ratio).toBeLessThan(1.17);
    c.dispose();
  });

  it('one-sided thigh length changes only that leg segment', () => {
    const c = makeController();
    const restL = worldPos(c, 'thigh_l').distanceTo(worldPos(c, 'calf_l'));
    const restR = worldPos(c, 'thigh_r').distanceTo(worldPos(c, 'calf_r'));
    c.setEditState(editWith((e) => (e.proportions.values.thighLength_l = 1.1)));
    const newL = worldPos(c, 'thigh_l').distanceTo(worldPos(c, 'calf_l'));
    const newR = worldPos(c, 'thigh_r').distanceTo(worldPos(c, 'calf_r'));
    expect(newL / restL).toBeCloseTo(1.1, 2);
    expect(newR / restR).toBeCloseTo(1, 3);
    c.dispose();
  });

  it('girth does not move the child joint (anti-double-scale compensation)', () => {
    const c = makeController();
    const restCalf = worldPos(c, 'calf_l').clone();
    c.setEditState(editWith((e) => (e.proportions.values.thighGirth_l = 1.35)));
    const calf = worldPos(c, 'calf_l');
    expect(calf.distanceTo(restCalf)).toBeLessThan(1e-4);
    const thigh = c.bonesByName.get('thigh_l')!;
    expect(Math.max(thigh.scale.x, thigh.scale.y, thigh.scale.z)).toBeGreaterThan(1.2);
    c.dispose();
  });

  it('ground lock keeps feet planted when legs lengthen', () => {
    const c = makeController();
    const restFootY = worldPos(c, 'foot_l').y;
    c.setEditState(
      editWith((e) => {
        e.proportions.values.thighLength_l = 1.2;
        e.proportions.values.thighLength_r = 1.2;
        e.proportions.values.calfLength_l = 1.2;
        e.proportions.values.calfLength_r = 1.2;
      })
    );
    expect(Math.abs(worldPos(c, 'foot_l').y - restFootY)).toBeLessThan(0.002);
    c.dispose();
  });

  it('reset returns every bone to rest exactly', () => {
    const c = makeController();
    const restHead = worldPos(c, 'head').clone();
    c.setEditState(
      editWith((e) => {
        e.proportions.values.height = 1.15;
        e.proportions.values.shoulderWidth = 1.2;
        e.proportions.values.thighGirth_l = 1.4;
      })
    );
    c.resetEdits();
    expect(worldPos(c, 'head').distanceTo(restHead)).toBeLessThan(1e-5);
    c.dispose();
  });

  it('poses still apply on top of proportions', () => {
    const c = makeController();
    c.setEditState(editWith((e) => (e.proportions.values.height = 1.1)));
    const pose = c.pose;
    pose.boneRotations = { head: [0, 40, 0] };
    c.applyPose(pose);
    const head = c.bonesByName.get('head')!;
    const e = new THREE.Euler().setFromQuaternion(head.quaternion, 'XYZ');
    expect(Math.abs(THREE.MathUtils.radToDeg(e.y))).toBeGreaterThan(30);
    c.dispose();
  });
});

describe('external local sculpt (Phase B)', () => {
  function buildLimbMesh(): THREE.SkinnedMesh {
    const bones: THREE.Bone[] = [];
    const mk = (name: string, y: number, parent?: THREE.Bone) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(0, y, 0);
      if (parent) parent.add(b);
      bones.push(b);
      return b;
    };
    const thigh = mk('thigh_l', 1.0);
    const calf = mk('calf_l', -0.5, thigh);
    mk('foot_l', -0.5, calf);
    const geo = new THREE.BoxGeometry(0.24, 1.0, 0.24, 2, 10, 2);
    geo.translate(0, 0.5, 0); // spans y 0..1 in bind space; thigh joint at y=1, calf at y=0.5
    const pos = geo.getAttribute('position');
    const skinIndex = new Uint16Array(pos.count * 4);
    const skinWeight = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const idx = y > 0.5 ? 0 : 1; // thigh above mid, calf below
      skinIndex[i * 4] = idx;
      skinWeight[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x8899aa }));
    mesh.add(thigh);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.updateMatrixWorld(true);
    return mesh;
  }

  it('muscle param displaces thigh-region vertices measurably; chest param does not', () => {
    const mesh = buildLimbMesh();
    const engine = new ExternalSculptEngine([mesh]);
    const cal = createEmptyCalibration();
    expect(engine.measureMaxDisplacement('muscle', 50, cal)).toBeGreaterThan(0.004);
    expect(engine.measureMaxDisplacement('chest', 50, cal)).toBe(0);
    expect(engine.measureMaxDisplacement('thigh', 50, cal)).toBeGreaterThan(0.004);
    expect(engine.measureMaxDisplacement('calf', -50, cal)).toBeGreaterThan(0.004);
  });

  it('neutral sculpt restores original positions exactly', () => {
    const mesh = buildLimbMesh();
    const engine = new ExternalSculptEngine([mesh]);
    const cal = createEmptyCalibration();
    const original = new Float32Array(mesh.geometry.getAttribute('position').array);
    engine.apply({ muscle: 50, fat: 30 }, cal, false);
    const displaced = mesh.geometry.getAttribute('position').array as Float32Array;
    let moved = 0;
    for (let i = 0; i < original.length; i++) moved = Math.max(moved, Math.abs(displaced[i] - original[i]));
    expect(moved).toBeGreaterThan(0.002);
    engine.apply({}, cal, false);
    const restored = mesh.geometry.getAttribute('position').array as Float32Array;
    for (let i = 0; i < original.length; i++) expect(restored[i]).toBeCloseTo(original[i], 6);
  });

  it('region strength 0 disables displacement for that region', () => {
    const mesh = buildLimbMesh();
    const engine = new ExternalSculptEngine([mesh]);
    const cal = createEmptyCalibration();
    cal.regionStrength['thigh_l'] = 0;
    cal.regionStrength['calf_l'] = 0;
    expect(engine.measureMaxDisplacement('muscle', 50, cal)).toBe(0);
  });
});

describe('external material overrides (Phase D)', () => {
  it('override changes props; reset restores the exact original values', () => {
    const c = makeController();
    const slot = c.materialSlots[0];
    const mat = slot.material as THREE.MeshStandardMaterial;
    const origColor = mat.color.getHex();
    const origEmissive = mat.emissive.getHex();
    c.setEditState(
      editWith((e) => {
        e.materials[slot.key] = { color: '#ff0000', roughness: 0.25, visible: false };
      })
    );
    expect(mat.color.getHex()).toBe(0xff0000);
    expect(mat.roughness).toBeCloseTo(0.25);
    expect(mat.visible).toBe(false);
    c.resetEdits();
    expect(mat.color.getHex()).toBe(origColor);
    expect(mat.emissive.getHex()).toBe(origEmissive);
    expect(mat.visible).toBe(true);
    // Instance identity preserved throughout (never rebuilt).
    expect(c.meshes[0].material).toBe(mat);
    c.dispose();
  });
});

describe('capability analysis (V2.0 §5)', () => {
  it('grade A gets full proportion/sculpt capabilities; grade D does not', () => {
    const a = analyzeCapabilities({
      grade: 'A',
      boneCount: 57,
      hasSkinnedMesh: true,
      morphTargetCount: 0,
      animationClipCount: 0,
      materialCount: 3,
      ibmConsistent: true,
    });
    expect(a.find((x) => x.id === 'proportions')?.status).toBe('full');
    expect(a.find((x) => x.id === 'localSculpt')?.status).toBe('full');
    const d = analyzeCapabilities({
      grade: 'D',
      boneCount: 0,
      hasSkinnedMesh: false,
      morphTargetCount: 2,
      animationClipCount: 1,
      materialCount: 1,
      ibmConsistent: false,
    });
    expect(d.find((x) => x.id === 'proportions')?.status).toBe('unsupported');
    expect(d.find((x) => x.id === 'morphTargets')?.status).toBe('partial');
    const cGrade = analyzeCapabilities({
      grade: 'C',
      boneCount: 40,
      hasSkinnedMesh: true,
      morphTargetCount: 0,
      animationClipCount: 0,
      materialCount: 1,
      ibmConsistent: false,
    });
    expect(cGrade.find((x) => x.id === 'proportions')?.status).toBe('calibration');
  });
});
