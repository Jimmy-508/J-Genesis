import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMuscleLineGeometry,
  buildMuscleLinePaths,
  computeMuscleStrengths,
  type MuscleLineLandmarks,
} from '../src/muscleLines';
import type { TemplateManifest } from '../src/types';

const maleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-male.template.json'), 'utf8')
) as TemplateManifest;
const femaleManifest = JSON.parse(
  fs.readFileSync(path.resolve('public/assets/jg-adult-female.template.json'), 'utf8')
) as TemplateManifest;

const LM: MuscleLineLandmarks = {
  hipY: 0.95,
  pelvisY: 0.98,
  waistY: 1.08,
  chestY: 1.32,
  shoulderY: 1.47,
  neckY: 1.52,
};

/** Synthetic torso front: an elliptical half-cylinder skin, 1cm grid. */
function syntheticTorso(): { positions: Float32Array; normals: Float32Array; skinIndex: Uint16Array; skinWeight: Float32Array } {
  const positions: number[] = [];
  const normals: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (let y = 0.84; y <= 1.5601; y += 0.01) {
    for (let x = -0.145; x <= 0.1451; x += 0.01) {
      const z = Math.sqrt(Math.max(0.0004, 0.16 * 0.16 - x * x)) * 0.62;
      positions.push(x, y, z);
      const n = [x / 0.16, 0, z / (0.62 * 0.62 * 0.16)];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      normals.push(n[0] / len, n[1] / len, n[2] / len);
      skinIndex.push(3, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
  };
}

describe('muscle line strengths (driven by existing sculpt params)', () => {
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

  it('low separation values fade the lines out entirely', () => {
    const low = computeMuscleStrengths({ absSeparation: 10, muscleDefinition: 10, pecSeparation: 10 }, maleManifest);
    expect(low.abs).toBeLessThan(0.03);
    expect(low.pecs).toBeLessThan(0.03);
    expect(low.groove3).toBe(false);
  });

  it('high body fat honestly attenuates the lines (no six-pack on a soft belly)', () => {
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
});

describe('muscle line paths & ribbon geometry (synthetic torso)', () => {
  const torso = syntheticTorso();
  const paths = buildMuscleLinePaths(torso.positions, LM, 'male');

  it('builds paths for every group, all anchored to front torso vertices', () => {
    const groups = new Set(paths.map((p) => p.group));
    expect(groups).toEqual(new Set(['abs', 'groove3', 'obliques', 'pecs']));
    // abs = linea alba + 2 grooves + 2 semilunar edges
    expect(paths.filter((p) => p.group === 'abs').length).toBe(5);
    expect(paths.filter((p) => p.group === 'obliques').length).toBe(4);
    const vertCount = torso.positions.length / 3;
    for (const p of paths) {
      expect(p.anchors.length).toBeGreaterThanOrEqual(3);
      for (const a of p.anchors) {
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(vertCount);
        expect(torso.positions[a * 3 + 2]).toBeGreaterThanOrEqual(0.012);
        const y = torso.positions[a * 3 + 1];
        expect(y).toBeGreaterThan(LM.pelvisY - 0.02);
        expect(y).toBeLessThan(LM.neckY + 0.02);
      }
    }
  });

  it('ribbon geometry is finite, indexed in range, skin weights copied from anchors', () => {
    const data = buildMuscleLineGeometry(torso, paths);
    const expectedVerts = paths.reduce((s, p) => s + p.anchors.length * 2, 0);
    expect(data.positions.length / 3).toBe(expectedVerts);
    for (const v of data.positions) expect(Number.isFinite(v)).toBe(true);
    const maxIdx = Math.max(...data.indices);
    expect(maxIdx).toBeLessThan(expectedVerts);
    for (let i = 0; i < expectedVerts; i++) {
      const sum =
        data.skinWeight[i * 4] + data.skinWeight[i * 4 + 1] + data.skinWeight[i * 4 + 2] + data.skinWeight[i * 4 + 3];
      expect(sum).toBeCloseTo(1, 5);
      expect(data.skinIndex[i * 4]).toBe(3);
    }
  });

  it('is deterministic and follows a deformed surface exactly (anchors ride the vertices)', () => {
    const a = buildMuscleLineGeometry(torso, paths);
    const b = buildMuscleLineGeometry(torso, paths);
    expect(a.positions).toEqual(b.positions);
    // Deform: push every vertex +5mm in z; ribbon centres must move with
    // their anchor vertices (centre of each edge pair ≈ anchor + normal).
    const moved = new Float32Array(torso.positions);
    for (let i = 0; i < moved.length; i += 3) moved[i + 2] += 0.005;
    const c = buildMuscleLineGeometry({ ...torso, positions: moved }, paths);
    let offset = 0;
    for (const p of paths) {
      const firstAnchor = p.anchors[0];
      const cx = (c.positions[offset * 3] + c.positions[(offset + 1) * 3]) / 2;
      const cy = (c.positions[offset * 3 + 1] + c.positions[(offset + 1) * 3 + 1]) / 2;
      const cz = (c.positions[offset * 3 + 2] + c.positions[(offset + 1) * 3 + 2]) / 2;
      // Centre of the edge pair = anchor position + normal * LINE_OFFSET.
      expect(cx).toBeCloseTo(moved[firstAnchor * 3] + torso.normals[firstAnchor * 3] * 0.0016, 4);
      expect(cy).toBeCloseTo(moved[firstAnchor * 3 + 1] + torso.normals[firstAnchor * 3 + 1] * 0.0016, 4);
      expect(cz).toBeCloseTo(moved[firstAnchor * 3 + 2] + torso.normals[firstAnchor * 3 + 2] * 0.0016, 4);
      offset += p.anchors.length * 2;
    }
  });

  it('female paths use under-bust arcs (lower than the male pec arcs)', () => {
    const femalePaths = buildMuscleLinePaths(torso.positions, LM, 'female');
    const malePecs = paths.filter((p) => p.group === 'pecs');
    const femalePecs = femalePaths.filter((p) => p.group === 'pecs');
    expect(femalePecs.length).toBe(2);
    const maxY = (ps: typeof paths): number =>
      Math.max(...ps.flatMap((p) => p.anchors.map((a) => torso.positions[a * 3 + 1])));
    expect(maxY(femalePecs)).toBeLessThan(maxY(malePecs));
  });
});
