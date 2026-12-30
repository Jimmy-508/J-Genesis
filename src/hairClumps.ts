import * as THREE from 'three';
import type { SkullFitMetrics } from './hairLibrary';

/**
 * REN hair — SOLID CLUMP mechanism (catalog style 'ren-clump', 定版 2026-12-31).
 *
 * Why a new mechanism: Jimmy's live verdict on the ribbon system (ren-layered
 * and the whole strand catalog) was 「像西瓜皮」 — the defects are structural
 * to ribbons + base shell: an equal-thickness shell read as a watermelon
 * rind, ~190 parallel narrow ribbons read as stripes, the shell rim and the
 * ribbon rows form horizontal seam bands, and ribbon tips end in an
 * equidistant row of teeth. Patching parameters cannot remove any of those,
 * so this builder replaces the mechanism outright:
 *
 * - NO base shell, NO ribbons. The hairstyle is ~77 chunky SOLID clumps
 *   (the figurine / anime-figure approach): each clump is a swept volume
 *   whose cross-section is a teardrop hexagon — thick at the root, tapering
 *   along its length, ending in a true point.
 * - Coverage comes from the clumps themselves: wide roots are planted
 *   slightly inside the skull and overlap their neighbours, so there is no
 *   under-layer and no rim line anywhere. A dedicated whorl group roots
 *   almost at the pole so the crown centre shows no scalp from above.
 * - Every clump differs in width, thickness, length, sweep and shade
 *   (fixed-seed PRNG): no repeated spacing, no teeth row, no seam ring —
 *   root polar angles are staggered per clump precisely so no horizontal
 *   band can form.
 * - Flow follows the R2-01 REN design, with lengths ruled by Jimmy
 *   (2026-12-31): fringe tips land ON the brow line (the brow band sits at
 *   polar angle ≈1.43–1.47 on this skull fit — centre y = eye +0.008, brow
 *   ≈ eye +0.02), side clumps run along the ear line down past the ear,
 *   and the back rows layer down over the nape to the upper neck, ending
 *   in a centre nape point. Short hair read as a watermelon shell largely
 *   because the lengths stopped mid-forehead / mid-skull.
 *
 * Jimmy approved the mechanism on the v3 prototype (2026-12-31) and ruled
 * it REN's official style: registered in HAIR_STYLE_CATALOG as 'ren-clump'
 * (「REN・束感層次」) and set as the male default. ren-layered stays in the
 * catalog untouched as the previous generation.
 */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic PRNG (mulberry32) — same discipline as hairLibrary. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ClumpSpec {
  /** Root azimuth (0 = front +Z, ±π/2 = sides, π = back). */
  theta0: number;
  /** Root polar angle from crown (rad). Staggered per clump — never a ring. */
  phi0: number;
  /** Azimuth drift from root to tip (the clump's sweep). */
  dTheta: number;
  /** Tip polar angle (rad). */
  phi1: number;
  /** Root half-width across the flow (m). */
  halfWidth: number;
  /** Root half-thickness along the skull normal (m). */
  halfThick: number;
  /** Mid-length loft (ellipsoid radius multiplier) — how proud the clump sits. */
  peakLoft: number;
  /** Per-clump shade multiplier (breaks up the uniform plastic read). */
  shadeMul: number;
}

const RING_SIDES = 6; // teardrop hexagon cross-section
const RING_COUNT = 7; // stations along the clump before the apex

