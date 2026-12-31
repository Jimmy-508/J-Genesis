import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  BODY_PRESETS,
  clampSculptValue,
  createDefaultAppearance,
  exportCharacterToJModel,
  FACE_PRESETS,
  generateRandomizedCharacter,
  getSculptNeutralValue,
  getSculptParamsUpToStage,
  parseAndValidateJModel,
  SCULPT_PARAM_BY_KEY,
  SCULPT_PARAM_DEFS,
  SKIN_TONE_PRESETS,
} from '../src/sculptSchema';
import { buildSculptedHairstyleGeometry, HAIR_STYLE_CATALOG, type SkullFitMetrics } from '../src/hairLibrary';
import { BACKGROUND_MODES, LIGHTING_PRESETS } from '../src/celShader';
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

describe('Phase 3 Declarative 123-Parameter Sculpt Schema & Staged Rollout', () => {
  it('contains exact staged counts: 3.0=22, 3.1=72, 3.2=123 unique parameters', () => {
    const keys = new Set(SCULPT_PARAM_DEFS.map((d) => d.key));
    expect(keys.size).toBe(SCULPT_PARAM_DEFS.length);
    expect(getSculptParamsUpToStage('3.0').length).toBe(22);
    expect(getSculptParamsUpToStage('3.1').length).toBe(72);
    expect(getSculptParamsUpToStage('3.2').length).toBe(123);
    expect(BODY_PRESETS.length).toBe(10);
    expect(SKIN_TONE_PRESETS.length).toBe(8);
  });

  it('wires brow & lip-detail params at neutral 50 with lossless .jmodel round-trip and legacy-file tolerance', () => {
    const newKeys = ['browProtrusion', 'browHeight', 'browAngle', 'cupidBow', 'philtrumDepth'];
    for (const key of newKeys) {
      expect(SCULPT_PARAM_BY_KEY.has(key)).toBe(true);
      expect(getSculptNeutralValue(key, maleManifest)).toBe(50);
    }
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.shape.sculpt = { browProtrusion: 72, browAngle: 66, cupidBow: 70, philtrumDepth: 64 };
    const jm = exportCharacterToJModel('眉唇接線測試', doc.shape, createDefaultAppearance('male'), maleManifest);
    const parsed = parseAndValidateJModel(JSON.stringify(jm));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.shape.sculpt?.browProtrusion).toBe(72);
      expect(parsed.data.shape.sculpt?.browAngle).toBe(66);
      expect(parsed.data.shape.sculpt?.cupidBow).toBe(70);
      expect(parsed.data.shape.sculpt?.philtrumDepth).toBe(64);
    }
    // Legacy .jmodel without the new keys must still import cleanly (apply-time neutral fallback covers them)
    const legacy = JSON.parse(JSON.stringify(jm)) as { shape: { sculpt: Record<string, number> } };
    for (const key of newKeys) delete legacy.shape.sculpt[key];
    const parsedLegacy = parseAndValidateJModel(JSON.stringify(legacy));
    expect(parsedLegacy.ok).toBe(true);
  });

  it('registers 5 JG original definition morphs in the pack and wires their params with round-trip', () => {
    const idx = JSON.parse(fs.readFileSync(path.resolve('public/assets/jg-mpfb2-morphs.json'), 'utf8'));
    const jgNames = ['jg-jaw-angle-sharp', 'jg-brow-ridge', 'jg-jawline-define', 'jg-abs-define', 'jg-pec-define'];
    for (const name of jgNames) {
      expect(idx.morphs[name]).toBeDefined();
      expect(idx.morphs[name].count).toBeGreaterThan(0);
    }
    expect(idx.morphCount).toBe(191);
    expect(Object.keys(idx.morphs).filter((k: string) => !k.startsWith('jg-')).length).toBe(186);

    const newKeys = ['jawAngleSharp', 'jawlineDefine', 'browRidge', 'absSeparation', 'pecSeparation'];
    for (const key of newKeys) {
      expect(SCULPT_PARAM_BY_KEY.has(key)).toBe(true);
      expect(getSculptNeutralValue(key, maleManifest)).toBe(50);
    }
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.shape.sculpt = { jawAngleSharp: 84, jawlineDefine: 78, browRidge: 80, absSeparation: 88, pecSeparation: 76 };
    const jm = exportCharacterToJModel('自製鍵接線測試', doc.shape, createDefaultAppearance('male'), maleManifest);
    const parsed = parseAndValidateJModel(JSON.stringify(jm));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.shape.sculpt?.jawAngleSharp).toBe(84);
      expect(parsed.data.shape.sculpt?.jawlineDefine).toBe(78);
      expect(parsed.data.shape.sculpt?.browRidge).toBe(80);
      expect(parsed.data.shape.sculpt?.absSeparation).toBe(88);
      expect(parsed.data.shape.sculpt?.pecSeparation).toBe(76);
    }
    const legacy = JSON.parse(JSON.stringify(jm)) as { shape: { sculpt: Record<string, number> } };
    for (const key of newKeys) delete legacy.shape.sculpt[key];
    expect(parseAndValidateJModel(JSON.stringify(legacy)).ok).toBe(true);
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

  it("accepts garmentMode 'none' （無上衣） in .jmodel and project JSON round-trips", () => {
    const appearance = { ...createDefaultAppearance('male'), garmentMode: 'none' as const };

    // .jmodel path (sculptSchema sanitize)
    const doc = createStudioProject('jg-adult-male', '0.1.0', '無上衣測試');
    const jmodel = exportCharacterToJModel('無上衣測試', doc.shape, appearance, maleManifest);
    const parsed = parseAndValidateJModel(JSON.stringify(jmodel));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.appearance.garmentMode).toBe('none');
    }

    // StudioProjectDocument JSON path (projectSchema validGarment)
    doc.material.appearance = appearance;
    const res = parseAndValidateStudioProjectJson(
      serializeProjectJson(doc),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      TEMPLATE_REGISTRY.map((t) => ({ templateId: t.templateId, templateVersion: t.templateVersion }))
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.material.appearance?.garmentMode).toBe('none');
    }
  });
});

