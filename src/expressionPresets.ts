import type { ExpressionDomain } from './types';

/**
 * P5 Expression System — data layer.
 *
 * AU (action unit) keys address morphs in the SEPARATE expression pack
 * (public/assets/jg-expression-morphs.bin, built by
 * scripts/build-expression-morph-pack.py):
 *   - 34 official CC0-1.0 MPFB2 FACS units (asian variant), key == unit name
 *   - 12 L/R split keys (`<unit>_L` / `<unit>_R`) for six symmetric mouth
 *     units, split by an X-axis smoothstep partition of unity
 *   - 3 project-original procedural cheek units (`jg-cheek-*`)
 *
 * Expression is an INCREMENTAL layer over Shape: the resolved AU weights
 * are accumulated into the same hm08 delta buffer AFTER the sculpt morphs,
 * so zeroing every weight returns the mesh to the exact sculpted shape
 * (EXPRESSION_EDITOR.md section 1.2). Nothing here ever writes into the
 * shape domain.
 */

export const EXPRESSION_AU_KEYS = [
  // eyes (official MPFB2 units)
  'eye-left-closure', 'eye-right-closure',
  'eye-left-opened-up', 'eye-right-opened-up',
  'eye-left-slit', 'eye-right-slit',
  // eyebrows (official)
  'eyebrows-left-down', 'eyebrows-right-down',
  'eyebrows-left-up', 'eyebrows-right-up',
  'eyebrows-left-inner-up', 'eyebrows-right-inner-up',
  'eyebrows-left-extern-up', 'eyebrows-right-extern-up',
  // mouth (official)
  'mouth-open', 'mouth-corner-puller', 'mouth-pursing', 'mouth-protusion',
  'mouth-compression', 'mouth-depression', 'mouth-depression-retraction',
  'mouth-elevation', 'mouth-eversion', 'mouth-retraction',
  'mouth-upward-retraction', 'mouth-parling', 'mouth-part-later',
  // nose + neck (official)
  'nose-compression', 'nose-depression',
  'nose-left-dilatation', 'nose-right-dilatation',
  'nose-left-elevation', 'nose-right-elevation',
  'neck-platysma',
  // L/R splits of symmetric mouth units (derived, partition of unity)
  'mouth-corner-puller_L', 'mouth-corner-puller_R',
  'mouth-depression_L', 'mouth-depression_R',
  'mouth-depression-retraction_L', 'mouth-depression-retraction_R',
  'mouth-retraction_L', 'mouth-retraction_R',
  'mouth-part-later_L', 'mouth-part-later_R',
  'mouth-upward-retraction_L', 'mouth-upward-retraction_R',
  // procedural cheek units (project original)
  'jg-cheek-raiser', 'jg-cheek-puff', 'jg-cheek-suck',
] as const;

export type ExpressionAuKey = (typeof EXPRESSION_AU_KEYS)[number];

export const EXPRESSION_AU_KEY_SET: ReadonlySet<string> = new Set(EXPRESSION_AU_KEYS);

/** L/R mirror pairs used by the symmetry lock (raw AU weight layer only). */
const AU_MIRROR_PAIRS: Array<[string, string]> = [
  ['eye-left-closure', 'eye-right-closure'],
  ['eye-left-opened-up', 'eye-right-opened-up'],
  ['eye-left-slit', 'eye-right-slit'],
  ['eyebrows-left-down', 'eyebrows-right-down'],
  ['eyebrows-left-up', 'eyebrows-right-up'],
  ['eyebrows-left-inner-up', 'eyebrows-right-inner-up'],
  ['eyebrows-left-extern-up', 'eyebrows-right-extern-up'],
  ['nose-left-dilatation', 'nose-right-dilatation'],
  ['nose-left-elevation', 'nose-right-elevation'],
  ['mouth-corner-puller_L', 'mouth-corner-puller_R'],
  ['mouth-depression_L', 'mouth-depression_R'],
  ['mouth-depression-retraction_L', 'mouth-depression-retraction_R'],
  ['mouth-retraction_L', 'mouth-retraction_R'],
  ['mouth-part-later_L', 'mouth-part-later_R'],
  ['mouth-upward-retraction_L', 'mouth-upward-retraction_R'],
];

export interface ExpressionPresetDef {
  id: string;
  name: string;
  /** AU weights at strength 100 (each 0..1). */
  au: Partial<Record<ExpressionAuKey, number>>;
}

/**
 * The 16 quick expressions from EXPRESSION_EDITOR.md section 3.
 * Recipes are FACS combinations authored against the packed units;
 * asymmetric presets (smirk / contempt / confused) deliberately use the
 * L/R split keys. Character left is +X (`_L` keys).
 */