function appendClump(
  spec: ClumpSpec,
  skullPt: (theta: number, phi: number, loft: number) => THREE.Vector3,
  skullCenter: THREE.Vector3,
  outPos: number[],
  outCol: number[],
  outIdx: number[]
): void {
  const startVert = outPos.length / 3;

  // Centreline: root embedded just under the surface, body riding proud at
  // peakLoft, tip settling back toward the head so the point lands ON the
  // hair mass instead of floating off it.
  const lofts = [0.992, spec.peakLoft, spec.peakLoft - 0.018, 1.018];
  const ctrl: THREE.Vector3[] = [];
  const spans = [0, 0.38, 0.72, 1];
  for (let i = 0; i < 4; i++) {
    const t = spans[i];
    ctrl.push(
      skullPt(
        spec.theta0 + spec.dTheta * t,
        spec.phi0 + (spec.phi1 - spec.phi0) * t,
        lofts[i]
      )
    );
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const outDir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const v = new THREE.Vector3();

  // Rings up to t=0.93, then a single apex vertex at t=1 (a true point).
  for (let s = 0; s < RING_COUNT; s++) {
    const t = (s / (RING_COUNT - 1)) * 0.93;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();
    outDir.copy(pt).sub(skullCenter);
    outDir.addScaledVector(tan, -outDir.dot(tan));
    if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, 1);
    outDir.normalize();
    side.crossVectors(tan, outDir).normalize();

    // Chunky profile: stays near full until ~60% then tapers fast to the tip.
    const prof = Math.pow(1 - t, 0.45);
    const hw = spec.halfWidth * prof;
    const ht = spec.halfThick * prof;

    for (let k = 0; k < RING_SIDES; k++) {
      const ang = (k / RING_SIDES) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      // Teardrop: fuller on the outside (+out), flatter against the head.
      const outScale = sa > 0 ? 1.12 : 0.78;
      v.copy(pt)
        .addScaledVector(side, ca * hw)
        .addScaledVector(outDir, sa * ht * outScale);
      outPos.push(v.x, v.y, v.z);
      const shade =
        clamp(
          (0.52 + (1.0 - 0.52) * t) * spec.shadeMul * (0.92 + 0.14 * Math.max(0, sa)),
          0.34,
          1.2
        );
      outCol.push(shade, shade, shade);
    }
  }
  // Apex.
  curve.getPoint(1, pt);
  outPos.push(pt.x, pt.y, pt.z);
  const tipShade = clamp(1.02 * spec.shadeMul, 0.34, 1.2);
  outCol.push(tipShade, tipShade, tipShade);
  const apex = startVert + RING_COUNT * RING_SIDES;

  for (let s = 0; s < RING_COUNT - 1; s++) {
    const r0 = startVert + s * RING_SIDES;
    const r1 = r0 + RING_SIDES;
    for (let k = 0; k < RING_SIDES; k++) {
      const k1 = (k + 1) % RING_SIDES;
      outIdx.push(r0 + k, r1 + k, r0 + k1, r0 + k1, r1 + k, r1 + k1);
    }
  }
  const lastRing = startVert + (RING_COUNT - 1) * RING_SIDES;
  for (let k = 0; k < RING_SIDES; k++) {
    const k1 = (k + 1) % RING_SIDES;
    outIdx.push(lastRing + k, apex, lastRing + k1);
  }
}

export interface RenClumpHairResult {
  geometry: THREE.BufferGeometry;
  clumps: number;
}

/**
 * Builds REN's hairstyle from solid tapered clumps only (no shell, no
 * ribbons). Deterministic: fixed seed, same input fit -> same geometry.
 */
