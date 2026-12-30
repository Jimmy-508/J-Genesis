import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  BODY_PRESETS,
  clampSculptValue,
  createDefaultAppearance,
  exportCharacterToJModel,
  generateRandomizedCharacter,
  getSculptNeutralValue,
  getSculptParamsUpToStage,
  parseAndValidateJModel,
  SCULPT_PARAM_DEFS,
  SKIN_TONE_PRESETS,
} from '../src/sculptSchema';
import { TEMPLATE_REGISTRY } from '../src/templates';
import { createStudioProject, parseAndValidateStudioProjectJson, serializeProjectJson } from '../src/projectSchema';
import { measureHorizontalCircumferenceMm } from '../src/measurements';
import type { TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-male.template.json'), 'utf8')
) as TemplateManifest;
const femaleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-female.template.json'), 'utf8')
) as TemplateManifest;
const customManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-custom-human.template.json'), 'utf8')
) as TemplateManifest;

describe('Phase 3 Multi-Prototype Registry & Official Female Prototype', () => {
  it('registers all 4 base prototypes (male, female, neutral, custom)', () => {
    const ids = TEMPLATE_REGISTRY.map((t) => t.templateId);
    expect(ids).toEqual(['jg-adult-male', 'jg-adult-female', 'jg-adult-demo', 'jg-custom-human']);
    expect(TEMPLATE_REGISTRY.length).toBe(4);
  });

  it('verifies female prototype is 1.63m with 57 bones, 10 morph targets, and valid GLB', () => {
    expect(femaleManifest.templateId).toBe('jg-adult-female');
    expect(femaleManifest.genderPreset).toBe('female');
    expect(femaleManifest.heightMeters).toBeCloseTo(1.63, 3);
    expect(femaleManifest.skeleton.boneCount).toBe(57);
    expect(femaleManifest.morphTargetNames.length).toBe(10);
    const glbPath = path.resolve('public/assets/jg-adult-female.glb');
    expect(fs.existsSync(glbPath)).toBe(true);
    expect(fs.statSync(glbPath).size).toBeGreaterThan(1_000_000);
  });

  it('verifies custom human prototype manifest is valid and shares 57-bone rig', () => {
    expect(customManifest.templateId).toBe('jg-custom-human');
    expect(customManifest.genderPreset).toBe('custom');
    expect(customManifest.skeleton.boneCount).toBe(57);
  });
});

describe('Phase 3 Declarative 108-Parameter Sculpt Schema & Staged Rollout', () => {
  it('contains exact staged counts: 3.0=22, 3.1=70, 3.2=113 unique parameters', () => {
    const keys = new Set(SCULPT_PARAM_DEFS.map((d) => d.key));
    expect(keys.size).toBe(SCULPT_PARAM_DEFS.length);
    expect(getSculptParamsUpToStage('3.0').length).toBe(22);
    expect(getSculptParamsUpToStage('3.1').length).toBe(70);
    expect(getSculptParamsUpToStage('3.2').length).toBe(113);
    expect(BODY_PRESETS.length).toBe(10);
    expect(SKIN_TONE_PRESETS.length).toBe(8);
  });

  it('resolves prototype-specific neutral heightCm (174cm male vs 163cm female)', () => {
    expect(getSculptNeutralValue('heightCm', maleManifest)).toBe(174);
    expect(getSculptNeutralValue('heightCm', femaleManifest)).toBe(163);
    expect(clampSculptValue('heightCm', 250, maleManifest)).toBe(210);
    expect(clampSculptValue('heightCm', 120, maleManifest)).toBe(145);
  });
});

describe('Phase 3 Real Closed-Loop Horizontal Cross-Section Circumference Slicer', () => {
  it('computes accurate closed perimeter on a 3D cylinder mesh (never 2-point width)', () => {
    const radius = 0.16; // Exact circumference = 2 * pi * 0.16 = 1.00531 m = 1005.3 mm
    const geo = new THREE.CylinderGeometry(radius, radius, 0.6, 64, 4, true);
    const mat = new THREE.MeshBasicMaterial();
    // Create a minimal SkinnedMesh wrapper with identity bind so getVertexPosition works cleanly
    const posAttr = geo.getAttribute('position');
    const n = posAttr.count;
    const sIdx = new Uint16Array(n * 4);
    const sWgt = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) sWgt[i * 4] = 1;
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(sIdx, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sWgt, 4));
    const mesh = new THREE.SkinnedMesh(geo, mat);
    const bone = new THREE.Bone();
    const skel = new THREE.Skeleton([bone]);
    mesh.add(bone);
    mesh.bind(skel);
    mesh.updateMatrixWorld(true);

    const measuredMm = measureHorizontalCircumferenceMm(mesh, 0.0, 0.35);
    const expectedMm = 2 * Math.PI * radius * 1000;
    expect(Math.abs(measuredMm - expectedMm)).toBeLessThan(12); // < 1.2% error on 64-seg cylinder
    geo.dispose();
    mat.dispose();
  });
});

