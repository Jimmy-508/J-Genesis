import type {
  BackRecipe,
  ClumpRecipe,
  CrownRecipe,
  FringeRecipe,
  RearSideRecipe,
  SideRecipe,
} from './hairClumps';
import type { HairStyleId } from './types';

/**
 * Hairstyle recipes for the solid-clump engine (hairClumps.ts).
 *
 * Every catalog style is ONE recipe: per-zone flow fields and base lengths
 * (fringe / crown / side / rear-side / back rows / nape point), a
 * parting position, and a clump width/density character. The 15 catalog ids
 * are unchanged from the ribbon era, so legacy saves keep resolving; only
 * the generation mechanism changed (Jimmy ruling 2026-12-31: 全部頭髮以
 * 實心髮束重做，長度由使用者四參數調整）. Zone length bases are polar
 * angles (rad from the crown) on the skull ellipsoid unless a zone carries
 * a drop (metres of vertical fall past the surface tip).
 *
 * BACK-LENGTH RECALIBRATION (Jimmy ruling 2026-12-31): live-testing showed
 * the old backLength=81% rendering is what a normal back hem should look
 * like — every recipe's authored back base was too short. The raw tables
 * below keep their authored values; `recalibrateBack` span-scales every
 * back-zone base by BACK_RECAL = s(81)/s(50) = 1.341 about its root phi,
 * so backLength=50 (neutral) now renders exactly the old 81% length, 0 is
 * still clearly short (0.45x of the new base) and 100 longer than neutral
 * (1.55x). Because the transform scales spans about the same roots the
 * engine scales from, the old-81 tip/cap/overflow arithmetic reproduces
 * identically at neutral.
 *
 * Each recipe below is written against its catalog description (the
 * `description` in HAIR_STYLE_CATALOG). Shared zone defaults live in the
 * small factories at the top; a recipe only overrides what makes its
 * silhouette distinct.
 */

const fringe = (p: Partial<FringeRecipe>): FringeRecipe => ({
  mode: 'separated', count: 13,
  rootPhi: 0.5, rootStagger: 0.06, rootJitter: 0.03,
  thetaSpan: 1.0, thetaJitter: 0.04,
  tipCenter: 1.1, tipEdge: 1.3, tipPow: 1.2, tipFloor: 1.0, phiCap: 1.5,
  scatter: 0.08, sweepBase: 0.12, sweepSlope: 0.03,
  width: 0.0158, widthEdge: 0.0148, widthJitter: 0.002,
  thick: 0.007, loft: 1.07, loftJitter: 0, shade: 0.94, sideDrop: 0,
  ...p,
});

const crown = (p: Partial<CrownRecipe>): CrownRecipe => ({
  // Single-layer crown, second iteration (Jimmy ruling 2026-12-31: the
  // first single layer still read as a cauliflower CAP in face close-ups).
  // Roots spread over a small disc (0.02 + 3 stagger rings x 0.05 +
  // jitter) — wide root bodies still overlap across the centre and seal
  // it, but there is no single convergence point to fan grooves from.
  // Tips are ABSOLUTE polar targets by direction and flow long into the
  // neighbouring zones; loft is low with a gradual descent (midDrop /
  // loftTip), and the straps are wider + thinner so the grooves between
  // them stay shallow even at volume 100.
  count: 13, rootPhi: 0.02, rootStagger: 0.04, rootJitter: 0.03, thetaOffset: 0.3,
  tipFront: 1.14, tipSide: 1.32, tipBack: 1.5, scatter: 0.21,
  swirl: 0.18, swirlJitter: 0.08,
  width: 0.019, widthJitter: 0.0024, thick: 0.0066, loft: 1.057,
  loftMidDrop: 0.032, loftTip: 1.002, shade: 0.95,
  ...p,
});

