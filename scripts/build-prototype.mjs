/**
 * Deterministic GLB 2.0 + Template Manifest Builder for J-Genesis Phase 0.
 *
 * Reads ONLY verified CC0 MakeHuman/MPFB2 core assets from assets/source/mpfb2/
 * (zero GPLv3 MPFB Python code) and produces:
 *   1. public/assets/jg-adult-demo.glb            (GLB 2.0 with 53-bone skin + 10 morph targets)
 *   2. public/assets/jg-adult-demo.template.json  (bindings, weight curves, joint offsets, landmarks)
 *
 * Garments (TShirt, Shorts) and Hair are generated via smooth SDF triangle clipping of the
 * CC0 base.obj topology with exact interpolated skinning weights and morph target deltas so
 * seams/collars/hems are razor-smooth and never clip at morph/pose extremes.
 *
 * Units: meters (1.0 = 1 m, scaled x0.1 from MakeHuman decimeters, shifted so feet rest at Y = 0).
 * Axes : Right-handed Y-up (+Y up, +Z front, +X character anatomical left).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const SRC_ROOT = path.join(WORKSPACE, 'assets', 'source', 'mpfb2');
const OUT_DIR = path.join(WORKSPACE, 'public', 'assets');
const OUT_GLB = path.join(OUT_DIR, 'jg-adult-demo.glb');
const OUT_MANIFEST = path.join(OUT_DIR, 'jg-adult-demo.template.json');

const TEMPLATE_ID = 'jg-adult-demo';
const TEMPLATE_VERSION = '0.2.0';
const SOURCE_COMMIT = '33c2ef9af463d4e3c245026dfb5e27902584102c';
const DM_TO_M = 0.1;

const TARGET_SPECS = [
  { name: 'measure-shoulder-dist-decr', relPath: 'targets/torso/measure-shoulder-dist-decr.target.gz' },
  { name: 'measure-shoulder-dist-incr', relPath: 'targets/torso/measure-shoulder-dist-incr.target.gz' },
  { name: 'measure-upperarm-circ-decr', relPath: 'targets/arms/measure-upperarm-circ-decr.target.gz' },
  { name: 'measure-upperarm-circ-incr', relPath: 'targets/arms/measure-upperarm-circ-incr.target.gz' },
  { name: 'l-eye-trans-in', relPath: 'targets/eyes/l-eye-trans-in.target.gz' },
  { name: 'r-eye-trans-in', relPath: 'targets/eyes/r-eye-trans-in.target.gz' },
  { name: 'l-eye-trans-out', relPath: 'targets/eyes/l-eye-trans-out.target.gz' },
  { name: 'r-eye-trans-out', relPath: 'targets/eyes/r-eye-trans-out.target.gz' },
  { name: 'nose-scale-depth-decr', relPath: 'targets/nose/nose-scale-depth-decr.target.gz' },
  { name: 'nose-scale-depth-incr', relPath: 'targets/nose/nose-scale-depth-incr.target.gz' },
];

// ---------- Math helpers ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------- Minimal deterministic PNG encoder (RGBA 8-bit) ----------
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function generateEyeTexturePng(size = 256) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const dx = (u - 0.5) * 2.0;
      const dy = (v - 0.5) * 2.0;
      const r = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      let col = [0.95, 0.94, 0.93];
      const topShadow = smoothstep(-0.25, -0.75, dy) * 0.14;
      col = col.map((c) => c * (1 - topShadow));

      const scleraEdge = smoothstep(0.55, 0.98, r);
      col = lerp3(col, [0.80, 0.78, 0.77], scleraEdge * 0.65);

      const irisOuter = 0.43;
      const limbalStart = 0.36;
      const pupilRadius = 0.175;

      if (r < irisOuter + 0.03) {
        const fibers =
          0.5 +
          0.25 * Math.sin(angle * 22.0) +
          0.15 * Math.cos(angle * 37.0 + r * 14.0) +
          0.1 * Math.sin(angle * 53.0 - r * 8.0);
        const innerIris = [0.27, 0.43, 0.58];
        const outerIris = [0.16, 0.28, 0.42];
        const radialT = clamp((r - pupilRadius) / (irisOuter - pupilRadius), 0, 1);
        let irisCol = lerp3(innerIris, outerIris, radialT);
        irisCol = irisCol.map((c) => clamp(c * (0.85 + 0.30 * fibers), 0, 1));
        if (dy > 0.04) {
          const bounce = smoothstep(0.04, 0.30, dy) * (1 - radialT * 0.5) * 0.22;
          irisCol = lerp3(irisCol, [0.58, 0.76, 0.88], bounce);
        }
        const limbal = smoothstep(limbalStart, irisOuter, r);
        irisCol = lerp3(irisCol, [0.08, 0.11, 0.16], limbal * 0.85);
        const irisMask = 1.0 - smoothstep(irisOuter - 0.018, irisOuter + 0.018, r);
        col = lerp3(col, irisCol, irisMask);
      }

      if (r < pupilRadius + 0.025) {
        const pupilMask = 1.0 - smoothstep(pupilRadius - 0.015, pupilRadius + 0.015, r);
        col = lerp3(col, [0.04, 0.045, 0.06], pupilMask);
      }

      const hlDist = Math.hypot(dx + 0.12, dy + 0.14);
      if (hlDist < 0.062) {
        const hl = 1.0 - smoothstep(0.028, 0.062, hlDist);
        col = lerp3(col, [0.98, 0.99, 1.0], hl * 0.8);
      }

      const off = (y * size + x) * 4;
      rgba[off] = Math.round(clamp(col[0], 0, 1) * 255);
      rgba[off + 1] = Math.round(clamp(col[1], 0, 1) * 255);
      rgba[off + 2] = Math.round(clamp(col[2], 0, 1) * 255);
      rgba[off + 3] = 255;
    }
  }
  return encodePngRgba(size, size, rgba);
}

// ---------- Parse MakeHuman base.obj ----------
function parseBaseObj(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  const verts = [];
  const uvs = [];
  const groups = new Map();
  let curGroup = 'default';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      verts.push([parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
    } else if (line.startsWith('vt ')) {
      const p = line.split(/\s+/);
      uvs.push([parseFloat(p[1]), 1.0 - parseFloat(p[2])]);
    } else if (line.startsWith('g ')) {
      curGroup = line.slice(2).trim();
      if (!groups.has(curGroup)) groups.set(curGroup, []);
    } else if (line.startsWith('f ')) {
      if (!groups.has(curGroup)) groups.set(curGroup, []);
      const tokens = line.slice(2).trim().split(/\s+/);
      const face = tokens.map((tok) => {
        const parts = tok.split('/');
        return {
          v: parseInt(parts[0], 10) - 1,
          vt: parts[1] ? parseInt(parts[1], 10) - 1 : -1,
        };
      });
      groups.get(curGroup).push(face);
    }
  }
  return { verts, uvs, groups };
}

function parseTargetGz(filePath) {
  const text = zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf8');
  const map = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const p = line.split(/\s+/);
    if (p.length >= 4) {
      map.set(parseInt(p[0], 10), [parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])]);
    }
  }
  return map;
}

function computeVertexNormals(verts, faces) {
  const acc = Array.from({ length: verts.length }, () => [0, 0, 0]);
  for (const face of faces) {
    for (let i = 1; i + 1 < face.length; i++) {
      const ia = face[0].v;
      const ib = face[i].v;
      const ic = face[i + 1].v;
      const fn = cross(sub(verts[ib], verts[ia]), sub(verts[ic], verts[ia]));
      acc[ia][0] += fn[0];
      acc[ia][1] += fn[1];
      acc[ia][2] += fn[2];
      acc[ib][0] += fn[0];
      acc[ib][1] += fn[1];
      acc[ib][2] += fn[2];
      acc[ic][0] += fn[0];
      acc[ic][1] += fn[1];
      acc[ic][2] += fn[2];
    }
  }
  return acc.map((n) => norm(n));
}

// ---------- Smooth SDF polygon clipping for razor-clean garments & hair ----------
function blendBaseWeights(wA, wB, t) {
  const map = new Map();
  for (const [bi, w] of wA) map.set(bi, (map.get(bi) || 0) + w * (1 - t));
  for (const [bi, w] of wB) map.set(bi, (map.get(bi) || 0) + w * t);
  const entries = [...map.entries()].filter(([, w]) => w > 1e-6);
  const sum = entries.reduce((s, [, w]) => s + w, 0) || 1;
  return entries.map(([bi, w]) => [bi, w / sum]);
}

function clipPolygonBySdf(poly, sdf) {
  if (poly.length < 3) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const nxt = poly[(i + 1) % poly.length];
    const dCur = sdf(cur.posDm);
    const dNxt = sdf(nxt.posDm);
    const curIn = dCur >= 0;
    const nxtIn = dNxt >= 0;

    if (curIn) out.push(cur);
    if (curIn !== nxtIn) {
      const denom = dCur - dNxt;
      const t = Math.abs(denom) > 1e-9 ? clamp(dCur / denom, 0, 1) : 0.5;
      out.push({
        posDm: lerp3(cur.posDm, nxt.posDm, t),
        normal: norm(lerp3(cur.normal, nxt.normal, t)),
        baseWeights: blendBaseWeights(cur.baseWeights, nxt.baseWeights, t),
        isBoundary: true,
      });
    }
  }
  return out;
}

/**
 * Generates a smooth, thick shell mesh by clipping body triangles against exact
 * mathematical boundary curves (SDFs >= 0), offsetting outward along body normals,
 * and closing every clipped boundary edge with a clean thickness rim wall.
 */
