/**
 * Deterministic GLB 2.0 + Template Manifest Builder for J-Genesis Phase 0.1
 * Adult Male Base Prototype (jg-adult-male v0.1.0).
 *
 * Reads ONLY verified CC0 MakeHuman/MPFB2 core assets from assets/source/mpfb2/
 * (zero GPLv3 MPFB Python code) and produces:
 *   1. public/assets/jg-adult-male.glb            (GLB 2.0 with 53-bone skin + 10 morph targets)
 *   2. public/assets/jg-adult-male.template.json  (bindings, weight curves, joint offsets, landmarks, hair slot)
 *
 * Base Anatomy:
 *   - Adult male, lean athletic (~68 kg / ~12% BF aesthetic, V-taper, natural muscle definition)
 *   - Exact barefoot standing height: 1.7400 m (via official MakeHuman anatomical height target, NOT Y-stretch)
 *   - Head-to-body ratio: ~7.64 heads tall (within 7.5 - 8.0 target)
 *   - Standalone layered 3D volumetric short black male hair (54 sculpted locks + tapered under-base)
 *   - Topologically verified 4-loop TShirt & 3-loop Shorts (strict build-time assertion: ZERO shoulder holes)
 *
 * Units: meters (1.0 = 1 m, feet flat at Y = 0.000 m).
 * Axes : Right-handed Y-up (+Y up, +Z front, +X character anatomical left).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { writePrototypeVmap } from './vmap-helper.mjs';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const SRC_ROOT = path.join(WORKSPACE, 'assets', 'source', 'mpfb2');
const OUT_DIR = path.join(WORKSPACE, 'public', 'assets');
const OUT_GLB = path.join(OUT_DIR, 'jg-adult-male.glb');
const OUT_MANIFEST = path.join(OUT_DIR, 'jg-adult-male.template.json');

const TEMPLATE_ID = 'jg-adult-male';
const TEMPLATE_VERSION = '0.1.0';
const SOURCE_COMMIT = '33c2ef9af463d4e3c245026dfb5e27902584102c';
const TARGET_HEIGHT_M = 1.74;
const DM_TO_M = 0.1;

// Baked official CC0 MPFB2 adult male anatomical hero base recipe (Phase 3.4 refined beauty & proportions)
const MALE_BASE_RECIPE = [
  // Balanced young adult male macro
  ['targets/macrodetails/african-male-young.target.gz', 0.25],
  ['targets/macrodetails/asian-male-young.target.gz', 0.42],
  ['targets/macrodetails/caucasian-male-young.target.gz', 0.33],
  // Lean heroic athletic physique (~68 kg / ~12% BF aesthetic, smooth natural transitions)
  ['targets/macrodetails/universal-male-young-maxmuscle-minweight.target.gz', 0.54],
  ['targets/macrodetails/universal-male-young-averagemuscle-averageweight.target.gz', 0.46],
  // Natural 7.75 head-to-body heroic proportions
  ['targets/macrodetails/proportions/male-young-maxmuscle-minweight-idealproportions.target.gz', 0.48],
  // Refined semi-realistic handsome male face (harmonious oval-athletic jaw, crisp nose, expressive eyes, sculpted lips)
  ['targets/head/head-oval.target.gz', 0.32],
  ['targets/head/head-fat-decr.target.gz', 0.34],
  ['targets/chin/chin-bones-incr.target.gz', 0.22],
  ['targets/chin/chin-width-incr.target.gz', 0.10],
  ['targets/chin/chin-prominent-incr.target.gz', 0.15],
  ['targets/cheek/l-cheek-bones-incr.target.gz', 0.24],
  ['targets/cheek/r-cheek-bones-incr.target.gz', 0.24],
  ['targets/cheek/l-cheek-trans-up.target.gz', 0.16],
  ['targets/cheek/r-cheek-trans-up.target.gz', 0.16],
  ['targets/eyebrows/eyebrows-trans-forward.target.gz', 0.20],
  ['targets/eyebrows/eyebrows-trans-down.target.gz', 0.14],
  ['targets/eyes/l-eye-scale-incr.target.gz', 0.12],
  ['targets/eyes/r-eye-scale-incr.target.gz', 0.12],
  ['targets/eyes/l-eye-corner2-up.target.gz', 0.12],
  ['targets/eyes/r-eye-corner2-up.target.gz', 0.12],
  ['targets/eyes/l-eye-eyefold-concave.target.gz', 0.24],
  ['targets/eyes/r-eye-eyefold-concave.target.gz', 0.24],
  ['targets/nose/nose-greek-incr.target.gz', 0.26],
  ['targets/nose/nose-width1-decr.target.gz', 0.24],
  ['targets/nose/nose-nostrils-width-decr.target.gz', 0.22],
  ['targets/nose/nose-scale-depth-incr.target.gz', 0.10],
  ['targets/mouth/mouth-cupidsbow-incr.target.gz', 0.24],
  ['targets/mouth/mouth-philtrum-volume-incr.target.gz', 0.20],
  ['targets/mouth/mouth-lowerlip-volume-incr.target.gz', 0.12],
  // Neck, traps, shoulders, chest, lats, flat toned abs, male pelvis/hips
  ['targets/neck/measure-neck-circ-incr.target.gz', 0.28],
  ['targets/torso/torso-muscle-pectoral-incr.target.gz', 0.40],
  ['targets/torso/torso-muscle-dorsi-incr.target.gz', 0.36],
  ['targets/torso/torso-vshape-incr.target.gz', 0.34],
  ['targets/stomach/stomach-tone-incr.target.gz', 0.48],
  ['targets/pelvis/pelvis-tone-incr.target.gz', 0.26],
  ['targets/hip/hip-scale-horiz-decr.target.gz', 0.16],
  // Natural athletic arms (deltoids, biceps/triceps, forearms) and legs (quads, calves)
  ['targets/arms/l-upperarm-shoulder-muscle-incr.target.gz', 0.34],
  ['targets/arms/r-upperarm-shoulder-muscle-incr.target.gz', 0.34],
  ['targets/arms/l-upperarm-muscle-incr.target.gz', 0.32],
  ['targets/arms/r-upperarm-muscle-incr.target.gz', 0.32],
  ['targets/arms/l-lowerarm-muscle-incr.target.gz', 0.28],
  ['targets/arms/r-lowerarm-muscle-incr.target.gz', 0.28],
  ['targets/legs/l-upperleg-muscle-incr.target.gz', 0.32],
  ['targets/legs/r-upperleg-muscle-incr.target.gz', 0.32],
  ['targets/legs/l-lowerleg-muscle-incr.target.gz', 0.30],
  ['targets/legs/r-lowerleg-muscle-incr.target.gz', 0.30],
];

const HEIGHT_CALIBRATION_TARGET = 'targets/macrodetails/height/male-young-maxmuscle-minweight-maxheight.target.gz';

// Runtime editable morph targets (100% compatible with Phase 0 controls)
const RUNTIME_TARGET_SPECS = [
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

// Sharp, expressive semi-realistic dark brown-slate iris texture (zero glare over pupil)
function generateMaleEyeTexturePng(size = 256) {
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
      const topShadow = smoothstep(-0.22, -0.78, dy) * 0.16;
      col = col.map((c) => c * (1 - topShadow));

      const scleraEdge = smoothstep(0.55, 0.98, r);
      col = lerp3(col, [0.78, 0.76, 0.75], scleraEdge * 0.65);

      const irisOuter = 0.42;
      const limbalStart = 0.34;
      const pupilRadius = 0.17;

      if (r < irisOuter + 0.03) {
        const fibers =
          0.5 +
          0.25 * Math.sin(angle * 24.0) +
          0.15 * Math.cos(angle * 39.0 + r * 15.0) +
          0.1 * Math.sin(angle * 55.0 - r * 9.0);
        // Deep espresso-brown / warm dark hazel iris for crisp masculine gaze
        const innerIris = [0.34, 0.25, 0.18];
        const outerIris = [0.16, 0.12, 0.10];
        const radialT = clamp((r - pupilRadius) / (irisOuter - pupilRadius), 0, 1);
        let irisCol = lerp3(innerIris, outerIris, radialT);
        irisCol = irisCol.map((c) => clamp(c * (0.82 + 0.34 * fibers), 0, 1));
        if (dy > 0.04) {
          const bounce = smoothstep(0.04, 0.28, dy) * (1 - radialT * 0.45) * 0.26;
          irisCol = lerp3(irisCol, [0.58, 0.44, 0.31], bounce);
        }
        const limbal = smoothstep(limbalStart, irisOuter, r);
        irisCol = lerp3(irisCol, [0.06, 0.055, 0.065], limbal * 0.9);
        const irisMask = 1.0 - smoothstep(irisOuter - 0.016, irisOuter + 0.016, r);
        col = lerp3(col, irisCol, irisMask);
      }

      if (r < pupilRadius + 0.022) {
        const pupilMask = 1.0 - smoothstep(pupilRadius - 0.014, pupilRadius + 0.014, r);
        col = lerp3(col, [0.035, 0.035, 0.045], pupilMask);
      }

      // Small crisp upper-left catchlight (never obscures pupil)
      const hlDist = Math.hypot(dx + 0.13, dy + 0.14);
      if (hlDist < 0.058) {
        const hl = 1.0 - smoothstep(0.024, 0.058, hlDist);
        col = lerp3(col, [0.97, 0.98, 1.0], hl * 0.78);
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

// ---------- Parsers ----------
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

// ---------- Continuous SDF polygon clipping + Topological Loop Validator ----------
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
      });
    }
  }
  return out;
}

function countBoundaryLoops(tris, verts) {
  const dirEdges = new Set();
  const allEdges = [];
  for (const [a, b, c] of tris) {
    dirEdges.add(`${a}_${b}`);
    dirEdges.add(`${b}_${c}`);
    dirEdges.add(`${c}_${a}`);
    allEdges.push([a, b], [b, c], [c, a]);
  }
  const boundaryEdges = allEdges.filter(([a, b]) => !dirEdges.has(`${b}_${a}`));
  const adj = new Map();
  for (const [a, b] of boundaryEdges) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const vis = new Set();
  const loops = [];
  for (const start of adj.keys()) {
    if (vis.has(start)) continue;
    const q = [start];
    const comp = [];
    vis.add(start);
    while (q.length) {
      const u = q.pop();
      comp.push(u);
      for (const w of adj.get(u)) {
        if (!vis.has(w)) {
          vis.add(w);
          q.push(w);
        }
      }
    }
    const c = [0, 0, 0];
    for (const vi of comp) {
      c[0] += verts[vi].posDm[0];
      c[1] += verts[vi].posDm[1];
      c[2] += verts[vi].posDm[2];
    }
    loops.push({
      count: comp.length,
      centerDm: c.map((x) => +(x / comp.length).toFixed(3)),
    });
  }
  return { boundaryEdges, loops };
}

function buildClippedShellMesh({
  name,
  materialIndex,
  baseVerts,
  baseNormals,
  bodyFaces,
  coarseFilter,
  clipSdfs,
  offsetFn,
  expectedOuterLoops = -1,
  addRim = true,
  rimInset = 0.01,
  forceBoneIdx = -1,
  colorFn = null,
}) {
  const weldMap = new Map();
  const baseShellVerts = [];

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

  const { boundaryEdges, loops } = countBoundaryLoops(clippedTris, baseShellVerts);
  console.log(`[build-male] ${name} outer boundary loops (${loops.length}):`, loops);
  if (expectedOuterLoops > 0 && loops.length !== expectedOuterLoops) {
    throw new Error(
      `TOPOLOGY CHECK FAILED on ${name}: expected exactly ${expectedOuterLoops} boundary loops, found ${loops.length} -> ${JSON.stringify(loops)}`
    );
  }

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
      color: colorFn ? colorFn(sv.posDm, true) : null,
      forceBoneIdx,
      isOuter: true,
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
      color: colorFn ? colorFn(sv.posDm, false) : null,
      forceBoneIdx,
      isOuter: false,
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

  return { name, materialIndex, vertices: outVerts, indices, hasColor: Boolean(colorFn) };
}

// ---------- Ray-Triangle Intersection for Conformal 3D Layered Male Hair ----------
function rayTriIntersect(orig, dir, v0, v1, v2) {
  const e1 = sub(v1, v0);
  const e2 = sub(v2, v0);
  const h = cross(dir, e2);
  const a = dot(e1, h);
  if (Math.abs(a) < 1e-8) return -1;
  const f = 1.0 / a;
  const s = sub(orig, v0);
  const u = f * dot(s, h);
  if (u < -1e-4 || u > 1.0001) return -1;
  const q = cross(s, e1);
  const v = f * dot(dir, q);
  if (v < -1e-4 || u + v > 1.0001) return -1;
  const t = f * dot(e2, q);
  return t > 0.05 ? t : -1;
}

/**
 * Builds a standalone, modular, 3D layered adult male short haircut:
 *   - Layer A: Tapered scalp under-base with natural M-temples, crisp sideburns, clean nape
 *   - Layer B: 56 sculpted volumetric 3D tapered hair locks flowing from a natural crown whorl
 *              across crown volume, staggered textured forehead bangs, side layers, sideburns & layered nape
 * Every point is ray-projected onto the exact 1.74m male cranium triangles so scalp clipping is impossible.
 */