const side = (p: Partial<SideRecipe>): SideRecipe => ({
  count: 6, rootTheta: 1.02, thetaSpan: 0.68,
  rootPhi: 0.44, rootStagger: 0.08, rootJitter: 0.03,
  tipFront: 1.55, tipBack: 1.85, sideburnTip: 1.52, scatter: 0.09,
  driftBase: 0.04, driftSlope: 0.15,
  width: 0.016, sideburnWidth: 0.0105, widthJitter: 0.002,
  thick: 0.0068, loft: 1.062, shade: 0.93, dropFront: 0, drop: 0,
  ...p,
});

const rearSide = (p: Partial<RearSideRecipe> = {}): RearSideRecipe => ({
  count: 3, thetaStart: 1.9, thetaStep: 0.15,
  rootPhiStart: 0.5, rootPhiStep: 0.26,
  tipBase: 1.92, tipStep: 0.07, scatter: 0.1, drift: 0.05,
  width: 0.016, widthJitter: 0.002, thick: 0.007, loft: 1.058, shade: 0.92,
  ...p,
});

const back = (p: Partial<BackRecipe>): BackRecipe => ({
  upCount: 10, upSpan: 1.0, upRootPhi: 0.38, upRootStagger: 0.07,
  upTip: 1.54, upTipCenterBonus: 0.06, upScatter: 0.08, upDrift: 0.1,
  lowCount: 10, lowSpan: 1.06, lowRootPhi: 0.88,
  lowTipCenter: 2.0, lowTipEdge: 1.92, lowScatter: 0.11,
  lowTipFloor: 1.86, lowTipCap: 2.08,
  width: 0.0162, lowWidth: 0.0156, widthJitter: 0.002,
  thick: 0.0074, lowThick: 0.0071, loft: 1.075, lowLoft: 1.058,
  shade: 0.94, lowShade: 0.92, drop: 0,
  napePoint: false, napeRootPhi: 0.98, napeTip: 2.1, napeWidth: 0.009,
  ...p,
});

const recipe = (p: Partial<ClumpRecipe> & Pick<ClumpRecipe, 'seed' | 'fringe' | 'crown' | 'side' | 'back'>): ClumpRecipe => ({
  part: 0,
  rearSide: rearSide(),
  dropInward: 0, waveAmp: 0, waveFreq: 0,
  widthMul: 1, thickMul: 1, shadeJitter: 0.09,
  ...p,
});

/* ================= REN (two generations) ================= */