describe('Phase 3 Deterministic Seeded Randomizer, Locks & .jmodel v1 Codec', () => {
  it('produces reproducible output for identical seeds and strictly protects locked parameters', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.shape.sculpt = { heightCm: 185, muscleMass: 80, eyeSize: 64 };
    doc.shape.locks = { heightCm: true, muscleMass: true, eyeSize: true };
    const baseApp = createDefaultAppearance('male');

    const r1 = generateRandomizedCharacter(doc.shape, baseApp, maleManifest, 'all', 2026, 0.65, '3.2');
    const r2 = generateRandomizedCharacter(doc.shape, baseApp, maleManifest, 'all', 2026, 0.65, '3.2');

    expect(r1.shape.sculpt).toEqual(r2.shape.sculpt);
    expect(r1.appearance).toEqual(r2.appearance);
    // Locked parameters MUST remain untouched!
    expect(r1.shape.sculpt?.heightCm).toBe(185);
    expect(r1.shape.sculpt?.muscleMass).toBe(80);
    expect(r1.shape.sculpt?.eyeSize).toBe(64);
    // Unlocked parameters must vary
    expect(Object.keys(r1.shape.sculpt ?? {}).length).toBeGreaterThan(20);
  });

  it('respects bodyKeepFace and faceKeepBody randomize scopes cleanly', () => {
    const doc = createStudioProject('jg-adult-female', '0.1.0');
    doc.shape.sculpt = { eyeSize: 72, muscleMass: 82 };
    const baseApp = createDefaultAppearance('female');

    const bodyOnly = generateRandomizedCharacter(doc.shape, baseApp, femaleManifest, 'bodyKeepFace', 777, 0.65, '3.2');
    expect(bodyOnly.shape.sculpt?.eyeSize).toBe(72); // face preserved
    expect(bodyOnly.shape.sculpt?.muscleMass).not.toBe(82);

    const faceOnly = generateRandomizedCharacter(doc.shape, baseApp, femaleManifest, 'faceKeepBody', 777, 0.65, '3.2');
    expect(faceOnly.shape.sculpt?.muscleMass).toBe(82); // body preserved
    expect(faceOnly.shape.sculpt?.jawWidth).not.toBeUndefined();
  });

  it('round-trips .jmodel v1 independently of pose and rejects malformed payloads', () => {
    const doc = createStudioProject('jg-adult-female', '0.1.0', '原創女性原型');
    doc.shape.sculpt = { heightCm: 168, muscleMass: 65, bodyFat: 38, eyeSize: 62 };
    doc.shape.locks = { heightCm: true };
    doc.pose.boneRotations = { upperarm_r: [-60, 0, -25] }; // Pose MUST NOT leak into .jmodel!

    const jmodel = exportCharacterToJModel(
      '原創女性原型',
      doc.shape,
      doc.material.appearance!,
      femaleManifest,
      { locked: true }
    );
    expect(jmodel.formatVersion).toBe(1);
    expect((jmodel as unknown as Record<string, unknown>).pose).toBeUndefined();
    expect(jmodel.locked).toBe(true);

    const parsed = parseAndValidateJModel(JSON.stringify(jmodel));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.characterName).toBe('原創女性原型');
      expect(parsed.data.shape.sculpt?.heightCm).toBe(168);
      expect(parsed.data.shape.locks?.heightCm).toBe(true);
    }

    const bad = parseAndValidateJModel('{"formatVersion":99,"unknownEvilField":true}');
    expect(bad.ok).toBe(false);
  });

  it('preserves Phase 3 sculpt, locks, and appearance in StudioProjectDocument JSON round-trip', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', 'Phase 3 專案測試');
    doc.shape.sculpt = { heightCm: 182.5, chestWidth: 74, waistWidth: 38 };
    doc.shape.locks = { heightCm: true };
    doc.material.appearance = {
      ...createDefaultAppearance('male'),
      skinHex: '#c89b79',
      hairColor: '#2c1e16',
      garmentMode: 'fittedTank',
    };

    const json = serializeProjectJson(doc);
    const allowedRefs = TEMPLATE_REGISTRY.map((t) => ({ templateId: t.templateId, templateVersion: t.templateVersion }));
    const res = parseAndValidateStudioProjectJson(
      json,
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.shape.sculpt?.heightCm).toBe(182.5);
      expect(res.data.shape.sculpt?.chestWidth).toBe(74);
      expect(res.data.shape.locks?.heightCm).toBe(true);
      expect(res.data.material.appearance?.skinHex).toBe('#c89b79');
      expect(res.data.material.appearance?.garmentMode).toBe('fittedTank');
    }
  });
});
