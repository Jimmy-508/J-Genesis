import * as THREE from 'three';
import type { AdultAnatomyDomain, AdultAnatomyVariant } from './types';

/**
 * Adult Anatomy Module (ADULT_ANATOMY.md) — data, guards and geometry.
 *
 * Asset gate (spec §2): the official MPFB2 CC0 distribution contains NO
 * standalone pelvic anatomy component (its target library covers body-part
 * morphs only; the local source tree under assets/source/mpfb2/targets has
 * no such category), so per the spec's own fallback this module uses
 * clean-room procedural geometry: a neutral parametric volume form whose
 * shape is fully driven by the nine AdultAnatomyParams. It is a proportion /
 * volume reference for tailoring work — not a sculpted anatomical replica.
 *
 * The Body mesh is never modified; the component is an independent,
 * detachable mesh anchored to the pelvis bone.
 */

export const ADULT_TEMPLATE_IDS: ReadonlySet<string> = new Set([
  'jg-adult-male',
  'jg-adult-female',
  'jg-adult-demo',
  'jg-custom-human',
]);

export function isAdultTemplate(templateId: string | undefined | null): boolean {
  return typeof templateId === 'string' && ADULT_TEMPLATE_IDS.has(templateId);
}

export const ADULT_ANATOMY_PARAM_KEYS = [
  'overallScale',
  'lengthScale',
  'widthScale',
  'projectionDepth',
  'verticalOffset',
  'pitchAngle',
  'pelvicContour',
  'symmetryBias',
  'garmentCompression',
] as const;

export const ADULT_ANATOMY_PARAM_LABELS: Record<(typeof ADULT_ANATOMY_PARAM_KEYS)[number], string> = {
  overallScale: '整體解剖比例',
  lengthScale: '長度比例',
  widthScale: '寬度／周徑比例',
  projectionDepth: '前突／立體度',
  verticalOffset: '垂直位置微調',
  pitchAngle: '自然傾角',
  pelvicContour: '恥骨與骨盆銜接輪廓',
  symmetryBias: '細微自然不對稱',
  garmentCompression: '衣物覆蓋壓縮度',
};

const VARIANTS: readonly AdultAnatomyVariant[] = ['none', 'male-anatomy', 'female-anatomy', 'custom-proxy'];

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}
function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * Strict whitelist sanitize for the adultAnatomy domain (spec §8). Unknown
 * keys are dropped, every number is range-clamped, and a non-adult template
 * forces the module disabled with variant 'none' (adult-only guard).
 * Returns undefined when the raw value is not an object (field omitted).
 */
export function sanitizeAdultAnatomyDomain(raw: unknown, templateId: string | undefined): AdultAnatomyDomain | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const adult = isAdultTemplate(templateId);
  const paramsRaw = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  const params = {} as AdultAnatomyDomain['params'];
  for (const key of ADULT_ANATOMY_PARAM_KEYS) {
    params[key] = clampNum(paramsRaw[key], 0, 100, key === 'garmentCompression' ? 65 : 50);
  }
  const matRaw = (r.material && typeof r.material === 'object' ? r.material : {}) as Record<string, unknown>;
  const hairRaw = (r.pelvicHair && typeof r.pelvicHair === 'object' ? r.pelvicHair : {}) as Record<string, unknown>;
  const variantRaw = typeof r.variant === 'string' && (VARIANTS as readonly string[]).includes(r.variant)
    ? (r.variant as AdultAnatomyVariant)
    : 'none';
  return {
    version: 1,
    adultPrototypeOnly: true,
    enabled: adult ? boolOr(r.enabled, false) : false,
    variant: adult ? variantRaw : 'none',
    defaultGarmentCovered: boolOr(r.defaultGarmentCovered, true),
    params,
    material: {
      inheritBodySkin: boolOr(matRaw.inheritBodySkin, true),
      toneHueShift: clampNum(matRaw.toneHueShift, -15, 15, 0),
      toneSaturation: clampNum(matRaw.toneSaturation, -20, 20, 0),
      toneLightness: clampNum(matRaw.toneLightness, -20, 15, 0),
      roughness: clampNum(matRaw.roughness, 0, 100, 64),
      gloss: clampNum(matRaw.gloss, 0, 100, 22),
    },
    pelvicHair: {
      enabled: boolOr(hairRaw.enabled, false),
      styleId: typeof hairRaw.styleId === 'string' && hairRaw.styleId.length <= 40 ? hairRaw.styleId : 'natural',
      density: clampNum(hairRaw.density, 0, 100, 50),
      length: clampNum(hairRaw.length, 0, 100, 50),
      thickness: clampNum(hairRaw.thickness, 0, 100, 50),
      coverage: clampNum(hairRaw.coverage, 0, 100, 50),
      inheritHairColor: boolOr(hairRaw.inheritHairColor, true),
      customColor:
        typeof hairRaw.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(hairRaw.customColor)
          ? hairRaw.customColor
          : '#221c18',
    },
  };
}