const REN_CLUMP: ClumpRecipe = {
  // The original REN clump build, transcribed zone-for-zone: fringe tips
  // 1.31–1.53 (brow band ~1.45), side rows grading 1.66 -> 1.96 toward the
  // back, lower back row 2.04–2.32 with the centre nape point at 2.34.
  seed: 0x52656e33, // 'Ren3' — REN's hair must be reproducible
  part: 0,
  fringe: {
    mode: 'separated', count: 13,
    rootPhi: 0.5, rootStagger: 0.07, rootJitter: 0.03,
    thetaSpan: 0.98, thetaJitter: 0.05,
    tipCenter: 1.51, tipEdge: 1.33, tipPow: 1.5, tipFloor: 1.31, phiCap: 1.53,
    scatter: 0.18, sweepBase: -0.165, sweepSlope: -0.065,
    width: 0.0162, widthEdge: 0.0124, widthJitter: 0.002,
    thick: 0.0072, loft: 1.075, loftJitter: 0, shade: 0.94, sideDrop: 0,
  },
  crown: {
    count: 14, rootPhi: 0.02, rootStagger: 0.04, rootJitter: 0.03, thetaOffset: 0.3,
    tipFront: 1.16, tipSide: 1.34, tipBack: 1.54, scatter: 0.21,
    swirl: 0.16, swirlJitter: 0.08,
    width: 0.0195, widthJitter: 0.0024, thick: 0.0068, loft: 1.06,
    loftMidDrop: 0.032, loftTip: 1.002, shade: 0.95,
  },
  side: {
    count: 7, rootTheta: 1.02, thetaSpan: 0.81,
    rootPhi: 0.44, rootStagger: 0.08, rootJitter: 0.03,
    tipFront: 1.66, tipBack: 1.96, sideburnTip: 1.58, scatter: 0.1,
    driftBase: 0.04, driftSlope: 0.168,
    width: 0.0168, sideburnWidth: 0.0105, widthJitter: 0.002,
    thick: 0.0068, loft: 1.066, shade: 0.93, dropFront: 0, drop: 0,
  },
  rearSide: {
    count: 3, thetaStart: 1.9, thetaStep: 0.15,
    rootPhiStart: 0.5, rootPhiStep: 0.26,
    tipBase: 1.98, tipStep: 0.07, scatter: 0.1, drift: 0.05,
    width: 0.0168, widthJitter: 0.002, thick: 0.007, loft: 1.06, shade: 0.92,
  },
  back: {
    upCount: 11, upSpan: 1.0, upRootPhi: 0.38, upRootStagger: 0.07,
    upTip: 1.58, upTipCenterBonus: 0.06, upScatter: 0.08, upDrift: 0.1,
    lowCount: 11, lowSpan: 1.06, lowRootPhi: 0.88,
    lowTipCenter: 2.24, lowTipEdge: 2.12, lowScatter: 0.12,
    lowTipFloor: 2.04, lowTipCap: 2.32,
    width: 0.0164, lowWidth: 0.0158, widthJitter: 0.002,
    thick: 0.0075, lowThick: 0.0072, loft: 1.08, lowLoft: 1.062,
    shade: 0.94, lowShade: 0.92, drop: 0,
    napePoint: true, napeRootPhi: 0.98, napeTip: 2.34, napeWidth: 0.0092,
  },
  dropInward: 0, waveAmp: 0, waveFreq: 0,
  widthMul: 1, thickMul: 1, shadeJitter: 0.09,
};

/** ren-layered re-created as clumps: finer, denser strands than ren-clump,
 *  fringe to the brow line, ear-covering sides, jagged shorter nape. */
const REN_LAYERED: ClumpRecipe = recipe({
  seed: 0x4a474d32,
  fringe: fringe({
    count: 16, rootPhi: 0.5, rootStagger: 0.07, thetaSpan: 1.0,
    tipCenter: 1.44, tipEdge: 1.3, tipPow: 1.5, tipFloor: 1.22, phiCap: 1.5,
    scatter: 0.14, sweepBase: -0.14, sweepSlope: -0.05,
    width: 0.0136, widthEdge: 0.0116, widthJitter: 0.0018, thick: 0.0062, loft: 1.07,
  }),
  crown: crown({ count: 16, swirl: 0.3, swirlJitter: 0.1, width: 0.0162, thick: 0.0058, tipBack: 1.52 }),
  side: side({
    count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.9,
    width: 0.0138, sideburnWidth: 0.0095, thick: 0.006, loft: 1.062,
  }),
  rearSide: rearSide({ tipBase: 1.94, width: 0.0138 }),
  back: back({
    upCount: 12, upTip: 1.56, width: 0.0138,
    lowCount: 12, lowTipCenter: 2.08, lowTipEdge: 2.0, lowTipFloor: 1.94, lowTipCap: 2.16, lowWidth: 0.0132,
    napePoint: true, napeTip: 2.18, napeWidth: 0.008,
  }),
});

/* ================= Legacy six (clump re-creations) ================= */

