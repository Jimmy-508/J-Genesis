import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPRESSION_AU_KEYS,
  EXPRESSION_PRESETS,
  isExpressionNeutral,
  resolveExpressionAuWeights,
} from '../src/expressionPresets';
import {
  accumulateMpfbMorphs,
  type LoadedMpfbMorphPack,
  type MorphPackIndex,
} from '../src/mpfbMorphPack';
import {
  createStudioProject,
  parseAndValidateStudioProjectJson,
  serializeProjectJson,
} from '../src/projectSchema';
import type { ExpressionDomain } from '../src/types';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const VERTS = 19158;

function expr(partial: Partial<ExpressionDomain>): ExpressionDomain {
  return { version: 1, preset: 'neutral', symmetryLocked: true, weights: {}, ...partial };
}

describe('P5 expression sanitize (projectSchema)', () => {
  it('keeps AU weights and preset strengths instead of dropping them', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    const raw = JSON.parse(serializeProjectJson(doc)) as Record<string, unknown>;
    raw.expression = {
      version: 1,
      preset: 'happy',
      symmetryLocked: false,
      weights: { 'mouth-open': 0.5, 'eye-left-closure': 2, 'not-a-real-au': 0.9, 'mouth-pursing': 'x' },
      presets: { happy: 80, angry: 250, bogus: 50, neutral: 100 },
    };
    const res = parseAndValidateStudioProjectJson(
      JSON.stringify(raw),
      'jg-adult-male',
      '0.1.0'
    );
    expect(res.ok).toBe(true);
    if (!res.ok || res.data.schemaVersion !== 2) return;
    const e = res.data.expression;
    expect(e.preset).toBe('happy');
    expect(e.symmetryLocked).toBe(false);
    // valid key kept, out-of-range clamped to 1, unknown key dropped,
    // non-number dropped
    expect(e.weights).toEqual({ 'mouth-open': 0.5, 'eye-left-closure': 1 });
    // strengths clamped to 100, unknown preset + neutral dropped
    expect(e.presets).toEqual({ happy: 80, angry: 100 });
  });

  it('round-trips the full expression domain through serialize/parse', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.expression = expr({
      preset: 'smirk',
      symmetryLocked: false,
      weights: { 'mouth-corner-puller_L': 0.85, 'jg-cheek-suck': 0.25 },
      presets: { smirk: 100, happy: 40 },
    });
    const res = parseAndValidateStudioProjectJson(
      serializeProjectJson(doc),
      'jg-adult-male',
      '0.1.0'
    );
    expect(res.ok).toBe(true);
    if (!res.ok || res.data.schemaVersion !== 2) return;
    expect(res.data.expression).toEqual(doc.expression);
  });

  it('legacy documents without weights/presets still load as neutral', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    const raw = JSON.parse(serializeProjectJson(doc)) as Record<string, unknown>;
    raw.expression = { version: 1, preset: 'neutral', symmetryLocked: true };
    const res = parseAndValidateStudioProjectJson(
      JSON.stringify(raw),
      'jg-adult-male',
      '0.1.0'
    );
    expect(res.ok).toBe(true);
    if (!res.ok || res.data.schemaVersion !== 2) return;
    expect(res.data.expression.weights).toEqual({});
    expect(isExpressionNeutral(res.data.expression)).toBe(true);
  });
});

