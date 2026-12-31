import type { JModelDocument } from './types';

/**
 * .jcharacter package support (V2.0 Phase F): a ZIP archive (STORE method,
 * written and read by this dependency-free module) bundling the original
 * model binary with the full editable character document:
 *
 *   manifest.json   — format id, version, model hash, file map
 *   model.glb|gltf  — the ORIGINAL model binary (never the baked export)
 *   character.json  — JModelDocument incl. source + external edit state
 *
 * Importing a package restores the character with its proportions, local
 * sculpt, material overrides and calibration intact — editability is
 * preserved, unlike the baked GLB export.
 */

export const JCHARACTER_FORMAT = 'jcharacter';
export const JCHARACTER_VERSION = 1;

export interface JCharacterManifest {
  format: typeof JCHARACTER_FORMAT;
  version: number;
  app: 'J-Genesis';
  createdAt: string;
  modelFile: string;
  modelFormat: 'GLB' | 'GLTF';
  originalFileName: string;
  modelByteLength: number;
  modelSha256?: string;
  characterFile: 'character.json';
}

// ---------------------------------------------------------------------------
// CRC32 + minimal ZIP (STORE write; STORE/DEFLATE read)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // STORE
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, entry.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, entry.data.length, true);
    cen.setUint32(24, entry.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + entry.data.length;
  }
  let centralSize = 0;
  for (const c of central) centralSize += c.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const chunk of [...chunks, ...central, new Uint8Array(end.buffer)]) {
    out.set(chunk, p);
    p += chunk.length;
  }
  return out;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
  if (!DS) throw new Error('此環境不支援解壓縮（DecompressionStream 缺失）。');
  const stream = new DS('deflate-raw');
  const buf = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buf);
}

export async function readZip(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // Find End Of Central Directory.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/.jcharacter 封裝（找不到中央目錄）。');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 中央目錄損壞。');
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(data.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = data.subarray(start, start + compSize);
    if (method === 0) out.set(name, new Uint8Array(raw));
    else if (method === 8) out.set(name, await inflateRaw(raw));
    else throw new Error(`不支援的 ZIP 壓縮方式（method ${method}）。`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Package build / parse
// ---------------------------------------------------------------------------

async function sha256Hex(data: Uint8Array): Promise<string | undefined> {
  try {
    const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
    if (!subtle) return undefined;
    const digest = await subtle.digest('SHA-256', data as BufferSource);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

export async function buildJCharacterPackage(
  modelData: ArrayBuffer | Uint8Array,
  modelFormat: 'GLB' | 'GLTF',
  originalFileName: string,
  character: JModelDocument
): Promise<Uint8Array> {
  const modelBytes = modelData instanceof Uint8Array ? modelData : new Uint8Array(modelData);
  const modelFile = modelFormat === 'GLB' ? 'model.glb' : 'model.gltf';
  const manifest: JCharacterManifest = {
    format: JCHARACTER_FORMAT,
    version: JCHARACTER_VERSION,
    app: 'J-Genesis',
    createdAt: new Date().toISOString(),
    modelFile,
    modelFormat,
    originalFileName,
    modelByteLength: modelBytes.byteLength,
    modelSha256: await sha256Hex(modelBytes),
    characterFile: 'character.json',
  };
  const encoder = new TextEncoder();
  return createZip([
    { name: 'manifest.json', data: encoder.encode(JSON.stringify(manifest, null, 2)) },
    { name: modelFile, data: modelBytes },
    { name: 'character.json', data: encoder.encode(JSON.stringify(character, null, 2)) },
  ]);
}

export interface ParsedJCharacterPackage {
  manifest: JCharacterManifest;
  modelData: Uint8Array;
  character: JModelDocument;
}

export async function parseJCharacterPackage(data: Uint8Array): Promise<ParsedJCharacterPackage> {
  const files = await readZip(data);
  const manifestRaw = files.get('manifest.json');
  if (!manifestRaw) throw new Error('.jcharacter 封裝缺少 manifest.json。');
  const manifest = JSON.parse(new TextDecoder().decode(manifestRaw)) as JCharacterManifest;
  if (manifest.format !== JCHARACTER_FORMAT) throw new Error('此檔案不是 .jcharacter 封裝格式。');
  if (manifest.version > JCHARACTER_VERSION) {
    throw new Error(`.jcharacter 版本 ${manifest.version} 高於本程式支援的 ${JCHARACTER_VERSION}，請更新 J-Genesis。`);
  }
  const modelData = files.get(manifest.modelFile);
  if (!modelData) throw new Error(`.jcharacter 封裝缺少模型檔 ${manifest.modelFile}。`);
  if (modelData.byteLength !== manifest.modelByteLength) {
    throw new Error('模型檔大小與 manifest 不符，封裝可能已損壞。');
  }
  if (manifest.modelSha256) {
    const actual = await sha256Hex(modelData);
    if (actual && actual !== manifest.modelSha256) {
      throw new Error('模型檔 SHA-256 與 manifest 不符，封裝可能已損壞或被竄改。');
    }
  }
  const characterRaw = files.get(manifest.characterFile);
  if (!characterRaw) throw new Error('.jcharacter 封裝缺少 character.json。');
  const character = JSON.parse(new TextDecoder().decode(characterRaw)) as JModelDocument;
  if (!character || typeof character.characterName !== 'string') {
    throw new Error('character.json 內容不正確。');
  }
  return { manifest, modelData, character };
}
