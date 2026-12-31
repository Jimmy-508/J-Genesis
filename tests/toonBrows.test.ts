import { describe, expect, it } from 'vitest';
import {
  BROW_RECIPES,
  browWidthProfile,
  buildToonBrowGeometry,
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
    for (let iy = 0; iy <= 14; iy++) {
      const y = 1.628 + 0.002 + (iy / 14) * 0.055 + yLift;
      // brow ridge: z peaks along an arch through the band
      const arch = Math.exp(-Math.pow((y - (1.628 + 0.024 + yLift)) / 0.010, 2));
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

describe('toon solid-ink brows', () => {
  it('builds two solid brows with real volume from a brow-band surface', () => {
    const data = buildToonBrowGeometry(makeBrowSurface(), { ...OPTS, style: 'natural', density01: 0.85 });
    expect(data).not.toBeNull();
    expect(data!.columnsPerBrow).toBeGreaterThanOrEqual(10);
    expect(data!.positions.length).toBeGreaterThan(200);
    // Volume: the crest must stand proud of the spine surface — z range of
    // the brow verts spans more than a flat ribbon would.
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 2; i < data!.positions.length; i += 3) {
      minZ = Math.min(minZ, data!.positions[i]);
      maxZ = Math.max(maxZ, data!.positions[i]);
    }
    expect(maxZ - minZ).toBeGreaterThan(0.004);
    expect(data!.maxHalfHeightM).toBeGreaterThan(0.0018);
  });

  it('width profile is blunt at the head, full mid-brow, pointed at the tail', () => {
    expect(browWidthProfile(0)).toBeGreaterThan(0.4);
    expect(browWidthProfile(0.4)).toBeGreaterThan(browWidthProfile(0));
    expect(browWidthProfile(1)).toBeLessThan(0.05);
  });

  it('style recipes honestly change the shape: thick > natural > thin', () => {
    const src = makeBrowSurface();
    const thick = buildToonBrowGeometry(src, { ...OPTS, style: 'thick', density01: 0.85 })!;
    const natural = buildToonBrowGeometry(src, { ...OPTS, style: 'natural', density01: 0.85 })!;
    const thin = buildToonBrowGeometry(src, { ...OPTS, style: 'thin', density01: 0.85 })!;
    expect(thick.maxHalfHeightM).toBeGreaterThan(natural.maxHalfHeightM);
    expect(natural.maxHalfHeightM).toBeGreaterThan(thin.maxHalfHeightM);
    expect(BROW_RECIPES.sword.tailRise).toBeGreaterThan(0);
  });

  it('sword brow tail rises above the natural tail', () => {
    const src = makeBrowSurface();
    const tailY = (d: NonNullable<ReturnType<typeof buildToonBrowGeometry>>) => {
      // outermost tail = verts with the largest |x| on the +x side
      let best = -Infinity, yAt = 0;
      for (let i = 0; i < d.positions.length; i += 3) {
        if (d.positions[i] > best) { best = d.positions[i]; yAt = d.positions[i + 1]; }
      }
      return yAt;
    };
    const natural = buildToonBrowGeometry(src, { ...OPTS, style: 'natural', density01: 0.85 })!;
    const sword = buildToonBrowGeometry(src, { ...OPTS, style: 'sword', density01: 0.85 })!;
    expect(tailY(sword)).toBeGreaterThan(tailY(natural) + 0.001);
  });

  it('density scales the cross-section width (no fake slider)', () => {
    const src = makeBrowSurface();
    const low = buildToonBrowGeometry(src, { ...OPTS, style: 'natural', density01: 0.15 })!;
    const high = buildToonBrowGeometry(src, { ...OPTS, style: 'natural', density01: 0.95 })!;
    expect(high.maxHalfHeightM).toBeGreaterThan(low.maxHalfHeightM * 1.25);
  });

  it('the spine follows the sculpted surface (brow morphs carry the ink brow)', () => {
    const flat = buildToonBrowGeometry(makeBrowSurface(0), { ...OPTS, style: 'natural', density01: 0.85 })!;
    const lifted = buildToonBrowGeometry(makeBrowSurface(0.006), {
      ...OPTS, eyeY: 1.628 + 0.006, style: 'natural', density01: 0.85,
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
    expect(buildToonBrowGeometry(empty, { ...OPTS, style: 'natural', density01: 0.85 })).toBeNull();
  });
});