/**
 * Coverage guard (spec §1.4 / §7.3): the component may only be visible when
 * the module is enabled, a real variant is selected, the template is an
 * adult prototype, AND the user has explicitly turned on the review view in
 * the module panel for this session. Everything else (startup, preset
 * switch, random generation, thumbnails, exports) renders covered.
 */
export function isAnatomyVisible(args: {
  domain: AdultAnatomyDomain | undefined;
  templateId: string | undefined;
  reviewViewOn: boolean;
}): boolean {
  const { domain, templateId, reviewViewOn } = args;
  if (!domain || !reviewViewOn) return false;
  if (!domain.enabled || domain.variant === 'none') return false;
  return isAdultTemplate(templateId);
}

// ---------------------------------------------------------------------------
// Procedural neutral geometry (clean-room). Built in pelvis-bone local space:
// +Z forward, +Y up, origin at the pelvic anchor (front-inferior pelvis).
// ---------------------------------------------------------------------------

export type AnatomyFormMode = 'full' | 'proxy';

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the neutral anatomy volume. Deterministic for identical params.
 * - male-anatomy / custom-proxy: a tapered form swept along a gently curved
 *   axis (ring lathe), flaring into the pelvis at its base (pelvicContour).
 * - female-anatomy: a low, wide mound (scaled half-ellipsoid shell).
 * - mode 'proxy': the garment tailoring proxy — the same volume compressed
 *   toward a smooth ellipsoid per garmentCompression (spec §6.1).
 * Returns null for variant 'none' (the closed Body pelvis is the base).
 */