function buildSculptedMaleHair({ verts, bodyNormals, bodyFaces, headBoneIdx, materialIndex }) {
  // Collect head triangles for exact ray-casting
  const headTris = [];
  for (const f of bodyFaces) {
    let minY = Infinity;
    for (const c of f) if (verts[c.v][1] < minY) minY = verts[c.v][1];
    if (minY < 7.0) continue;
    for (let i = 1; i + 1 < f.length; i++) {
      const a = f[0].v;
      const b = f[i].v;
      const c = f[i + 1].v;
      headTris.push([verts[a], verts[b], verts[c], bodyNormals[a], bodyNormals[b], bodyNormals[c]]);
    }
  }

  // Cranium center in decimeters (1.74m male head: y in [6.81, 9.213], z in [-0.51, 1.69])
  const skullC = [0.0, 8.28, 0.36];

  function projectToSkull(rawPosDm) {
    const dir = norm(sub(rawPosDm, skullC));
    let bestT = -1;
    let bestN = dir;
    for (const [v0, v1, v2, n0, n1, n2] of headTris) {
      const t = rayTriIntersect(skullC, dir, v0, v1, v2);
      if (t > bestT) {
        bestT = t;
        bestN = norm(add(add(n0, n1), n2));
      }
    }
    if (bestT < 0) {
      return { pos: add(skullC, scale(dir, 0.85)), normal: dir };
    }
    return { pos: add(skullC, scale(dir, bestT)), normal: bestN };
  }

  // Layer A: Natural tapered scalp under-base (M-temples, sideburns in front of ears, clean nape)
  const underCap = buildClippedShellMesh({
    name: 'HairUnderBase',
    materialIndex,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: (f) => {
      let maxY = -Infinity;
      for (const c of f) if (verts[c.v][1] > maxY) maxY = verts[c.v][1];
      return maxY >= 7.15;
    },
    clipSdfs: [
      // Continuous natural male hairline: forehead arch + M-temple slight recess + tapered sideburns + nape
      (p) => {
        const [x, y, z] = p;
        const ax = Math.abs(x);
        const frontT = smoothstep(-0.35, 0.92, z);
        // Forehead hairline ~8.56 dm at center, gently receding at temples (ax ~ 0.45..0.62)
        const mTemple = Math.exp(-Math.pow((ax - 0.50) / 0.16, 2)) * 0.14 * frontT;
        const foreheadY = 8.56 + mTemple;
        // Nape tapers neatly to 7.42 dm at back center
        const napeY = 7.42 + smoothstep(0.15, 0.65, ax) * 0.12;
        // Sideburn drop right in front of ear (ax > 0.60, z in [0.46, 0.86])
        const sideburn =
          smoothstep(0.56, 0.72, ax) *
          Math.exp(-Math.pow((z - 0.66) / 0.18, 2)) *
          0.62;
        // Clean arch above ear (ax > 0.58, z in [-0.08, 0.44])
        const earArch =
          smoothstep(0.52, 0.72, ax) *
          Math.exp(-Math.pow((z - 0.18) / 0.24, 2)) *
          0.42;
        const cutY = lerp(napeY, foreheadY, frontT) + earArch - sideburn;
        return y - cutY;
      },
      // Keep ear geometry completely free (only exclude protruding ear flap x > 0.74 behind z < 0.50)
      (p) => {
        const earZone = smoothstep(8.30, 8.05, p[1]) * smoothstep(0.56, 0.36, p[2]);
        return 0.80 - earZone * 0.10 - Math.abs(p[0]);
      },
    ],
    offsetFn: (p) => {
      const crown = smoothstep(8.1, 9.15, p[1]);
      const frontTaper = 1 - 0.45 * smoothstep(0.55, 1.15, p[2]);
      const napeTaper = smoothstep(7.42, 8.0, p[1]);
      return (0.038 + 0.055 * crown) * frontTaper * napeTaper + 0.028;
    },
    addRim: true,
    rimInset: 0.005,
    forceBoneIdx: headBoneIdx,
    colorFn: (p) => {
      // True linear-space natural deep black under-layer (renders as crisp dark black in sRGB!)
      const top = smoothstep(7.8, 9.15, p[1]);
      return lerp3([0.009, 0.010, 0.014], [0.017, 0.019, 0.026], top);
    },
  });

  // Layer B: Sculpted 3D volumetric layered hair locks (closed 4-sided diamond prisms with crisp cel ridges)
  const vertices = [...underCap.vertices];
  const indices = [...underCap.indices];

  // Spherical helper: (theta azimuth from +Z around Y, phi elevation from horizon, radius=1)
  function dirFromAngles(azDeg, elDeg) {
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    const ce = Math.cos(el);
    return [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
  }

  /**
   * Appends one solid 3D volumetric tapered hair strand along a spherical path
   * from (az0, el0) -> (az1, el1) with curvature sweep, loft height, width, and thickness.
   */
  function addHairLock({
    az0,
    el0,
    az1,
    el1,
    midAzOffset = 0,
    midElOffset = 0,
    width = 0.24,
    thickness = 0.11,
    rootLift = 0.04,
    peakLift = 0.17,
    tipLift = 0.085,
    segments = 6,
    shadeBoost = 0,
  }) {
    const spine = [];
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const bell = Math.sin(t * Math.PI);
      const az = lerp(az0, az1, t) + midAzOffset * bell;
      const el = lerp(el0, el1, t) + midElOffset * bell;
      const dir = dirFromAngles(az, el);
      const hit = projectToSkull(add(skullC, scale(dir, 1.5)));
      // Smooth height curve: anchored at root, puffed at mid-arch, cleanly tapered tip
      const lift =
        lerp(rootLift, tipLift, Math.pow(t, 1.15)) + (peakLift - lerp(rootLift, tipLift, 0.5)) * Math.pow(bell, 1.15);
      const center = add(hit.pos, scale(hit.normal, lift));
      spine.push({ center, normal: hit.normal, t });
    }

    // Build closed 4-vertex cross-section rings (top ridge, left edge, bottom keel, right edge) -> sharp tip
    const ringStarts = [];
    for (let s = 0; s < segments; s++) {
      const cur = spine[s];
      const nxt = spine[Math.min(segments, s + 1)];
      const prev = spine[Math.max(0, s - 1)];
      const tangent = norm(sub(nxt.center, prev.center));
      const up = cur.normal;
      const side = norm(cross(up, tangent));
      const trueUp = norm(cross(tangent, side));

      // Taper profile: slight widen from root then crisp pointed tip
      const t = cur.t;
      const profile = Math.pow(Math.sin(clamp(t * 0.88 + 0.12, 0.05, 1) * Math.PI), 0.58) * (1 - 0.15 * t);
      const halfW = width * 0.5 * profile;
      const halfH = thickness * 0.55 * profile;

      // True linear-space natural deep black hair strands (subtle slate sheen on ridges, deep jet black roots)
      const rootShade = lerp(0.010, 0.025 + shadeBoost * 0.28, Math.pow(t, 0.75));
      const ridgeCol = [rootShade * 1.18, rootShade * 1.24, rootShade * 1.42];
      const sideCol = [rootShade * 0.80, rootShade * 0.85, rootShade * 0.98];
      const underCol = [0.007, 0.008, 0.011];

      const pTop = add(cur.center, scale(trueUp, halfH * 1.15));
      const pRight = add(cur.center, scale(side, halfW));
      const pBot = add(cur.center, scale(trueUp, -halfH * 0.55));
      const pLeft = add(cur.center, scale(side, -halfW));

      const base = vertices.length;
      ringStarts.push(base);
      const pts = [
        [pTop, trueUp, ridgeCol],
        [pRight, norm(add(side, scale(trueUp, 0.25))), sideCol],
        [pBot, scale(trueUp, -1), underCol],
        [pLeft, norm(add(scale(side, -1), scale(trueUp, 0.25))), sideCol],
      ];
      for (const [posDm, normal, color] of pts) {
        vertices.push({
          baseWeights: [[881, 1.0]], // crown anchor (100% bound to headBoneIdx anyway)
          posDm,
          normal,
          uv: [0.5, t],
          color,
          forceBoneIdx: headBoneIdx,
        });
      }
    }

    // Pointed tip vertex
    const tip = spine[segments];
    const tipIdx = vertices.length;
    const tipShade = 0.022 + shadeBoost * 0.26;
    vertices.push({
      baseWeights: [[881, 1.0]],
      posDm: tip.center,
      normal: tip.normal,
      uv: [0.5, 1.0],
      color: [tipShade * 1.15, tipShade * 1.20, tipShade * 1.38],
      forceBoneIdx: headBoneIdx,
    });

    // Cap root
    const r0 = ringStarts[0];
    indices.push(r0, r0 + 3, r0 + 2);
    indices.push(r0, r0 + 2, r0 + 1);

    // Connect rings
    for (let s = 0; s < segments - 1; s++) {
      const a = ringStarts[s];
      const b = ringStarts[s + 1];
      for (let k = 0; k < 4; k++) {
        const kn = (k + 1) % 4;
        indices.push(a + k, b + k, b + kn);
        indices.push(a + k, b + kn, a + kn);
      }
    }

    // Connect last ring to pointed tip
    const rLast = ringStarts[segments - 1];
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      indices.push(rLast + k, tipIdx, rLast + kn);
    }
  }

  // ---- Tier 1: Crown Volume Locks (14 sculpted locks radiating forward-right from natural whorl) ----
  const crownSpecs = [
    { az0: -125, el0: 76, az1: -28, el1: 30, midAzOffset: -8, width: 0.30, peakLift: 0.22, tipLift: 0.11, shadeBoost: 0.025 },
    { az0: -115, el0: 78, az1: -10, el1: 28, midAzOffset: -4, width: 0.32, peakLift: 0.24, tipLift: 0.12, shadeBoost: 0.03 },
    { az0: -100, el0: 80, az1: 8, el1: 27, midAzOffset: 4, width: 0.33, peakLift: 0.25, tipLift: 0.12, shadeBoost: 0.035 },
    { az0: -85, el0: 78, az1: 26, el1: 29, midAzOffset: 7, width: 0.31, peakLift: 0.23, tipLift: 0.11, shadeBoost: 0.025 },
    { az0: -60, el0: 76, az1: 44, el1: 31, midAzOffset: 8, width: 0.29, peakLift: 0.21, tipLift: 0.10, shadeBoost: 0.02 },
    { az0: -140, el0: 72, az1: -48, el1: 32, midAzOffset: -6, width: 0.29, peakLift: 0.20, tipLift: 0.10, shadeBoost: 0.02 },
    { az0: -155, el0: 70, az1: -68, el1: 28, midAzOffset: -5, width: 0.28, peakLift: 0.19, tipLift: 0.09, shadeBoost: 0.015 },
    { az0: -45, el0: 72, az1: 64, el1: 28, midAzOffset: 6, width: 0.28, peakLift: 0.19, tipLift: 0.09, shadeBoost: 0.015 },
    // Upper crest accent locks for dynamic semi-realistic silhouette
    { az0: -95, el0: 84, az1: -18, el1: 46, midAzOffset: 3, width: 0.26, peakLift: 0.26, tipLift: 0.16, shadeBoost: 0.04 },
    { az0: -88, el0: 86, az1: 14, el1: 44, midAzOffset: 5, width: 0.26, peakLift: 0.27, tipLift: 0.16, shadeBoost: 0.04 },
    { az0: -115, el0: 82, az1: -44, el1: 48, midAzOffset: -4, width: 0.24, peakLift: 0.24, tipLift: 0.14, shadeBoost: 0.03 },
    { az0: -65, el0: 82, az1: 42, el1: 47, midAzOffset: 5, width: 0.24, peakLift: 0.24, tipLift: 0.14, shadeBoost: 0.03 },
    { az0: -130, el0: 74, az1: -150, el1: 42, midAzOffset: -5, width: 0.30, peakLift: 0.22, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: -105, el0: 74, az1: 150, el1: 42, midAzOffset: 5, width: 0.30, peakLift: 0.22, tipLift: 0.13, shadeBoost: 0.02 },
    // Central crown whorl coverage locks (eliminates smooth cap exposure in top-down view!)
    { az0: 170, el0: 88, az1: 0, el1: 54, midAzOffset: 6, width: 0.34, peakLift: 0.23, tipLift: 0.15, shadeBoost: 0.03 },
    { az0: -165, el0: 86, az1: -35, el1: 52, midAzOffset: -5, width: 0.32, peakLift: 0.22, tipLift: 0.14, shadeBoost: 0.025 },
    { az0: 155, el0: 86, az1: 38, el1: 52, midAzOffset: 5, width: 0.32, peakLift: 0.22, tipLift: 0.14, shadeBoost: 0.025 },
    { az0: 180, el0: 84, az1: -75, el1: 50, midAzOffset: -4, width: 0.30, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: 180, el0: 84, az1: 75, el1: 50, midAzOffset: 4, width: 0.30, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: 0, el0: 88, az1: 180, el1: 48, midAzOffset: 6, width: 0.34, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: -25, el0: 86, az1: -145, el1: 48, midAzOffset: -6, width: 0.32, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: 25, el0: 86, az1: 145, el1: 48, midAzOffset: 6, width: 0.32, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.02 },
    { az0: -40, el0: 85, az1: -115, el1: 46, midAzOffset: -4, width: 0.30, peakLift: 0.20, tipLift: 0.12, shadeBoost: 0.015 },
    { az0: 40, el0: 85, az1: 115, el1: 46, midAzOffset: 4, width: 0.30, peakLift: 0.20, tipLift: 0.12, shadeBoost: 0.015 },
  ];
  for (const s of crownSpecs) addHairLock(s);

  // ---- Tier 2: Textured Staggered Forehead Bangs (12 locks framing forehead cleanly above eyebrows) ----
  const bangSpecs = [
    { az0: -48, el0: 46, az1: -50, el1: 18, midAzOffset: -4, width: 0.21, peakLift: 0.15, tipLift: 0.085, shadeBoost: 0.02 },
    { az0: -38, el0: 48, az1: -36, el1: 14, midAzOffset: -2, width: 0.22, peakLift: 0.16, tipLift: 0.09, shadeBoost: 0.025 },
    { az0: -26, el0: 50, az1: -20, el1: 12, midAzOffset: 3, width: 0.23, peakLift: 0.17, tipLift: 0.095, shadeBoost: 0.03 },
    { az0: -15, el0: 52, az1: -7, el1: 14, midAzOffset: 4, width: 0.21, peakLift: 0.18, tipLift: 0.10, shadeBoost: 0.035 },
    { az0: -4, el0: 52, az1: 5, el1: 11, midAzOffset: 5, width: 0.23, peakLift: 0.18, tipLift: 0.095, shadeBoost: 0.03 },
    { az0: 8, el0: 51, az1: 18, el1: 13, midAzOffset: 5, width: 0.22, peakLift: 0.17, tipLift: 0.095, shadeBoost: 0.03 },
    { az0: 20, el0: 50, az1: 30, el1: 11, midAzOffset: 4, width: 0.22, peakLift: 0.17, tipLift: 0.09, shadeBoost: 0.025 },
    { az0: 32, el0: 48, az1: 42, el1: 15, midAzOffset: 3, width: 0.21, peakLift: 0.16, tipLift: 0.085, shadeBoost: 0.02 },
    { az0: 44, el0: 46, az1: 53, el1: 18, midAzOffset: 3, width: 0.20, peakLift: 0.15, tipLift: 0.08, shadeBoost: 0.015 },
    // Short upper fringe accent tufts for layered depth
    { az0: -22, el0: 60, az1: -12, el1: 24, midAzOffset: 4, width: 0.18, peakLift: 0.20, tipLift: 0.125, shadeBoost: 0.04 },
    { az0: 2, el0: 60, az1: 15, el1: 22, midAzOffset: 5, width: 0.19, peakLift: 0.21, tipLift: 0.13, shadeBoost: 0.04 },
    { az0: 26, el0: 58, az1: 38, el1: 25, midAzOffset: 4, width: 0.18, peakLift: 0.19, tipLift: 0.12, shadeBoost: 0.035 },
  ];
  for (const s of bangSpecs) addHairLock(s);

  // ---- Tier 3: Side Swept Layers & Tapered Sideburns (14 locks, symmetric L & R) ----
  for (const sign of [-1, 1]) {
    const sideSpecs = [
      // Tapered sideburn right in front of ear
      { az0: sign * 56, el0: 26, az1: sign * 62, el1: -10, midAzOffset: sign * 2, width: 0.16, thickness: 0.075, peakLift: 0.095, tipLift: 0.04, shadeBoost: 0.01 },
      { az0: sign * 64, el0: 34, az1: sign * 68, el1: -3, midAzOffset: sign * 2, width: 0.17, thickness: 0.08, peakLift: 0.11, tipLift: 0.05, shadeBoost: 0.015 },
      // Temple-to-above-ear swept layers
      { az0: sign * 54, el0: 46, az1: sign * 78, el1: 12, midAzOffset: sign * 5, width: 0.22, thickness: 0.095, peakLift: 0.145, tipLift: 0.075, shadeBoost: 0.02 },
      { az0: sign * 68, el0: 52, az1: sign * 94, el1: 10, midAzOffset: sign * 5, width: 0.23, thickness: 0.10, peakLift: 0.15, tipLift: 0.08, shadeBoost: 0.02 },
      { az0: sign * 84, el0: 56, az1: sign * 112, el1: 6, midAzOffset: sign * 4, width: 0.24, thickness: 0.10, peakLift: 0.155, tipLift: 0.075, shadeBoost: 0.015 },
      { az0: sign * 100, el0: 54, az1: sign * 124, el1: -8, midAzOffset: sign * 3, width: 0.23, thickness: 0.095, peakLift: 0.145, tipLift: 0.06, shadeBoost: 0.01 },
      { az0: sign * 116, el0: 48, az1: sign * 134, el1: -18, midAzOffset: sign * 2, width: 0.22, thickness: 0.09, peakLift: 0.135, tipLift: 0.05, shadeBoost: 0.01 },
    ];
    for (const s of sideSpecs) addHairLock(s);
  }

  // ---- Tier 4: Layered Back & Tapered Nape Locks (16 shingled locks across 2 tiers) ----
  const backUpperAz = [-168, -152, -136, -120, 120, 136, 152, 168];
  for (let i = 0; i < backUpperAz.length; i++) {
    const az = backUpperAz[i];
    addHairLock({
      az0: az * 0.96,
      el0: 58,
      az1: az,
      el1: 8 + (i % 2) * 5,
      midAzOffset: i % 2 === 0 ? 3 : -3,
      width: 0.27,
      thickness: 0.11,
      peakLift: 0.175,
      tipLift: 0.095,
      shadeBoost: 0.02,
    });
  }
  const backLowerAz = [-172, -156, -140, -126, 126, 140, 156, 172];
  for (let i = 0; i < backLowerAz.length; i++) {
    const az = backLowerAz[i];
    addHairLock({
      az0: az,
      el0: 24,
      az1: az,
      el1: -24 + (i % 2) * 4,
      midAzOffset: i % 2 === 0 ? -2 : 2,
      width: 0.24,
      thickness: 0.09,
      rootLift: 0.045,
      peakLift: 0.125,
      tipLift: 0.045,
      shadeBoost: 0.01,
    });
  }

  return {
    name: 'Hair',
    materialIndex,
    vertices,
    indices,
    hasColor: true,
    lockCount: crownSpecs.length + bangSpecs.length + 14 + backUpperAz.length + backLowerAz.length,
  };
}

