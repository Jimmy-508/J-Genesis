/**
 * Manga symbol body-hair fields (Hiroshi-style, Jimmy's direction):
 * body hair is drawn as a FEW large, clean, single ink arcs per zone — a
 * manga symbol that suggests hair, never a hair texture. Two earlier passes
 * failed visually: per-pixel hash speckle (photographic grain) and small
 * tapered stroke tufts (read as dirt specks and scratches on the skin).
 * Beards are no longer stroke fields at all — they are solid shell
 * geometry (src/toonBeard.ts); this module now serves body hair only.
 *
 * This module is pure and deterministic (fixed seeds): it generates stroke
 * descriptors in texture pixel space, painted by the skin texture engine
 * as Canvas2D tapered shapes with NO mass shadow underneath.
 *
 * Density drives the field honestly: every arc carries a stable random
 * key; an arc is active when key < density, centre-first — raising a
 * slider adds arcs, it never packs them tighter. No fake sliders.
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

/** Keeps the strokes active at the given density (stable subset, centre-first). */
export function activateStrokes(strokes: HairStroke[], density01: number): HairStroke[] {
  const d = Math.min(1, Math.max(0, density01));
  return strokes.filter((s) => s.key < d);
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
  // Hiroshi-style SINGLE arcs (2026-12-31 third pass): each zone carries a
  // handful of large, clean, bold ink arcs — one stroke = one symbol. The
  // tuft clusters of the previous pass read as dirt specks/scratches at
  // render size, so counts are cut to roughly a quarter, lengths roughly
  // doubled into a real arc, and widths raised to ink-line weight. Density
  // (activation keys) controls HOW MANY arcs show, never how packed.
  const prof = {
    // Longer and slightly finer than the first single-arc pass: short thick
    // arcs read as scars/swooshes at torso scale (QA 2026-12-31); a longer,
    // finer, more bowed line reads as the Hiroshi hair symbol.
    lenMin: S * 0.016, lenMax: S * 0.028,
    widMin: S * 0.0013, widMax: S * 0.002,
    alphaMin: 0.62, alphaMax: 0.9,
    bowMin: S * 0.0035, bowMax: S * 0.0075,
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

  interface Pt { x: number; y: number; rad: number }
  const emitSingles = (
    count: number,
    centre: () => Pt,
    flow: (c: Pt) => { dx: number; dy: number }
  ): HairStroke[] => {
    const out: HairStroke[] = [];
    for (let i = 0; i < count; i++) {
      const c = centre();
      const key = Math.pow(rnd(), 0.65) * (0.3 + 0.7 * Math.min(1, Math.max(0, c.rad)));
      const fr = flow(c);
      const fl = Math.hypot(fr.dx, fr.dy) || 1;
      const rot = (rnd() - 0.5) * 0.3;
      const cos = Math.cos(rot), sin = Math.sin(rot);
      const dx = fr.dx / fl, dy = fr.dy / fl;
      out.push({
        x: c.x,
        y: c.y,
        dx: dx * cos - dy * sin,
        dy: dx * sin + dy * cos,
        len: prof.lenMin + rnd() * (prof.lenMax - prof.lenMin),
        wid: prof.widMin + rnd() * (prof.widMax - prof.widMin),
        bow: (rnd() < 0.5 ? -1 : 1) * (prof.bowMin + rnd() * (prof.bowMax - prof.bowMin)),
        alpha: prof.alphaMin + rnd() * (prof.alphaMax - prof.alphaMin),
        key,
      });
    }
    return out;
  };

  if (zone === 'chest') {
    // A few single arcs ON each pec mound (measured centroid), flowing
    // down and slightly out — a symbol, not a pelt.
    const strokes: HairStroke[] = [];
    const pecYPx = lm.yToPx(anch.pecY + 0.018);
    const ryPx = Math.abs(lm.yToPx(anch.pecY - 0.038) - pecYPx);
    for (const s of [-1, 1] as const) {
      const uc = sideU(anch.pecU, s);
      strokes.push(...emitSingles(7, () => {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd());
        return {
          x: uc + Math.cos(a) * rr * S * 0.024,
          y: pecYPx + Math.sin(a) * rr * ryPx,
          rad: rr,
        };
      }, (c) => ({ dx: ((c.x - uc) / (S * 0.04)) * 0.55 + s * 0.15, dy: 1 })));
    }
    return strokes;
  }

  if (zone === 'abdomen') {
    // A narrow trail of single arcs along the linea alba, navel UP.
    const topM = lm.chestY - 0.115;
    return emitSingles(9, () => {
      const t = rnd(); // 0 = navel, 1 = top
      const ym = navelY + (topM - navelY) * t;
      const halfW = S * (0.004 + 0.013 * t);
      const off = gauss() * halfW;
      return { x: cx + off, y: lm.yToPx(ym), rad: Math.abs(off) / Math.max(1, halfW) * 0.6 + (1 - t) * 0.25 };
    }, (c) => ({ dx: ((c.x - cx) / (S * 0.02)) * 0.18, dy: 1 }));
  }

  if (zone === 'arms') {
    // Forearm-dominant single arcs on the measured forearm band.
    const strokes: HairStroke[] = [];
    for (const s of [-1, 1] as const) {
      const uc = sideU(anch.forearmU, s);
      strokes.push(...emitSingles(9, () => {
        const forearm = rnd() < 0.7;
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

  // Legs — shin-dominant single arcs on the measured shin band.
  const strokes: HairStroke[] = [];
  for (const s of [-1, 1] as const) {
    const uc = sideU(anch.shinU, s);
    const thighU = cx + (uc - cx) * 0.86;
    strokes.push(...emitSingles(11, () => {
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
  ctx.quadraticCurveTo(midX + nx * hw * 0.52, midY + ny * hw * 0.52, tipX, tipY);
  ctx.quadraticCurveTo(midX - nx * hw * 0.52, midY - ny * hw * 0.52, s.x - nx * hw, s.y - ny * hw);
  ctx.closePath();
  ctx.fill();
}
