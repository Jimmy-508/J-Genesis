import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildRenClumpHair } from '../src/hairClumps';
import { HAIR_STYLE_CATALOG, type SkullFitMetrics } from '../src/hairLibrary';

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

describe('REN solid-clump hair prototype (mechanism replacement)', () => {
  it('is a prototype only: not registered in the catalog', () => {
    const ids = HAIR_STYLE_CATALOG.map((h) => h.id as string);
    expect(ids).not.toContain('ren-clump');
    expect(ids).not.toContain('ren-clump-v3');
    expect(HAIR_STYLE_CATALOG.length).toBe(14);
  });

  it('builds a chunky clump count (far fewer, larger units than ribbons)', () => {
    const { clumps } = buildRenClumpHair(maleFit);
    expect(clumps).toBeGreaterThanOrEqual(40);
    expect(clumps).toBeLessThanOrEqual(80);
  });

  it('builds deterministically (fixed seed)', () => {
    const a = buildRenClumpHair(maleFit);
    const b = buildRenClumpHair(maleFit);
    expect(a.clumps).toBe(b.clumps);
    expect(Array.from(a.geometry.getAttribute('position').array)).toEqual(
      Array.from(b.geometry.getAttribute('position').array)
    );
  });

  it('produces finite geometry with normals + vertex colours on both skulls', () => {
    for (const fit of [maleFit, femaleFit]) {
      const { geometry } = buildRenClumpHair(fit);
      const pos = geometry.getAttribute('position');
      expect(geometry.getAttribute('normal')).toBeTruthy();
      expect(geometry.getAttribute('color')).toBeTruthy();
      expect(geometry.getIndex()).toBeTruthy();
      const v = new THREE.Vector3();
      let minR = Infinity;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
        minR = Math.min(minR, ellRadius(v, fit));
      }
      // Clump roots are planted just inside the surface (0.992 loft) and the
      // inner face of each teardrop section is flattened (0.78 scale), so a
      // small interior dip is by design — but nothing may collapse deep
      // into the skull.
      expect(minR).toBeGreaterThan(0.8);
    }
  });

  it('covers the back of the head down to the nape (no cap look)', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    let lowBack = 0;
    for (let i = 0; i < arr.count; i++) {
      v.fromBufferAttribute(arr, i);
      const behind = v.z < maleFit.center.z - maleFit.rz * 0.72;
      const low = v.y < maleFit.center.y - maleFit.ry * 0.22;
      if (behind && low) lowBack++;
    }
    expect(lowBack).toBeGreaterThan(60);
  });

  it('fringe never sheets down over the face front (tips stay above the brow band)', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    let sheeting = 0;
    for (let i = 0; i < arr.count; i++) {
      v.fromBufferAttribute(arr, i);
      const inFront = v.z > maleFit.center.z + maleFit.rz * 0.45;
      const central = Math.abs(v.x - maleFit.center.x) < maleFit.rx * 0.62;
      const low = v.y < maleFit.center.y - maleFit.ry * 0.52;
      if (inFront && central && low) sheeting++;
    }
    expect(sheeting).toBe(0);
  });
});
