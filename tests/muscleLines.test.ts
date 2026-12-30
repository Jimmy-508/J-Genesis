import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  brushProfile,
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

describe('muscle line paths & ribbon geometry v2 (synthetic torso)', () => {
  const torso = syntheticTorso();
  const paths = buildMuscleLinePaths(torso.positions, LM, 'male');

  it('builds spline paths for every group with control points on the torso', () => {
    const groups = new Set(paths.map((p) => p.group));
    expect(groups).toEqual(new Set(['abs', 'groove3', 'obliques', 'pecs']));
    // abs = linea alba + 2 grooves + 2 semilunar edges
    expect(paths.filter((p) => p.group === 'abs').length).toBe(5);
    expect(paths.filter((p) => p.group === 'obliques').length).toBe(4);
    for (const p of paths) {
      expect(p.points.length).toBeGreaterThanOrEqual(3);
      for (const [x, y] of p.points) {
        expect(Math.abs(x)).toBeLessThan(0.16);
        expect(y).toBeGreaterThan(LM.pelvisY - 0.02);
        expect(y).toBeLessThan(LM.neckY + 0.02);
      }
    }
  });

  it('flags shadow bands only on grooves and chest under-edge arcs', () => {
    const shadowed = paths.filter((p) => p.shadow);
    // 2 abs grooves + groove3 + 2 male pec arcs
    expect(shadowed.length).toBe(5);
    expect(shadowed.every((p) => p.group !== 'obliques')).toBe(true);
    const lineaAlba = paths.find((p) => p.group === 'abs' && p.points.every(([x]) => x === 0));
    expect(lineaAlba?.shadow).toBe(false);
  });

  it('brush profile comes to a point at both ends and swells mid-stroke', () => {
    expect(brushProfile(0)).toBeLessThanOrEqual(0.05);
    expect(brushProfile(1)).toBeLessThanOrEqual(0.05);
    expect(brushProfile(0.5)).toBeGreaterThan(0.95);
    expect(brushProfile(0.5)).toBeGreaterThan(brushProfile(0.05) * 3);
  });

  it('line geometry is finite, indexed in range, skin weights copied', () => {
    const { lines } = buildMuscleLineGeometry(torso, paths);
    const vertCount = lines.positions.length / 3;
    expect(vertCount).toBeGreaterThan(100);
    expect(vertCount % 2).toBe(0);
    for (const v of lines.positions) expect(Number.isFinite(v)).toBe(true);
    const maxIdx = Math.max(...lines.indices);
    expect(maxIdx).toBeLessThan(vertCount);
    for (let i = 0; i < vertCount; i++) {
      const sum =
        lines.skinWeight[i * 4] + lines.skinWeight[i * 4 + 1] + lines.skinWeight[i * 4 + 2] + lines.skinWeight[i * 4 + 3];
      expect(sum).toBeCloseTo(1, 5);
      expect(lines.skinIndex[i * 4]).toBe(3);
    }
  });

  it('is deterministic and follows a deformed surface (spline fit rides the skin)', () => {
    const a = buildMuscleLineGeometry(torso, paths);
    const b = buildMuscleLineGeometry(torso, paths);
    expect(a.lines.positions).toEqual(b.lines.positions);
    const lineaAlba = paths.filter((p) => p.group === 'abs' && !p.shadow && p.points.every(([x]) => x === 0));
    expect(lineaAlba.length).toBe(1);
    const base = buildMuscleLineGeometry(torso, lineaAlba).lines;
    const moved = new Float32Array(torso.positions);
    for (let i = 0; i < moved.length; i += 3) moved[i + 2] += 0.005;
    const c = buildMuscleLineGeometry({ ...torso, positions: moved }, lineaAlba).lines;
    // Centre of the first edge pair rides the +5mm surface shift.
    const cz = (arr: Float32Array): number => (arr[2] + arr[5]) / 2;
    expect(cz(c.positions) - cz(base.positions)).toBeCloseTo(0.005, 3);
    const cx = (arr: Float32Array): number => (arr[0] + arr[3]) / 2;
    expect(Math.abs(cx(c.positions) - cx(base.positions))).toBeLessThan(0.0005);
  });

  it('ribbon width follows the brush profile (pointed ends, full middle)', () => {
    const lineaAlba = paths.filter((p) => p.group === 'abs' && !p.shadow && p.points.every(([x]) => x === 0));
    const { lines } = buildMuscleLineGeometry(torso, lineaAlba);
    const pairWidth = (pair: number): number => {
      const o = pair * 6;
      return Math.hypot(
        lines.positions[o + 3] - lines.positions[o],
        lines.positions[o + 4] - lines.positions[o + 1],
        lines.positions[o + 5] - lines.positions[o + 2]
      );
    };
    const pairs = lines.positions.length / 6;
    const first = pairWidth(0);
    const middle = pairWidth(Math.floor(pairs / 2));
    expect(middle).toBeGreaterThan(first * 3);
    // v2 grade: mid-stroke width of the linea alba is ~3.8mm, not the
    // v1 2.6mm scratch.
    expect(middle).toBeGreaterThan(0.0032);
  });

  it('shadow bands exist for grooved groups and fade out across their width', () => {
    const absOnly = paths.filter((p) => p.group === 'abs');
    const { shadows } = buildMuscleLineGeometry(torso, absOnly);
    expect(shadows.positions.length).toBeGreaterThan(0);
    const alphas: number[] = [];
    for (let i = 3; i < shadows.colors.length; i += 4) alphas.push(shadows.colors[i]);
    expect(Math.max(...alphas)).toBeGreaterThan(0.7);
    expect(Math.min(...alphas)).toBe(0);
    const obliquesOnly = paths.filter((p) => p.group === 'obliques');
    const noShadow = buildMuscleLineGeometry(torso, obliquesOnly);
    expect(noShadow.shadows.positions.length).toBe(0);
  });

  it('female paths use under-bust arcs (lower than the male pec arcs)', () => {
    const femalePaths = buildMuscleLinePaths(torso.positions, LM, 'female');
    const malePecs = paths.filter((p) => p.group === 'pecs');
    const femalePecs = femalePaths.filter((p) => p.group === 'pecs');
    expect(femalePecs.length).toBe(2);
    expect(femalePecs.every((p) => p.shadow)).toBe(true);
    const maxY = (ps: typeof paths): number => Math.max(...ps.flatMap((p) => p.points.map((pt) => pt[1])));
    expect(maxY(femalePecs)).toBeLessThan(maxY(malePecs));
  });
});
