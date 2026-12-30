import { describe, expect, it } from 'vitest';
import {
  buildAdultAnatomyGeometry,
  isAdultTemplate,
  isAnatomyVisible,
  sanitizeAdultAnatomyDomain,
} from '../src/adultAnatomy';
import {
  createDefaultAdultAnatomy,
  createDefaultAppearance,
  exportCharacterToJModel,
  parseAndValidateJModel,
} from '../src/sculptSchema';
import { createStudioProject, parseAndValidateStudioProjectJson } from '../src/projectSchema';
import type { TemplateManifest } from '../src/types';

const baseParams = createDefaultAdultAnatomy().params;

describe('sanitizeAdultAnatomyDomain (whitelist + clamps + guard)', () => {
  it('drops unknown keys and clamps out-of-range values', () => {
    const out = sanitizeAdultAnatomyDomain(
      {
        enabled: true,
        variant: 'male-anatomy',
        hacker: 'x',
        params: { overallScale: 250, lengthScale: -5, garmentCompression: 65, bogus: 1 },
        material: { toneHueShift: 99, roughness: 40 },
        pelvicHair: { customColor: 'not-a-color', density: 30 },
      },
      'jg-adult-male'
    )!;
    expect(out.enabled).toBe(true);
    expect(out.variant).toBe('male-anatomy');
    expect((out as unknown as Record<string, unknown>).hacker).toBeUndefined();
    expect(out.params.overallScale).toBe(100);
    expect(out.params.lengthScale).toBe(0);
    expect(out.params.garmentCompression).toBe(65);
    expect((out.params as unknown as Record<string, unknown>).bogus).toBeUndefined();
    expect(out.material.toneHueShift).toBe(15);
    expect(out.material.roughness).toBe(40);
    expect(out.pelvicHair.customColor).toBe('#221c18');
    expect(out.pelvicHair.density).toBe(30);
  });

  it('rejects invalid variant and non-object input', () => {
    expect(sanitizeAdultAnatomyDomain({ variant: 'evil' }, 'jg-adult-male')!.variant).toBe('none');
    expect(sanitizeAdultAnatomyDomain('nope', 'jg-adult-male')).toBeUndefined();
    expect(sanitizeAdultAnatomyDomain(null, 'jg-adult-male')).toBeUndefined();
    expect(sanitizeAdultAnatomyDomain([1, 2], 'jg-adult-male')).toBeUndefined();
  });

  it('adult-only guard: non-adult template forces disabled + none', () => {
    const out = sanitizeAdultAnatomyDomain(
      { enabled: true, variant: 'male-anatomy' },
      'jg-child-template'
    )!;
    expect(out.enabled).toBe(false);
    expect(out.variant).toBe('none');
    expect(isAdultTemplate('jg-child-template')).toBe(false);
    expect(isAdultTemplate('jg-adult-female')).toBe(true);
  });
});

describe('isAnatomyVisible (coverage guard matrix)', () => {
  const domain = { ...createDefaultAdultAnatomy(), enabled: true, variant: 'male-anatomy' as const };
  it('requires enabled + variant + adult template + explicit review', () => {
    expect(isAnatomyVisible({ domain, templateId: 'jg-adult-male', reviewViewOn: true })).toBe(true);
    expect(isAnatomyVisible({ domain, templateId: 'jg-adult-male', reviewViewOn: false })).toBe(false);
    expect(isAnatomyVisible({ domain: { ...domain, enabled: false }, templateId: 'jg-adult-male', reviewViewOn: true })).toBe(false);
    expect(isAnatomyVisible({ domain: { ...domain, variant: 'none' }, templateId: 'jg-adult-male', reviewViewOn: true })).toBe(false);
    expect(isAnatomyVisible({ domain, templateId: 'other', reviewViewOn: true })).toBe(false);
    expect(isAnatomyVisible({ domain: undefined, templateId: 'jg-adult-male', reviewViewOn: true })).toBe(false);
  });
});