export const EXPRESSION_PRESETS: readonly ExpressionPresetDef[] = [
  { id: 'neutral', name: '無表情', au: {} },
  {
    id: 'happy', name: '開心',
    au: {
      'mouth-corner-puller': 0.85, 'jg-cheek-raiser': 0.7,
      'eye-left-slit': 0.35, 'eye-right-slit': 0.35,
      'mouth-elevation': 0.3, 'mouth-open': 0.25,
    },
  },
  {
    id: 'angry', name: '憤怒',
    au: {
      'eyebrows-left-down': 0.85, 'eyebrows-right-down': 0.85,
      'nose-left-dilatation': 0.5, 'nose-right-dilatation': 0.5,
      'mouth-compression': 0.55, 'mouth-depression-retraction': 0.35,
      'eye-left-slit': 0.3, 'eye-right-slit': 0.3,
    },
  },
  {
    id: 'sad', name: '悲傷',
    au: {
      'eyebrows-left-inner-up': 0.85, 'eyebrows-right-inner-up': 0.85,
      'mouth-depression': 0.75,
      'eye-left-closure': 0.18, 'eye-right-closure': 0.18,
    },
  },
  {
    id: 'surprised', name: '驚訝',
    au: {
      'eyebrows-left-up': 0.8, 'eyebrows-right-up': 0.8,
      'eye-left-opened-up': 0.75, 'eye-right-opened-up': 0.75,
      'mouth-open': 0.8,
    },
  },
  {
    id: 'fear', name: '恐懼',
    au: {
      'eyebrows-left-inner-up': 0.7, 'eyebrows-right-inner-up': 0.7,
      'eyebrows-left-up': 0.5, 'eyebrows-right-up': 0.5,
      'eye-left-opened-up': 0.6, 'eye-right-opened-up': 0.6,
      'mouth-part-later': 0.7, 'mouth-open': 0.35,
    },
  },
  {
    id: 'disgust', name: '厭惡',
    au: {
      'nose-compression': 0.85, 'mouth-elevation': 0.8,
      'eyebrows-left-down': 0.45, 'eyebrows-right-down': 0.45,
      'eye-left-slit': 0.35, 'eye-right-slit': 0.35,
      'nose-depression': 0.3,
    },
  },
  {
    id: 'smirk', name: '冷笑',
    au: {
      'mouth-corner-puller_L': 0.85, 'mouth-depression_R': 0.3,
      'eye-left-slit': 0.3, 'eye-right-slit': 0.3,
    },
  },
  {
    id: 'contempt', name: '輕蔑',
    au: {
      'mouth-retraction_L': 0.8, 'eyebrows-left-extern-up': 0.35,
      'jg-cheek-suck': 0.25,
    },
  },
  {
    id: 'focused', name: '專注',
    au: {
      'eyebrows-left-down': 0.5, 'eyebrows-right-down': 0.5,
      'eye-left-slit': 0.45, 'eye-right-slit': 0.45,
      'mouth-compression': 0.4,
    },
  },
  {
    id: 'confident', name: '自信',
    au: {
      'eyebrows-left-up': 0.25, 'eyebrows-right-up': 0.25,
      'mouth-corner-puller': 0.4, 'jg-cheek-raiser': 0.25,
    },
  },
  {
    id: 'confused', name: '疑惑',
    au: {
      'eyebrows-left-up': 0.8, 'eyebrows-right-down': 0.55,
      'mouth-depression_L': 0.45, 'mouth-corner-puller_R': 0.15,
    },
  },
  {
    id: 'pain', name: '痛苦',
    au: {
      'eye-left-closure': 0.9, 'eye-right-closure': 0.9,
      'eyebrows-left-down': 0.7, 'eyebrows-right-down': 0.7,
      'eyebrows-left-inner-up': 0.5, 'eyebrows-right-inner-up': 0.5,
      'nose-compression': 0.6, 'mouth-part-later': 0.6,
      'mouth-upward-retraction': 0.5, 'mouth-open': 0.3,
    },
  },
  {
    id: 'tired', name: '疲憊',
    au: {
      'eye-left-closure': 0.45, 'eye-right-closure': 0.45,
      'eyebrows-left-down': 0.18, 'eyebrows-right-down': 0.18,
      'mouth-open': 0.18, 'mouth-protusion': 0.15,
    },
  },
  {
    id: 'shout', name: '吶喊',
    au: {
      'mouth-open': 1.0, 'mouth-part-later': 0.6,
      'mouth-upward-retraction': 0.55, 'mouth-elevation': 0.4,
      'eyebrows-left-up': 0.55, 'eyebrows-right-up': 0.55,
      'nose-left-dilatation': 0.6, 'nose-right-dilatation': 0.6,
      'neck-platysma': 0.8,
    },
  },
  {
    id: 'grit', name: '咬牙',
    au: {
      'mouth-compression': 0.55, 'mouth-upward-retraction': 0.8,
      'mouth-part-later': 0.55,
      'nose-left-dilatation': 0.4, 'nose-right-dilatation': 0.4,
      'neck-platysma': 0.45,
      'eyebrows-left-down': 0.3, 'eyebrows-right-down': 0.3,
    },
  },
];

export const EXPRESSION_PRESET_BY_ID: ReadonlyMap<string, ExpressionPresetDef> = new Map(
  EXPRESSION_PRESETS.map((p) => [p.id, p])
);