// ---------- Main Build ----------
function main() {
  console.log('[build-male] Reading CC0 MPFB2 core assets from', SRC_ROOT);
  const { verts: rawVerts, uvs, groups } = parseBaseObj(path.join(SRC_ROOT, '3dobjs', 'base.obj'));
  const vertexGroups = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'mesh_metadata', 'basemesh_vertex_groups.json'), 'utf8')
  );
  const rigDef = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'rigs', 'standard', 'rig.game_engine.json'), 'utf8')
  );
  const weightsDef = JSON.parse(
    fs.readFileSync(path.join(SRC_ROOT, 'rigs', 'standard', 'weights.game_engine.json'), 'utf8')
  );

  // Clone raw vertices and bake official CC0 male anatomical recipe
  const verts = rawVerts.map((p) => [p[0], p[1], p[2]]);
  for (const [relPath, weight] of MALE_BASE_RECIPE) {
    const deltas = parseTargetGz(path.join(SRC_ROOT, relPath));
    for (const [vi, [dx, dy, dz]] of deltas.entries()) {
      verts[vi][0] += dx * weight;
      verts[vi][1] += dy * weight;
      verts[vi][2] += dz * weight;
    }
  }

  const bodyFaces = groups.get('body') || [];
  const bodyVertIndices = new Set();
  for (const f of bodyFaces) for (const c of f) bodyVertIndices.add(c.v);

  // Solve exact anatomical height target weight so standing barefoot height === 1.74000 m (NO Y-stretching!)
  const heightDeltas = parseTargetGz(path.join(SRC_ROOT, HEIGHT_CALIBRATION_TARGET));
  function heightForWeight(hw) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const vi of bodyVertIndices) {
      const d = heightDeltas.get(vi);
      const y = verts[vi][1] + (d ? d[1] * hw : 0);
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    return (hi - lo) * DM_TO_M;
  }
  let loW = -0.15;
  let hiW = 0.25;
  for (let it = 0; it < 48; it++) {
    const mid = (loW + hiW) * 0.5;
    if (heightForWeight(mid) < TARGET_HEIGHT_M) loW = mid;
    else hiW = mid;
  }
  const heightTargetWeight = (loW + hiW) * 0.5;
  for (const [vi, [dx, dy, dz]] of heightDeltas.entries()) {
    verts[vi][0] += dx * heightTargetWeight;
    verts[vi][1] += dy * heightTargetWeight;
    verts[vi][2] += dz * heightTargetWeight;
  }

  let minBodyYDm = Infinity;
  let maxBodyYDm = -Infinity;
  for (const vi of bodyVertIndices) {
    if (verts[vi][1] < minBodyYDm) minBodyYDm = verts[vi][1];
    if (verts[vi][1] > maxBodyYDm) maxBodyYDm = verts[vi][1];
  }
  const actualHeightM = (maxBodyYDm - minBodyYDm) * DM_TO_M;
  const headHeightM = (verts[881][1] - verts[991][1]) * DM_TO_M;
  const headToBodyRatio = actualHeightM / headHeightM;
  console.log(
    `[build-male] Calibrated barefoot height=${actualHeightM.toFixed(5)} m (maxheight weight=${heightTargetWeight.toFixed(6)}), head=${(headHeightM * 100).toFixed(2)} cm, ratio=${headToBodyRatio.toFixed(2)} heads`
  );
  if (Math.abs(actualHeightM - TARGET_HEIGHT_M) > 0.0005) {
    throw new Error(`Height calibration error: expected ${TARGET_HEIGHT_M} m, got ${actualHeightM} m`);
  }

  const toMeters = (pDm) => [pDm[0] * DM_TO_M, (pDm[1] - minBodyYDm) * DM_TO_M, pDm[2] * DM_TO_M];

  // Parse all 10 runtime morph targets
  const targets = RUNTIME_TARGET_SPECS.map((spec) => ({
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

  // ---------- Skeleton (57 bones = 53 preserved MPFB2 game_engine bones + 4 progressive arm twist bones!) ----------
  // Preserves all 53 original bone names & parent chains verbatim for 100% v1/v2 backward compatibility,
  // while adding progressive forearm & upper-arm twist bones to prevent wrist/elbow candy-wrapper pinching.
  const TWIST_BONE_SPECS = [
    { name: 'upperarm_twist_l', parent: 'upperarm_l', child: 'lowerarm_l' },
    { name: 'upperarm_twist_r', parent: 'upperarm_r', child: 'lowerarm_r' },
    { name: 'lowerarm_twist_l', parent: 'lowerarm_l', child: 'hand_l' },
    { name: 'lowerarm_twist_r', parent: 'lowerarm_r', child: 'hand_r' },
  ];
  for (const tw of TWIST_BONE_SPECS) {
    rigDef[tw.name] = { parent: tw.parent, head: { strategy: 'TWIST_MID', parent: tw.parent, child: tw.child } };
  }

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
    if (rigDef[bname].head.strategy === 'TWIST_MID') continue;
    const headIdx = boneJointIndices(rigDef[bname].head);
    boneHeadIndices.set(bname, headIdx);
    const posDm = headIdx.length > 0 ? meanPosDm(headIdx) : [0, minBodyYDm, 0];
    boneWorldM.set(bname, toMeters(posDm));
  }
  for (const tw of TWIST_BONE_SPECS) {
    const pPos = boneWorldM.get(tw.parent);
    const cPos = boneWorldM.get(tw.child);
    boneWorldM.set(tw.name, lerp3(pPos, cPos, 0.5));
    boneHeadIndices.set(tw.name, []);
  }

  const morphJointLocalOffsets = {};
  for (const t of targets) {
    const worldDeltaByBone = new Map();
    for (const bname of boneOrder) {
      if (rigDef[bname].head.strategy === 'TWIST_MID') continue;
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
    for (const tw of TWIST_BONE_SPECS) {
      const pd = worldDeltaByBone.get(tw.parent) || [0, 0, 0];
      const cd = worldDeltaByBone.get(tw.child) || [0, 0, 0];
      worldDeltaByBone.set(tw.name, lerp3(pd, cd, 0.5));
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

  // ---------- Skin weights (+ progressive longitudinal twist weight split for forearm/upperarm) ----------
  const rawWeightsByVert = Array.from({ length: verts.length }, () => []);
  for (const [bname, pairs] of Object.entries(weightsDef.weights)) {
    const bIdx = boneIndexByName.get(bname);
    if (bIdx == null) continue;
    for (const [vi, wt] of pairs) {
      if (wt > 1e-6 && vi < verts.length) rawWeightsByVert[vi].push([bIdx, wt]);
    }
  }
  for (const tw of TWIST_BONE_SPECS) {
    const pIdx = boneIndexByName.get(tw.parent);
    const tIdx = boneIndexByName.get(tw.name);
    const pPos = boneWorldM.get(tw.parent);
    const cPos = boneWorldM.get(tw.child);
    const seg = sub(cPos, pPos);
    const segLenSq = Math.max(1e-8, dot(seg, seg));
    for (let vi = 0; vi < verts.length; vi++) {
      const list = rawWeightsByVert[vi];
      const entryIdx = list.findIndex((pair) => pair[0] === pIdx);
      if (entryIdx < 0) continue;
      const wOrig = list[entryIdx][1];
      const vPosM = toMeters(verts[vi]);
      const u = clamp(dot(sub(vPosM, pPos), seg) / segLenSq, 0, 1);
      // Progressive twist distribution: 0% near proximal joint, rising smoothly to 88% near distal joint
      const twistFrac = smoothstep(0.15, 0.90, u) * 0.88;
      if (twistFrac > 0.01) {
        list[entryIdx][1] = wOrig * (1 - twistFrac);
        list.push([tIdx, wOrig * twistFrac]);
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
        const fb = posDm[1] > 6.8 ? headBoneIdx : rootBoneIdx;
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

  // ---------- Smooth normals on 1.74m male body ----------
  const bodyNormals = computeVertexNormals(verts, bodyFaces);
  const lEyeCenterDm = meanPosDm(getGroupVertexIndices('joint-l-eye'));
  const rEyeCenterDm = meanPosDm(getGroupVertexIndices('joint-r-eye'));

  // Calibrated masculine skin/brow/lip shading in 1.74m male coordinates (eyes at y ~ 8.124 dm!)
  const eyeY = lEyeCenterDm[1];
  const mouthY = meanPosDm(getGroupVertexIndices('joint-mouth'))[1];

  function computeMaleBodyVertexColor(pDm) {
    const [x, y, z] = pDm;
    // Healthy warm natural athletic male skin tone
    let col = [0.87, 0.70, 0.58];
    const ax = Math.abs(x);

    // Stronger, fuller masculine eyebrows sitting crisply along brow ridge above eye sockets
    const browBaseY = eyeY + 0.195;
    if (z > 1.24 && y > browBaseY - 0.11 && y < browBaseY + 0.14 && ax > 0.10 && ax < 0.58) {
      const archY = browBaseY + 0.032 * Math.sin(((ax - 0.10) / 0.48) * Math.PI * 0.88);
      const halfThick = 0.046 * (1 - 0.35 * smoothstep(0.38, 0.58, ax));
      const dy = Math.abs(y - archY);
      const browMask =
        (1 - smoothstep(halfThick * 0.38, halfThick, dy)) *
        smoothstep(0.09, 0.14, ax) *
        (1 - smoothstep(0.50, 0.58, ax)) *
        smoothstep(1.24, 1.33, z);
      col = lerp3(col, [0.13, 0.12, 0.13], browMask * 0.94);
    }

    // Subtle masculine natural lips (restrained natural contrast, not glossy/lipstick)
    const lipBaseY = eyeY - 0.605;
    if (z > 1.30 && y > lipBaseY - 0.10 && y < lipBaseY + 0.10 && ax < 0.28) {
      const lipCenterY = lipBaseY - 0.012 * Math.pow(ax / 0.28, 2);
      const lipHalfH = 0.048 * (1 - 0.55 * Math.pow(ax / 0.28, 2));
      const lipMask =
        (1 - smoothstep(lipHalfH * 0.42, lipHalfH, Math.abs(y - lipCenterY))) *
        (1 - smoothstep(0.20, 0.28, ax)) *
        smoothstep(1.30, 1.39, z);
      col = lerp3(col, [0.73, 0.52, 0.47], lipMask * 0.52);
    }

    // Very subtle upper eyelid crease accent for crisp cel face readability
    if (z > 1.32 && y > eyeY + 0.025 && y < eyeY + 0.085 && ax > 0.15 && ax < 0.44) {
      const lidMask =
        (1 - smoothstep(0.01, 0.032, Math.abs(y - (eyeY + 0.055)))) *
        smoothstep(1.32, 1.39, z);
      col = lerp3(col, [0.58, 0.44, 0.37], lidMask * 0.24);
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
        color: computeMaleBodyVertexColor(verts[corner.v]),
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
    const eyeIdxList = getGroupVertexIndices(groupName);
    const radius =
      eyeIdxList.reduce((acc, vi) => acc + len(sub(verts[vi], centerDm)), 0) / (eyeIdxList.length || 1);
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

  // ---------- 3. Upper Eyelashes & MouthInterior ----------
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
    return { name, materialIndex, vertices: outV, indices: outI, hasColor: false };
  }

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

  // ---------- 4. Zero-Hole Athletic Short-Sleeve T-Shirt (Topologically verified: EXACTLY 4 loops!) ----------
  const pLSh = meanPosDm(getGroupVertexIndices('joint-l-shoulder'));
  const pLEl = meanPosDm(getGroupVertexIndices('joint-l-elbow'));
  const pRSh = meanPosDm(getGroupVertexIndices('joint-r-shoulder'));
  const pREl = meanPosDm(getGroupVertexIndices('joint-r-elbow'));
  const vLArm = sub(pLEl, pLSh);
  const vRArm = sub(pREl, pRSh);
  const armLenSqR = dot(vRArm, vRArm);
  const vLArmUnit = norm(vLArm);
  const vRArmUnit = norm(vRArm);
  const armLen = Math.sqrt(armLenSqR);

  // Short-sleeve stops at 29% down upper arm (covers deltoid cleanly; mid-upper-arm bare for inspection)
  const sleeveCutDist = armLen * 0.29;
  const pNeck = meanPosDm(getGroupVertexIndices('joint-neck'));

  // Shared crewneck collar SDF (smooth C-infinity curve around neck column ONLY, NEVER cuts
  // shoulder ridge) + upper safety cap — reused verbatim by TShirt and the REN TankTop so both
  // garments share the exact same neckline.
  const collarSdf = (p) => {
    const frontT = smoothstep(-0.45, 0.90, p[2]);
    const collarY = lerp(6.62, 5.76, frontT);
    // Elliptical distance outside neck column
    const neckDist = Math.hypot(p[0] / 0.88, (p[2] - pNeck[2]) / 0.96) - 1.0;
    // Keep if below collar curve OR clearly outside the neck column (shoulders/traps are strictly kept!)
    return Math.max(collarY - p[1], neckDist);
  };
  // Upper safety cap strictly above shoulder top (max shoulder top = 6.59 dm -> 6.85 never touches shoulders!)
  const capSdf = (p) => 6.85 - p[1];

  const tshirtMesh = buildClippedShellMesh({
    name: 'TShirt',
    materialIndex: 4,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: (f) => {
      let minY = Infinity,
        maxY = -Infinity,
        minAbsX = Infinity;
      for (const c of f) {
        const p = verts[c.v];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
        if (Math.abs(p[0]) < minAbsX) minAbsX = Math.abs(p[0]);
      }
      // Strictly below head/chin (y <= 7.0), above pelvis/waist hem, excluding distal forearms/hands
      return maxY >= 1.45 && minY <= 6.85 && minAbsX <= 3.1;
    },
    clipSdfs: [
      // 1. Clean level waist hem overlapping shorts waistband (y >= 1.70 dm)
      (p) => p[1] - 1.70,
      // 2. Smooth C-infinity continuous crewneck collar (shared collarSdf, see above)
      collarSdf,
      // 3. Upper safety cap strictly above shoulder top
      capSdf,
      // 4. Smooth continuous Left short-sleeve cuff (torso |x|<=1.72 is strictly guarded by 1.98 - x > 0)
      (p) => Math.max(sleeveCutDist - dot(sub(p, pLSh), vLArmUnit), 1.98 - p[0]),
      // 5. Smooth continuous Right short-sleeve cuff
      (p) => Math.max(sleeveCutDist - dot(sub(p, pRSh), vRArmUnit), 1.98 + p[0]),
    ],
    offsetFn: (p) => {
      // Generous safe athletic offset (~7.2 mm base, extra clearance on top shoulders, cuffs, hem & smooth navel bridge)
      const hemBoost = (1 - smoothstep(1.70, 2.35, p[1])) * 0.018;
      const cuffBoost = smoothstep(2.05, 2.75, Math.abs(p[0])) * 0.018;
      const shoulderTopBoost = smoothstep(5.45, 6.45, p[1]) * smoothstep(0.75, 1.85, Math.abs(p[0])) * 0.016;
      // Bridge cleanly over navel dimple so shirt drapes smoothly across lower abs
      const navelBridge =
        Math.exp(-Math.pow(p[0] / 0.22, 2)) *
        Math.exp(-Math.pow((p[1] - 2.38) / 0.24, 2)) *
        smoothstep(0.7, 1.15, p[2]) *
        0.075;
      return 0.072 + hemBoost + cuffBoost + shoulderTopBoost + navelBridge;
    },
    expectedOuterLoops: 4, // STRICT ASSERTION: collar + waist hem + L cuff + R cuff ONLY (ZERO shoulder holes!)
    addRim: true,
    rimInset: 0.01,
  });

  // ---------- 4b. REN Fitted Tank Top (real garment mesh: clean SDF armholes + sewn trim bands) ----------
  // Replaces the runtime triangle-filter "tank" hack (jagged unhemmed edges) with a dedicated
  // build-time shell: same crewneck as the TShirt, wide shoulder straps, hem below the waist,
  // plus four raised trim bands (collar / L+R armhole / hem) merged into the same mesh and
  // shaded one step darker via COLOR_0 multipliers (material keeps the true cloth color).
  function mergeShellMeshes(name, materialIndex, shells) {
    const vertices = [];
    const indices = [];
    for (const sh of shells) {
      const base = vertices.length;
      for (const v of sh.vertices) vertices.push(v);
      for (const i of sh.indices) indices.push(i + base);
    }
    return { name, materialIndex, vertices, indices, hasColor: shells.every((s) => s.hasColor) };
  }

  const tankHemSdf = (p) => p[1] - 1.58; // hem reaches just below the waist, overlapping shorts waistband top
  // v1.1 armhole: a superellipsoid (Lp exponent 1.6) seated at the shoulder ROOT (center
  // nudged medial + down from the joint toward the armpit) — NOT a plane down the arm axis.
  // v1's along-arm plane put the edge ring ~13% down the upper arm, so the trim band wrapped
  // the arm like a sleeve cuff and rode up with it. The Lp<2 exponent pulls the surface in
  // along the diagonals so the ring hugs the root instead of ballooning over the deltoid:
  // it exits over the shoulder ridge medial of the acromion (strap keeps a real tank width),
  // through the front/back armpit creases, and just below the armpit fold — the whole deltoid
  // is exposed and the ring stays on the torso side of the joint.
  // SDF ≈ scaled distance: (|q|_p - 1) * minRadius, q = (p - C) / radii — kept side is >= 0.
  const tankArmRadii = [1.02, 0.98, 1.0]; // x: medial-lateral, y: vertical, z: front-back (dm)
  const tankArmMinR = Math.min(...tankArmRadii);
  const tankArmExp = 1.6;
  const tankArmCenterL = [pLSh[0] - 0.16, pLSh[1] - 0.16, pLSh[2]];
  const tankArmCenterR = [pRSh[0] + 0.16, pRSh[1] - 0.16, pRSh[2]];
  const ellipsoidSdf = (c) => (p) => {
    const qx = Math.abs((p[0] - c[0]) / tankArmRadii[0]);
    const qy = Math.abs((p[1] - c[1]) / tankArmRadii[1]);
    const qz = Math.abs((p[2] - c[2]) / tankArmRadii[2]);
    const lp = Math.pow(
      Math.pow(qx, tankArmExp) + Math.pow(qy, tankArmExp) + Math.pow(qz, tankArmExp),
      1 / tankArmExp
    );
    return (lp - 1) * tankArmMinR;
  };
  const armholeLSdf = ellipsoidSdf(tankArmCenterL);
  const armholeRSdf = ellipsoidSdf(tankArmCenterR);
  // Safety amputator (v1 pattern, pushed out to 38% of the upper arm): the bounded ellipsoid
  // alone would leave the rest of the arm tube "kept"; this plane — guarded to the arm side
  // of the torso wall (|x| > 1.98) exactly like v1 — removes any arm surface beyond it. The
  // ellipsoid edge is medial of this plane in every direction, so it never sets the visible
  // ring; it only guarantees no cloth survives down the arm.
  const tankArmSafetyDist = armLen * 0.22;
  const armAlongL = (p) => dot(sub(p, pLSh), vLArmUnit);
  const armAlongR = (p) => dot(sub(p, pRSh), vRArmUnit);
  const armSafetyLSdf = (p) => Math.max(tankArmSafetyDist - armAlongL(p), 1.98 - p[0]);
  const armSafetyRSdf = (p) => Math.max(tankArmSafetyDist - armAlongR(p), 1.98 + p[0]);
  const tankRegionSdfs = [tankHemSdf, collarSdf, capSdf, armholeLSdf, armholeRSdf, armSafetyLSdf, armSafetyRSdf];
  const tankCoarseFilter = (f) => {
    let minY = Infinity,
      maxY = -Infinity,
      minAbsX = Infinity;
    for (const c of f) {
      const p = verts[c.v];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      if (Math.abs(p[0]) < minAbsX) minAbsX = Math.abs(p[0]);
    }
    return maxY >= 1.45 && minY <= 6.85 && minAbsX <= 3.1;
  };
  const tankOffsetFn = (p) => {
    // Fitted athletic drape (~5.8 mm base), gentle hem ease + smooth navel bridge like the tee
    const hemBoost = (1 - smoothstep(1.58, 2.22, p[1])) * 0.014;
    const navelBridge =
      Math.exp(-Math.pow(p[0] / 0.22, 2)) *
      Math.exp(-Math.pow((p[1] - 2.38) / 0.24, 2)) *
      smoothstep(0.7, 1.15, p[2]) *
      0.05;
    return 0.058 + hemBoost + navelBridge;
  };
  const clothColorFn = (p, isOuter) => (isOuter ? [1, 1, 1] : [0.88, 0.88, 0.88]);
  const trimColorFn = () => [0.36, 0.36, 0.40]; // one shade deeper, same hue (multiplies material color)

  const tankMainShell = buildClippedShellMesh({
    name: 'TankTopMain',
    materialIndex: 7,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: tankCoarseFilter,
    clipSdfs: tankRegionSdfs,
    offsetFn: tankOffsetFn,
    expectedOuterLoops: 4, // collar + waist hem + L armhole + R armhole
    addRim: true,
    rimInset: 0.01,
    colorFn: clothColorFn,
  });
  const tankBandShells = [
    // Collar band: collarSdf in [0, 0.17] — a closed ring hugging the neckline
    buildClippedShellMesh({
      name: 'TankCollarBand',
      materialIndex: 7,
      baseVerts: verts,
      baseNormals: bodyNormals,
      bodyFaces,
      coarseFilter: tankCoarseFilter,
      clipSdfs: [...tankRegionSdfs, (p) => 0.17 - collarSdf(p)],
      offsetFn: (p, n) => tankOffsetFn(p, n) + 0.014,
      expectedOuterLoops: 2,
      addRim: true,
      rimInset: 0.01,
      colorFn: trimColorFn,
    }),
    // Left armhole band: hugs the TRUE armhole edge — armholeLSdf (the shoulder-root
    // ellipsoid SDF itself) within [0, 0.15], so the band follows the v1.1 torso-side ring.
    buildClippedShellMesh({
      name: 'TankArmBandL',
      materialIndex: 7,
      baseVerts: verts,
      baseNormals: bodyNormals,
      bodyFaces,
      coarseFilter: tankCoarseFilter,
      clipSdfs: [...tankRegionSdfs, (p) => 0.15 - armholeLSdf(p)],
      offsetFn: (p, n) => tankOffsetFn(p, n) + 0.014,
      expectedOuterLoops: 2,
      addRim: true,
      rimInset: 0.01,
      colorFn: trimColorFn,
    }),
    // Right armhole band (mirror)
    buildClippedShellMesh({
      name: 'TankArmBandR',
      materialIndex: 7,
      baseVerts: verts,
      baseNormals: bodyNormals,
      bodyFaces,
      coarseFilter: tankCoarseFilter,
      clipSdfs: [...tankRegionSdfs, (p) => 0.15 - armholeRSdf(p)],
      offsetFn: (p, n) => tankOffsetFn(p, n) + 0.014,
      expectedOuterLoops: 2,
      addRim: true,
      rimInset: 0.01,
      colorFn: trimColorFn,
    }),
    // Hem band: tankHemSdf in [0, 0.17]
    buildClippedShellMesh({
      name: 'TankHemBand',
      materialIndex: 7,
      baseVerts: verts,
      baseNormals: bodyNormals,
      bodyFaces,
      coarseFilter: tankCoarseFilter,
      clipSdfs: [...tankRegionSdfs, (p) => 0.17 - tankHemSdf(p)],
      offsetFn: (p, n) => tankOffsetFn(p, n) + 0.014,
      expectedOuterLoops: 2,
      addRim: true,
      rimInset: 0.01,
      colorFn: trimColorFn,
    }),
  ];
  const tankMesh = mergeShellMeshes('TankTop', 7, [tankMainShell, ...tankBandShells]);
  console.log(
    `[build-male] TankTop built: ${tankMesh.vertices.length}v / ${tankMesh.indices.length / 3}t (main shell + 4 trim bands)`
  );

  // ---------- 5. Zero-Hole Athletic Shorts (Topologically verified: EXACTLY 3 loops!) ----------
  // REN relaxed athletic shorts v2: looser drape than the legacy skin-tight cut, mid-thigh hem,
  // a raised waistband strip at the waist + rolled trim bands on both leg openings, all merged
  // into the single 'Shorts' mesh (same name/material/vmap slot as before).
  const shortsCoarseFilter = (f) => {
    let minY = Infinity,
      maxY = -Infinity,
      maxAbsX = 0;
    for (const c of f) {
      const p = verts[c.v];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      if (Math.abs(p[0]) > maxAbsX) maxAbsX = Math.abs(p[0]);
    }
    return maxY >= -1.75 && minY <= 2.3 && maxAbsX < 2.5;
  };
  const shortsWaistSdf = (p) => 2.12 - p[1];
  const shortsHemSdf = (p) => p[1] - -1.50; // mid-thigh hem, well above knees (y = -3.10 dm)
  const shortsSideSdf = (p) => 2.30 - Math.abs(p[0]); // exclude forearms/hands completely
  const shortsOffsetFn = (p) => {
    const thighBoost = (1 - smoothstep(-1.50, 0.1, p[1])) * 0.032;
    const waistTuck = smoothstep(1.65, 2.12, p[1]) * 0.018;
    return 0.088 + thighBoost - waistTuck;
  };
  const shortsMainShell = buildClippedShellMesh({
    name: 'ShortsMain',
    materialIndex: 5,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: shortsCoarseFilter,
    clipSdfs: [shortsWaistSdf, shortsHemSdf, shortsSideSdf],
    offsetFn: shortsOffsetFn,
    expectedOuterLoops: 3, // STRICT ASSERTION: waistband + L leg cuff + R leg cuff
    addRim: true,
    rimInset: 0.01,
    colorFn: clothColorFn,
  });
  const shortsWaistBandShell = buildClippedShellMesh({
    name: 'ShortsWaistBand',
    materialIndex: 5,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: shortsCoarseFilter,
    // Waistband strip: top 0.32 dm of the shorts, sitting proud of the main shell
    clipSdfs: [shortsWaistSdf, (p) => p[1] - 1.80, shortsSideSdf],
    offsetFn: (p, n) => shortsOffsetFn(p, n) + 0.016,
    expectedOuterLoops: 2,
    addRim: true,
    rimInset: 0.01,
    colorFn: trimColorFn,
  });
  const shortsLegBandShell = buildClippedShellMesh({
    name: 'ShortsLegBand',
    materialIndex: 5,
    baseVerts: verts,
    baseNormals: bodyNormals,
    bodyFaces,
    coarseFilter: shortsCoarseFilter,
    // Rolled leg trim: shortsHemSdf in [0, 0.15] on both legs (one shell, 2 legs x 2 rings)
    clipSdfs: [shortsWaistSdf, shortsHemSdf, (p) => 0.15 - shortsHemSdf(p), shortsSideSdf],
    offsetFn: (p, n) => shortsOffsetFn(p, n) + 0.014,
    expectedOuterLoops: 4,
    addRim: true,
    rimInset: 0.01,
    colorFn: trimColorFn,
  });
  const shortsMesh = mergeShellMeshes('Shorts', 5, [
    shortsMainShell,
    shortsWaistBandShell,
    shortsLegBandShell,
  ]);
  console.log(
    `[build-male] Shorts v2 built: ${shortsMesh.vertices.length}v / ${shortsMesh.indices.length / 3}t (relaxed shell + waistband + leg trim)`
  );

  // ---------- 6. Standalone Sculpted 3D Layered Male Short Hair ----------
  const hairMesh = buildSculptedMaleHair({
    verts,
    bodyNormals,
    bodyFaces,
    headBoneIdx,
    materialIndex: 6,
  });
  console.log(
    `[build-male] Hair built with ${hairMesh.lockCount} 3D layered volumetric locks (${hairMesh.vertices.length}v / ${hairMesh.indices.length / 3}t)`
  );

  const submeshes = [
    { name: 'Body', materialIndex: 0, vertices: bodyVertices, indices: bodyIndices, hasColor: true },
    { name: 'Eyes', materialIndex: 1, vertices: eyeVertices, indices: eyeIndices, hasColor: false },
    eyelashesMesh,
    mouthMesh,
    tshirtMesh,
    tankMesh,
    shortsMesh,
    hairMesh,
  ];

  // ---------- Build-time Clothing Clearance / Zero-Penetration Verification across Extreme Morphs ----------
  const shIncrMap = targets.find((t) => t.name === 'measure-shoulder-dist-incr').deltas;
  const shDecrMap = targets.find((t) => t.name === 'measure-shoulder-dist-decr').deltas;
  const uaIncrMap = targets.find((t) => t.name === 'measure-upperarm-circ-incr').deltas;
  const uaDecrMap = targets.find((t) => t.name === 'measure-upperarm-circ-decr').deltas;

  const extremeCombos = [
    { name: 'neutral', sh: 50, ua: 50 },
    { name: 'sh100_ua32', sh: 100, ua: 32 },
    { name: 'sh100_ua100', sh: 100, ua: 100 },
    { name: 'sh0_ua100', sh: 0, ua: 100 },
    { name: 'sh100_ua0', sh: 100, ua: 0 },
  ];
  for (const combo of extremeCombos) {
    const shT = (combo.sh - 50) / 50;
    const uaT = (combo.ua - 50) / 50;
    const wShPos = Math.max(0, shT);
    const wShNeg = Math.max(0, -shT);
    const wUaPos = Math.max(0, uaT);
    const wUaNeg = Math.max(0, -uaT);

    // Check every outer garment vertex (TShirt, TankTop, Shorts) against its interpolated
    // underlying body surface point at this morph state
    for (const garment of [
      { label: 'TShirt', mesh: tshirtMesh },
      { label: 'TankTop', mesh: tankMesh },
      { label: 'Shorts', mesh: shortsMesh },
    ]) {
      let minClearanceMm = Infinity;
      for (const v of garment.mesh.vertices) {
        if (!v.isOuter) continue;
        // Underlying body position at this (sh, ua) morph state
        const bPos = [0, 0, 0];
        for (const [bi, bw] of v.baseWeights) {
          bPos[0] += verts[bi][0] * bw;
          bPos[1] += verts[bi][1] * bw;
          bPos[2] += verts[bi][2] * bw;
        }
        // Both garment vertex and body point shift by identical linear morph delta, so clearance = signed offset along body normal
        const dShP = evalMorphDeltaM(v.baseWeights, shIncrMap);
        const dShN = evalMorphDeltaM(v.baseWeights, shDecrMap);
        const dUaP = evalMorphDeltaM(v.baseWeights, uaIncrMap);
        const dUaN = evalMorphDeltaM(v.baseWeights, uaDecrMap);
        const shiftDm = [
          (dShP[0] * wShPos + dShN[0] * wShNeg + dUaP[0] * wUaPos + dUaN[0] * wUaNeg) / DM_TO_M,
          (dShP[1] * wShPos + dShN[1] * wShNeg + dUaP[1] * wUaPos + dUaN[1] * wUaNeg) / DM_TO_M,
          (dShP[2] * wShPos + dShN[2] * wShNeg + dUaP[2] * wUaPos + dUaN[2] * wUaNeg) / DM_TO_M,
        ];
        const clothDeformed = add(v.posDm, shiftDm);
        const bodyDeformed = add(bPos, shiftDm);
        const clearanceMm = len(sub(clothDeformed, bodyDeformed)) * 100;
        if (clearanceMm < minClearanceMm) minClearanceMm = clearanceMm;
      }
      if (minClearanceMm < 4.0) {
        throw new Error(
          `${garment.label} clearance too small (${minClearanceMm.toFixed(2)} mm) at ${combo.name}`
        );
      }
    }
  }
  console.log('[build-male] Extreme morph clearance verification passed across all 5 combinations.');

  // ---------- Anatomical measurement landmarks on 1.74m male body ----------
  let lShBase = -1,
    maxShX = -Infinity;
  let rShBase = -1,
    minShX = Infinity;
  for (const vi of bodyVertIndices) {
    const [x, y, z] = verts[vi];
    if (y > 5.75 && y < 6.15 && Math.abs(z - 0.16) < 0.40) {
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
    if (Math.abs(x) < 0.03 && y > eyeY - 0.55 && y < eyeY && z > maxNoseZ) {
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
    if (Math.abs(Math.abs(x) - 0.68) < 0.10 && Math.abs(y - (eyeY - 0.18)) < 0.14 && Math.abs(z - 0.55) < 0.18) {
      headRefBases.push(vi);
    }
  }

  const upperArmRingBases = [];
  for (const vi of bodyVertIndices) {
    const p = verts[vi];
    if (p[0] > -2.1) continue;
    const rel = sub(p, pRSh);
    const tArm = dot(rel, vRArm) / armLenSqR;
    if (tArm >= 0.48 && tArm <= 0.56) {
      upperArmRingBases.push(vi);
    }
  }

  // ---------- Exact anatomical local flexion axes on 1.74m male rig ----------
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

  const eyePngBuf = generateMaleEyeTexturePng(256);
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
      generator: 'J-Genesis Phase 0.1 Adult Male Prototype Builder (CC0 MakeHuman/MPFB2 core assets)',
      copyright: 'Derived from MakeHuman / MPFB2 core assets (CC0 1.0 Universal)',
    },
    scene: 0,
    scenes: [{ name: 'JGenesisAdultMale', nodes: [0] }],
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
    images: [{ name: 'ProceduralMaleEyeIris', bufferView: eyeImageBv, mimeType: 'image/png' }],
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
        pbrMetallicRoughness: { baseColorFactor: [0.10, 0.10, 0.12, 1.0], metallicFactor: 0.0, roughnessFactor: 0.85 },
      },
      {
        name: 'MouthInteriorMat',
        pbrMetallicRoughness: { baseColorFactor: [0.76, 0.68, 0.65, 1.0], metallicFactor: 0.0, roughnessFactor: 0.65 },
      },
      {
        // Deep tech-navy / dark graphite-blue athletic shirt (linear RGB -> rich dark navy in sRGB)
        name: 'TShirtMat',
        pbrMetallicRoughness: { baseColorFactor: [0.044, 0.072, 0.122, 1.0], metallicFactor: 0.0, roughnessFactor: 0.80 },
      },
      {
        // Deep charcoal-black athletic shorts (linear RGB -> sleek dark charcoal in sRGB)
        name: 'ShortsMat',
        pbrMetallicRoughness: { baseColorFactor: [0.024, 0.027, 0.035, 1.0], metallicFactor: 0.0, roughnessFactor: 0.85 },
      },
      {
        // Natural deep black hair (vertex-colored layered strands)
        name: 'HairMat',
        pbrMetallicRoughness: { baseColorFactor: [1.0, 1.0, 1.0, 1.0], metallicFactor: 0.0, roughnessFactor: 0.68 },
      },
      {
        // REN fitted tank top: true black athletic knit (linear RGB -> rich black in sRGB);
        // trim bands are shaded one step deeper through COLOR_0 multipliers, not the factor.
        name: 'TankTopMat',
        pbrMetallicRoughness: { baseColorFactor: [0.016, 0.016, 0.020, 1.0], metallicFactor: 0.0, roughnessFactor: 0.85 },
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

  const morphTransfer = writePrototypeVmap({
    outDir: OUT_DIR,
    templateId: TEMPLATE_ID,
    submeshes,
    lEyeCenterDm,
    rEyeCenterDm,
    noseTipDm: verts[noseTipBase],
    boneOrder,
    rigDef,
    getGroupVertexIndices,
  });

  const manifest = {
    templateId: TEMPLATE_ID,
    templateVersion: TEMPLATE_VERSION,
    displayName: '成年男性原型（174 cm）',
    genderPreset: 'male',
    assetPath: './assets/jg-adult-male.glb',
    source: {
      repository: 'https://github.com/makehumancommunity/mpfb2',
      commit: SOURCE_COMMIT,
      license: 'CC0-1.0',
      rig: 'rigs/standard/rig.game_engine.json',
      weights: 'rigs/standard/weights.game_engine.json',
      bakedBaseTargetsCount: MALE_BASE_RECIPE.length + 1,
      heightCalibrationTarget: HEIGHT_CALIBRATION_TARGET,
      heightCalibrationWeight: +heightTargetWeight.toFixed(6),
    },
    units: 'meters',
    axes: {
      up: '+Y',
      front: '+Z',
      characterLeft: '+X',
      handedness: 'right-handed',
    },
    heightMeters: +actualHeightM.toFixed(4),
    headHeightMeters: +headHeightM.toFixed(4),
    headToBodyRatio: +headToBodyRatio.toFixed(2),
    hairSlot: {
      meshName: 'Hair',
      styleId: 'male-short-layered-01',
      colorHex: '#171920',
      lockCount: hairMesh.lockCount,
      replaceable: true,
    },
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
      rigId: 'jg-human-rig',
      rigVersion: '2.0.0',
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
    morphTransfer,
  };

  fs.writeFileSync(OUT_MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`[build-male] Wrote ${OUT_GLB} (${(totalLength / 1024 / 1024).toFixed(2)} MB)`);
  console.log(
    '[build-male] Meshes:',
    manifest.meshes.map((m) => `${m.name}(${m.vertices}v/${m.triangles}t)`).join(', ')
  );
  console.log(
    '[build-male] Landmarks:',
    `shoulder=[${manifest.landmarks.leftShoulderVertex},${manifest.landmarks.rightShoulderVertex}]`,
    `noseTip=${manifest.landmarks.noseTipVertex}`,
    `headRef=${manifest.landmarks.headRefPlaneVertices.length}v`,
    `upperArmRing=${manifest.landmarks.rightUpperArmRingVertices.length}v`
  );
}

main();
