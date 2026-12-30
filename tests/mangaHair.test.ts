import { describe, expect, it } from 'vitest';
import {
  activateStrokes,
  generateBeardStrokes,
  generateBodyHairStrokes,
  type BodyHairLandmarksPx,
  type FaceHairLandmarksPx,
} from '../src/mangaHair';

// Face texture 512px: mouth at centre, chin below; ~2400 px per meter.
const faceLm: FaceHairLandmarksPx = {
  mouthX: 256,
  mouthY: 330,
  chinX: 256,
  chinY: 408,
  noseY: 268,
  pxPerMx: 2400,
  pxPerMy: 2600,
};

const bodyLm: BodyHairLandmarksPx = {
  size: 1024,
  chestY: 1.32,
  waistY: 1.02,
  pelvisY: 0.86,
  shoulderY: 1.46,
  yToPx: (ym) => (1 - ym / 1.74) * 1024,
};

describe('manga solid-line hair fields', () => {
  it('is deterministic for a fixed seed', () => {
    const a = generateBeardStrokes('fullBeard', faceLm, { length01: 0.5 });
    const b = generateBeardStrokes('fullBeard', faceLm, { length01: 0.5 });
    expect(a).toEqual(b);
    const c = generateBodyHairStrokes('chest', bodyLm, { seed: 7 });
    const d = generateBodyHairStrokes('chest', bodyLm, { seed: 7 });
    expect(c).toEqual(d);
  });

  it('density honestly drives stroke count (centre-first stable subset)', () => {
    const all = generateBeardStrokes('fullBeard', faceLm, { length01: 0.5 });
    const low = activateStrokes(all, 0.2);
    const mid = activateStrokes(all, 0.5);
    const high = activateStrokes(all, 0.95);
    expect(low.length).toBeGreaterThan(0);
    expect(mid.length).toBeGreaterThan(low.length);
    expect(high.length).toBeGreaterThan(mid.length);
    // Stable growth: the low-density set is a subset of the high-density set.
    const highSet = new Set(high);
    expect(low.every((s) => highSet.has(s))).toBe(true);
    expect(activateStrokes(all, 0).length).toBe(0);
  });

  it('beard strokes stay inside the beard region (below the nose, around the jaw)', () => {
    const all = generateBeardStrokes('fullBeard', faceLm, { length01: 0.8 });
    for (const s of all) {
      expect(s.y).toBeGreaterThan(faceLm.noseY - 30);
      expect(s.y).toBeLessThan(faceLm.chinY + 45);
      expect(Math.abs(s.x - 256)).toBeLessThan(0.085 * faceLm.pxPerMx);
      expect(s.len).toBeGreaterThan(0);
      expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(1, 5);
    }
  });

  it('mustache style produces far fewer strokes than fullBeard (zones differ)', () => {
    const must = generateBeardStrokes('mustache', faceLm, { length01: 0.5 });
    const full = generateBeardStrokes('fullBeard', faceLm, { length01: 0.5 });
    expect(must.length).toBeGreaterThan(0);
    expect(full.length).toBeGreaterThan(must.length * 3);
  });

  it('beard length parameter scales stroke length', () => {
    const short = generateBeardStrokes('goatee', faceLm, { length01: 0.1 });
    const long = generateBeardStrokes('goatee', faceLm, { length01: 1 });
    const avg = (arr: typeof short) => arr.reduce((a, s) => a + s.len, 0) / arr.length;
    expect(avg(long)).toBeGreaterThan(avg(short) * 1.3);
  });

  it('stubble strokes are shorter than full beard strokes', () => {
    const stub = generateBeardStrokes('stubble', faceLm, { length01: 0.5 });
    const full = generateBeardStrokes('fullBeard', faceLm, { length01: 0.5 });
    const avg = (arr: typeof stub) => arr.reduce((a, s) => a + s.len, 0) / arr.length;
    expect(avg(stub)).toBeLessThan(avg(full));
  });

  it('body hair zones stay in their bands and inside the texture', () => {
    const S = bodyLm.size;
    const chest = generateBodyHairStrokes('chest', bodyLm);
    for (const s of chest) {
      expect(Math.abs(s.x - S / 2)).toBeLessThan(S * 0.16);
      expect(s.y).toBeGreaterThan(bodyLm.yToPx(bodyLm.chestY + 0.075));
      expect(s.y).toBeLessThan(bodyLm.yToPx(bodyLm.chestY - 0.12));
    }
    const legs = generateBodyHairStrokes('legs', bodyLm);
    for (const s of legs) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(S);
      expect(s.y).toBeGreaterThan(bodyLm.yToPx(bodyLm.pelvisY - 0.05));
    }
    const arms = generateBodyHairStrokes('arms', bodyLm);
    for (const s of arms) {
      const u = s.x / S;
      expect(Math.abs(u - 0.5)).toBeGreaterThan(0.15);
      expect(Math.abs(u - 0.5)).toBeLessThan(0.36);
    }
  });

  it('body hair density activates monotonically per zone', () => {
    const all = generateBodyHairStrokes('legs', bodyLm);
    expect(activateStrokes(all, 0.85).length).toBeGreaterThan(activateStrokes(all, 0.3).length);
  });
});