export const EXPRESSION_PRESET_IDS: readonly string[] = EXPRESSION_PRESETS.map((p) => p.id);

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Resolves an ExpressionDomain into final AU weights (0..1) ready for
 * accumulateMpfbMorphs against the expression pack.
 *
 * Pipeline (EXPRESSION_EDITOR.md section 3 rules):
 *  1. Contributions: every active preset contributes recipe x strength;
 *     the legacy single `preset` field acts as a fallback (that preset at
 *     strength 100) only when the `presets` map is absent/empty.
 *  2. Raw AU `weights` are added as their own contribution layer. The
 *     symmetry lock mirrors THIS layer only (both sides take the pair max);
 *     authored preset recipes are performances and are never symmetrized
 *     (smirk/contempt/confused stay asymmetric by design).
 *  3. Soft clamp merge per AU: w = 1 - prod(1 - c_i), never exceeds 1.
 *  4. Antagonist resolution: eyelid state group per side (closure /
 *     opened-up / slit keep the dominant, others are damped), mouth-open
 *     damps pursing/compression, corner-puller vs depression net out per
 *     channel (symmetric, _L, _R).
 * Returns {} for a fully neutral expression — the sculpt engine then takes
 * its exact-rest fast path, guaranteeing a bit-exact return to the
 * sculpted shape.
 */
export function resolveExpressionAuWeights(
  expr: ExpressionDomain | undefined | null
): Record<string, number> {
  if (!expr) return {};
  const contributions = new Map<string, number[]>();
  const add = (key: string, value: number) => {
    if (!EXPRESSION_AU_KEY_SET.has(key)) return;
    const v = clamp01(value);
    if (v <= 1e-4) return;
    const arr = contributions.get(key);
    if (arr) arr.push(v);
    else contributions.set(key, [v]);
  };

  const presetMap = expr.presets ?? {};
  const presetEntries = Object.entries(presetMap).filter(
    ([id, s]) => EXPRESSION_PRESET_BY_ID.has(id) && typeof s === 'number' && s > 0.05
  );
  if (presetEntries.length > 0) {
    for (const [id, strength] of presetEntries) {
      const def = EXPRESSION_PRESET_BY_ID.get(id)!;
      const s = clamp01(strength / 100);
      for (const [auKey, w] of Object.entries(def.au)) {
        add(auKey, (w ?? 0) * s);
      }
    }
  } else if (expr.preset && expr.preset !== 'neutral' && EXPRESSION_PRESET_BY_ID.has(expr.preset)) {
    const def = EXPRESSION_PRESET_BY_ID.get(expr.preset)!;
    for (const [auKey, w] of Object.entries(def.au)) {
      add(auKey, w ?? 0);
    }
  }

  const rawWeights: Record<string, number> = { ...(expr.weights ?? {}) };
  if (expr.symmetryLocked) {
    for (const [l, r] of AU_MIRROR_PAIRS) {
      const m = Math.max(rawWeights[l] ?? 0, rawWeights[r] ?? 0);
      if (m > 0) {
        rawWeights[l] = m;
        rawWeights[r] = m;
      }
    }
  }
  for (const [key, v] of Object.entries(rawWeights)) {
    if (typeof v === 'number' && Number.isFinite(v)) add(key, v);
  }

  const merged: Record<string, number> = {};
  for (const [key, arr] of contributions.entries()) {
    let prod = 1;
    for (const c of arr) prod *= 1 - c;
    merged[key] = 1 - prod;
  }

  // --- antagonist resolution -------------------------------------------
  const dampGroup = (keys: string[]) => {
    let maxKey = '';
    let maxVal = 0;
    for (const k of keys) {
      const v = merged[k] ?? 0;
      if (v > maxVal) {
        maxVal = v;
        maxKey = k;
      }
    }
    if (!maxKey || maxVal <= 0) return;
    for (const k of keys) {
      if (k !== maxKey && merged[k] !== undefined) {
        merged[k] *= 1 - maxVal * 0.85;
      }
    }
  };
  dampGroup(['eye-left-closure', 'eye-left-opened-up', 'eye-left-slit']);
  dampGroup(['eye-right-closure', 'eye-right-opened-up', 'eye-right-slit']);

  const open = merged['mouth-open'] ?? 0;
  if (open > 0) {
    if (merged['mouth-pursing'] !== undefined) merged['mouth-pursing'] *= 1 - open * 0.8;
    if (merged['mouth-compression'] !== undefined) merged['mouth-compression'] *= 1 - open * 0.45;
  }
  for (const suffix of ['', '_L', '_R'] as const) {
    const pullKey = `mouth-corner-puller${suffix}`;
    const depKey = `mouth-depression${suffix}`;
    const pull = merged[pullKey] ?? 0;
    const dep = merged[depKey] ?? 0;
    if (pull > 0 && dep > 0) {
      merged[pullKey] = Math.max(0, pull - dep * 0.65);
      merged[depKey] = Math.max(0, dep - pull * 0.65);
    }
  }

  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(merged)) {
    if (v > 1e-3) out[key] = clamp01(v);
  }
  return out;
}

/** True when the domain carries no audible expression (all layers zero). */
export function isExpressionNeutral(expr: ExpressionDomain | undefined | null): boolean {
  return Object.keys(resolveExpressionAuWeights(expr)).length === 0;
}
