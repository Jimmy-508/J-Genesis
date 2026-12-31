/**
 * Manga solid-line hair fields (Phase 3.9 redesign, Jimmy's direction):
 * facial hair and body hair are drawn as clusters of short, tapered, SOLID ink
 * strokes — clean edges, designed shapes, flowing along growth direction —
 * instead of the old per-pixel hash-noise follicle speckle that read as cheap
 * photographic grain against the cel-shaded character.
 *
 * This module is pure and deterministic (fixed seeds): it generates stroke
 * descriptors in texture pixel space. The skin texture engine paints them with
 * Canvas2D vector shapes on top of a very light "hair mass shadow" base tint.
 *
 * Density parameters drive the field honestly: every stroke carries a stable
 * random key; a stroke is active when key < density, and its position is
 * pulled toward the zone centre as density falls (radius factor), so raising
 * a slider visibly adds strokes AND widens coverage — no fake sliders.
 */

export interface HairStroke {
  /** Base point (texture px). */
  x: number;
  y: number;
  /** Unit growth direction (texture px space, +y = down). */
  dx: number;
  dy: number;
  /** Stroke length (px). */
  len: number;
  /** Stroke base width (px). */
  wid: number;
  /** Sideways bow of the stroke centre line (px, signed). */
  bow: number;
  /** Fill alpha 0..1. */
  alpha: number;
  /** Stable activation key 0..1 — active when key < density01. */
  key: number;
}

/** Deterministic PRNG (same family as the hair library). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ZoneScatter {
  /** Candidate stroke count at density = 1. */
  count: number;
  /** Sample a base point + outward radius factor (0 centre → 1 zone edge). */
  sample: (rnd: () => number) => { x: number; y: number; rad: number };
  /** Growth direction at a point (need not be normalised). */
  flow: (x: number, y: number) => { dx: number; dy: number };
  lenMin: number;
  lenMax: number;
  widMin: number;
  widMax: number;
  alphaMin: number;
  alphaMax: number;
  bowMax: number;
  /** Global length multiplier (e.g. beard length parameter). */
  lenScale?: number;
  /** Shortens strokes toward the zone edge (0..1) — avoids a curtain hem. */
  lenRadFade?: number;
}

function buildZone(zone: ZoneScatter, rnd: () => number): HairStroke[] {
  const out: HairStroke[] = [];
  const lenScale = zone.lenScale ?? 1;
  for (let i = 0; i < zone.count; i++) {
    const p = zone.sample(rnd);
    const f = zone.flow(p.x, p.y);
    const fl = Math.hypot(f.dx, f.dy) || 1;
    const lenRad = 1 - (zone.lenRadFade ?? 0) * p.rad;
    out.push({
      x: p.x,
      y: p.y,
      dx: f.dx / fl,
      dy: f.dy / fl,
      len: (zone.lenMin + rnd() * (zone.lenMax - zone.lenMin)) * lenScale * lenRad,
      wid: zone.widMin + rnd() * (zone.widMax - zone.widMin),
      bow: (rnd() * 2 - 1) * zone.bowMax,
      // Edge strokes fade out so zone boundaries never read as a hard line.
      alpha: (zone.alphaMin + rnd() * (zone.alphaMax - zone.alphaMin)) * (1 - 0.30 * p.rad),
      key: Math.pow(rnd(), 0.65) * (0.30 + 0.70 * p.rad),
    });
  }
  return out;
}

/** Keeps the strokes active at the given density (stable subset, centre-first). */
export function activateStrokes(strokes: HairStroke[], density01: number): HairStroke[] {
  const d = Math.min(1, Math.max(0, density01));
  return strokes.filter((s) => s.key < d);
}

/** Elliptical scatter helper: uniform disc sample mapped into an ellipse. */
function ellipseSample(cx: number, cy: number, rx: number, ry: number) {
  return (rnd: () => number) => {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd());
    return { x: cx + Math.cos(a) * r * rx, y: cy + Math.sin(a) * r * ry, rad: r };
  };
}