function buildClippedShellMesh({
  name,
  materialIndex,
  baseVerts,
  baseNormals,
  bodyFaces,
  coarseFilter,
  clipSdfs,
  offsetFn,
  addRim = true,
  rimInset = 0.008,
  forceBoneIdx = -1,
}) {
  // Spatial weld map so shared clipped vertices stay welded for smooth normals & exact boundary detection
  const weldMap = new Map();
  const baseShellVerts = []; // { posDm, normal, baseWeights }

  function weldVertex(v) {
    const key = `${Math.round(v.posDm[0] * 10000)}_${Math.round(v.posDm[1] * 10000)}_${Math.round(v.posDm[2] * 10000)}`;
    if (weldMap.has(key)) return weldMap.get(key);
    const idx = baseShellVerts.length;
    baseShellVerts.push({
      posDm: v.posDm,
      normal: v.normal,
      baseWeights: v.baseWeights,
    });
    weldMap.set(key, idx);
    return idx;
  }

  const clippedTris = [];
  for (const f of bodyFaces) {
    if (coarseFilter && !coarseFilter(f)) continue;
    // Triangulate quad first
    for (let i = 1; i + 1 < f.length; i++) {
      let poly = [f[0].v, f[i].v, f[i + 1].v].map((vi) => ({
        posDm: baseVerts[vi],
        normal: baseNormals[vi],
        baseWeights: [[vi, 1.0]],
      }));
      for (const sdf of clipSdfs) {
        poly = clipPolygonBySdf(poly, sdf);
        if (poly.length < 3) break;
      }
      if (poly.length < 3) continue;
      const vIds = poly.map((v) => weldVertex(v));
      for (let k = 1; k + 1 < vIds.length; k++) {
        const a = vIds[0];
        const b = vIds[k];
        const c = vIds[k + 1];
        if (a !== b && b !== c && a !== c) {
          clippedTris.push([a, b, c]);
        }
      }
    }
  }

  // Detect open boundary edges
  const dirEdges = new Set();
  const allEdges = [];
  for (const [a, b, c] of clippedTris) {
    dirEdges.add(`${a}_${b}`);
    dirEdges.add(`${b}_${c}`);
    dirEdges.add(`${c}_${a}`);
    allEdges.push([a, b], [b, c], [c, a]);
  }
  const boundaryEdges = allEdges.filter(([a, b]) => !dirEdges.has(`${b}_${a}`));

  // Build outer surface vertices + inner rim vertices
  const outVerts = [];
  const outerIdxMap = new Map();
  const innerIdxMap = new Map();

  function getOuter(si) {
    if (outerIdxMap.has(si)) return outerIdxMap.get(si);
    const sv = baseShellVerts[si];
    const off = offsetFn(sv.posDm, sv.normal);
    const idx = outVerts.length;
    outVerts.push({
      baseWeights: sv.baseWeights,
      posDm: add(sv.posDm, scale(sv.normal, off)),
      normal: sv.normal,
      uv: [0.5, 0.5],
      forceBoneIdx,
    });
    outerIdxMap.set(si, idx);
    return idx;
  }

  function getInner(si) {
    if (innerIdxMap.has(si)) return innerIdxMap.get(si);
    const sv = baseShellVerts[si];
    const idx = outVerts.length;
    outVerts.push({
      baseWeights: sv.baseWeights,
      posDm: add(sv.posDm, scale(sv.normal, -rimInset)),
      normal: scale(sv.normal, -1),
      uv: [0.5, 0.5],
      forceBoneIdx,
    });
    innerIdxMap.set(si, idx);
    return idx;
  }

  const indices = [];
  for (const [a, b, c] of clippedTris) {
    indices.push(getOuter(a), getOuter(b), getOuter(c));
  }

  if (addRim) {
    for (const [a, b] of boundaryEdges) {
      const oa = getOuter(a);
      const ob = getOuter(b);
      const ia = getInner(a);
      const ib = getInner(b);
      indices.push(oa, ia, ib);
      indices.push(oa, ib, ob);
    }
  }

  // Smooth vertex normals on the outer shell
  const acc = Array.from({ length: outVerts.length }, () => [0, 0, 0]);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i];
    const ib = indices[i + 1];
    const ic = indices[i + 2];
    const fn = cross(
      sub(outVerts[ib].posDm, outVerts[ia].posDm),
      sub(outVerts[ic].posDm, outVerts[ia].posDm)
    );
    acc[ia][0] += fn[0];
    acc[ia][1] += fn[1];
    acc[ia][2] += fn[2];
    acc[ib][0] += fn[0];
    acc[ib][1] += fn[1];
    acc[ib][2] += fn[2];
    acc[ic][0] += fn[0];
    acc[ic][1] += fn[1];
    acc[ic][2] += fn[2];
  }
  for (let i = 0; i < outVerts.length; i++) {
    outVerts[i].normal = norm(acc[i]);
  }

  return { name, materialIndex, vertices: outVerts, indices };
}

