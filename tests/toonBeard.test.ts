import { describe, expect, it } from 'vitest';
import {
  beardRegionContains,
  buildToonBeardGeometry,
  type ToonBeardLandmarks,
  type ToonBeardSource,
} from '../src/toonBeard';

const LM: ToonBeardLandmarks = {
  mouthY: 1.545,
  chinY: 1.465,
  headCenterX: 0,
  headCenterZ: 0,
  radius: 0.095,
};

/**
 * Synthetic front-of-head surface: a smooth curved sheet over the whole
 * beard region (mustache → chin → jaw), indexed, with skinning attributes.
 */
function makeFaceSurface(): ToonBeardSource {
  const positions: number[] = [];
  const normals: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const NX = 44;
  const NY = 30;
  for (let iy = 0; iy <= NY; iy++) {
    const y = 1.405 + (iy / NY) * 0.195;
    for (let ix = 0; ix <= NX; ix++) {
      const x = -0.11 + (ix / NX) * 0.22;
      const z = 0.092 - (x * x) / 0.18 - Math.pow(y - 1.52, 2) * 0.6;
      positions.push(x, y, z);
      const n = [2 * x / 0.18, 2 * (y - 1.52) * 0.6, 1];
      const l = Math.hypot(n[0], n[1], n[2]);
      normals.push(n[0] / l, n[1] / l, n[2] / l);
      skinIndex.push(0, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
  }
  const idx: number[] = [];
  const W = NX + 1;
  for (let iy = 0; iy < NY; iy++) {
    for (let ix = 0; ix < NX; ix++) {
      const a = iy * W + ix;
      const b = a + 1;
      const c = a + W;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    skinIndex: new Uint16Array(skinIndex),
    skinWeight: new Float32Array(skinWeight),
    index: new Uint32Array(idx),
  };
}

describe('toon solid-shell beard regions', () => {
  it('mustache covers the upper lip but never the lip band itself', () => {
    expect(beardRegionContains('mustache', LM, 0.8, 0.5, 0, LM.mouthY + 0.009)).toBe(true);
    expect(beardRegionContains('mustache', LM, 0.8, 0.5, 0.02, LM.mouthY + 0.009)).toBe(true);
    expect(beardRegionContains('fullBeard', LM, 0.8, 0.5, 0, LM.mouthY)).toBe(false);
    expect(beardRegionContains('fullBeard', LM, 0.8, 0.5, 0.01, LM.mouthY - 0.002)).toBe(false);
  });

  it('styles compose regions: chin is goatee+, jaw band is fullBeard/stubble only', () => {
    expect(beardRegionContains('mustache', LM, 0.8, 0.5, 0, LM.chinY + 0.01)).toBe(false);
    expect(beardRegionContains('goatee', LM, 0.8, 0.5, 0, LM.chinY + 0.01)).toBe(true);
    expect(beardRegionContains('goatee', LM, 0.8, 0.5, 0.07, LM.chinY + 0.02)).toBe(false);
    expect(beardRegionContains('fullBeard', LM, 0.8, 0.5, 0.07, LM.chinY + 0.02)).toBe(true);
    expect(beardRegionContains('stubble', LM, 0.8, 0.5, 0.07, LM.chinY + 0.02)).toBe(true);
    expect(beardRegionContains('none', LM, 0.8, 0.5, 0, LM.chinY + 0.01)).toBe(false);
  });

  it('density honestly shrinks coverage toward the anchors', () => {
    // A jaw point: inside at full density, outside when coverage shrinks
    // (the shrunk test-space point crosses the |sx| gate).
    const args = ['fullBeard', LM] as const;
    expect(beardRegionContains(...args, 1, 0.5, 0.06, LM.chinY + 0.016)).toBe(true);
    expect(beardRegionContains(...args, 0.1, 0.5, 0.06, LM.chinY + 0.016)).toBe(false);
  });

  it('length honestly extends the chin bottom edge', () => {
    expect(beardRegionContains('goatee', LM, 0.8, 0, 0, LM.chinY - 0.017)).toBe(false);
    expect(beardRegionContains('goatee', LM, 0.8, 1, 0, LM.chinY - 0.017)).toBe(true);
  });
});

describe('toon solid-shell beard geometry', () => {
  it('extracts a skinned shell patch from the body surface', () => {
    const data = buildToonBeardGeometry(makeFaceSurface(), LM, {
      style: 'fullBeard', density01: 0.8, length01: 0.5,
    });
    expect(data).not.toBeNull();
    expect(data!.triangleCount).toBeGreaterThan(60);
    expect(data!.vertexCount).toBeGreaterThan(60);
    // Skinning copied 1:1 (weights still sum to ~1 per vertex).
    for (let i = 0; i < data!.skinWeight.length; i += 4) {
      const sum = data!.skinWeight[i] + data!.skinWeight[i + 1] + data!.skinWeight[i + 2] + data!.skinWeight[i + 3];
      expect(sum).toBeCloseTo(1, 3);
    }
    // Every emitted vertex stays over the beard region (plus fringe slack).
    for (let i = 0; i < data!.positions.length; i += 3) {
      const x = data!.positions[i], y = data!.positions[i + 1], z = data!.positions[i + 2];
      const sx = Math.atan2(x - LM.headCenterX, z - LM.headCenterZ) * LM.radius;
      expect(Math.abs(sx)).toBeLessThan(0.105);
      expect(y).toBeLessThan(LM.mouthY + 0.05);
      expect(y).toBeGreaterThan(LM.chinY - 0.06);
    }
  });

  it('mustache shell is far smaller than the full beard shell', () => {
    const src = makeFaceSurface();
    const must = buildToonBeardGeometry(src, LM, { style: 'mustache', density01: 0.8, length01: 0.5 })!;
    const full = buildToonBeardGeometry(src, LM, { style: 'fullBeard', density01: 0.8, length01: 0.5 })!;
    expect(must.triangleCount).toBeGreaterThan(4);
    expect(full.triangleCount).toBeGreaterThan(must.triangleCount * 3);
  });

  it('stubble is a whisper-thin shell compared with the full beard', () => {
    const src = makeFaceSurface();
    const stub = buildToonBeardGeometry(src, LM, { style: 'stubble', density01: 0.8, length01: 0.5 })!;
    const full = buildToonBeardGeometry(src, LM, { style: 'fullBeard', density01: 0.8, length01: 0.5 })!;
    expect(stub.thicknessM).toBeLessThan(full.thicknessM * 0.5);
  });

  it('returns null for none / empty surfaces', () => {
    expect(buildToonBeardGeometry(makeFaceSurface(), LM, { style: 'none', density01: 0.8, length01: 0.5 })).toBeNull();
    const empty: ToonBeardSource = {
      positions: new Float32Array(30),
      normals: new Float32Array(30),
      skinIndex: null,
      skinWeight: null,
      index: null,
    };
    expect(buildToonBeardGeometry(empty, LM, { style: 'fullBeard', density01: 0.8, length01: 0.5 })).toBeNull();
  });
});