export function buildAdultAnatomyGeometry(
  variant: AdultAnatomyVariant,
  params: AdultAnatomyDomain['params'],
  mode: AnatomyFormMode = 'full'
): THREE.BufferGeometry | null {
  if (variant === 'none') return null;
  const p = params;
  const s = (v: number) => (v - 50) / 50; // -1..1 around neutral
  const compression = mode === 'proxy' ? p.garmentCompression / 100 : 0;

  const positions: number[] = [];
  const indices: number[] = [];
  const pushRing = (center: THREE.Vector3, rx: number, ry: number, segs: number, squashBottom = 0) => {
    const start = positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      let x = Math.cos(a) * rx;
      let y = Math.sin(a) * ry;
      if (y < 0) y *= 1 - squashBottom * 0.4;
      positions.push(center.x + x, center.y + y, center.z);
    }
    return start;
  };
  const stitch = (a0: number, b0: number, segs: number) => {
    for (let i = 0; i < segs; i++) {
      indices.push(a0 + i, b0 + i, a0 + i + 1, a0 + i + 1, b0 + i, b0 + i + 1);
    }
  };

  if (variant === 'female-anatomy') {
    // Low wide mound: half-ellipsoid rings from base (pelvis) to crest.
    const segs = 20;
    const rings = 7;
    const baseRx = 0.036 * (1 + 0.35 * s(p.widthScale)) * (1 + 0.3 * s(p.overallScale));
    const baseRy = 0.030 * (1 + 0.3 * s(p.overallScale));
    const height = 0.020 * (1 + 0.45 * s(p.projectionDepth)) * (1 - 0.45 * compression);
    const yOff = -0.012 + 0.010 * s(p.verticalOffset);
    let prev = -1;
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const rr = Math.sin(Math.acos(1 - t)); // 0 -> 1 -> (cap)
      const rx = baseRx * Math.sqrt(Math.max(0.02, 1 - t * t)) * (0.55 + 0.45 * rr);
      const ry = baseRy * Math.sqrt(Math.max(0.02, 1 - t * t)) * (0.55 + 0.45 * rr);
      let z = height * (1 - Math.cos(t * Math.PI * 0.5)) * 0.9 * (1 - 0.3 * compression) - 0.004;
      if (compression > 0) z = Math.min(z, 0.004);
      const y = yOff - t * 0.012 + 0.006 * s(p.pelvicContour) * (1 - t);
      const start = pushRing(new THREE.Vector3(0.004 * s(p.symmetryBias) * t, y, z), rx, ry, segs);
      if (prev >= 0) stitch(prev, start, segs);
      prev = start;
    }
    // cap with a centre point
    const capIdx = positions.length / 3;
    positions.push(0.004 * s(p.symmetryBias), yOff - 0.012, height * 0.9 - 0.002);
    for (let i = 0; i < segs; i++) indices.push(prev + i, prev + i + 1, capIdx);
  } else {
    // Swept tapered form along a curved axis (male / custom-proxy).
    const segs = 18;
    const rings = 12;
    const length = 0.105 * (1 + 0.38 * s(p.lengthScale)) * (1 + 0.25 * s(p.overallScale)) * (1 - 0.65 * compression);
    const baseR = 0.0165 * (1 + 0.32 * s(p.widthScale)) * (1 + 0.28 * s(p.overallScale)) * (1 - 0.30 * compression);
    const pitch = THREE.MathUtils.degToRad(-38 + 26 * s(p.pitchAngle) + (mode === 'proxy' ? 14 : 0));
    const proj = 0.020 * s(p.projectionDepth);
    const yOff = -0.006 + 0.012 * s(p.verticalOffset);
    const flareBase = 1 + 0.55 * (p.pelvicContour / 100);
    const flare = 1 + (flareBase - 1) * (1 - 0.7 * compression);
    // Proxy form is pulled back toward the body so it stays inside the
    // garment envelope (tailoring support shape, spec §6.1).
    const zPull = 1 - 0.35 * compression;
    const zAlong = 0.55 * (1 - 0.75 * compression);
    const yAlong = 0.9 + 0.25 * compression;
    const rand = mulberry(0xaa11);
    const asym = 0.006 * s(p.symmetryBias);
    const asymPhase = rand() * Math.PI * 2;
    // Axis centre at parameter t — shared by the rings and the tip cap so
    // the cap can never drift back to the uncompressed full-form position.
    const axisPoint = (t: number): THREE.Vector3 => {
      const along = t * length;
      const cy = yOff - Math.sin(-pitch) * along * yAlong - 0.010 * t;
      let cz = 0.004 + (Math.cos(pitch) * along * zAlong + proj * t + 0.012 * t) * zPull;
      // Proxy: sink the base into the body so the flared root cannot poke
      // through the garment's front panel (support shape stays inside).
      if (compression > 0) cz -= 0.012 * compression * (1 - 0.6 * t);
      // Proxy hard envelope: the tailoring proxy represents the volume the
      // garment must accommodate; it never projects beyond the anchor plane
      // (+4mm), so it cannot cross the garment surface anywhere.
      if (compression > 0) cz = Math.min(cz, 0.004);
      // Proxy body-tracking: below the pubis the body's front surface (and
      // the garment over it) recedes behind the anchor plane, so the proxy
      // recedes with it instead of bridging straight down.
      if (compression > 0) cz -= 0.034 * compression * t;
      const cx = asym * Math.sin(t * 2.2 + asymPhase) * t;
      return new THREE.Vector3(cx, cy, cz);
    };
    let prev = -1;
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      // radius profile: flared base -> shaft -> rounded tip
      let rad = baseR * (t < 0.16 ? 1 + (flare - 1) * (1 - t / 0.16) : 1);
      if (t > 0.78) rad *= Math.sqrt(Math.max(0.05, 1 - ((t - 0.78) / 0.22) ** 2 * 0.92));
      const start = pushRing(axisPoint(t), rad, rad * 0.92, segs);
      if (prev >= 0) stitch(prev, start, segs);
      prev = start;
    }
    const tipIdx = positions.length / 3;
    const lastC = axisPoint(1);
    positions.push(lastC.x, lastC.y - 0.002, lastC.z + 0.002);
    for (let i = 0; i < segs; i++) indices.push(prev + i, prev + i + 1, tipIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Estimates the pelvic anchor (in pelvis-bone local space) from Body rest
 * geometry: centroid of the front-inferior pelvic surface vertices.
 * Falls back to a standard offset when the region cannot be isolated.
 */
export function estimatePelvisAnchorLocal(
  bodyPositions: Float32Array,
  pelvisBoneWorld: THREE.Vector3,
  worldToBoneLocal: THREE.Matrix4
): THREE.Vector3 {
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (let i = 0; i < bodyPositions.length / 3; i++) {
    const x = bodyPositions[i * 3];
    const y = bodyPositions[i * 3 + 1];
    const z = bodyPositions[i * 3 + 2];
    if (Math.abs(x) < 0.055 && y > pelvisBoneWorld.y - 0.055 && y < pelvisBoneWorld.y + 0.045 && z > 0.055) {
      sx += x; sy += y; sz += z; n++;
    }
  }
  if (n < 8) return new THREE.Vector3(0, -0.03, 0.075);
  const centroid = new THREE.Vector3(sx / n, sy / n, sz / n);
  return centroid.applyMatrix4(worldToBoneLocal);
}
