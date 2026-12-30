import * as THREE from 'three';
import type { HairStyleId } from './types';

export interface HairStyleMeta {
  id: HairStyleId;
  name: string;
  description: string;
}

export const HAIR_STYLE_CATALOG: readonly HairStyleMeta[] = [
  { id: 'short-crisp', name: '俐落短髮', description: '清爽層次短剪與俐落斜拂前額瀏海' },
  { id: 'short-natural', name: '自然短髮', description: '柔和蓬鬆空氣感與自然額線碎瀏海' },
  { id: 'side-part', name: '側分短髮', description: '三七側分流暢髮流與斜掠大瀏海' },
  { id: 'textured-fluffy', name: '蓬鬆碎髮', description: '立體動感層次碎束與修飾鬢角' },
  { id: 'medium-layered', name: '中長髮', description: '及肩柔順層次內扣與臉側修飾長束' },
  { id: 'long-flowing', name: '長髮', description: '過肩垂墜分層長髮與柔美空氣瀏海' },
  { id: 'ren-layered', name: 'REN 層次短髮', description: 'JG-M001 REN 專屬：分束瀏海落至眉線、髮旋髮流、覆耳側束與漸短頸後' },
];

export interface SkullFitMetrics {
  /** Center of cranium relative to head bone origin (in meters) */
  center: THREE.Vector3;
  /** Radii of cranium ellipsoid (rx, ry, rz) in meters */
  rx: number;
  ry: number;
  rz: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic PRNG (mulberry32): fixed-seed strand jitter so sculpted hair is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a sleek beveled V-profile volumetric hair ribbon along a 3D Catmull-Rom curve
 * with smooth tapered ends and root-to-tip tonal shading vertex colors.
 */
function appendHairRibbon(
  points: THREE.Vector3[],
  widthMax: number,
  thickMax: number,
  skullCenter: THREE.Vector3,
  rootShade: number,
  tipShade: number,
  outPos: number[],
  outNorm: number[],
  outCol: number[],
  outIdx: number[],
  segments = 11,
  tipSpan = 0.4,
  tipPow = 0.78
): void {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
  const startVert = outPos.length / 3;
  const ringStride = 5;

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const outDir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const vNrm = new THREE.Vector3();

  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();

    outDir.copy(pt).sub(skullCenter);
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 1, 0);
    outDir.addScaledVector(tan, -outDir.dot(tan));
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, 1);
    outDir.normalize();
    side.crossVectors(tan, outDir).normalize();

    const rootTaper = Math.pow(clamp(t / 0.14, 0.35, 1), 0.65);
    const tipTaper = Math.pow(clamp((1 - t) / tipSpan, 0, 1), tipPow);
    const w = widthMax * rootTaper * tipTaper;
    const th = thickMax * rootTaper * Math.max(0.12, tipTaper);

    const midLift = Math.sin(t * Math.PI) * 0.14;
    const shadeBase = rootShade + (tipShade - rootShade) * t + midLift;

    const profile: Array<[number, number, number]> = [
      [-1.0, -0.22, 0.80],
      [-0.48, 0.60, 0.96],
      [0.0, 1.0, 1.08],
      [0.48, 0.60, 0.96],
      [1.0, -0.22, 0.80],
    ];
    for (let k = 0; k < ringStride; k++) {
      const [pu, pv, colMul] = profile[k];
      vPos.copy(pt).addScaledVector(side, pu * w).addScaledVector(outDir, pv * th);
      vNrm.copy(outDir).multiplyScalar(0.86).addScaledVector(side, pu * 0.50).normalize();
      outPos.push(vPos.x, vPos.y, vPos.z);
      outNorm.push(vNrm.x, vNrm.y, vNrm.z);
      const c = clamp(shadeBase * colMul, 0.36, 1.24);
      outCol.push(c, c, c);
    }
  }

  for (let s = 0; s < segments; s++) {
    const r0 = startVert + s * ringStride;
    const r1 = r0 + ringStride;
    for (let k = 0; k < ringStride - 1; k++) {
      const a = r0 + k, b = r0 + k + 1, c = r1 + k, d = r1 + k + 1;
      outIdx.push(a, c, b, b, c, d);
    }
  }
}