// ---------------------------------------------------------------------------
// Facial hair — generated in face-texture pixel space.
// Landmarks arrive pre-converted to px (mouth/chin/nose centres, px-per-meter
// scales), so shapes stay glued to the same projection the painter loop uses.
// ---------------------------------------------------------------------------

export interface FaceHairLandmarksPx {
  mouthX: number;
  mouthY: number;
  chinX: number;
  chinY: number;
  noseY: number;
  /** px per meter along x / y of the face texture. */
  pxPerMx: number;
  pxPerMy: number;
}

export type BeardStyleId = 'mustache' | 'goatee' | 'stubble' | 'fullBeard';

export function generateBeardStrokes(
  style: BeardStyleId,
  lm: FaceHairLandmarksPx,
  opts: { length01: number; seed?: number }
): HairStroke[] {
  const rnd = mulberry32(opts.seed ?? 0xbea2d);
  const mx = lm.pxPerMx;
  const my = lm.pxPerMy;
  const lenScale = 0.55 + 0.95 * opts.length01;
  const zones: ZoneScatter[] = [];

  // Mustache wings — flow outward and down toward the lip corners.
  for (const s of [-1, 1] as const) {
    zones.push({
      count: 36,
      sample: ellipseSample(lm.mouthX + s * 0.0165 * mx, lm.mouthY - 0.0105 * my, 0.0135 * mx, 0.0046 * my),
      flow: () => ({ dx: s * 0.82, dy: 0.52 }),
      lenMin: 0.0032 * mx, lenMax: 0.0058 * mx,
      widMin: 0.0008 * mx, widMax: 0.0013 * mx,
      alphaMin: 0.70, alphaMax: 0.88, bowMax: 0.0012 * mx, lenScale,
      lenRadFade: 0.3,
    });
  }
  if (style === 'goatee' || style === 'fullBeard' || style === 'stubble') {
    // Soul patch under the lower lip.
    zones.push({
      count: 20,
      sample: ellipseSample(lm.mouthX, lm.mouthY + 0.0105 * my, 0.0068 * mx, 0.0042 * my),
      flow: () => ({ dx: 0, dy: 1 }),
      lenMin: 0.0024 * mx, lenMax: 0.0042 * mx,
      widMin: 0.0010 * mx, widMax: 0.0015 * mx,
      alphaMin: 0.72, alphaMax: 0.9, bowMax: 0.0008 * mx, lenScale,
    });
    // Chin mass — strokes fan downward/outward following the chin curve.
    zones.push({
      count: 110,
      sample: ellipseSample(lm.chinX, lm.chinY - 0.006 * my, 0.0275 * mx, (0.010 + 0.008 * opts.length01) * my),
      flow: (x) => ({ dx: ((x - lm.chinX) / (0.0275 * mx)) * 0.55, dy: 1 }),
      lenMin: 0.0032 * mx, lenMax: 0.0062 * mx,
      widMin: 0.0009 * mx, widMax: 0.0015 * mx,
      alphaMin: 0.76, alphaMax: 0.93, bowMax: 0.0014 * mx, lenScale,
      lenRadFade: 0.35,
    });
  }
  if (style === 'fullBeard' || style === 'stubble') {
    // Jaw / cheek band — a curved band from the chin up to the sideburns.
    // Strokes flow down the jaw, tilting backward as they approach the ear.
    const short = style === 'stubble';
    for (const s of [-1, 1] as const) {
      const p0 = { x: lm.chinX + s * 0.016 * mx, y: lm.chinY - 0.012 * my };
      const p1 = { x: lm.chinX + s * 0.052 * mx, y: lm.chinY - 0.034 * my };
      const p2 = {
        x: lm.chinX + s * 0.074 * mx,
        y: lm.mouthY - (0.004 + 0.012 * opts.length01) * my,
      };
      const halfW = (short ? 0.0085 : 0.0115) * my;
      zones.push({
        count: short ? 150 : 118,
        sample: (r) => {
          const t = r();
          const qx = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
          const qy = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;
          // Tangent → perpendicular for the band offset.
          const tx = 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
          const ty = 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
          const tl = Math.hypot(tx, ty) || 1;
          const off = (r() * 2 - 1) * halfW;
          return { x: qx + (-ty / tl) * off, y: qy + (tx / tl) * off, rad: Math.abs(off) / halfW * 0.6 + t * 0.4 };
        },
        flow: (x, y) => {
          const t = Math.min(1, Math.max(0, Math.abs(x - lm.chinX) / (0.074 * mx)));
          void y;
          return { dx: s * (0.10 + 0.38 * t), dy: 1 };
        },
        lenMin: (short ? 0.0016 : 0.0030) * mx, lenMax: (short ? 0.0028 : 0.0058) * mx,
        widMin: (short ? 0.0007 : 0.0010) * mx, widMax: (short ? 0.0011 : 0.0016) * mx,
        alphaMin: short ? 0.55 : 0.76, alphaMax: short ? 0.8 : 0.94,
        bowMax: 0.0012 * mx, lenScale: short ? 0.8 : lenScale,
      });
    }
  }

  return zones.flatMap((z) => buildZone(z, rnd));
}