export function buildRenClumpHair(fit: SkullFitMetrics): RenClumpHairResult {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rng = mulberry32(0x52656e33); // 'Ren3' — do not change: reproducible prototype

  const c = fit.center;
  const skullPt = (theta: number, phi: number, loft: number): THREE.Vector3 => {
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    return new THREE.Vector3(
      c.x + Math.sin(theta) * sp * fit.rx * loft,
      c.y + cp * fit.ry * loft,
      c.z + Math.cos(theta) * sp * fit.rz * loft
    );
  };

  const specs: ClumpSpec[] = [];
  const push = (s: ClumpSpec) => specs.push(s);

  // 1) Fringe — 13 separated clumps, diagonally swept (R2-01), tips landing
  //    ON the brow line (Jimmy 2026-12-31: the v3 tips stopped mid-forehead
  //    at phi <= 1.31, a big part of the watermelon-shell read). Brow band
  //    centre is at phi ~= 1.45 on this fit. The tip lengths follow the
  //    R2-01 edge: centre spikes longest (into the brow band), grading
  //    shorter toward the temples, with wide seeded scatter — a uniform
  //    tip line reads as a blunt curtain, not as separated spikes. Root
  //    phi staggered on two levels so no horizontal root band can appear.
  //    Tips stay ~13mm above the eye line, so nothing sheets over the eyes.
  const fringeCount = 13;
  for (let i = 0; i < fringeCount; i++) {
    const u = (i / (fringeCount - 1)) * 2 - 1; // -1 right .. +1 left
    const tipPhi = clamp(
      1.49 + 0.02 * (1 - Math.abs(u)) - 0.16 * Math.pow(Math.abs(u), 1.5) + (rng() - 0.5) * 0.18,
      1.31,
      1.53
    );
    push({
      theta0: u * 0.98 + (rng() - 0.5) * 0.05,
      phi0: 0.5 + (i % 2) * 0.07 + rng() * 0.03,
      dTheta: -(0.1 + 0.13 * (u * 0.5 + 0.5)) + (rng() - 0.5) * 0.06,
      phi1: tipPhi,
      halfWidth: 0.0162 - 0.0038 * Math.abs(u) + rng() * 0.002,
      halfThick: 0.0072,
      peakLoft: 1.075,
      shadeMul: 0.94 + rng() * 0.1,
    });
  }

  // 2) Crown mass — 14 clumps radiating from a slightly-back whorl,
  //    flowing outward and down over the fringe / side / back roots.
  const crownCount = 14;
  for (let k = 0; k < crownCount; k++) {
    const baseTheta = (k / crownCount) * Math.PI * 2 + 0.3;
    const frontness = Math.max(0, Math.cos(baseTheta));
    const backness = Math.max(0, -Math.cos(baseTheta));
    const phi1 = 0.78 + frontness * -0.04 + backness * 0.3 + rng() * 0.1;
    push({
      theta0: baseTheta + (rng() - 0.5) * 0.08,
      phi0: 0.12 + rng() * 0.1,
      dTheta: 0.16 + (rng() - 0.5) * 0.08,
      phi1,
      halfWidth: 0.0168 + rng() * 0.0022,
      halfThick: 0.0078,
      peakLoft: 1.088,
      shadeMul: 0.95 + rng() * 0.1,
    });
  }

  // 2b) Whorl plug — 7 short clumps rooted almost AT the pole (phi ~0.05),
  //     flowing outward under the crown mass. The crown ring alone leaves a
  //     bare diamond of scalp at the very centre of the whorl (visible in
  //     the v3 top view); these wide, low roots converge on the pole and
  //     close it, their tips tucking beneath the crown clumps.
  const whorlCount = 7;
  for (let k = 0; k < whorlCount; k++) {
    push({
      theta0: (k / whorlCount) * Math.PI * 2 + 0.55 + (rng() - 0.5) * 0.12,
      phi0: 0.045 + rng() * 0.02,
      dTheta: (k % 2 === 0 ? 1 : -1) * (0.08 + rng() * 0.08),
      phi1: 0.4 + rng() * 0.09,
      halfWidth: 0.0195 + rng() * 0.0015,
      halfThick: 0.0082,
      peakLoft: 1.07,
      shadeMul: 0.96 + rng() * 0.08,
    });
  }

  // 3) Sides — 7 clumps per side running down along the ear line: a narrow
  //    sideburn point in front of the ear, the rest covering the ear's upper
  //    half; lengths grade longer toward the back (Jimmy 2026-12-31: side
  //    lengths must connect fringe and back hair, not stop at mid-ear) so
  //    the rear side clumps reach below the ear toward the nape.
  for (const s of [1, -1]) {
    for (let j = 0; j < 7; j++) {
      const isSideburn = j === 0;
      push({
        theta0: s * (1.02 + j * 0.135) + (rng() - 0.5) * 0.04,
        phi0: 0.44 + (j % 2) * 0.08 + rng() * 0.03,
        dTheta: s * (0.04 + j * 0.028),
        phi1: (isSideburn ? 1.58 : 1.66 + j * 0.05) + rng() * 0.1,
        halfWidth: isSideburn ? 0.0105 : 0.0168 + rng() * 0.002,
        halfThick: 0.0068,
        peakLoft: 1.066,
        shadeMul: 0.93 + rng() * 0.1,
      });
    }
  }

  // 3b) Rear-side locks — 3 clumps per side behind the ear, flowing down
  //     past the ear's lower edge to the nape: without them the quadrant
  //     behind/below the ear (between the side row's end and the back
  //     rows' azimuth range) is a bare skin band in the side view, as the
  //     v3 screenshots showed. The third lock bridges into the back lower
  //     row's azimuth range so side and back coverage is continuous.
  for (const s of [1, -1]) {
    for (let j = 0; j < 3; j++) {
      push({
        theta0: s * (1.9 + j * 0.15) + (rng() - 0.5) * 0.04,
        phi0: 0.5 + j * 0.26 + rng() * 0.03,
        dTheta: s * 0.05,
        phi1: 1.98 + j * 0.07 + rng() * 0.1,
        halfWidth: 0.0168 + rng() * 0.002,
        halfThick: 0.007,
        peakLoft: 1.06,
        shadeMul: 0.92 + rng() * 0.1,
      });
    }
  }

  // 4) Back upper row — 11 clumps fanning over the back of the head,
  //    tips reaching past the occipital line over the lower row's roots.
  const backUp = 11;
  for (let k = 0; k < backUp; k++) {
    const u = (k / (backUp - 1)) * 2 - 1;
    push({
      theta0: Math.PI + u * 1.0 + (rng() - 0.5) * 0.04,
      phi0: 0.38 + (k % 2) * 0.07 + rng() * 0.03,
      dTheta: u * 0.1,
      phi1: 1.58 + (1 - Math.abs(u)) * 0.06 + rng() * 0.08,
      halfWidth: 0.0164 + rng() * 0.002,
      halfThick: 0.0075,
      peakLoft: 1.08,
      shadeMul: 0.94 + rng() * 0.1,
    });
  }

  // 5) Back lower row — 11 clumps rooted lower, staggered BETWEEN the upper
  //    row's roots, layering down over the nape to the UPPER NECK
  //    (phi ~2.04–2.32, R2-01 back view; v3 stopped at phi <= 2.02, mid-
  //    skull, which was the other half of the shell read). Centre longest,
  //    lengths scattered so the nape edge is broken, never a teeth row.
  const backLow = 11;
  for (let k = 0; k < backLow; k++) {
    const u = ((k + 0.5) / backLow) * 2 - 1;
    push({
      theta0: Math.PI + u * 1.06 + (rng() - 0.5) * 0.04,
      phi0: 0.88 + rng() * 0.06,
      dTheta: u * 0.07,
      phi1: clamp(2.12 + (1 - Math.abs(u)) * 0.12 + (rng() - 0.5) * 0.12, 2.04, 2.32),
      halfWidth: 0.0158 + rng() * 0.002,
      halfThick: 0.0072,
      peakLoft: 1.062,
      shadeMul: 0.92 + rng() * 0.1,
    });
  }

  // 6) Centre nape point — the single longer spike at the very centre of
  //    the nape (R2-01 back view), reaching furthest down the upper neck
  //    over the lower row.
  push({
    theta0: Math.PI,
    phi0: 0.98,
    dTheta: 0,
    phi1: 2.34,
    halfWidth: 0.0092,
    halfThick: 0.0058,
    peakLoft: 1.07,
    shadeMul: 0.97,
  });

  for (const spec of specs) appendClump(spec, skullPt, c, pos, col, idx);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geometry: geo, clumps: specs.length };
}