describe('P5 expression resolver', () => {
  it('neutral resolves to exactly zero AU weights', () => {
    expect(resolveExpressionAuWeights(expr({}))).toEqual({});
    expect(resolveExpressionAuWeights(expr({ presets: {} }))).toEqual({});
    expect(resolveExpressionAuWeights(undefined)).toEqual({});
    expect(resolveExpressionAuWeights(null)).toEqual({});
  });

  it('happy at 100 yields its recipe through the soft clamp', () => {
    const au = resolveExpressionAuWeights(expr({ presets: { happy: 100 } }));
    expect(au['mouth-corner-puller']).toBeCloseTo(0.85, 5);
    expect(au['jg-cheek-raiser']).toBeCloseTo(0.7, 5);
    expect(au['mouth-open']).toBeCloseTo(0.25, 5);
  });

  it('legacy single preset field acts as a full-strength fallback', () => {
    const au = resolveExpressionAuWeights(expr({ preset: 'angry' }));
    expect(au['eyebrows-left-down']).toBeCloseTo(0.85, 5);
    // ...but an explicit presets map wins over the legacy field
    const au2 = resolveExpressionAuWeights(expr({ preset: 'angry', presets: { happy: 100 } }));
    expect(au2['eyebrows-left-down']).toBeUndefined();
    expect(au2['mouth-corner-puller']).toBeCloseTo(0.85, 5);
  });

  it('soft clamp merge never exceeds 1', () => {
    const au = resolveExpressionAuWeights(
      expr({ presets: { happy: 100 }, weights: { 'mouth-corner-puller': 1 } })
    );
    expect(au['mouth-corner-puller']).toBe(1);
    const au2 = resolveExpressionAuWeights(
      expr({ presets: { happy: 50 }, weights: { 'mouth-corner-puller': 0.5 } })
    );
    // 1 - (1-0.425)(1-0.5) = 0.7125
    expect(au2['mouth-corner-puller']).toBeCloseTo(0.7125, 5);
  });

  it('antagonist: dominant eyelid state damps the others', () => {
    const au = resolveExpressionAuWeights(
      expr({ weights: { 'eye-left-closure': 1, 'eye-left-opened-up': 1, 'eye-left-slit': 0.5 } })
    );
    expect(au['eye-left-closure']).toBe(1);
    expect(au['eye-left-opened-up']).toBeCloseTo(0.15, 5);
    expect(au['eye-left-slit']).toBeCloseTo(0.075, 5);
  });

  it('antagonist: mouth-open damps pursing; pull vs depression net out', () => {
    const au = resolveExpressionAuWeights(
      expr({ weights: { 'mouth-open': 1, 'mouth-pursing': 0.8 } })
    );
    expect(au['mouth-pursing']).toBeCloseTo(0.16, 5);
    const au2 = resolveExpressionAuWeights(
      expr({ weights: { 'mouth-corner-puller': 0.8, 'mouth-depression': 0.8 } })
    );
    expect(au2['mouth-corner-puller']).toBeCloseTo(0.8 - 0.8 * 0.65, 5);
    expect(au2['mouth-depression']).toBeCloseTo(0.8 - 0.8 * 0.65, 5);
  });

  it('symmetry lock mirrors the raw AU layer only', () => {
    const locked = resolveExpressionAuWeights(
      expr({ symmetryLocked: true, weights: { 'eye-left-closure': 0.8 } })
    );
    expect(locked['eye-left-closure']).toBeCloseTo(0.8, 5);
    expect(locked['eye-right-closure']).toBeCloseTo(0.8, 5);
    const unlocked = resolveExpressionAuWeights(
      expr({ symmetryLocked: false, weights: { 'eye-left-closure': 0.8 } })
    );
    expect(unlocked['eye-right-closure']).toBeUndefined();
  });

  it('asymmetric presets stay asymmetric even with the lock on', () => {
    const au = resolveExpressionAuWeights(
      expr({ symmetryLocked: true, presets: { smirk: 100 } })
    );
    expect(au['mouth-corner-puller_L']).toBeCloseTo(0.85, 5);
    expect(au['mouth-corner-puller_R']).toBeUndefined();
    const confused = resolveExpressionAuWeights(
      expr({ symmetryLocked: true, presets: { confused: 100 } })
    );
    expect(confused['eyebrows-left-up']).toBeCloseTo(0.65, 5);
    expect(confused['eyebrows-right-down']).toBeCloseTo(0.45, 5);
  });
});