// ---------------------------------------------------------------------------
// Body hair — generated in body-texture pixel space (cylindrical projection:
// x = angle around the body with front centre at S/2, y = height, +y down).
// ---------------------------------------------------------------------------

export interface BodyHairLandmarksPx {
  size: number;
  chestY: number;
  waistY: number;
  pelvisY: number;
  shoulderY: number;
  /** Knee height (m); falls back to pelvisY − 0.37 when omitted. */
  kneeY?: number;
  /**
   * Anatomical anchors measured from the actual Body geometry (computed by
   * the skin texture engine). When absent, male-measured ratios are used.
   */
  anchors?: BodyHairAnchorsPx;
  /** Converts a body height (m) to texture py. */
  yToPx: (yMeters: number) => number;
}

/**
 * Surface anchors for body-hair placement, in texture px / meters. All u
 * values describe the +x side; the −x side mirrors (u' = size − u). These
 * exist because the first body-hair pass placed zones by landmark GUESS in
 * cylindrical space and missed: the chest ellipses (centred ±0.062·S with
 * rx 0.072·S) overlapped into one sternum blob while the measured pec-mound
 * centroid sits at ±0.073·S / chestY − 0.041 m, the arm band covered
 * 63°–119° while the forearm's front surface spans 56°–69°, and the leg
 * field wrapped the full 360°. Anchors are measured, not guessed.
 */
export interface BodyHairAnchorsPx {
  /** Pec-mound centroid: u (px) for the +x side, and height (m). */
  pecU: number;
  pecY: number;
  /** Shin front band: centre u (px, +x side) and half width (px). */
  shinU: number;
  shinHalfU: number;
  /** Forearm band: centre u (px, +x side) and half width (px). */
  forearmU: number;
  forearmHalfU: number;
}

export type BodyHairZoneId = 'chest' | 'abdomen' | 'arms' | 'legs';

