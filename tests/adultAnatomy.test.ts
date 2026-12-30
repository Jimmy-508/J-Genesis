import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDefaultAppearance,
  exportCharacterToJModel,
  parseAndValidateJModel,
} from '../src/sculptSchema';
import {
  createStudioProject,
  parseAndValidateStudioProjectJson,
  serializeProjectJson,
} from '../src/projectSchema';
import { TEMPLATE_REGISTRY } from '../src/templates';
import type { TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-male.template.json'), 'utf8')
) as TemplateManifest;

const allowedRefs = TEMPLATE_REGISTRY.map((t) => ({
  templateId: t.templateId,
  templateVersion: t.templateVersion,
}));

/**
 * Representative payload as written by the Adult Anatomy Module before its
 * removal on 2026-12-31 (owner decision: the module did not fit the model).
 * Files carrying this field must still load — the key is whitelisted as
 * known-but-ignored and the value is dropped during sanitisation.
 */
const LEGACY_FIELD = {
  version: 1,
  adultPrototypeOnly: true,
  enabled: true,
  variant: 'male-anatomy',
  defaultGarmentCovered: true,
  params: {
    overallScale: 84,
    lengthScale: 90,
    widthScale: 88,
    projectionDepth: 92,
    verticalOffset: 50,
    pitchAngle: 60,
    pelvicContour: 70,
    symmetryBias: 50,
    garmentCompression: 100,
  },
  material: {
    inheritBodySkin: true,
    toneHueShift: 0,
    toneSaturation: 0,
    toneLightness: 0,
    roughness: 64,
    gloss: 22,
  },
  pelvicHair: {
    enabled: false,
    styleId: 'natural',
    density: 50,
    length: 50,
    thickness: 50,
    coverage: 50,
    inheritHairColor: true,
    customColor: '#221c18',
  },
};

describe('Legacy adultAnatomy field tolerance (module removed 2026-12-31)', () => {
  it('studio project JSON with the legacy field loads; field dropped, other domains unchanged', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '舊檔相容測試');
    doc.shape.sculpt = { muscleMass: 77 };
    doc.pose.boneRotations = { upperarm_l: [10, 20, 30] };
    doc.rendering.celSteps = 4;

    const clean = parseAndValidateStudioProjectJson(
      serializeProjectJson(doc),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(clean.ok).toBe(true);

    const raw = JSON.parse(serializeProjectJson(doc)) as Record<string, unknown>;
    raw.adultAnatomy = LEGACY_FIELD;
    const res = parseAndValidateStudioProjectJson(
      JSON.stringify(raw),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(res.ok).toBe(true);
    if (res.ok && clean.ok) {
      expect('adultAnatomy' in res.data).toBe(false);
      // Every other domain is identical to loading the same file without
      // the legacy field.
      expect(res.data.shape).toEqual(clean.data.shape);
      expect(res.data.pose).toEqual(clean.data.pose);
      expect(res.data.outfit).toEqual(clean.data.outfit);
      expect(res.data.material).toEqual(clean.data.material);
      expect(res.data.rendering).toEqual(clean.data.rendering);
      expect(res.data.shape.sculpt.muscleMass).toBe(77);
      expect(res.data.pose.boneRotations?.upperarm_l).toEqual([10, 20, 30]);
    }
  });

  it('.jmodel with the legacy field loads; field dropped, shape/appearance unchanged', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '舊檔相容測試');
    const appearance = { ...createDefaultAppearance('male'), hairStyleId: 'side-part' as const };
    const jmodel = exportCharacterToJModel('舊檔角色', doc.shape, appearance, maleManifest, {});
    const raw = JSON.parse(JSON.stringify(jmodel)) as Record<string, unknown>;
    raw.adultAnatomy = LEGACY_FIELD;
    const parsed = parseAndValidateJModel(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect('adultAnatomy' in parsed.data).toBe(false);
      expect(parsed.data.characterName).toBe('舊檔角色');
      expect(parsed.data.appearance?.hairStyleId).toBe('side-part');
      expect(parsed.data.shape).toEqual(jmodel.shape);
    }
  });

  it('freshly created/exported documents no longer contain the field', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '新檔');
    expect('adultAnatomy' in doc).toBe(false);
    expect(serializeProjectJson(doc)).not.toContain('adultAnatomy');
    const jmodel = exportCharacterToJModel('新檔角色', doc.shape, createDefaultAppearance('male'), maleManifest, {});
    expect('adultAnatomy' in jmodel).toBe(false);
  });

  it('a truly unknown top-level key is still rejected (tolerance is scoped to the legacy key)', () => {
    const raw = JSON.parse(serializeProjectJson(createStudioProject('jg-adult-male', '0.1.0', 'x'))) as Record<
      string,
      unknown
    >;
    raw.someUnknownKey = 1;
    const res = parseAndValidateStudioProjectJson(
      JSON.stringify(raw),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(res.ok).toBe(false);
  });
});
