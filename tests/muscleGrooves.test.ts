import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMuscleGrooveGuides,
  buildMuscleGroovePaths,
  computeMuscleStrengths,
  grooveCreasePeak,
  resolveGroupStrengths,
  type MuscleGrooveLandmarks,
} from '../src/muscleGrooves';
import type { TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-male.template.json'), 'utf8')
) as TemplateManifest;
const femaleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-female.template.json'), 'utf8')
) as TemplateManifest;

const LM: MuscleGrooveLandmarks = {
  hipY: 0.95,
  pelvisY: 0.98,
  waistY: 1.08,
  chestY: 1.32,
  shoulderY: 1.47,
  neckY: 1.52,
};

/** Synthetic torso front: an elliptical half-cylinder skin, 1cm grid. */
function syntheticTorso(): { positions: Float32Array; normals: Float32Array } {
  const positions: number[] = [];
  const normals: number[] = [];
  for (let y = 0.84; y <= 1.5601; y += 0.01) {
    for (let x = -0.145; x <= 0.1451; x += 0.01) {
      const z = Math.sqrt(Math.max(0.0004, 0.16 * 0.16 - x * x)) * 0.62;
      positions.push(x, y, z);
      const n = [x / 0.16, 0, z / (0.62 * 0.62 * 0.16)];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      normals.push(n[0] / len, n[1] / len, n[2] / len);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

describe('muscle groove strengths (driven by existing sculpt params)', () => {
  it('neutral sculpt stays subtle; REN-level values read strong', () => {
    const neutral = computeMuscleStrengths(undefined, maleManifest);
    expect(neutral.abs).toBeLessThan(0.45);
    const ren = computeMuscleStrengths(
      { absSeparation: 96, pecSeparation: 92, muscleDefinition: 86, absDefinition: 88, bodyFat: 20, subcutaneousFat: 22 },
      maleManifest
    );
    expect(ren.abs).toBeGreaterThan(0.75);
    expect(ren.pecs).toBeGreaterThan(0.7);
    expect(ren.groove3).toBe(true);
  });

  it('low separation values fade the grooves out entirely', () => {
    const low = computeMuscleStrengths({ absSeparation: 10, muscleDefinition: 10, pecSeparation: 10 }, maleManifest);
    expect(low.abs).toBeLessThan(0.03);
    expect(low.pecs).toBeLessThan(0.03);
    expect(low.groove3).toBe(false);
  });

  it('high body fat honestly attenuates the grooves (no six-pack on a soft belly)', () => {
    const lean = computeMuscleStrengths({ absSeparation: 96, muscleDefinition: 86, bodyFat: 20 }, maleManifest);
    const fat = computeMuscleStrengths(
      { absSeparation: 96, muscleDefinition: 86, bodyFat: 96, subcutaneousFat: 92 },
      maleManifest
    );
    expect(fat.abs).toBeLessThan(lean.abs * 0.35);
    expect(fat.fatFactor).toBeLessThan(0.2);
  });

  it('female template softens the chest arcs relative to male', () => {
    const sculpt = { pecSeparation: 92, muscleDefinition: 86, bodyFat: 20 };
    const male = computeMuscleStrengths(sculpt, maleManifest);
    const female = computeMuscleStrengths(sculpt, femaleManifest);
    expect(female.pecs).toBeLessThan(male.pecs);
    expect(female.pecs).toBeGreaterThan(0.2);
  });

  it('groove3 joins the abs group only past the strength gate', () => {
    const strong = resolveGroupStrengths(computeMuscleStrengths({ absSeparation: 96, muscleDefinition: 86 }, maleManifest));
    expect(strong.groove3).toBe(strong.abs);
    expect(strong.groove3).toBeGreaterThan(0);
    const weak = resolveGroupStrengths(computeMuscleStrengths({ absSeparation: 40, muscleDefinition: 40 }, maleManifest));
    expect(weak.groove3).toBe(0);
  });
});

describe('groove crease peak mapping', () => {
  it('maps strength into the shared crease range', () => {
    expect(grooveCreasePeak(0)).toBe(0);
    expect(grooveCreasePeak(1)).toBeCloseTo(0.75, 5);
    // Above the default full-expansion point (threshold 0.16 + 0.12) even
    // at modest strength, so a faint groove still renders as a hairline.
    expect(grooveCreasePeak(0.2)).toBeGreaterThan(0.28);
    expect(grooveCreasePeak(0.6)).toBeGreaterThan(grooveCreasePeak(0.3));
  });
});

describe('muscle groove paths (anatomical definitions only — no width, no shadow)', () => {
  const torso = syntheticTorso();
  const paths = buildMuscleGroovePaths(torso.positions, LM, 'male');

  it('builds spline paths for every group with control points on the torso', () => {
    const groups = new Set(paths.map((p) => p.group));
    expect(groups).toEqual(new Set(['abs', 'groove3', 'obliques', 'pecs']));
    // abs = linea alba + 2 grooves + 2 semilunar edges
    expect(paths.filter((p) => p.group === 'abs').length).toBe(5);
    expect(paths.filter((p) => p.group === 'obliques').length).toBe(4);
    for (const p of paths) {
      expect(p.points.length).toBeGreaterThanOrEqual(3);
      // The path record carries ONLY group + points: line width and
      // shading belong to the crease system, never to a per-groove layer.
      expect(Object.keys(p).sort()).toEqual(['group', 'points']);
      for (const [x, y] of p.points) {
        expect(Math.abs(x)).toBeLessThan(0.16);
        expect(y).toBeGreaterThan(LM.pelvisY - 0.02);
        expect(y).toBeLessThan(LM.neckY + 0.02);
      }
    }
  });

  it('female paths use under-bust arcs (lower than the male pec arcs)', () => {
    const femalePaths = buildMuscleGroovePaths(torso.positions, LM, 'female');
    const malePecs = paths.filter((p) => p.group === 'pecs');
    const femalePecs = femalePaths.filter((p) => p.group === 'pecs');
    expect(femalePecs.length).toBe(2);
    const maxY = (ps: typeof paths): number => Math.max(...ps.flatMap((p) => p.points.map((pt) => pt[1])));
    expect(maxY(femalePecs)).toBeLessThan(maxY(malePecs));
  });
});

describe('groove guides fitted to the current surface (synthetic torso)', () => {
  const torso = syntheticTorso();
  const paths = buildMuscleGroovePaths(torso.positions, LM, 'male');
  const allStrong = { abs: 1, groove3: 1, obliques: 1, pecs: 1 };

  it('produces one guide per visible path, all points finite and on the surface', () => {
    const guides = buildMuscleGrooveGuides(torso, paths, allStrong);
    expect(guides.length).toBe(paths.length);
    for (const g of guides) {
      expect(g.strength).toBeCloseTo(grooveCreasePeak(1), 5);
      expect(g.radiusM).toBeGreaterThan(0);
      expect(g.points.length % 3).toBe(0);
      for (let i = 0; i < g.points.length; i += 3) {
        const x = g.points[i];
        const z = g.points[i + 2];
        expect(Number.isFinite(x) && Number.isFinite(g.points[i + 1]) && Number.isFinite(z)).toBe(true);
        // Fitted height tracks the analytic torso surface within 2.5mm.
        const zSurface = Math.sqrt(Math.max(0.0004, 0.16 * 0.16 - x * x)) * 0.62;
        expect(Math.abs(z - zSurface)).toBeLessThan(0.0025);
      }
    }
  });

  it('the linea alba guide runs down the centreline', () => {
    const guides = buildMuscleGrooveGuides(torso, paths, allStrong);
    // Two centreline guides exist (linea alba + sternum midline); the
    // linea alba is the long one, spanning chest to pelvis.
    const centre = guides.filter((g) => {
      for (let i = 0; i < g.points.length; i += 3) if (Math.abs(g.points[i]) > 0.004) return false;
      return true;
    });
    expect(centre.length).toBe(2);
    const yExtent = (g: (typeof centre)[number]): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 1; i < g.points.length; i += 3) {
        lo = Math.min(lo, g.points[i]);
        hi = Math.max(hi, g.points[i]);
      }
      return hi - lo;
    };
    const alba = centre.reduce((a, b) => (yExtent(a) > yExtent(b) ? a : b));
    expect(yExtent(alba)).toBeGreaterThan(0.2);
    expect(alba.points.length / 3).toBeGreaterThan(10);
  });

  it('zero strength stamps no guides at all', () => {
    const guides = buildMuscleGrooveGuides(torso, paths, { abs: 0, groove3: 0, obliques: 0, pecs: 0 });
    expect(guides.length).toBe(0);
  });

  it('group gating: only the strong groups produce guides', () => {
    const absOnly = buildMuscleGrooveGuides(torso, paths, { abs: 1, groove3: 0, obliques: 0, pecs: 0 });
    expect(absOnly.length).toBe(paths.filter((p) => p.group === 'abs').length);
  });

  it('is deterministic and follows a deformed surface (fit rides the skin)', () => {
    const a = buildMuscleGrooveGuides(torso, paths, allStrong);
    const b = buildMuscleGrooveGuides(torso, paths, allStrong);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) expect(a[i].points).toEqual(b[i].points);
    const moved = new Float32Array(torso.positions);
    for (let i = 0; i < moved.length; i += 3) moved[i + 2] += 0.005;
    const c = buildMuscleGrooveGuides({ positions: moved, normals: torso.normals }, paths, allStrong);
    const meanZ = (gs: typeof a): number => {
      let s = 0;
      let n = 0;
      for (const g of gs) for (let i = 2; i < g.points.length; i += 3) { s += g.points[i]; n++; }
      return s / n;
    };
    expect(meanZ(c) - meanZ(a)).toBeCloseTo(0.005, 3);
  });
});
