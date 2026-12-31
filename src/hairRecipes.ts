import type { ClumpRecipe } from './hairClumps';
import type { HairStyleId } from './types';

/**
 * Hairstyle recipes for the solid-clump engine (hairClumps.ts).
 *
 * Every catalog style is ONE recipe: per-zone flow fields and base lengths
 * (fringe / crown / whorl / side / rear-side / back rows / nape point), a
 * parting position, and a clump width/density character. The 15 catalog ids
 * are unchanged from the ribbon era, so legacy saves keep resolving; only
 * the generation mechanism changed. Zone length bases are polar angles
 * (rad from the crown) on the skull ellipsoid unless a zone carries a drop
 * (metres of vertical fall past the surface tip).
 *
 * REN's two recipes encode the lengths Jimmy ruled on 2026-12-31: fringe
 * tips ON the brow line, back hair down to the upper neck — short hair
 * read as a watermelon shell largely because the lengths stopped
 * mid-forehead / mid-skull.
 */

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
    count: 14, rootPhi: 0.12, rootJitter: 0.1, thetaOffset: 0.3,
    tipBase: 0.78, tipFront: 0.04, tipBack: 0.3, scatter: 0.1,
    swirl: 0.16, swirlJitter: 0.08,
    width: 0.0168, widthJitter: 0.0022, thick: 0.0078, loft: 1.088, shade: 0.95,
  },
  whorl: {
    count: 7, rootPhi: 0.045, tip: 0.4,
    width: 0.0195, widthJitter: 0.0015, thick: 0.0082, loft: 1.07, shade: 0.96,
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

export const HAIR_CLUMP_RECIPES: Partial<Record<HairStyleId, ClumpRecipe>> = {
  'ren-clump': REN_CLUMP,
};
