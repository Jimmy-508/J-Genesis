import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { computeCreaseValues, DIHEDRAL_FULL_DEG } from '../src/creaseLines';

describe('computeCreaseValues', () => {
  it('flat plane has zero crease everywhere', () => {
    const geo = new THREE.PlaneGeometry(1, 1, 4, 4);
    const values = computeCreaseValues(geo);
    expect(values).not.toBeNull();
    for (const v of values!) expect(v).toBe(0);
  });

  it('cube corners read as strong creases (90° dihedral)', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const values = computeCreaseValues(geo);
    expect(values).not.toBeNull();
    // dihedral term alone gives 90/110 ≈ 0.82; the bend term may add more —
    // every cube vertex must read as a strong crease either way.
    for (const v of values!) expect(v).toBeGreaterThanOrEqual(90 / DIHEDRAL_FULL_DEG - 0.01);
  });

  it('shallow V fold reads proportionally weaker than a right angle', () => {
    // Two quads hinged at 20° along the x axis (consistent winding).
    const angle = THREE.MathUtils.degToRad(20) / 2;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const pos = new Float32Array([
      -1, 0, 0, 1, 0, 0, 1, c, -s, -1, c, -s, // wing A
      -1, 0, 0, 1, 0, 0, 1, c, s, -1, c, s, // wing B
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const values = computeCreaseValues(geo);
    expect(values).not.toBeNull();
    // hinge vertices (0 and 1) carry the fold; value > 0 but below the cube's
    const hinge = Math.max(values![0], values![1]);
    expect(hinge).toBeGreaterThan(0.05);
    expect(hinge).toBeLessThan(90 / DIHEDRAL_FULL_DEG);
  });

  it('smooth groove registers via the bend metric (abs-like scale)', () => {
    // Gaussian groove like the abs separation: 2mm deep, ~16mm wide,
    // sampled every ~6mm as on the torso — per-edge dihedral stays small,
    // but the groove shoulders must still register.
    const seg = 14;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= 2; j++) {
      for (let i = 0; i <= seg; i++) {
        const x = -0.042 + (i / seg) * 0.084;
        const z = -0.002 * Math.exp(-((x / 0.008) ** 2));
        positions.push(x, j * 0.01, z);
      }
    }
    const row = seg + 1;
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < seg; i++) {
        const a = j * row + i, b = a + 1, c2 = a + row, d = c2 + 1;
        indices.push(a, c2, b, b, c2, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setIndex(indices);
    const values = computeCreaseValues(geo);
    expect(values).not.toBeNull();
    const max = Math.max(...Array.from(values!));
    expect(max).toBeGreaterThan(0.18);
    // far field stays clean
    expect(values![0]).toBeLessThan(0.1);
  });

  it('guide groove stamps its centreline into the same values (flat plane)', () => {
    // 5mm grid over a 0.2 x 0.4 plane in XY; a guide runs down x = 0.
    const geo = new THREE.PlaneGeometry(0.2, 0.4, 40, 80);
    const pos = geo.getAttribute('position');
    const pts: number[] = [];
    for (let y = -0.15; y <= 0.1501; y += 0.0055) pts.push(0, y, 0);
    const guide = { points: new Float32Array(pts), strength: 0.75, radiusM: 0.009 };
    const values = computeCreaseValues(geo, { guides: [guide] });
    expect(values).not.toBeNull();
    const at = (tx: number, ty: number): number => {
      let best = -1;
      let bd = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const d = Math.hypot(pos.getX(i) - tx, pos.getY(i) - ty);
        if (d < bd) { bd = d; best = i; }
      }
      return values![best];
    };
    // Centreline vertices take the full peak; the falloff is monotonic;
    // vertices beyond the radius stay at the geometric value (0 here).
    expect(at(0, 0)).toBeCloseTo(0.75, 2);
    expect(at(0.005, 0)).toBeGreaterThan(0.2);
    expect(at(0.005, 0)).toBeLessThan(at(0, 0));
    expect(at(0.01, 0)).toBe(0);
    expect(at(0.1, 0)).toBe(0);
    expect(at(0, 0.19)).toBe(0);
  });

  it('guide stamps combine with max(): they never weaken a real fold', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const pos = geo.getAttribute('position');
    const guide = {
      points: new Float32Array([pos.getX(0), pos.getY(0), pos.getZ(0), pos.getX(1), pos.getY(1), pos.getZ(1)]),
      strength: 0.1,
      radiusM: 0.05,
    };
    const values = computeCreaseValues(geo, { guides: [guide] });
    for (const v of values!) expect(v).toBeGreaterThanOrEqual(90 / DIHEDRAL_FULL_DEG - 0.01);
  });

  it('boundary edges only count with boundaryBoost', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3)
    );
    geo.setIndex([0, 1, 2]);
    const plain = computeCreaseValues(geo);
    for (const v of plain!) expect(v).toBe(0);
    const boosted = computeCreaseValues(geo, { boundaryBoost: true });
    for (const v of boosted!) expect(v).toBe(1);
  });
});