// ---------- Main build ----------
function main() {
  console.log('[build-prototype] Reading CC0 MPFB2 core assets from', SRC_ROOT);
  const { verts, uvs, groups } = parseBaseObj(path.join(SRC_ROOT, '3dobjs', 'base.obj'));
  const vertexGroups = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'mesh_metadata', 'basemesh_vertex_groups.json'), 'utf8')
  );
  const rigDef = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'rigs', 'standard', 'rig.game_engine.json'), 'utf8')
  );
  const weightsDef = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'rigs', 'standard', 'weights.game_engine.json'), 'utf8')
  );

  const targets = TARGET_SPECS.map((spec) => ({
    ...spec,
    deltas: parseTargetGz(path.join(SRC_ROOT, spec.relPath)),
  }));

  function getGroupVertexIndices(name) {
    const out = [];
    for (const [a, b] of vertexGroups[name] || []) {
      for (let i = a; i <= b; i++) out.push(i);
    }
    return out;
  }

  function meanPosDm(indices) {
    let sx = 0,
      sy = 0,
      sz = 0;
    for (const i of indices) {
      sx += verts[i][0];
      sy += verts[i][1];
      sz += verts[i][2];
    }
    const n = indices.length || 1;
    return [sx / n, sy / n, sz / n];
  }

  const bodyFaces = groups.get('body') || [];
  const bodyVertIndices = new Set();
  for (const f of bodyFaces) for (const c of f) bodyVertIndices.add(c.v);

  let minBodyYDm = Infinity;
  let maxBodyYDm = -Infinity;
  for (const vi of bodyVertIndices) {
    if (verts[vi][1] < minBodyYDm) minBodyYDm = verts[vi][1];
    if (verts[vi][1] > maxBodyYDm) maxBodyYDm = verts[vi][1];
  }
  const toMeters = (pDm) => [pDm[0] * DM_TO_M, (pDm[1] - minBodyYDm) * DM_TO_M, pDm[2] * DM_TO_M];

  // ---------- Skeleton topological sort & positions ----------
  const boneNamesRaw = Object.keys(rigDef);
  const boneOrder = [];
  const visited = new Set();
  function visitBone(bname) {
    if (visited.has(bname)) return;
    const parent = rigDef[bname].parent;
    if (parent && rigDef[parent]) visitBone(parent);
    visited.add(bname);
    boneOrder.push(bname);
  }
  for (const bname of boneNamesRaw) visitBone(bname);
  const boneIndexByName = new Map(boneOrder.map((n, i) => [n, i]));

  function boneJointIndices(spec) {
    if (spec.strategy === 'CUBE' && spec.cube_name && vertexGroups[spec.cube_name]) {
      return getGroupVertexIndices(spec.cube_name);
    }
    if (spec.strategy === 'MEAN' && Array.isArray(spec.vertex_indices)) {
      return spec.vertex_indices;
    }
    if (spec.strategy === 'VERTEX' && typeof spec.vertex_index === 'number') {
      return [spec.vertex_index];
    }
    return [];
  }

  const boneWorldM = new Map();
  const boneHeadIndices = new Map();
  for (const bname of boneOrder) {
    const headIdx = boneJointIndices(rigDef[bname].head);
    boneHeadIndices.set(bname, headIdx);
    const posDm = headIdx.length > 0 ? meanPosDm(headIdx) : [0, minBodyYDm, 0];
    boneWorldM.set(bname, toMeters(posDm));
  }

  // Exact per-morph-target bone LOCAL position offsets (in meters)
  const morphJointLocalOffsets = {};
  for (const t of targets) {
    const worldDeltaByBone = new Map();
    for (const bname of boneOrder) {
      const idxs = boneHeadIndices.get(bname);
      let dx = 0,
        dy = 0,
        dz = 0;
      for (const vi of idxs) {
        const d = t.deltas.get(vi);
        if (d) {
          dx += d[0];
          dy += d[1];
          dz += d[2];
        }
      }
      const n = idxs.length || 1;
      worldDeltaByBone.set(bname, [(dx / n) * DM_TO_M, (dy / n) * DM_TO_M, (dz / n) * DM_TO_M]);
    }
    const entries = {};
    for (const bname of boneOrder) {
      const wd = worldDeltaByBone.get(bname);
      const parent = rigDef[bname].parent;
      const pwd = parent && worldDeltaByBone.has(parent) ? worldDeltaByBone.get(parent) : [0, 0, 0];
      const ld = sub(wd, pwd);
      if (len(ld) > 1e-6) entries[bname] = ld.map((v) => +v.toFixed(6));
    }
    if (Object.keys(entries).length > 0) morphJointLocalOffsets[t.name] = entries;
  }

  // ---------- Per-vertex skinning weights (supports both direct and interpolated clipped vertices) ----------
  const rawWeightsByVert = Array.from({ length: verts.length }, () => []);
  for (const [bname, pairs] of Object.entries(weightsDef.weights)) {
    const bIdx = boneIndexByName.get(bname);
    if (bIdx == null) continue;
    for (const [vi, wt] of pairs) {
      if (wt > 1e-6 && vi < verts.length) {
        rawWeightsByVert[vi].push([bIdx, wt]);
      }
    }
  }
  const headBoneIdx = boneIndexByName.get('head');
  const rootBoneIdx = boneIndexByName.get('Root');

  function getSkin4FromBaseWeights(baseWeights, posDm, forceBoneIdx = -1) {
    if (forceBoneIdx >= 0) {
      return { joints: [forceBoneIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
    }
    const boneAcc = new Map();
    for (const [bi, bw] of baseWeights) {
      const list = rawWeightsByVert[bi];
      if (!list || list.length === 0) {
        const fb = posDm[1] > 6.0 ? headBoneIdx : rootBoneIdx;
        boneAcc.set(fb, (boneAcc.get(fb) || 0) + bw);
      } else {
        for (const [bIdx, wt] of list) {
          boneAcc.set(bIdx, (boneAcc.get(bIdx) || 0) + wt * bw);
        }
      }
    }
    const sorted = [...boneAcc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const [, wt] of sorted) sum += wt;
    const joints = [0, 0, 0, 0];
    const weights = [0, 0, 0, 0];
    for (let i = 0; i < sorted.length; i++) {
      joints[i] = sorted[i][0];
      weights[i] = sum > 0 ? sorted[i][1] / sum : i === 0 ? 1 : 0;
    }
    return { joints, weights };
  }

  function evalMorphDeltaM(baseWeights, targetDeltaMap) {
    let dx = 0,
      dy = 0,
      dz = 0;
    for (const [bi, bw] of baseWeights) {
      const d = targetDeltaMap.get(bi);
      if (d) {
        dx += d[0] * bw;
        dy += d[1] * bw;
        dz += d[2] * bw;
      }
    }
    return [dx * DM_TO_M, dy * DM_TO_M, dz * DM_TO_M];
  }

  // ---------- Smooth body normals ----------
  const bodyNormals = computeVertexNormals(verts, bodyFaces);
  const lEyeCenterDm = meanPosDm(getGroupVertexIndices('joint-l-eye'));
  const rEyeCenterDm = meanPosDm(getGroupVertexIndices('joint-r-eye'));

  function computeBodyVertexColor(pDm) {
    const [x, y, z] = pDm;
    let col = [0.89, 0.72, 0.61];
    const ax = Math.abs(x);

    // Clean stylized eyebrows
    if (z > 1.24 && y > 7.42 && y < 7.64 && ax > 0.13 && ax < 0.56) {
      const archCenterY = 7.52 + 0.052 * Math.sin(((ax - 0.13) / 0.43) * Math.PI * 0.85);
      const halfThick = 0.036 * (1 - 0.35 * smoothstep(0.36, 0.56, ax));
      const dy = Math.abs(y - archCenterY);
      const browMask =
        (1 - smoothstep(halfThick * 0.45, halfThick, dy)) *
        smoothstep(0.12, 0.16, ax) *
        (1 - smoothstep(0.49, 0.56, ax)) *
        smoothstep(1.24, 1.32, z);
      col = lerp3(col, [0.20, 0.17, 0.16], browMask * 0.92);
    }

    // Subtle natural lip tone
    if (z > 1.32 && y > 6.57 && y < 6.75 && ax < 0.27) {
      const lipCenterY = 6.665 - 0.015 * Math.pow(ax / 0.27, 2);
      const lipHalfH = 0.052 * (1 - 0.55 * Math.pow(ax / 0.27, 2));
      const lipMask =
        (1 - smoothstep(lipHalfH * 0.42, lipHalfH, Math.abs(y - lipCenterY))) *
        (1 - smoothstep(0.19, 0.27, ax)) *
        smoothstep(1.32, 1.40, z);
      col = lerp3(col, [0.76, 0.51, 0.47], lipMask * 0.68);
    }

    return col;
  }

  // ---------- 1. Body submesh ----------
  const bodyVertMap = new Map();
  const bodyVertices = [];
  const bodyIndices = [];
  for (const f of bodyFaces) {
    const vs = f.map((corner) => {
      if (bodyVertMap.has(corner.v)) return bodyVertMap.get(corner.v);
      const idx = bodyVertices.length;
      const uv = corner.vt >= 0 && uvs[corner.vt] ? uvs[corner.vt] : [0.5, 0.5];
      bodyVertices.push({
        baseWeights: [[corner.v, 1.0]],
        posDm: verts[corner.v],
        normal: bodyNormals[corner.v],
        uv,
        color: computeBodyVertexColor(verts[corner.v]),
        forceBoneIdx: -1,
      });
      bodyVertMap.set(corner.v, idx);
      return idx;
    });
    for (let i = 1; i + 1 < vs.length; i++) {
      bodyIndices.push(vs[0], vs[i], vs[i + 1]);
    }
  }

  // ---------- 2. Eyes submesh ----------
  const eyeVertices = [];
  const eyeIndices = [];
  const lEyeMeshIndices = [];
  const rEyeMeshIndices = [];

  function appendEyeGroup(groupName, centerDm, bucket) {
    const gFaces = groups.get(groupName) || [];
    const localMap = new Map();
    const radius = 0.1496;
    for (const f of gFaces) {
      const vs = f.map((corner) => {
        if (localMap.has(corner.v)) return localMap.get(corner.v);
        const idx = eyeVertices.length;
        const p = verts[corner.v];
        const rel = sub(p, centerDm);
        const n = norm(rel);
        let u = 0.05;
        let v = 0.5;
        if (rel[2] > 0) {
          u = clamp(0.5 + rel[0] / (2.0 * radius), 0.02, 0.98);
          v = clamp(0.5 - rel[1] / (2.0 * radius), 0.02, 0.98);
        }
        eyeVertices.push({
          baseWeights: [[corner.v, 1.0]],
          posDm: p,
          normal: n,
          uv: [u, v],
          forceBoneIdx: headBoneIdx,
        });
        localMap.set(corner.v, idx);
        bucket.push(idx);
        return idx;
      });
      for (let i = 1; i + 1 < vs.length; i++) {
        eyeIndices.push(vs[0], vs[i], vs[i + 1]);
      }
    }
  }
  appendEyeGroup('helper-l-eye', lEyeCenterDm, lEyeMeshIndices);
  appendEyeGroup('helper-r-eye', rEyeCenterDm, rEyeMeshIndices);

  // ---------- 3. Upper Eyelashes (helper-l/r-eyelashes-2) & MouthInterior ----------
  function buildRawHelperMesh(name, materialIndex, groupNames, forceBoneIdx) {
    const vMap = new Map();
    const outV = [];
    const outI = [];
    for (const gName of groupNames) {
      const gFaces = groups.get(gName) || [];
      const normals = computeVertexNormals(verts, gFaces);
      for (const f of gFaces) {
        const vs = f.map((c) => {
          if (vMap.has(c.v)) return vMap.get(c.v);
          const idx = outV.length;
          outV.push({
            baseWeights: [[c.v, 1.0]],
            posDm: verts[c.v],
            normal: normals[c.v],
            uv: [0.5, 0.5],
            forceBoneIdx,
          });
          vMap.set(c.v, idx);
          return idx;
        });
        for (let i = 1; i + 1 < vs.length; i++) {
          outI.push(vs[0], vs[i], vs[i + 1]);
        }
      }
    }
    return { name, materialIndex, vertices: outV, indices: outI };
  }

  // Use eyelashes-2 (upper lash line) so eyes look natural without thick under-eye bars
  const eyelashesMesh = buildRawHelperMesh(
    'Eyelashes',
    2,
    ['helper-l-eyelashes-2', 'helper-r-eyelashes-2'],
    headBoneIdx
  );
  const mouthMesh = buildRawHelperMesh(
    'MouthInterior',
    3,
    ['helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue'],
    headBoneIdx
  );

  // ---------- 4. Razor-Smooth Fitted Short-Sleeve T-Shirt (SDF-clipped CC0 body topology) ----------
  const pLSh = meanPosDm(getGroupVertexIndices('joint-l-shoulder'));
  const pLEl = meanPosDm(getGroupVertexIndices('joint-l-elbow'));
  const pRSh = meanPosDm(getGroupVertexIndices('joint-r-shoulder'));
  const pREl = meanPosDm(getGroupVertexIndices('joint-r-elbow'));
  const vLArm = sub(pLEl, pLSh);
  const vRArm = sub(pREl, pRSh);
  const armLenSqL = dot(vLArm, vLArm);
  const armLenSqR = dot(vRArm, vRArm);
  const vLArmUnit = norm(vLArm);
  const vRArmUnit = norm(vRArm);
  const armLen = Math.sqrt(armLenSqR);

  // Left/right sleeve cutoff planes at t = 0.28 along shoulder->elbow (leaves mid-upper-arm bare!)
  const sleeveCutDist = armLen * 0.28;
  const pLNeck = [0, 5.75, 0.20]; // Crewneck center above collarbone

  const tshirtMesh = buildClippedShellMesh({
    name: 'TShirt',
    materialIndex: 4,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: (f) => {
      // Only consider faces near torso / upper arms (excludes forearms/hands/legs/head)
      let minY = Infinity,
        maxY = -Infinity,
        minAbsX = Infinity;
      for (const c of f) {
        const p = verts[c.v];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
        if (Math.abs(p[0]) < minAbsX) minAbsX = Math.abs(p[0]);
      }
      return maxY >= 0.9 && minY <= 6.1 && minAbsX <= 2.9;
    },
    clipSdfs: [
      // Level bottom hem at y = 1.08 dm (overlaps shorts waistband cleanly, zero gap in side view!)
      (p) => p[1] - 1.08,
      // Smooth circular crewneck collar cutout around neck base (front dips slightly lower than back)
      (p) => {
        const dx = p[0] - pLNeck[0];
        const dy = (p[1] - (p[2] > 0.1 ? 5.78 : 6.08)) * 0.95;
        const dz = (p[2] - 0.16) * 0.85;
        // Outside neck cylinder/sphere of radius ~0.82 dm when above collar shoulder line
        return Math.hypot(dx, dy, dz) - 0.84;
      },
      // Exclude neck/head above y = 5.72
      (p) => 5.72 - p[1],
      // Smooth left short-sleeve cuff plane perpendicular to left upper arm (arms |x|>1.75 only, excludes torso & elbows!)
      (p) => (p[0] > 1.75 ? sleeveCutDist - dot(sub(p, pLSh), vLArmUnit) : 1.0),
      // Smooth right short-sleeve cuff plane perpendicular to right upper arm (arms |x|>1.75 only, excludes torso & elbows!)
      (p) => (p[0] < -1.75 ? sleeveCutDist - dot(sub(p, pRSh), vRArmUnit) : 1.0),
    ],
    offsetFn: (p) => {
      const hemBoost = (1 - smoothstep(1.08, 1.65, p[1])) * 0.015;
      const cuffBoost = smoothstep(1.75, 2.35, Math.abs(p[0])) * 0.014;
      return 0.062 + hemBoost + cuffBoost;
    },
    addRim: true,
    rimInset: 0.008,
  });

  // ---------- 5. Razor-Smooth Athletic Shorts (SDF-clipped CC0 body topology) ----------
  const shortsMesh = buildClippedShellMesh({
    name: 'Shorts',
    materialIndex: 5,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: (f) => {
      let minY = Infinity,
        maxY = -Infinity,
        maxAbsX = 0;
      for (const c of f) {
        const p = verts[c.v];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
        if (Math.abs(p[0]) > maxAbsX) maxAbsX = Math.abs(p[0]);
      }
      return maxY >= -2.1 && minY <= 1.7 && maxAbsX < 2.45;
    },
    clipSdfs: [
      // Level waistband cleanly tucked under TShirt hem (y <= 1.42)
      (p) => 1.42 - p[1],
      // Level mid-thigh leg cuff (y >= -1.80, well above knees at -3.7)
      (p) => p[1] - -1.80,
      // Exclude hands/arms completely
      (p) => 2.20 - Math.abs(p[0]),
    ],
    offsetFn: (p) => {
      const thighBoost = (1 - smoothstep(-1.80, -0.45, p[1])) * 0.022;
      const waistTuck = smoothstep(1.05, 1.42, p[1]) * 0.018;
      return 0.058 + thighBoost - waistTuck;
    },
    addRim: true,
    rimInset: 0.008,
  });

  // ---------- 6. Sleek Close-Cropped Neutral Hair (SDF-clipped CC0 scalp topology) ----------
  const hairMesh = buildClippedShellMesh({
    name: 'Hair',
    materialIndex: 6,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: (f) => {
      let maxY = -Infinity;
      for (const c of f) if (verts[c.v][1] > maxY) maxY = verts[c.v][1];
      return maxY >= 6.45;
    },
    clipSdfs: [
      // Smooth curved hairline: forehead arch in front, cleanly above ears on sides, tapering to nape in back
      (p) => {
        const [x, y, z] = p;
        const ax = Math.abs(x);
        const frontT = smoothstep(-0.35, 0.85, z);
        const foreheadArch = 7.72 + 0.08 * (1 - smoothstep(0.0, 0.65, ax));
        const napeHeight = 6.72;
        const earLift =
          smoothstep(0.50, 0.72, ax) *
          (1 - smoothstep(0.15, 0.55, Math.abs(z - 0.12))) *
          0.42;
        const cutoffY = lerp(napeHeight, foreheadArch, frontT) + earLift;
        return y - cutoffY;
      },
      // Exclude ear geometry explicitly
      (p) => {
        const ax = Math.abs(p[0]);
        if (p[1] > 7.62 || p[2] > 0.52) return 1.0;
        return 0.66 - ax;
      },
    ],
    offsetFn: (p) => {
      // Sleek close-cropped sculpted silhouette (4..10 mm) tapering cleanly into hairline
      const crown = smoothstep(7.35, 8.38, p[1]);
      const frontTaper = 1 - 0.5 * smoothstep(0.4, 1.1, p[2]);
      const napeTaper = smoothstep(6.72, 7.25, p[1]);
      return (0.028 + 0.072 * crown) * frontTaper * napeTaper + 0.018;
    },
    addRim: true,
    rimInset: 0.004,
    forceBoneIdx: headBoneIdx,
  });

  const submeshes = [
    { name: 'Body', materialIndex: 0, vertices: bodyVertices, indices: bodyIndices, hasColor: true },
    { name: 'Eyes', materialIndex: 1, vertices: eyeVertices, indices: eyeIndices, hasColor: false },
    eyelashesMesh,
    mouthMesh,
    tshirtMesh,
    shortsMesh,
    hairMesh,
  ];

  // ---------- Anatomical measurement landmarks ----------
  let lShBase = -1,
    maxShX = -Infinity;
  let rShBase = -1,
    minShX = Infinity;
  for (const vi of bodyVertIndices) {
    const [x, y, z] = verts[vi];
    if (y > 5.30 && y < 5.60 && Math.abs(z - 0.14) < 0.35) {
      if (x > maxShX) {
        maxShX = x;
        lShBase = vi;
      }
      if (x < minShX) {
        minShX = x;
        rShBase = vi;
      }
    }
  }

  let noseTipBase = -1,
    maxNoseZ = -Infinity;
  for (const vi of bodyVertIndices) {
    const [x, y, z] = verts[vi];
    if (Math.abs(x) < 0.03 && y > 6.80 && y < 7.25 && z > maxNoseZ) {
      maxNoseZ = z;
      noseTipBase = vi;
    }
  }

  const noseMovedSet = new Set([
    ...targets.find((t) => t.name === 'nose-scale-depth-incr').deltas.keys(),
    ...targets.find((t) => t.name === 'nose-scale-depth-decr').deltas.keys(),
  ]);
  const headRefBases = [];
  for (const vi of bodyVertIndices) {
    if (noseMovedSet.has(vi)) continue;
    const [x, y, z] = verts[vi];
    if (Math.abs(Math.abs(x) - 0.68) < 0.08 && Math.abs(y - 7.10) < 0.12 && Math.abs(z - 0.55) < 0.15) {
      headRefBases.push(vi);
    }
  }

  const upperArmRingBases = [];
  for (const vi of bodyVertIndices) {
    const p = verts[vi];
    if (p[0] > -1.7) continue;
    const rel = sub(p, pRSh);
    const tArm = dot(rel, vRArm) / armLenSqR;
    if (tArm >= 0.48 && tArm <= 0.56) {
      upperArmRingBases.push(vi);
    }
  }

  // ---------- Exact local flexion axes ----------
  const pRHand = meanPosDm(getGroupVertexIndices('joint-r-hand'));
  const vUpR = norm(sub(pREl, pRSh));
  const vFoR = norm(sub(pRHand, pREl));
  const rightElbowAxis = norm(cross(vUpR, vFoR));

  const pI2 = meanPosDm(getGroupVertexIndices('joint-r-finger-2-2'));
  const pI3 = meanPosDm(getGroupVertexIndices('joint-r-finger-2-3'));
  const pM2 = meanPosDm(getGroupVertexIndices('joint-r-finger-3-2'));
  const vIdxMid = norm(sub(pI3, pI2));
  const vAcross = norm(sub(pM2, pI2));
  const pipAxisRaw = sub(vAcross, scale(vIdxMid, dot(vAcross, vIdxMid)));
  const rightIndexPipAxis = scale(norm(pipAxisRaw), -1);

  // ---------- Pack GLB 2.0 ----------
  const binChunks = [];
  let byteLength = 0;
  const bufferViews = [];
  const accessors = [];

  function appendBuffer(buf, target) {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad > 0) {
      binChunks.push(Buffer.alloc(pad));
      byteLength += pad;
    }
    const byteOffset = byteLength;
    binChunks.push(buf);
    byteLength += buf.length;
    const bv = { buffer: 0, byteOffset, byteLength: buf.length };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  }

  function addFloatAccessor(arr, type, numComponents, computeMinMax = false, target = 34962) {
    const f32 = new Float32Array(arr);
    const bv = appendBuffer(Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength), target);
    const count = f32.length / numComponents;
    const acc = { bufferView: bv, componentType: 5126, count, type };
    if (computeMinMax) {
      const min = new Array(numComponents).fill(Infinity);
      const max = new Array(numComponents).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < numComponents; c++) {
          const val = f32[i * numComponents + c];
          if (val < min[c]) min[c] = val;
          if (val > max[c]) max[c] = val;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  }

  function addUint16Vec4Accessor(arr) {
    const u16 = new Uint16Array(arr);
    const bv = appendBuffer(Buffer.from(u16.buffer, u16.byteOffset, u16.byteLength), 34962);
    accessors.push({ bufferView: bv, componentType: 5123, count: u16.length / 4, type: 'VEC4' });
    return accessors.length - 1;
  }

  function addIndexAccessor(indices) {
    const u32 = new Uint32Array(indices);
    const bv = appendBuffer(Buffer.from(u32.buffer, u32.byteOffset, u32.byteLength), 34963);
    accessors.push({ bufferView: bv, componentType: 5125, count: u32.length, type: 'SCALAR' });
    return accessors.length - 1;
  }

  const eyePngBuf = generateEyeTexturePng(256);
  const eyeImageBv = appendBuffer(eyePngBuf, undefined);

  const gltfMeshes = [];
  const targetNames = targets.map((t) => t.name);

  for (const sm of submeshes) {
    const nVerts = sm.vertices.length;
    const posArr = new Float32Array(nVerts * 3);
    const normArr = new Float32Array(nVerts * 3);
    const uvArr = new Float32Array(nVerts * 2);
    const jointArr = new Uint16Array(nVerts * 4);
    const weightArr = new Float32Array(nVerts * 4);
    const colArr = sm.hasColor ? new Float32Array(nVerts * 3) : null;

    for (let i = 0; i < nVerts; i++) {
      const v = sm.vertices[i];
      const pm = toMeters(v.posDm);
      posArr[i * 3] = pm[0];
      posArr[i * 3 + 1] = pm[1];
      posArr[i * 3 + 2] = pm[2];
      normArr[i * 3] = v.normal[0];
      normArr[i * 3 + 1] = v.normal[1];
      normArr[i * 3 + 2] = v.normal[2];
      uvArr[i * 2] = v.uv[0];
      uvArr[i * 2 + 1] = v.uv[1];
      if (colArr && v.color) {
        colArr[i * 3] = v.color[0];
        colArr[i * 3 + 1] = v.color[1];
        colArr[i * 3 + 2] = v.color[2];
      }
      const s4 = getSkin4FromBaseWeights(v.baseWeights, v.posDm, v.forceBoneIdx);
      for (let k = 0; k < 4; k++) {
        jointArr[i * 4 + k] = s4.joints[k];
        weightArr[i * 4 + k] = s4.weights[k];
      }
    }

    const attributes = {
      POSITION: addFloatAccessor(posArr, 'VEC3', 3, true),
      NORMAL: addFloatAccessor(normArr, 'VEC3', 3, false),
      TEXCOORD_0: addFloatAccessor(uvArr, 'VEC2', 2, false),
      JOINTS_0: addUint16Vec4Accessor(jointArr),
      WEIGHTS_0: addFloatAccessor(weightArr, 'VEC4', 4, false),
    };
    if (colArr) attributes.COLOR_0 = addFloatAccessor(colArr, 'VEC3', 3, false);

    const idxAcc = addIndexAccessor(sm.indices);

    const gltfTargets = [];
    for (const t of targets) {
      const deltaArr = new Float32Array(nVerts * 3);
      for (let i = 0; i < nVerts; i++) {
        const d = evalMorphDeltaM(sm.vertices[i].baseWeights, t.deltas);
        deltaArr[i * 3] = d[0];
        deltaArr[i * 3 + 1] = d[1];
        deltaArr[i * 3 + 2] = d[2];
      }
      gltfTargets.push({ POSITION: addFloatAccessor(deltaArr, 'VEC3', 3, true) });
    }

    gltfMeshes.push({
      name: sm.name,
      weights: new Array(targets.length).fill(0),
      extras: { targetNames },
      primitives: [
        { attributes, indices: idxAcc, material: sm.materialIndex, targets: gltfTargets },
      ],
    });
  }

  const ibmArr = new Float32Array(boneOrder.length * 16);
  for (let i = 0; i < boneOrder.length; i++) {
    const [wx, wy, wz] = boneWorldM.get(boneOrder[i]);
    const o = i * 16;
    ibmArr[o + 0] = 1;
    ibmArr[o + 5] = 1;
    ibmArr[o + 10] = 1;
    ibmArr[o + 12] = -wx;
    ibmArr[o + 13] = -wy;
    ibmArr[o + 14] = -wz;
    ibmArr[o + 15] = 1;
  }
  const ibmAccessor = addFloatAccessor(ibmArr, 'MAT4', 16, false, undefined);

  const nodes = [];
  const boneNodeStart = 1;
  const meshNodeStart = boneNodeStart + boneOrder.length;

  const rootBoneNodeIndices = [];
  const boneChildrenMap = new Map(boneOrder.map((b) => [b, []]));
  for (const bname of boneOrder) {
    const p = rigDef[bname].parent;
    const nodeIdx = boneNodeStart + boneIndexByName.get(bname);
    if (p && boneChildrenMap.has(p)) boneChildrenMap.get(p).push(nodeIdx);
    else rootBoneNodeIndices.push(nodeIdx);
  }

  const meshNodeIndices = gltfMeshes.map((_, i) => meshNodeStart + i);
  nodes.push({ name: 'HumanRoot', children: [...rootBoneNodeIndices, ...meshNodeIndices] });

  const boneRestLocalM = {};
  for (const bname of boneOrder) {
    const p = rigDef[bname].parent;
    const world = boneWorldM.get(bname);
    const parentWorld = p && boneWorldM.has(p) ? boneWorldM.get(p) : [0, 0, 0];
    const local = sub(world, parentWorld);
    boneRestLocalM[bname] = local.map((v) => +v.toFixed(6));
    const node = { name: bname, translation: local };
    const ch = boneChildrenMap.get(bname);
    if (ch.length > 0) node.children = ch;
    nodes.push(node);
  }

  for (let i = 0; i < gltfMeshes.length; i++) {
    nodes.push({ name: gltfMeshes[i].name, mesh: i, skin: 0 });
  }

  const gltf = {
    asset: {
      version: '2.0',
      generator: 'J-Genesis Phase 0 Prototype Builder (CC0 MakeHuman/MPFB2 core assets)',
      copyright: 'Derived from MakeHuman / MPFB2 core assets (CC0 1.0 Universal)',
    },
    scene: 0,
    scenes: [{ name: 'JGenesisHumanDemo', nodes: [0] }],
    nodes,
    meshes: gltfMeshes,
    skins: [
      {
        name: 'MakeHumanGameEngineRig',
        inverseBindMatrices: ibmAccessor,
        skeleton: boneNodeStart,
        joints: boneOrder.map((_, i) => boneNodeStart + i),
      },
    ],
    images: [{ name: 'ProceduralEyeIris', bufferView: eyeImageBv, mimeType: 'image/png' }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    textures: [{ sampler: 0, source: 0 }],
    materials: [
      {
        name: 'SkinMat',
        pbrMetallicRoughness: { baseColorFactor: [1.0, 1.0, 1.0, 1.0], metallicFactor: 0.0, roughnessFactor: 0.72 },
      },
      {
        name: 'EyeMat',
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0.0, roughnessFactor: 0.35 },
      },
      {
        name: 'EyelashMat',
        pbrMetallicRoughness: { baseColorFactor: [0.14, 0.13, 0.15, 1.0], metallicFactor: 0.0, roughnessFactor: 0.85 },
      },
      {
        name: 'MouthInteriorMat',
        pbrMetallicRoughness: { baseColorFactor: [0.76, 0.68, 0.65, 1.0], metallicFactor: 0.0, roughnessFactor: 0.65 },
      },
      {
        name: 'TShirtMat',
        pbrMetallicRoughness: { baseColorFactor: [0.24, 0.35, 0.48, 1.0], metallicFactor: 0.0, roughnessFactor: 0.82 },
      },
      {
        name: 'ShortsMat',
        pbrMetallicRoughness: { baseColorFactor: [0.16, 0.19, 0.24, 1.0], metallicFactor: 0.0, roughnessFactor: 0.85 },
      },
      {
        name: 'HairMat',
        pbrMetallicRoughness: { baseColorFactor: [0.17, 0.16, 0.19, 1.0], metallicFactor: 0.0, roughnessFactor: 0.78 },
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const binPad = (4 - (byteLength % 4)) % 4;
  if (binPad > 0) {
    binChunks.push(Buffer.alloc(binPad));
    byteLength += binPad;
  }
  const binBuf = Buffer.concat(binChunks);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_GLB, Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]));

  const manifest = {
    templateId: TEMPLATE_ID,
    templateVersion: TEMPLATE_VERSION,
    assetPath: './assets/jg-adult-demo.glb',
    source: {
      repository: 'https://github.com/makehumancommunity/mpfb2',
      commit: SOURCE_COMMIT,
      license: 'CC0-1.0',
      rig: 'rigs/standard/rig.game_engine.json',
      weights: 'rigs/standard/weights.game_engine.json',
    },
    units: 'meters',
    axes: {
      up: '+Y',
      front: '+Z',
      characterLeft: '+X',
      handedness: 'right-handed',
    },
    heightMeters: +((maxBodyYDm - minBodyYDm) * DM_TO_M).toFixed(4),
    meshes: submeshes.map((s) => ({
      name: s.name,
      vertices: s.vertices.length,
      triangles: s.indices.length / 3,
    })),
    morphTargetNames: targetNames,
    shapeControls: {
      shoulderWidth: {
        label: '肩寬',
        min: 0,
        neutral: 50,
        max: 100,
        unit: '%',
        formula: 't = (value - 50) / 50; neg = max(0, -t); pos = max(0, t)',
        negativeTargets: [{ target: 'measure-shoulder-dist-decr', weightScale: 1.0 }],
        positiveTargets: [{ target: 'measure-shoulder-dist-incr', weightScale: 1.0 }],
        affectedMeshes: ['Body', 'TShirt', 'Shorts'],
      },
      upperArm: {
        label: '上臂粗細',
        min: 0,
        neutral: 50,
        max: 100,
        unit: '%',
        formula: 't = (value - 50) / 50; neg = max(0, -t); pos = max(0, t)',
        negativeTargets: [{ target: 'measure-upperarm-circ-decr', weightScale: 1.0 }],
        positiveTargets: [{ target: 'measure-upperarm-circ-incr', weightScale: 1.0 }],
        affectedMeshes: ['Body', 'TShirt'],
      },
      eyeSpacing: {
        label: '眼距',
        min: 0,
        neutral: 50,
        max: 100,
        unit: '%',
        formula: 't = (value - 50) / 50; neg = max(0, -t) -> l/r-eye-trans-in; pos = max(0, t) -> l/r-eye-trans-out',
        negativeTargets: [
          { target: 'l-eye-trans-in', weightScale: 1.0 },
          { target: 'r-eye-trans-in', weightScale: 1.0 },
        ],
        positiveTargets: [
          { target: 'l-eye-trans-out', weightScale: 1.0 },
          { target: 'r-eye-trans-out', weightScale: 1.0 },
        ],
        affectedMeshes: ['Body', 'Eyes', 'Eyelashes'],
      },
      noseProjection: {
        label: '鼻尖前突',
        min: 0,
        neutral: 50,
        max: 100,
        unit: '%',
        formula: 't = (value - 50) / 50; neg = max(0, -t); pos = max(0, t)',
        negativeTargets: [{ target: 'nose-scale-depth-decr', weightScale: 1.0 }],
        positiveTargets: [{ target: 'nose-scale-depth-incr', weightScale: 1.0 }],
        affectedMeshes: ['Body'],
      },
    },
    poseControls: {
      rightIndexPipDeg: {
        label: '右食指中間關節',
        bone: 'index_02_r',
        min: 0,
        neutral: 0,
        max: 75,
        unit: '°',
        localAxis: rightIndexPipAxis.map((v) => +v.toFixed(6)),
      },
      rightElbowDeg: {
        label: '右肘',
        bone: 'lowerarm_r',
        min: 0,
        neutral: 0,
        max: 100,
        unit: '°',
        localAxis: rightElbowAxis.map((v) => +v.toFixed(6)),
      },
    },
    skeleton: {
      boneCount: boneOrder.length,
      bones: boneOrder,
      restLocalPositions: boneRestLocalM,
      morphJointLocalOffsets,
    },
    landmarks: {
      bodyMesh: 'Body',
      eyesMesh: 'Eyes',
      leftShoulderVertex: bodyVertMap.get(lShBase),
      rightShoulderVertex: bodyVertMap.get(rShBase),
      noseTipVertex: bodyVertMap.get(noseTipBase),
      headRefPlaneVertices: headRefBases.map((vi) => bodyVertMap.get(vi)),
      rightUpperArmRingVertices: upperArmRingBases.map((vi) => bodyVertMap.get(vi)),
      leftEyeVertices: lEyeMeshIndices,
      rightEyeVertices: rEyeMeshIndices,
    },
  };

  fs.writeFileSync(OUT_MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`[build-prototype] Wrote ${OUT_GLB} (${(totalLength / 1024 / 1024).toFixed(2)} MB)`);
  console.log(
    '[build-prototype] Meshes:',
    manifest.meshes.map((m) => `${m.name}(${m.vertices}v/${m.triangles}t)`).join(', ')
  );
}

main();