describe('Phase 3.4-3.9 MPFB2 Real Morph Pack, Face Presets, Hairstyles & Cel Lighting', () => {
  it('verifies 186 official CC0 MPFB2 morph pack and prototype vmap.bin assets exist and are valid', () => {
    const idxPath = path.resolve('public/assets/jg-mpfb2-morphs.json');
    const binPath = path.resolve('public/assets/jg-mpfb2-morphs.bin');
    const maleVmap = path.resolve('public/assets/jg-adult-male.vmap.bin');
    const femaleVmap = path.resolve('public/assets/jg-adult-female.vmap.bin');

    expect(fs.existsSync(idxPath)).toBe(true);
    expect(fs.existsSync(binPath)).toBe(true);
    expect(fs.existsSync(maleVmap)).toBe(true);
    expect(fs.existsSync(femaleVmap)).toBe(true);

    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    expect(idx.version).toBe(1);
    expect(idx.license).toBe('CC0-1.0');
    expect(Object.keys(idx.morphs).length).toBeGreaterThanOrEqual(180);
    expect(fs.statSync(binPath).size).toBeGreaterThan(2_000_000);
    expect(fs.statSync(maleVmap).size).toBeGreaterThan(100_000);
    expect(fs.statSync(femaleVmap).size).toBeGreaterThan(100_000);
  });

  it('provides 4 distinct adult male + 4 distinct adult female face presets, 6 unisex hairstyles, 4 lighting presets & 4 backgrounds', () => {
    const maleFaces = FACE_PRESETS.filter((f) => f.gender === 'male');
    const femaleFaces = FACE_PRESETS.filter((f) => f.gender === 'female');
    expect(maleFaces.length).toBeGreaterThanOrEqual(4);
    expect(femaleFaces.length).toBeGreaterThanOrEqual(4);
    expect(HAIR_STYLE_CATALOG.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(LIGHTING_PRESETS)).toEqual(['studio', 'portrait', 'combat', 'modeling']);
    expect(Object.keys(BACKGROUND_MODES)).toEqual(['darkGraphite', 'neutralGray', 'lightGray', 'transparentPreview']);
  });

  it('builds the REN signature hairstyle deterministically (fixed seed) and denser than short-crisp', () => {
    const fit: SkullFitMetrics = { center: new THREE.Vector3(0, 0.055, -0.006), rx: 0.078, ry: 0.104, rz: 0.095 };
    const a = buildSculptedHairstyleGeometry('ren-layered', fit);
    const b = buildSculptedHairstyleGeometry('ren-layered', fit);
    const pa = a.getAttribute('position');
    const pb = b.getAttribute('position');
    expect(pa.count).toBe(pb.count);
    expect(Array.from(pa.array)).toEqual(Array.from(pb.array));
    const crisp = buildSculptedHairstyleGeometry('short-crisp', fit);
    expect(pa.count).toBeGreaterThan(crisp.getAttribute('position').count);
    expect(HAIR_STYLE_CATALOG.some((h) => h.id === 'ren-layered')).toBe(true);
    expect(createDefaultAppearance('male').hairStyleId).toBe('ren-clump');
    expect(createDefaultAppearance('female').hairStyleId).toBe('medium-layered');
  });

  it('round-trips hair, brows, facial hair, body hair, celSteps & lightingPreset cleanly', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', 'Phase 3.9 完整外觀測試');
    doc.material.appearance = {
      ...createDefaultAppearance('male'),
      hairStyleId: 'side-part',
      eyebrowStyleId: 'sword',
      eyebrowDensity: 90,
      facialHairStyleId: 'fullBeard',
      facialHairColor: '#221c18',
      facialHairDensity: 80,
      facialHairLength: 65,
      bodyHair: { chest: 40, abdomen: 25, arms: 30, legs: 35 },
      skinDetail: 55,
      skinColorVariation: 70,
    };
    doc.rendering.celSteps = 4;
    doc.rendering.lightingPreset = 'combat';
    doc.rendering.backgroundMode = 'transparentPreview';
    doc.rendering.faceShadowSoftness = 42;

    const json = serializeProjectJson(doc);
    const allowedRefs = TEMPLATE_REGISTRY.map((t) => ({ templateId: t.templateId, templateVersion: t.templateVersion }));
    const res = parseAndValidateStudioProjectJson(json, 'jg-adult-male', '0.1.0', maleManifest, allowedRefs);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.material.appearance?.hairStyleId).toBe('side-part');
      expect(res.data.material.appearance?.eyebrowStyleId).toBe('sword');
      expect(res.data.material.appearance?.facialHairStyleId).toBe('fullBeard');
      expect(res.data.material.appearance?.bodyHair?.chest).toBe(40);
      expect(res.data.rendering.celSteps).toBe(4);
      expect(res.data.rendering.lightingPreset).toBe('combat');
      expect(res.data.rendering.backgroundMode).toBe('transparentPreview');
      expect(res.data.rendering.faceShadowSoftness).toBe(42);
    }

    const jmodel = exportCharacterToJModel('完整角色', doc.shape, doc.material.appearance!, maleManifest, {});
    const parsedJ = parseAndValidateJModel(JSON.stringify(jmodel));
    expect(parsedJ.ok).toBe(true);
    if (parsedJ.ok) {
      expect(parsedJ.data.appearance?.hairStyleId).toBe('side-part');
      expect(parsedJ.data.appearance?.facialHairStyleId).toBe('fullBeard');
    }
  });

  it('round-trips the four brow-SHAPE params in project JSON and .jmodel; legacy files fall back to the style shape preset', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '眉形參數測試');
    doc.material.appearance = {
      ...createDefaultAppearance('male'),
      eyebrowStyleId: 'natural',
      browArch: 12,
      browTailRise: 93,
      browStraighten: 88,
      browLength: 25,
    };
    const allowedRefs = TEMPLATE_REGISTRY.map((t) => ({ templateId: t.templateId, templateVersion: t.templateVersion }));
    const res = parseAndValidateStudioProjectJson(
      serializeProjectJson(doc), 'jg-adult-male', '0.1.0', maleManifest, allowedRefs
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.material.appearance?.browArch).toBe(12);
      expect(res.data.material.appearance?.browTailRise).toBe(93);
      expect(res.data.material.appearance?.browStraighten).toBe(88);
      expect(res.data.material.appearance?.browLength).toBe(25);
    }
    const jmodel = exportCharacterToJModel('眉形參數測試', doc.shape, doc.material.appearance!, maleManifest, {});
    const parsedJ = parseAndValidateJModel(JSON.stringify(jmodel));
    expect(parsedJ.ok).toBe(true);
    if (parsedJ.ok) {
      expect(parsedJ.data.appearance?.browArch).toBe(12);
      expect(parsedJ.data.appearance?.browTailRise).toBe(93);
      expect(parsedJ.data.appearance?.browStraighten).toBe(88);
      expect(parsedJ.data.appearance?.browLength).toBe(25);
    }

    // Legacy tolerance: a file with a brow style but NO shape keys gets the
    // style's shape preset (sword = high tail + near-straight), not a
    // hardcoded neutral.
    const legacy = createStudioProject('jg-adult-male', '0.1.0', '舊檔眉形測試');
    const legacyApp: Record<string, unknown> = {
      ...createDefaultAppearance('male'),
      eyebrowStyleId: 'sword',
    };
    delete legacyApp.browArch;
    delete legacyApp.browTailRise;
    delete legacyApp.browStraighten;
    delete legacyApp.browLength;
    legacy.material.appearance = legacyApp as typeof legacy.material.appearance;
    const legacyRes = parseAndValidateStudioProjectJson(
      serializeProjectJson(legacy), 'jg-adult-male', '0.1.0', maleManifest, allowedRefs
    );
    expect(legacyRes.ok).toBe(true);
    if (legacyRes.ok) {
      expect(legacyRes.data.material.appearance?.browTailRise).toBe(88);
      expect(legacyRes.data.material.appearance?.browStraighten).toBe(78);
    }
    const legacyJ = parseAndValidateJModel(
      JSON.stringify(exportCharacterToJModel('舊檔眉形測試', legacy.shape, legacy.material.appearance!, maleManifest, {}))
    );
    expect(legacyJ.ok).toBe(true);
    if (legacyJ.ok) {
      expect(legacyJ.data.appearance?.browTailRise).toBe(88);
      expect(legacyJ.data.appearance?.browStraighten).toBe(78);
    }
  });
});
