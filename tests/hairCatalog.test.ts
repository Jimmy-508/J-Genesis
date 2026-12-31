import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildClumpHairstyle } from '../src/hairClumps';
import { HAIR_CLUMP_RECIPES } from '../src/hairRecipes';
import {
  buildSculptedHairstyleGeometry,
  HAIR_STYLE_CATALOG,
  type SkullFitMetrics,
} from '../src/hairLibrary';
import type { HairStyleId } from '../src/types';

const ALL_STYLES: HairStyleId[] = [
  'short-crisp', 'short-natural', 'side-part', 'textured-fluffy',
  'medium-layered', 'long-flowing', 'ren-layered', 'ren-clump',
  'urban-crisp', 'deep-side-part', 'tousled-volume', 'curtain-medium',
  'shoulder-bob', 'long-straight', 'long-wave',
];

const maleFit: SkullFitMetrics = {
  center: new THREE.Vector3(0, 0.055, -0.006),
  rx: 0.078, ry: 0.104, rz: 0.095,
};
const femaleFit: SkullFitMetrics = {
  center: new THREE.Vector3(0, 0.052, -0.005),
  rx: 0.071, ry: 0.099, rz: 0.088,
};

/** Normalised ellipsoid radius of a vertex (1.0 = exactly on the skull surface). */
function ellRadius(p: THREE.Vector3, fit: SkullFitMetrics): number {
  const dx = (p.x - fit.center.x) / fit.rx;
  const dy = (p.y - fit.center.y) / fit.ry;
  const dz = (p.z - fit.center.z) / fit.rz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

describe('catalog hairstyles on the solid-clump engine (2026-12-31 全款重做)', () => {
  it('registers all 15 styles in the catalog (ids unchanged from the ribbon era)', () => {
    const ids = HAIR_STYLE_CATALOG.map((h) => h.id);
    expect(HAIR_STYLE_CATALOG.length).toBe(15);
    for (const id of ALL_STYLES) expect(ids).toContain(id);
  });

  it('every style has a clump recipe and builds a chunky clump count', () => {
    for (const id of ALL_STYLES) {
      const { clumps, geometry } = buildClumpHairstyle(id, maleFit);
      expect(clumps).toBeGreaterThanOrEqual(55);
      expect(clumps).toBeLessThanOrEqual(120);
      const verts = geometry.getAttribute('position').count;
      expect(verts).toBe(clumps * 43); // 7 rings x 6 + apex per clump
    }
  });

  it('builds deterministically for every style (fixed seeds)', () => {
    for (const id of ALL_STYLES) {
      const a = buildSculptedHairstyleGeometry(id, maleFit);
      const b = buildSculptedHairstyleGeometry(id, maleFit);
      expect(Array.from(a.getAttribute('position').array)).toEqual(
        Array.from(b.getAttribute('position').array)
      );
    }
  });

  it('conforms to both male and female skulls: no NaN, no interior collapse, no explosion', () => {
    for (const fit of [maleFit, femaleFit]) {
      for (const id of ALL_STYLES) {
        const geo = buildSculptedHairstyleGeometry(id, fit);
        const arr = geo.getAttribute('position');
        const v = new THREE.Vector3();
        let minR = Infinity;
        let maxDy = 0;
        let maxHoriz = 0;
        let finite = true;
        for (let i = 0; i < arr.count; i++) {
          v.fromBufferAttribute(arr, i);
          if (!Number.isFinite(v.x + v.y + v.z)) finite = false;
          minR = Math.min(minR, ellRadius(v, fit));
          maxDy = Math.max(maxDy, Math.abs(v.y - fit.center.y));
          maxHoriz = Math.max(maxHoriz, Math.hypot(v.x - fit.center.x, v.z - fit.center.z));
        }
        expect(finite).toBe(true);
        // Clump roots plant at 0.992 loft with a flattened inner face
        // (0.78 scale), so a small interior dip is by design — but nothing
        // may collapse deep into the skull. Drop length is absolute, so
        // the outer bound is in metres: after the 2026-12-31 back-length
        // recalibration the longest authored drop is ~0.41m (long-straight
        // 0.30 x 1.341) over a surface tip ~0.08 below centre -> 0.49 max.
        expect(minR).toBeGreaterThan(0.8);
        expect(maxDy).toBeLessThan(0.49);
        expect(maxHoriz).toBeLessThan(0.34);
      }
    }
  });

  it('every style covers the back of the head down to the nape (no cap look)', () => {
    for (const id of ALL_STYLES) {
      const geo = buildSculptedHairstyleGeometry(id, maleFit);
      const arr = geo.getAttribute('position');
      const v = new THREE.Vector3();
      let lowBack = 0;
      for (let i = 0; i < arr.count; i++) {
        v.fromBufferAttribute(arr, i);
        const behind = v.z < maleFit.center.z - maleFit.rz * 0.72;
        const low = v.y < maleFit.center.y - maleFit.ry * 0.22;
        if (behind && low) lowBack++;
      }
      expect(lowBack).toBeGreaterThan(40);
    }
  });

  it('every style seals the crown centre with the single crown layer (no whorl stack)', () => {
    // Jimmy ruling 2026-12-31: the stacked whorl plug is removed from all
    // styles; crown roots sit almost on the pole so the single layer's
    // root bodies overlap across the centre (measured 24..56 per style).
    for (const id of ALL_STYLES) {
      const geo = buildSculptedHairstyleGeometry(id, maleFit);
      const arr = geo.getAttribute('position');
      const v = new THREE.Vector3();
      let nearPole = 0;
      for (let i = 0; i < arr.count; i++) {
        v.fromBufferAttribute(arr, i);
        const dx = v.x - maleFit.center.x;
        const dz = v.z - maleFit.center.z;
        const nearAxis = Math.sqrt(dx * dx + dz * dz) < 0.011;
        const high = v.y > maleFit.center.y + maleFit.ry * 0.88;
        if (nearAxis && high) nearPole++;
      }
      expect(nearPole).toBeGreaterThanOrEqual(8);
    }
  });

  it('every crown flows into its neighbours instead of capping (Jimmy 2026-12-31: 花椰菜再修）', () => {
    // The cauliflower read came from crown tips ending on ONE ring
    // (phi ~0.74–1.08) around a crown lofted above every neighbour.
    // Invariants of the fix, per recipe: tips are absolute and long in
    // every direction (front crosses the fringe roots, back crosses the
    // back-upper roots), roots stagger off a single convergence point,
    // tips settle on the skull, and the crown never rides above the
    // fringe mass.
    for (const id of ALL_STYLES) {
      const r = HAIR_CLUMP_RECIPES[id];
      expect(r.crown.tipFront).toBeGreaterThanOrEqual(1.05);
      expect(r.crown.tipSide).toBeGreaterThanOrEqual(1.25);
      expect(r.crown.tipBack).toBeGreaterThanOrEqual(1.4);
      expect(r.crown.rootStagger).toBeGreaterThan(0);
      expect(r.crown.loftTip).toBeLessThanOrEqual(1.01);
      expect(r.crown.loft).toBeLessThanOrEqual(r.fringe.loft + 0.005);
    }
  });

  it('curtain-family fringe never sheets down over the face front', () => {
    // Long front hair must part to the SIDES of the face: a vertex counts
    // as "sheeting" when it is in front of the face plane, within the
    // face's central width, and below mid-face height.
    for (const id of ['medium-layered', 'long-flowing', 'curtain-medium', 'shoulder-bob', 'long-straight', 'long-wave'] as HairStyleId[]) {
      const geo = buildSculptedHairstyleGeometry(id, maleFit);
      const arr = geo.getAttribute('position');
      const v = new THREE.Vector3();
      let sheeting = 0;
      for (let i = 0; i < arr.count; i++) {
        v.fromBufferAttribute(arr, i);
        const inFront = v.z > maleFit.center.z + maleFit.rz * 0.45;
        const central = Math.abs(v.x - maleFit.center.x) < maleFit.rx * 0.55;
        const low = v.y < maleFit.center.y - maleFit.ry * 0.5;
        if (inFront && central && low) sheeting++;
      }
      expect(sheeting).toBe(0);
    }
  });

  it('long styles actually fall below the jaw line; short styles do not', () => {
    const minY = (id: HairStyleId) => {
      const arr = buildSculptedHairstyleGeometry(id, maleFit).getAttribute('position');
      let m = Infinity;
      for (let i = 0; i < arr.count; i++) m = Math.min(m, arr.getY(i));
      return m;
    };
    // Head-local: the chin sits ~0.11m below the cranium centre (~1.1*ry).
    const jawY = maleFit.center.y - maleFit.ry * 1.15;
    expect(minY('long-straight')).toBeLessThan(jawY);
    expect(minY('long-wave')).toBeLessThan(jawY);
    expect(minY('long-flowing')).toBeLessThan(jawY);
    expect(minY('shoulder-bob')).toBeLessThan(jawY);
    expect(minY('medium-layered')).toBeLessThan(jawY);
    expect(minY('urban-crisp')).toBeGreaterThan(jawY);
    expect(minY('tousled-volume')).toBeGreaterThan(jawY);
    expect(minY('short-crisp')).toBeGreaterThan(jawY);
  });
});
