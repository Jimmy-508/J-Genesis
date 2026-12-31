import { resolveAssetUrl } from './templates';
import type { TemplateManifest } from './types';

export interface MorphPackIndex {
  version: number;
  sourceCommit: string;
  license: string;
  scaleMetersPerUnit: number;
  morphCount: number;
  sourceFileCount: number;
  morphs: Record<string, { byteOffset: number; count: number }>;
}

export interface LoadedMpfbMorphPack {
  index: MorphPackIndex;
  view: DataView;
  scale: number;
}

export interface MeshVmapTable {
  count: number;
  vi0: Uint16Array;
  vi1: Uint16Array;
  vi2: Uint16Array;
  w0: Float32Array;
  w1: Float32Array;
  w2: Float32Array;
}

export interface LoadedPrototypeVmap {
  meshes: Map<string, MeshVmapTable>;
  bodyOutlineScale: Float32Array;
  bodyFaceMask: Float32Array;
  jointVertexGroups: Record<string, number[]>;
}

const cachedMorphPackPromises = new Map<string, Promise<LoadedMpfbMorphPack | null>>();

/**
 * Loads a sparse morph pack (official 186-morph pack by default; the P5
 * expression pack passes its own paths) once per session per path pair.
 * Cached across all prototype switches (zero duplicate network/memory cost).
 */
export function loadMpfbMorphPack(
  indexPath = './assets/jg-mpfb2-morphs.json',
  binPath = './assets/jg-mpfb2-morphs.bin'
): Promise<LoadedMpfbMorphPack | null> {
  const cacheKey = `${indexPath}|${binPath}`;
  const cached = cachedMorphPackPromises.get(cacheKey);
  if (cached) return cached;
  const promise = (async () => {
    try {
      const [idxRes, binRes] = await Promise.all([
        fetch(resolveAssetUrl(indexPath)),
        fetch(resolveAssetUrl(binPath)),
      ]);
      if (!idxRes.ok || !binRes.ok) return null;
      const index = (await idxRes.json()) as MorphPackIndex;
      const buf = await binRes.arrayBuffer();
      return {
        index,
        view: new DataView(buf),
        scale: index.scaleMetersPerUnit || 1e-5,
      };
    } catch {
      return null;
    }
  })();
  cachedMorphPackPromises.set(cacheKey, promise);
  return promise;
}

/**
 * Loads a prototype's compact vertex transfer map (*.vmap.bin), per-vertex facial outline mask,
 * and face-normal softening mask.
 */
export async function loadPrototypeVmap(manifest: TemplateManifest): Promise<LoadedPrototypeVmap | null> {
  const mt = manifest.morphTransfer;
  if (!mt) return null;
  try {
    const res = await fetch(resolveAssetUrl(mt.vmapPath));
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const dv = new DataView(buf);
    const meshes = new Map<string, MeshVmapTable>();

    for (const [mName, meta] of Object.entries(mt.meshes)) {
      const n = meta.count;
      const vi0 = new Uint16Array(n);
      const vi1 = new Uint16Array(n);
      const vi2 = new Uint16Array(n);
      const w0 = new Float32Array(n);
      const w1 = new Float32Array(n);
      const w2 = new Float32Array(n);
      let off = meta.byteOffset;
      for (let i = 0; i < n; i++) {
        vi0[i] = dv.getUint16(off, true);
        vi1[i] = dv.getUint16(off + 2, true);
        vi2[i] = dv.getUint16(off + 4, true);
        const bw0 = dv.getUint8(off + 6);
        const bw1 = dv.getUint8(off + 7);
        const bw2 = Math.max(0, 255 - bw0 - bw1);
        w0[i] = bw0 / 255;
        w1[i] = bw1 / 255;
        w2[i] = bw2 / 255;
        off += 8;
      }
      meshes.set(mName, { count: n, vi0, vi1, vi2, w0, w1, w2 });
    }

    const u8 = new Uint8Array(buf);
    const bodyOutlineScale = new Float32Array(mt.bodyOutlineScale.count);
    for (let i = 0; i < mt.bodyOutlineScale.count; i++) {
      bodyOutlineScale[i] = u8[mt.bodyOutlineScale.byteOffset + i] / 255;
    }
    const bodyFaceMask = new Float32Array(mt.bodyFaceMask.count);
    for (let i = 0; i < mt.bodyFaceMask.count; i++) {
      bodyFaceMask[i] = u8[mt.bodyFaceMask.byteOffset + i] / 255;
    }

    return {
      meshes,
      bodyOutlineScale,
      bodyFaceMask,
      jointVertexGroups: mt.jointVertexGroups ?? {},
    };
  } catch {
    return null;
  }
}

/**
 * Accumulates weighted sparse MPFB2 morph deltas directly into a flat Float32Array (19158 * 3).
 * Runs in < 0.8 ms for dozens of active morphs with zero allocations!
 * Pass `clearFirst = false` to ADD into the buffer instead of zeroing it
 * first — the P5 expression layer accumulates on top of the sculpt layer
 * through the exact same path.
 */
export function accumulateMpfbMorphs(
  pack: LoadedMpfbMorphPack,
  weights: Record<string, number>,
  outBaseDelta: Float32Array,
  clearFirst = true
): void {
  if (clearFirst) outBaseDelta.fill(0);
  const view = pack.view;
  const scale = pack.scale;
  const maxVerts = (outBaseDelta.length / 3) | 0;

  for (const [name, rawW] of Object.entries(weights)) {
    if (Math.abs(rawW) < 1e-4) continue;
    const entry = pack.index.morphs[name];
    if (!entry) continue;
    const w = rawW * scale;
    let off = entry.byteOffset;
    const count = entry.count;
    for (let i = 0; i < count; i++) {
      const vi = view.getUint16(off, true);
      if (vi < maxVerts) {
        const i3 = vi * 3;
        outBaseDelta[i3] += view.getInt16(off + 2, true) * w;
        outBaseDelta[i3 + 1] += view.getInt16(off + 4, true) * w;
        outBaseDelta[i3 + 2] += view.getInt16(off + 6, true) * w;
      }
      off += 8;
    }
  }
}
