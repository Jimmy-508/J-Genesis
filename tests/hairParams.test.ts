import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildClumpHair,
  hairLengthScale,
  hairVolumeCountMul,
  hairVolumeWidthMul,
  normalizeHairParams,
  NEUTRAL_HAIR_PARAMS,
  type HairParams,
} from '../src/hairClumps';
import { HAIR_CLUMP_RECIPES } from '../src/hairRecipes';
import type { SkullFitMetrics } from '../src/hairLibrary';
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

const maleFit: SkullFitMetrics = {
  center: new THREE.Vector3(0, 0.055, -0.006),
  rx: 0.078, ry: 0.104, rz: 0.095,
};

const renRecipe = HAIR_CLUMP_RECIPES['ren-clump']!;

function withParams(patch: Partial<HairParams>): HairParams {
  return { ...NEUTRAL_HAIR_PARAMS, ...patch };
}

/** Lowest vertex Y among front-central hair (fringe tips live here). */
function minFrontY(params: HairParams): number {
  const { geometry } = buildClumpHair(maleFit, renRecipe, params);
  const arr = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  let m = Infinity;
  for (let i = 0; i < arr.count; i++) {
    v.fromBufferAttribute(arr, i);
    const inFront = v.z > maleFit.center.z + maleFit.rz * 0.45;
    const central = Math.abs(v.x - maleFit.center.x) < maleFit.rx * 0.62;
    if (inFront && central) m = Math.min(m, v.y);
  }
  return m;
}

/** Lowest vertex Y within the eye span (centre fringe tips live here). */
function minCentreY(params: HairParams): number {
  const { geometry } = buildClumpHair(maleFit, renRecipe, params);
  const arr = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  let m = Infinity;
  for (let i = 0; i < arr.count; i++) {
    v.fromBufferAttribute(arr, i);
    const inFront = v.z > maleFit.center.z + maleFit.rz * 0.45;
    const eyeSpan = Math.abs(v.x - maleFit.center.x) < maleFit.rx * 0.45;
    if (inFront && eyeSpan) m = Math.min(m, v.y);
  }
  return m;
}

/** Lowest vertex Y among back hair (nape hemline lives here). */
function minBackY(params: HairParams): number {
  const { geometry } = buildClumpHair(maleFit, renRecipe, params);
  const arr = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  let m = Infinity;
  for (let i = 0; i < arr.count; i++) {
    v.fromBufferAttribute(arr, i);
    if (v.z < maleFit.center.z - maleFit.rz * 0.55) m = Math.min(m, v.y);
  }
  return m;
}

describe('hair user parameters — data layer', () => {
  it('default appearance carries all four params at neutral 50', () => {
    for (const g of ['male', 'female'] as const) {
      const app = createDefaultAppearance(g);
      expect(app.hairFringeLength).toBe(50);
      expect(app.hairSideLength).toBe(50);
      expect(app.hairBackLength).toBe(50);
      expect(app.hairVolume).toBe(50);
    }
  });

  it('.jmodel round-trip preserves the four params', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '髮型參數');
    const appearance = {
      ...createDefaultAppearance('male'),
      hairFringeLength: 12,
      hairSideLength: 34,
      hairBackLength: 87,
      hairVolume: 65,
    };
    const jmodel = exportCharacterToJModel('髮型參數', doc.shape, appearance, maleManifest, {});
    const parsed = parseAndValidateJModel(JSON.stringify(jmodel));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.appearance.hairFringeLength).toBe(12);
      expect(parsed.data.appearance.hairSideLength).toBe(34);
      expect(parsed.data.appearance.hairBackLength).toBe(87);
      expect(parsed.data.appearance.hairVolume).toBe(65);
    }
  });

  it('.jmodel from a legacy file without the params sanitizes to neutral 50', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '舊檔');
    const jmodel = exportCharacterToJModel('舊檔', doc.shape, createDefaultAppearance('male'), maleManifest, {});
    const raw = JSON.parse(JSON.stringify(jmodel)) as Record<string, any>;
    delete raw.appearance.hairFringeLength;
    delete raw.appearance.hairSideLength;
    delete raw.appearance.hairBackLength;
    delete raw.appearance.hairVolume;
    const parsed = parseAndValidateJModel(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.appearance.hairFringeLength).toBe(50);
      expect(parsed.data.appearance.hairSideLength).toBe(50);
      expect(parsed.data.appearance.hairBackLength).toBe(50);
      expect(parsed.data.appearance.hairVolume).toBe(50);
    }
  });

  it('.jmodel sanitize clamps out-of-range values and rejects non-numbers to 50', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '邊界');
    const jmodel = exportCharacterToJModel('邊界', doc.shape, createDefaultAppearance('male'), maleManifest, {});
    const raw = JSON.parse(JSON.stringify(jmodel)) as Record<string, any>;
    raw.appearance.hairFringeLength = 250;
    raw.appearance.hairSideLength = -8;
    raw.appearance.hairBackLength = 'long';
    const parsed = parseAndValidateJModel(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.appearance.hairFringeLength).toBe(100);
      expect(parsed.data.appearance.hairSideLength).toBe(0);
      expect(parsed.data.appearance.hairBackLength).toBe(50);
    }
  });

  it('studio project round-trip preserves the four params; missing -> 50', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '專案髮型');
    doc.material.appearance = {
      ...createDefaultAppearance('male'),
      hairFringeLength: 5,
      hairSideLength: 95,
      hairBackLength: 60,
      hairVolume: 20,
    };
    const parsed = parseAndValidateStudioProjectJson(
      serializeProjectJson(doc),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const app = parsed.data.material.appearance!;
      expect(app.hairFringeLength).toBe(5);
      expect(app.hairSideLength).toBe(95);
      expect(app.hairBackLength).toBe(60);
      expect(app.hairVolume).toBe(20);
    }

    const legacy = createStudioProject('jg-adult-male', '0.1.0', '舊專案');
    const rawLegacy = JSON.parse(serializeProjectJson(legacy)) as Record<string, any>;
    delete rawLegacy.material.appearance.hairFringeLength;
    delete rawLegacy.material.appearance.hairVolume;
    const parsedLegacy = parseAndValidateStudioProjectJson(
      JSON.stringify(rawLegacy),
      'jg-adult-male',
      '0.1.0',
      maleManifest,
      allowedRefs
    );
    expect(parsedLegacy.ok).toBe(true);
    if (parsedLegacy.ok) {
      expect(parsedLegacy.data.material.appearance?.hairFringeLength).toBe(50);
      expect(parsedLegacy.data.material.appearance?.hairVolume).toBe(50);
    }
  });
});

