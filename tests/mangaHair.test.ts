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
  kneeY: 0.49,
  // Geometry-measured anchors for the male base (GLB survey): pec front-
  // cluster centroid u +94 px at 1.275 m; shin & forearm bands u +176 px.
  anchors: {
    pecU: 512 + 94,
    pecY: 1.275,
    shinU: 512 + 176,
    shinHalfU: 49,
    forearmU: 512 + 176,
    forearmHalfU: 53,
  },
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
    const fa = bodyLm.anchors!;
    for (const s of arms) {
      const centre = s.x > S / 2 ? fa.forearmU : S - fa.forearmU;
      expect(Math.abs(s.x - centre)).toBeLessThan(fa.forearmHalfU + S * 0.012);
    }
  });

  it('body hair is anchored to the anatomy, not landmark guesses', () => {
    const S = bodyLm.size;
    const a = bodyLm.anchors!;
    const yOf = (py: number) => 1.74 * (1 - py / S);
    // Chest: per-side centroid sits on the measured pec centroid, and the
    // field stays on the pec mound vertically (old version centred 4.7 cm
    // too high and merged into a sternum blob).
    const chest = generateBodyHairStrokes('chest', bodyLm);
    for (const side of [1, -1] as const) {
      const xs = chest.filter((s) => (side > 0 ? s.x > S / 2 : s.x < S / 2));
      const meanX = xs.reduce((acc, s) => acc + s.x, 0) / xs.length;
      expect(Math.abs(meanX - (side > 0 ? a.pecU : S - a.pecU))).toBeLessThan(26);
    }
    for (const s of chest) {
      expect(yOf(s.y)).toBeGreaterThan(a.pecY - 0.082);
      expect(yOf(s.y)).toBeLessThan(a.pecY + 0.082);
    }
    // Abdomen: a narrow trail from the navel UP (old column ran down to
    // the pelvis at ±53 px wide).
    const navelY = bodyLm.waistY - 0.035;
    const abdomen = generateBodyHairStrokes('abdomen', bodyLm);
    for (const s of abdomen) {
      expect(Math.abs(s.x - S / 2)).toBeLessThanOrEqual(S * 0.024);
      expect(yOf(s.y)).toBeGreaterThan(navelY - 0.012);
      expect(yOf(s.y)).toBeLessThan(bodyLm.chestY - 0.1);
    }
    // Arms: forearm-dominant — most strokes below the elbow line.
    const elbowY = bodyLm.pelvisY + (bodyLm.shoulderY - bodyLm.pelvisY) * 0.45;
    const arms = generateBodyHairStrokes('arms', bodyLm);
    const forearmShare = arms.filter((s) => yOf(s.y) < elbowY + 0.01).length / arms.length;
    expect(forearmShare).toBeGreaterThanOrEqual(0.55);
    // Legs: shin-dominant — most strokes in the shin band under the knee.
    const legs = generateBodyHairStrokes('legs', bodyLm);
    const shinShare = legs.filter((s) => {
      if (yOf(s.y) > bodyLm.kneeY! + 0.04) return false;
      const centre = s.x > S / 2 ? a.shinU : S - a.shinU;
      return Math.abs(s.x - centre) <= a.shinHalfU + S * 0.012;
    }).length / legs.length;
    expect(shinShare).toBeGreaterThanOrEqual(0.55);
  });

  it('body hair strokes are sparse Hiroshi-style short curves, not marker scribbles', () => {
    const S = bodyLm.size;
    const zones = ['chest', 'abdomen', 'arms', 'legs'] as const;
    for (const z of zones) {
      const all = generateBodyHairStrokes(z, bodyLm);
      // Sparse: the full-density fields stay in the low hundreds total.
      expect(all.length).toBeLessThan(z === 'legs' ? 190 : 150);
      for (const s of all) {
        expect(s.len).toBeLessThanOrEqual(S * 0.0125); // ≤ ~13 px @1024
        expect(s.wid).toBeLessThanOrEqual(S * 0.0015);
        expect(s.alpha).toBeLessThanOrEqual(0.86);
        expect(Math.abs(s.bow)).toBeGreaterThanOrEqual(S * 0.0014); // always gently curved
        expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(1, 5);
      }
    }
    // Density grows the tuft COUNT (subsets stay stable), it never packs.
    const chest = generateBodyHairStrokes('chest', bodyLm);
    expect(activateStrokes(chest, 0.76).length).toBeGreaterThan(activateStrokes(chest, 0.3).length);
  });

  it('body hair density activates monotonically per zone', () => {
    const all = generateBodyHairStrokes('legs', bodyLm);
    expect(activateStrokes(all, 0.85).length).toBeGreaterThan(activateStrokes(all, 0.3).length);
  });
});
