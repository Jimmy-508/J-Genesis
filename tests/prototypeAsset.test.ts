import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TemplateManifest } from '../src/types';

const WORKSPACE = path.resolve(import.meta.dirname, '..');

function loadTemplateAsset(baseName: string) {
  const glbBuf = fs.readFileSync(path.join(WORKSPACE, `public/assets/${baseName}.glb`));
  const manifest = JSON.parse(
    fs.readFileSync(path.join(WORKSPACE, `public/assets/${baseName}.template.json`), 'utf8')
  ) as TemplateManifest;
  const jsonLen = glbBuf.readUInt32LE(12);
  const gltf = JSON.parse(glbBuf.toString('utf8', 20, 20 + jsonLen));
  const bin = glbBuf.subarray(20 + jsonLen + 8);
  return { glbBuf, manifest, gltf, bin };
}

function readVec3Accessor(gltf: any, bin: Buffer, accIdx: number): Float32Array {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Float32Array(acc.count * 3);
  for (let i = 0; i < acc.count * 3; i++) {
    out[i] = bin.readFloatLE(byteOffset + i * 4);
  }
  return out;
}

function readUint32Indices(gltf: any, bin: Buffer, accIdx: number): Uint32Array {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Uint32Array(acc.count);
  for (let i = 0; i < acc.count; i++) {
    out[i] = bin.readUInt32LE(byteOffset + i * 4);
  }
  return out;
}

function countOpenEdgeLoops(indices: Uint32Array): number {
  const edgeCount = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const key = `${Math.min(a, b)}_${Math.max(a, b)}`;
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
    }
  }
  const adj = new Map<number, number[]>();
  for (const [k, c] of edgeCount.entries()) {
    if (c === 1) {
      const [a, b] = k.split('_').map(Number);
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a)!.push(b);
      adj.get(b)!.push(a);
    }
  }
  const vis = new Set<number>();
  let loops = 0;
  for (const v of adj.keys()) {
    if (vis.has(v)) continue;
    loops++;
    const q = [v];
    vis.add(v);
    while (q.length) {
      const u = q.pop()!;
      for (const w of adj.get(u)!) {
        if (!vis.has(w)) {
          vis.add(w);
          q.push(w);
        }
      }
    }
  }
  return loops;
}

