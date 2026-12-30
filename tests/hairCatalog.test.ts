import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildSculptedHairstyleGeometry,
  HAIR_STYLE_CATALOG,
  type SkullFitMetrics,
} from '../src/hairLibrary';
import type { HairStyleId } from '../src/types';

const NEW_STYLES: HairStyleId[] = [
  'urban-crisp',
  'deep-side-part',
  'tousled-volume',
  'curtain-medium',
  'shoulder-bob',
  'long-straight',
  'long-wave',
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

describe('catalog redesign strand styles (Task G)', () => {
  it('registers all 7 new styles in the catalog alongside the old ones', () => {
    const ids = HAIR_STYLE_CATALOG.map((h) => h.id);
    for (const id of NEW_STYLES) expect(ids).toContain(id);
    // Old catalog untouched (retirement awaits Jimmy's pick).
    for (const id of ['short-crisp', 'short-natural', 'side-part', 'textured-fluffy', 'medium-layered', 'long-flowing', 'ren-layered'] as HairStyleId[]) {
      expect(ids).toContain(id);
    }
    expect(HAIR_STYLE_CATALOG.length).toBe(14);
  });

  it('builds deterministically for every new style (fixed seeds)', () => {
    for (const id of NEW_STYLES) {
      const a = buildSculptedHairstyleGeometry(id, maleFit);
      const b = buildSculptedHairstyleGeometry(id, maleFit);
      expect(Array.from(a.getAttribute('position').array)).toEqual(
        Array.from(b.getAttribute('position').array)
      );
    }
  });

  it('produces ren-grade strand density (vertex counts in the same league)', () => {
    const ren = buildSculptedHairstyleGeometry('ren-layered', maleFit);
    const renCount = ren.getAttribute('position').count;
    for (const id of NEW_STYLES) {
      const n = buildSculptedHairstyleGeometry(id, maleFit).getAttribute('position').count;
      expect(n).toBeGreaterThan(renCount * 0.55);
      expect(n).toBeLessThan(renCount * 1.8);
    }
  });

  it('conforms to both male and female skulls: no NaN, no interior collapse, no explosion', () => {
    for (const fit of [maleFit, femaleFit]) {
      for (const id of NEW_STYLES) {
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
        // Interior collapse (normalised radius << 1) would mean strands
        // inside the skull. The outer bound is checked in absolute meters:
        // drop length is an absolute design value (<= ~0.36m of fall), so it
        // must not scale with head size.
        expect(minR).toBeGreaterThan(0.88);
        expect(maxDy).toBeLessThan(0.46);
        expect(maxHoriz).toBeLessThan(0.34);
      }
    }
  });

  it('every new style covers the back of the head down to the nape (no cap look)', () => {
    for (const id of NEW_STYLES) {
      const geo = buildSculptedHairstyleGeometry(id, maleFit);
      const arr = geo.getAttribute('position');
      const v = new THREE.Vector3();
      let lowBack = 0;
      for (let i = 0; i < arr.count; i++) {
        v.fromBufferAttribute(arr, i);
        // Nape rim geometry: at phi ~1.9 on the ellipsoid, y is only ~0.3*ry
        // below centre — the thresholds match that anatomy, not a sphere cap.
        const behind = v.z < maleFit.center.z - maleFit.rz * 0.72;
        const low = v.y < maleFit.center.y - maleFit.ry * 0.22;
        if (behind && low) lowBack++;
      }
      expect(lowBack).toBeGreaterThan(120);
    }
  });

  it('curtain / long-front fringe never sheets down over the face front', () => {
    // Regression: long front strands must part to the SIDES of the face.
    // A vertex counts as "sheeting" when it is in front of the face plane,
    // within the face's central width, and below mid-face height.
    for (const id of ['curtain-medium', 'shoulder-bob', 'long-straight', 'long-wave'] as HairStyleId[]) {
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
    expect(minY('shoulder-bob')).toBeLessThan(jawY);
    expect(minY('urban-crisp')).toBeGreaterThan(jawY);
    expect(minY('tousled-volume')).toBeGreaterThan(jawY);
  });
});