/**
 * Full Anatomical Contoured Base Hair Shell:
 * Covers the REAL human hairline smoothly — forehead hairline, temple sideburn dip in front
 * of ears, clean ear arch, and full back-of-head wrap ALL THE WAY DOWN to the nape of the neck!
 * Eliminates the floating bowl-cap / bald-back-of-head defect completely.
 */
function appendBaseHairShell(
  fit: SkullFitMetrics,
  loftScale: number,
  napeDropRad: number,
  sideburnDropRad: number,
  foreheadRad: number,
  clumpAmp: number,
  outPos: number[],
  outNorm: number[],
  outCol: number[],
  outIdx: number[]
): void {
  const startVert = outPos.length / 3;
  const uSegs = 40;
  const vSegs = 16;
  const c = fit.center;

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs; // 0 = crown top, 1 = hairline rim
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const theta = u * Math.PI * 2; // 0 = +Z front, +PI/2 = +X left, PI = -Z back
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const absSin = Math.abs(sinT);
      const aTheta = Math.acos(clamp(cosT, -1, 1)); // 0 (front) .. PI (back)

      // Exact anatomical hairline phi(theta) from crown (+Y):
      // - Front forehead (aTheta 0..0.8): foreheadRad (~0.98)
      // - Temple / Sideburn in front of ear (aTheta ~1.18): dips to sideburnDropRad (~1.42)
      // - Over-ear arch (aTheta ~1.55): lifts cleanly to ~1.22 so ears stay visible & natural
      // - Behind ear & Back of head (aTheta 1.85..PI): sweeps smoothly down to napeDropRad (~1.96!)
      const frontW = 1 - smoothstep(0.55, 1.05, aTheta);
      const sideburnBump = Math.exp(-Math.pow((aTheta - 1.15) / 0.17, 2));
      const earArchCut = Math.exp(-Math.pow((aTheta - 1.54) / 0.22, 2));
      const backW = smoothstep(1.62, 2.25, aTheta);

      let maxPhi =
        foreheadRad * frontW +
        1.32 * (1 - frontW - backW) +
        napeDropRad * backW +
        sideburnBump * (sideburnDropRad - 1.32) -
        earArchCut * 0.16;

      // Subtle center-nape taper so back hairline isn't a stiff straight ruler
      maxPhi += Math.cos(aTheta * 3) * 0.03 * backW;

      const effPhi = v * maxPhi;
      const sp = Math.sin(effPhi);
      const cp = Math.cos(effPhi);

      // Sculpted hair clump ridges + natural crown volume tapering flush toward hairline rim!
      const rimTaper = 1 - smoothstep(0.74, 1.0, v);
      const clump = Math.sin(theta * 14 + v * 1.4) * clumpAmp * sp * rimTaper;
      const crownFull = 1.045 + (loftScale - 1.045) * Math.sin(v * Math.PI * 0.72) * (0.72 + 0.28 * (1 - frontW * 0.4));
      const backLoft = backW * 0.055 * Math.sin(v * Math.PI * 0.85);
      const rBoost = crownFull + backLoft + clump;
      // Tuck hairline edge right onto the scalp so zero floating gap!
      const finalR = 1.018 + (rBoost - 1.018) * (0.28 + 0.72 * rimTaper);

      const px = c.x + sinT * sp * fit.rx * finalR;
      const py = c.y + cp * fit.ry * (1.035 + (loftScale - 1.035) * Math.max(0, cp) * 0.75);
      // Slight inward taper at nape neck contour when effPhi > PI/2
      const napeTuck = effPhi > 1.55 ? (effPhi - 1.55) * 0.020 * backW : 0;
      const pz = c.z + cosT * sp * fit.rz * finalR + napeTuck;

      const nx = sinT * sp;
      const ny = cp;
      const nz = cosT * sp;
      const nl = Math.hypot(nx, ny, nz) || 1;
      outPos.push(px, py, pz);
      outNorm.push(nx / nl, ny / nl, nz / nl);

      // Richer depth near roots/nape, clean mid-crown sheen
      const shade = 0.60 + 0.26 * Math.sin(v * Math.PI * 0.78) + 0.06 * absSin + clump * 1.5;
      const cs = clamp(shade, 0.46, 1.04);
      outCol.push(cs, cs, cs);
    }
  }

  const stride = uSegs + 1;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = startVert + iv * stride + iu;
      const b = a + 1;
      const cIdx = a + stride;
      const d = cIdx + 1;
      outIdx.push(a, cIdx, b, b, cIdx, d);
    }
  }
}

