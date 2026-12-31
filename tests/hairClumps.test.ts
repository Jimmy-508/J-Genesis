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

describe('REN solid-clump hair (catalog style ren-clump, 定版)', () => {
  it('is registered in the catalog as ren-clump', () => {
    const ids = HAIR_STYLE_CATALOG.map((h) => h.id as string);
    expect(ids).toContain('ren-clump');
    expect(HAIR_STYLE_CATALOG.find((h) => h.id === 'ren-clump')?.name).toBe('REN・束感層次');
    expect(HAIR_STYLE_CATALOG.length).toBe(15);
  });

  it('builds a chunky clump count (far fewer, larger units than ribbons)', () => {
    const { clumps } = buildRenClumpHair(maleFit);
    expect(clumps).toBeGreaterThanOrEqual(40);
    expect(clumps).toBeLessThanOrEqual(90);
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

  it('seals the crown centre with the single crown layer (no whorl stack)', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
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
    // Jimmy ruling 2026-12-31: the stacked whorl plug (which read as a
    // coconut-tree / bun bump) is removed. The single crown layer roots
    // converge on the pole (rootPhi 0.02) so its root bodies overlap
    // across the centre: real geometry must sit within 11mm of the crown
    // axis near the top of the head (measured 37 for REN — better than
    // the 15 the whorl plug managed).
    expect(nearPole).toBeGreaterThanOrEqual(8);
  });

  it('crown top is not a raised dome (Jimmy 2026-12-31: 頭頂花椰菜再修）', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    // Highest hair surface inside a 35mm cylinder around the crown axis:
    // the pre-fix crown (peak loft 1.088, tips ringed at phi ~0.78) peaked
    // at ellipsoid radius 1.1548 here — a lid standing ~7mm proud of the
    // flowing crown's 1.0867. The bound sits between the two.
    let maxR = 0;
    for (let i = 0; i < arr.count; i++) {
      v.fromBufferAttribute(arr, i);
      const horiz = Math.hypot(v.x - maleFit.center.x, v.z - maleFit.center.z);
      if (horiz > 0.035 || v.y < maleFit.center.y) continue;
      maxR = Math.max(maxR, ellRadius(v, maleFit));
    }
    expect(maxR).toBeLessThanOrEqual(1.11);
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

  it('back hair reaches the upper neck (Jimmy 2026-12-31 length ruling)', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    // Eye line in head-local terms is centre.y - 0.008 (fit centre = eye
    // +0.008); the upper neck sits ~55mm below the eye line at the back.
    const neckY = maleFit.center.y - 0.008 - 0.055;
    let minBackY = Infinity;
    let belowNeckBand = 0;
    for (let i = 0; i < arr.count; i++) {
      v.fromBufferAttribute(arr, i);
      const behind = v.z < maleFit.center.z - maleFit.rz * 0.55;
      if (!behind) continue;
      minBackY = Math.min(minBackY, v.y);
      if (v.y < maleFit.center.y - maleFit.ry * 0.5) belowNeckBand++;
    }
    expect(minBackY).toBeLessThanOrEqual(neckY);
    expect(belowNeckBand).toBeGreaterThanOrEqual(15);
  });

  it('fringe tips land on the brow line, never over the eyes', () => {
    const { geometry } = buildRenClumpHair(maleFit);
    const arr = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    // Brow band centre ~= centre.y + 0.012 (centre = eye +0.008, brow ~=
    // eye +0.02); eye line = centre.y - 0.008.
    const browY = maleFit.center.y + 0.012;
    const eyeY = maleFit.center.y - 0.008;
    let minFrontY = Infinity;
    for (let i = 0; i < arr.count; i++) {
      v.fromBufferAttribute(arr, i);
      const inFront = v.z > maleFit.center.z + maleFit.rz * 0.45;
      const central = Math.abs(v.x - maleFit.center.x) < maleFit.rx * 0.62;
      if (inFront && central) minFrontY = Math.min(minFrontY, v.y);
    }
    // Longest central tips reach into the brow band (at or just past its
    // centre) but stay clearly above the eye line.
    expect(minFrontY).toBeLessThanOrEqual(browY + 0.002);
    expect(minFrontY).toBeGreaterThanOrEqual(eyeY + 0.01);
  });

  it('fringe never sheets down over the face front', () => {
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
