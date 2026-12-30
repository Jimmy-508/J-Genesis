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
  /** Converts a body height (m) to texture py. */
  yToPx: (yMeters: number) => number;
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
  const zones: ZoneScatter[] = [];

  if (zone === 'chest') {
    // Two pec clusters fanning down-and-out from the sternum.
    for (const s of [-1, 1] as const) {
      zones.push({
        count: 170,
        sample: ellipseSample(cx + s * S * 0.062, lm.yToPx(lm.chestY + 0.005), S * 0.072, S * 0.034),
        flow: (x) => ({ dx: ((x - cx) / (S * 0.13)) * 1.5, dy: 1 }),
        lenMin: S * 0.011, lenMax: S * 0.019,
        widMin: S * 0.0013, widMax: S * 0.0021,
        alphaMin: 0.72, alphaMax: 0.92, bowMax: S * 0.0026,
        lenRadFade: 0.4,
      });
    }
  } else if (zone === 'abdomen') {
    // Central column along the linea alba, flowing down toward the navel/pelvis.
    const top = lm.yToPx(lm.chestY - 0.10);
    const bottom = lm.yToPx(lm.pelvisY + 0.01);
    zones.push({
      count: 170,
      sample: (r) => {
        const t = r();
        const spread = S * 0.052 * (0.45 + 0.55 * Math.sin(t * Math.PI));
        const off = r() * 2 - 1;
        return { x: cx + off * spread, y: top + t * (bottom - top), rad: Math.abs(off) * 0.6 + t * 0.25 };
      },
      flow: (x) => ({ dx: ((x - cx) / (S * 0.05)) * 0.35, dy: 1 }),
      lenMin: S * 0.012, lenMax: S * 0.021,
      widMin: S * 0.0014, widMax: S * 0.0022,
      alphaMin: 0.7, alphaMax: 0.9, bowMax: S * 0.0022,
      lenRadFade: 0.3,
    });
  } else if (zone === 'arms') {
    // Arm bands at |ang| ≈ 1.0–2.2 rad → u ≈ 0.5 ± (0.16–0.35); flow down the arm.
    const top = lm.yToPx(lm.shoulderY - 0.05);
    const bottom = lm.yToPx(lm.pelvisY - 0.08);
    for (const s of [-1, 1] as const) {
      zones.push({
        count: 175,
        sample: (r) => {
          const u = 0.5 + s * (0.175 + r() * 0.155);
          const t = r();
          return { x: u * S, y: top + t * (bottom - top), rad: Math.sqrt(r()) };
        },
        flow: () => ({ dx: s * 0.16, dy: 1 }),
        lenMin: S * 0.015, lenMax: S * 0.026,
        widMin: S * 0.0015, widMax: S * 0.0024,
        alphaMin: 0.72, alphaMax: 0.92, bowMax: S * 0.0018,
        lenRadFade: 0.25,
      });
    }
  } else {
    // Legs — full wrap field below the pelvis, flowing down.
    const top = lm.yToPx(lm.pelvisY - 0.14);
    const bottom = lm.yToPx(0.10);
    zones.push({
      count: 470,
      sample: (r) => {
        const t = r();
        return { x: r() * S, y: top + t * (bottom - top), rad: Math.sqrt(r()) };
      },
      flow: (x) => ({ dx: ((x - cx) / S) * 0.22, dy: 1 }),
      lenMin: S * 0.016, lenMax: S * 0.028,
      widMin: S * 0.0015, widMax: S * 0.0024,
      alphaMin: 0.72, alphaMax: 0.92, bowMax: S * 0.0018,
      lenRadFade: 0.25,
    });
  }

  return zones.flatMap((z) => buildZone(z, rnd));
}

/**
 * Paints strokes as tapered solid slivers (wide rounded base → pointed tip,
 * slight bow). Clean vector edges — the manga ink look.
 */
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
  ctx.quadraticCurveTo(midX + nx * hw * 0.45, midY + ny * hw * 0.45, tipX, tipY);
  ctx.quadraticCurveTo(midX - nx * hw * 0.45, midY - ny * hw * 0.45, s.x - nx * hw, s.y - ny * hw);
  ctx.closePath();
  ctx.fill();
}