/**
 * JG-M001 REN （蓮） signature hairstyle — black mid-short layered cut.
 * Built from ~190 narrow individually-parameterised ribbons (the 6 generic styles use ~90
 * wider ones): separated fringe strands of uneven length falling to the brow line, side
 * locks covering the upper half of the ears, a readable crown-whorl swirl, front-top hero
 * spikes, and a jagged tapered nape. Every per-strand length / angle / loft jitter comes
 * from a fixed-seed PRNG, so the geometry is fully reproducible across builds & devices.
 */
function buildRenLayeredGeometry(fit: SkullFitMetrics): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rng = mulberry32(0x4a474d31); // fixed seed ('JGM1') — do not change: REN's hair must be reproducible

  const c = fit.center;
  const rx = fit.rx;
  const ry = fit.ry;
  const rz = fit.rz;

  const skullPt = (theta: number, phi: number, loft = 1.08, dropY = 0, pushZ = 0, pushX = 0): THREE.Vector3 => {
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    return new THREE.Vector3(
      c.x + Math.sin(theta) * sp * rx * loft + pushX,
      c.y + cp * ry * loft - dropY,
      c.z + Math.cos(theta) * sp * rz * loft + pushZ
    );
  };

  const SHELL_LOFT = 1.085;

  // 1. Anatomical base shell — kept SHORT (nape rim 1.82 vs 1.92+ on generic styles) so it
  //    only serves as the dark under-layer: the visible silhouette is formed by the strand
  //    tips below, never by the shell's own rim.
  appendBaseHairShell(fit, SHELL_LOFT, 1.82, 1.5, 0.94, 0.0035, pos, norm, col, idx);

  // 2. Back & side layered locks — 3 loft layers of fine strands with tangential drift
  //    (strands flow, not parallel stripes) and wide seeded length scatter: longest at
  //    centre-back with jagged nape points past the shell rim, shortened over the ears
  //    (tips end mid-ear, upper ear covered), stepped shorter per outer layer.
  const layerCounts = [48, 42, 34];
  for (let layer = 0; layer < 3; layer++) {
    const count = layerCounts[layer];
    const layerLoft = SHELL_LOFT + 0.012 + layer * 0.02;
    for (let i = 0; i < count; i++) {
      const frac = i / (count - 1);
      const theta = Math.PI * (0.3 + frac * 1.4) + (rng() - 0.5) * 0.035;
      const centerBack = Math.max(0, -Math.cos(theta));
      const earW = Math.abs(Math.sin(theta));
      const endPhi =
        1.86 + centerBack * 0.13 - earW * 0.2 + (rng() - 0.5) * 0.16 - layer * 0.05;
      const drift = (rng() - 0.5) * 0.12 - Math.sin(theta) * 0.04;
      const p0 = skullPt(theta, 0.16 + layer * 0.08, 1.03);
      const p1 = skullPt(theta + drift * 0.3, 0.74, layerLoft + (rng() - 0.5) * 0.012);
      const p2 = skullPt(theta + drift * 0.7, 1.26, layerLoft + 0.01);
      const napeDrop = centerBack * (0.006 + rng() * 0.013) * (layer === 0 ? 1 : 0.3);
      const p3 = skullPt(theta + drift, endPhi, 1.03 + layer * 0.012, napeDrop);
      appendHairRibbon([p0, p1, p2, p3], 0.0125, 0.0052, c, 0.66 + layer * 0.06, 0.92 + layer * 0.05, pos, norm, col, idx, 10, 0.22, 0.85);
    }
  }

  // 3. Separated fringe — 28 narrow strands that hug the forehead ellipsoid all the
  //    way to their tips. EVERY control point is generated on the skull surface
  //    (skullPt only — no dropY / pushZ): a straight-down drop or forward push leaves
  //    the curved forehead surface and leaves the tip floating in front of the eyes,
  //    which was the v1 defect. Length comes from ONE seeded draw per strand (lenR)
  //    skewed short (pow 1.6): most tips end on the lower forehead and a few long
  //    points break the line just above the brow — never a straight shelf, and the
  //    longest tip (phi 1.30) still stops above the brow line. Sweep is a moderate
  //    shared drift to the character's left, stronger for right-side strands.
  const bangCount = 28;
  for (let i = 0; i < bangCount; i++) {
    const u = (i / (bangCount - 1)) * 2 - 1; // -1 (right) .. +1 (left)
    const theta = u * 1.16 + (rng() - 0.5) * 0.03;
    const sweep = 0.2 + (u < -0.3 ? 0.08 : u > 0.6 ? -0.08 : 0) + (rng() - 0.5) * 0.12;
    const lenR = rng();
    const tipPhi = 1.13 + Math.pow(lenR, 1.6) * 0.17;
    const p0 = skullPt(theta * 0.55, 0.16, SHELL_LOFT - 0.012);
    const p1 = skullPt(theta + sweep * 0.35, 0.56, SHELL_LOFT + 0.014);
    const p2 = skullPt(theta + sweep * 0.72, tipPhi * 0.74, 1.062);
    const p3 = skullPt(theta + sweep, tipPhi, 1.034);
    appendHairRibbon([p0, p1, p2, p3], 0.0085, 0.005, c, 0.68, 0.95, pos, norm, col, idx, 12, 0.24, 0.85);
  }

  // 4. Crown whorl swirl — strands radiate from the crown with a GENTLE consistent
  //    tangential sweep (0.26–0.36 rad): enough to read as a whorl flow, small enough
  //    that neighbouring strands stay near-parallel instead of crossing into the
  //    woven / braided highlight pattern the v1 top view showed.
  for (let i = 0; i < 16; i++) {
    const baseTheta = (i / 16) * Math.PI * 2 + 0.35;
    const swirl = 0.26 + rng() * 0.1;
    // Front-ending swirl strands stop higher (phi ~0.60) so they texture the crown
    // without banding across the upper forehead; side/back strands run full length.
    const endPhi = 0.88 - 0.28 * Math.max(0, Math.cos(baseTheta + swirl));
    const p0 = skullPt(baseTheta, 0.1, 1.035);
    const p1 = skullPt(baseTheta + swirl * 0.4, 0.38, SHELL_LOFT + 0.03);
    const p2 = skullPt(baseTheta + swirl * 0.75, 0.66, SHELL_LOFT + 0.018);
    const p3 = skullPt(baseTheta + swirl, endPhi, SHELL_LOFT - 0.008);
    appendHairRibbon([p0, p1, p2, p3], 0.0115, 0.0052, c, 0.7, 0.97, pos, norm, col, idx, 9, 0.25, 0.85);
  }

  // 5. Top strands — longer strands over the front crown flowing in ONE consistent
  //    direction (same drift sign and size as the whorl sweep, lying flatter): they
  //    texture the top as parallel flow instead of flicking up-forward into crossed
  //    spikes that read as braiding.
  for (let i = 0; i < 7; i++) {
    const theta = -0.9 + i * 0.3 + (rng() - 0.5) * 0.07;
    const lift = 0.004 + rng() * 0.005;
    const p0 = skullPt(theta, 0.22, 1.04);
    const p1 = skullPt(theta + 0.06, 0.48, SHELL_LOFT + 0.028);
    const p2 = skullPt(theta + 0.12, 0.7, SHELL_LOFT + 0.03, -lift * 0.4, 0.002);
    const p3 = skullPt(theta + 0.18, 0.9, SHELL_LOFT + 0.008, -lift, 0.003);
    appendHairRibbon([p0, p1, p2, p3], 0.0105, 0.0052, c, 0.72, 0.99, pos, norm, col, idx, 9, 0.25, 0.85);
  }

  // 6. Sideburn & ear-frame locks — strands in front of the ear fall to mid-ear; strands
  //    behind the ear frame its back edge. Together with the shortened over-ear locks of
  //    section 2, the ear's upper half is covered and its lower half stays visible.
  for (const s of [1, -1]) {
    for (let i = 0; i < 5; i++) {
      const theta = s * (1.06 + i * 0.075) + (rng() - 0.5) * 0.02;
      const endPhi = 1.52 + rng() * 0.09;
      const p0 = skullPt(theta, 0.42, 1.035);
      const p1 = skullPt(theta + s * 0.03, 0.92, SHELL_LOFT + 0.012);
      const p2 = skullPt(theta + s * 0.05, 1.3, SHELL_LOFT + 0.004, 0.001, 0.001);
      const p3 = skullPt(theta + s * 0.06, endPhi, 1.04, 0.003, 0.001);
      appendHairRibbon([p0, p1, p2, p3], 0.0115, 0.005, c, 0.67, 0.93, pos, norm, col, idx, 10, 0.2, 0.85);
    }
    for (let i = 0; i < 4; i++) {
      const theta = s * (1.8 + i * 0.09) + (rng() - 0.5) * 0.02;
      const endPhi = 1.68 + rng() * 0.08;
      const p0 = skullPt(theta, 0.4, 1.035);
      const p1 = skullPt(theta + s * 0.02, 0.94, SHELL_LOFT + 0.012);
      const p2 = skullPt(theta + s * 0.04, 1.34, SHELL_LOFT + 0.004, 0);
      const p3 = skullPt(theta + s * 0.05, endPhi, 1.038, 0.002);
      appendHairRibbon([p0, p1, p2, p3], 0.0115, 0.005, c, 0.67, 0.93, pos, norm, col, idx, 10, 0.2, 0.85);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an original sculpted 3D BufferGeometry for any of the 7 hairstyles,
 * precisely conformed to the active prototype's cranium (in head-bone local coordinates).
 */
export function buildSculptedHairstyleGeometry(
  styleId: HairStyleId,
  fit: SkullFitMetrics
): THREE.BufferGeometry {
  if (styleId === 'ren-layered') return buildRenLayeredGeometry(fit);
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const c = fit.center;
  const rx = fit.rx;
  const ry = fit.ry;
  const rz = fit.rz;

  const skullPt = (theta: number, phi: number, loft = 1.08, dropY = 0, pushZ = 0, pushX = 0): THREE.Vector3 => {
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    return new THREE.Vector3(
      c.x + Math.sin(theta) * sp * rx * loft + pushX,
      c.y + cp * ry * loft - dropY,
      c.z + Math.cos(theta) * sp * rz * loft + pushZ
    );
  };

  const isLong = styleId === 'long-flowing';
  const isMedium = styleId === 'medium-layered';
  const isSidePart = styleId === 'side-part';
  const isFluffy = styleId === 'textured-fluffy';
  const isNatural = styleId === 'short-natural';

  // 1. Full anatomical base hair shell (covers temples, sideburns & full back down to nape!)
  const shellLoft = isFluffy ? 1.15 : isSidePart ? 1.12 : isNatural ? 1.12 : isLong ? 1.11 : isMedium ? 1.12 : 1.10;
  const napeRad = isLong ? 2.02 : isMedium ? 2.00 : isFluffy ? 1.98 : isNatural ? 1.96 : 1.92;
  const sideburnRad = isFluffy ? 1.54 : isMedium || isLong ? 1.50 : 1.46;
  const foreheadRad = isLong || isMedium ? 1.02 : 0.96;
  appendBaseHairShell(fit, shellLoft, napeRad, sideburnRad, foreheadRad, isFluffy ? 0.022 : 0.012, pos, norm, col, idx);

  // 2. Back & Side Layered Sculpted Locks (cohesive overlapping silhouette, smooth layered ends!)
  const backCount = isLong ? 38 : isMedium ? 34 : 26;
  for (let layer = 0; layer < 2; layer++) {
    const layerLoft = shellLoft + 0.015 + layer * 0.024;
    const count = layer === 0 ? backCount : Math.floor(backCount * 0.78);
    for (let i = 0; i < count; i++) {
      const frac = i / Math.max(1, count - 1);
      // Full sweep from right temple (0.36*PI) around back (PI) to left temple (1.64*PI)
      const theta = Math.PI * 0.36 + frac * Math.PI * 1.28;
      const isCenterBack = Math.max(0, -Math.cos(theta));
      const sideSign = Math.sin(theta) >= 0 ? 1 : -1;
      const jitter = Math.sin(i * 3.7 + layer * 1.9);

      const p0 = skullPt(theta + jitter * 0.02, 0.14 + layer * 0.10, 1.03);
      const p1 = skullPt(theta + jitter * 0.03, 0.72, layerLoft + 0.014 * Math.abs(jitter));

      let pts: THREE.Vector3[];
      if (isLong) {
        // Cohesive silky flowing cascade with gentle natural length curve (minimal jagged sawtooth!)
        const dropLen = 0.27 + isCenterBack * 0.065 + jitter * 0.010;
        const flareOut = 0.016 + (1 - isCenterBack) * 0.014;
        const p2 = skullPt(theta, 1.32, layerLoft + 0.018, 0.022, -0.008);
        const p3 = new THREE.Vector3(
          p2.x + sideSign * flareOut * (1 - isCenterBack * 0.55) + jitter * 0.004,
          p2.y - dropLen * 0.52,
          p2.z - 0.016 * isCenterBack + (1 - isCenterBack) * 0.010
        );
        const p4 = new THREE.Vector3(
          p3.x + sideSign * 0.004 * (1 - isCenterBack * 0.65),
          p2.y - dropLen,
          p3.z - 0.008 * isCenterBack + Math.cos(i * 1.5) * 0.004
        );
        pts = [p0, p1, p2, p3, p4];
      } else if (isMedium) {
        // Sleek layered shoulder bob curving smoothly inward along jawline & neck (cohesive hem!)
        const dropLen = 0.138 + isCenterBack * 0.024 + jitter * 0.006;
        const p2 = skullPt(theta, 1.30, layerLoft + 0.018, 0.018);
        const p3 = new THREE.Vector3(
          p2.x + sideSign * 0.012 * (1 - isCenterBack * 0.65),
          p2.y - dropLen * 0.58,
          p2.z + (1 - isCenterBack) * 0.012
        );
        const p4 = new THREE.Vector3(
          p3.x - sideSign * 0.015 * (1 - isCenterBack * 0.55),
          p2.y - dropLen,
          p3.z + (1 - isCenterBack) * 0.010
        );
        pts = [p0, p1, p2, p3, p4];
      } else {
        // Short haircuts: smooth contoured locks wrapping ALL the way down to nape & behind ears!
        const endPhi = (isFluffy ? 1.88 : isNatural ? 1.84 : 1.78) + isCenterBack * 0.14 + jitter * 0.04;
        const flare = isFluffy ? 0.036 : isNatural ? 0.018 : 0.008;
        const p2 = skullPt(theta + jitter * 0.02, 1.24, layerLoft + flare * 0.4);
        const p3 = skullPt(theta + jitter * 0.03, endPhi, 1.035 + flare * (layer === 1 ? 0.9 : 0.3), isFluffy ? 0.008 : 0.003);
        pts = [p0, p1, p2, p3];
      }

      const w = isLong ? 0.026 : isMedium ? 0.025 : isFluffy ? 0.019 : 0.021;
      const th = isFluffy ? 0.0078 : 0.0062;
      appendHairRibbon(pts, w, th, c, 0.68 + layer * 0.07, 0.94 + layer * 0.08, pos, norm, col, idx, pts.length > 4 ? 14 : 10);
    }
  }

  // 3. Flush Sculpted Forehead Bangs & Face-Framing Side Locks (ZERO forehead shelf, ZERO eye poke!)
  const bangCount = isFluffy ? 15 : isLong || isMedium ? 16 : 14;
  for (let i = 0; i < bangCount; i++) {
    const u = (i / (bangCount - 1)) * 2 - 1; // -1 (right) .. +1 (left)
    const absU = Math.abs(u);
    const theta = u * 1.14;
    const jitter = Math.sin(i * 4.1);
    const bangLoft = shellLoft + 0.010; // flush with base shell -> NO protruding forehead shelf!
    let pts: THREE.Vector3[];

    if (isSidePart) {
      // Stylish 3:7 side-part sweeping lush bang smoothly across forehead (natural soft parting, no harsh V-cutout!)
      const partU = 0.48;
      const dir = u < partU ? -1 : 1;
      const distPart = Math.abs(u - partU);
      const startTheta = partU * 0.65 + (u - partU) * 0.58;
      const sweepAmt = dir === -1 ? 0.22 * (1 - distPart * 0.25) : 0.14;
      const p0 = skullPt(startTheta, 0.18, shellLoft - 0.01);
      const p1 = skullPt(theta + dir * sweepAmt * 0.35, 0.58, bangLoft + 0.012);
      const p2 = skullPt(theta + dir * sweepAmt * 0.72, 0.94, bangLoft + 0.004, 0.006, 0.006);
      const p3 = skullPt(
        theta + dir * sweepAmt,
        1.10 + absU * 0.22,
        1.05,
        0.012 + absU * 0.024 + (dir === -1 ? 0.010 : 0.004),
        0.005
      );
      pts = [p0, p1, p2, p3];
    } else if (isLong || isMedium) {
      // Seamless flowing curtain bangs + graceful cheekbone-framing side locks (NEVER blocks eyes!)
      const sideSign = u >= 0 ? 1 : -1;
      const isCenterBangs = absU < 0.52;
      if (isCenterBangs) {
        // Soft parted curtain bangs arching gracefully from forehead center outward toward the temples!
        const tC = absU / 0.52; // 0 at center part -> 1 at outer brow/temple
        const sweep = sideSign * (0.14 + tC * 0.26);
        const p0 = skullPt(theta * 0.28, 0.16, shellLoft - 0.01);
        const p1 = skullPt(theta * 0.65 + sweep * 0.45, 0.58, bangLoft + 0.005);
        const p2 = skullPt(theta * 0.88 + sweep * 0.85, 0.94 + tC * 0.12, bangLoft + 0.003, 0.008 + tC * 0.014, 0.006);
        const bangDrop = 0.018 + tC * 0.034 + Math.abs(jitter) * 0.004;
        const p3 = skullPt(theta * 0.95 + sweep * 1.15, 1.10 + tC * 0.24, 1.055, bangDrop, 0.005, sideSign * tC * 0.008);
        pts = [p0, p1, p2, p3];
      } else {
        // Sleek face-framing side tendrils positioned cleanly OUTSIDE eye outer corners, hugging cheekbones & jaw
        const cheekDrop = isLong ? 0.18 : 0.125;
        const outTheta = sideSign * (0.86 + (absU - 0.52) * 0.72);
        const p0 = skullPt(outTheta * 0.55, 0.18, shellLoft - 0.01);
        const p1 = skullPt(outTheta * 0.88, 0.64, bangLoft + 0.012);
        const p2 = skullPt(outTheta * 1.02, 1.12, bangLoft + 0.010, cheekDrop * 0.34, 0.004, sideSign * 0.010);
        const p3 = new THREE.Vector3(
          p2.x + sideSign * (isLong ? 0.008 : -0.004),
          p2.y - cheekDrop * 0.72,
          p2.z + 0.004
        );
        pts = [p0, p1, p2, p3];
      }
    } else if (isFluffy) {
      // Dynamic multi-length tousled fringe + textured sideburns (clears eyelids cleanly!)
      const lenJit = 0.008 * Math.sin(i * 2.9);
      const sideSweep = (u >= 0 ? 1 : -1) * 0.09 + 0.06;
      const p0 = skullPt(theta * 0.58, 0.14, shellLoft - 0.01);
      const p1 = skullPt(theta + sideSweep * 0.3, 0.56, bangLoft + 0.035);
      const p2 = skullPt(theta + sideSweep * 0.7, 0.90, bangLoft + 0.018, 0.006, 0.009);
      const p3 = skullPt(theta + sideSweep, 1.06 + absU * 0.26, 1.065, 0.015 + lenJit + absU * 0.026, 0.007);
      pts = [p0, p1, p2, p3];
    } else if (isNatural) {
      // Soft natural feathered bangs with gentle sweep (stays cleanly above eyes!)
      const sweep = 0.13 + jitter * 0.03;
      const p0 = skullPt(theta * 0.58, 0.18, shellLoft - 0.01);
      const p1 = skullPt(theta + sweep * 0.35, 0.58, bangLoft + 0.014);
      const p2 = skullPt(theta + sweep * 0.75, 0.90, bangLoft + 0.004, 0.005, 0.006);
      const p3 = skullPt(theta + sweep, 1.04 + absU * 0.28, 1.045, 0.012 + absU * 0.024 + Math.abs(jitter) * 0.004, 0.005);
      pts = [p0, p1, p2, p3];
    } else {
      // short-crisp: Clean stylish angled hero fringe — strictly clears eyebrows/eyelids!
      const sweep = 0.16 + u * 0.04;
      const archDrop = 0.007 + (1 - absU) * 0.005 + absU * 0.026 + Math.abs(jitter) * 0.003;
      const p0 = skullPt(theta * 0.58, 0.20, shellLoft - 0.01);
      const p1 = skullPt(theta + sweep * 0.4, 0.56, bangLoft + 0.014);
      const p2 = skullPt(theta + sweep * 0.8, 0.86, bangLoft + 0.004, 0.003, 0.006);
      const p3 = skullPt(theta + sweep, 1.00 + absU * 0.30, 1.04, archDrop, 0.004);
      pts = [p0, p1, p2, p3];
    }

    const bw = isFluffy ? 0.016 : isLong || isMedium ? 0.021 : 0.0195;
    appendHairRibbon(pts, bw, 0.0055, c, 0.70, 0.96, pos, norm, col, idx, 10);
  }

  // 4. Subtle Top Crown Accent Locks (flush silhouette richness without bulky crown ridge)
  const topCount = isFluffy ? 10 : 7;
  for (let i = 0; i < topCount; i++) {
    const theta = (i / topCount) * Math.PI * 2 + 0.25;
    const p0 = skullPt(theta, 0.06, 1.04);
    const p1 = skullPt(theta + 0.15, 0.34, shellLoft + 0.032);
    const p2 = skullPt(theta + 0.26, 0.68, shellLoft + 0.016);
    const p3 = skullPt(theta + 0.34, 0.98, shellLoft - 0.01);
    appendHairRibbon([p0, p1, p2, p3], 0.018, 0.0052, c, 0.72, 0.98, pos, norm, col, idx, 9);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Estimates exact anatomical cranium ellipsoid in head-bone local space directly from Body rest vertices:
 * - center.y sits just above the eye line (real human cranium center!)
 * - center.y + ry === crown top (zero floating hair cap!)
 */
export function estimateSkullFitInHeadLocal(
  bodyMesh: THREE.SkinnedMesh,
  headBoneWorld: THREE.Vector3,
  eyeYWorld: number
): SkullFitMetrics {
  const pos = bodyMesh.geometry.getAttribute('position');
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < eyeYWorld - 0.01) continue;
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (y > maxY) maxY = y;
    // Measure cranium width & depth strictly above brow/ear level (excluding nose tip & ears!)
    if (y > eyeYWorld + 0.015) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxY)) {
    return { center: new THREE.Vector3(0, 0.055, -0.006), rx: 0.078, ry: 0.104, rz: 0.095 };
  }
  const skullCenterYWorld = eyeYWorld + 0.008;
  const cx = (minX + maxX) * 0.5 - headBoneWorld.x;
  const cy = skullCenterYWorld - headBoneWorld.y;
  const cz = (minZ + maxZ) * 0.5 - headBoneWorld.z - 0.004;
  const rx = clamp((maxX - minX) * 0.505, 0.068, 0.098);
  const ry = clamp(maxY - skullCenterYWorld, 0.088, 0.125);
  const rz = clamp((maxZ - minZ) * 0.505, 0.082, 0.118);
  return { center: new THREE.Vector3(cx, cy, cz), rx, ry, rz };
}
