/**
 * Generate the examples/arc07/ exchange-package example from the REAL ARC-07
 * analysis (parses the GLB binary directly; no three.js / DOM needed).
 *
 * Usage: node scripts/generate-model-spec-example.mjs [path-to-ARC-07.glb]
 * The GLB itself is a local test asset and is never committed.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const glbPath = process.argv[2] ?? join(root, '..', 'j-genesis', 'test-models', 'ARC-07.glb');
const outDir = join(root, 'examples', 'arc07');
mkdirSync(outDir, { recursive: true });

const buf = readFileSync(glbPath);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const binChunkOffset = 20 + jsonLen;
const binLen = buf.readUInt32LE(binChunkOffset);
const bin = buf.subarray(binChunkOffset + 8, binChunkOffset + 8 + binLen);
const sha256 = createHash('sha256').update(buf).digest('hex');

function accessorData(index) {
  const acc = gltf.accessors[index];
  const bv = gltf.bufferViews[acc.bufferView];
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const compSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[acc.componentType];
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const stride = bv.byteStride ?? compSize * comps;
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < comps; c++) {
      const o = start + i * stride + c * compSize;
      if (acc.componentType === 5126) out[i * comps + c] = bin.readFloatLE(o);
      else if (acc.componentType === 5123) out[i * comps + c] = bin.readUInt16LE(o);
      else if (acc.componentType === 5121) out[i * comps + c] = bin[o];
      else if (acc.componentType === 5125) out[i * comps + c] = bin.readUInt32LE(o);
      else throw new Error(`unsupported componentType ${acc.componentType}`);
    }
  }
  return { data: out, count: acc.count, comps };
}

// Node world transforms (compose down the hierarchy).
const nodes = gltf.nodes ?? [];
const world = nodes.map(() => ({ p: [0, 0, 0], parent: -1 }));
function composeLocal(n) {
  return n.translation ?? [0, 0, 0];
}
const parentOf = new Array(nodes.length).fill(-1);
nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parentOf[c] = i)));
function worldPos(i) {
  const chain = [];
  let cur = i;
  while (cur >= 0) {
    chain.push(cur);
    cur = parentOf[cur];
  }
  const p = [0, 0, 0];
  for (let k = chain.length - 1; k >= 0; k--) {
    const t = composeLocal(nodes[chain[k]]);
    p[0] += t[0]; p[1] += t[1]; p[2] += t[2];
  }
  return p;
}

const skin = gltf.skins?.[0];
const jointNames = skin ? skin.joints.map((j) => nodes[j].name) : [];

// Region table mirrors src/externalRegions.ts (source of truth there).
const REGION_BONES = {
  pelvis: ['pelvis'],
  waist: ['spine_01', 'spine_02'],
  chest: ['spine_03', 'clavicle_l', 'clavicle_r'],
  neck: ['neck_01'],
  head: ['head'],
};
for (const s of ['l', 'r']) {
  REGION_BONES[`upperArm_${s}`] = [`upperarm_${s}`, `upperarm_twist_01_${s}`, `upperarm_twist_02_${s}`];
  REGION_BONES[`forearm_${s}`] = [`lowerarm_${s}`, `lowerarm_twist_01_${s}`, `lowerarm_twist_02_${s}`];
  REGION_BONES[`hand_${s}`] = [`hand_${s}`];
  REGION_BONES[`fingers_${s}`] = ['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [`${f}_01_${s}`, `${f}_02_${s}`, `${f}_03_${s}`]);
  REGION_BONES[`thigh_${s}`] = [`thigh_${s}`, `thigh_twist_01_${s}`];
  REGION_BONES[`calf_${s}`] = [`calf_${s}`, `calf_twist_01_${s}`];
  REGION_BONES[`foot_${s}`] = [`foot_${s}`, `ball_${s}`];
}
const boneToRegion = new Map();
for (const [region, bones] of Object.entries(REGION_BONES)) for (const b of bones) boneToRegion.set(b, region);

// Skin-weight region statistics aggregated across ALL primitives of the
// skinned mesh (vertex data binds per primitive; see character.binding).
let regions = [];
let vertexTotal = 0;
const skinnedMeshIndex = (gltf.meshes ?? []).findIndex((m) =>
  m.primitives.some((p) => p.attributes.JOINTS_0 !== undefined)
);
const skinnedPrims = skinnedMeshIndex >= 0 ? gltf.meshes[skinnedMeshIndex].primitives : [];
const primitiveVertexCounts = skinnedPrims.map((p) => gltf.accessors[p.attributes.POSITION].count);
if (skin && skinnedPrims.length > 0) {
  const stats = new Map();
  for (const prim of skinnedPrims) {
    const pos = accessorData(prim.attributes.POSITION);
    const joints = accessorData(prim.attributes.JOINTS_0);
    const weights = accessorData(prim.attributes.WEIGHTS_0);
    vertexTotal += pos.count;
    for (let v = 0; v < pos.count; v++) {
      let best = -1;
      let bestW = -1;
      for (let k = 0; k < 4; k++) {
        const w = weights.data[v * 4 + k];
        if (w > bestW) {
          bestW = w;
          best = joints.data[v * 4 + k];
        }
      }
      const boneName = jointNames[best];
      const region = boneToRegion.get(boneName) ?? 'root';
      const s = stats.get(region) ?? { vertexCount: 0, sum: [0, 0, 0], min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
      s.vertexCount++;
      for (let a = 0; a < 3; a++) {
        const val = pos.data[v * 3 + a];
        s.sum[a] += val;
        s.min[a] = Math.min(s.min[a], val);
        s.max[a] = Math.max(s.max[a], val);
      }
      stats.set(region, s);
    }
  }
  const round = (n) => Math.round(n * 10000) / 10000;
  regions = [...stats.entries()].map(([id, s]) => ({
    id,
    vertexCount: s.vertexCount,
    centroid: s.sum.map((x) => round(x / s.vertexCount)),
    bounds: { min: s.min.map(round), max: s.max.map(round) },
  }));
}

const totalTris = (gltf.meshes ?? []).reduce(
  (sum, m) =>
    sum +
    m.primitives.reduce((s2, p) => {
      const acc = gltf.accessors[p.indices ?? p.attributes.POSITION];
      return s2 + Math.floor(acc.count / 3);
    }, 0),
  0
);

const jointPos = (name) => {
  const idx = jointNames.indexOf(name);
  return idx >= 0 ? worldPos(skin.joints[idx]).map((n) => Math.round(n * 10000) / 10000) : null;
};
let crown = null;
{
  let maxY = -Infinity;
  let p = null;
  for (const prim of skinnedPrims) {
    const pos = accessorData(prim.attributes.POSITION);
    for (let v = 0; v < pos.count; v++) {
      if (pos.data[v * 3 + 1] > maxY) {
        maxY = pos.data[v * 3 + 1];
        p = [pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2]];
      }
    }
  }
  if (p) crown = p.map((n) => Math.round(n * 10000) / 10000);
}

const character = {
  format: 'jgenesis-character',
  version: 1,
  characterId: 'JG-EXT-ARC07-EXAMPLE',
  name: 'ARC-07（交換規格範例）',
  source: {
    kind: 'external',
    fileName: 'ARC-07.glb',
    format: 'GLB',
    byteLength: buf.length,
    sha256,
    generator: gltf.asset?.generator ?? null,
    gltfVersion: gltf.asset?.version ?? '2.0',
  },
  binding: {
    meshIndex: skinnedMeshIndex,
    primitives: primitiveVertexCounts.map((count, i) => ({ primitiveIndex: i, vertexCount: count })),
    vertexCount: vertexTotal,
    note: '頂點層資料（regions/morphs/masks）以 mesh/primitive 索引與各 primitive 內的頂點順序綁定，並以模型 SHA-256 與逐 primitive 頂點數驗證一致性。',
  },
};
writeFileSync(join(outDir, 'character.json'), JSON.stringify(character, null, 2));

const jointNodeSet = new Set(skin.joints);
const nearestJointParentName = (nodeIndex) => {
  let cur = parentOf[nodeIndex];
  while (cur >= 0) {
    if (jointNodeSet.has(cur)) return nodes[cur].name ?? null;
    cur = parentOf[cur];
  }
  return null;
};
const skeleton = {
  format: 'jgenesis-skeleton',
  version: 1,
  characterId: character.characterId,
  rigFamily: 'mpfb-game-rig-57',
  boneCount: jointNames.length,
  bones: jointNames.map((name, i) => ({
    name,
    parent: nearestJointParentName(skin.joints[i]),
    restLocalPosition: nodes[skin.joints[i]].translation ?? [0, 0, 0],
    restWorldPosition: jointPos(name),
  })),
};
writeFileSync(join(outDir, 'skeleton.json'), JSON.stringify(skeleton, null, 2));

writeFileSync(
  join(outDir, 'regions.json'),
  JSON.stringify(
    {
      format: 'jgenesis-regions',
      version: 1,
      characterId: character.characterId,
      method: 'skin-weight-dominant-influence',
      space: 'bind',
      regions,
    },
    null,
    2
  )
);

writeFileSync(
  join(outDir, 'morphs.json'),
  JSON.stringify(
    {
      format: 'jgenesis-morphs',
      version: 1,
      characterId: character.characterId,
      targets: [],
      note: 'ARC-07 不含 morph targets；表情與塑形 morph 應以具名 target 陣列交付，權重範圍 0..1，頂點 delta 與 character.binding 的頂點順序綁定。',
    },
    null,
    2
  )
);

writeFileSync(
  join(outDir, 'materials.json'),
  JSON.stringify(
    {
      format: 'jgenesis-materials',
      version: 1,
      characterId: character.characterId,
      materials: (gltf.materials ?? []).map((m, i) => ({
        index: i,
        name: m.name ?? `material-${i}`,
        baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1],
        metallicFactor: m.pbrMetallicRoughness?.metallicFactor ?? 1,
        roughnessFactor: m.pbrMetallicRoughness?.roughnessFactor ?? 1,
        emissiveFactor: m.emissiveFactor ?? [0, 0, 0],
        hasBaseColorTexture: Boolean(m.pbrMetallicRoughness?.baseColorTexture),
      })),
    },
    null,
    2
  )
);

writeFileSync(
  join(outDir, 'outfit.json'),
  JSON.stringify(
    {
      format: 'jgenesis-outfit',
      version: 1,
      characterId: character.characterId,
      slots: [],
      note: 'ARC-07 為單一蒙皮網格、無獨立服裝件；服裝應以 Body/Head/Hair/Top/Bottom/Shoes/Accessories 等槽位交付獨立網格與綁定骨架名稱。',
    },
    null,
    2
  )
);

writeFileSync(
  join(outDir, 'landmarks.json'),
  JSON.stringify(
    {
      format: 'jgenesis-landmarks',
      version: 1,
      characterId: character.characterId,
      space: 'model-rest-world',
      landmarks: [
        { id: 'crown', source: 'mesh-extreme', position: crown },
        { id: 'headJoint', source: 'joint', position: jointPos('head') },
        { id: 'pelvis', source: 'joint', position: jointPos('pelvis') },
        { id: 'shoulder_l', source: 'joint', position: jointPos('upperarm_l') },
        { id: 'shoulder_r', source: 'joint', position: jointPos('upperarm_r') },
        { id: 'handTip_l', source: 'joint', position: jointPos('middle_03_l') },
        { id: 'handTip_r', source: 'joint', position: jointPos('middle_03_r') },
        { id: 'footBall_l', source: 'joint', position: jointPos('ball_l') },
        { id: 'footBall_r', source: 'joint', position: jointPos('ball_r') },
      ],
    },
    null,
    2
  )
);

writeFileSync(
  join(outDir, 'capabilities.json'),
  JSON.stringify(
    {
      format: 'jgenesis-capabilities',
      version: 1,
      characterId: character.characterId,
      grade: 'A',
      triangleCount: totalTris,
      capabilities: [
        { id: 'mesh', status: 'full' },
        { id: 'skeleton', status: 'full' },
        { id: 'pose', status: 'full' },
        { id: 'proportions', status: 'full' },
        { id: 'localSculpt', status: 'full' },
        { id: 'morphTargets', status: 'partial', note: '模型不含 morph targets' },
        { id: 'materials', status: 'full' },
        { id: 'animation', status: 'unsupported', note: '模型不含動畫片段；播放器列後續階段' },
        { id: 'exchangeData', status: 'full', note: '本範例包即交換資料' },
      ],
    },
    null,
    2
  )
);

console.log(`examples/arc07 written from ${glbPath}: ${jointNames.length} bones, ${totalTris} tris, ${regions.length} regions, sha256 ${sha256.slice(0, 12)}…`);
