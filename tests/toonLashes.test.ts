import { describe, expect, it } from 'vitest';
import { buildToonLashGeometry, lashWidthProfile } from '../src/toonLashes';

/** Synthetic eye + lash strip resembling the MPFB layout (metres, head at ~1.63). */
function syntheticEyesAndLashes() {
  const eyes: number[] = [];
  const lash: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (const side of [1, -1]) {
    const cx = side * 0.031;
    const cy = 1.627;
    const cz = 0.126;
    // eyeball: coarse sphere samples
    for (let i = 0; i < 40; i++) {
      const th = (i / 40) * Math.PI * 2;
      for (let j = 0; j < 5; j++) {
        const ph = (j / 4 - 0.5) * Math.PI;
        eyes.push(
          cx + 0.016 * Math.cos(ph) * Math.cos(th),
          cy + 0.014 * Math.sin(ph),
          cz + 0.016 * Math.cos(ph) * Math.sin(th)
        );
      }
    }
    // lash strip: two rows (lash line + upper lid row) across the eye width
    for (let k = 0; k <= 20; k++) {
      const u = k / 20; // 0 inner -> 1 outer
      const x = cx + side * (u - 0.42) * 0.034;
      const lidY = cy + 0.0065 - Math.abs(u - 0.5) * 0.002;
      const lidZ = cz + 0.0145 - Math.abs(u - 0.5) * 0.004;
      lash.push(x, lidY, lidZ); // lash-line row (closest to eyeball centre)
      lash.push(x, lidY + 0.005, lidZ - 0.004); // upper row
      for (let r = 0; r < 2; r++) {
        skinIndex.push(7, 0, 0, 0);
        skinWeight.push(1, 0, 0, 0);
      }
    }
  }
  return {
    eyes: new Float32Array(eyes),
    lash: {
      positions: new Float32Array(lash),
      skinIndex: new Uint16Array(skinIndex),
      skinWeight: new Float32Array(skinWeight),
    },
  };
}

describe('buildToonLashGeometry', () => {
  it('builds ribbons for both eyes with wing + lower strokes', () => {
    const { eyes, lash } = syntheticEyesAndLashes();
    const data = buildToonLashGeometry(lash, eyes);
    expect(data).not.toBeNull();
    expect(data!.spineCountPerEye).toBe(16);
    expect(data!.lowerStrokesPerEye).toBe(3);
    // per eye: 16 cols * 2 ribbon verts + 2 wing verts + 3 strokes * 3 verts = 43
    expect(data!.positions.length / 3).toBe(86);
    for (const v of data!.positions) expect(Number.isFinite(v)).toBe(true);
    // skinning inherited from the strip (bone 7, full weight)
    for (let i = 0; i < data!.skinIndex.length; i += 4) {
      expect(data!.skinIndex[i]).toBe(7);
      expect(data!.skinWeight[i]).toBeCloseTo(1, 5);
    }
  });

  it('wing extends beyond the outer edge of the source strip', () => {
    const { eyes, lash } = syntheticEyesAndLashes();
    const data = buildToonLashGeometry(lash, eyes)!;
    const srcMaxAbsX = Math.max(...Array.from({ length: lash.positions.length / 3 }, (_, i) => Math.abs(lash.positions[i * 3])));
    const outMaxAbsX = Math.max(...Array.from({ length: data.positions.length / 3 }, (_, i) => Math.abs(data.positions[i * 3])));
    expect(outMaxAbsX).toBeGreaterThan(srcMaxAbsX);
  });

  it('width profile peaks mid-outer and tapers at the inner corner', () => {
    expect(lashWidthProfile(0)).toBeGreaterThan(0.05);
    expect(lashWidthProfile(0)).toBeLessThan(0.2);
    expect(lashWidthProfile(0.6)).toBeGreaterThan(lashWidthProfile(0));
    expect(lashWidthProfile(1)).toBeGreaterThan(0.2);
    expect(lashWidthProfile(1)).toBeLessThanOrEqual(1);
  });

  it('returns null for degenerate input', () => {
    expect(buildToonLashGeometry({ positions: new Float32Array(9), skinIndex: null, skinWeight: null }, new Float32Array(9))).toBeNull();
  });
});
