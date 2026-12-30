import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeMorphTargetWeights,
  createNeutralProject,
  parseAndValidateProjectJson,
  parseAndValidateStudioProjectJson,
  serializeProjectJson,
} from '../src/projectSchema';
import { TEMPLATE_REGISTRY } from '../src/templates';
import type { TemplateManifest } from '../src/types';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const maleManifest = JSON.parse(
  fs.readFileSync(path.join(WORKSPACE, 'public/assets/jg-adult-male.template.json'), 'utf8')
) as TemplateManifest;
const exampleMaleText = fs.readFileSync(path.join(WORKSPACE, 'example.json'), 'utf8');
const exampleNeutralText = fs.readFileSync(
  path.join(WORKSPACE, 'public/assets/example-neutral.json'),
  'utf8'
);

describe('Project JSON Schema, Validation & Multi-Template Compatibility', () => {
  it('accepts default adult male example.json against current male manifest', () => {
    const res = parseAndValidateProjectJson(
      exampleMaleText,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.templateId).toBe('jg-adult-male');
      expect(res.data.templateVersion).toBe('0.1.0');
      expect(res.data.style).toBe('toon3');
    }
  });

  it('accepts legacy Phase 0 neutral project JSON for backward-compatible template loading', () => {
    const res = parseAndValidateProjectJson(
      exampleNeutralText,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.templateId).toBe('jg-adult-demo');
      expect(res.data.templateVersion).toBe('0.2.0');
    }
  });

  it('round-trips serialized UTF-8 JSON without precision loss', () => {
    const orig = createNeutralProject(maleManifest.templateId, maleManifest.templateVersion);
    orig.shape.shoulderWidth = 100;
    orig.shape.upperArm = 32;
    orig.pose.rightElbowDeg = 86;
    orig.pose.rightIndexPipDeg = 75;
    orig.style = 'clay';

    const text = serializeProjectJson(orig);
    const parsed = parseAndValidateProjectJson(
      text,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toEqual(orig);
    }
  });

  it('rejects malformed JSON with clear error', () => {
    const res = parseAndValidateProjectJson(
      '{ "schemaVersion": 1, broken',
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.field).toBe('json');
      expect(res.error).toContain('JSON');
    }
  });

  it('rejects mismatched templateVersion, unknown templateId, and wrong schemaVersion', () => {
    const wrongVer = JSON.stringify({
      ...createNeutralProject(maleManifest.templateId, '9.9.9'),
    });
    const r1 = parseAndValidateProjectJson(
      wrongVer,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.field).toBe('templateVersion');

    const unknownTpl = JSON.stringify({
      ...createNeutralProject('jg-unknown-rig', '1.0.0'),
    });
    const r2 = parseAndValidateProjectJson(
      unknownTpl,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.field).toBe('templateId');

    const wrongSchema = JSON.stringify({
      ...createNeutralProject(maleManifest.templateId, maleManifest.templateVersion),
      schemaVersion: 2,
    });
    const r3 = parseAndValidateProjectJson(
      wrongSchema,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.field).toBe('schemaVersion');
  });

  it('guides .jmodel recipe files dropped on the project importer to the recipe import entries', () => {
    const jmodel = JSON.stringify({
      formatVersion: 1,
      characterId: 'jmodel-test',
      characterName: 'TEST',
      templateId: maleManifest.templateId,
      shape: { version: 1, params: {}, sculpt: {} },
      appearance: { hairStyleId: 'ren-layered' },
    });
    const res = parseAndValidateStudioProjectJson(
      jmodel,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('.jmodel 角色配方檔');
      expect(res.error).toContain('參數表 → 匯入角色參數 JSON');
      expect(res.error).toContain('角色庫 → 匯入 .jmodel');
    }

    // formatVersion alone (no shape/appearance) is not recipe-shaped: generic error stays.
    const notRecipe = JSON.stringify({ formatVersion: 1, characterId: 'x' });
    const res2 = parseAndValidateStudioProjectJson(
      notRecipe,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('不支援的專案格式版本');

    // A present-but-wrong schemaVersion keeps the generic error even with recipe-like fields.
    const wrongSchema = JSON.stringify({ schemaVersion: 99, formatVersion: 1, shape: {} });
    const res3 = parseAndValidateStudioProjectJson(
      wrongSchema,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res3.ok).toBe(false);
    if (!res3.ok) expect(res3.error).toContain('不支援的專案格式版本');
  });

  it('rejects out-of-range shape and pose values', () => {
    const badShape = createNeutralProject(maleManifest.templateId, maleManifest.templateVersion);
    badShape.shape.shoulderWidth = 150;
    const r1 = parseAndValidateProjectJson(
      JSON.stringify(badShape),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.field).toBe('shape.shoulderWidth');

    const badPip = createNeutralProject(maleManifest.templateId, maleManifest.templateVersion);
    badPip.pose.rightIndexPipDeg = 95;
    const r2 = parseAndValidateProjectJson(
      JSON.stringify(badPip),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.field).toBe('pose.rightIndexPipDeg');
  });

  it('rejects unknown fields or remote resource URLs (whitelist enforcement)', () => {
    const malicious = {
      ...createNeutralProject(maleManifest.templateId, maleManifest.templateVersion),
      remoteModelUrl: 'https://evil.example/model.glb',
    };
    const res = parseAndValidateProjectJson(
      JSON.stringify(malicious),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.field).toBe('remoteModelUrl');
  });

  it('evaluates bidirectional morph target weights deterministically from neutral 50', () => {
    const p = createNeutralProject(maleManifest.templateId, maleManifest.templateVersion);
    p.shape.shoulderWidth = 0;
    p.shape.upperArm = 100;
    p.shape.eyeSpacing = 75;
    p.shape.noseProjection = 25;

    const w = computeMorphTargetWeights(p, maleManifest);
    expect(w['measure-shoulder-dist-decr']).toBeCloseTo(1, 6);
    expect(w['measure-shoulder-dist-incr']).toBeCloseTo(0, 6);
    expect(w['measure-upperarm-circ-decr']).toBeCloseTo(0, 6);
    expect(w['measure-upperarm-circ-incr']).toBeCloseTo(1, 6);
    expect(w['l-eye-trans-out']).toBeCloseTo(0.5, 6);
    expect(w['r-eye-trans-out']).toBeCloseTo(0.5, 6);
    expect(w['l-eye-trans-in']).toBeCloseTo(0, 6);
    expect(w['nose-scale-depth-decr']).toBeCloseTo(0.5, 6);
    expect(w['nose-scale-depth-incr']).toBeCloseTo(0, 6);
  });
});
