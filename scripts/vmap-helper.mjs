import fs from 'node:fs';
import path from 'node:path';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0, e1, x) => {
  if (Math.abs(e1 - e0) < 1e-7) return x >= e1 ? 1 : 0;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Writes compact binary vertex-transfer map (*.vmap.bin) so runtime ParametricSculptEngine
 * can apply all 186 real artist-sculpted CC0 MPFB2 morph targets in lockstep across
 * Body, Eyes, Eyelashes, MouthInterior, TShirt, Shorts AND all 57 skeleton bones (< 2 ms).
 *
 * Also computes per-vertex `outlineScale` (eliminates black nose/mouth/eyelid outline artifacts)
 * and `faceMask` (enables face-specific softened sphere-normal cel shading).
 */
export function writePrototypeVmap({
  outDir,
  templateId,
  submeshes,
  lEyeCenterDm,
  rEyeCenterDm,
  noseTipDm,
  boneOrder,
  rigDef,
  getGroupVertexIndices,
}) {
  const vmapFileName = `${templateId}.vmap.bin`;
  const vmapPath = path.join(outDir, vmapFileName);
  const chunks = [];
  let byteOffset = 0;

  const meshMeta = {};
  const transferMeshNames = new Set(['Body', 'Eyes', 'Eyelashes', 'MouthInterior', 'TShirt', 'TankTop', 'Shorts']);

  let bodySubmesh = null;
  for (const sm of submeshes) {
    if (sm.name === 'Body') bodySubmesh = sm;
    if (!transferMeshNames.has(sm.name)) continue;
    const count = sm.vertices.length;
    const buf = Buffer.allocUnsafe(count * 8);
    for (let i = 0; i < count; i++) {
      const bw = sm.vertices[i].baseWeights || [[0, 1]];
      // Sort descending by weight, keep top 3
      const sorted = [...bw].sort((a, b) => b[1] - a[1]).slice(0, 3);
      const sumW = sorted.reduce((s, p) => s + p[1], 0) || 1;
      const vi0 = sorted[0] ? sorted[0][0] : 0;
      const vi1 = sorted[1] ? sorted[1][0] : vi0;
      const vi2 = sorted[2] ? sorted[2][0] : vi0;
      const w0 = Math.round(clamp((sorted[0] ? sorted[0][1] : 1) / sumW, 0, 1) * 255);
      const w1 = Math.round(clamp((sorted[1] ? sorted[1][1] : 0) / sumW, 0, 1) * 255);
      const off = i * 8;
      buf.writeUInt16LE(vi0, off);
      buf.writeUInt16LE(vi1, off + 2);
      buf.writeUInt16LE(vi2, off + 4);
      buf.writeUInt8(Math.min(255, w0), off + 6);
      buf.writeUInt8(Math.min(255 - Math.min(255, w0), w1), off + 7);
    }
    meshMeta[sm.name] = { byteOffset, count };
    chunks.push(buf);
    byteOffset += buf.length;
  }

  // Compute Body per-vertex outlineScale (0..255) & faceMask (0..255)
  const eyeY = (lEyeCenterDm[1] + rEyeCenterDm[1]) * 0.5;
  const eyeZ = (lEyeCenterDm[2] + rEyeCenterDm[2]) * 0.5;
  const mouthY = noseTipDm[1] - 0.34;
  const mouthZ = noseTipDm[2] - 0.17;
  const headCenterY = eyeY + 0.05;
  const headCenterZ = eyeZ - 0.65;

  const bodyCount = bodySubmesh ? bodySubmesh.vertices.length : 0;
  const outlineBuf = Buffer.allocUnsafe(bodyCount);
  const faceMaskBuf = Buffer.allocUnsafe(bodyCount);

  for (let i = 0; i < bodyCount; i++) {
    const [x, y, z] = bodySubmesh.vertices[i].posDm;
    const ax = Math.abs(x);

    // 1. Suppress outline thickness cleanly inside nostrils, mouth slit, inner eye sockets, and inner ear folds
    let oScale = 1.0;

    // Nostrils & nasal wings (prevents ugly black fragments on nose!)
    const dNoseWing = Math.hypot((ax - 0.14) * 1.1, (y - (noseTipDm[1] - 0.05)) * 1.35, (z - (noseTipDm[2] - 0.14)) * 0.9);
    const noseSuppress = 1 - smoothstep(0.14, 0.28, dNoseWing);
    // Entire nasal base / septum crease
    const dNoseBase = Math.hypot(ax * 1.1, (y - (noseTipDm[1] - 0.08)) * 1.5, (z - (noseTipDm[2] - 0.12)) * 0.9);
    const noseBaseSuppress = 1 - smoothstep(0.16, 0.30, dNoseBase);

    // Mouth slit & lip corners (prevents black corner dots!)
    const dMouth = Math.hypot(ax * 0.72, (y - mouthY) * 1.85, (z - mouthZ) * 0.85);
    const mouthSuppress = 1 - smoothstep(0.20, 0.34, dMouth);

    // Eye sockets & upper/lower eyelid folds
    const dEyeL = Math.hypot(x - lEyeCenterDm[0], (y - lEyeCenterDm[1]) * 1.35, (z - lEyeCenterDm[2]) * 0.85);
    const dEyeR = Math.hypot(x - rEyeCenterDm[0], (y - rEyeCenterDm[1]) * 1.35, (z - rEyeCenterDm[2]) * 0.85);
    const eyeSuppress = 1 - smoothstep(0.18, 0.32, Math.min(dEyeL, dEyeR));

    // Inner ear creases (keep outer ear rim clean, soften inner concha)
    const inEar = smoothstep(0.62, 0.74, ax) * (1 - smoothstep(0.22, 0.42, Math.abs(y - (eyeY - 0.12)))) * (1 - smoothstep(0.22, 0.45, Math.abs(z - (headCenterZ + 0.12))));

    const maxFaceSuppress = Math.max(noseSuppress, noseBaseSuppress, mouthSuppress, eyeSuppress);
    oScale *= 1.0 - maxFaceSuppress * 0.98;
    oScale *= 1.0 - inEar * 0.65;

    // Also taper outline slightly thinner on delicate front facial features vs bold outer body/jawline
    const frontFaceFine = smoothstep(eyeZ - 0.35, eyeZ + 0.05, z) * (1 - smoothstep(0.45, 0.72, ax)) * (1 - smoothstep(0.55, 0.88, Math.abs(y - (eyeY - 0.12))));
    oScale *= 1.0 - frontFaceFine * 0.45;

    outlineBuf[i] = Math.round(clamp(oScale, 0, 1) * 255);

    // 2. Smooth Face Mask for Phase 3.8 Face-Specific Sphere-Normal Softening
    const fMask =
      smoothstep(eyeZ - 0.55, eyeZ - 0.08, z) *
      (1 - smoothstep(0.48, 0.78, ax)) *
      smoothstep(mouthY - 0.62, mouthY - 0.22, y) *
      (1 - smoothstep(eyeY + 0.55, eyeY + 0.95, y));
    faceMaskBuf[i] = Math.round(clamp(fMask, 0, 1) * 255);
  }

  const outlineOffset = byteOffset;
  chunks.push(outlineBuf);
  byteOffset += outlineBuf.length;

  const faceMaskOffset = byteOffset;
  chunks.push(faceMaskBuf);
  byteOffset += faceMaskBuf.length;

  const fullBuf = Buffer.concat(chunks);
  fs.writeFileSync(vmapPath, fullBuf);

  // Record exact MPFB2 joint vertex groups so all 57 skeleton joints refit sub-millimeter after any morph!
  const jointVertexGroups = {};
  for (const bName of boneOrder) {
    const def = rigDef[bName];
    if (def?.head?.strategy === 'CUBE' && def.head.cube_name) {
      const idxs = getGroupVertexIndices(def.head.cube_name);
      if (idxs.length > 0) jointVertexGroups[bName] = idxs;
    }
  }

  return {
    vmapPath: `./assets/${vmapFileName}`,
    morphPackBinPath: './assets/jg-mpfb2-morphs.bin',
    morphPackIndexPath: './assets/jg-mpfb2-morphs.json',
    meshes: meshMeta,
    bodyOutlineScale: { byteOffset: outlineOffset, count: bodyCount },
    bodyFaceMask: { byteOffset: faceMaskOffset, count: bodyCount },
    jointVertexGroups,
  };
}