describe('P5 expression morph pack (real vertex measurement)', () => {
  const index = JSON.parse(
    fs.readFileSync(path.join(WORKSPACE, 'public/assets/jg-expression-morphs.json'), 'utf8')
  ) as MorphPackIndex & { expressionPack: { splitUnits: string[] } };
  const binBuf = fs.readFileSync(path.join(WORKSPACE, 'public/assets/jg-expression-morphs.bin'));
  const pack: LoadedMpfbMorphPack = {
    index,
    view: new DataView(binBuf.buffer, binBuf.byteOffset, binBuf.byteLength),
    scale: index.scaleMetersPerUnit,
  };
  // base mesh positions (decimetres, Y-up) for the face-region mask
  const baseText = fs.readFileSync(
    path.join(WORKSPACE, 'assets/source/mpfb2/3dobjs/base.obj'),
    'utf8'
  );
  const baseY: number[] = [];
  for (const line of baseText.split('\n')) {
    if (line.startsWith('v ')) baseY.push(Number(line.split(/\s+/)[2]));
  }

  function accumulate(weights: Record<string, number>): Float32Array {
    const out = new Float32Array(VERTS * 3);
    accumulateMpfbMorphs(pack, weights, out);
    return out;
  }

  /** Max displacement (mm) over face vertices. The hm08 base is
   *  origin-centred (y in [-8.45, +8.50] dm), so the face band is the top
   *  of the mesh: chin/jaw start around y = 6.2 dm, crown at 8.50. */
  function maxFaceDisplacementMm(buf: Float32Array): number {
    let max = 0;
    for (let vi = 0; vi < VERTS; vi++) {
      if (baseY[vi] < 6.2) continue;
      const dx = buf[vi * 3];
      const dy = buf[vi * 3 + 1];
      const dz = buf[vi * 3 + 2];
      const magMm = Math.sqrt(dx * dx + dy * dy + dz * dz) * 1000;
      if (magMm > max) max = magMm;
    }
    return max;
  }

  it('pack contains exactly the 49 catalogued AU keys', () => {
    expect(baseY.length).toBe(VERTS);
    expect(Object.keys(index.morphs).sort()).toEqual([...EXPRESSION_AU_KEYS].sort());
  });

  it('empty weights accumulate to an all-zero buffer (exact return to shape)', () => {
    const buf = accumulate({});
    expect(buf.every((v) => v === 0)).toBe(true);
    // and re-accumulating zero over a posed buffer (clearFirst) restores zero
    const posed = accumulate(resolveExpressionAuWeights(expr({ presets: { happy: 100 } })));
    expect(maxFaceDisplacementMm(posed)).toBeGreaterThan(0);
    accumulateMpfbMorphs(pack, {}, posed);
    expect(posed.every((v) => v === 0)).toBe(true);
  });

  it('L/R split keys reconstruct their symmetric source unit', () => {
    for (const unit of index.expressionPack.splitUnits) {
      const whole = accumulate({ [unit]: 1 });
      const split = accumulate({ [`${unit}_L`]: 1, [`${unit}_R`]: 1 });
      let maxErrMm = 0;
      for (let i = 0; i < whole.length; i++) {
        const err = Math.abs(whole[i] - split[i]) * 1000;
        if (err > maxErrMm) maxErrMm = err;
      }
      // two independent int16 roundings: <= 2 quanta (0.02 mm)
      expect(maxErrMm, unit).toBeLessThanOrEqual(0.021);
    }
  });

  it('every non-neutral quick preset measurably displaces face vertices', () => {
    for (const preset of EXPRESSION_PRESETS) {
      const au = resolveExpressionAuWeights(expr({ presets: { [preset.id]: 100 } }));
      const maxMm = maxFaceDisplacementMm(accumulate(au));
      if (preset.id === 'neutral') {
        expect(maxMm, preset.id).toBe(0);
      } else {
        expect(maxMm, preset.id).toBeGreaterThanOrEqual(0.8);
      }
    }
  });

  it('procedural cheek units displace the cheek region', () => {
    for (const key of ['jg-cheek-raiser', 'jg-cheek-puff', 'jg-cheek-suck']) {
      const maxMm = maxFaceDisplacementMm(accumulate({ [key]: 1 }));
      expect(maxMm, key).toBeGreaterThanOrEqual(2.5);
    }
  });
});
