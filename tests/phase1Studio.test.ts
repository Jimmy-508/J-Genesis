import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANATOMY_NODES,
  classifyHitToAnatomicalPart,
  getAncestorIds,
  type HitClassificationInput,
} from '../src/anatomyMap';
import { EditHistoryManager } from '../src/history';
import {
  applyEditableSnapshot,
  computeMorphTargetWeights,
  createStudioProject,
  extractEditableSnapshot,
  parseAndValidateStudioProjectJson,
  serializeProjectJson,
  toLegacyV1,
} from '../src/projectSchema';
import { resolveAssetUrl, TEMPLATE_REGISTRY } from '../src/templates';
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

describe('Phase 1: 9-Domain Studio Project Schema (v2) & Legacy v1 Migration', () => {
  it('creates a valid 9-domain StudioProjectDocument with all independent domains', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0', '測試工作室角色');
    expect(doc.schemaVersion).toBe(2);
    expect(doc.shape.version).toBe(1);
    expect(doc.pose.version).toBe(1);
    expect(doc.expression.version).toBe(1);
    expect(doc.gaze.version).toBe(1);
    expect(doc.outfit.version).toBe(1);
    expect(doc.material.version).toBe(1);
    expect(doc.rendering.version).toBe(1);
    expect(doc.motion.version).toBe(1);
    expect(doc.camera.version).toBe(1);

    const text = serializeProjectJson(doc);
    const parsed = parseAndValidateStudioProjectJson(
      text,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.migratedFromV1).toBe(false);
      expect(parsed.data.projectName).toBe('測試工作室角色');
      expect(parsed.data.shape.params).toEqual(doc.shape.params);
      expect(parsed.data.pose.joints).toEqual(doc.pose.joints);
      expect(parsed.data.rendering.outlineEnabled).toBe(true);
    }
  });

  it('losslessly migrates legacy v1 male and neutral projects into v2 StudioProjectDocument', () => {
    const resMale = parseAndValidateStudioProjectJson(
      exampleMaleText,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(resMale.ok).toBe(true);
    if (resMale.ok) {
      expect(resMale.migratedFromV1).toBe(true);
      expect(resMale.data.schemaVersion).toBe(2);
      expect(resMale.data.templateId).toBe('jg-adult-male');
      expect(resMale.data.templateVersion).toBe('0.1.0');
      const backToV1 = toLegacyV1(resMale.data);
      expect(backToV1).toEqual(JSON.parse(exampleMaleText));
    }

    const resNeutral = parseAndValidateStudioProjectJson(
      exampleNeutralText,
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(resNeutral.ok).toBe(true);
    if (resNeutral.ok) {
      expect(resNeutral.migratedFromV1).toBe(true);
      expect(resNeutral.data.templateId).toBe('jg-adult-demo');
      expect(resNeutral.data.templateVersion).toBe('0.2.0');
      expect(resNeutral.data.outfit.slots.top).toBe('demo-tee-slate');
    }
  });

  it('enforces domain independence: changing rendering/shape does not corrupt pose or expression', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    doc.pose.joints.rightElbowDeg = 72;
    doc.pose.joints.rightIndexPipDeg = 45;
    doc.expression.preset = 'confident';

    // Modify shape & rendering independently
    doc.shape.params.shoulderWidth = 88;
    doc.rendering.style = 'clay';
    doc.rendering.wireframe = true;

    expect(doc.pose.joints.rightElbowDeg).toBe(72);
    expect(doc.pose.joints.rightIndexPipDeg).toBe(45);
    expect(doc.expression.preset).toBe('confident');

    const weights = computeMorphTargetWeights(doc, maleManifest);
    expect(weights['measure-shoulder-dist-incr']).toBeCloseTo((88 - 50) / 50, 6);
  });

  it('rejects unknown top-level fields, invalid outlineThickness, and unsupported schemaVersion in v2', () => {
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    const badExtra = { ...doc, scriptPayload: 'alert(1)' };
    const r1 = parseAndValidateStudioProjectJson(
      JSON.stringify(badExtra),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.field).toBe('scriptPayload');

    const badOutline = createStudioProject('jg-adult-male', '0.1.0');
    badOutline.rendering.outlineThickness = 9.5;
    const r2 = parseAndValidateStudioProjectJson(
      JSON.stringify(badOutline),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.field).toBe('rendering.outlineThickness');

    const badVer = { ...doc, schemaVersion: 99 };
    const r3 = parseAndValidateStudioProjectJson(
      JSON.stringify(badVer),
      maleManifest.templateId,
      maleManifest.templateVersion,
      maleManifest,
      TEMPLATE_REGISTRY
    );
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.field).toBe('schemaVersion');
  });
});

