import {
  BODY_PRESETS,
  clampSculptValue,
  createDefaultAppearance,
  exportCharacterToJModel,
  FACE_PRESETS,
  generateRandomizedCharacter,
  getSculptNeutralValue,
  getSculptParamsUpToStage,
  parseAndValidateJModel,
  SCULPT_CATEGORY_LABELS,
  SCULPT_PARAM_BY_KEY,
  SKIN_TONE_PRESETS,
  type RandomizeScope,
  type SculptCategoryId,
  type SculptParamDef,
} from './sculptSchema';
import { HAIR_STYLE_CATALOG } from './hairLibrary';
import { BROW_STYLE_SHAPES } from './toonBrows';
import { EXPRESSION_PRESETS, resolveExpressionAuWeights } from './expressionPresets';
import { BACKGROUND_MODES, LIGHTING_PRESETS } from './celShader';
import { ANATOMY_NODES } from './anatomyMap';
import { SHAPE_KEYS } from './projectSchema';
import { BUILTIN_POSE_PRESETS } from './posePresets';
import type {
  AnatomicalPartId,
  AppearanceSettings,
  BackgroundMode,
  CelStepMode,
  EyebrowStyleId,
  FacialHairStyleId,
  GarmentDisplayMode,
  HairStyleId,
  JModelDocument,
  LightingPresetId,
  MeasurementsMm,
  PropertyFilterTab,
  SculptStage,
  ShapeKey,
  StudioProjectDocument,
  TemplateManifest,
} from './types';

export interface Phase3FeatureFlags {
  maxSculptStage: SculptStage;
  enableGarmentModes: boolean;
  enableAppearance: boolean;
  enablePresetsAndLibrary: boolean;
}

/**
 * Staged rollout flags:
 * - v0.3.0: maxSculptStage='3.0', garment=false, appearance=false, library=false (22 proportions + 4 prototypes + real measurements)
 * - v0.3.1: maxSculptStage='3.1', garment=true  (65 body params + 3 garment display modes)
 * - v0.3.2: maxSculptStage='3.2', appearance=true (108 params incl. 43 facial + 10 skin/hair/eyebrow/iris controls)
 * - v0.3.3: library=true (10 presets, randomizer, before/after compare, full param data table, .jmodel library)
 */
export const PHASE3_FEATURES: Phase3FeatureFlags = {
  maxSculptStage: '3.2',
  enableGarmentModes: true,
  enableAppearance: true,
  enablePresetsAndLibrary: true,
};

export type HumanSubTab = 'sculpt' | 'appearance' | 'expression' | 'presets' | 'table' | 'characters';

export interface SculptUiHost {
  getDoc: () => StudioProjectDocument;
  getManifest: () => TemplateManifest;
  getSelectedPart: () => AnatomicalPartId | null;
  getFilterTab: () => PropertyFilterTab;
  getSearchQuery: () => string;
  getMeasurements: () => MeasurementsMm;
  beginEditTransaction: (label: string) => void;
  commitEditTransaction: () => void;
  mutateDoc: (mutator: (doc: StudioProjectDocument) => void, recordHistory: boolean, label?: string) => void;
  applyRandomPose: (presetId: string) => void;
  captureThumbnail: () => string | undefined;
  showBanner: (msg: string, isError?: boolean) => void;
  saveCharacter: (doc: JModelDocument) => Promise<JModelDocument>;
  listCharacters: () => Promise<JModelDocument[]>;
  deleteCharacter: (characterId: string) => Promise<void>;
  onSwitchTemplate: (templateId: string) => Promise<boolean>;
}

interface SculptRowDom {
  def: SculptParamDef;
  row: HTMLElement;
  slider: HTMLInputElement;
  num: HTMLInputElement;
  modifiedTag: HTMLElement;
  resetBtn: HTMLButtonElement;
  lockBtn: HTMLButtonElement;
}

const GARMENT_OPTIONS: Array<{ mode: GarmentDisplayMode; label: string }> = [
  { mode: 'athleticTee', label: '運動短袖短褲' },
  { mode: 'fittedTank', label: '貼身背心短褲' },
  { mode: 'baseSport', label: '基礎運動裝' },
  { mode: 'none', label: '無上衣' },
];

const EYEBROW_STYLE_OPTIONS: Array<{ id: EyebrowStyleId; label: string }> = [
  { id: 'natural', label: '自然眉' },
  { id: 'thick', label: '濃眉' },
  { id: 'thin', label: '細眉' },
  { id: 'sword', label: '劍眉' },
];

const FACIAL_HAIR_OPTIONS: Array<{ id: FacialHairStyleId; label: string }> = [
  { id: 'none', label: '無鬍鬚' },
  { id: 'stubble', label: '短鬍渣' },
  { id: 'mustache', label: '上唇鬍' },
  { id: 'goatee', label: '下巴鬍' },
  { id: 'fullBeard', label: '落腮鬍' },
];

export class SculptEditorController {
  private readonly host: SculptUiHost;
  private readonly subtabsBar: HTMLElement;
  private readonly sculptContainer: HTMLElement;
  private readonly extraPanel: HTMLElement;
  private readonly rows = new Map<string, SculptRowDom>();
  private readonly categoryBlocks = new Map<SculptCategoryId, { details: HTMLDetailsElement; countEl: HTMLElement; lockBtn: HTMLButtonElement }>();
  // Collapse state for the extra-panel tabs' sections (appearance / presets / table /
  // characters). Same mechanism as the sculpt tab's category <details>: native
  // details+summary, state held by this component for the session only — never
  // written into the project document.
  private readonly extraSectionOpen = new Map<string, boolean>();

  private activeSubTab: HumanSubTab = 'sculpt';
  private activeDefs: SculptParamDef[] = [];
  private customCharacters: JModelDocument[] = [];
  private compareActive = false;
  private compareBackupSculpt: Record<string, number> | null = null;
  private compareBackupParams: Record<ShapeKey, number> | null = null;
  private compareBackupAppearance: AppearanceSettings | null = null;

  constructor(
    subtabsBar: HTMLElement,
    sculptContainer: HTMLElement,
    extraPanel: HTMLElement,
    host: SculptUiHost
  ) {
    this.subtabsBar = subtabsBar;
    this.sculptContainer = sculptContainer;
    this.extraPanel = extraPanel;
    this.host = host;

    this.activeDefs = getSculptParamsUpToStage(PHASE3_FEATURES.maxSculptStage);
    this.renderSubTabs();
    this.buildSculptControls();
  }

  getActiveSubTab(): HumanSubTab {
    return this.activeSubTab;
  }

  getActiveParamCount(): number {
    return this.activeDefs.length;
  }

  setSubTab(tab: HumanSubTab): void {
    this.activeSubTab = tab;
    this.renderSubTabs();
    const isSculpt = tab === 'sculpt';
    this.sculptContainer.classList.toggle('hidden', !isSculpt);
    this.extraPanel.classList.toggle('hidden', isSculpt);
    if (!isSculpt) {
      this.renderExtraPanel();
    }
  }

  async refreshCharacters(): Promise<void> {
    this.customCharacters = await this.host.listCharacters();
    if (this.activeSubTab === 'characters') {
      this.renderExtraPanel();
    }
  }

  getValue(key: string): number {
    const doc = this.host.getDoc();
    const def = SCULPT_PARAM_BY_KEY.get(key);
    if (def?.syncLegacyKey) {
      return doc.shape.params[def.syncLegacyKey];
    }
    const v = doc.shape.sculpt?.[key];
    return typeof v === 'number' && Number.isFinite(v)
      ? v
      : getSculptNeutralValue(key, this.host.getManifest());
  }

  isLocked(key: string): boolean {
    return Boolean(this.host.getDoc().shape.locks?.[key]);
  }

