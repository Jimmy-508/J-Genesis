import { describe, expect, it } from 'vitest';
import {
  BROW_BASE_HALF_H,
  BROW_STYLE_SHAPES,
  browShapeFromSliders,
  browWidthProfile,
  buildToonBrowGeometry,
  type BrowStyleShape,
  type ToonBrowSource,
} from '../src/toonBrows';

/**
 * Synthetic brow-band surface: a dense grid of "skin" vertices over the brow
 * region of both sides, bulging forward (+z) like a brow ridge. eyeY = 1.628,
 * headCenterZ = 0.02 (so the band gate z > 0.06 passes).
 */
function makeBrowSurface(yLift = 0): ToonBrowSource {
  const positions: number[] = [];
  const normals: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (let ix = 0; ix <= 60; ix++) {
    const x = -0.085 + (ix / 60) * 0.17;
    // The ridge LINE itself curves in y (high at the head, falling to the
    // tail) so the straighten parameter has something real to flatten.
    const archY = 0.012 * Math.cos(Math.min(1, Math.abs(x) / 0.065) * Math.PI / 2);
    for (let iy = 0; iy <= 14; iy++) {
      const y = 1.628 + 0.002 + (iy / 14) * 0.055 + yLift + archY;
      // brow ridge: z peaks along an arch through the band
      const arch = Math.exp(-Math.pow((y - (1.628 + 0.024 + yLift + archY)) / 0.010, 2));
      const z = 0.085 + 0.045 * arch * Math.exp(-Math.pow(Math.abs(x) / 0.09, 2));
      positions.push(x, y, z);
      normals.push(0, 0.25, 1);
      skinIndex.push(0, 0, 0, 0);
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

const OPTS = { eyeY: 1.628, headCenterZ: 0.02 };
const shape = (s: Partial<BrowStyleShape>) =>
  browShapeFromSliders({ arch: 50, tail: 50, straighten: 0, length: 50, ...s });
const NEUTRAL = shape({});

/** Spine y of column `col` of the +x brow (first brow emitted). */
function spineY(d: NonNullable<ReturnType<typeof buildToonBrowGeometry>>, col: number): number {
  return d.spinePoints[col * 3 + 1];
}
function spineX(d: NonNullable<ReturnType<typeof buildToonBrowGeometry>>, col: number): number {
  return d.spinePoints[col * 3];
}

describe('toon solid-ink brows (thin profile + real shape params)', () => {
  it('builds two solid brows with a LOW crest — volume, but no caterpillar', () => {
    const data = buildToonBrowGeometry(makeBrowSurface(), { ...OPTS, shape: NEUTRAL, density01: 0.85 });
    expect(data).not.toBeNull();
    expect(data!.columnsPerBrow).toBeGreaterThanOrEqual(10);
    expect(data!.positions.length).toBeGreaterThan(200);
    // The profile is deliberately thin: peak half-height at full density is
    // the 1.7 mm base, and the whole z-span stays decal-like.
    expect(data!.maxHalfHeightM).toBeLessThanOrEqual(BROW_BASE_HALF_H + 1e-6);
    expect(data!.maxHalfHeightM).toBeGreaterThan(0.0008);
    // Local profile thickness: one section ring (5 verts, column 6 of the
    // first brow) spans only the crest height in z — a decal, not a worm.
    let rMin = Infinity, rMax = -Infinity;
    for (let v = 6 * 5; v < 6 * 5 + 5; v++) {
      rMin = Math.min(rMin, data!.positions[v * 3 + 2]);
      rMax = Math.max(rMax, data!.positions[v * 3 + 2]);
    }
    expect(rMax - rMin).toBeGreaterThan(0.0007);
    expect(rMax - rMin).toBeLessThan(0.0032);
  });

  it('width profile is solid at the head and vanishes at the tail tip', () => {
    expect(browWidthProfile(0)).toBeGreaterThan(0.75);
    expect(browWidthProfile(0.3)).toBeGreaterThan(0.95);
    expect(browWidthProfile(1)).toBeLessThan(0.05);
    // The taper occupies the whole outer half (not a last-moment pinch).
    expect(browWidthProfile(0.75)).toBeLessThan(browWidthProfile(0.55));
  });

  it('slider mapping spans the full physical ranges', () => {
    const lo = browShapeFromSliders({ arch: 0, tail: 0, straighten: 0, length: 0 });
    const hi = browShapeFromSliders({ arch: 100, tail: 100, straighten: 100, length: 100 });
    expect(lo.archMm).toBeCloseTo(-0.003, 6);
    expect(hi.archMm).toBeCloseTo(0.004, 6);
    expect(lo.tailMm).toBeCloseTo(-0.003, 6);
    expect(hi.tailMm).toBeCloseTo(0.0035, 6);
    expect(lo.straighten01).toBe(0);
    expect(hi.straighten01).toBe(1);
    expect(lo.lengthSpan).toBeCloseTo(0.82, 6);
    expect(hi.lengthSpan).toBeCloseTo(1.18, 6);
  });

  it('the four style shapes are mutually distinct in ANGLE, not thickness', () => {
    const styles = Object.values(BROW_STYLE_SHAPES);
    for (let i = 0; i < styles.length; i++) {
      for (let j = i + 1; j < styles.length; j++) {
        const a = styles[i], b = styles[j];
        const maxDiff = Math.max(
          Math.abs(a.arch - b.arch),
          Math.abs(a.tail - b.tail),
          Math.abs(a.straighten - b.straighten)
        );
        expect(maxDiff).toBeGreaterThanOrEqual(10);
      }
    }
    // Sword is the unmistakable one: highest tail + near-straight.
    expect(BROW_STYLE_SHAPES.sword.tail).toBeGreaterThan(BROW_STYLE_SHAPES.natural.tail + 20);
    expect(BROW_STYLE_SHAPES.sword.straighten).toBeGreaterThan(BROW_STYLE_SHAPES.thin.straighten + 30);
  });

  it('arch slider moves the mid-brow spine by millimetres (0 vs 100)', () => {
    const src = makeBrowSurface();
    const flat = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ arch: 0 }), density01: 0.85 })!;
    const bowed = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ arch: 100 }), density01: 0.85 })!;
    // Mid column of 16 — the arch bump peaks there (−3mm vs +4mm = 7mm span).
    expect(spineY(bowed, 8) - spineY(flat, 8)).toBeGreaterThan(0.005);
  });

  it('tail slider moves the tail tip by millimetres (0 vs 100)', () => {
    const src = makeBrowSurface();
    const down = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ tail: 0 }), density01: 0.85 })!;
    const up = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ tail: 100 }), density01: 0.85 })!;
    const last = down.columnsPerBrow - 1;
    expect(spineY(up, last) - spineY(down, last)).toBeGreaterThan(0.005);
  });

  it('straighten flattens the spine onto its chord', () => {
    const src = makeBrowSurface();
    const deviation = (d: NonNullable<ReturnType<typeof buildToonBrowGeometry>>) => {
      const n = d.columnsPerBrow;
      const chord = spineY(d, 0) + (spineY(d, n - 1) - spineY(d, 0)) * (8 / (n - 1));
      return Math.abs(spineY(d, 8) - chord);
    };
    const curved = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ straighten: 0 }), density01: 0.85 })!;
    const straight = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ straighten: 100 }), density01: 0.85 })!;
    expect(deviation(straight)).toBeLessThan(deviation(curved) * 0.3);
  });

  it('length slider extends the band span', () => {
    const src = makeBrowSurface();
    const short = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ length: 0 }), density01: 0.85 })!;
    const long = buildToonBrowGeometry(src, { ...OPTS, shape: shape({ length: 100 }), density01: 0.85 })!;
    const lastS = short.columnsPerBrow - 1;
    const lastL = long.columnsPerBrow - 1;
    expect(spineX(long, lastL) - spineX(short, lastS)).toBeGreaterThan(0.008);
  });

  it('density scales the cross-section width (no fake slider)', () => {
    const src = makeBrowSurface();
    const low = buildToonBrowGeometry(src, { ...OPTS, shape: NEUTRAL, density01: 0.15 })!;
    const high = buildToonBrowGeometry(src, { ...OPTS, shape: NEUTRAL, density01: 0.95 })!;
    expect(high.maxHalfHeightM).toBeGreaterThan(low.maxHalfHeightM * 1.2);
  });

  it('the spine follows the sculpted surface (brow morphs carry the ink brow)', () => {
    const flat = buildToonBrowGeometry(makeBrowSurface(0), { ...OPTS, shape: NEUTRAL, density01: 0.85 })!;
    const lifted = buildToonBrowGeometry(makeBrowSurface(0.006), {
      ...OPTS, eyeY: 1.628 + 0.006, shape: NEUTRAL, density01: 0.85,
    })!;
    const meanY = (d: typeof flat) => {
      let s = 0;
      for (let i = 1; i < d.positions.length; i += 3) s += d.positions[i];
      return s / (d.positions.length / 3);
    };
    expect(meanY(lifted) - meanY(flat)).toBeGreaterThan(0.004);
  });

  it('returns null when the surface has no brow band', () => {
    const empty: ToonBrowSource = {
      positions: new Float32Array(30),
      normals: new Float32Array(30),
      skinIndex: null,
      skinWeight: null,
    };
    expect(buildToonBrowGeometry(empty, { ...OPTS, shape: NEUTRAL, density01: 0.85 })).toBeNull();
  });
});