/** 俐落短髮 — clean layered short cut, angled hero fringe (centre shortest). */
const SHORT_CRISP: ClumpRecipe = recipe({
  seed: 0x5c1157,
  fringe: fringe({
    rootPhi: 0.48, thetaSpan: 1.02,
    tipCenter: 1.04, tipEdge: 1.3, tipPow: 1.0, tipFloor: 0.98,
    scatter: 0.06, sweepBase: 0.16, sweepSlope: 0.04,
    width: 0.0158, widthEdge: 0.0148, thick: 0.0068, loft: 1.064,
  }),
  crown: crown({ count: 12, swirl: 0.2, tipBack: 1.46, width: 0.0188, thick: 0.0068, loft: 1.062 }),
  side: side({ tipFront: 1.52, tipBack: 1.82, width: 0.0158, thick: 0.0066, loft: 1.06 }),
  rearSide: rearSide({ tipBase: 1.88, width: 0.0158 }),
  back: back({ lowTipCenter: 1.98, lowTipEdge: 1.9, lowTipFloor: 1.84, lowTipCap: 2.06, width: 0.016, lowWidth: 0.0154 }),
});

/** 自然短髮 — soft airy volume, feathered natural hairline fringe. */
const SHORT_NATURAL: ClumpRecipe = recipe({
  seed: 0x5a7a11,
  fringe: fringe({
    count: 14, tipCenter: 1.08, tipEdge: 1.32, tipPow: 1.1,
    scatter: 0.13, sweepBase: 0.13, sweepSlope: 0.03,
    width: 0.0152, widthEdge: 0.0142, loft: 1.085,
  }),
  crown: crown({ count: 13, swirl: 0.24, loft: 1.07 }),
  side: side({ tipFront: 1.56, tipBack: 1.86 }),
  rearSide: rearSide({ tipBase: 1.92 }),
  back: back({ upTip: 1.56, lowTipCenter: 2.02, lowTipEdge: 1.94, lowTipCap: 2.1 }),
});

/** 側分短髮 — 3:7 side part, one flowing sweep across the forehead. */
const SIDE_PART: ClumpRecipe = recipe({
  seed: 0x51de07,
  part: 0.48,
  fringe: fringe({
    mode: 'swept', rootPhi: 0.46, rootStagger: 0.05,
    tipCenter: 1.08, tipEdge: 1.3, tipPow: 1.0, tipFloor: 1.0,
    scatter: 0.05, sweepBase: 0.3, sweepSlope: 0,
    width: 0.0162, widthEdge: 0.0152, thick: 0.007, loft: 1.072,
  }),
  crown: crown({ count: 12, swirl: 0.12, tipBack: 1.46 }),
  side: side({ tipFront: 1.52, tipBack: 1.84 }),
  rearSide: rearSide({ tipBase: 1.9 }),
  back: back({ lowTipCenter: 2.0, lowTipEdge: 1.92, lowTipCap: 2.08 }),
});

/** 蓬鬆碎髮 — high loft, multi-direction tousled chunks, shaped sideburns. */
const TEXTURED_FLUFFY: ClumpRecipe = recipe({
  seed: 0x7e57f1,
  fringe: fringe({
    mode: 'tousled', count: 15, rootPhi: 0.46, thetaSpan: 1.04, thetaJitter: 0.05,
    tipCenter: 0.98, tipEdge: 1.28, tipPow: 1.0, tipFloor: 0.92,
    scatter: 0.06, sweepBase: 0.3, sweepSlope: 0.05,
    width: 0.0166, widthEdge: 0.0154, thick: 0.008, loft: 1.105, loftJitter: 0.028,
  }),
  crown: crown({ count: 16, swirl: 0.4, swirlJitter: 0.12, tipBack: 1.54, width: 0.0198, thick: 0.0072, loft: 1.092 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.56, tipBack: 1.9, width: 0.0166, loft: 1.09 }),
  rearSide: rearSide({ tipBase: 1.94 }),
  back: back({ upCount: 11, upTip: 1.56, lowTipCenter: 2.06, lowTipEdge: 1.98, lowTipCap: 2.14 }),
});

/** 中長髮 (female default) — shoulder-length sleek layers curling inward,
 *  face-framing side locks. */
