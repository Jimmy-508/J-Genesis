import { describe, expect, it } from 'vitest';
import {
  activateStrokes,
  generateBodyHairStrokes,
  type BodyHairLandmarksPx,
} from '../src/mangaHair';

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

describe('manga symbol body-hair fields (single arcs)', () => {
  it('is deterministic for a fixed seed', () => {
    const c = generateBodyHairStrokes('chest', bodyLm, { seed: 7 });
    const d = generateBodyHairStrokes('chest', bodyLm, { seed: 7 });
    expect(c).toEqual(d);
  });

  it('density honestly drives arc count (centre-first stable subset)', () => {
    const all = generateBodyHairStrokes('legs', bodyLm);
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

  it('body hair is a few large single Hiroshi-style arcs per zone, not a texture', () => {
    const S = bodyLm.size;
    const zones = ['chest', 'abdomen', 'arms', 'legs'] as const;
    const expected: Record<string, number> = { chest: 14, abdomen: 9, arms: 18, legs: 22 };
    for (const z of zones) {
      const all = generateBodyHairStrokes(z, bodyLm);
      // Single arcs: exact small counts (the tuft pass emitted 5-8x more).
      expect(all.length).toBe(expected[z]);
      for (const s of all) {
        // One arc is LONG (a real sweeping curve) at ink-line width.
        expect(s.len).toBeGreaterThanOrEqual(S * 0.0155);
        expect(s.len).toBeLessThanOrEqual(S * 0.0285);
        expect(s.wid).toBeGreaterThanOrEqual(S * 0.0012);
        expect(s.wid).toBeLessThanOrEqual(S * 0.0021);
        expect(s.alpha).toBeLessThanOrEqual(0.9);
        expect(Math.abs(s.bow)).toBeGreaterThanOrEqual(S * 0.0033); // a visible arc, not a tick
        expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(1, 5);
      }
    }
    // Density grows the arc COUNT (subsets stay stable), it never packs.
    const chest = generateBodyHairStrokes('chest', bodyLm);
    expect(activateStrokes(chest, 0.76).length).toBeGreaterThan(activateStrokes(chest, 0.3).length);
  });

  it('body hair density activates monotonically per zone', () => {
    const all = generateBodyHairStrokes('legs', bodyLm);
    expect(activateStrokes(all, 0.85).length).toBeGreaterThan(activateStrokes(all, 0.3).length);
  });
});