describe('Phase 1: EditHistoryManager (Undo/Redo >=100 steps & slider coalescing)', () => {
  it('retains at least 100 edits (120 configured) and excludes pure camera state', () => {
    const history = new EditHistoryManager(120);
    let doc = createStudioProject('jg-adult-male', '0.1.0');
    history.reset(extractEditableSnapshot(doc), '初始');

    for (let i = 1; i <= 115; i++) {
      doc = createStudioProject('jg-adult-male', '0.1.0');
      doc.shape.params.shoulderWidth = Math.min(100, i % 101);
      doc.pose.joints.rightElbowDeg = i % 100;
      history.push(extractEditableSnapshot(doc), `步驟 ${i}`);
    }

    const stats = history.getStats();
    expect(stats.index).toBe(115);
    expect(stats.length).toBe(116);
    expect(stats.canUndo).toBe(true);
    expect(stats.canRedo).toBe(false);

    // Pure camera changes produce identical EditableModelSnapshot -> not pushed!
    const docCamMoved = applyEditableSnapshot(doc, extractEditableSnapshot(doc));
    docCamMoved.camera.position = [2.5, 1.8, -1.2];
    const pushed = history.push(extractEditableSnapshot(docCamMoved), '攝影機移動');
    expect(pushed).toBe(false);

    // Undo 105 times cleanly
    for (let i = 0; i < 105; i++) {
      const entry = history.undo();
      expect(entry).not.toBeNull();
    }
    expect(history.getStats().index).toBe(10);
    expect(history.canRedo()).toBe(true);

    // Redo 5 times
    for (let i = 0; i < 5; i++) {
      const entry = history.redo();
      expect(entry).not.toBeNull();
    }
    expect(history.getStats().index).toBe(15);
  });

  it('coalesces a continuous slider drag transaction into exactly one Undo entry', () => {
    const history = new EditHistoryManager(120);
    const doc = createStudioProject('jg-adult-male', '0.1.0');
    history.reset(extractEditableSnapshot(doc), '初始');

    history.beginTransaction(extractEditableSnapshot(doc), '調整肩寬');
    // Simulate 12 intermediate input events during drag (none pushed directly)
    for (const v of [52, 55, 60, 65, 70, 75, 80, 85, 90, 95, 98, 100]) {
      doc.shape.params.shoulderWidth = v;
    }
    const committed = history.commitTransaction(extractEditableSnapshot(doc));
    expect(committed).toBe(true);
    expect(history.getStats().index).toBe(1);

    const undone = history.undo();
    expect(undone?.snapshot.shape.params.shoulderWidth).toBe(50);
    const redone = history.redo();
    expect(redone?.snapshot.shape.params.shoulderWidth).toBe(100);
  });
});