describe('Phase 0.1 Adult Male Prototype (jg-adult-male v0.1.0) Integrity', () => {
  const { manifest, gltf, bin } = loadTemplateAsset('jg-adult-male');

  it('has exact barefoot standing height 1.74 m (excluding hair) and 7.5-8.0 head-to-body ratio', () => {
    const bodyMesh = gltf.meshes.find((m: any) => m.name === 'Body');
    const posAcc = gltf.accessors[bodyMesh.primitives[0].attributes.POSITION];
    const minY = posAcc.min[1];
    const maxY = posAcc.max[1];
    const heightM = maxY - minY;
    expect(minY).toBeCloseTo(0.0, 4);
    expect(heightM).toBeCloseTo(1.74, 3);
    expect(manifest.heightMeters).toBeCloseTo(1.74, 3);
    expect(manifest.headToBodyRatio!).toBeGreaterThanOrEqual(7.5);
    expect(manifest.headToBodyRatio!).toBeLessThanOrEqual(8.0);
  });

  it('has 8 skinned meshes, 57 bones (53 legacy + 4 arm twist), 10 morph targets, and zero internal holes on TShirt, TankTop & Shorts', () => {
    expect(gltf.meshes.length).toBe(8);
    expect(gltf.skins.length).toBe(1);
    expect(gltf.skins[0].joints.length).toBe(57);
    expect(manifest.skeleton.bones).toContain('lowerarm_twist_l');
    expect(manifest.skeleton.bones).toContain('lowerarm_twist_r');
    expect(manifest.skeleton.bones).toContain('upperarm_twist_l');
    expect(manifest.skeleton.bones).toContain('upperarm_twist_r');
    expect(manifest.skeleton.bones).toContain('lowerarm_r');
    expect(manifest.skeleton.bones).toContain('index_02_r');
    for (const mesh of gltf.meshes) {
      expect(mesh.extras.targetNames).toEqual(manifest.morphTargetNames);
      expect(mesh.primitives[0].targets.length).toBe(10);
      expect(mesh.primitives[0].attributes.JOINTS_0).toBeTypeOf('number');
      expect(mesh.primitives[0].attributes.WEIGHTS_0).toBeTypeOf('number');
    }

    // TShirt MUST have exactly 4 open boundary loops (collar, waist hem, L cuff, R cuff) -> ZERO shoulder diamond holes!
    const tsMesh = gltf.meshes.find((m: any) => m.name === 'TShirt');
    const tsLoops = countOpenEdgeLoops(readUint32Indices(gltf, bin, tsMesh.primitives[0].indices));
    expect(tsLoops).toBe(4);

    // TankTop (REN fitted tank) MUST have exactly 12 open rim loops: 4 openings of the main
    // shell (collar, waist hem, L/R armholes) + 2 rim rings for each of the 4 trim bands
    const ttMesh = gltf.meshes.find((m: any) => m.name === 'TankTop');
    const ttLoops = countOpenEdgeLoops(readUint32Indices(gltf, bin, ttMesh.primitives[0].indices));
    expect(ttLoops).toBe(12);

    // Shorts v2 MUST have exactly 9 open rim loops: 3 openings of the main shell (waistband,
    // L leg, R leg) + 2 waistband-strip rings + 4 leg-trim rings (2 legs x 2)
    const shMesh = gltf.meshes.find((m: any) => m.name === 'Shorts');
    const shLoops = countOpenEdgeLoops(readUint32Indices(gltf, bin, shMesh.primitives[0].indices));
    expect(shLoops).toBe(9);

    // Hair must be an independent replaceable layered mesh with >1500 vertices
    const hairMesh = gltf.meshes.find((m: any) => m.name === 'Hair');
    expect(gltf.accessors[hairMesh.primitives[0].attributes.POSITION].count).toBeGreaterThan(1500);
    expect(manifest.hairSlot?.replaceable).toBe(true);
  });

  it('deforms all 4 anatomical measurements monotonically (0 < 50 < 100) with zero cross-talk', () => {
    const bodyMesh = gltf.meshes.find((m: any) => m.name === 'Body');
    const eyesMesh = gltf.meshes.find((m: any) => m.name === 'Eyes');
    const bodyBase = readVec3Accessor(gltf, bin, bodyMesh.primitives[0].attributes.POSITION);
    const eyesBase = readVec3Accessor(gltf, bin, eyesMesh.primitives[0].attributes.POSITION);

    const targetMap = (mesh: any) => {
      const m = new Map<string, Float32Array>();
      mesh.extras.targetNames.forEach((name: string, idx: number) => {
        m.set(name, readVec3Accessor(gltf, bin, mesh.primitives[0].targets[idx].POSITION));
      });
      return m;
    };
    const bodyTargets = targetMap(bodyMesh);
    const eyesTargets = targetMap(eyesMesh);

    const evalPos = (
      base: Float32Array,
      tMap: Map<string, Float32Array>,
      vi: number,
      weights: Record<string, number>
    ) => {
      let x = base[vi * 3];
      let y = base[vi * 3 + 1];
      let z = base[vi * 3 + 2];
      for (const [k, w] of Object.entries(weights)) {
        if (!w) continue;
        const d = tMap.get(k);
        if (!d) continue;
        x += d[vi * 3] * w;
        y += d[vi * 3 + 1] * w;
        z += d[vi * 3 + 2] * w;
      }
      return [x, y, z];
    };

    const dist = (a: number[], b: number[]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1000;

    const sh = (w: Record<string, number>) =>
      dist(
        evalPos(bodyBase, bodyTargets, manifest.landmarks.leftShoulderVertex, w),
        evalPos(bodyBase, bodyTargets, manifest.landmarks.rightShoulderVertex, w)
      );
    const sh0 = sh({ 'measure-shoulder-dist-decr': 1 });
    const sh50 = sh({});
    const sh100 = sh({ 'measure-shoulder-dist-incr': 1 });
    expect(sh0).toBeLessThan(sh50 - 15);
    expect(sh50).toBeLessThan(sh100 - 30);

    const noseProj = (w: Record<string, number>) => {
      const tip = evalPos(bodyBase, bodyTargets, manifest.landmarks.noseTipVertex, w);
      let refZ = 0;
      for (const vi of manifest.landmarks.headRefPlaneVertices) {
        refZ += evalPos(bodyBase, bodyTargets, vi, w)[2];
      }
      refZ /= manifest.landmarks.headRefPlaneVertices.length;
      return (tip[2] - refZ) * 1000;
    };
    expect(noseProj({ 'nose-scale-depth-decr': 1 })).toBeLessThan(noseProj({}) - 8);
    expect(noseProj({})).toBeLessThan(noseProj({ 'nose-scale-depth-incr': 1 }) - 6);
    expect(sh({ 'nose-scale-depth-incr': 1 })).toBeCloseTo(sh50, 4);

    const eyeDist = (w: Record<string, number>) => {
      const center = (idxs: number[]) => {
        const s = [0, 0, 0];
        for (const vi of idxs) {
          const p = evalPos(eyesBase, eyesTargets, vi, w);
          s[0] += p[0];
          s[1] += p[1];
          s[2] += p[2];
        }
        return s.map((v) => v / idxs.length);
      };
      return dist(
        center(manifest.landmarks.leftEyeVertices),
        center(manifest.landmarks.rightEyeVertices)
      );
    };
    const e0 = eyeDist({ 'l-eye-trans-in': 1, 'r-eye-trans-in': 1 });
    const e50 = eyeDist({});
    const e100 = eyeDist({ 'l-eye-trans-out': 1, 'r-eye-trans-out': 1 });
    expect(e0).toBeLessThan(e50 - 5);
    expect(e50).toBeLessThan(e100 - 7);
  });
});

describe('Preserved Phase 0 Neutral Prototype (jg-adult-demo v0.2.0) Availability', () => {
  it('remains intact and structurally valid alongside adult male template', () => {
    const { manifest, gltf } = loadTemplateAsset('jg-adult-demo');
    expect(manifest.templateId).toBe('jg-adult-demo');
    expect(manifest.templateVersion).toBe('0.2.0');
    expect(gltf.meshes.length).toBe(7);
    expect(gltf.skins[0].joints.length).toBe(53);
  });
});