const MEDIUM_LAYERED: ClumpRecipe = recipe({
  seed: 0x3ed1a1,
  fringe: fringe({
    mode: 'curtain', thetaSpan: 1.16,
    tipCenter: 1.06, tipEdge: 1.36, tipPow: 1.25, tipFloor: 1.0,
    scatter: 0.06, sweepBase: 0.26, sweepSlope: 0,
    width: 0.0166, widthEdge: 0.0156, thick: 0.0072, loft: 1.08, sideDrop: 0.1,
  }),
  crown: crown({ count: 13, swirl: 0.1, tipBack: 1.5, loft: 1.07 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.95, width: 0.0166, loft: 1.07, dropFront: 0.06, drop: 0.1 }),
  rearSide: rearSide({ tipBase: 1.98 }),
  back: back({
    upCount: 11, upTip: 1.6,
    lowCount: 11, lowTipCenter: 2.0, lowTipEdge: 1.94, lowTipCap: 2.08, drop: 0.13,
  }),
  dropInward: 0.012,
});

/** 長髮 — past-shoulder layered cascade, soft airy curtain fringe. */
const LONG_FLOWING: ClumpRecipe = recipe({
  seed: 0x10f10a,
  fringe: fringe({
    mode: 'curtain', thetaSpan: 1.16,
    tipCenter: 1.06, tipEdge: 1.34, tipPow: 1.25, tipFloor: 1.0,
    scatter: 0.06, sweepBase: 0.26, sweepSlope: 0,
    width: 0.0168, widthEdge: 0.0158, thick: 0.0072, loft: 1.085, sideDrop: 0.17,
  }),
  crown: crown({ count: 13, swirl: 0.1, tipBack: 1.5, loft: 1.07 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.95, dropFront: 0.1, drop: 0.16 }),
  rearSide: rearSide({ tipBase: 2.0 }),
  back: back({
    upCount: 11, upTip: 1.62,
    lowCount: 12, lowTipCenter: 2.02, lowTipEdge: 1.96, lowTipCap: 2.1, drop: 0.28,
  }),
  dropInward: 0.004,
});

/* ================= Catalog redesign seven (clump re-creations) ================= */

/** 都會俐落短髮 — tight to the head, short separated fringe, clean sides. */
const URBAN_CRISP: ClumpRecipe = recipe({
  seed: 0x112b01,
  fringe: fringe({
    rootPhi: 0.48, tipCenter: 1.04, tipEdge: 1.22, tipPow: 1.2,
    scatter: 0.05, sweepBase: 0.1, sweepSlope: 0.02,
    width: 0.0152, widthEdge: 0.0144, loft: 1.058,
  }),
  crown: crown({ count: 12, swirl: 0.22, loft: 1.058 }),
  side: side({ tipFront: 1.48, tipBack: 1.78 }),
  rearSide: rearSide({ tipBase: 1.86 }),
  back: back({ upTip: 1.5, lowTipCenter: 1.92, lowTipEdge: 1.86, lowTipFloor: 1.8, lowTipCap: 2.0 }),
});

/** 三七深側分 — deep part, one large diagonal sweep, asymmetric weight. */
const DEEP_SIDE_PART: ClumpRecipe = recipe({
  seed: 0xd51de1,
  part: 0.42,
  fringe: fringe({
    mode: 'swept', rootPhi: 0.46, rootStagger: 0.05,
    tipCenter: 1.04, tipEdge: 1.3, tipPow: 1.0, tipFloor: 0.98,
    scatter: 0.05, sweepBase: 0.42, sweepSlope: 0,
    width: 0.0166, widthEdge: 0.0156, thick: 0.0072, loft: 1.078,
  }),
  crown: crown({ count: 12, swirl: 0.12 }),
  side: side({ tipFront: 1.5, tipBack: 1.84 }),
  rearSide: rearSide({ tipBase: 1.9 }),
  back: back({ lowTipCenter: 1.98, lowTipEdge: 1.9, lowTipCap: 2.06 }),
});