describe('Phase 1: Anatomical Hierarchy & Direct 3D Picking Classifier', () => {
  const baseMetrics: Omit<HitClassificationInput, 'meshName' | 'dominantBone' | 'hitWorld'> = {
    headWorld: [0, 1.58, 0.02],
    leftEyeWorld: [0.032, 1.62, 0.11],
    rightEyeWorld: [-0.032, 1.62, 0.11],
    shoulderY: 1.41,
    chestMidY: 1.24,
    pelvisY: 0.96,
    torsoCenterZ: 0.01,
  };

  it('provides full 27-node tree hierarchy with valid parent-child links', () => {
    const ids = Object.keys(ANATOMY_NODES);
    expect(ids.length).toBe(27);
    expect(getAncestorIds('eyes')).toEqual(['head', 'human']);
    expect(getAncestorIds('shoulders')).toEqual(['torso', 'human']);
    expect(ANATOMY_NODES.eyes.controls).toEqual(['eyeSpacing']);
    expect(ANATOMY_NODES.nose.controls).toEqual(['noseProjection']);
    expect(ANATOMY_NODES.shoulders.controls).toEqual(['shoulderWidth']);
    expect(ANATOMY_NODES.rightArm.controls).toEqual(['upperArm', 'rightElbowDeg']);
    expect(ANATOMY_NODES.rightHand.controls).toEqual(['rightIndexPipDeg']);
    // Unsupported parts must have zero fake sliders and an explicit status note
    expect(ANATOMY_NODES.leftFoot.controls).toEqual([]);
    expect(ANATOMY_NODES.leftFoot.statusNote).toBeTruthy();
  });

  it('classifies facial sub-regions accurately (nose, eyes, eyebrows, mouth, ears, jaw, hair)', () => {
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Hair',
        dominantBone: 'head',
        hitWorld: [0, 1.72, 0.04],
      })
    ).toBe('hair');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [0.005, 1.59, 0.13],
      })
    ).toBe('nose');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [0.035, 1.62, 0.115],
      })
    ).toBe('eyes');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [-0.035, 1.648, 0.115],
      })
    ).toBe('eyebrows');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [0.0, 1.555, 0.118],
      })
    ).toBe('mouth');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [0.075, 1.60, 0.02],
      })
    ).toBe('ears');

    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'head',
        hitWorld: [0.0, 1.525, 0.10],
      })
    ).toBe('jaw');
  });

  it('classifies body parts accurately through TShirt/Shorts clothing and distinguishes L/R', () => {
    // Clicking shoulder covered by TShirt
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'TShirt',
        dominantBone: 'upperarm_r',
        hitWorld: [-0.21, 1.40, 0.02],
      })
    ).toBe('shoulders');

    // Clicking front chest covered by TShirt
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'TShirt',
        dominantBone: 'spine_03',
        hitWorld: [0.04, 1.32, 0.13],
      })
    ).toBe('chest');

    // Clicking back covered by TShirt
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'TShirt',
        dominantBone: 'spine_03',
        hitWorld: [0.02, 1.32, -0.12],
      })
    ).toBe('back');

    // Clicking abdomen covered by TShirt
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'TShirt',
        dominantBone: 'spine_02',
        hitWorld: [0.02, 1.12, 0.12],
      })
    ).toBe('abdomen');

    // Clicking pelvis covered by Shorts
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Shorts',
        dominantBone: 'pelvis',
        hitWorld: [0.06, 0.94, 0.11],
      })
    ).toBe('pelvis');

    // Left vs Right arms, hands, legs, feet
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'lowerarm_l',
        hitWorld: [0.34, 1.14, 0.03],
      })
    ).toBe('leftArm');
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'lowerarm_r',
        hitWorld: [-0.34, 1.14, 0.03],
      })
    ).toBe('rightArm');
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'index_02_r',
        hitWorld: [-0.42, 0.92, 0.04],
      })
    ).toBe('rightHand');
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'thumb_02_l',
        hitWorld: [0.42, 0.92, 0.04],
      })
    ).toBe('leftHand');
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'calf_l',
        hitWorld: [0.11, 0.35, 0.02],
      })
    ).toBe('leftLeg');
    expect(
      classifyHitToAnatomicalPart({
        ...baseMetrics,
        meshName: 'Body',
        dominantBone: 'foot_r',
        hitWorld: [-0.11, 0.04, 0.09],
      })
    ).toBe('rightFoot');
  });

  it('resolves static asset URLs cleanly without localhost or Windows path dependencies', () => {
    const maleUrl = resolveAssetUrl('./assets/jg-adult-male.glb');
    const neutralUrl = resolveAssetUrl('assets/jg-adult-demo.template.json');
    expect(maleUrl).toMatch(/\/assets\/jg-adult-male\.glb$/);
    expect(neutralUrl).toMatch(/\/assets\/jg-adult-demo\.template\.json$/);
    expect(maleUrl).not.toContain('localhost');
    expect(maleUrl).not.toContain('127.0.0.1');
    expect(maleUrl).not.toContain('\\');
  });
});