  setSculptParam(key: string, rawVal: number, recordHistory = true): void {
    const def = SCULPT_PARAM_BY_KEY.get(key);
    if (!def) return;
    if (this.isLocked(key)) return;
    const manifest = this.host.getManifest();
    const val = clampSculptValue(key, rawVal, manifest);
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.sculpt) doc.shape.sculpt = {};
        const neutral = getSculptNeutralValue(key, manifest);
        if (Math.abs(val - neutral) < 1e-6) {
          delete doc.shape.sculpt[key];
        } else {
          doc.shape.sculpt[key] = val;
        }
        if (def.syncLegacyKey) {
          doc.shape.params[def.syncLegacyKey] = val;
        }
        // Optional symmetry linkage for L/R chest micro-bias when symmetry is ON
        if (doc.shape.symmetryEnabled !== false) {
          if (key === 'chestLeftBias' && !doc.shape.locks?.chestRightBias) {
            if (Math.abs(val - 50) < 1e-6) delete doc.shape.sculpt.chestRightBias;
            else doc.shape.sculpt.chestRightBias = val;
          } else if (key === 'chestRightBias' && !doc.shape.locks?.chestLeftBias) {
            if (Math.abs(val - 50) < 1e-6) delete doc.shape.sculpt.chestLeftBias;
            else doc.shape.sculpt.chestLeftBias = val;
          }
        }
      },
      recordHistory,
      `調整 ${def.label}`
    );
  }

  toggleLock(key: string): boolean {
    let next = false;
    const def = SCULPT_PARAM_BY_KEY.get(key);
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.locks) doc.shape.locks = {};
        next = !doc.shape.locks[key];
        if (next) doc.shape.locks[key] = true;
        else delete doc.shape.locks[key];
      },
      true,
      `${next ? '鎖定' : '解鎖'}參數：${def?.label ?? key}`
    );
    return next;
  }

  toggleCategoryLock(cat: SculptCategoryId): void {
    const defs = this.activeDefs.filter((d) => d.category === cat);
    const allLocked = defs.every((d) => this.isLocked(d.key));
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.locks) doc.shape.locks = {};
        for (const d of defs) {
          if (allLocked) delete doc.shape.locks[d.key];
          else doc.shape.locks[d.key] = true;
        }
      },
      true,
      `${allLocked ? '解鎖' : '鎖定'}分類：${SCULPT_CATEGORY_LABELS[cat]}`
    );
  }

  applyBodyPreset(presetId: string): boolean {
    const preset = BODY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return false;
    const manifest = this.host.getManifest();
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.sculpt) doc.shape.sculpt = {};
        const locks = doc.shape.locks ?? {};
        // Reset unlocked body sculpting params (preserve facial params & locked params!)
        for (const def of this.activeDefs) {
          if (['headFace', 'eyes', 'nose', 'mouth', 'ears'].includes(def.category)) continue;
          if (locks[def.key]) continue;
          const nextVal = preset.values[def.key];
          const neutral = getSculptNeutralValue(def.key, manifest);
          const finalVal = typeof nextVal === 'number' ? clampSculptValue(def.key, nextVal, manifest) : neutral;
          if (Math.abs(finalVal - neutral) < 1e-6) {
            delete doc.shape.sculpt[def.key];
          } else {
            doc.shape.sculpt[def.key] = finalVal;
          }
          if (def.syncLegacyKey) {
            doc.shape.params[def.syncLegacyKey] = finalVal;
          }
        }
        doc.shape.activePresetId = preset.id;
      },
      true,
      `套用體型預設：${preset.name}`
    );
    this.host.showBanner(`已套用體型預設「${preset.name}」（保留既有姿勢與已鎖定參數）。`, false);
    if (this.activeSubTab === 'presets') this.renderExtraPanel();
    return true;
  }

  applyFacePreset(presetId: string): boolean {
    const preset = FACE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return false;
    const manifest = this.host.getManifest();
    const faceCats = new Set(['headFace', 'eyes', 'nose', 'mouth', 'ears']);
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.sculpt) doc.shape.sculpt = {};
        const locks = doc.shape.locks ?? {};
        for (const def of this.activeDefs) {
          if (!faceCats.has(def.category)) continue;
          if (locks[def.key]) continue;
          const nextVal = preset.values[def.key];
          const neutral = getSculptNeutralValue(def.key, manifest);
          const finalVal = typeof nextVal === 'number' ? clampSculptValue(def.key, nextVal, manifest) : neutral;
          if (Math.abs(finalVal - neutral) < 1e-6) {
            delete doc.shape.sculpt[def.key];
          } else {
            doc.shape.sculpt[def.key] = finalVal;
          }
          if (def.syncLegacyKey) {
            doc.shape.params[def.syncLegacyKey] = finalVal;
          }
        }
        if (preset.eyebrowStyleId || preset.facialHairStyleId) {
          const curApp = doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset);
          doc.material.appearance = {
            ...curApp,
            ...(preset.eyebrowStyleId ? { eyebrowStyleId: preset.eyebrowStyleId } : {}),
            ...(preset.facialHairStyleId ? { facialHairStyleId: preset.facialHairStyleId } : {}),
          };
        }
      },
      true,
      `套用臉型預設：${preset.name}`
    );
    this.host.showBanner(`已套用臉型預設「${preset.name}」（不影響體型與姿勢）。`, false);
    if (this.activeSubTab === 'presets') this.renderExtraPanel();
    return true;
  }

  applyRandomize(scope: RandomizeScope | 'poseOnly', seed?: number): number {
    const doc = this.host.getDoc();
    const manifest = this.host.getManifest();
    const useSeed = typeof seed === 'number' && Number.isFinite(seed)
      ? Math.floor(seed)
      : Math.floor(Math.random() * 900000) + 1000;

    if (scope === 'poseOnly') {
      const idx = Math.abs(useSeed) % BUILTIN_POSE_PRESETS.length;
      const pose = BUILTIN_POSE_PRESETS[idx];
      this.host.applyRandomPose(pose.id);
      this.host.mutateDoc((d) => { d.shape.randomSeed = useSeed; }, false);
      this.host.showBanner(`已保留人物外觀並隨機切換姿勢「${pose.name}」（Seed: ${useSeed}）。`, false);
      return useSeed;
    }

    const res = generateRandomizedCharacter(
      doc.shape,
      doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset),
      manifest,
      scope,
      useSeed,
      0.65,
      PHASE3_FEATURES.maxSculptStage
    );

    this.host.mutateDoc(
      (d) => {
        d.shape = res.shape;
        d.shape.activePresetId = 'randomized';
        if (PHASE3_FEATURES.enableAppearance) {
          d.material.appearance = res.appearance;
        }
      },
      true,
      `隨機生成人物（${scope} / Seed ${useSeed}）`
    );
    this.host.showBanner(`已依種子 #${useSeed} 完成隨機生成（已鎖定參數未遭覆蓋）。`, false);
    if (this.activeSubTab !== 'sculpt') this.renderExtraPanel();
    return useSeed;
  }

  toggleBeforeAfterCompare(): boolean {
    const doc = this.host.getDoc();
    const manifest = this.host.getManifest();
    if (!this.compareActive) {
      this.compareBackupSculpt = { ...(doc.shape.sculpt ?? {}) };
      this.compareBackupParams = { ...doc.shape.params };
      this.compareBackupAppearance = doc.material.appearance ? { ...doc.material.appearance } : null;
      this.compareActive = true;
      this.host.mutateDoc((d) => {
        d.shape.sculpt = {};
        for (const k of SHAPE_KEYS) d.shape.params[k] = 50;
        d.material.appearance = createDefaultAppearance(manifest.genderPreset);
      }, false);
      this.host.showBanner('目前檢視【修改前原型基準】，再按一次即可恢復編輯後外觀。', false);
    } else {
      this.compareActive = false;
      const bSculpt = this.compareBackupSculpt ?? {};
      const bParams = this.compareBackupParams;
      const bApp = this.compareBackupAppearance;
      this.host.mutateDoc((d) => {
        d.shape.sculpt = { ...bSculpt };
        if (bParams) d.shape.params = { ...bParams };
        if (bApp) d.material.appearance = { ...bApp };
      }, false);
      this.host.showBanner('已恢復【修改後人物外觀】。', false);
    }
    if (this.activeSubTab !== 'sculpt') this.renderExtraPanel();
    return this.compareActive;
  }

  setAppearance(patch: Partial<AppearanceSettings>, recordHistory = true): void {
    const manifest = this.host.getManifest();
    this.host.mutateDoc(
      (doc) => {
        const base = doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset);
        doc.material.appearance = { ...base, ...patch };
      },
      recordHistory,
      '調整外觀材質設定'
    );
  }

  // ---- P5 expression controls ------------------------------------------
  // Expression lives in its own document domain and is layered
  // incrementally over the sculpted shape by the engine; these methods
  // only ever write doc.expression, never doc.shape.

  private syncExpressionPresetField(doc: StudioProjectDocument): void {
    const presets = doc.expression.presets ?? {};
    let strongest = 'neutral';
    let best = 0;
    for (const [id, s] of Object.entries(presets)) {
      if (typeof s === 'number' && s > best) {
        best = s;
        strongest = id;
      }
    }
    doc.expression.preset = strongest;
  }

  setExpressionPresetStrength(presetId: string, strength: number, recordHistory = true): void {
    if (!EXPRESSION_PRESETS.some((p) => p.id === presetId)) return;
    const v = Math.max(0, Math.min(100, strength));
    this.host.mutateDoc(
      (doc) => {
        const presets = { ...(doc.expression.presets ?? {}) };
        if (presetId === 'neutral' || v <= 0.05) delete presets[presetId];
        else presets[presetId] = v;
        doc.expression.presets = presets;
        this.syncExpressionPresetField(doc);
      },
      recordHistory,
      '調整表情預設強度'
    );
    if (this.activeSubTab === 'expression' && recordHistory) this.renderExtraPanel();
  }

  setExpressionSymmetryLocked(locked: boolean, recordHistory = true): void {
    this.host.mutateDoc(
      (doc) => {
        doc.expression.symmetryLocked = locked;
      },
      recordHistory,
      '切換表情對稱鎖定'
    );
    if (this.activeSubTab === 'expression') this.renderExtraPanel();
  }

  resetExpression(recordHistory = true): void {
    this.host.mutateDoc(
      (doc) => {
        doc.expression.presets = {};
        doc.expression.weights = {};
        doc.expression.preset = 'neutral';
      },
      recordHistory,
      '表情全部歸零'
    );
    if (this.activeSubTab === 'expression') this.renderExtraPanel();
  }

  /** QA / automation entry: replace the whole expression state at once. */
  setExpressionState(
    state: {
      presets?: Record<string, number>;
      weights?: Record<string, number>;
      symmetryLocked?: boolean;
    },
    recordHistory = false
  ): void {
    this.host.mutateDoc(
      (doc) => {
        if (state.presets !== undefined) doc.expression.presets = { ...state.presets };
        if (state.weights !== undefined) doc.expression.weights = { ...state.weights };
        if (state.symmetryLocked !== undefined) doc.expression.symmetryLocked = state.symmetryLocked;
        this.syncExpressionPresetField(doc);
      },
      recordHistory,
      '設定表情狀態'
    );
    if (this.activeSubTab === 'expression') this.renderExtraPanel();
  }

  getExpressionState(): {
    preset: string;
    symmetryLocked: boolean;
    weights: Record<string, number>;
    presets: Record<string, number>;
    resolvedAu: Record<string, number>;
  } {
    const expr = this.host.getDoc().expression;
    return {
      preset: expr.preset,
      symmetryLocked: expr.symmetryLocked,
      weights: { ...expr.weights },
      presets: { ...(expr.presets ?? {}) },
      resolvedAu: resolveExpressionAuWeights(expr),
    };
  }

  async saveCurrentAsCharacter(name: string, locked = false): Promise<JModelDocument> {
    const doc = this.host.getDoc();
    const manifest = this.host.getManifest();
    const jmodel = exportCharacterToJModel(
      name.trim() || `${doc.projectName} 角色原型`,
      doc.shape,
      doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset),
      manifest,
      { locked, thumbnailDataUrl: this.host.captureThumbnail() }
    );
    const saved = await this.host.saveCharacter(jmodel);
    await this.refreshCharacters();
    this.host.showBanner(`已永久保存角色外觀「${saved.characterName}」（.jmodel v1）。`, false);
    return saved;
  }

  exportCurrentJModelText(name?: string): string {
    const doc = this.host.getDoc();
    const manifest = this.host.getManifest();
    const jmodel = exportCharacterToJModel(
      name?.trim() || doc.projectName,
      doc.shape,
      doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset),
      manifest,
      { locked: false }
    );
    return JSON.stringify(jmodel, null, 2) + '\n';
  }

  async applyJModelDocument(jmodel: JModelDocument): Promise<{ ok: boolean; error?: string }> {
    const doc = this.host.getDoc();
    if (doc.templateId !== jmodel.templateId) {
      const switched = await this.host.onSwitchTemplate(jmodel.templateId);
      if (!switched) {
        return { ok: false, error: `無法切換至角色相容原型 ${jmodel.templateId}` };
      }
    }
    // Apply ONLY Shape & Appearance — NEVER overwrite current Pose!
    this.host.mutateDoc(
      (d) => {
        d.shape = JSON.parse(JSON.stringify(jmodel.shape));
        if (jmodel.appearance) {
          d.material.appearance = JSON.parse(JSON.stringify(jmodel.appearance));
        }
      },
      true,
      `套用角色外觀：${jmodel.characterName}`
    );
    this.host.showBanner(`已套用角色「${jmodel.characterName}」（保留目前姿勢設定）。`, false);
    return { ok: true };
  }

  async importJModelText(raw: string): Promise<{ ok: boolean; error?: string }> {
    const res = parseAndValidateJModel(raw);
    if (!res.ok) {
      this.host.showBanner(res.error, true);
      return { ok: false, error: res.error };
    }
    await this.host.saveCharacter(res.data);
    await this.refreshCharacters();
    return this.applyJModelDocument(res.data);
  }

  resetUnlockedInCategory(partId: AnatomicalPartId | null, filterTab: PropertyFilterTab): number {
    const manifest = this.host.getManifest();
    const activeNode = partId ? ANATOMY_NODES[partId] : ANATOMY_NODES.human;
    let count = 0;
    this.host.mutateDoc(
      (doc) => {
        if (!doc.shape.sculpt) doc.shape.sculpt = {};
        const locks = doc.shape.locks ?? {};
        for (const def of this.activeDefs) {
          if (locks[def.key]) continue;
          const inPart = filterTab === 'part' ? def.anatomyParts.includes(activeNode.id) : true;
          if (!inPart) continue;
          const neutral = getSculptNeutralValue(def.key, manifest);
          const cur = this.getValue(def.key);
          if (Math.abs(cur - neutral) > 1e-6) {
            delete doc.shape.sculpt[def.key];
            if (def.syncLegacyKey) doc.shape.params[def.syncLegacyKey] = neutral;
            count++;
          }
        }
      },
      true,
      '分類重置塑形參數'
    );
    return count;
  }

  resetAllUnlockedSculpt(): void {
    const manifest = this.host.getManifest();
    this.host.mutateDoc(
      (doc) => {
        const locks = doc.shape.locks ?? {};
        const nextSculpt: Record<string, number> = {};
        for (const [k, v] of Object.entries(doc.shape.sculpt ?? {})) {
          if (locks[k]) nextSculpt[k] = v;
        }
        doc.shape.sculpt = nextSculpt;
        for (const k of SHAPE_KEYS) {
          if (!locks[k]) doc.shape.params[k] = 50;
        }
        doc.shape.activePresetId = 'standard';
        if (PHASE3_FEATURES.enableAppearance) {
          doc.material.appearance = createDefaultAppearance(manifest.genderPreset);
        }
      },
      true,
      '全部重置塑形參數'
    );
  }

  private renderSubTabs(): void {
    const tabs: Array<{ id: HumanSubTab; label: string; enabled: boolean }> = [
      { id: 'sculpt', label: `塑形 (${this.activeDefs.length})`, enabled: true },
      { id: 'appearance', label: '膚色外觀', enabled: PHASE3_FEATURES.enableAppearance || PHASE3_FEATURES.enableGarmentModes },
      { id: 'expression', label: '表情', enabled: true },
      { id: 'presets', label: '預設隨機', enabled: PHASE3_FEATURES.enablePresetsAndLibrary },
      { id: 'table', label: '參數表', enabled: PHASE3_FEATURES.enablePresetsAndLibrary },
      { id: 'characters', label: '角色庫', enabled: PHASE3_FEATURES.enablePresetsAndLibrary },
    ];
    const visibleTabs = tabs.filter((t) => t.enabled);
    if (visibleTabs.length <= 1) {
      this.subtabsBar.classList.add('hidden');
      this.subtabsBar.innerHTML = '';
      return;
    }
    this.subtabsBar.classList.remove('hidden');
    this.subtabsBar.innerHTML = visibleTabs
      .map(
        (t) =>
          `<button type="button" class="sculpt-subtab${this.activeSubTab === t.id ? ' active' : ''}" data-subtab="${t.id}" aria-pressed="${this.activeSubTab === t.id}">${t.label}</button>`
      )
      .join('');
    this.subtabsBar.querySelectorAll<HTMLButtonElement>('.sculpt-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.subtab as HumanSubTab;
        this.setSubTab(next);
      });
    });
  }

  private buildSculptControls(): void {
    this.sculptContainer.innerHTML = '';
    this.rows.clear();
    this.categoryBlocks.clear();

    // Group activeDefs cleanly by category in anatomical order
    const catOrder: SculptCategoryId[] = [];
    const byCat = new Map<SculptCategoryId, SculptParamDef[]>();
    for (const def of this.activeDefs) {
      if (!byCat.has(def.category)) {
        catOrder.push(def.category);
        byCat.set(def.category, []);
      }
      byCat.get(def.category)!.push(def);
    }

    for (const cat of catOrder) {
      const defs = byCat.get(cat)!;
      const details = document.createElement('details');
      details.className = 'sculpt-cat-group';
      details.open = false; // Entry default (owner ruling 2026-12-31): every sculpt category starts collapsed

      const summary = document.createElement('summary');
      summary.className = 'sculpt-cat-summary';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'sculpt-cat-title';
      titleSpan.textContent = SCULPT_CATEGORY_LABELS[cat];

      const rightWrap = document.createElement('span');
      rightWrap.className = 'sculpt-cat-meta';
      const countEl = document.createElement('span');
      countEl.className = 'count-pill';
      countEl.textContent = `${defs.length}`;
      const catLockBtn = document.createElement('button');
      catLockBtn.type = 'button';
      catLockBtn.className = 'cat-lock-btn';
      catLockBtn.title = `鎖定或解鎖「${SCULPT_CATEGORY_LABELS[cat]}」全部參數`;
      catLockBtn.textContent = '解鎖中';
      catLockBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.toggleCategoryLock(cat);
      });
      rightWrap.append(countEl, catLockBtn);
      summary.append(titleSpan, rightWrap);

      const list = document.createElement('div');
      list.className = 'sculpt-cat-list';

      for (const def of defs) {
        const rowDom = this.createParamRow(def);
        this.rows.set(def.key, rowDom);
        list.append(rowDom.row);
      }

      details.append(summary, list);
      this.categoryBlocks.set(cat, { details, countEl, lockBtn: catLockBtn });
      this.sculptContainer.append(details);
    }
  }

  private createParamRow(def: SculptParamDef): SculptRowDom {
    const row = document.createElement('div');
    row.className = 'control-card sculpt-param-row';
    row.dataset.sculptKey = def.key;

    const top = document.createElement('div');
    top.className = 'control-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'control-title-wrap';
    const label = document.createElement('label');
    label.htmlFor = `sc-sl-${def.key}`;
    label.textContent = def.label;
    const modTag = document.createElement('span');
    modTag.className = 'modified-tag hidden';
    modTag.textContent = '已改';
    titleWrap.append(label, modTag);

    const actions = document.createElement('div');
    actions.className = 'sculpt-row-actions';
    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'mini-lock-btn';
    lockBtn.title = `鎖定 ${def.label}（隨機生成與重置時保留）`;
    lockBtn.setAttribute('aria-pressed', 'false');
    lockBtn.textContent = '鎖';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'mini-reset-btn';
    resetBtn.textContent = '重置';
    resetBtn.disabled = true;

    actions.append(lockBtn, resetBtn);
    top.append(titleWrap, actions);

    const inputs = document.createElement('div');
    inputs.className = 'control-inputs';

    const sliderWrap = document.createElement('div');
    sliderWrap.className = 'slider-wrap';
    const slider = document.createElement('input');
    slider.id = `sc-sl-${def.key}`;
    slider.type = 'range';
    slider.min = String(def.min);
    slider.max = String(def.max);
    slider.step = String(def.step);
    slider.value = String(def.neutral);
    slider.className = 'studio-slider';

    const neutralPct = ((def.neutral - def.min) / Math.max(1e-6, def.max - def.min)) * 100;
    const tick = document.createElement('span');
    tick.className = 'neutral-tick';
    tick.style.left = `${neutralPct}%`;
    sliderWrap.append(slider, tick);

    const numWrap = document.createElement('div');
    numWrap.className = 'num-wrap';
    const num = document.createElement('input');
    num.type = 'number';
    num.min = String(def.min);
    num.max = String(def.max);
    num.step = String(def.step);
    num.value = String(def.neutral);
    num.className = 'studio-num';
    num.setAttribute('aria-label', `${def.label}數值`);
    const unit = document.createElement('span');
    unit.className = 'unit-label';
    unit.textContent = def.unit;
    numWrap.append(num, unit);

    inputs.append(sliderWrap, numWrap);

    const rangeMeta = document.createElement('div');
    rangeMeta.className = 'control-range-meta';
    rangeMeta.innerHTML = `<span>${def.min}${def.unit}</span><span>中立 ${def.neutral}${def.unit}</span><span>${def.max}${def.unit}</span>`;

    row.append(top, inputs, rangeMeta);

    let dragging = false;
    slider.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      if (this.isLocked(def.key)) return;
      dragging = true;
      this.host.beginEditTransaction(`調整 ${def.label}`);
    });
    slider.addEventListener('input', () => {
      this.setSculptParam(def.key, Number(slider.value), !dragging);
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      this.host.commitEditTransaction();
    };
    slider.addEventListener('pointerup', endDrag);
    slider.addEventListener('pointercancel', endDrag);
    slider.addEventListener('change', endDrag);

    num.addEventListener('change', () => {
      this.setSculptParam(def.key, Number(num.value), true);
    });
    resetBtn.addEventListener('click', () => {
      if (this.isLocked(def.key)) return;
      this.setSculptParam(def.key, getSculptNeutralValue(def.key, this.host.getManifest()), true);
    });
    lockBtn.addEventListener('click', () => {
      this.toggleLock(def.key);
    });

    return { def, row, slider, num, modifiedTag: modTag, resetBtn, lockBtn };
  }

  /**
   * Synchronizes all visible parameter rows with live StudioProjectDocument,
   * filter tab (part / all / modified / locked), and search query.
   * Returns { visibleCount, modifiedCount, lockedCount }.
   */
  sync(): { visibleCount: number; modifiedCount: number; lockedCount: number } {
    const manifest = this.host.getManifest();
    const partId = this.host.getSelectedPart();
    const activeNode = partId ? ANATOMY_NODES[partId] : ANATOMY_NODES.human;
    const filterTab = this.host.getFilterTab();
    const q = this.host.getSearchQuery().trim().toLowerCase();

    let visibleCount = 0;
    let modifiedCount = 0;
    let lockedCount = 0;
    const catVisibleCount = new Map<SculptCategoryId, number>();
    const catLockedCount = new Map<SculptCategoryId, number>();
    const catTotalCount = new Map<SculptCategoryId, number>();

    for (const def of this.activeDefs) {
      const dom = this.rows.get(def.key);
      if (!dom) continue;

      const neutral = getSculptNeutralValue(def.key, manifest);
      const val = this.getValue(def.key);
      const isMod = Math.abs(val - neutral) > 1e-6;
      const isLock = this.isLocked(def.key);

      if (isMod) modifiedCount++;
      if (isLock) lockedCount++;
      catTotalCount.set(def.category, (catTotalCount.get(def.category) ?? 0) + 1);
      if (isLock) catLockedCount.set(def.category, (catLockedCount.get(def.category) ?? 0) + 1);

      const sv = String(val);
      if (dom.slider.value !== sv) dom.slider.value = sv;
      if (dom.num.value !== sv) dom.num.value = sv;
      dom.slider.disabled = isLock;
      dom.num.disabled = isLock;
      dom.row.classList.toggle('modified', isMod);
      dom.row.classList.toggle('locked', isLock);
      dom.modifiedTag.classList.toggle('hidden', !isMod);
      dom.resetBtn.disabled = !isMod || isLock;
      dom.lockBtn.classList.toggle('active', isLock);
      dom.lockBtn.setAttribute('aria-pressed', String(isLock));
      dom.lockBtn.textContent = isLock ? '已鎖' : '鎖';

      let show = true;
      if (filterTab === 'part') {
        show = activeNode.id === 'human' ? true : def.anatomyParts.includes(activeNode.id);
      } else if (filterTab === 'modified') {
        show = isMod;
      } else if (filterTab === 'locked') {
        show = isLock;
      }
      if (show && q) {
        show =
          def.label.toLowerCase().includes(q) ||
          def.key.toLowerCase().includes(q) ||
          SCULPT_CATEGORY_LABELS[def.category].toLowerCase().includes(q);
      }
      dom.row.classList.toggle('hidden', !show);
      if (show) {
        visibleCount++;
        catVisibleCount.set(def.category, (catVisibleCount.get(def.category) ?? 0) + 1);
      }
    }

    for (const [cat, block] of this.categoryBlocks.entries()) {
      const vc = catVisibleCount.get(cat) ?? 0;
      const lc = catLockedCount.get(cat) ?? 0;
      const tc = catTotalCount.get(cat) ?? 0;
      block.details.classList.toggle('hidden', vc === 0);
      block.countEl.textContent = `${vc}`;
      const allLocked = tc > 0 && lc === tc;
      block.lockBtn.textContent = allLocked ? '已全鎖' : lc > 0 ? `鎖 ${lc}/${tc}` : '鎖分類';
      block.lockBtn.classList.toggle('active', allLocked);
      if ((filterTab === 'part' && activeNode.id !== 'human') || filterTab === 'modified' || filterTab === 'locked' || q) {
        if (vc > 0) block.details.open = true;
      }
    }

    if (this.activeSubTab === 'table') {
      this.renderExtraPanel();
    }

    return { visibleCount, modifiedCount, lockedCount };
  }

  /**
   * Wraps every section of the extra panel (appearance / presets / table /
   * characters tabs) in the SAME collapsible <details> mechanism the sculpt tab
   * uses for its categories: a summary header carrying the section title, native
   * toggle behaviour, and open state remembered per section for this session
   * (component-held, exactly like the sculpt categories — never persisted).
   * Runs right after innerHTML is set and before listeners are bound, so all
   * existing bindings keep working on the moved nodes.
   */
  private wrapExtraSections(): void {
    const stack = this.extraPanel.querySelector('.sculpt-extra-stack');
    if (!stack) return;
    const blocks = Array.from(stack.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        (el.matches('section.sculpt-card') || el.classList.contains('param-table-wrap'))
    );
    blocks.forEach((block, i) => {
      const id = `${this.activeSubTab}:${i}`;
      const titleEl = block.querySelector<HTMLElement>('.sculpt-card-title');
      const tableEl = block.querySelector('table');
      const title = titleEl?.textContent?.trim() || tableEl?.getAttribute('aria-label') || '';

      const details = document.createElement('details');
      details.className = 'sculpt-cat-group xsec-group';
      details.open = this.extraSectionOpen.get(id) === true; // Entry default (owner ruling 2026-12-31): sections start collapsed; session memory still applies once opened
      details.addEventListener('toggle', () => {
        this.extraSectionOpen.set(id, details.open);
      });

      const summary = document.createElement('summary');
      summary.className = 'sculpt-cat-summary';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'sculpt-cat-title';
      titleSpan.textContent = title;
      summary.append(titleSpan);
      details.append(summary);

      block.parentElement?.insertBefore(details, block);
      titleEl?.remove();
      details.append(block);
    });
  }

  private renderExtraPanel(): void {
    const doc = this.host.getDoc();
    const manifest = this.host.getManifest();
    const app = doc.material.appearance ?? createDefaultAppearance(manifest.genderPreset);

    if (this.activeSubTab === 'appearance') {
      const defApp = createDefaultAppearance(manifest.genderPreset);
      const curHair = app.hairStyleId ?? defApp.hairStyleId ?? 'short-crisp';
      const curBrow = app.eyebrowStyleId ?? defApp.eyebrowStyleId ?? 'natural';
      const browPreset = BROW_STYLE_SHAPES[curBrow];
      const browArchV = app.browArch ?? browPreset.arch;
      const browTailV = app.browTailRise ?? browPreset.tail;
      const browStraightV = app.browStraighten ?? browPreset.straighten;
      const browLengthV = app.browLength ?? browPreset.length;
      const curBeard = app.facialHairStyleId ?? defApp.facialHairStyleId ?? 'none';
      const bh = app.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
      const r = doc.rendering;
      const curSteps = r.celSteps ?? 3;
      const curLight = r.lightingPreset ?? 'studio';
      const curBg = r.backgroundMode ?? 'darkGraphite';
      const curFaceSoft = r.faceShadowSoftness ?? 56;

      this.extraPanel.innerHTML = `
        <div class="sculpt-extra-stack">
          ${PHASE3_FEATURES.enableAppearance ? `
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">原創 3D 髮型（15 組・實心髮束）</h4>
            <div class="chip-group" id="hair-style-group">
              ${HAIR_STYLE_CATALOG.map((h) => `<button type="button" class="chip-btn${curHair === h.id ? ' active' : ''}" data-hair-style="${h.id}" title="${h.description}">${h.name}</button>`).join('')}
            </div>
            <div class="mini-sliders-stack" style="margin-top:8px">
              <label class="mini-range-row"><span>瀏海長度 (${app.hairFringeLength ?? 50}%)</span><input id="app-hair-fringe" type="range" min="0" max="100" step="1" value="${app.hairFringeLength ?? 50}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>側髮長度 (${app.hairSideLength ?? 50}%)</span><input id="app-hair-side" type="range" min="0" max="100" step="1" value="${app.hairSideLength ?? 50}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>後髮長度 (${app.hairBackLength ?? 50}%)</span><input id="app-hair-back" type="range" min="0" max="100" step="1" value="${app.hairBackLength ?? 50}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>髮量 (${app.hairVolume ?? 50}%)</span><input id="app-hair-volume" type="range" min="0" max="100" step="1" value="${app.hairVolume ?? 50}" class="studio-slider" /></label>
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">眉毛與鬍鬚（獨立外觀控制）</h4>
            <div class="chip-group" id="brow-style-group">
              ${EYEBROW_STYLE_OPTIONS.map((b) => `<button type="button" class="chip-btn${curBrow === b.id ? ' active' : ''}" data-brow-style="${b.id}">${b.label}</button>`).join('')}
            </div>
            <div class="mini-sliders-stack" style="margin-top:6px">
              <label class="mini-range-row"><span>眉毛濃度 (${app.eyebrowDensity ?? 75}%)</span><input id="app-brow-density" type="range" min="0" max="100" step="1" value="${app.eyebrowDensity ?? 75}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>眉形弧度 (${browArchV}%)</span><input id="app-brow-arch" type="range" min="0" max="100" step="1" value="${browArchV}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>眉尾揚度 (${browTailV}%)</span><input id="app-brow-tail" type="range" min="0" max="100" step="1" value="${browTailV}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>眉形直彎 (${browStraightV}%)</span><input id="app-brow-straight" type="range" min="0" max="100" step="1" value="${browStraightV}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>眉長 (${browLengthV}%)</span><input id="app-brow-length" type="range" min="0" max="100" step="1" value="${browLengthV}" class="studio-slider" /></label>
            </div>
            <div class="chip-group" id="beard-style-group" style="margin-top:8px">
              ${FACIAL_HAIR_OPTIONS.map((f) => `<button type="button" class="chip-btn${curBeard === f.id ? ' active' : ''}" data-beard-style="${f.id}">${f.label}</button>`).join('')}
            </div>
            <div class="mini-sliders-stack" style="margin-top:6px">
              <label class="mini-range-row"><span>鬍鬚濃度 (${app.facialHairDensity ?? 65}%)</span><input id="app-beard-density" type="range" min="0" max="100" step="1" value="${app.facialHairDensity ?? 65}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>鬍鬚長度 (${app.facialHairLength ?? 50}%)</span><input id="app-beard-length" type="range" min="0" max="100" step="1" value="${app.facialHairLength ?? 50}" class="studio-slider" /></label>
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">體毛密度（廣志式單弧線）</h4>
            <div class="mini-sliders-stack">
              <label class="mini-range-row"><span>胸毛 (${bh.chest}%)</span><input id="app-bh-chest" type="range" min="0" max="100" step="1" value="${bh.chest}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>腹毛 (${bh.abdomen}%)</span><input id="app-bh-abdomen" type="range" min="0" max="100" step="1" value="${bh.abdomen}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>手臂毛 (${bh.arms}%)</span><input id="app-bh-arms" type="range" min="0" max="100" step="1" value="${bh.arms}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>腿毛 (${bh.legs}%)</span><input id="app-bh-legs" type="range" min="0" max="100" step="1" value="${bh.legs}" class="studio-slider" /></label>
            </div>
          </section>` : ''}
          ${PHASE3_FEATURES.enableGarmentModes ? `
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">基礎服裝顯示模式（不改變體型參數）</h4>
            <div class="chip-group" id="garment-mode-group">
              ${GARMENT_OPTIONS.map((g) => `<button type="button" class="chip-btn${app.garmentMode === g.mode ? ' active' : ''}" data-garment="${g.mode}">${g.label}</button>`).join('')}
            </div>
          </section>` : ''}
          ${PHASE3_FEATURES.enableAppearance ? `
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">自然膚色預設（與服裝材質完全獨立）</h4>
            <div class="skin-swatch-grid">
              ${SKIN_TONE_PRESETS.map((s) => `<button type="button" class="skin-swatch-btn${app.skinPresetId === s.id ? ' active' : ''}" data-skin-id="${s.id}" data-skin-hex="${s.hex}" title="${s.name}"><span class="swatch-dot" style="background:${s.hex}"></span><span>${s.name}</span></button>`).join('')}
            </div>
            <div class="color-picker-grid">
              <label class="color-field"><span>自訂膚色</span><input id="app-skin-hex" type="color" value="${app.skinHex}" /></label>
              <label class="color-field"><span>頭髮顏色</span><input id="app-hair-hex" type="color" value="${app.hairColor}" /></label>
              <label class="color-field"><span>眉毛顏色</span><input id="app-brow-hex" type="color" value="${app.eyebrowColor}" /></label>
              <label class="color-field"><span>鬍鬚顏色</span><input id="app-beard-hex" type="color" value="${app.facialHairColor ?? app.hairColor}" /></label>
              <label class="color-field"><span>虹膜顏色</span><input id="app-iris-hex" type="color" value="${app.irisColor}" /></label>
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">皮膚色調、細節與質感</h4>
            <div class="mini-sliders-stack">
              <label class="mini-range-row"><span>色相偏移 (${app.skinHueShift}°)</span><input id="app-skin-h" type="range" min="-30" max="30" step="1" value="${app.skinHueShift}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>彩度 (${app.skinSaturation})</span><input id="app-skin-s" type="range" min="-50" max="50" step="1" value="${app.skinSaturation}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>明度 (${app.skinLightness})</span><input id="app-skin-l" type="range" min="-40" max="40" step="1" value="${app.skinLightness}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>粗糙度 (${app.skinRoughness}%)</span><input id="app-skin-rough" type="range" min="0" max="100" step="1" value="${app.skinRoughness}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>皮膚光澤 (${app.skinGloss}%)</span><input id="app-skin-gloss" type="range" min="0" max="100" step="1" value="${app.skinGloss}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>皮膚細節強度 (${app.skinDetail ?? 45}%)</span><input id="app-skin-detail" type="range" min="0" max="100" step="1" value="${app.skinDetail ?? 45}" class="studio-slider" /></label>
              <label class="mini-range-row"><span>局部色彩層次 (${app.skinColorVariation ?? 60}%)</span><input id="app-skin-var" type="range" min="0" max="100" step="1" value="${app.skinColorVariation ?? 60}" class="studio-slider" /></label>
            </div>
            <button id="btn-reset-appearance" type="button" class="sub-btn" style="margin-top:8px;width:100%">重置膚色與毛髮外觀</button>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">半寫實賽璐璐與三點式攝影棚照明</h4>
            <div class="chip-group" id="cel-step-group">
              <button type="button" class="chip-btn${curSteps === 3 ? ' active' : ''}" data-cel-steps="3">三階賽璐璐</button>
              <button type="button" class="chip-btn${curSteps === 4 ? ' active' : ''}" data-cel-steps="4">四階賽璐璐</button>
            </div>
            <div class="chip-group" id="light-preset-group" style="margin-top:6px">
              ${Object.values(LIGHTING_PRESETS).map((lp) => `<button type="button" class="chip-btn${curLight === lp.id ? ' active' : ''}" data-light-preset="${lp.id}">${lp.label}</button>`).join('')}
            </div>
            <div class="chip-group" id="bg-mode-group" style="margin-top:6px">
              ${(Object.entries(BACKGROUND_MODES) as Array<[BackgroundMode, { label: string; hex: string | null; isChecker: boolean }]>).map(([modeId, bm]) => `<button type="button" class="chip-btn${curBg === modeId ? ' active' : ''}" data-bg-mode="${modeId}">${bm.label}</button>`).join('')}
            </div>
            <div class="mini-sliders-stack" style="margin-top:6px">
              <label class="mini-range-row"><span>臉部柔化陰影 (${curFaceSoft}%)</span><input id="app-face-soft" type="range" min="0" max="100" step="1" value="${curFaceSoft}" class="studio-slider" /></label>
            </div>
          </section>` : ''}
        </div>
      `;

      this.wrapExtraSections();
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-hair-style]').forEach((b) => {
        b.addEventListener('click', () => {
          this.setAppearance({ hairStyleId: b.dataset.hairStyle as HairStyleId }, true);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-brow-style]').forEach((b) => {
        b.addEventListener('click', () => {
          // Style buttons are SHAPE STARTING POINTS: they write the style's
          // shape values into the four brow-shape sliders (density/thickness
          // stays independently controlled).
          const styleId = b.dataset.browStyle as EyebrowStyleId;
          const p = BROW_STYLE_SHAPES[styleId];
          this.setAppearance({
            eyebrowStyleId: styleId,
            browArch: p.arch,
            browTailRise: p.tail,
            browStraighten: p.straighten,
            browLength: p.length,
          }, true);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-beard-style]').forEach((b) => {
        b.addEventListener('click', () => {
          this.setAppearance({ facialHairStyleId: b.dataset.beardStyle as FacialHairStyleId }, true);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-garment]').forEach((b) => {
        b.addEventListener('click', () => {
          this.setAppearance({ garmentMode: b.dataset.garment as GarmentDisplayMode }, true);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-skin-id]').forEach((b) => {
        b.addEventListener('click', () => {
          this.setAppearance({ skinPresetId: b.dataset.skinId!, skinHex: b.dataset.skinHex!, skinHueShift: 0, skinSaturation: 0, skinLightness: 0 }, true);
          this.renderExtraPanel();
        });
      });
      const bindColor = (id: string, key: keyof AppearanceSettings) => {
        const el = this.extraPanel.querySelector<HTMLInputElement>(`#${id}`);
        el?.addEventListener('input', () => {
          const patch: Partial<AppearanceSettings> = { [key]: el.value } as Partial<AppearanceSettings>;
          if (key === 'skinHex') patch.skinPresetId = 'custom';
          this.setAppearance(patch, true);
        });
      };
      bindColor('app-skin-hex', 'skinHex');
      bindColor('app-hair-hex', 'hairColor');
      bindColor('app-brow-hex', 'eyebrowColor');
      bindColor('app-beard-hex', 'facialHairColor');
      bindColor('app-iris-hex', 'irisColor');

      const bindSlider = (id: string, key: keyof AppearanceSettings, unit = '') => {
        const el = this.extraPanel.querySelector<HTMLInputElement>(`#${id}`);
        el?.addEventListener('input', () => {
          this.setAppearance({ [key]: Number(el.value) } as Partial<AppearanceSettings>, false);
          const lbl = el.previousElementSibling;
          if (lbl) lbl.textContent = lbl.textContent!.replace(/\([^)]*\)/, `(${el.value}${unit})`);
        });
        el?.addEventListener('change', () => {
          this.setAppearance({ [key]: Number(el.value) } as Partial<AppearanceSettings>, true);
        });
      };
      bindSlider('app-skin-h', 'skinHueShift', '°');
      bindSlider('app-skin-s', 'skinSaturation', '');
      bindSlider('app-skin-l', 'skinLightness', '');
      bindSlider('app-skin-rough', 'skinRoughness', '%');
      bindSlider('app-skin-gloss', 'skinGloss', '%');
      bindSlider('app-skin-detail', 'skinDetail', '%');
      bindSlider('app-skin-var', 'skinColorVariation', '%');
      bindSlider('app-hair-fringe', 'hairFringeLength', '%');
      bindSlider('app-hair-side', 'hairSideLength', '%');
      bindSlider('app-hair-back', 'hairBackLength', '%');
      bindSlider('app-hair-volume', 'hairVolume', '%');
      bindSlider('app-brow-density', 'eyebrowDensity', '%');
      bindSlider('app-brow-arch', 'browArch', '%');
      bindSlider('app-brow-tail', 'browTailRise', '%');
      bindSlider('app-brow-straight', 'browStraighten', '%');
      bindSlider('app-brow-length', 'browLength', '%');
      bindSlider('app-beard-density', 'facialHairDensity', '%');
      bindSlider('app-beard-length', 'facialHairLength', '%');

      const bindBodyHair = (id: string, zone: 'chest' | 'abdomen' | 'arms' | 'legs') => {
        const el = this.extraPanel.querySelector<HTMLInputElement>(`#${id}`);
        el?.addEventListener('input', () => {
          const curBh = this.host.getDoc().material.appearance?.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
          this.setAppearance({ bodyHair: { ...curBh, [zone]: Number(el.value) } }, false);
          const lbl = el.previousElementSibling;
          if (lbl) lbl.textContent = lbl.textContent!.replace(/\([^)]*\)/, `(${el.value}%)`);
        });
        el?.addEventListener('change', () => {
          const curBh = this.host.getDoc().material.appearance?.bodyHair ?? { chest: 0, abdomen: 0, arms: 0, legs: 0 };
          this.setAppearance({ bodyHair: { ...curBh, [zone]: Number(el.value) } }, true);
        });
      };
      bindBodyHair('app-bh-chest', 'chest');
      bindBodyHair('app-bh-abdomen', 'abdomen');
      bindBodyHair('app-bh-arms', 'arms');
      bindBodyHair('app-bh-legs', 'legs');

      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-cel-steps]').forEach((b) => {
        b.addEventListener('click', () => {
          const st = Number(b.dataset.celSteps) === 4 ? 4 : 3;
          this.host.mutateDoc((d) => { d.rendering.celSteps = st as CelStepMode; }, true, `切換${st}階賽璐璐`);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-light-preset]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.dataset.lightPreset as LightingPresetId;
          this.host.mutateDoc((d) => { d.rendering.lightingPreset = id; }, true, `切換照明預設`);
          this.renderExtraPanel();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-bg-mode]').forEach((b) => {
        b.addEventListener('click', () => {
          const mode = b.dataset.bgMode as BackgroundMode;
          const found = BACKGROUND_MODES[mode];
          this.host.mutateDoc((d) => {
            d.rendering.backgroundMode = mode;
            if (found?.hex) d.rendering.backgroundColor = found.hex;
          }, true, `切換視窗背景`);
          this.renderExtraPanel();
        });
      });
      const faceSoftEl = this.extraPanel.querySelector<HTMLInputElement>('#app-face-soft');
      faceSoftEl?.addEventListener('input', () => {
        this.host.mutateDoc((d) => { d.rendering.faceShadowSoftness = Number(faceSoftEl.value); }, false);
        const lbl = faceSoftEl.previousElementSibling;
        if (lbl) lbl.textContent = lbl.textContent!.replace(/\([^)]*\)/, `(${faceSoftEl.value}%)`);
      });
      faceSoftEl?.addEventListener('change', () => {
        this.host.mutateDoc((d) => { d.rendering.faceShadowSoftness = Number(faceSoftEl.value); }, true, '調整臉部柔化陰影');
      });

      this.extraPanel.querySelector('#btn-reset-appearance')?.addEventListener('click', () => {
        this.setAppearance(createDefaultAppearance(manifest.genderPreset), true);
        this.renderExtraPanel();
      });
      return;
    }

    if (this.activeSubTab === 'expression') {
      const expr = doc.expression;
      const strengths = expr.presets ?? {};
      const resolved = resolveExpressionAuWeights(expr);
      const resolvedEntries = Object.entries(resolved).sort((a, b) => b[1] - a[1]);
      this.extraPanel.innerHTML = `
        <div class="sculpt-extra-stack">
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">快速表情預設（16 組・可混合・各 0–100）</h4>
            <div class="chip-group">
              ${EXPRESSION_PRESETS.map((p) => `<button type="button" class="chip-btn${(strengths[p.id] ?? 0) > 0 ? ' active' : ''}" data-expr-preset="${p.id}">${p.name}</button>`).join('')}
            </div>
            <div class="mini-sliders-stack" style="margin-top:8px">
              ${EXPRESSION_PRESETS.filter((p) => p.id !== 'neutral').map((p) => `<label class="mini-range-row"><span>${p.name} (${Math.round(strengths[p.id] ?? 0)}%)</span><input type="range" min="0" max="100" step="1" value="${Math.round(strengths[p.id] ?? 0)}" class="studio-slider" data-expr-slider="${p.id}" /></label>`).join('')}
            </div>
            <div class="btn-row-2" style="margin-top:10px">
              <button id="btn-expr-symmetry" type="button" class="sub-btn${expr.symmetryLocked ? ' active' : ''}">對稱鎖定：${expr.symmetryLocked ? '開啟' : '關閉'}</button>
              <button id="btn-expr-reset" type="button" class="sub-btn">全部表情歸零</button>
            </div>
            <p style="margin:8px 0 0;font-size:12px;opacity:.75">表情是疊加在塑形之上的增量層，歸零會精確回到原造型，不影響任何塑形參數。對稱鎖定只作用於精細 AU 權重層；冷笑、輕蔑、疑惑等不對稱預設不受影響。</p>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">目前生效 AU 權重（${resolvedEntries.length} 項）</h4>
            ${resolvedEntries.length === 0
              ? '<p style="margin:0;font-size:12px;opacity:.75">無表情（中性）。</p>'
              : `<div style="font-size:12px;line-height:1.7">${resolvedEntries.map(([k, v]) => `${k}：${Math.round(v * 100)}%`).join('<br/>')}</div>`}
          </section>
        </div>
      `;
      this.wrapExtraSections();
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-expr-preset]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.dataset.exprPreset!;
          const cur = this.host.getDoc().expression.presets?.[id] ?? 0;
          this.setExpressionPresetStrength(id, cur > 0 ? 0 : 100, true);
        });
      });
      this.extraPanel.querySelectorAll<HTMLInputElement>('[data-expr-slider]').forEach((el) => {
        el.addEventListener('input', () => {
          const id = el.dataset.exprSlider!;
          this.setExpressionPresetStrength(id, Number(el.value), false);
          const lbl = el.previousElementSibling;
          if (lbl) lbl.textContent = lbl.textContent!.replace(/\([^)]*\)/, `(${el.value}%)`);
        });
        el.addEventListener('change', () => {
          this.setExpressionPresetStrength(el.dataset.exprSlider!, Number(el.value), true);
        });
      });
      this.extraPanel.querySelector('#btn-expr-symmetry')?.addEventListener('click', () => {
        this.setExpressionSymmetryLocked(!this.host.getDoc().expression.symmetryLocked, true);
      });
      this.extraPanel.querySelector('#btn-expr-reset')?.addEventListener('click', () => {
        this.resetExpression(true);
      });
      return;
    }

    if (this.activeSubTab === 'presets') {
      const symOn = doc.shape.symmetryEnabled !== false;
      const seedVal = doc.shape.randomSeed ?? 1042;
      const maleFaces = FACE_PRESETS.filter((f) => f.gender === 'male');
      const femaleFaces = FACE_PRESETS.filter((f) => f.gender === 'female');
      this.extraPanel.innerHTML = `
        <div class="sculpt-extra-stack">
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">成年男性精緻臉型預設（4 組｜MPFB2 真實骨架五官）</h4>
            <div class="preset-grid-2">
              ${maleFaces.map((fp) => `<button type="button" class="preset-card-btn" data-face-preset="${fp.id}"><strong>${fp.name}</strong><span>${fp.description}</span></button>`).join('')}
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">成年女性精緻臉型預設（4 組｜MPFB2 真實骨架五官）</h4>
            <div class="preset-grid-2">
              ${femaleFaces.map((fp) => `<button type="button" class="preset-card-btn" data-face-preset="${fp.id}"><strong>${fp.name}</strong><span>${fp.description}</span></button>`).join('')}
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">10 組參數化體型預設（真實 MPFB2 形態變形）</h4>
            <div class="preset-grid-2">
              ${BODY_PRESETS.map((pr) => `<button type="button" class="preset-card-btn${doc.shape.activePresetId === pr.id ? ' active' : ''}" data-body-preset="${pr.id}"><strong>${pr.name}</strong><span>${pr.description}</span></button>`).join('')}
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">對稱控制與修改前後比較</h4>
            <div class="btn-row-2">
              <button id="btn-sculpt-sym" type="button" class="sub-btn${symOn ? ' active' : ''}">${symOn ? '左右對稱：開啟' : '左右對稱：關閉'}</button>
              <button id="btn-compare-ba" type="button" class="sub-btn${this.compareActive ? ' active' : ''}">${this.compareActive ? '恢復修改後外觀' : '修改前後比較'}</button>
            </div>
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">確定性隨機種子生成（嚴格遵守參數鎖定）</h4>
            <div class="seed-row">
              <label for="input-rand-seed">種子碼</label>
              <input id="input-rand-seed" type="number" class="studio-num" style="width:92px" value="${seedVal}" />
              <button id="btn-rand-seed-reapply" type="button" class="sub-btn">依種子重現</button>
            </div>
            <div class="btn-col-stack">
              <button data-rand-scope="all" type="button" class="sub-btn">全部特徵隨機生成</button>
              <button data-rand-scope="bodyKeepFace" type="button" class="sub-btn">保留五官，隨機生成身材</button>
              <button data-rand-scope="faceKeepBody" type="button" class="sub-btn">保留身材，隨機生成五官</button>
              <button data-rand-scope="keepSkinHair" type="button" class="sub-btn">保留膚色及髮色，隨機其他特徵</button>
              <button data-rand-scope="poseOnly" type="button" class="sub-btn">保留人物外觀，只隨機姿勢</button>
            </div>
          </section>
        </div>
      `;

      this.wrapExtraSections();
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-face-preset]').forEach((b) => {
        b.addEventListener('click', () => this.applyFacePreset(b.dataset.facePreset!));
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-body-preset]').forEach((b) => {
        b.addEventListener('click', () => this.applyBodyPreset(b.dataset.bodyPreset!));
      });
      this.extraPanel.querySelector('#btn-sculpt-sym')?.addEventListener('click', () => {
        this.host.mutateDoc((d) => { d.shape.symmetryEnabled = !(d.shape.symmetryEnabled !== false); }, true, '切換左右對稱');
        this.renderExtraPanel();
      });
      this.extraPanel.querySelector('#btn-compare-ba')?.addEventListener('click', () => {
        this.toggleBeforeAfterCompare();
      });
      this.extraPanel.querySelector('#btn-rand-seed-reapply')?.addEventListener('click', () => {
        const s = Number((this.extraPanel.querySelector('#input-rand-seed') as HTMLInputElement).value);
        this.applyRandomize('all', s);
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-rand-scope]').forEach((b) => {
        b.addEventListener('click', () => this.applyRandomize(b.dataset.randScope as RandomizeScope | 'poseOnly'));
      });
      return;
    }

    if (this.activeSubTab === 'table') {
      const q = this.host.getSearchQuery().trim().toLowerCase();
      const tab = this.host.getFilterTab();
      const partId = this.host.getSelectedPart();
      const activeNode = partId ? ANATOMY_NODES[partId] : ANATOMY_NODES.human;
      const filtered = this.activeDefs.filter((def) => {
        const neutral = getSculptNeutralValue(def.key, manifest);
        const val = this.getValue(def.key);
        const isMod = Math.abs(val - neutral) > 1e-6;
        const isLock = this.isLocked(def.key);
        if (tab === 'part' && activeNode.id !== 'human' && !def.anatomyParts.includes(activeNode.id)) return false;
        if (tab === 'modified' && !isMod) return false;
        if (tab === 'locked' && !isLock) return false;
        if (q && !def.label.toLowerCase().includes(q) && !def.key.toLowerCase().includes(q)) return false;
        return true;
      });

      // Live measurements live ONLY here in the param table (single source of truth;
      // the duplicate right-panel measurement block was removed by UI subtraction).
      const m = this.host.getMeasurements();
      const fmtCm = (v?: number) => (typeof v === 'number' ? `${(v / 10).toFixed(1)} cm` : '--');
      const fmtRatio = (v?: number) => (typeof v === 'number' ? `${v.toFixed(2)} 頭身` : '--');
      const fmtMm0 = (v?: number) => (typeof v === 'number' ? `${v.toFixed(0)} mm` : '--');
      const fmtMm1 = (v?: number) => (typeof v === 'number' ? `${v.toFixed(1)} mm` : '--');
      const measureRows: Array<[string, string]> = [
        ['實際身高', fmtCm(m.heightMm)],
        ['頭身比例', fmtRatio(m.headBodyRatio)],
        ['肩峰寬度', fmtMm1(m.shoulderWidthMm)],
        ['胸圍截面', fmtMm0(m.chestCircumferenceMm)],
        ['腰圍截面', fmtMm0(m.waistCircumferenceMm)],
        ['臀圍截面', fmtMm0(m.hipCircumferenceMm)],
        ['手臂長度', fmtMm0(m.armLengthMm)],
        ['下肢腿長', fmtMm0(m.legLengthMm)],
        ['手掌長度', fmtMm0(m.handLengthMm)],
        ['腳掌長度', fmtMm0(m.footLengthMm)],
        ['右上臂中段', fmtMm1(m.upperArmWidthMm)],
        ['雙眼中心距', fmtMm1(m.eyeSpacingMm)],
        ['鼻尖前突', fmtMm1(m.noseProjectionMm)],
      ];

      this.extraPanel.innerHTML = `
        <div class="sculpt-extra-stack">
          <div class="btn-row-2">
            <button id="btn-export-shape-json" type="button" class="sub-btn">匯出角色參數 JSON</button>
            <button id="btn-import-shape-json" type="button" class="sub-btn">匯入角色參數 JSON</button>
          </div>
          <input id="file-import-jmodel-table" type="file" accept=".jmodel,.json,application/json" hidden />
          <div class="param-table-wrap">
            <table class="param-data-table" aria-label="即時尺寸量測（實測截面）">
              <thead><tr><th>即時尺寸量測（實測截面）</th><th>實測值</th><th></th><th></th></tr></thead>
              <tbody>
                ${measureRows.map(([label, val]) => `<tr><td>${label}</td><td>${val}</td><td></td><td></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
          <div class="param-table-wrap">
            <table class="param-data-table" aria-label="人物完整參數資料表">
              <thead><tr><th>參數</th><th>數值</th><th>中立</th><th>鎖</th></tr></thead>
              <tbody>
                ${filtered.map((def) => {
                  const neutral = getSculptNeutralValue(def.key, manifest);
                  const val = this.getValue(def.key);
                  const mod = Math.abs(val - neutral) > 1e-6;
                  const lk = this.isLocked(def.key);
                  return `<tr class="${mod ? 'mod-row' : ''}"><td>${def.label}</td><td>${val}${def.unit}</td><td>${neutral}${def.unit}</td><td><button type="button" class="tbl-lock-btn${lk ? ' active' : ''}" data-tbl-lock="${def.key}">${lk ? '鎖' : '開'}</button></td></tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;

      this.wrapExtraSections();
      this.extraPanel.querySelector('#btn-export-shape-json')?.addEventListener('click', () => {
        const text = this.exportCurrentJModelText();
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${doc.projectName.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]/g, '_')}.jmodel`;
        a.click();
        URL.revokeObjectURL(url);
        this.host.showBanner('已匯出角色參數檔（.jmodel JSON）。', false);
      });
      const fileInput = this.extraPanel.querySelector<HTMLInputElement>('#file-import-jmodel-table')!;
      this.extraPanel.querySelector('#btn-import-shape-json')?.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const f = fileInput.files?.[0];
        if (!f) return;
        await this.importJModelText(await f.text());
        fileInput.value = '';
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-tbl-lock]').forEach((b) => {
        b.addEventListener('click', () => {
          this.toggleLock(b.dataset.tblLock!);
          this.renderExtraPanel();
        });
      });
      return;
    }

    if (this.activeSubTab === 'characters') {
      this.extraPanel.innerHTML = `
        <div class="sculpt-extra-stack">
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">永久保存角色外觀原型（.jmodel v1）</h4>
            <div class="input-with-btn">
              <input id="input-char-name" type="text" class="text-input" maxlength="64" placeholder="輸入角色名稱…" value="${doc.projectName}" />
              <button id="btn-save-char" type="button" class="btn-primary">保存角色</button>
            </div>
            <div class="btn-row-2" style="margin-top:6px">
              <button id="btn-save-char-locked" type="button" class="sub-btn">鎖定原型並保存</button>
              <button id="btn-export-jmodel" type="button" class="sub-btn">匯出 .jmodel</button>
            </div>
            <div class="btn-row-2" style="margin-top:6px">
              <button id="btn-import-jmodel" type="button" class="sub-btn">匯入 .jmodel</button>
              <button id="btn-restore-base-proto" type="button" class="sub-btn">恢復原始原型</button>
            </div>
            <input id="file-import-jmodel" type="file" accept=".jmodel,.json,application/json" hidden />
          </section>
          <section class="sculpt-card">
            <h4 class="sculpt-card-title">已保存角色庫（${this.customCharacters.length} 位｜IndexedDB）</h4>
            <div class="char-lib-list">
              ${this.customCharacters.length === 0 ? '<p class="empty-note">尚未保存自訂角色；點選上方「保存角色」建立可永久複用之角色外觀資產。</p>' : this.customCharacters.map((c) => `
                <div class="char-lib-item" data-char-id="${c.characterId}">
                  ${c.thumbnailDataUrl ? `<img src="${c.thumbnailDataUrl}" alt="${c.characterName}" class="char-thumb" />` : '<div class="char-thumb char-thumb-ph">3D</div>'}
                  <div class="char-lib-info">
                    <strong>${c.characterName}${c.locked ? ' [已鎖定]' : ''}</strong>
                    <span class="char-meta">${c.templateId} · ${Object.keys(c.shape.sculpt ?? {}).length} 項塑形</span>
                    <div class="char-lib-actions">
                      <button type="button" class="mini-reset-btn" data-char-apply="${c.characterId}">套用</button>
                      <button type="button" class="mini-reset-btn" data-char-clone="${c.characterId}">複製副本</button>
                      <button type="button" class="mini-reset-btn" data-char-lock="${c.characterId}">${c.locked ? '解鎖' : '鎖定'}</button>
                      <button type="button" class="mini-reset-btn" data-char-del="${c.characterId}" ${c.locked ? 'disabled' : ''}>刪除</button>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </section>
        </div>
      `;

      this.wrapExtraSections();
      const nameEl = this.extraPanel.querySelector<HTMLInputElement>('#input-char-name')!;
      this.extraPanel.querySelector('#btn-save-char')?.addEventListener('click', () => {
        void this.saveCurrentAsCharacter(nameEl.value, false);
      });
      this.extraPanel.querySelector('#btn-save-char-locked')?.addEventListener('click', () => {
        void this.saveCurrentAsCharacter(nameEl.value, true);
      });
      this.extraPanel.querySelector('#btn-export-jmodel')?.addEventListener('click', () => {
        const text = this.exportCurrentJModelText(nameEl.value);
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(nameEl.value || 'character').replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]/g, '_')}.jmodel`;
        a.click();
        URL.revokeObjectURL(url);
        this.host.showBanner('已匯出獨立角色外觀檔（.jmodel）。', false);
      });
      const impEl = this.extraPanel.querySelector<HTMLInputElement>('#file-import-jmodel')!;
      this.extraPanel.querySelector('#btn-import-jmodel')?.addEventListener('click', () => impEl.click());
      impEl.addEventListener('change', async () => {
        const f = impEl.files?.[0];
        if (!f) return;
        await this.importJModelText(await f.text());
        impEl.value = '';
      });
      this.extraPanel.querySelector('#btn-restore-base-proto')?.addEventListener('click', () => {
        this.resetAllUnlockedSculpt();
        this.host.showBanner('已恢復目前原型的中立基準外觀。', false);
      });

      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-char-apply]').forEach((b) => {
        b.addEventListener('click', () => {
          const found = this.customCharacters.find((c) => c.characterId === b.dataset.charApply);
          if (found) void this.applyJModelDocument(found);
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-char-clone]').forEach((b) => {
        b.addEventListener('click', async () => {
          const found = this.customCharacters.find((c) => c.characterId === b.dataset.charClone);
          if (!found) return;
          const copy: JModelDocument = {
            ...JSON.parse(JSON.stringify(found)),
            characterId: `jchar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            characterName: `${found.characterName} (副本)`,
            locked: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await this.host.saveCharacter(copy);
          await this.refreshCharacters();
          this.host.showBanner(`已複製角色副本「${copy.characterName}」。`, false);
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-char-lock]').forEach((b) => {
        b.addEventListener('click', async () => {
          const found = this.customCharacters.find((c) => c.characterId === b.dataset.charLock);
          if (!found) return;
          found.locked = !found.locked;
          await this.host.saveCharacter(found);
          await this.refreshCharacters();
        });
      });
      this.extraPanel.querySelectorAll<HTMLButtonElement>('[data-char-del]').forEach((b) => {
        b.addEventListener('click', async () => {
          const id = b.dataset.charDel!;
          await this.host.deleteCharacter(id);
          await this.refreshCharacters();
          this.host.showBanner('已刪除角色資產。', false);
        });
      });
    }
  }
}