/** 蓬鬆層次碎髮 — tall volume, multi-direction chunks, whorl momentum. */
const TOUSLED_VOLUME: ClumpRecipe = recipe({
  seed: 0x705e11,
  fringe: fringe({
    mode: 'tousled', count: 15, rootPhi: 0.46, thetaSpan: 1.04, thetaJitter: 0.05,
    tipCenter: 0.98, tipEdge: 1.26, tipPow: 1.0, tipFloor: 0.92,
    scatter: 0.06, sweepBase: 0.32, sweepSlope: 0.05,
    width: 0.0168, widthEdge: 0.0156, thick: 0.008, loft: 1.115, loftJitter: 0.03,
  }),
  crown: crown({ count: 17, swirl: 0.4, swirlJitter: 0.12, tipBack: 1.54, width: 0.0198, thick: 0.0072, loft: 1.096 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.56, tipBack: 1.9, loft: 1.095 }),
  rearSide: rearSide({ tipBase: 1.94 }),
  back: back({ upCount: 11, upTip: 1.56, lowTipCenter: 2.02, lowTipEdge: 1.96, lowTipCap: 2.1 }),
});

/** 中分簾幕中長髮 — centre-part curtain falling to the jaw, layers to the neck. */
const CURTAIN_MEDIUM: ClumpRecipe = recipe({
  seed: 0xc027a1,
  fringe: fringe({
    mode: 'curtain', count: 14, thetaSpan: 1.16,
    tipCenter: 1.04, tipEdge: 1.4, tipPow: 1.25, tipFloor: 0.98,
    scatter: 0.06, sweepBase: 0.3, sweepSlope: 0,
    width: 0.0166, widthEdge: 0.0156, thick: 0.0072, loft: 1.08, sideDrop: 0.055,
  }),
  crown: crown({ count: 13, swirl: 0.06 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.95, dropFront: 0.03, drop: 0.05 }),
  rearSide: rearSide({ tipBase: 1.98 }),
  back: back({
    upCount: 11, upTip: 1.58,
    lowCount: 11, lowTipCenter: 1.96, lowTipEdge: 1.9, lowTipFloor: 1.84, lowTipCap: 2.04, drop: 0.05,
  }),
  dropInward: 0.004,
});

/** 及肩層次鮑伯 — bob hem curling in at the shoulder line, neat fringe. */
const SHOULDER_BOB: ClumpRecipe = recipe({
  seed: 0xb0b501,
  fringe: fringe({
    count: 14, tipCenter: 1.1, tipEdge: 1.22, tipPow: 1.1,
    scatter: 0.04, sweepBase: 0.05, sweepSlope: 0.01,
    width: 0.0172, widthEdge: 0.0164, thick: 0.0076, loft: 1.07,
  }),
  crown: crown({ count: 12, swirl: 0.15, width: 0.0195 }),
  side: side({
    count: 7, thetaSpan: 0.81, tipFront: 1.62, tipBack: 1.95,
    width: 0.0172, thick: 0.0076, dropFront: 0.1, drop: 0.11,
  }),
  rearSide: rearSide({ tipBase: 1.98, width: 0.0172 }),
  back: back({
    upCount: 11, upTip: 1.6, width: 0.0172,
    lowCount: 11, lowTipCenter: 1.98, lowTipEdge: 1.94, lowTipFloor: 1.88, lowTipCap: 2.06,
    lowWidth: 0.0168, drop: 0.11,
  }),
  dropInward: 0.014,
});

/** 長直垂墜 — straight fall to mid-back, long strands parting beside the face. */
const LONG_STRAIGHT: ClumpRecipe = recipe({
  seed: 0x1057a1,
  fringe: fringe({
    mode: 'curtain', thetaSpan: 1.16,
    tipCenter: 1.08, tipEdge: 1.34, tipPow: 1.25, tipFloor: 1.0,
    scatter: 0.06, sweepBase: 0.26, sweepSlope: 0,
    width: 0.0168, widthEdge: 0.0158, thick: 0.0072, loft: 1.08, sideDrop: 0.16,
  }),
  crown: crown({ count: 12, swirl: 0.1, tipBack: 1.5 }),
  side: side({ count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.95, dropFront: 0.12, drop: 0.17 }),
  rearSide: rearSide({ tipBase: 2.0 }),
  back: back({
    upCount: 11, upTip: 1.6,
    lowCount: 12, lowTipCenter: 2.0, lowTipEdge: 1.94, lowTipCap: 2.08, drop: 0.3,
  }),
  dropInward: 0.004,
});