describe('buildAdultAnatomyGeometry (clean-room procedural)', () => {
  it('none builds nothing; forms are deterministic and finite', () => {
    expect(buildAdultAnatomyGeometry('none', baseParams)).toBeNull();
    for (const v of ['male-anatomy', 'female-anatomy', 'custom-proxy'] as const) {
      const a = buildAdultAnatomyGeometry(v, baseParams)!;
      const b = buildAdultAnatomyGeometry(v, baseParams)!;
      expect(a.getAttribute('position').count).toBe(b.getAttribute('position').count);
      const pa = a.getAttribute('position').array as Float32Array;
      const pb = b.getAttribute('position').array as Float32Array;
      for (let i = 0; i < pa.length; i++) {
        expect(Number.isFinite(pa[i])).toBe(true);
        expect(pa[i]).toBeCloseTo(pb[i], 6);
      }
    }
  });

  it('overallScale grows the volume monotonically', () => {
    const size = (v: number) => {
      const g = buildAdultAnatomyGeometry('male-anatomy', { ...baseParams, overallScale: v })!;
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      return (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z);
    };
    expect(size(90)).toBeGreaterThan(size(50));
    expect(size(50)).toBeGreaterThan(size(10));
  });

  it('proxy form is compressed vs full form at garmentCompression 65', () => {
    const full = buildAdultAnatomyGeometry('male-anatomy', baseParams, 'full')!;
    const proxy = buildAdultAnatomyGeometry('male-anatomy', baseParams, 'proxy')!;
    full.computeBoundingBox();
    proxy.computeBoundingBox();
    const fz = full.boundingBox!.max.z - full.boundingBox!.min.z;
    const pz = proxy.boundingBox!.max.z - proxy.boundingBox!.min.z;
    expect(pz).toBeLessThan(fz);
  });
});

describe('zero cross-domain pollution', () => {
  it('project round-trip keeps shape/pose/outfit identical with the module attached', () => {
    const doc = createStudioProject('jg-adult-male');
    const withModule = JSON.parse(JSON.stringify(doc));
    withModule.adultAnatomy = {
      enabled: true,
      variant: 'male-anatomy',
      params: { overallScale: 80 },
    };
    const parsed = parseAndValidateStudioProjectJson(
      JSON.stringify(withModule),
      'jg-adult-male',
      doc.templateVersion
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok && 'data' in parsed) {
      const data = parsed.data;
      expect(JSON.stringify(data.shape)).toBe(JSON.stringify(doc.shape));
      expect(JSON.stringify(data.pose)).toBe(JSON.stringify(doc.pose));
      expect(JSON.stringify(data.outfit)).toBe(JSON.stringify(doc.outfit));
      expect(data.adultAnatomy?.enabled).toBe(true);
      expect(data.adultAnatomy?.params.overallScale).toBe(80);
      expect(data.adultAnatomy?.params.garmentCompression).toBe(65);
    }
  });

  it('project without the field loads with a disabled default domain', () => {
    const doc = createStudioProject('jg-adult-male');
    const raw = JSON.parse(JSON.stringify(doc));
    delete raw.adultAnatomy;
    const parsed = parseAndValidateStudioProjectJson(JSON.stringify(raw), 'jg-adult-male', doc.templateVersion);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && 'data' in parsed) {
      expect(parsed.data.adultAnatomy?.enabled).toBe(false);
      expect(parsed.data.adultAnatomy?.variant).toBe('none');
    }
  });

  it('.jmodel export/import round-trip carries the domain only when enabled', () => {
    const doc = createStudioProject('jg-adult-male');
    const manifest = {
      templateId: 'jg-adult-male',
      templateVersion: doc.templateVersion,
      assetPath: './assets/jg-adult-male.glb',
      source: { repository: 'x', commit: 'x', license: 'CC0-1.0', rig: 'x', weights: 'x' },
      skeleton: { rigId: 'jg-human-rig', rigVersion: '2.0.0' },
      heightMeters: 1.74,
    } as unknown as TemplateManifest;
    const domain = { ...createDefaultAdultAnatomy(), enabled: true, variant: 'male-anatomy' as const };
    const jm = exportCharacterToJModel('測試', doc.shape, createDefaultAppearance('male'), manifest, {
      adultAnatomy: domain,
    });
    expect(jm.adultAnatomy?.variant).toBe('male-anatomy');
    const back = parseAndValidateJModel(JSON.stringify(jm));
    expect(back.ok).toBe(true);
    if (back.ok && 'data' in back) {
      expect(back.data.adultAnatomy?.enabled).toBe(true);
      expect(JSON.stringify(back.data.shape.sculpt)).toBe(JSON.stringify(doc.shape.sculpt));
    }
    const jmOff = exportCharacterToJModel('測試', doc.shape, createDefaultAppearance('male'), manifest, {});
    expect(jmOff.adultAnatomy).toBeUndefined();
  });
});