export function generateBodyHairStrokes(
  zone: BodyHairZoneId,
  lm: BodyHairLandmarksPx,
  opts: { seed?: number } = {}
): HairStroke[] {
  const rnd = mulberry32(opts.seed ?? 0xb0d1);
  const S = lm.size;
  const cx = S / 2;
  // Hiroshi-style (manga-symbol) body hair: a few clean, gently curved short
  // lines that SUGGEST hair — never a filled field. Density (via the stroke
  // activation keys) controls HOW MANY tufts show, never how packed they
  // get. One shared stroke profile keeps the hand consistent across zones.
  const prof = {
    lenMin: S * 0.0065, lenMax: S * 0.0115,
    widMin: S * 0.0009, widMax: S * 0.0013,
    alphaMin: 0.55, alphaMax: 0.85,
    bowMin: S * 0.0016, bowMax: S * 0.0036,
  };
  const anch = lm.anchors ?? {
    pecU: cx + S * 0.0918, pecY: lm.chestY - 0.045,
    shinU: cx + S * 0.172, shinHalfU: S * 0.048,
    forearmU: cx + S * 0.172, forearmHalfU: S * 0.052,
  };
  const kneeY = lm.kneeY ?? lm.pelvisY - 0.37;
  const elbowY = lm.pelvisY + (lm.shoulderY - lm.pelvisY) * 0.45;
  const navelY = lm.waistY - 0.035;
  const sideU = (u: number, side: number) => (side > 0 ? u : S - u);
  const gauss = () => (rnd() + rnd() + rnd()) / 1.5 - 1; // −1..1, centre-heavy

  interface TuftCentre { x: number; y: number; rad: number }
  const emitTufts = (
    tufts: number,
    perTuft: [number, number],
    centre: () => TuftCentre,
    flow: (c: TuftCentre) => { dx: number; dy: number }
  ): HairStroke[] => {
    const out: HairStroke[] = [];
    for (let i = 0; i < tufts; i++) {
      const c = centre();
      const key = Math.pow(rnd(), 0.65) * (0.3 + 0.7 * Math.min(1, Math.max(0, c.rad)));
      const bowSign = rnd() < 0.5 ? -1 : 1; // one curve direction per tuft
      const fr = flow(c);
      const fl = Math.hypot(fr.dx, fr.dy) || 1;
      const f0 = { dx: fr.dx / fl, dy: fr.dy / fl };
      const n = perTuft[0] + Math.floor(rnd() * (perTuft[1] - perTuft[0] + 1));
      for (let k = 0; k < n; k++) {
        const rot = (rnd() - 0.5) * 0.24;
        const cos = Math.cos(rot), sin = Math.sin(rot);
        out.push({
          x: c.x + gauss() * S * 0.004,
          y: c.y + gauss() * S * 0.004,
          dx: f0.dx * cos - f0.dy * sin,
          dy: f0.dx * sin + f0.dy * cos,
          len: prof.lenMin + rnd() * (prof.lenMax - prof.lenMin),
          wid: prof.widMin + rnd() * (prof.widMax - prof.widMin),
          bow: bowSign * (prof.bowMin + rnd() * (prof.bowMax - prof.bowMin)),
          alpha: prof.alphaMin + rnd() * (prof.alphaMax - prof.alphaMin),
          key,
        });
      }
    }
    return out;
  };

  if (zone === 'chest') {
    // Two sparse clusters ON the pec mounds (measured centroid), thinning
    // outward; strokes flow down and slightly out.
    const strokes: HairStroke[] = [];
    const pecYPx = lm.yToPx(anch.pecY + 0.018);
    const ryPx = Math.abs(lm.yToPx(anch.pecY - 0.038) - pecYPx);
    for (const s of [-1, 1] as const) {
      const uc = sideU(anch.pecU, s);
      strokes.push(...emitTufts(16, [2, 3], () => {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd());
        return {
          x: uc + Math.cos(a) * rr * S * 0.03,
          y: pecYPx + Math.sin(a) * rr * ryPx,
          rad: rr,
        };
      }, (c) => ({ dx: ((c.x - uc) / (S * 0.05)) * 0.4 + s * 0.08, dy: 1 })));
    }
    return strokes;
  }

  if (zone === 'abdomen') {
    // A narrow trail along the linea alba: from the navel UP toward the
    // chest, widening gently as it rises. (The old column ran navel→pelvis
    // at ±53 px — a wide fuzzy stripe, not a trail.)
    const topM = lm.chestY - 0.115;
    return emitTufts(20, [2, 3], () => {
      const t = rnd(); // 0 = navel, 1 = top
      const ym = navelY + (topM - navelY) * t;
      const halfW = S * (0.004 + 0.013 * t);
      const off = gauss() * halfW;
      return { x: cx + off, y: lm.yToPx(ym), rad: Math.abs(off) / Math.max(1, halfW) * 0.6 + (1 - t) * 0.25 };
    }, (c) => ({ dx: ((c.x - cx) / (S * 0.02)) * 0.18, dy: 1 }));
  }

  if (zone === 'arms') {
    // Forearm-dominant: most tufts on the forearm's front band (measured
    // anchors), a few on the upper arm that only join at higher densities.
    const strokes: HairStroke[] = [];
    for (const s of [-1, 1] as const) {
      const uc = sideU(anch.forearmU, s);
      strokes.push(...emitTufts(22, [2, 3], () => {
        const forearm = rnd() < 0.68;
        const ym = forearm
          ? lm.pelvisY + 0.04 + rnd() * (elbowY - lm.pelvisY - 0.04)
          : elbowY + rnd() * (lm.shoulderY - 0.05 - elbowY);
        const off = (rnd() * 2 - 1) * anch.forearmHalfU;
        return {
          x: uc + off,
          y: lm.yToPx(ym),
          rad: forearm ? Math.abs(off) / anch.forearmHalfU * 0.55 : 0.62 + rnd() * 0.3,
        };
      }, () => ({ dx: -s * 0.1, dy: 1 })));
    }
    return strokes;
  }

  // Legs — shin-dominant: most tufts on the shin front band (measured
  // anchors), sparser thigh tufts biased to the front, joining late.
  const strokes: HairStroke[] = [];
  for (const s of [-1, 1] as const) {
    const uc = sideU(anch.shinU, s);
    const thighU = cx + (uc - cx) * 0.86;
    strokes.push(...emitTufts(26, [2, 3], () => {
      const shin = rnd() < 0.7;
      if (shin) {
        const ym = 0.075 + rnd() * (kneeY + 0.03 - 0.075);
        const off = (rnd() * 2 - 1) * anch.shinHalfU;
        return { x: uc + off, y: lm.yToPx(ym), rad: Math.abs(off) / anch.shinHalfU * 0.6 };
      }
      const ym = kneeY + 0.03 + rnd() * (lm.pelvisY - 0.15 - kneeY - 0.03);
      const off = (rnd() * 2 - 1) * anch.shinHalfU * 0.8;
      return { x: thighU + off, y: lm.yToPx(ym), rad: 0.65 + rnd() * 0.3 };
    }, () => ({ dx: -s * 0.05, dy: 1 })));
  }
  return strokes;
}