describe('hair user parameters — scaling curves', () => {
  it('length scale: 0 -> 0.45x, 50 -> 1.00x, 100 -> 1.55x', () => {
    expect(hairLengthScale(0)).toBeCloseTo(0.45, 6);
    expect(hairLengthScale(50)).toBeCloseTo(1.0, 6);
    expect(hairLengthScale(100)).toBeCloseTo(1.55, 6);
  });

  it('volume curves are neutral at 50', () => {
    expect(hairVolumeCountMul(50)).toBeCloseTo(1.0, 6);
    expect(hairVolumeWidthMul(50)).toBeCloseTo(1.0, 6);
    expect(hairVolumeCountMul(0)).toBeLessThan(1);
    expect(hairVolumeCountMul(100)).toBeGreaterThan(1);
  });

  it('normalizeHairParams fills missing fields with 50 and clamps', () => {
    expect(normalizeHairParams(null)).toEqual(NEUTRAL_HAIR_PARAMS);
    expect(normalizeHairParams({ fringeLength: 130, volume: -2 })).toEqual({
      fringeLength: 100,
      sideLength: 50,
      backLength: 50,
      volume: 0,
    });
  });
});

describe('hair user parameters — engine behaviour (REN recipe)', () => {
  it('fringe length moves the fringe hemline monotonically (0 higher, 100 lower)', () => {
    const y0 = minFrontY(withParams({ fringeLength: 0 }));
    const y50 = minFrontY(withParams({ fringeLength: 50 }));
    const y100 = minFrontY(withParams({ fringeLength: 100 }));
    expect(y0).toBeGreaterThan(y50);
    expect(y100).toBeLessThan(y50);
    // Neutral is untouched by the reach change: REN fringe at 50 still
    // lands on the brow band exactly as before the ruling (baseline
    // measured 0.05932 on this fit).
    expect(y50).toBeCloseTo(0.0593, 3);
  });

  it('fringe at 100 reaches the lower eyelid (Jimmy 2026-12-31: brow clamp abolished)', () => {
    // Eye line = centre.y - 0.008; lower eyelid ~= eye line - 0.011.
    const eyeLowerY = maleFit.center.y - 0.008 - 0.011;
    const y100 = minCentreY(withParams({ fringeLength: 100 }));
    // Tips land ON the lower-eyelid line (measured 0.03613 vs line 0.036):
    // at or a hair past it, never sheeting further down the face.
    expect(y100).toBeLessThanOrEqual(eyeLowerY + 0.002);
    expect(y100).toBeGreaterThanOrEqual(eyeLowerY - 0.006);
  });

  it('back length: neutral 50 renders the pre-ruling 81% length (recalibration)', () => {
    // Baselines measured on the pre-ruling code with this fit:
    // backLength 81 -> minBackY -0.05966; 50 -> -0.01864; 0 -> +0.00232.
    const y0 = minBackY(withParams({ backLength: 0 }));
    const y50 = minBackY(withParams({ backLength: 50 }));
    const y100 = minBackY(withParams({ backLength: 100 }));
    // New neutral == old 81 (span recalibration is algebraically exact).
    expect(y50).toBeCloseTo(-0.0597, 3);
    // Range re-derived around the new neutral: 0 clearly short, 100
    // clearly longer (measured +0.00484 / -0.15355).
    expect(y0).toBeGreaterThan(y50 + 0.04);
    expect(y100).toBeLessThan(y50 - 0.05);
  });

  it('volume changes clump count monotonically', () => {
    const c0 = buildClumpHair(maleFit, renRecipe, withParams({ volume: 0 })).clumps;
    const c50 = buildClumpHair(maleFit, renRecipe, NEUTRAL_HAIR_PARAMS).clumps;
    const c100 = buildClumpHair(maleFit, renRecipe, withParams({ volume: 100 })).clumps;
    expect(c0).toBeLessThan(c50);
    expect(c100).toBeGreaterThan(c50);
    expect(c50).toBe(70); // REN at neutral: 77 minus the 7 whorl-plug clumps removed 2026-12-31 (single-layer crown)
  });

  it('builds deterministically for the same params, differently across params', () => {
    const p = withParams({ fringeLength: 80, volume: 70 });
    const a = buildClumpHair(maleFit, renRecipe, p);
    const b = buildClumpHair(maleFit, renRecipe, p);
    expect(Array.from(a.geometry.getAttribute('position').array)).toEqual(
      Array.from(b.geometry.getAttribute('position').array)
    );
    const c = buildClumpHair(maleFit, renRecipe, NEUTRAL_HAIR_PARAMS);
    expect(Array.from(a.geometry.getAttribute('position').array)).not.toEqual(
      Array.from(c.geometry.getAttribute('position').array)
    );
  });
});
