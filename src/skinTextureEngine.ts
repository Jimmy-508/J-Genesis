import * as THREE from 'three';
import type {
  AppearanceSettings,
  BodyHairSettings,
  EyebrowStyleId,
  FacialHairStyleId,
  TemplateManifest,
} from './types';
import {
  activateStrokes,
  generateBeardStrokes,
  generateBodyHairStrokes,
  paintHairStrokes,
  type BodyHairAnchorsPx,
} from './mangaHair';

/**
 * Measures body-hair anchor bands from the actual Body geometry (rest
 * pose): pec-mound centroid, shin front band and forearm band for the +x
 * side. The first body-hair pass guessed these in cylindrical space and
 * missed (sternum blob instead of pecs, arm band on the arm's side/back,
 * leg field wrapped 360°) — anchors are measured so chest hair lands on
 * the pecs, arm hair on the forearm front and leg hair on the shins.
 * Returns undefined when the geometry is unavailable (callers fall back
 * to the male-measured ratios in mangaHair.ts).
 */
function computeBodyHairAnchors(
  mesh: THREE.SkinnedMesh,
  lm: SkinLandmarks,
  S: number
): BodyHairAnchorsPx | undefined {
  const pos = mesh.geometry.getAttribute('position');
  const nor = mesh.geometry.getAttribute('normal');
  if (!pos || !nor) return undefined;
  const H = lm.height;
  interface Acc { sx: number; sy: number; sz: number; n: number; angles: number[] }
  const pick = (test: (x: number, y: number, z: number, nz: number) => boolean): Acc => {
    const acc: Acc = { sx: 0, sy: 0, sz: 0, n: 0, angles: [] };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (!test(x, y, z, nor.getZ(i))) continue;
      acc.sx += x;
      acc.sy += y;
      acc.sz += z;
      acc.n += 1;
      acc.angles.push(Math.atan2(x, z));
    }
    return acc;
  };
  const uOf = (x: number, z: number) => (0.5 + Math.atan2(x, z) / (Math.PI * 2)) * S;
  const bandOf = (acc: Acc): { u: number; half: number } | null => {
    if (acc.n < 12) return null;
    const sorted = acc.angles.slice().sort((a, b) => a - b);
    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    const halfAng = Math.max(0.1, ((q(0.8) - q(0.2)) / 2) * 1.5);
    return { u: uOf(acc.sx / acc.n, acc.sz / acc.n), half: (halfAng / (Math.PI * 2)) * S };
  };
  // Pec: restrict to the FRONT cluster of the chest band (within 25 mm of
  // the band's foremost surface). Without this the centroid slides to the
  // outer chest wall (measured 42° / u+120 px — hair landed on the ribs);
  // with it the centroid sits on the pec mound (33° / u+94 px, y 1.275 m).
  const pecBand = (x: number, y: number, z: number, nz: number) =>
    x > 0.02 && y > lm.chestY - 0.15 && y < lm.chestY + 0.11 && z >= 0.08 && nz >= 0.25;
  let pecZMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pecBand(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getZ(i))) {
      pecZMax = Math.max(pecZMax, pos.getZ(i));
    }
  }
  const pec = pick((x, y, z, nz) => pecBand(x, y, z, nz) && z >= pecZMax - 0.025);
  const shin = bandOf(pick((x, y, z, nz) => x > 0.03 && y > 0.09 && y < lm.kneeY + 0.03 && z >= 0.015 && nz >= 0.25));
  const fore = bandOf(pick((x, y, _z, nz) => x >= 0.18 && y > H * 0.54 && y < H * 0.66 && nz >= 0.12));
  if (pec.n < 12 || !shin || !fore) return undefined;
  return {
    pecU: uOf(pec.sx / pec.n, pec.sz / pec.n),
    pecY: pec.sy / pec.n,
    shinU: shin.u,
    shinHalfU: Math.min(S * 0.075, Math.max(S * 0.03, shin.half)),
    forearmU: fore.u,
    forearmHalfU: Math.min(S * 0.08, Math.max(S * 0.035, fore.half)),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  if (Math.abs(e1 - e0) < 1e-7) return x >= e1 ? 1 : 0;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(d: number, sigma: number): number {
  const s = d / Math.max(1e-5, sigma);
  return Math.exp(-0.5 * s * s);
}

export interface SkinLandmarks {
  height: number;
  headCenter: THREE.Vector3;
  eyeL: THREE.Vector3;
  eyeR: THREE.Vector3;
  noseTip: THREE.Vector3;
  mouthCenter: THREE.Vector3;
  chinPos: THREE.Vector3;
  neckY: number;
  shoulderY: number;
  chestY: number;
  waistY: number;
  pelvisY: number;
  kneeY: number;
  shHalfWidth: number;
}

/**
 * 100% Seam-Free 3D Rest-Projected Skin, Face, Eyebrow, Facial Hair, Body Hair
 * & Expressive 512px Eye Engine (Phase 3.5 & 3.7).
 *
 * Instead of painting onto hm08's non-split UV seams, projects:
 * 1. Dedicated 512x512 cylindrical-frontal Face Texture (10x sharper brows/lips/beards, 100% symmetric!)
 * 2. Clean 512x512 cylindrical Body Texture (clavicle/knee/shoulder warmth + 4 body hair zones)
 * 3. Expressive 512x512 Eye Iris Texture (limbal ring, radial iris fibers, upper-lid shadow, dual catchlights)
 */
export class SkinTextureEngine {
  private readonly faceSize: number;
  private readonly bodySize: number;
  private readonly lm: SkinLandmarks;
  private readonly isFemale: boolean;
  /** Exact cylindrical projection bounds shared with celShader.ts */
  readonly headCenterZ: number;
  readonly neckMidY: number;
  readonly headTopY: number;
  readonly bodyHeight: number;
  /** Exact angular positions of key facial landmarks in cylindrical face space */
  private readonly eyeAngleAbs: number;
  private readonly headRadiusApprox: number;
  /** Geometry-measured body-hair anchors (see computeBodyHairAnchors). */
  private readonly bodyAnchors: BodyHairAnchorsPx | undefined;

  private faceCanvas: HTMLCanvasElement | null = null;
  private faceTex: THREE.CanvasTexture | null = null;
  private bodyCanvas: HTMLCanvasElement | null = null;
  private bodyTex: THREE.CanvasTexture | null = null;
  private eyeTex: THREE.CanvasTexture | null = null;
  private lastFaceSig = '';
  private lastBodySig = '';
  private lastEyeSig = '';

  constructor(_bodyMesh: THREE.SkinnedMesh, lm: SkinLandmarks, manifest: TemplateManifest, size = 512) {
    this.faceSize = size;
    // Body texture raised 384 → 1024 (compact 768): at 384 the whole body
    // cylinder had ~0.22 px/mm vertically — too coarse for the manga solid-line
    // body-hair strokes to form clean shapes. 1024 gives ~0.59 px/mm, enough
    // for 10–16mm tapered ink strokes. The per-pixel base pass is signature-
    // cached, so the extra cost lands only when appearance actually changes.
    this.bodySize = size >= 512 ? 1024 : 768;
    this.lm = lm;
    this.isFemale = manifest.genderPreset === 'female';
    this.bodyHeight = lm.height;
    this.headCenterZ = lm.headCenter.z;
    this.neckMidY = lm.neckY - 0.015;
    this.headTopY = lm.height + 0.012;

    const eyeX = Math.max(0.024, (Math.abs(lm.eyeL.x) + Math.abs(lm.eyeR.x)) * 0.5);
    const eyeDz = Math.max(0.055, ((lm.eyeL.z + lm.eyeR.z) * 0.5) - this.headCenterZ);
    this.eyeAngleAbs = Math.atan2(eyeX, eyeDz);
    this.headRadiusApprox = Math.hypot(eyeX, eyeDz);
    this.bodyAnchors = computeBodyHairAnchors(_bodyMesh, lm, this.bodySize);
  }

  getProjectionBounds(): THREE.Vector4 {
    return new THREE.Vector4(this.headCenterZ, this.neckMidY, this.headTopY, this.bodyHeight);
  }

  private computeCalibratedSkinSrgb(app: AppearanceSettings): { sr: number; sg: number; sb: number } {
    const baseCol = new THREE.Color(app.skinHex);
    const hsl = { h: 0, s: 0, l: 0 };
    baseCol.getHSL(hsl);
    baseCol.setHSL(
      (hsl.h + (app.skinHueShift ?? 0) / 360 + 1) % 1,
      clamp(hsl.s + (app.skinSaturation ?? 0) / 100, 0.06, 0.84),
      clamp(hsl.l + (app.skinLightness ?? 0) / 100, 0.12, 0.85)
    );
    const tmp = baseCol.clone().convertLinearToSRGB();
    return { sr: tmp.r, sg: tmp.g, sb: tmp.b };
  }

  /**
   * Paints dedicated 512x512 seam-free cylindrical-frontal Face Albedo:
   * - Natural multi-zone facial skin warmth (cheeks, nose bridge, ears, chin depth, eye sockets, philtrum)
   * - Crisp upper-eyelid lashline & soft lower-lid contour
   * - Sculpted cupid's bow lips with soft rosy lip parting line
   * - Eyebrows are NOT painted here any more — solid ink geometry (toonBrows.ts)
   * - 5 Facial Hair / Beard Styles (none / stubble / mustache / goatee / fullBeard) — manga solid-line strokes
   */
  updateFaceTexture(app: AppearanceSettings): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const browStyle: EyebrowStyleId = app.eyebrowStyleId ?? (this.isFemale ? 'thin' : 'natural');
    const browDensity = app.eyebrowDensity ?? (this.isFemale ? 76 : 88);
    const facialStyle: FacialHairStyleId = app.facialHairStyleId ?? 'none';
    const facialColor = app.facialHairColor ?? app.hairColor;
    const facialDensity = app.facialHairDensity ?? 70;
    const facialLength = app.facialHairLength ?? 50;
    const colorVar = (app.skinColorVariation ?? 62) / 100;

    const sig = [
      app.skinHex, app.skinHueShift, app.skinSaturation, app.skinLightness,
      colorVar.toFixed(2), browStyle, app.eyebrowColor, browDensity,
      facialStyle, facialColor, facialDensity, facialLength,
    ].join('|');
    if (sig === this.lastFaceSig && this.faceTex) return this.faceTex;
    this.lastFaceSig = sig;

    const S = this.faceSize;
    if (!this.faceCanvas) {
      this.faceCanvas = document.createElement('canvas');
      this.faceCanvas.width = S;
      this.faceCanvas.height = S;
    }
    const ctx = this.faceCanvas.getContext('2d');
    if (!ctx) return null;

    const { sr, sg, sb } = this.computeCalibratedSkinSrgb(app);
    const beardC = new THREE.Color(facialColor).convertLinearToSRGB();

    // Harmonized subsurface blush & natural lip tone
    const blushR = clamp(sr * 1.05 + 0.06, 0, 1);
    const blushG = clamp(sg * 0.82, 0, 1);
    const blushB = clamp(sb * 0.83, 0, 1);

    const lipR = clamp(sr * 0.88 + (this.isFemale ? 0.08 : 0.025), 0, 1);
    const lipG = clamp(sg * (this.isFemale ? 0.56 : 0.68), 0, 1);
    const lipB = clamp(sb * (this.isFemale ? 0.59 : 0.69), 0, 1);

    const img = ctx.createImageData(S, S);
    const data = img.data;

    const lm = this.lm;
    const eyeY = (lm.eyeL.y + lm.eyeR.y) * 0.5;
    const noseY = lm.noseTip.y;
    const mouthY = lm.mouthCenter.y;
    const chinY = lm.chinPos.y;
    const eyeAng = this.eyeAngleAbs;
    const R = this.headRadiusApprox;

    const beardDen = clamp(facialDensity / 100, 0, 1);
    const beardLen = clamp(facialLength / 100, 0.1, 1);

    const ySpan = Math.max(0.08, this.headTopY - this.neckMidY);

    for (let py = 0; py < S; py++) {
      const v = (py + 0.5) / S;
      const y = this.headTopY - v * ySpan;
      const rowOff = py * S;

      for (let px = 0; px < S; px++) {
        const u = (px + 0.5) / S;
        const angle = (u - 0.5) * 2.25; // matches celShader.ts `0.5 + faceAngle / 2.25`
        const aAng = Math.abs(angle);
        // Arc-length lateral coordinate along face surface in meters (exact symmetry!)
        const sx = aAng * R;

        let r = sr, g = sg, b = sb;

        // ===== 1. MULTI-ZONE FACIAL SKIN WARMTH & SUBTLE SCULPTING DEPTH =====
        if (colorVar > 0.01) {
          // Warm rosy cheek, nose-tip/bridge, and ear blush
          const cheekM = gauss(Math.hypot((sx - eyeAng * R * 1.20) * 0.95, (y - (eyeY - 0.025)) * 1.25), 0.026);
          const noseM = gauss(Math.hypot(sx * 1.55, (y - (noseY + 0.004)) * 1.15), 0.017);
          const earM = smoothstep(0.68, 0.88, aAng) * gauss(y - (eyeY - 0.012), 0.032);
          const warm = clamp((cheekM * (this.isFemale ? 0.44 : 0.24) + noseM * 0.24 + earM * 0.30) * colorVar, 0, 0.52);
          r += (blushR - r) * warm;
          g += (blushG - g) * warm;
          b += (blushB - b) * warm;

          // Gentle warm occlusion in eye sockets, nose bridge side contour, under nose, philtrum, under chin
          const eyeSock = gauss(Math.hypot((sx - eyeAng * R) * 1.0, (y - (eyeY + 0.005)) * 1.35), 0.019) * 0.13;
          // Crisp delicate nose-bridge side sculpting + warm tip highlight (keeps nose 3D in front view!)
          const noseBridgeSide =
            gauss(sx - 0.010, 0.0055) *
            smoothstep(noseY - 0.002, noseY + 0.012, y) *
            (1 - smoothstep(eyeY - 0.006, eyeY + 0.010, y)) *
            (this.isFemale ? 0.10 : 0.13);
          const noseBridgeGlow =
            gauss(sx, 0.0052) *
            smoothstep(noseY - 0.004, noseY + 0.008, y) *
            (1 - smoothstep(eyeY - 0.004, eyeY + 0.008, y)) *
            0.07;
          const underNose = gauss(sx, 0.014) * gauss(y - (noseY - 0.009), 0.0065) * 0.13;
          const philtrum = gauss(sx, 0.0048) * gauss(y - (mouthY + 0.014), 0.0075) * 0.08;
          const underChin = gauss(y - (chinY - 0.020), 0.024) * (1 - smoothstep(0.055, 0.095, sx)) * 0.15;
          const ao = clamp((eyeSock + noseBridgeSide + underNose + philtrum + underChin) * colorVar, 0, 0.30);
          r = clamp(r * (1 - ao * 0.72) + noseBridgeGlow * colorVar, 0, 1);
          g = clamp(g * (1 - ao * 0.90) + noseBridgeGlow * colorVar * 0.94, 0, 1);
          b = clamp(b * (1 - ao * 0.95) + noseBridgeGlow * colorVar * 0.90, 0, 1);

          // Crisp upper-eyelid lashline & delicate lower-eyelid shadow (gives expressive, alive eyes!)
          const dEx = sx - eyeAng * R;
          const eyeHalfW = this.isFemale ? 0.0155 : 0.0148;
          if (Math.abs(dEx) < eyeHalfW * 1.25 && Math.abs(y - eyeY) < 0.018) {
            const normEx = dEx / eyeHalfW;
            const upLidY = eyeY + 0.0066 - 0.0042 * normEx * normEx + (this.isFemale ? 0.0008 * normEx : 0);
            const upLash =
              gauss(y - upLidY, this.isFemale ? 0.0019 : 0.0017) *
              (1 - smoothstep(0.72, 1.12, Math.abs(normEx)));
            const creaseY = upLidY + 0.0055;
            const crease =
              gauss(y - creaseY, 0.0016) *
              (1 - smoothstep(0.62, 1.05, Math.abs(normEx))) *
              0.22;
            const loLidY = eyeY - 0.0058 + 0.0022 * normEx * normEx;
            const loShade =
              gauss(y - loLidY, 0.0018) *
              (1 - smoothstep(0.55, 1.0, Math.abs(normEx))) *
              0.18;

            const lashStr = upLash * (this.isFemale ? 0.80 : 0.56);
            if (lashStr > 0.01) {
              r = r * (1 - lashStr) + 0.10 * lashStr;
              g = g * (1 - lashStr) + 0.08 * lashStr;
              b = b * (1 - lashStr) + 0.09 * lashStr;
            }
            const lidAo = clamp(crease + loShade, 0, 0.32);
            r *= 1 - lidAo * 0.65;
            g *= 1 - lidAo * 0.85;
            b *= 1 - lidAo * 0.90;
          }

          // Natural sculpted lips (cupid's bow upper lip + fuller lower lip + soft warm parting line!)
          if (sx < 0.032 && Math.abs(y - mouthY) < 0.018) {
            const lipHalfW = this.isFemale ? 0.0235 : 0.0255;
            const uLip = sx / lipHalfW;
            if (uLip < 1.15) {
              const cupid = 0.0016 * Math.exp(-Math.pow((sx - 0.0052) / 0.0042, 2));
              const upEdge = mouthY + (0.0054 + cupid) * Math.max(0, 1 - uLip * uLip);
              const loEdge = mouthY - (this.isFemale ? 0.0074 : 0.0068) * Math.max(0, 1 - uLip * uLip * 0.90);
              const inLip =
                smoothstep(loEdge - 0.0020, loEdge + 0.0016, y) *
                (1 - smoothstep(upEdge - 0.0016, upEdge + 0.0020, y)) *
                (1 - smoothstep(0.82, 1.08, uLip));
              if (inLip > 0.01) {
                const lipStr = inLip * (this.isFemale ? 0.72 : 0.46);
                r += (lipR - r) * lipStr;
                g += (lipG - g) * lipStr;
                b += (lipB - b) * lipStr;
                // Gentle lower-lip highlight & warm deep rose lip parting line (zero harsh black!)
                const lowerSheen = gauss(y - (mouthY - 0.0032), 0.0020) * (1 - smoothstep(0.0, 0.55, uLip)) * (this.isFemale ? 0.14 : 0.06);
                r = clamp(r + lowerSheen, 0, 1);
                g = clamp(g + lowerSheen * 0.88, 0, 1);
                b = clamp(b + lowerSheen * 0.88, 0, 1);
              }
              const slit = gauss(y - (mouthY - 0.0004), 0.0011) * (1 - smoothstep(0.75, 1.02, uLip)) * 0.34;
              r *= 1 - slit * 0.50;
              g *= 1 - slit * 0.78;
              b *= 1 - slit * 0.80;
            }
          }
        }

        // ===== 2. EYEBROWS — no longer painted here. =====
        // The old per-pixel Gaussian band (flat, striped sine grain, anchored
        // to rest landmarks so brow morphs never moved it) was replaced on
        // 2026-12-31 by solid ink-geometry brows (src/toonBrows.ts) swept
        // from the post-sculpt Body surface. Painting a band here as well
        // would double the brow.

        // ===== 3. 5 FACIAL HAIR / BEARD STYLES (WRAPS CLEANLY AROUND JAW & SIDEBURNS!) =====
        if (facialStyle !== 'none' && beardDen > 0.02 && y > chinY - 0.028 && y < noseY + 0.005) {
          const dMust =
            gauss(y - (mouthY + 0.010), 0.0058) *
            (1 - smoothstep(0.020, 0.036, sx));
          const dSoul =
            gauss(y - (mouthY - 0.011), 0.0065) *
            (1 - smoothstep(0.009, 0.018, sx));
          const dChin =
            gauss(y - (chinY + 0.007), 0.020 * (0.78 + 0.38 * beardLen)) *
            (1 - smoothstep(0.022, 0.044, sx));
          // Cheek/jaw beard band sweeping naturally from chin up toward sideburns!
          const cheekLineY = mouthY + 0.002 + beardLen * 0.014 + smoothstep(0.035, 0.085, sx) * 0.024;
          const dJaw =
            smoothstep(chinY - 0.020, chinY + 0.004, y) *
            (1 - smoothstep(cheekLineY - 0.008, cheekLineY + 0.012, y)) *
            (1 - smoothstep(0.72, 0.95, aAng));

          // Keep lips cleanly exposed
          const lipCut = 1 - gauss(y - mouthY, 0.0085) * (1 - smoothstep(0.020, 0.029, sx));

          let fhMask = 0;
          if (facialStyle === 'mustache') fhMask = dMust;
          else if (facialStyle === 'goatee') fhMask = Math.max(dMust * 0.92, dSoul * 0.85, dChin);
          else if (facialStyle === 'stubble') fhMask = Math.max(dMust * 0.85, dChin * 0.92, dJaw * 0.78) * 0.56;
          else if (facialStyle === 'fullBeard') fhMask = Math.max(dMust, dSoul * 0.9, dChin, dJaw * 0.96);

          fhMask *= lipCut;
          if (fhMask > 0.025) {
            // Manga redesign: the per-pixel layer is only a faint "hair mass
            // shadow" under the ink strokes (painted after putImageData) — the
            // old hash follicle speckle read as photographic noise and is gone.
            const alpha = clamp(fhMask * beardDen * (facialStyle === 'stubble' ? 0.30 : 0.17), 0, 0.34);
            r += (beardC.r - r) * alpha;
            g += (beardC.g - g) * alpha;
            b += (beardC.b - b) * alpha;
          }
        }

        const o = (rowOff + px) * 4;
        data[o] = Math.round(clamp(r, 0, 1) * 255);
        data[o + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[o + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[o + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    // Manga solid-line beard strokes over the mass shadow: deterministic
    // tapered ink slivers flowing along the jaw / mustache growth direction.
    // Density activates a stable centre-first subset — the slider honestly
    // adds strokes and widens coverage.
    if (facialStyle !== 'none' && beardDen > 0.02) {
      const toPxY = (ym: number) => ((this.headTopY - ym) / ySpan) * S;
      const strokes = activateStrokes(
        generateBeardStrokes(
          facialStyle,
          {
            mouthX: S / 2,
            mouthY: toPxY(mouthY),
            chinX: S / 2,
            chinY: toPxY(chinY),
            noseY: toPxY(noseY),
            pxPerMx: S / (2.25 * R),
            pxPerMy: S / ySpan,
          },
          { length01: beardLen }
        ),
        beardDen
      );
      paintHairStrokes(ctx, strokes, { r: beardC.r, g: beardC.g, b: beardC.b });
    }

    if (!this.faceTex) {
      this.faceTex = new THREE.CanvasTexture(this.faceCanvas);
      this.faceTex.flipY = false;
      this.faceTex.colorSpace = THREE.SRGBColorSpace;
      this.faceTex.anisotropy = 4;
    }
    this.faceTex.needsUpdate = true;
    return this.faceTex;
  }

  /**
   * Paints seam-free cylindrical Body Albedo:
   * - Calibrated skin tone + subtle clavicle/neck/knee/shoulder warmth
   * - 4 basic Body Hair zones (chest / abdomen / arms / legs)
   */
  updateBodyTexture(app: AppearanceSettings): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const bh: BodyHairSettings = app.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
    const colorVar = (app.skinColorVariation ?? 62) / 100;
    const sig = [
      app.skinHex, app.skinHueShift, app.skinSaturation, app.skinLightness,
      colorVar.toFixed(2), bh.chest, bh.abdomen, bh.arms, bh.legs, app.hairColor,
    ].join('|');
    if (sig === this.lastBodySig && this.bodyTex) return this.bodyTex;
    this.lastBodySig = sig;

    const S = this.bodySize;
    if (!this.bodyCanvas) {
      this.bodyCanvas = document.createElement('canvas');
      this.bodyCanvas.width = S;
      this.bodyCanvas.height = S;
    }
    const ctx = this.bodyCanvas.getContext('2d');
    if (!ctx) return null;

    const { sr, sg, sb } = this.computeCalibratedSkinSrgb(app);
    const bHairC = new THREE.Color(app.hairColor).convertLinearToSRGB();
    const blushR = clamp(sr * 1.04 + 0.04, 0, 1);
    const blushG = clamp(sg * 0.86, 0, 1);
    const blushB = clamp(sb * 0.86, 0, 1);

    const img = ctx.createImageData(S, S);
    const data = img.data;
    const lm = this.lm;
    const H = this.bodyHeight;

    for (let py = 0; py < S; py++) {
      const v = (py + 0.5) / S;
      const y = (1 - v) * H;
      const rowOff = py * S;
      for (let px = 0; px < S; px++) {
        const u = (px + 0.5) / S;
        const ang = (u - 0.5) * Math.PI * 2; // 0 = front (+Z), +-PI/2 = sides, +-PI = back (-Z)
        const aAng = Math.abs(ang);
        const isFront = Math.max(0, Math.cos(ang));

        let r = sr, g = sg, b = sb;

        if (colorVar > 0.01) {
          // Subtle warm knees, elbows, and shoulder caps
          const kneeW = gauss(y - lm.kneeY, 0.055) * smoothstep(0.1, 0.8, isFront) * 0.22;
          const clavAo = gauss(y - (lm.shoulderY + 0.015), 0.024) * smoothstep(0.15, 0.7, aAng) * (1 - smoothstep(0.9, 1.35, aAng)) * isFront * 0.10;
          const neckAo = gauss(y - (lm.neckY - 0.01), 0.032) * 0.08;
          const warm = clamp(kneeW * colorVar, 0, 0.30);
          r += (blushR - r) * warm;
          g += (blushG - g) * warm;
          b += (blushB - b) * warm;
          const ao = clamp((clavAo + neckAo) * colorVar, 0, 0.20);
          r *= 1 - ao * 0.70;
          g *= 1 - ao * 0.88;
          b *= 1 - ao * 0.92;
        }

        // 4 Body Hair Zones — faint mass-shadow masks beneath the manga
        // stroke fields, shaped by the SAME geometry-measured anchors as
        // the strokes (mangaHair.ts): chest on the pec mounds, abdomen as
        // a navel-up trail, arms on the forearm band, legs on the shin
        // band. (The previous masks were landmark guesses that disagreed
        // with the strokes and with the anatomy.)
        let bhMask = 0;
        {
          const anch = this.bodyAnchors ?? {
            pecU: S / 2 + S * 0.0918, pecY: lm.chestY - 0.045,
            shinU: S / 2 + S * 0.172, shinHalfU: S * 0.048,
            forearmU: S / 2 + S * 0.172, forearmHalfU: S * 0.052,
          };
          const uPx = u * S;
          const sideU = (bandU: number) => (ang >= 0 ? bandU : S - bandU);
          const navelY = lm.waistY - 0.035;
          const elbowY = lm.pelvisY + (lm.shoulderY - lm.pelvisY) * 0.45;
          if (bh.chest > 1 && isFront > 0.2) {
            const cm = gauss(uPx - sideU(anch.pecU), S * 0.038) * gauss(y - anch.pecY, 0.062);
            bhMask = Math.max(bhMask, cm * (bh.chest / 100));
          }
          if (bh.abdomen > 1 && isFront > 0.4) {
            const am = gauss(uPx - S / 2, S * 0.016) *
              smoothstep(navelY - 0.03, navelY + 0.02, y) *
              (1 - smoothstep(lm.chestY - 0.135, lm.chestY - 0.095, y));
            bhMask = Math.max(bhMask, am * (bh.abdomen / 100));
          }
          if (bh.arms > 1) {
            const armM = gauss(uPx - sideU(anch.forearmU), anch.forearmHalfU * 0.95) *
              (1 - 0.65 * smoothstep(elbowY, elbowY + 0.06, y)) *
              smoothstep(lm.pelvisY - 0.03, lm.pelvisY + 0.04, y) *
              (1 - smoothstep(lm.shoulderY - 0.08, lm.shoulderY - 0.03, y));
            bhMask = Math.max(bhMask, armM * (bh.arms / 100) * 0.8);
          }
          if (bh.legs > 1) {
            const legM = gauss(uPx - sideU(anch.shinU), anch.shinHalfU) *
              (1 - 0.7 * smoothstep(lm.kneeY + 0.02, lm.kneeY + 0.09, y)) *
              (1 - smoothstep(lm.pelvisY - 0.2, lm.pelvisY - 0.12, y)) *
              smoothstep(0.05, 0.1, y);
            bhMask = Math.max(bhMask, legM * (bh.legs / 100) * 0.8);
          }
        }
        if (bhMask > 0.03) {
          // Manga redesign: faint mass shadow only — the visible hair is the
          // sparse solid-line stroke field painted after putImageData. The
          // old hash speckle (photographic noise) is removed.
          const alpha = clamp(bhMask * 0.13, 0, 0.16);
          r += (bHairC.r - r) * alpha;
          g += (bHairC.g - g) * alpha;
          b += (bHairC.b - b) * alpha;
        }

        const o = (rowOff + px) * 4;
        data[o] = Math.round(clamp(r, 0, 1) * 255);
        data[o + 1] = Math.round(clamp(g, 0, 1) * 255);
        data[o + 2] = Math.round(clamp(b, 0, 1) * 255);
        data[o + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    // Manga solid-line body hair: per-zone deterministic stroke fields,
    // each zone's density slider activates its own stable subset.
    {
      const lmPx = {
        size: S,
        chestY: lm.chestY,
        waistY: lm.waistY,
        pelvisY: lm.pelvisY,
        shoulderY: lm.shoulderY,
        kneeY: lm.kneeY,
        anchors: this.bodyAnchors,
        yToPx: (ym: number) => (1 - ym / H) * S,
      };
      const rgb = { r: bHairC.r, g: bHairC.g, b: bHairC.b };
      const zones = [
        { id: 'chest' as const, v: bh.chest, seed: 0xc4e57 },
        { id: 'abdomen' as const, v: bh.abdomen, seed: 0xabd0 },
        { id: 'arms' as const, v: bh.arms, seed: 0xa245 },
        { id: 'legs' as const, v: bh.legs, seed: 0x1e65 },
      ];
      for (const z of zones) {
        if (z.v <= 1) continue;
        const strokes = activateStrokes(generateBodyHairStrokes(z.id, lmPx, { seed: z.seed }), z.v / 100);
        paintHairStrokes(ctx, strokes, rgb, S);
      }
    }

    if (!this.bodyTex) {
      this.bodyTex = new THREE.CanvasTexture(this.bodyCanvas);
      this.bodyTex.flipY = false;
      this.bodyTex.colorSpace = THREE.SRGBColorSpace;
      this.bodyTex.wrapS = THREE.RepeatWrapping;
      this.bodyTex.anisotropy = 4;
    }
    this.bodyTex.needsUpdate = true;
    return this.bodyTex;
  }

  /**
   * Generates a crisp 512x512 expressive semi-realistic Eye Texture:
   * soft warm sclera shading, dark limbal ring, layered radial iris fibers,
   * lower bounce glow, deep pupil, upper-eyelid cast shadow, and dual crisp catchlights!
   */
  updateExpressiveEyeTexture(irisHex: string, irisSizeParam = 50): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const sig = `${irisHex}|${Math.round(irisSizeParam)}`;
    if (sig === this.lastEyeSig && this.eyeTex) return this.eyeTex;
    this.lastEyeSig = sig;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const cx = 256;
    const cy = 256;

    // 1. Natural warm-ivory sclera with subtle corner vascular warmth (never flat sterile white!)
    const scleraGrad = ctx.createRadialGradient(cx, cy, 70, cx, cy, 256);
    scleraGrad.addColorStop(0, '#f7f5f3');
    scleraGrad.addColorStop(0.68, '#ebe6e3');
    scleraGrad.addColorStop(1, '#d3c2be');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, 512, 512);

    const scale = 1 + clamp((irisSizeParam - 50) / 50, -1, 1) * 0.24;
    const irisR = Math.round(134 * scale);
    const pupilR = Math.round(54 * scale);

    const baseIris = new THREE.Color(irisHex);
    const deepIris = baseIris.clone().multiplyScalar(0.32);
    const brightIris = baseIris.clone().lerp(new THREE.Color(0xfff4e0), 0.36);

    // 2. Dark limbal ring
    const limbalGrad = ctx.createRadialGradient(cx, cy, irisR * 0.72, cx, cy, irisR * 1.04);
    limbalGrad.addColorStop(0, `#${baseIris.getHexString()}`);
    limbalGrad.addColorStop(0.76, `#${baseIris.clone().multiplyScalar(0.62).getHexString()}`);
    limbalGrad.addColorStop(0.92, `#${deepIris.getHexString()}`);
    limbalGrad.addColorStop(1, 'rgba(30,24,22,0)');
    ctx.fillStyle = limbalGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 1.04, 0, Math.PI * 2);
    ctx.fill();

    // 3. Lower crescent subsurface bounce light inside iris (brings eyes to life!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 0.90, 0, Math.PI * 2);
    ctx.clip();
    const bounceGrad = ctx.createRadialGradient(cx, cy + irisR * 0.44, 6, cx, cy + irisR * 0.38, irisR * 0.76);
    bounceGrad.addColorStop(0, `#${brightIris.getHexString()}`);
    bounceGrad.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    bounceGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = bounceGrad;
    ctx.fillRect(cx - irisR, cy - irisR, irisR * 2, irisR * 2);

    // 4. Radial iris stroma fibers
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const len = irisR * (0.76 + 0.16 * Math.sin(i * 3.7));
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,248,236,0.16)' : 'rgba(12,10,16,0.22)';
      ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (pupilR * 0.95), cy + Math.sin(a) * (pupilR * 0.95));
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // 5. Subtle upper-eyelid cast shadow across top of iris
    const lidGrad = ctx.createLinearGradient(0, cy - irisR, 0, cy + irisR * 0.15);
    lidGrad.addColorStop(0, 'rgba(14,16,26,0.58)');
    lidGrad.addColorStop(0.45, 'rgba(14,16,26,0.22)');
    lidGrad.addColorStop(1, 'rgba(14,16,26,0)');
    ctx.fillStyle = lidGrad;
    ctx.fillRect(0, 0, 512, 512);
    ctx.restore();

    // 6. Deep dark pupil
    ctx.fillStyle = '#090a0e';
    ctx.beginPath();
    ctx.arc(cx, cy, pupilR, 0, Math.PI * 2);
    ctx.fill();

    // 7. Dual crisp corneal catchlights (key light + secondary rim reflection)
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath();
    ctx.ellipse(cx + irisR * 0.30, cy - irisR * 0.30, irisR * 0.15, irisR * 0.11, -0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(235,244,255,0.72)';
    ctx.beginPath();
    ctx.arc(cx - irisR * 0.24, cy + irisR * 0.26, irisR * 0.065, 0, Math.PI * 2);
    ctx.fill();

    if (this.eyeTex) this.eyeTex.dispose();
    this.eyeTex = new THREE.CanvasTexture(canvas);
    this.eyeTex.colorSpace = THREE.SRGBColorSpace;
    this.eyeTex.flipY = false;
    this.eyeTex.needsUpdate = true;
    return this.eyeTex;
  }

  dispose(): void {
    this.faceTex?.dispose();
    this.bodyTex?.dispose();
    this.eyeTex?.dispose();
    this.faceTex = null;
    this.bodyTex = null;
    this.eyeTex = null;
  }
}