export function paintHairStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: HairStroke[],
  rgb: { r: number; g: number; b: number },
  /** When set (body cylinder texture), strokes near the u seam are also
   *  painted wrapped by ±wrapX so nothing is clipped at the back seam. */
  wrapX?: number
): void {
  for (const s of strokes) {
    if (wrapX && (s.x < 48 || s.x > wrapX - 48)) {
      paintOneStroke(ctx, { ...s, x: s.x + (s.x < 48 ? wrapX : -wrapX) }, rgb);
    }
    paintOneStroke(ctx, s, rgb);
  }
}

function paintOneStroke(
  ctx: CanvasRenderingContext2D,
  s: HairStroke,
  rgb: { r: number; g: number; b: number }
): void {
  const nx = -s.dy;
  const ny = s.dx;
  const tipX = s.x + s.dx * s.len;
  const tipY = s.y + s.dy * s.len;
  const midX = s.x + s.dx * s.len * 0.5 + nx * s.bow;
  const midY = s.y + s.dy * s.len * 0.5 + ny * s.bow;
  const hw = s.wid / 2;
  ctx.fillStyle = `rgba(${Math.round(rgb.r * 255)},${Math.round(rgb.g * 255)},${Math.round(rgb.b * 255)},${s.alpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(s.x + nx * hw, s.y + ny * hw);
  ctx.quadraticCurveTo(midX + nx * hw * 0.36, midY + ny * hw * 0.36, tipX, tipY);
  ctx.quadraticCurveTo(midX - nx * hw * 0.36, midY - ny * hw * 0.36, s.x - nx * hw, s.y - ny * hw);
  ctx.closePath();
  ctx.fill();
}