/** 長捲波浪 — wavy dropped clumps, full sides, curtain fringe. */
const LONG_WAVE: ClumpRecipe = recipe({
  seed: 0x9a7e11,
  fringe: fringe({
    mode: 'curtain', thetaSpan: 1.16,
    tipCenter: 1.06, tipEdge: 1.36, tipPow: 1.25, tipFloor: 1.0,
    scatter: 0.06, sweepBase: 0.3, sweepSlope: 0,
    width: 0.018, widthEdge: 0.0168, thick: 0.008, loft: 1.085, sideDrop: 0.1,
  }),
  crown: crown({ count: 14, swirl: 0.18, width: 0.0202, thick: 0.007 }),
  side: side({
    count: 7, thetaSpan: 0.81, tipFront: 1.6, tipBack: 1.95,
    width: 0.018, thick: 0.008, dropFront: 0.08, drop: 0.12,
  }),
  rearSide: rearSide({ tipBase: 2.0, width: 0.018 }),
  back: back({
    upCount: 11, upTip: 1.6, width: 0.018,
    lowCount: 12, lowTipCenter: 2.0, lowTipEdge: 1.94, lowTipCap: 2.08,
    lowWidth: 0.0174, drop: 0.27,
  }),
  dropInward: 0.002, waveAmp: 0.016, waveFreq: 2.2,
});

/** s(81)/s(50) on the shared length curve: 1.341 / 1.00. */
export const BACK_LENGTH_RECAL = 1.341;

function recalibrateBack(b: BackRecipe): BackRecipe {
  const span = (root: number, tip: number): number =>
    root + (tip - root) * BACK_LENGTH_RECAL;
  return {
    ...b,
    upTip: span(b.upRootPhi, b.upTip),
    upTipCenterBonus: b.upTipCenterBonus * BACK_LENGTH_RECAL,
    lowTipCenter: span(b.lowRootPhi, b.lowTipCenter),
    lowTipEdge: span(b.lowRootPhi, b.lowTipEdge),
    lowTipFloor: span(b.lowRootPhi, b.lowTipFloor),
    lowTipCap: span(b.lowRootPhi, b.lowTipCap),
    drop: b.drop * BACK_LENGTH_RECAL,
    napeTip: span(b.napeRootPhi, b.napeTip),
  };
}

const RAW_HAIR_CLUMP_RECIPES: Record<HairStyleId, ClumpRecipe> = {
  'short-crisp': SHORT_CRISP,
  'short-natural': SHORT_NATURAL,
  'side-part': SIDE_PART,
  'textured-fluffy': TEXTURED_FLUFFY,
  'medium-layered': MEDIUM_LAYERED,
  'long-flowing': LONG_FLOWING,
  'ren-layered': REN_LAYERED,
  'ren-clump': REN_CLUMP,
  'urban-crisp': URBAN_CRISP,
  'deep-side-part': DEEP_SIDE_PART,
  'tousled-volume': TOUSLED_VOLUME,
  'curtain-medium': CURTAIN_MEDIUM,
  'shoulder-bob': SHOULDER_BOB,
  'long-straight': LONG_STRAIGHT,
  'long-wave': LONG_WAVE,
};

export const HAIR_CLUMP_RECIPES: Record<HairStyleId, ClumpRecipe> = Object.fromEntries(
  Object.entries(RAW_HAIR_CLUMP_RECIPES).map(([id, r]) => [
    id,
    { ...r, back: recalibrateBack(r.back) },
  ])
) as Record<HairStyleId, ClumpRecipe>;
