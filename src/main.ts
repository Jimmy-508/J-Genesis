import './styles.css';
import * as THREE from 'three';
import { HumanPrototypeController } from './humanRig';
import { ViewportScene } from './viewer';
import { SkeletonVisualizer } from './skeletonVisualizer';
import { PoseEditorController } from './poseEditorUi';
import { SculptEditorController, type HumanSubTab } from './sculptUi';
import { createEmptyExternalEditState, ExternalModelController } from './externalRig';
import { createExternalPoseDomain } from './externalModel';
import { buildJCharacterPackage, parseJCharacterPackage } from './externalPackage';
import { ExternalEditPanel, ExternalInfoPanel, ExternalPosePanel, type ExternalEditHost } from './externalUi';
import { createDefaultAppearance } from './sculptSchema';
import type { RandomizeScope } from './sculptSchema';
import { buildCollisionSafeHandPose, type HandCollisionMetrics, type HandSide } from './handSolver';
import { clampJointEulerDeg, getDefaultIkChains, JOINT_SPEC_BY_BONE } from './rigSchema';
import {
  DEFAULT_TEMPLATE,
  findTemplateById,
  findTemplateByIdAndVersion,
  resolveAssetUrl,
  TEMPLATE_REGISTRY,
} from './templates';
import { ANATOMY_NODES, getAncestorIds } from './anatomyMap';
import { EditHistoryManager } from './history';
import {
  loadUiPreferences,
  LocalProjectStorage,
  saveUiPreferences,
} from './storage';
import { svgIcon } from './icons';
import {
  applyEditableSnapshot,
  clampControlValue,
  cloneStudioProject,
  createStudioProject,
  extractEditableSnapshot,
  generateProjectId,
  parseAndValidateStudioProjectJson,
  POSE_KEYS,
  serializeProjectJson,
  SHAPE_KEYS,
  toLegacyV1,
} from './projectSchema';
import type {
  AnatomicalPartId,
  AppBuildInfo,
  AppearanceSettings,
  BackgroundMode,
  CameraPreset,
  CelStepMode,
  ControlKey,
  ExternalCharacterData,
  ExternalEditState,
  ExternalRootTransform,
  ExternalViewMode,
  FontScalePercent,
  IkChainId,
  JModelDocument,
  JPoseDocument,
  LegacyProjectV1,
  LightingPresetId,
  MeasurementsMm,
  MobileSheetSnap,
  PoseDomain,
  PoseKey,
  PoseLimitMode,
  ProjectionMode,
  PropertyFilterTab,
  QualityPreset,
  RenderOptions,
  RenderStyle,
  ShapeKey,
  StudioProjectDocument,
  StudioWorkMode,
  TemplateRegistryEntry,
  UiPreferences,
  WorkspaceViewState,
} from './types';

interface ControlDomRefs {
  row: HTMLElement;
  slider: HTMLInputElement;
  num: HTMLInputElement;
  modifiedTag: HTMLElement;
  resetBtn: HTMLButtonElement;
  neutral: number;
  label: string;
}

declare global {
  interface Window {
    __JGENESIS__?: {
      ready: boolean;
      loadTimeMs: number;
      getProject: () => LegacyProjectV1;
      getStudioDocument: () => StudioProjectDocument;
      getMeasurements: () => MeasurementsMm;
      getBindings: () => HumanPrototypeController['bindings'];
      getManifest: () => HumanPrototypeController['manifest'];
      getRenderOptions: () => RenderOptions;
      getSelectedPart: () => AnatomicalPartId | null;
      getHistoryStats: () => ReturnType<EditHistoryManager['getStats']>;
      setControl: (key: ControlKey, value: number, recordHistory?: boolean) => void;
      resetControl: (key: ControlKey) => void;
      resetCategory: () => void;
      resetAll: () => void;
      undo: () => boolean;
      redo: () => boolean;
      selectPart: (partId: AnatomicalPartId | null, focus?: boolean) => void;
      pickAtNdc: (ndcX: number, ndcY: number, isDouble?: boolean) => AnatomicalPartId | null;
      setStyle: (style: RenderStyle) => void;
      setOutline: (enabled: boolean, thickness?: number) => void;
      setInteriorLines: (enabled: boolean, threshold?: number) => void;
      applyRenClumpPrototypeHair: () => { clumps: number; vertices: number; triangles: number } | null;
      getMuscleGrooveStrengths: () => Record<string, number>;
      setWireframe: (enabled: boolean) => void;
      setProjection: (mode: ProjectionMode) => void;
      setQuality: (preset: QualityPreset) => void;
      setFontScale: (scale: FontScalePercent) => void;
      setPanelCollapsed: (side: 'left' | 'right', collapsed: boolean) => void;
      setMobileSnap: (snap: MobileSheetSnap) => void;
      setFullscreenMode: (enabled: boolean) => Promise<void> | void;
      setPresentationMode: (enabled: boolean) => void;
      getWorkspaceState: () => WorkspaceViewState;
      getBuildInfo: () => AppBuildInfo;
      setTechHudVisible: (visible: boolean) => void;
      openModal: (id: 'modal-projects' | 'modal-settings' | null) => void;
      setCameraPreset: (preset: CameraPreset, animate?: boolean) => void;
      getCameraState: () => { position: [number, number, number]; target: [number, number, number] };
      switchTemplate: (templateId: string) => Promise<boolean>;
      orbitBy: (rad: number) => void;
      setBenchmarkMode: (enabled: boolean) => void;
      saveToIndexedDb: (name?: string) => Promise<void>;
      listIndexedDbProjects: () => Promise<StudioProjectDocument[]>;
      importJsonText: (
        raw: string
      ) => Promise<{ ok: boolean; error?: string; field?: string; switchedTemplate?: boolean; migratedFromV1?: boolean }>;
      exportJsonText: () => string;
      getFps: () => number;
      getLastBanner: () => { visible: boolean; text: string; isError: boolean };
      // Phase 2 & 2.1 Pose Editor & Pose Library verification API
      setWorkMode: (mode: StudioWorkMode) => void;
      getWorkMode: () => StudioWorkMode;
      selectBone: (boneName: string) => void;
      setBoneRotation: (boneName: string, deg: [number, number, number], recordHistory?: boolean) => void;
      setRootTransform: (pos?: [number, number, number], rotDeg?: [number, number, number]) => void;
      setPelvisOffset: (offset: [number, number, number]) => void;
      setPoseLimitMode: (mode: PoseLimitMode) => void;
      setJointLock: (boneName: string, locked: boolean) => void;
      setSymmetry: (enabled: boolean) => void;
      mirrorPose: () => void;
      setIkChain: (
        chainId: IkChainId,
        opts: { enabled?: boolean; target?: [number, number, number]; poleOffset?: [number, number, number]; pinned?: boolean }
      ) => void;
      setSkeletonVisible: (visible: boolean, xray?: boolean, showGizmo?: boolean) => void;
      applyBuiltinPose: (presetId: string) => boolean;
      applyHandPreset: (side: 'l' | 'r', presetId: string) => boolean;
      resetFullPose: () => void;
      saveCustomPose: (name: string) => Promise<JPoseDocument>;
      listCustomPoses: () => Promise<JPoseDocument[]>;
      exportJPoseText: (name?: string) => string;
      importJPoseText: (raw: string) => { ok: boolean; error?: string; skippedBones?: string[] };
      getBoneWorldPosition: (boneName: string) => [number, number, number] | null;
      // Phase 2.2 Geometric Hand Collision & Ground Contact Verification API
      setHandGrip: (side: HandSide, gripPercent: number, spreadPercent?: number, thumbPercent?: number) => void;
      getHandCollisionMetrics: (side: HandSide) => HandCollisionMetrics;
      getFootSoleMinY: (side: HandSide) => number;
      // Phase 3 Parametric Sculpting, Appearance, Presets & .jmodel Verification API
      setSculptParam: (key: string, value: number, recordHistory?: boolean) => void;
      getSculptValue: (key: string) => number;
      getActiveSculptParamCount: () => number;
      setSculptLock: (key: string, locked: boolean) => void;
      setAppearance: (patch: Partial<AppearanceSettings>) => void;
      getClothingHexColors: () => { tshirt: string | null; shorts: string | null };
      applyBodyPreset: (presetId: string) => boolean;
      applyFacePreset: (presetId: string) => boolean;
      setLightingPreset: (presetId: LightingPresetId) => void;
      setBackgroundMode: (mode: BackgroundMode) => void;
      setCelSteps: (steps: CelStepMode) => void;
      setFaceShadowSoftness: (val: number) => void;
      applyRandomize: (scope: RandomizeScope | 'poseOnly', seed?: number) => number;
      toggleBeforeAfterCompare: () => boolean;
      setHumanSubTab: (tab: HumanSubTab) => void;
      // P5 Expression System verification API
      setExpressionState: (
        state: {
          presets?: Record<string, number>;
          weights?: Record<string, number>;
          symmetryLocked?: boolean;
        },
        recordHistory?: boolean
      ) => void;
      getExpressionState: () => ReturnType<SculptEditorController['getExpressionState']>;
      saveCharacter: (name: string, locked?: boolean) => Promise<JModelDocument>;
      listCharacters: () => Promise<JModelDocument[]>;
      exportJModelText: (name?: string) => string;
      importJModelText: (raw: string) => Promise<{ ok: boolean; error?: string }>;
      // External Model Import & Shared Skeleton System (Phase 1) verification API
      importExternalModelFromUrl: (
        url: string,
        fileName: string
      ) => Promise<{ ok: boolean; error?: string; grade?: string }>;
      getExternalInfo: () => import('./externalModel').ExternalModelInfo | null;
      isExternalActive: () => boolean;
      setExternalViewMode: (mode: ExternalViewMode) => void;
      applyExternalPosePreset: (presetId: string) => boolean;
      applyExternalHandPreset: (side: 'l' | 'r', presetId: string) => boolean;
      setExternalBoneRotation: (boneName: string, deg: [number, number, number]) => void;
      getExternalBoneWorldPosition: (boneName: string) => [number, number, number] | null;
      getExternalPose: () => PoseDomain | null;
      exitExternalMode: () => void;
      listExternalCharacters: () => Promise<JModelDocument[]>;
      loadExternalCharacter: (characterId: string) => Promise<boolean>;
      // External edit (V2.0 Phases A–F) verification API
      getExternalEditState: () => ExternalEditState | null;
      getExternalMeasurements: () => import('./externalRig').ExternalMeasurements | null;
      setExternalProportion: (key: string, factor: number) => void;
      setExternalLocalSculpt: (key: string, value: number) => void;
      setExternalMaterialOverride: (
        slotKey: string,
        override: import('./types').ExternalMaterialOverride | null
      ) => void;
      measureExternalSculpt: (key: string, value: number) => number;
      resetExternalEdits: () => void;
      getExternalRegions: () => import('./externalRegions').RegionStats[] | null;
      exportExternalJCharacterBase64: () => Promise<string | null>;
      importExternalJCharacterBase64: (base64: string) => Promise<{ ok: boolean; error?: string }>;
    };
  }
}

const EXAMPLE_URL_BY_TEMPLATE: Record<string, string> = {
  'jg-adult-male': resolveAssetUrl('assets/example.json'),
  'jg-adult-female': resolveAssetUrl('assets/example.json'),
  'jg-adult-demo': resolveAssetUrl('assets/example-neutral.json'),
  'jg-custom-human': resolveAssetUrl('assets/example.json'),
};

const BUILD_INFO: AppBuildInfo = {
  appName: 'J-Genesis',
  version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v0.3.9',
  phase: typeof __APP_PHASE__ !== 'undefined' ? __APP_PHASE__ : 'Phase 3.9',
  buildDate: typeof __BUILD_DATE__ !== 'undefined' ? __BUILD_DATE__ : '2026-12-30',
  gitCommit: typeof __GIT_COMMIT__ !== 'undefined' ? __GIT_COMMIT__ : 'local',
};

function isPortraitCompactViewport(): boolean {
  return (window.innerWidth <= 900 && window.innerHeight > window.innerWidth) || window.innerWidth <= 639;
}

function isLandscapeMobileViewport(): boolean {
  return window.innerHeight <= 500 && window.innerWidth > window.innerHeight;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}

async function bootstrap(): Promise<void> {
  const startTime = performance.now();

  const appShell = document.getElementById('app')!;
  const canvasHost = document.getElementById('canvas-host')!;
  const leftPanel = document.getElementById('left-panel')!;
  const rightPanel = document.getElementById('right-panel')!;
  const resizerLeft = document.getElementById('resizer-left')!;
  const resizerRight = document.getElementById('resizer-right')!;
  const drawerBackdrop = document.getElementById('drawer-backdrop')!;

  const templateSelect = document.getElementById('template-select') as HTMLSelectElement;
  const projectNameLabel = document.getElementById('project-name-label')!;
  const autosaveIndicator = document.getElementById('autosave-indicator')!;
  const statusBannerEl = document.getElementById('status-banner')!;
  const statusIconEl = document.getElementById('status-icon')!;
  const statusMsgEl = document.getElementById('status-message')!;
  const statusActionsEl = document.getElementById('status-actions')!;

  const selectionPill = document.getElementById('selection-pill')!;
  const selectionLabel = document.getElementById('selection-label')!;
  const viewcubeCube = document.getElementById('viewcube-cube')!;
  const techHudEl = document.getElementById('tech-hud')!;
  const hudTemplateEl = document.getElementById('hud-template')!;
  const hudFpsEl = document.getElementById('hud-fps')!;
  const hudTrisEl = document.getElementById('hud-tris')!;
  const hudRigEl = document.getElementById('hud-rig')!;
  const hudHeightEl = document.getElementById('hud-height')!;
  const hudQualityEl = document.getElementById('hud-quality')!;
  const hudBindingEl = document.getElementById('hud-binding')!;

  const anatomyTreeEl = document.getElementById('anatomy-tree')!;
  const inspectorTitleEl = document.getElementById('inspector-title')!;
  const inspectorCountEl = document.getElementById('inspector-count')!;
  const inspectorToolsEl = document.querySelector<HTMLElement>('.inspector-tools')!;
  const partNoticeEl = document.getElementById('part-notice')!;
  const sculptSubtabsEl = document.getElementById('sculpt-subtabs')!;
  const sculptControlsEl = document.getElementById('sculpt-controls-container')!;
  const sculptExtraPanelEl = document.getElementById('sculpt-extra-panel')!;
  const controlsContainer = document.getElementById('controls-container')!;
  const poseEditorPanelEl = document.getElementById('pose-editor-panel')!;
  const externalPanelEl = document.getElementById('external-panel')!;
  const externalPosePanelEl = document.getElementById('external-pose-panel')!;
  const externalEditPanelEl = document.getElementById('external-edit-panel')!;
  const menuImportModelBtn = document.getElementById('menu-import-model') as HTMLButtonElement;
  const importModelInput = document.getElementById('import-model-input') as HTMLInputElement;
  const importProgressEl = document.getElementById('import-progress')!;
  const importProgressTextEl = document.getElementById('import-progress-text')!;
  const modifiedCountBadge = document.getElementById('modified-count-badge')!;
  const lockedCountBadge = document.getElementById('locked-count-badge')!;
  const paramSearchInput = document.getElementById('param-search') as HTMLInputElement;
  const menuHumanBtn = document.getElementById('menu-human') as HTMLButtonElement;
  const menuPoseBtn = document.getElementById('menu-pose') as HTMLButtonElement;

  const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
  const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
  const btnSave = document.getElementById('btn-save') as HTMLButtonElement;
  const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
  const btnPresentation = document.getElementById('btn-presentation') as HTMLButtonElement;
  const btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement;
  const presentationBar = document.getElementById('presentation-bar')!;
  const btnExitPresentation = document.getElementById('btn-exit-presentation') as HTMLButtonElement;
  const topbarWrapEl = document.getElementById('topbar-wrap')!;
  const topbarEl = document.getElementById('topbar')!;
  const bottomBarEl = document.querySelector<HTMLElement>('.bottom-bar')!;
  const btnToggleLeft = document.getElementById('btn-toggle-left') as HTMLButtonElement;
  const btnToggleRight = document.getElementById('btn-toggle-right') as HTMLButtonElement;

  const btFull = document.getElementById('bt-full') as HTMLButtonElement;
  const btFace = document.getElementById('bt-face') as HTMLButtonElement;
  const btHand = document.getElementById('bt-hand') as HTMLButtonElement;
  const btFeet = document.getElementById('bt-feet') as HTMLButtonElement;
  const btProjection = document.getElementById('bt-projection') as HTMLButtonElement;
  const btToon = document.getElementById('bt-toon') as HTMLButtonElement;
  const btClay = document.getElementById('bt-clay') as HTMLButtonElement;
  const btWireframe = document.getElementById('bt-wireframe') as HTMLButtonElement;
  const btOutline = document.getElementById('bt-outline') as HTMLButtonElement;
  const btGrid = document.getElementById('bt-grid') as HTMLButtonElement;
  const btSkeleton = document.getElementById('bt-skeleton') as HTMLButtonElement;
  const btInfo = document.getElementById('bt-info') as HTMLButtonElement;
  const sliderOutlineWidth = document.getElementById('slider-outline-width') as HTMLInputElement;
  const valOutlineWidth = document.getElementById('val-outline-width')!;
  const btInterior = document.getElementById('bt-interior') as HTMLButtonElement;
  const sliderCreaseThreshold = document.getElementById('slider-crease-threshold') as HTMLInputElement;
  const valCreaseThreshold = document.getElementById('val-crease-threshold')!;

  // Inject crisp consistent SVG vector icons (zero emojis)
  btnToggleLeft.innerHTML = svgIcon('panelLeft', 16);
  btnToggleRight.innerHTML = svgIcon('panelRight', 16);
  document.getElementById('btn-collapse-left')!.innerHTML = svgIcon('close', 14);
  document.getElementById('btn-collapse-right')!.innerHTML = svgIcon('close', 14);
  document.getElementById('btn-dismiss-banner')!.innerHTML = svgIcon('close', 14);
  document.getElementById('btn-close-tech-hud')!.innerHTML = svgIcon('close', 14);
  document.getElementById('search-icon-slot')!.innerHTML = svgIcon('search', 14);
  document.querySelectorAll('.modal-close-btn').forEach((b) => (b.innerHTML = svgIcon('close', 15)));

  btnUndo.innerHTML = `${svgIcon('undo', 15)}<span class="btn-label">復原</span>`;
  btnRedo.innerHTML = `${svgIcon('redo', 15)}<span class="btn-label">重做</span>`;
  btnSave.innerHTML = `${svgIcon('save', 15)}<span class="btn-label">儲存</span>`;
  btnSettings.innerHTML = `${svgIcon('settings', 15)}<span class="btn-label">設定</span>`;
  btnPresentation.innerHTML = `${svgIcon('eye', 15)}<span class="btn-label">純展示</span>`;
  btnFullscreen.innerHTML = `${svgIcon('fullscreen', 15)}<span class="btn-label">全螢幕</span>`;
  btnExitPresentation.innerHTML = `${svgIcon('layout', 16)}<span>恢復工作介面</span>`;

  // Populate About & Version Information inside Settings Modal (Section XII)
  document.getElementById('about-app-name')!.textContent = BUILD_INFO.appName;
  document.getElementById('about-version')!.textContent = BUILD_INFO.version;
  document.getElementById('about-phase')!.textContent = BUILD_INFO.phase;
  document.getElementById('about-build-date')!.textContent = BUILD_INFO.buildDate;
  document.getElementById('about-commit')!.textContent = BUILD_INFO.gitCommit;

  btFull.innerHTML = `${svgIcon('body', 15)}<span>全身</span>`;
  btFace.innerHTML = `${svgIcon('face', 15)}<span>臉部</span>`;
  btHand.innerHTML = `${svgIcon('hand', 15)}<span>手部</span>`;
  btFeet.innerHTML = `${svgIcon('foot', 15)}<span>腳部</span>`;
  btProjection.innerHTML = `${svgIcon('cube', 15)}<span>透視</span>`;
  btToon.innerHTML = `${svgIcon('toon', 15)}<span>賽璐璐</span>`;
  btClay.innerHTML = `${svgIcon('clay', 15)}<span>素模</span>`;
  btWireframe.innerHTML = `${svgIcon('wireframe', 15)}<span>線框</span>`;
  btOutline.innerHTML = `${svgIcon('outline', 15)}<span>描邊</span>`;
  btInterior.innerHTML = `${svgIcon('sliders', 15)}<span>內線</span>`;
  btGrid.innerHTML = `${svgIcon('grid', 15)}<span>網格</span>`;
  btSkeleton.innerHTML = `${svgIcon('skeleton', 15)}<span>骨架</span>`;
  btInfo.innerHTML = `${svgIcon('info', 15)}<span>模型資訊</span>`;

  for (const entry of TEMPLATE_REGISTRY) {
    const opt = document.createElement('option');
    opt.value = entry.templateId;
    opt.textContent = entry.label;
    templateSelect.append(opt);
  }

  // Banner helper
  let lastBanner = { visible: false, text: '', isError: false };
  function showBanner(
    text: string,
    isError: boolean,
    actions: Array<{ label: string; onClick: () => void }> = []
  ): void {
    lastBanner = { visible: true, text, isError };
    statusIconEl.innerHTML = svgIcon(isError ? 'alert' : 'check', 16);
    statusMsgEl.textContent = text;
    statusActionsEl.innerHTML = '';
    for (const act of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'banner-btn';
      b.textContent = act.label;
      b.addEventListener('click', act.onClick);
      statusActionsEl.append(b);
    }
    statusBannerEl.classList.remove('hidden', 'info');
    if (!isError) statusBannerEl.classList.add('info');
  }
  function hideBanner(): void {
    lastBanner = { visible: false, text: '', isError: false };
    statusBannerEl.classList.add('hidden');
  }
  document.getElementById('btn-dismiss-banner')!.addEventListener('click', hideBanner);

  // Core studio state
  const storage = new LocalProjectStorage();
  const history = new EditHistoryManager(120);
  const prefs: UiPreferences = loadUiPreferences();

  // Entry default (owner ruling 2026-12-31): the left panel always starts closed
  // so the 3D viewport is never obstructed on load; the toggle reopens it in-session.
  prefs.leftCollapsed = true;

  let studioDoc: StudioProjectDocument = createStudioProject(
    DEFAULT_TEMPLATE.templateId,
    DEFAULT_TEMPLATE.templateVersion,
    '成年男性示範專案'
  );
  let selectedPart: AnatomicalPartId | null = 'human';
  let activeFilterTab: PropertyFilterTab = 'part';
  let searchQuery = '';
  let workMode: StudioWorkMode = 'human';
  let skeletonOverlayUserToggle = false;
  // Strictly independent workspace visibility & fullscreen flags (Phase 1.1 Section III)
  const viewState: WorkspaceViewState = {
    isFullscreen: false,
    isFullscreenFallback: false,
    isLeftPanelOpen: !prefs.leftCollapsed,
    isRightPanelOpen: !prefs.rightCollapsed,
    isTopToolbarVisible: true,
    isBottomToolbarVisible: true,
    isPresentationMode: false,
  };
  const expandedTreeNodes = new Set<AnatomicalPartId>(['human', 'head', 'torso']);

  const rigCache = new Map<string, HumanPrototypeController>();
  let activeRig: HumanPrototypeController;
  let latestMeasurements: MeasurementsMm = {
    shoulderWidthMm: 0,
    upperArmWidthMm: 0,
    eyeSpacingMm: 0,
    noseProjectionMm: 0,
  };
  const controlRefs = new Map<ControlKey, ControlDomRefs>();

  // ==================== EXTERNAL MODEL SESSION STATE (Phase 1) ====================
  interface ExternalSession {
    controller: ExternalModelController;
    characterId: string;
    assetId: string;
    characterName: string;
    createdAt: string;
    thumbnailDataUrl?: string;
    pose: PoseDomain;
    viewMode: ExternalViewMode;
    rootTransform: ExternalRootTransform;
    edit: ExternalEditState;
    undoStack: string[];
    redoStack: string[];
  }
  let extSession: ExternalSession | null = null;
  let extInfoPanel: ExternalInfoPanel | null = null;
  let extPosePanel: ExternalPosePanel | null = null;
  let extEditPanel: ExternalEditPanel | null = null;
  let extSaveTimer: number | null = null;
  let extTxnSnapshot: string | null = null;

  // Initialize 3D Viewport & Non-destructive Skeleton Visualizer (Phase 2)
  const viewport = new ViewportScene(canvasHost);
  const skeletonVis = new SkeletonVisualizer();
  viewport.scene.add(skeletonVis.group);
  let poseEditor!: PoseEditorController;
  let sculptEditor!: SculptEditorController;

  function mutatePoseDomain(
    mutator: (pose: PoseDomain) => void,
    recordHistory = true,
    historyLabel = '編輯姿勢'
  ): void {
    mutator(studioDoc.pose);
    studioDoc.updatedAt = new Date().toISOString();
    if (recordHistory) {
      history.push(extractEditableSnapshot(studioDoc), historyLabel);
      applyAndSync(true, false, true);
      scheduleAutosave();
    } else {
      applyAndSync(true, false, false);
    }
  }

  viewport.attachSkeletonVisualizer(skeletonVis, {
    onSelectBone: (boneName) => {
      skeletonVis.setSelectedBone(boneName);
      if (poseEditor) poseEditor.selectBone(boneName);
      viewport.requestFrames(6);
    },
    onRotateStart: (boneName) => {
      const lbl = JOINT_SPEC_BY_BONE.get(boneName)?.label ?? boneName;
      history.beginTransaction(extractEditableSnapshot(studioDoc), `3D 旋轉關節：${lbl}`);
    },
    onRotateBoneAxis: (boneName, axis, deltaDeg, _space) => {
      const spec = JOINT_SPEC_BY_BONE.get(boneName);
      if (!spec || studioDoc.pose.jointLocks?.[boneName]) return;
      const idx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
      mutatePoseDomain(
        (pose) => {
          const cur: [number, number, number] =
            boneName === 'Root'
              ? [...(pose.rootRotation ?? [0, 0, 0])]
              : [...(pose.boneRotations?.[boneName] ?? [0, 0, 0])];
          cur[idx] = +(cur[idx] + deltaDeg).toFixed(1);
          const clamped = clampJointEulerDeg(boneName, cur, pose.mode);
          if (boneName === 'Root') {
            pose.rootRotation = clamped;
          } else {
            if (!pose.boneRotations) pose.boneRotations = {};
            pose.boneRotations[boneName] = clamped;
            if (boneName === 'lowerarm_r') pose.joints.rightElbowDeg = 0;
            if (boneName === 'index_02_r') pose.joints.rightIndexPipDeg = 0;
            if (pose.symmetryEnabled && spec.mirrorBone !== boneName && !pose.jointLocks?.[spec.mirrorBone]) {
              const [sx, sy, sz] = spec.mirrorSign;
              pose.boneRotations[spec.mirrorBone] = clampJointEulerDeg(
                spec.mirrorBone,
                [clamped[0] * sx, clamped[1] * sy, clamped[2] * sz],
                pose.mode
              );
            }
          }
        },
        false
      );
    },
    onRotateEnd: () => {
      history.commitTransaction(extractEditableSnapshot(studioDoc));
      updateHistoryButtons();
      scheduleAutosave();
      if (workMode === 'pose' && poseEditor) poseEditor.render();
    },
    onDragIkStart: (chainId) => {
      history.beginTransaction(extractEditableSnapshot(studioDoc), `拖曳 IK：${chainId}`);
    },
    onDragIkTarget: (chainId, worldPos) => {
      mutatePoseDomain(
        (pose) => {
          if (!pose.ikChains) pose.ikChains = getDefaultIkChains();
          const c = pose.ikChains[chainId] ?? getDefaultIkChains()[chainId];
          c.enabled = true;
          c.target = [+worldPos[0].toFixed(3), +worldPos[1].toFixed(3), +worldPos[2].toFixed(3)];
          pose.ikChains[chainId] = c;
        },
        false
      );
    },
    onDragIkEnd: () => {
      history.commitTransaction(extractEditableSnapshot(studioDoc));
      updateHistoryButtons();
      scheduleAutosave();
      if (workMode === 'pose' && poseEditor) poseEditor.render();
    },
  });
  viewport.setFpsCallback((fps) => {
    hudFpsEl.textContent = `${fps} FPS`;
  });
  viewport.setContextStatusCallback((lost) => {
    if (lost) {
      showBanner('WebGL 繪圖環境暫時中斷，正在嘗試自動恢復…', true);
    } else {
      showBanner('WebGL 繪圖環境已恢復，作品狀態完整保留。', false);
      applyAndSync(true, true);
    }
  });

  // Sync 3D ViewCube rotation & billboard selection halo with live camera (throttled & memoized for 60 FPS)
  const invCamMat = new THREE.Matrix4();
  let lastViewCubeMat = '';
  let lastViewCubeUpdateMs = 0;
  viewport.setCameraOrientationCallback((cam) => {
    if (activeRig) activeRig.orientSelectionIndicatorToCamera(cam);
    if (skeletonVis.group.visible) skeletonVis.syncCameraScale(cam);
    const now = performance.now();
    if (now - lastViewCubeUpdateMs < 48) return;
    invCamMat.extractRotation(cam.matrixWorldInverse);
    const e = invCamMat.elements;
    const cssMat = `matrix3d(${e[0].toFixed(3)},${(-e[1]).toFixed(3)},${e[2].toFixed(3)},0,${(-e[4]).toFixed(3)},${e[5].toFixed(3)},${(-e[6]).toFixed(3)},0,${e[8].toFixed(3)},${(-e[9]).toFixed(3)},${e[10].toFixed(3)},0,0,0,0,1)`;
    if (cssMat !== lastViewCubeMat) {
      lastViewCubeMat = cssMat;
      lastViewCubeUpdateMs = now;
      viewcubeCube.style.transform = cssMat;
    }
  });

  // ==================== UI LAYOUT, INDEPENDENT STATE & PREFERENCES ====================
  let wasDrawerMode = isPortraitCompactViewport() || isLandscapeMobileViewport();
  let resizeFollowupTimer: number | null = null;

  function scheduleViewportResize(): void {
    requestAnimationFrame(() => viewport.handleResize());
    if (resizeFollowupTimer !== null) window.clearTimeout(resizeFollowupTimer);
    resizeFollowupTimer = window.setTimeout(() => {
      resizeFollowupTimer = null;
      viewport.handleResize();
    }, 150);
  }

  function applyUiPreferences(): void {
    appShell.dataset.fontScale = String(prefs.fontScale);
    appShell.style.setProperty('--left-w', `${prefs.leftWidthPx}px`);
    appShell.style.setProperty('--right-w', `${prefs.rightWidthPx}px`);

    const compactPortrait = isPortraitCompactViewport();
    const compactLandscape = isLandscapeMobileViewport();
    const drawerMode = compactPortrait || compactLandscape;
    if (drawerMode && !wasDrawerMode) {
      // Entering mobile/portrait-tablet drawer mode: auto-collapse left drawer so 3D viewport stays unobstructed
      viewState.isLeftPanelOpen = false;
      prefs.leftCollapsed = true;
    }
    wasDrawerMode = drawerMode;

    // Keep prefs mirrored cleanly from independent viewState flags
    prefs.leftCollapsed = !viewState.isLeftPanelOpen;
    prefs.rightCollapsed = !viewState.isRightPanelOpen;

    // Fullscreen NEVER hides panels or toolbars — only Presentation Mode & explicit panel open flags do!
    appShell.classList.toggle('studio-fullscreen', viewState.isFullscreen);
    appShell.classList.toggle('fullscreen-fallback', viewState.isFullscreenFallback);
    appShell.classList.toggle('presentation-mode', viewState.isPresentationMode);

    topbarWrapEl.classList.toggle('toolbar-hidden', !viewState.isTopToolbarVisible);
    topbarEl.classList.toggle('toolbar-hidden', !viewState.isTopToolbarVisible);
    bottomBarEl.classList.toggle('toolbar-hidden', !viewState.isBottomToolbarVisible);
    presentationBar.classList.toggle('hidden', !viewState.isPresentationMode);

    const hideLeft = !viewState.isLeftPanelOpen || viewState.isPresentationMode;
    const hideRight = (!viewState.isRightPanelOpen && !compactPortrait) || viewState.isPresentationMode;

    leftPanel.classList.toggle('collapsed', hideLeft);
    resizerLeft.classList.toggle('collapsed', hideLeft || drawerMode);
    drawerBackdrop.classList.toggle('hidden', !(drawerMode && !hideLeft));

    rightPanel.classList.toggle('collapsed', hideRight);
    resizerRight.classList.toggle('collapsed', hideRight || drawerMode);

    rightPanel.classList.remove('snap-min', 'snap-mid', 'snap-full');
    if (compactPortrait && !viewState.isPresentationMode) {
      rightPanel.classList.add(`snap-${prefs.mobileSnap}`);
    }
    document.querySelectorAll<HTMLButtonElement>('.snap-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.snap === prefs.mobileSnap);
    });

    // Clear visual + ARIA state feedback on panel, fullscreen & presentation buttons
    btnToggleLeft.classList.toggle('panel-open', viewState.isLeftPanelOpen && !viewState.isPresentationMode);
    btnToggleLeft.setAttribute('aria-pressed', String(viewState.isLeftPanelOpen));
    btnToggleRight.classList.toggle(
      'panel-open',
      (compactPortrait ? prefs.mobileSnap !== 'min' : viewState.isRightPanelOpen) && !viewState.isPresentationMode
    );
    btnToggleRight.setAttribute(
      'aria-pressed',
      String(compactPortrait ? prefs.mobileSnap !== 'min' : viewState.isRightPanelOpen)
    );

    btnFullscreen.classList.toggle('active', viewState.isFullscreen);
    btnFullscreen.setAttribute('aria-pressed', String(viewState.isFullscreen));
    btnFullscreen.innerHTML = `${svgIcon(viewState.isFullscreen ? 'exitFullscreen' : 'fullscreen', 15)}<span class="btn-label">${viewState.isFullscreen ? '離開全螢幕' : '全螢幕'}</span>`;

    btnPresentation.classList.toggle('active', viewState.isPresentationMode);
    btnPresentation.setAttribute('aria-pressed', String(viewState.isPresentationMode));

    techHudEl.classList.toggle('hidden', !prefs.showTechHud || viewState.isPresentationMode);
    btInfo.classList.toggle('active', prefs.showTechHud);
    btInfo.setAttribute('aria-pressed', String(prefs.showTechHud));

    document.querySelectorAll<HTMLButtonElement>('#font-scale-group .chip-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.scale) === prefs.fontScale);
    });

    saveUiPreferences(prefs);
    updateTopbarScrollFades();
    scheduleViewportResize();
  }

  // ==================== PHASE 1.2 SINGLE-ROW RIBBON SCROLL FADES & SWIPE-CLICK GUARD ====================
  function updateTopbarScrollFades(): void {
    const maxScroll = Math.max(0, topbarEl.scrollWidth - topbarEl.clientWidth);
    const left = topbarEl.scrollLeft;
    topbarWrapEl.classList.toggle('can-scroll-left', left > 4);
    topbarWrapEl.classList.toggle('can-scroll-right', maxScroll > 4 && left < maxScroll - 4);
  }
  topbarEl.addEventListener('scroll', updateTopbarScrollFades, { passive: true });

  // Prevent accidental button clicks after horizontal finger/mouse swipe on the ribbon
  let ribbonStartX = 0;
  let ribbonStartScroll = 0;
  let ribbonPointerActive = false;
  let ribbonSuppressClick = false;
  topbarEl.addEventListener('pointerdown', (ev) => {
    ribbonStartX = ev.clientX;
    ribbonStartScroll = topbarEl.scrollLeft;
    ribbonPointerActive = true;
    ribbonSuppressClick = false;
  });
  topbarEl.addEventListener('pointermove', (ev) => {
    if (!ribbonPointerActive) return;
    const dx = ev.clientX - ribbonStartX;
    if (Math.abs(dx) >= 8) {
      ribbonSuppressClick = true;
      // Enable smooth mouse-drag horizontal scrolling on desktop too (touch uses native inertial scroll)
      if (ev.pointerType === 'mouse') {
        topbarEl.scrollLeft = ribbonStartScroll - dx;
      }
    }
  });
  const endRibbonPointer = () => {
    ribbonPointerActive = false;
    if (ribbonSuppressClick) {
      window.setTimeout(() => {
        ribbonSuppressClick = false;
      }, 60);
    }
  };
  topbarEl.addEventListener('pointerup', endRibbonPointer);
  topbarEl.addEventListener('pointercancel', endRibbonPointer);
  topbarEl.addEventListener(
    'click',
    (ev) => {
      if (ribbonSuppressClick) {
        ev.preventDefault();
        ev.stopPropagation();
        ribbonSuppressClick = false;
      }
    },
    true
  );
  // Desktop vertical wheel scrolls ribbon horizontally when overflowing
  topbarEl.addEventListener(
    'wheel',
    (ev) => {
      if (topbarEl.scrollWidth > topbarEl.clientWidth + 2 && Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        topbarEl.scrollLeft += ev.deltaY;
        ev.preventDefault();
      }
    },
    { passive: false }
  );

  // Portrait filter tabs: same single-row ribbon pattern (edge scroll fades + 8px swipe-click guard)
  const tabGroupEl = document.querySelector<HTMLElement>('.tab-group')!;
  const tabRibbonWrapEl = document.querySelector<HTMLElement>('.tab-ribbon-wrap')!;
  function updateTabRibbonFades(): void {
    const maxScroll = Math.max(0, tabGroupEl.scrollWidth - tabGroupEl.clientWidth);
    const left = tabGroupEl.scrollLeft;
    tabRibbonWrapEl.classList.toggle('can-scroll-left', left > 4);
    tabRibbonWrapEl.classList.toggle('can-scroll-right', maxScroll > 4 && left < maxScroll - 4);
  }
  tabGroupEl.addEventListener('scroll', updateTabRibbonFades, { passive: true });
  updateTabRibbonFades();
  let tabStartX = 0;
  let tabStartScroll = 0;
  let tabPointerActive = false;
  let tabSuppressClick = false;
  tabGroupEl.addEventListener('pointerdown', (ev) => {
    tabStartX = ev.clientX;
    tabStartScroll = tabGroupEl.scrollLeft;
    tabPointerActive = true;
    tabSuppressClick = false;
  });
  tabGroupEl.addEventListener('pointermove', (ev) => {
    if (!tabPointerActive) return;
    const dx = ev.clientX - tabStartX;
    if (Math.abs(dx) >= 8) {
      tabSuppressClick = true;
      if (ev.pointerType === 'mouse') {
        tabGroupEl.scrollLeft = tabStartScroll - dx;
      }
    }
  });
  const endTabPointer = () => {
    tabPointerActive = false;
    if (tabSuppressClick) {
      window.setTimeout(() => {
        tabSuppressClick = false;
      }, 60);
    }
  };
  tabGroupEl.addEventListener('pointerup', endTabPointer);
  tabGroupEl.addEventListener('pointercancel', endTabPointer);
  tabGroupEl.addEventListener(
    'click',
    (ev) => {
      if (tabSuppressClick) {
        ev.preventDefault();
        ev.stopPropagation();
        tabSuppressClick = false;
      }
    },
    true
  );

  window.addEventListener('resize', () => {
    // Preserve model, camera, selection & panel edits across orientation/resize without recreating Three.js scene
    applyUiPreferences();
  });
  rightPanel.addEventListener('transitionend', () => viewport.handleResize());
  canvasHost.addEventListener('pointerdown', () => {
    // Give 3D viewport focus cleanly so Tab toggles presentation mode only when user works in 3D canvas
    if (document.activeElement !== canvasHost) {
      canvasHost.focus({ preventScroll: true });
    }
  });

  // Panel resizers (desktop drag-to-resize)
  function attachResizer(handle: HTMLElement, side: 'left' | 'right'): void {
    let dragging = false;
    handle.addEventListener('pointerdown', (ev) => {
      dragging = true;
      handle.classList.add('dragging');
      handle.setPointerCapture(ev.pointerId);
    });
    handle.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      if (side === 'left') {
        prefs.leftWidthPx = Math.max(190, Math.min(380, Math.round(ev.clientX)));
      } else {
        prefs.rightWidthPx = Math.max(250, Math.min(460, Math.round(window.innerWidth - ev.clientX)));
      }
      applyUiPreferences();
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('dragging');
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }
  attachResizer(resizerLeft, 'left');
  attachResizer(resizerRight, 'right');

  // Mobile portrait bottom-sheet swipe drag
  const sheetBar = document.getElementById('mobile-sheet-bar')!;
  let sheetDragY: number | null = null;
  sheetBar.addEventListener('pointerdown', (ev) => {
    if ((ev.target as HTMLElement).closest('button')) return;
    sheetDragY = ev.clientY;
    sheetBar.setPointerCapture(ev.pointerId);
  });
  sheetBar.addEventListener('pointerup', (ev) => {
    if (sheetDragY === null) return;
    const dy = ev.clientY - sheetDragY;
    sheetDragY = null;
    const order: MobileSheetSnap[] = ['min', 'mid', 'full'];
    const idx = order.indexOf(prefs.mobileSnap);
    if (dy < -30 && idx < 2) {
      prefs.mobileSnap = order[idx + 1];
      applyUiPreferences();
    } else if (dy > 30 && idx > 0) {
      prefs.mobileSnap = order[idx - 1];
      applyUiPreferences();
    }
  });
  document.querySelectorAll<HTMLButtonElement>('.snap-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.mobileSnap = btn.dataset.snap as MobileSheetSnap;
      applyUiPreferences();
    });
  });

  btnToggleLeft.addEventListener('click', () => {
    if (viewState.isPresentationMode) {
      setPresentationMode(false);
    }
    viewState.isLeftPanelOpen = !viewState.isLeftPanelOpen;
    applyUiPreferences();
  });
  document.getElementById('btn-collapse-left')!.addEventListener('click', () => {
    viewState.isLeftPanelOpen = false;
    applyUiPreferences();
  });
  drawerBackdrop.addEventListener('click', () => {
    viewState.isLeftPanelOpen = false;
    applyUiPreferences();
  });
  btnToggleRight.addEventListener('click', () => {
    if (viewState.isPresentationMode) {
      setPresentationMode(false);
    }
    if (isPortraitCompactViewport()) {
      prefs.mobileSnap = prefs.mobileSnap === 'min' ? 'mid' : 'min';
      viewState.isRightPanelOpen = prefs.mobileSnap !== 'min';
    } else {
      viewState.isRightPanelOpen = !viewState.isRightPanelOpen;
    }
    applyUiPreferences();
  });
  document.getElementById('btn-collapse-right')!.addEventListener('click', () => {
    if (isPortraitCompactViewport()) {
      prefs.mobileSnap = 'min';
      viewState.isRightPanelOpen = false;
    } else {
      viewState.isRightPanelOpen = false;
    }
    applyUiPreferences();
  });

  // ==================== AUTOSAVE DEBOUNCE ====================
  let autosaveTimer: number | null = null;
  function scheduleAutosave(): void {
    autosaveIndicator.textContent = '儲存中…';
    if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(async () => {
      autosaveTimer = null;
      await storage.writeAutosave(studioDoc);
      autosaveIndicator.textContent = '已自動暫存';
    }, 550);
  }

  // ==================== APPLY & RENDER BATCHING ====================
  let pendingApply = false;
  let pendingShadow = false;

  function updateHistoryButtons(): void {
    const stats = history.getStats();
    btnUndo.disabled = !stats.canUndo;
    btnRedo.disabled = !stats.canRedo;
    btnUndo.title = stats.canUndo ? `復原：${stats.undoLabel}（Ctrl+Z）` : '無可復原操作';
    btnRedo.title = stats.canRedo ? `重做：${stats.redoLabel}（Ctrl+Y）` : '無可重做操作';
  }

  function updateControlVisibilityAndValues(): void {
    const sculptStats = sculptEditor ? sculptEditor.sync() : { visibleCount: 0, modifiedCount: 0, lockedCount: 0 };
    // Avoid double-showing legacy SHAPE_KEYS that are already mounted in SculptEditorController
    const mountedInSculpt = new Set<string>(
      sculptEditor
        ? Array.from(sculptControlsEl.querySelectorAll<HTMLElement>('[data-sculpt-key]')).map((el) => el.dataset.sculptKey!)
        : []
    );

    let legacyModified = 0;
    const allKeys: ControlKey[] = [...SHAPE_KEYS, ...POSE_KEYS];

    for (const key of allKeys) {
      const ref = controlRefs.get(key);
      if (!ref) continue;
      const val =
        (SHAPE_KEYS as readonly string[]).includes(key)
          ? studioDoc.shape.params[key as ShapeKey]
          : studioDoc.pose.joints[key as PoseKey];
      ref.slider.value = String(val);
      ref.num.value = String(val);
      const isMod = Math.abs(val - ref.neutral) > 1e-6;
      if (isMod && !mountedInSculpt.has(key)) legacyModified++;
      ref.row.classList.toggle('modified', isMod);
      ref.modifiedTag.classList.toggle('hidden', !isMod);
      ref.resetBtn.disabled = !isMod;
    }

    modifiedCountBadge.textContent = String(sculptStats.modifiedCount + legacyModified);
    lockedCountBadge.textContent = String(sculptStats.lockedCount);

    const activeNode = selectedPart ? ANATOMY_NODES[selectedPart] : ANATOMY_NODES.human;
    const partControlSet = new Set<ControlKey>(activeNode.controls);
    const q = searchQuery.trim().toLowerCase();

    let legacyVisible = 0;
    for (const key of allKeys) {
      const ref = controlRefs.get(key);
      if (!ref) continue;
      if (mountedInSculpt.has(key)) {
        ref.row.classList.add('hidden');
        continue;
      }
      const val =
        (SHAPE_KEYS as readonly string[]).includes(key)
          ? studioDoc.shape.params[key as ShapeKey]
          : studioDoc.pose.joints[key as PoseKey];
      const isMod = Math.abs(val - ref.neutral) > 1e-6;

      let show = true;
      if (activeFilterTab === 'part') show = partControlSet.has(key);
      else if (activeFilterTab === 'modified') show = isMod;
      else if (activeFilterTab === 'locked') show = false;

      if (show && q) {
        show = ref.label.toLowerCase().includes(q) || key.toLowerCase().includes(q);
      }
      ref.row.classList.toggle('hidden', !show);
      if (show) legacyVisible++;
    }

    const visibleCount = sculptStats.visibleCount + legacyVisible;

    if (workMode === 'pose') {
      const modBones = Object.keys(studioDoc.pose.boneRotations ?? {}).length;
      inspectorTitleEl.textContent = `姿勢編輯器（${activeRig.manifest.skeleton.boneCount} 骨）`;
      inspectorCountEl.textContent = `${modBones} 關節`;
    } else {
      inspectorTitleEl.textContent =
        activeFilterTab === 'all'
          ? '屬性：全部參數'
          : activeFilterTab === 'modified'
            ? '屬性：已修改參數'
            : activeFilterTab === 'locked'
              ? '屬性：已鎖定參數'
              : `屬性：${activeNode.label}`;
      inspectorCountEl.textContent = `${visibleCount} 項`;
    }

    // Honest notice when selected part has no editable controls in current filter
    if (visibleCount === 0 && workMode === 'human' && (!sculptEditor || sculptEditor.getActiveSubTab() === 'sculpt')) {
      partNoticeEl.classList.remove('hidden');
      if (activeFilterTab === 'modified') {
        partNoticeEl.innerHTML = '<span>目前所有參數均維持原型中立預設值。</span>';
      } else if (activeFilterTab === 'locked') {
        partNoticeEl.innerHTML = '<span>目前尚未鎖定任何參數；點擊參數右側「鎖」可防止隨機或重置覆蓋。</span>';
      } else if (q) {
        partNoticeEl.innerHTML = `<span>找不到符合「${q}」的參數。</span>`;
      } else {
        const note =
          activeNode.statusNote ??
          `「${activeNode.label}」目前尚未開放獨立變形參數，您仍可選取及雙擊聚焦檢視。`;
        partNoticeEl.innerHTML = `<span>${note}</span><button id="btn-show-all-params" type="button" class="sub-btn">檢視全部可用參數</button>`;
        document.getElementById('btn-show-all-params')?.addEventListener('click', () => {
          setFilterTab('all');
        });
      }
    } else {
      partNoticeEl.classList.add('hidden');
    }

    // Sync bottom toolbar & settings controls
    const r = studioDoc.rendering;
    btToon.classList.toggle('active', r.style === 'toon3');
    btToon.setAttribute('aria-pressed', String(r.style === 'toon3'));
    btClay.classList.toggle('active', r.style === 'clay');
    btClay.setAttribute('aria-pressed', String(r.style === 'clay'));
    btWireframe.classList.toggle('active', r.wireframe);
    btWireframe.setAttribute('aria-pressed', String(r.wireframe));
    btOutline.classList.toggle('active', r.outlineEnabled && r.style === 'toon3');
    btOutline.setAttribute('aria-pressed', String(r.outlineEnabled));
    btGrid.classList.toggle('active', r.showGrid);
    btGrid.setAttribute('aria-pressed', String(r.showGrid));
    const skelVisOn = workMode === 'pose' ? Boolean(poseEditor?.getVisualOptions().showSkeleton) : skeletonOverlayUserToggle;
    btSkeleton.classList.toggle('active', skelVisOn);
    btSkeleton.setAttribute('aria-pressed', String(skelVisOn));

    sliderOutlineWidth.value = r.outlineThickness.toFixed(1);
    valOutlineWidth.textContent = r.outlineThickness.toFixed(1);
    sliderOutlineWidth.disabled = r.style !== 'toon3' || !r.outlineEnabled;
    btInterior.classList.toggle('active', (r.interiorLines ?? true) && r.style === 'toon3');
    btInterior.setAttribute('aria-pressed', String(r.interiorLines ?? true));
    sliderCreaseThreshold.value = (r.creaseThreshold ?? 0.16).toFixed(2);
    valCreaseThreshold.textContent = (r.creaseThreshold ?? 0.16).toFixed(2);
    sliderCreaseThreshold.disabled = r.style !== 'toon3' || !(r.interiorLines ?? true);

    const proj = viewport.getProjectionMode();
    btProjection.innerHTML = `${svgIcon('cube', 15)}<span>${proj === 'orthographic' ? '正交' : '透視'}</span>`;
    btProjection.classList.toggle('active', proj === 'orthographic');
    btProjection.setAttribute('aria-pressed', String(proj === 'orthographic'));

    projectNameLabel.textContent = studioDoc.projectName;
    (document.getElementById('input-project-name') as HTMLInputElement).value = studioDoc.projectName;
    (document.getElementById('select-quality') as HTMLSelectElement).value = r.qualityPreset;
    (document.getElementById('set-grid') as HTMLInputElement).checked = r.showGrid;
    (document.getElementById('set-shadow') as HTMLInputElement).checked = r.showShadow;
    (document.getElementById('set-axes') as HTMLInputElement).checked = r.showAxes;
    document.querySelectorAll<HTMLButtonElement>('#bg-color-group .chip-btn').forEach((btn) => {
      const bm = btn.dataset.bgMode as BackgroundMode | undefined;
      btn.classList.toggle(
        'active',
        bm ? (r.backgroundMode ?? 'darkGraphite') === bm : btn.dataset.bg === r.backgroundColor
      );
    });
    hudQualityEl.textContent = `${r.qualityPreset.toUpperCase()} / ${proj === 'orthographic' ? '正交' : '透視'}`;
  }

  let lastViewportRenderSig = '';
  let pendingFullUiSync = true;
  let lastFastUiSyncMs = 0;

  function flushApply(): void {
    if (!pendingApply) return;
    pendingApply = false;
    latestMeasurements = activeRig.applyProject(studioDoc);
    skeletonVis.sync(studioDoc.pose, viewport.camera);

    const r = studioDoc.rendering;
    const renderSig = `${r.showGrid}|${r.showShadow}|${r.showAxes}|${r.backgroundColor}|${r.backgroundMode ?? 'darkGraphite'}|${r.lightingPreset ?? 'studio'}|${r.qualityPreset}`;
    if (renderSig !== lastViewportRenderSig) {
      lastViewportRenderSig = renderSig;
      viewport.setGridVisible(r.showGrid);
      viewport.setShadowVisible(r.showShadow);
      viewport.setAxesVisible(r.showAxes);
      viewport.setLightingPreset(r.lightingPreset ?? 'studio');
      if (r.backgroundMode) {
        viewport.setBackgroundMode(r.backgroundMode);
      } else {
        viewport.setBackgroundColor(r.backgroundColor);
      }
      if (viewport.getQualityPreset() !== r.qualityPreset) {
        viewport.setQualityPreset(r.qualityPreset);
      }
      pendingFullUiSync = true;
    }

    if (pendingShadow) {
      viewport.markShadowDirty();
      pendingShadow = false;
    }
    viewport.requestFrames(8);
    if (pendingFullUiSync) {
      pendingFullUiSync = false;
      lastFastUiSyncMs = performance.now();
      updateControlVisibilityAndValues();
      updateHistoryButtons();
    } else {
      const now = performance.now();
      if (now - lastFastUiSyncMs >= 80) {
        lastFastUiSyncMs = now;
        // Fast path during continuous slider drags / real-time animation: sync slider & numeric values only
        let modifiedTotal = 0;
        for (const key of SHAPE_KEYS) {
          const ref = controlRefs.get(key);
          if (!ref) continue;
          const val = studioDoc.shape.params[key];
          const sv = String(val);
          if (ref.slider.value !== sv) ref.slider.value = sv;
          if (ref.num.value !== sv) ref.num.value = sv;
          const isMod = Math.abs(val - ref.neutral) > 1e-6;
          if (isMod) modifiedTotal++;
          ref.row.classList.toggle('modified', isMod);
          ref.modifiedTag.classList.toggle('hidden', !isMod);
          ref.resetBtn.disabled = !isMod;
        }
        for (const key of POSE_KEYS) {
          const ref = controlRefs.get(key);
          if (!ref) continue;
          const val = studioDoc.pose.joints[key];
          const sv = String(val);
          if (ref.slider.value !== sv) ref.slider.value = sv;
          if (ref.num.value !== sv) ref.num.value = sv;
          const isMod = Math.abs(val - ref.neutral) > 1e-6;
          if (isMod) modifiedTotal++;
          ref.row.classList.toggle('modified', isMod);
          ref.modifiedTag.classList.toggle('hidden', !isMod);
          ref.resetBtn.disabled = !isMod;
        }
        modifiedCountBadge.textContent = String(modifiedTotal);
      }
    }
  }

  function applyAndSync(markShadow = true, immediate = false, fullUiSync = true): void {
    pendingApply = true;
    if (markShadow) pendingShadow = true;
    if (fullUiSync) pendingFullUiSync = true;
    if (immediate) {
      flushApply();
      viewport.renderOnce();
    }
  }

  viewport.setBeforeRenderCallback(flushApply);

  // ==================== MODEL HIERARCHY TREE & DIRECT 3D SELECTION ====================
  function renderAnatomyTree(): void {
    anatomyTreeEl.innerHTML = '';

    function renderNode(partId: AnatomicalPartId, depth: number): void {
      const node = ANATOMY_NODES[partId];
      const hasChildren = node.children.length > 0;
      const isExpanded = expandedTreeNodes.has(partId);
      const isSelected = selectedPart === partId;

      const row = document.createElement('div');
      row.className = `tree-row${isSelected ? ' selected' : ''}`;
      row.dataset.part = partId;
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-selected', String(isSelected));
      row.style.paddingLeft = `${6 + depth * 16}px`;

      if (hasChildren) {
        const expBtn = document.createElement('button');
        expBtn.type = 'button';
        expBtn.className = 'tree-expand-btn';
        expBtn.setAttribute('aria-label', isExpanded ? `收合${node.label}` : `展開${node.label}`);
        expBtn.innerHTML = svgIcon(isExpanded ? 'chevronDown' : 'chevronRight', 13);
        expBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (expandedTreeNodes.has(partId)) expandedTreeNodes.delete(partId);
          else expandedTreeNodes.add(partId);
          renderAnatomyTree();
        });
        row.append(expBtn);
      } else {
        const sp = document.createElement('span');
        sp.className = 'tree-spacer';
        row.append(sp);
      }

      const lbl = document.createElement('span');
      lbl.className = 'tree-label';
      lbl.textContent = node.label;
      row.append(lbl);

      if (node.controls.length > 0 && partId !== 'human') {
        const dot = document.createElement('span');
        dot.className = 'tree-dot';
        dot.textContent = `${node.controls.length}`;
        dot.title = `${node.controls.length} 項可編輯參數`;
        row.append(dot);
      }

      row.addEventListener('click', () => {
        selectPart(partId, false);
        if (isPortraitCompactViewport() || isLandscapeMobileViewport()) {
          prefs.leftCollapsed = true;
          applyUiPreferences();
        }
      });
      row.addEventListener('dblclick', () => {
        selectPart(partId, true);
      });

      anatomyTreeEl.append(row);

      if (hasChildren && isExpanded) {
        for (const childId of node.children) {
          renderNode(childId, depth + 1);
        }
      }
    }

    renderNode('human', 0);
  }

  function selectPart(partId: AnatomicalPartId | null, focus = false): void {
    selectedPart = partId;
    if (partId) {
      for (const anc of getAncestorIds(partId)) expandedTreeNodes.add(anc);
      activeFilterTab = 'part';
      document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) => {
        const isA = b.dataset.tab === 'part';
        b.classList.toggle('active', isA);
        b.setAttribute('aria-selected', String(isA));
      });
    }

    activeRig.setSelectedPart(partId);
    renderAnatomyTree();
    updateControlVisibilityAndValues();

    if (partId && partId !== 'human') {
      selectionLabel.textContent = `已選取：${ANATOMY_NODES[partId].label}`;
      selectionPill.classList.remove('hidden');
      // On mobile portrait, raise bottom sheet to mid if user explicitly picks a part with controls
      if (isPortraitCompactViewport() && ANATOMY_NODES[partId].controls.length > 0 && prefs.mobileSnap === 'min') {
        prefs.mobileSnap = 'mid';
        applyUiPreferences();
      }
    } else {
      selectionPill.classList.add('hidden');
    }

    if (focus && partId) {
      if (partId === 'human') {
        viewport.resetView(true);
      } else {
        const info = activeRig.getPartFocusInfo(partId);
        viewport.focusOnPoint(info.target, info.distance, info.viewAngles, true);
      }
    }
    viewport.requestFrames(8);
  }

  document.getElementById('btn-focus-selected')!.addEventListener('click', () => {
    if (selectedPart) selectPart(selectedPart, true);
  });
  document.getElementById('btn-clear-selected')!.addEventListener('click', () => {
    selectPart(null, false);
  });

  function handleViewportPick(ndcX: number, ndcY: number, isDouble: boolean): AnatomicalPartId | null {
    if (extSession) return null; // Part picking is a native-rig feature; disabled for external models.
    flushApply();
    const raycaster = viewport.makeRaycaster(ndcX, ndcY);
    const hit = activeRig.pickPart(raycaster);
    if (!hit) {
      if (isDouble) {
        selectPart(null, false);
        viewport.resetView(true);
      } else {
        selectPart(null, false);
      }
      return null;
    }
    selectPart(hit.partId, isDouble);
    return hit.partId;
  }

  viewport.setTapCallbacks(
    (x, y) => handleViewportPick(x, y, false),
    (x, y) => handleViewportPick(x, y, true)
  );

  // ==================== TEMPLATE ACTIVATION ====================
  function updateTechHudMeta(rig: HumanPrototypeController): void {
    const manifest = rig.manifest;
    const stats = rig.getMeshStats();
    templateSelect.value = manifest.templateId;
    hudTemplateEl.textContent = `${manifest.templateId} v${manifest.templateVersion}`;
    hudTrisEl.textContent = `${stats.triangles.toLocaleString()} 面 / ${stats.vertices.toLocaleString()} 點`;
    hudRigEl.textContent = `${stats.bones} 骨 / ${stats.targets} 鍵`;
    hudHeightEl.textContent = manifest.headToBodyRatio
      ? `${manifest.heightMeters.toFixed(2)} m / ${manifest.headToBodyRatio} 頭身`
      : `${manifest.heightMeters.toFixed(3)} m`;

    if (rig.bindings.ok) {
      hudBindingEl.textContent = `✔ 綁定完整（${rig.bindings.meshCount} 網格 / ${rig.bindings.boneCount} 骨 / ${rig.bindings.targetCount} 鍵｜CC0-1.0）`;
      hudBindingEl.style.color = '#86efac';
    } else {
      hudBindingEl.textContent = '⚠ 綁定有缺項，請檢查原型清單';
      hudBindingEl.style.color = '#fcd34d';
    }
  }

  async function activateTemplate(
    entry: TemplateRegistryEntry,
    nextDoc?: StudioProjectDocument,
    preserveCamera = false,
    resetHistory = true
  ): Promise<boolean> {
    if (extSession) exitExternalMode();
    try {
      let rig = rigCache.get(entry.templateId);
      if (!rig) {
        rig = await HumanPrototypeController.load(entry.manifestUrl);
        rigCache.set(entry.templateId, rig);
      }

      if (activeRig && activeRig !== rig) {
        viewport.scene.remove(activeRig.root);
      }
      activeRig = rig;
      if (!viewport.scene.children.includes(activeRig.root)) {
        viewport.scene.add(activeRig.root);
      }

      viewport.setTargetProviders({
        getHeadTarget: () => activeRig.getHeadWorldPosition(),
        getRightHandTarget: () => activeRig.getRightHandWorldPosition(),
        getLeftHandTarget: () => activeRig.getLeftHandWorldPosition(),
        getRightElbowTarget: () => activeRig.getRightElbowWorldPosition(),
        getShoulderCenterTarget: () => activeRig.getShoulderCenterWorldPosition(),
        getHeightMeters: () => activeRig.getCurrentHeightMeters(),
      });

      studioDoc = nextDoc
        ? cloneStudioProject(nextDoc)
        : createStudioProject(
            activeRig.manifest.templateId,
            activeRig.manifest.templateVersion,
            studioDoc.projectName
          );

      updateTechHudMeta(activeRig);
      skeletonVis.bindRig(activeRig.bonesByName);
      activeRig.setSelectedPart(selectedPart);
      if (resetHistory) {
        history.reset(extractEditableSnapshot(studioDoc), `載入模板 ${entry.templateId}`);
      }
      applyAndSync(true, true);
      if (workMode === 'pose' && poseEditor) poseEditor.render();
      if (!preserveCamera) {
        viewport.setCameraPreset('front', false);
      }
      return true;
    } catch (err) {
      showBanner(`原型載入失敗：${err instanceof Error ? err.message : String(err)}`, true);
      return false;
    }
  }

  // ==================== PARAMETER CONTROLS + UNDO/REDO TRANSACTIONS ====================
  function updateControlValue(key: ControlKey, rawValue: number, recordHistory = true): void {
    const clamped = clampControlValue(key, rawValue, activeRig.manifest);
    const isShape = (SHAPE_KEYS as readonly string[]).includes(key);
    const prev = isShape
      ? studioDoc.shape.params[key as ShapeKey]
      : studioDoc.pose.joints[key as PoseKey];
    if (Math.abs(prev - clamped) < 1e-6) return;

    if (isShape) {
      studioDoc.shape.params[key as ShapeKey] = clamped;
      if (!studioDoc.shape.sculpt) studioDoc.shape.sculpt = {};
      if (Math.abs(clamped - 50) < 1e-6) delete studioDoc.shape.sculpt[key];
      else studioDoc.shape.sculpt[key] = clamped;
    } else {
      studioDoc.pose.joints[key as PoseKey] = clamped;
    }
    studioDoc.updatedAt = new Date().toISOString();

    if (recordHistory) {
      const label = controlRefs.get(key)?.label ?? key;
      history.push(extractEditableSnapshot(studioDoc), `調整${label}`);
      applyAndSync(true, false, true);
      scheduleAutosave();
    } else {
      applyAndSync(true, false, false);
    }
  }

  function resetControl(key: ControlKey): void {
    const neutral =
      (SHAPE_KEYS as readonly string[]).includes(key)
        ? activeRig.manifest.shapeControls[key as ShapeKey].neutral
        : activeRig.manifest.poseControls[key as PoseKey].neutral;
    updateControlValue(key, neutral, true);
  }

  function resetCategory(): void {
    const activeNode = selectedPart ? ANATOMY_NODES[selectedPart] : ANATOMY_NODES.human;
    if (sculptEditor) {
      sculptEditor.resetUnlockedInCategory(selectedPart, activeFilterTab);
    }
    const keysToReset = activeFilterTab === 'all' ? ([...SHAPE_KEYS, ...POSE_KEYS] as ControlKey[]) : activeNode.controls;
    if (keysToReset.length === 0) return;
    let changed = false;
    for (const key of keysToReset) {
      const isShape = (SHAPE_KEYS as readonly string[]).includes(key);
      if (isShape && studioDoc.shape.locks?.[key]) continue;
      const neutral = isShape
        ? activeRig.manifest.shapeControls[key as ShapeKey].neutral
        : activeRig.manifest.poseControls[key as PoseKey].neutral;
      const cur = isShape
        ? studioDoc.shape.params[key as ShapeKey]
        : studioDoc.pose.joints[key as PoseKey];
      if (Math.abs(cur - neutral) > 1e-6) {
        changed = true;
        if (isShape) {
          studioDoc.shape.params[key as ShapeKey] = neutral;
          if (studioDoc.shape.sculpt) delete studioDoc.shape.sculpt[key];
        } else {
          studioDoc.pose.joints[key as PoseKey] = neutral;
        }
      }
    }
    if (!changed) return;
    studioDoc.updatedAt = new Date().toISOString();
    history.push(extractEditableSnapshot(studioDoc), `重置分類：${activeNode.label}`);
    applyAndSync(true);
    scheduleAutosave();
  }

  function resetAll(): void {
    const fresh = createStudioProject(
      activeRig.manifest.templateId,
      activeRig.manifest.templateVersion,
      studioDoc.projectName
    );
    fresh.projectId = studioDoc.projectId;
    fresh.createdAt = studioDoc.createdAt;
    studioDoc = fresh;
    history.push(extractEditableSnapshot(studioDoc), '全部重置');
    hideBanner();
    applyAndSync(true);
    scheduleAutosave();
  }

  async function applyHistorySnapshot(snap: ReturnType<typeof extractEditableSnapshot>): Promise<void> {
    const targetEntry = findTemplateByIdAndVersion(snap.templateId, snap.templateVersion);
    const nextDoc = applyEditableSnapshot(studioDoc, snap);
    if (targetEntry && targetEntry.templateId !== activeRig.manifest.templateId) {
      await activateTemplate(targetEntry, nextDoc, true, false);
    } else {
      studioDoc = nextDoc;
      applyAndSync(true, true);
      if (workMode === 'pose' && poseEditor) poseEditor.render();
    }
    scheduleAutosave();
  }

  function performUndo(): boolean {
    if (extSession && workMode === 'pose') return extUndo();
    const entry = history.undo();
    if (!entry) return false;
    void applyHistorySnapshot(entry.snapshot);
    return true;
  }

  function performRedo(): boolean {
    if (extSession && workMode === 'pose') return extRedo();
    const entry = history.redo();
    if (!entry) return false;
    void applyHistorySnapshot(entry.snapshot);
    return true;
  }

  function mountControl(
    key: ControlKey,
    def: { label: string; min: number; neutral: number; max: number; unit: string }
  ): void {
    const row = document.createElement('div');
    row.className = 'control-row';
    row.dataset.control = key;

    const top = document.createElement('div');
    top.className = 'control-top';

    const labelWrap = document.createElement('div');
    labelWrap.className = 'control-label-wrap';

    const label = document.createElement('label');
    label.className = 'control-label';
    label.htmlFor = `num-${key}`;
    label.textContent = def.label;

    const modifiedTag = document.createElement('span');
    modifiedTag.className = 'modified-tag hidden';
    modifiedTag.textContent = '已修改';

    labelWrap.append(label, modifiedTag);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn-item-reset';
    resetBtn.textContent = '重置';
    resetBtn.disabled = true;
    resetBtn.setAttribute('aria-label', `重置${def.label}`);
    resetBtn.addEventListener('click', () => resetControl(key));

    top.append(labelWrap, resetBtn);

    const inputs = document.createElement('div');
    inputs.className = 'control-inputs';

    const trackWrap = document.createElement('div');
    trackWrap.className = 'slider-track-wrap';

    const tickPct = ((def.neutral - def.min) / Math.max(1e-6, def.max - def.min)) * 100;
    const tick = document.createElement('span');
    tick.className = 'default-tick';
    tick.style.left = `calc(${tickPct}% - 1px)`;
    tick.title = `預設值 ${def.neutral}${def.unit}`;

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = `slider-${key}`;
    slider.className = 'control-slider';
    slider.min = String(def.min);
    slider.max = String(def.max);
    slider.step = '1';
    slider.value = String(def.neutral);
    slider.setAttribute('aria-label', `${def.label}滑桿`);

    // Prevent slider drag from ever rotating the 3D viewport + coalesce continuous drag into ONE Undo entry
    slider.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      history.beginTransaction(extractEditableSnapshot(studioDoc), `調整${def.label}`);
    });
    slider.addEventListener('input', (ev) => {
      ev.stopPropagation();
      updateControlValue(key, Number(slider.value), false);
    });
    const commitSlider = () => {
      history.commitTransaction(extractEditableSnapshot(studioDoc));
      updateHistoryButtons();
      scheduleAutosave();
    };
    slider.addEventListener('pointerup', commitSlider);
    slider.addEventListener('change', commitSlider);

    trackWrap.append(tick, slider);

    const num = document.createElement('input');
    num.type = 'number';
    num.id = `num-${key}`;
    num.className = 'control-number';
    num.min = String(def.min);
    num.max = String(def.max);
    num.step = '1';
    num.value = String(def.neutral);
    num.addEventListener('change', () => updateControlValue(key, Number(num.value), true));
    num.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        updateControlValue(key, Number(num.value) + 1, true);
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        updateControlValue(key, Number(num.value) - 1, true);
      }
    });

    const unit = document.createElement('span');
    unit.className = 'control-unit';
    unit.textContent = def.unit;

    inputs.append(trackWrap, num, unit);

    const meta = document.createElement('div');
    meta.className = 'control-meta';
    meta.innerHTML = `<span>範圍 ${def.min}${def.unit} ～ ${def.max}${def.unit}</span><span>預設 ${def.neutral}${def.unit}</span>`;

    row.append(top, inputs, meta);
    controlsContainer.append(row);

    controlRefs.set(key, {
      row,
      slider,
      num,
      modifiedTag,
      resetBtn,
      neutral: def.neutral,
      label: def.label,
    });
  }

  // ==================== RENDERING / VIEW CONTROLS ====================
  function setStyle(style: RenderStyle): void {
    if (studioDoc.rendering.style === style) return;
    studioDoc.rendering.style = style;
    history.push(extractEditableSnapshot(studioDoc), `切換渲染：${style === 'toon3' ? '賽璐璐' : '素模'}`);
    applyAndSync(false);
    scheduleAutosave();
  }

  function setOutline(enabled: boolean, thickness?: number): void {
    studioDoc.rendering.outlineEnabled = enabled;
    if (typeof thickness === 'number' && Number.isFinite(thickness)) {
      studioDoc.rendering.outlineThickness = Math.max(0.5, Math.min(3.0, thickness));
    }
    applyAndSync(false);
    scheduleAutosave();
  }

  function setInteriorLines(enabled: boolean, threshold?: number): void {
    studioDoc.rendering.interiorLines = enabled;
    if (typeof threshold === 'number' && Number.isFinite(threshold)) {
      studioDoc.rendering.creaseThreshold = Math.max(0.05, Math.min(0.8, threshold));
    }
    applyAndSync(false);
    scheduleAutosave();
  }

  function setWireframe(enabled: boolean): void {
    studioDoc.rendering.wireframe = enabled;
    applyAndSync(false);
    scheduleAutosave();
  }

  function setFilterTab(tab: PropertyFilterTab): void {
    activeFilterTab = tab;
    document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) => {
      const isA = b.dataset.tab === tab;
      b.classList.toggle('active', isA);
      b.setAttribute('aria-selected', String(isA));
    });
    updateControlVisibilityAndValues();
  }

  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setFilterTab(btn.dataset.tab as PropertyFilterTab));
  });
  paramSearchInput.addEventListener('input', () => {
    searchQuery = paramSearchInput.value;
    updateControlVisibilityAndValues();
  });
  document.getElementById('btn-reset-category')!.addEventListener('click', resetCategory);
  document.getElementById('btn-reset-all')!.addEventListener('click', resetAll);

  // Bottom bar & ViewCube actions
  document.querySelectorAll<HTMLButtonElement>('.bottom-bar [data-camera]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewport.setCameraPreset(btn.dataset.camera as CameraPreset, true);
    });
  });
  document.querySelectorAll<HTMLButtonElement>('[data-vc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewport.setCameraPreset(btn.dataset.vc as CameraPreset, true);
    });
  });
  btProjection.addEventListener('click', () => {
    const next: ProjectionMode =
      viewport.getProjectionMode() === 'perspective' ? 'orthographic' : 'perspective';
    viewport.setProjectionMode(next);
    studioDoc.camera.projection = next;
    updateControlVisibilityAndValues();
  });
  btToon.addEventListener('click', () => {
    if (extSession) return setExternalViewMode('original');
    setStyle('toon3');
  });
  btClay.addEventListener('click', () => {
    if (extSession) return setExternalViewMode('clay');
    setStyle('clay');
  });
  btWireframe.addEventListener('click', () => {
    if (extSession) return setExternalViewMode(extSession.viewMode === 'wireframe' ? 'original' : 'wireframe');
    setWireframe(!studioDoc.rendering.wireframe);
  });
  btOutline.addEventListener('click', () => setOutline(!studioDoc.rendering.outlineEnabled));
  sliderOutlineWidth.addEventListener('input', () => {
    setOutline(studioDoc.rendering.outlineEnabled, Number(sliderOutlineWidth.value));
  });
  btInterior.addEventListener('click', () => setInteriorLines(!(studioDoc.rendering.interiorLines ?? true)));
  sliderCreaseThreshold.addEventListener('input', () => {
    setInteriorLines(studioDoc.rendering.interiorLines ?? true, Number(sliderCreaseThreshold.value));
  });

  btGrid.addEventListener('click', () => {
    studioDoc.rendering.showGrid = !studioDoc.rendering.showGrid;
    applyAndSync(false);
    scheduleAutosave();
  });
  btSkeleton.addEventListener('click', () => {
    if (extSession) {
      setExternalViewMode(extSession.viewMode === 'skeleton' ? 'original' : 'skeleton');
      return;
    }
    if (workMode === 'pose' && poseEditor) {
      const next = !poseEditor.getVisualOptions().showSkeleton;
      poseEditor.setVisualOptions({ showSkeleton: next });
    } else {
      skeletonOverlayUserToggle = !skeletonOverlayUserToggle;
      skeletonVis.setVisible(skeletonOverlayUserToggle);
      skeletonVis.sync(studioDoc.pose, viewport.camera);
      viewport.requestFrames(6);
      updateControlVisibilityAndValues();
    }
  });
  btInfo.addEventListener('click', () => {
    prefs.showTechHud = !prefs.showTechHud;
    applyUiPreferences();
  });
  document.getElementById('btn-close-tech-hud')!.addEventListener('click', () => {
    prefs.showTechHud = false;
    applyUiPreferences();
  });

  // Presentation Mode (decoupled from Fullscreen — hides chrome without losing panel state)
  function setPresentationMode(enabled: boolean): void {
    if (viewState.isPresentationMode === enabled) return;
    viewState.isPresentationMode = enabled;
    viewState.isTopToolbarVisible = !enabled;
    viewState.isBottomToolbarVisible = !enabled;
    applyUiPreferences();
  }
  btnPresentation.addEventListener('click', () => setPresentationMode(!viewState.isPresentationMode));
  btnExitPresentation.addEventListener('click', () => setPresentationMode(false));

  // Fullscreen Work Mode (expands entire studio root, strictly preserves panels/toolbars/camera/edits)
  function getNativeFullscreenElement(): Element | null {
    const docAny = document as Document & { webkitFullscreenElement?: Element | null };
    return document.fullscreenElement ?? docAny.webkitFullscreenElement ?? null;
  }

  async function setFullscreenMode(enabled: boolean): Promise<void> {
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const docAny = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
      webkitFullscreenEnabled?: boolean;
    };
    const supportsNative = Boolean(
      (document.fullscreenEnabled ?? docAny.webkitFullscreenEnabled) &&
        (rootEl.requestFullscreen || rootEl.webkitRequestFullscreen)
    );

    if (enabled) {
      if (supportsNative && !getNativeFullscreenElement()) {
        try {
          if (rootEl.requestFullscreen) {
            await rootEl.requestFullscreen();
          } else if (rootEl.webkitRequestFullscreen) {
            await rootEl.webkitRequestFullscreen();
          }
          viewState.isFullscreen = true;
          viewState.isFullscreenFallback = false;
        } catch {
          // Graceful CSS maximized workspace fallback when Fullscreen API is unavailable/rejected (e.g. iOS Safari)
          viewState.isFullscreen = true;
          viewState.isFullscreenFallback = true;
        }
      } else if (!supportsNative) {
        viewState.isFullscreen = true;
        viewState.isFullscreenFallback = true;
      } else {
        viewState.isFullscreen = true;
        viewState.isFullscreenFallback = false;
      }
      applyUiPreferences();
    } else {
      const wasNative = Boolean(getNativeFullscreenElement());
      viewState.isFullscreen = false;
      viewState.isFullscreenFallback = false;
      if (wasNative) {
        try {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (docAny.webkitExitFullscreen) await docAny.webkitExitFullscreen();
        } catch {
          // Ignore exit race
        }
      }
      applyUiPreferences();
    }
  }

  btnFullscreen.addEventListener('click', () => void setFullscreenMode(!viewState.isFullscreen));

  const syncNativeFullscreen = () => {
    const nativeActive = Boolean(getNativeFullscreenElement());
    if (nativeActive) {
      viewState.isFullscreen = true;
      viewState.isFullscreenFallback = false;
    } else if (!viewState.isFullscreenFallback) {
      viewState.isFullscreen = false;
    }
    // Preserve exact panel open/closed state, camera, selection & edits
    applyUiPreferences();
  };
  document.addEventListener('fullscreenchange', syncNativeFullscreen);
  document.addEventListener('webkitfullscreenchange', syncNativeFullscreen);

  // ==================== MODALS & PROJECT MANAGEMENT (IndexedDB + JSON) ====================
  function openModal(id: 'modal-projects' | 'modal-settings' | null): void {
    document.getElementById('modal-projects')!.classList.toggle('hidden', id !== 'modal-projects');
    document.getElementById('modal-settings')!.classList.toggle('hidden', id !== 'modal-settings');
    if (id === 'modal-projects') void refreshRecentProjectsList();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => openModal(null));
  });
  document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (ev) => {
      if (ev.target === bg) openModal(null);
    });
  });

  document.getElementById('btn-project-title')!.addEventListener('click', () => openModal('modal-projects'));
  document.getElementById('menu-file')!.addEventListener('click', () => openModal('modal-projects'));
  document.getElementById('menu-edit')!.addEventListener('click', () => {
    if (!performUndo()) showBanner('目前已在最初狀態，可使用 Ctrl+Z／Ctrl+Y 復原與重做。', false);
  });
  function setWorkMode(nextMode: StudioWorkMode): void {
    // External model subject: sculpt/expression stay disabled with a stated
    // reason; pose is available only for grade A/B skeletons.
    if (extSession) {
      if (nextMode === 'pose' && !extSession.controller.info.poseCapable) {
        showBanner(
          `此模型骨架相容等級為 ${extSession.controller.info.grade}，姿勢控制不可用：${extSession.controller.info.gradeReasons[0] ?? '骨架不相容。'}`,
          true
        );
        return;
      }
      workMode = nextMode;
      const isPoseExt = nextMode === 'pose';
      menuHumanBtn.classList.toggle('active', !isPoseExt);
      menuPoseBtn.classList.toggle('active', isPoseExt);
      if (!isPoseExt) {
        menuHumanBtn.setAttribute('aria-current', 'page');
        menuPoseBtn.removeAttribute('aria-current');
      } else {
        menuPoseBtn.setAttribute('aria-current', 'page');
        menuHumanBtn.removeAttribute('aria-current');
      }
      inspectorToolsEl.classList.add('hidden');
      sculptSubtabsEl.classList.add('hidden');
      sculptControlsEl.classList.add('hidden');
      sculptExtraPanelEl.classList.add('hidden');
      controlsContainer.classList.add('hidden');
      partNoticeEl.classList.add('hidden');
      poseEditorPanelEl.classList.add('hidden');
      externalPanelEl.classList.remove('hidden');
      externalPosePanelEl.classList.toggle('hidden', !isPoseExt);
      externalEditPanelEl.classList.remove('hidden');
      skeletonVis.setVisible(false);
      skeletonVis.setGizmoMode(false, 'local');
      if (isPoseExt) {
        viewState.isRightPanelOpen = true;
        applyUiPreferences();
        extPosePanel?.render();
      }
      viewport.requestFrames(8);
      return;
    }
    externalPanelEl.classList.add('hidden');
    externalPosePanelEl.classList.add('hidden');
    externalEditPanelEl.classList.add('hidden');
    workMode = nextMode;
    const isPose = nextMode === 'pose';
    menuHumanBtn.classList.toggle('active', !isPose);
    menuPoseBtn.classList.toggle('active', isPose);
    if (!isPose) {
      menuHumanBtn.setAttribute('aria-current', 'page');
      menuPoseBtn.removeAttribute('aria-current');
    } else {
      menuPoseBtn.setAttribute('aria-current', 'page');
      menuHumanBtn.removeAttribute('aria-current');
    }

    inspectorToolsEl.classList.toggle('hidden', isPose);
    sculptSubtabsEl.classList.toggle('hidden', isPose || sculptSubtabsEl.children.length <= 1);
    const showSculpt = !isPose && (!sculptEditor || sculptEditor.getActiveSubTab() === 'sculpt');
    sculptControlsEl.classList.toggle('hidden', !showSculpt);
    sculptExtraPanelEl.classList.toggle('hidden', isPose || showSculpt);
    controlsContainer.classList.toggle('hidden', !showSculpt);
    if (isPose) partNoticeEl.classList.add('hidden');
    poseEditorPanelEl.classList.toggle('hidden', !isPose);

    if (isPose) {
      const vis = poseEditor.getVisualOptions();
      skeletonVis.setVisible(vis.showSkeleton);
      skeletonVis.setXray(vis.xray);
      skeletonVis.setGizmoMode(vis.showGizmo, vis.gizmoSpace);
      skeletonVis.setSelectedBone(poseEditor.getSelectedBone());
      // Open right panel cleanly if collapsed so user immediately sees Pose Editor
      if (isPortraitCompactViewport()) {
        if (prefs.mobileSnap === 'min') prefs.mobileSnap = 'mid';
        viewState.isRightPanelOpen = true;
      } else {
        viewState.isRightPanelOpen = true;
      }
      applyUiPreferences();
      poseEditor.render();
    } else {
      skeletonVis.setGizmoMode(false, 'local');
      skeletonVis.setVisible(skeletonOverlayUserToggle);
    }

    skeletonVis.sync(studioDoc.pose, viewport.camera);
    updateControlVisibilityAndValues();
    viewport.requestFrames(8);
  }

  menuHumanBtn.addEventListener('click', () => {
    if (extSession) {
      showBanner('外部模型沒有 J-Genesis 塑形資料，人體塑形已停用；可使用「姿勢」（等級 A/B）或模型資訊面板的檢視與位置控制。', false);
      setWorkMode('human');
      return;
    }
    setWorkMode('human');
    selectPart('human', false);
    setFilterTab('all');
  });
  menuPoseBtn.addEventListener('click', () => {
    setWorkMode('pose');
  });
  btnSettings.addEventListener('click', () => openModal('modal-settings'));
  btnUndo.addEventListener('click', () => performUndo());
  btnRedo.addEventListener('click', () => performRedo());

  async function refreshRecentProjectsList(): Promise<void> {
    const listEl = document.getElementById('recent-projects-list')!;
    const rows = await storage.listProjects();
    if (rows.length === 0) {
      listEl.innerHTML = '<div class="recent-sub">尚無已儲存的本機專案，請點擊上方「儲存專案」。</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'recent-item';
      item.innerHTML = `
        <div class="recent-meta">
          <span class="recent-name">${row.projectName}</span>
          <span class="recent-sub">${row.templateId} v${row.templateVersion}｜更新：${formatShortTime(row.updatedAt)}</span>
        </div>
        <div class="recent-actions">
          <button type="button" class="sub-btn" data-open="${row.projectId}">開啟</button>
          <button type="button" class="sub-btn sub-btn-warn" data-del="${row.projectId}">刪除</button>
        </div>
      `;
      item.querySelector('[data-open]')!.addEventListener('click', async () => {
        const loaded = await storage.loadProject(row.projectId);
        if (!loaded) return;
        const tpl = findTemplateByIdAndVersion(loaded.templateId, loaded.templateVersion);
        if (!tpl) {
          showBanner(`找不到相容模板 ${loaded.templateId} v${loaded.templateVersion}。`, true);
          return;
        }
        await activateTemplate(tpl, loaded, true, true);
        openModal(null);
        showBanner(`已開啟本機專案「${loaded.projectName}」。`, false);
      });
      item.querySelector('[data-del]')!.addEventListener('click', async () => {
        await storage.deleteProject(row.projectId);
        await refreshRecentProjectsList();
      });
      listEl.append(item);
    }
  }

  async function saveCurrentProject(asNewCopy = false): Promise<void> {
    const nameInput = (document.getElementById('input-project-name') as HTMLInputElement).value.trim();
    if (nameInput) studioDoc.projectName = nameInput.slice(0, 80);
    if (asNewCopy) {
      studioDoc.projectId = generateProjectId();
      studioDoc.createdAt = new Date().toISOString();
      if (!nameInput || nameInput === projectNameLabel.textContent) {
        studioDoc.projectName = `${studioDoc.projectName}（副本）`;
      }
    }
    const camState = viewport.getCameraState();
    studioDoc.camera.position = camState.position;
    studioDoc.camera.target = camState.target;
    studioDoc.camera.projection = viewport.getProjectionMode();
    studioDoc = await storage.saveProject(studioDoc);
    autosaveIndicator.textContent = '已儲存';
    updateControlVisibilityAndValues();
    await refreshRecentProjectsList();
    showBanner(`已${asNewCopy ? '另存新檔' : '儲存專案'}「${studioDoc.projectName}」至本機 IndexedDB。`, false);
  }

  btnSave.addEventListener('click', () => {
    if (extSession) {
      void persistExternalCharacter(extSession, true).then(() =>
        showBanner(`已儲存外部角色「${extSession!.characterName}」（姿勢與檢視設定已更新，模型二進位未重寫）。`, false)
      );
      return;
    }
    void saveCurrentProject(false);
  });
  document.getElementById('pm-save')!.addEventListener('click', () => void saveCurrentProject(false));
  document.getElementById('pm-save-as')!.addEventListener('click', () => void saveCurrentProject(true));
  document.getElementById('btn-rename-project')!.addEventListener('click', () => {
    const v = (document.getElementById('input-project-name') as HTMLInputElement).value.trim();
    if (!v) return;
    studioDoc.projectName = v.slice(0, 80);
    updateControlVisibilityAndValues();
    scheduleAutosave();
    showBanner(`專案已更名為「${studioDoc.projectName}」。`, false);
  });
  document.getElementById('pm-new')!.addEventListener('click', async () => {
    const fresh = createStudioProject(
      activeRig.manifest.templateId,
      activeRig.manifest.templateVersion,
      `新人物專案 ${new Date().getHours()}${String(new Date().getMinutes()).padStart(2, '0')}`
    );
    const entry = findTemplateById(activeRig.manifest.templateId) ?? DEFAULT_TEMPLATE;
    await activateTemplate(entry, fresh, false, true);
    scheduleAutosave();
    openModal(null);
    showBanner(`已建立新專案「${fresh.projectName}」。`, false);
  });

  async function importJsonText(raw: string): Promise<{
    ok: boolean;
    error?: string;
    field?: string;
    switchedTemplate?: boolean;
    migratedFromV1?: boolean;
  }> {
    const res = parseAndValidateStudioProjectJson(
      raw,
      activeRig.manifest.templateId,
      activeRig.manifest.templateVersion,
      activeRig.manifest,
      TEMPLATE_REGISTRY
    );
    if (!res.ok) {
      showBanner(res.error, true);
      return { ok: false, error: res.error, field: res.field };
    }
    const loadedDoc = res.data;
    const targetEntry = findTemplateByIdAndVersion(loadedDoc.templateId, loadedDoc.templateVersion);
    if (!targetEntry) {
      const msg = `找不到對應模板 ${loadedDoc.templateId} v${loadedDoc.templateVersion}。已保留原作品。`;
      showBanner(msg, true);
      return { ok: false, error: msg, field: 'templateId' };
    }

    const switched = targetEntry.templateId !== activeRig.manifest.templateId;
    if (switched) {
      const ok = await activateTemplate(targetEntry, loadedDoc, true, true);
      if (!ok) return { ok: false, error: '切換相容模板失敗。' };
      scheduleAutosave();
      showBanner(
        `已自動切換至相容模板 ${loadedDoc.templateId} v${loadedDoc.templateVersion} 並載入專案${res.migratedFromV1 ? '（已自 Phase 0/0.1 v1 格式無損遷移）' : ''}。`,
        false
      );
      return { ok: true, switchedTemplate: true, migratedFromV1: res.migratedFromV1 };
    }

    studioDoc = cloneStudioProject(loadedDoc);
    history.reset(extractEditableSnapshot(studioDoc), '匯入 JSON 專案');
    applyAndSync(true, true);
    scheduleAutosave();
    showBanner(
      `已成功匯入專案「${studioDoc.projectName}」${res.migratedFromV1 ? '（v1 格式自動遷移至 v2）' : ''}。`,
      false
    );
    return { ok: true, switchedTemplate: false, migratedFromV1: res.migratedFromV1 };
  }

  document.getElementById('pm-load-example')!.addEventListener('click', async () => {
    const url =
      EXAMPLE_URL_BY_TEMPLATE[activeRig.manifest.templateId] ?? resolveAssetUrl('assets/example.json');
    const res = await fetch(url);
    if (res.ok) {
      await importJsonText(await res.text());
      openModal(null);
    }
  });
  document.getElementById('pm-export-json')!.addEventListener('click', () => {
    const json = serializeProjectJson(studioDoc);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${studioDoc.projectName.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}-${studioDoc.templateId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner('已下載可跨裝置交換的 UTF-8 JSON 專案檔（schemaVersion 2）。', false);
  });
  const fileInput = document.getElementById('file-import') as HTMLInputElement;
  document.getElementById('pm-import-json')!.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const res = await importJsonText(await file.text());
    if (res.ok) openModal(null);
  });

  // Settings modal handlers
  document.querySelectorAll<HTMLButtonElement>('#font-scale-group .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.fontScale = Number(btn.dataset.scale) as FontScalePercent;
      applyUiPreferences();
    });
  });
  (document.getElementById('select-quality') as HTMLSelectElement).addEventListener('change', (ev) => {
    studioDoc.rendering.qualityPreset = (ev.target as HTMLSelectElement).value as QualityPreset;
    applyAndSync(true);
    scheduleAutosave();
  });
  (document.getElementById('set-grid') as HTMLInputElement).addEventListener('change', (ev) => {
    studioDoc.rendering.showGrid = (ev.target as HTMLInputElement).checked;
    applyAndSync(false);
    scheduleAutosave();
  });
  (document.getElementById('set-shadow') as HTMLInputElement).addEventListener('change', (ev) => {
    studioDoc.rendering.showShadow = (ev.target as HTMLInputElement).checked;
    applyAndSync(true);
    scheduleAutosave();
  });
  (document.getElementById('set-axes') as HTMLInputElement).addEventListener('change', (ev) => {
    studioDoc.rendering.showAxes = (ev.target as HTMLInputElement).checked;
    applyAndSync(false);
    scheduleAutosave();
  });
  document.querySelectorAll<HTMLButtonElement>('#bg-color-group .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bm = btn.dataset.bgMode as BackgroundMode | undefined;
      if (bm) studioDoc.rendering.backgroundMode = bm;
      if (btn.dataset.bg) studioDoc.rendering.backgroundColor = btn.dataset.bg;
      applyAndSync(false);
      scheduleAutosave();
    });
  });

  // Template switcher
  templateSelect.addEventListener('change', async () => {
    const entry = findTemplateById(templateSelect.value);
    if (!entry) return;
    const ok = await activateTemplate(entry, undefined, false, true);
    if (ok) {
      scheduleAutosave();
      showBanner(`已切換至模板：${entry.label}（${entry.templateId} v${entry.templateVersion}）。`, false);
    }
  });

  function isAnyModalOpen(): boolean {
    return (
      !document.getElementById('modal-projects')!.classList.contains('hidden') ||
      !document.getElementById('modal-settings')!.classList.contains('hidden')
    );
  }

  // Keyboard shortcuts (Tab for presentation in 3D viewport, Esc layered exit, Ctrl/Cmd+Z/Y/S)
  window.addEventListener('keydown', (ev) => {
    const target = ev.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    const inEditableField =
      Boolean(target) &&
      (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable);
    const mod = ev.ctrlKey || ev.metaKey;

    if (ev.key === 'Tab' && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      // Only toggle Presentation Mode when focus is explicitly in 3D viewport (never hijack form/button Tab navigation!)
      const inViewport =
        !isAnyModalOpen() &&
        !inEditableField &&
        (target === canvasHost || target === document.body || target?.closest?.('#canvas-host') !== null);
      if (inViewport) {
        ev.preventDefault();
        setPresentationMode(!viewState.isPresentationMode);
      }
      return;
    }

    if (ev.key === 'Escape') {
      if (isAnyModalOpen()) {
        openModal(null);
      } else if (viewState.isPresentationMode) {
        setPresentationMode(false);
      } else if (viewState.isFullscreenFallback) {
        void setFullscreenMode(false);
      }
      // Native fullscreen Esc is handled directly by browser + fullscreenchange listener
      return;
    }

    if (mod && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      void saveCurrentProject(false);
      return;
    }
    if (inEditableField) return;
    if (mod && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
      ev.preventDefault();
      performUndo();
    } else if (mod && (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey))) {
      ev.preventDefault();
      performRedo();
    }
  });

  // ==================== INITIAL LOAD & AUTOSAVE RECOVERY ====================
  try {
    activeRig = await HumanPrototypeController.load(DEFAULT_TEMPLATE.manifestUrl);
    rigCache.set(DEFAULT_TEMPLATE.templateId, activeRig);
  } catch (err) {
    showBanner(`原型載入失敗：${err instanceof Error ? err.message : String(err)}`, true);
    return;
  }

  // Initialize Phase 3 Parametric Sculpt, Appearance, Presets & .jmodel Character Library Controller
  sculptEditor = new SculptEditorController(sculptSubtabsEl, sculptControlsEl, sculptExtraPanelEl, {
    getDoc: () => studioDoc,
    getManifest: () => activeRig.manifest,
    getSelectedPart: () => selectedPart,
    getFilterTab: () => activeFilterTab,
    getSearchQuery: () => searchQuery,
    getMeasurements: () => latestMeasurements,
    beginEditTransaction: (label) => history.beginTransaction(extractEditableSnapshot(studioDoc), label),
    commitEditTransaction: () => {
      history.commitTransaction(extractEditableSnapshot(studioDoc));
      updateHistoryButtons();
      scheduleAutosave();
    },
    mutateDoc: (mutator, recordHistory, label) => {
      mutator(studioDoc);
      studioDoc.updatedAt = new Date().toISOString();
      if (recordHistory) {
        history.push(extractEditableSnapshot(studioDoc), label ?? '調整人體塑形');
        applyAndSync(true, false, true);
        scheduleAutosave();
      } else {
        applyAndSync(true, false, false);
      }
    },
    applyRandomPose: (presetId) => {
      poseEditor.applyBuiltinPose(presetId);
      applyAndSync(true, true, true);
    },
    captureThumbnail: () => {
        const prevVis = skeletonVis.group.visible;
      skeletonVis.group.visible = false;
      viewport.renderOnce();
      const url = viewport.captureThumbnailDataUrl(180, 180);
      skeletonVis.group.visible = prevVis;
      viewport.renderOnce();
      return url;
    },
    showBanner: (msg, isErr) => showBanner(msg, Boolean(isErr)),
    saveCharacter: (doc) => storage.saveCharacter(doc),
    listCharacters: () => storage.listCharacters(),
    deleteCharacter: (id) => storage.deleteCharacter(id),
    onSwitchTemplate: async (tplId) => {
      const entry = findTemplateById(tplId);
      if (!entry) return false;
      return activateTemplate(entry, undefined, true, false);
    },
  });
  void sculptEditor.refreshCharacters();

  for (const key of SHAPE_KEYS) mountControl(key, activeRig.manifest.shapeControls[key]);
  // Phase 1 legacy trial joint sliders (rightElbowDeg / rightIndexPipDeg) are no longer mounted:
  // joint control lives in the Phase 2 pose editor. The pose.joints data fields remain for
  // backward compatibility and are still applied by HumanRig when non-neutral (old files).

  renderAnatomyTree();
  await activateTemplate(DEFAULT_TEMPLATE, studioDoc, false, true);

  // Initialize Phase 2 Full-Body Pose Editor (Library tab enabled in Phase 2.1)
  poseEditor = new PoseEditorController(
    poseEditorPanelEl,
    {
      getDoc: () => studioDoc,
      getManifest: () => activeRig.manifest,
      getIkEndEffectorWorldPos: (chainId) => activeRig.getIkEndEffectorWorldPos(chainId),
      captureThumbnail: () => {
            const prevVis = skeletonVis.group.visible;
        skeletonVis.group.visible = false;
        viewport.renderOnce();
        const url = viewport.captureThumbnailDataUrl(180, 180);
        skeletonVis.group.visible = prevVis;
        viewport.renderOnce();
        return url;
      },
      beginEditTransaction: (label) => history.beginTransaction(extractEditableSnapshot(studioDoc), label),
      commitEditTransaction: () => {
        history.commitTransaction(extractEditableSnapshot(studioDoc));
        updateHistoryButtons();
        scheduleAutosave();
      },
      mutatePose: (mutator, recordHistory, label) => {
        mutatePoseDomain(mutator, recordHistory, label);
      },
      onSelectBone: (boneName) => {
        skeletonVis.setSelectedBone(boneName);
        skeletonVis.sync(studioDoc.pose, viewport.camera);
        viewport.requestFrames(6);
      },
      onVisualOptionsChange: (opts) => {
        skeletonVis.setVisible(opts.showSkeleton);
        skeletonVis.setXray(opts.xray);
        skeletonVis.setGizmoMode(workMode === 'pose' && opts.showGizmo, opts.gizmoSpace);
        skeletonVis.sync(studioDoc.pose, viewport.camera);
        updateControlVisibilityAndValues();
        viewport.requestFrames(6);
      },
      showBanner: (msg, isErr) => showBanner(msg, isErr),
      saveCustomPose: (pose) => storage.saveCustomPose(pose),
      listCustomPoses: () => storage.listCustomPoses(),
      deleteCustomPose: (poseId) => storage.deleteCustomPose(poseId),
    },
    true
  );
  void poseEditor.refreshCustomPoses();

  // ==================== EXTERNAL MODEL IMPORT & SHARED SKELETON (Phase 1) ====================
  let extImportInFlight = false;

  function showImportProgress(text: string): void {
    importProgressTextEl.textContent = text;
    importProgressEl.classList.remove('hidden');
  }
  function hideImportProgress(): void {
    importProgressEl.classList.add('hidden');
    importProgressEl.classList.remove('drag-over');
  }

  function captureExtThumbnail(): string {
    try {
      viewport.renderOnce();
      return viewport.captureThumbnailDataUrl(180, 180);
    } catch {
      return '';
    }
  }

  function snapshotExtState(): string {
    return JSON.stringify({
      pose: extSession!.pose,
      viewMode: extSession!.viewMode,
      rootTransform: extSession!.rootTransform,
      edit: extSession!.edit,
    });
  }

  function applyExtSnapshot(json: string): void {
    if (!extSession) return;
    const s = JSON.parse(json) as {
      pose: PoseDomain;
      viewMode: ExternalViewMode;
      rootTransform: ExternalRootTransform;
      edit?: ExternalEditState;
    };
    extSession.pose = s.pose;
    extSession.viewMode = s.viewMode;
    extSession.rootTransform = s.rootTransform;
    if (s.edit) extSession.edit = s.edit;
    extSession.controller.setEditState(extSession.edit);
    extSession.controller.applyPose(extSession.pose);
    extSession.controller.setViewMode(extSession.viewMode);
    extSession.controller.setRootTransform(extSession.rootTransform);
    syncExternalBarButtons();
    extInfoPanel?.render();
    extPosePanel?.render();
    extEditPanel?.render();
    viewport.requestFrames(8);
    scheduleExternalSave();
  }

  function syncExtHistoryButtons(): void {
    if (!extSession) return;
    btnUndo.disabled = extSession.undoStack.length === 0;
    btnRedo.disabled = extSession.redoStack.length === 0;
  }

  function pushExtUndo(): void {
    if (!extSession) return;
    extSession.undoStack.push(snapshotExtState());
    if (extSession.undoStack.length > 120) extSession.undoStack.shift();
    extSession.redoStack.length = 0;
    syncExtHistoryButtons();
  }

  function extUndo(): boolean {
    if (!extSession || extSession.undoStack.length === 0) return false;
    extSession.redoStack.push(snapshotExtState());
    applyExtSnapshot(extSession.undoStack.pop()!);
    syncExtHistoryButtons();
    return true;
  }

  function extRedo(): boolean {
    if (!extSession || extSession.redoStack.length === 0) return false;
    extSession.undoStack.push(snapshotExtState());
    applyExtSnapshot(extSession.redoStack.pop()!);
    syncExtHistoryButtons();
    return true;
  }

  function mutateExternalPose(
    mutator: (pose: PoseDomain) => void,
    recordHistory = true,
    _label?: string
  ): void {
    if (!extSession) return;
    if (recordHistory) pushExtUndo();
    mutator(extSession.pose);
    extSession.controller.applyPose(extSession.pose);
    viewport.requestFrames(6);
    scheduleExternalSave();
  }

  function mutateExternalEdit(
    mutator: (edit: ExternalEditState) => void,
    recordHistory = true,
    _label?: string,
    recomputeNormals = true
  ): void {
    if (!extSession) return;
    if (recordHistory) pushExtUndo();
    mutator(extSession.edit);
    extSession.controller.setEditState(extSession.edit, { recomputeNormals });
    viewport.requestFrames(6);
    scheduleExternalSave();
  }

  function beginExternalTransaction(_label: string): void {
    if (!extSession || extTxnSnapshot) return;
    extTxnSnapshot = snapshotExtState();
  }

  function commitExternalTransaction(): void {
    if (!extSession || !extTxnSnapshot) return;
    extSession.undoStack.push(extTxnSnapshot);
    if (extSession.undoStack.length > 120) extSession.undoStack.shift();
    extSession.redoStack.length = 0;
    extTxnSnapshot = null;
    syncExtHistoryButtons();
    scheduleExternalSave();
  }

  function syncExternalBarButtons(): void {
    if (!extSession) return;
    const m = extSession.viewMode;
    btToon.classList.toggle('active', m === 'original');
    btToon.setAttribute('aria-pressed', String(m === 'original'));
    btClay.classList.toggle('active', m === 'clay');
    btClay.setAttribute('aria-pressed', String(m === 'clay'));
    btWireframe.classList.toggle('active', m === 'wireframe');
    btWireframe.setAttribute('aria-pressed', String(m === 'wireframe'));
    btSkeleton.classList.toggle('active', m === 'skeleton');
    btSkeleton.setAttribute('aria-pressed', String(m === 'skeleton'));
  }

  function setExternalViewMode(mode: ExternalViewMode): void {
    if (!extSession) return;
    if (extSession.viewMode !== mode) pushExtUndo();
    extSession.viewMode = mode;
    extSession.controller.setViewMode(mode);
    syncExternalBarButtons();
    extInfoPanel?.render();
    viewport.requestFrames(8);
    scheduleExternalSave();
  }

  function scheduleExternalSave(): void {
    if (!extSession) return;
    if (extSaveTimer !== null) window.clearTimeout(extSaveTimer);
    extSaveTimer = window.setTimeout(() => {
      extSaveTimer = null;
      if (extSession) void persistExternalCharacter(extSession, false);
    }, 700);
  }

  async function persistExternalCharacter(s: ExternalSession, refreshThumbnail = false): Promise<void> {
    if (refreshThumbnail || !s.thumbnailDataUrl) {
      const thumb = captureExtThumbnail();
      if (thumb) s.thumbnailDataUrl = thumb;
    }
    const info = s.controller.info;
    const existing = (await storage.listCharacters()).find((c) => c.characterId === s.characterId);
    const externalData: ExternalCharacterData = {
      pose: JSON.parse(JSON.stringify(s.pose)) as PoseDomain,
      viewMode: s.viewMode,
      rootTransform: JSON.parse(JSON.stringify(s.rootTransform)) as ExternalRootTransform,
      edit: JSON.parse(JSON.stringify(s.edit)) as ExternalEditState,
    };
    const doc: JModelDocument = {
      formatVersion: 1,
      characterId: s.characterId,
      characterName: s.characterName,
      templateId: 'external-model',
      templateVersion: '1.0.0',
      rigId: 'jg-human-rig',
      rigVersion: '2.0.0',
      locked: false,
      shape: {
        version: 1,
        params: { shoulderWidth: 50, upperArm: 50, eyeSpacing: 50, noseProjection: 50 },
      },
      appearance: createDefaultAppearance('male'),
      assetDependencies: { baseAssetPath: s.assetId, license: 'user-provided' },
      createdAt: existing?.createdAt ?? s.createdAt,
      updatedAt: new Date().toISOString(),
      thumbnailDataUrl: s.thumbnailDataUrl,
      source: {
        kind: 'external',
        assetId: s.assetId,
        fileName: info.fileName,
        format: info.format,
        byteLength: info.byteLength,
        grade: info.grade,
        boneCount: info.boneCount,
        triangleCount: info.triangleCount,
      },
      external: externalData,
    };
    await storage.saveCharacter(doc);
    if (extSession === s) {
      await storage.writeExternalSession({
        assetId: s.assetId,
        characterId: s.characterId,
        characterName: s.characterName,
        data: externalData,
        savedAt: new Date().toISOString(),
      });
    }
  }

  function setExternalTargetProviders(session: ExternalSession): void {
    const c = session.controller;
    const target = (bone: string, dy = 0): THREE.Vector3 => {
      const v = c.getBoneWorldPosition(bone);
      if (v) {
        v.y += dy;
        return v;
      }
      return c.getWorldBox().getCenter(new THREE.Vector3());
    };
    viewport.setTargetProviders({
      getHeadTarget: () => target('head', 0.1),
      getRightHandTarget: () => target('hand_r'),
      getLeftHandTarget: () => target('hand_l'),
      getRightElbowTarget: () => target('lowerarm_r'),
      getShoulderCenterTarget: () => {
        const l = c.getBoneWorldPosition('clavicle_l');
        const r = c.getBoneWorldPosition('clavicle_r');
        if (l && r) return l.add(r).multiplyScalar(0.5);
        return target('spine_03');
      },
      getHeightMeters: () => c.info.heightMeters * session.rootTransform.scale,
    });
  }

  function enterExternalMode(session: ExternalSession, frameCamera: boolean): void {
    if (extSession) teardownExternalStage();
    extSession = session;
    const c = session.controller;
    viewport.scene.remove(activeRig.root);
    skeletonVis.setVisible(false);
    skeletonVis.setGizmoMode(false, 'local');
    selectionPill.classList.add('hidden');
    viewport.scene.add(c.root);
    c.setRootTransform(session.rootTransform);
    c.setViewMode(session.viewMode);
    c.setEditState(session.edit);
    c.applyPose(session.pose);
    setExternalTargetProviders(session);
    projectNameLabel.textContent = session.characterName;
    inspectorTitleEl.textContent = `外部模型：${session.characterName}`;
    inspectorCountEl.textContent = `等級 ${c.info.grade}`;
    extInfoPanel = new ExternalInfoPanel(externalPanelEl, externalInfoHost);
    extPosePanel = c.info.poseCapable ? new ExternalPosePanel(externalPosePanelEl, externalPoseHost) : null;
    if (!c.info.poseCapable) externalPosePanelEl.innerHTML = '';
    extEditPanel = new ExternalEditPanel(externalEditPanelEl, externalEditHost);
    syncExternalBarButtons();
    syncExtHistoryButtons();
    setWorkMode(workMode === 'pose' && c.info.poseCapable ? 'pose' : 'human');
    if (frameCamera) viewport.setCameraPreset('front', false);
    viewport.requestFrames(10);
    scheduleExternalSave();
  }

  function teardownExternalStage(): void {
    if (!extSession) return;
    const s = extSession;
    extSession = null;
    if (extSaveTimer !== null) {
      window.clearTimeout(extSaveTimer);
      extSaveTimer = null;
    }
    viewport.scene.remove(s.controller.root);
    s.controller.dispose();
    extInfoPanel = null;
    extPosePanel = null;
    extEditPanel = null;
    externalPanelEl.innerHTML = '';
    externalPosePanelEl.innerHTML = '';
    externalEditPanelEl.innerHTML = '';
  }

  function exitExternalMode(): void {
    if (!extSession) return;
    const s = extSession;
    void persistExternalCharacter(s, false);
    void storage.clearExternalSession();
    teardownExternalStage();
    if (!viewport.scene.children.includes(activeRig.root)) viewport.scene.add(activeRig.root);
    viewport.setTargetProviders({
      getHeadTarget: () => activeRig.getHeadWorldPosition(),
      getRightHandTarget: () => activeRig.getRightHandWorldPosition(),
      getLeftHandTarget: () => activeRig.getLeftHandWorldPosition(),
      getRightElbowTarget: () => activeRig.getRightElbowWorldPosition(),
      getShoulderCenterTarget: () => activeRig.getShoulderCenterWorldPosition(),
      getHeightMeters: () => activeRig.getCurrentHeightMeters(),
    });
    projectNameLabel.textContent = studioDoc.projectName;
    setWorkMode(workMode);
    applyAndSync(true, true);
    showBanner('已回到內建角色。外部模型與姿勢已保存在外部角色庫。', false);
  }

  async function loadExternalCharacterById(characterId: string): Promise<boolean> {
    const record = (await storage.listCharacters()).find(
      (c) => c.characterId === characterId && c.source?.kind === 'external'
    );
    if (!record || !record.source) {
      showBanner('找不到該外部角色記錄。', true);
      return false;
    }
    if (extSession?.characterId === characterId) return true;
    showImportProgress(`正在載入 ${record.characterName}…`);
    try {
      const asset = await storage.loadModelAsset(record.source.assetId);
      if (!asset) {
        showBanner('外部模型二進位遺失，無法載入此角色。', true);
        return false;
      }
      const controller = await ExternalModelController.loadFromBuffer(asset.data, {
        displayName: record.characterName,
        fileName: asset.fileName,
        format: asset.format,
        byteLength: asset.byteLength,
      });
      const data = record.external;
      const session: ExternalSession = {
        controller,
        characterId: record.characterId,
        assetId: record.source.assetId,
        characterName: record.characterName,
        createdAt: record.createdAt,
        thumbnailDataUrl: record.thumbnailDataUrl,
        pose: data?.pose ? (JSON.parse(JSON.stringify(data.pose)) as PoseDomain) : createExternalPoseDomain(),
        viewMode: data?.viewMode ?? 'original',
        rootTransform: data?.rootTransform
          ? (JSON.parse(JSON.stringify(data.rootTransform)) as ExternalRootTransform)
          : { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 },
        edit: data?.edit
          ? (JSON.parse(JSON.stringify(data.edit)) as ExternalEditState)
          : createEmptyExternalEditState(),
        undoStack: [],
        redoStack: [],
      };
      enterExternalMode(session, false);
      showBanner(`已載入外部角色「${record.characterName}」。`, false);
      return true;
    } catch (err) {
      showBanner(`外部角色載入失敗：${err instanceof Error ? err.message : String(err)}`, true);
      return false;
    } finally {
      hideImportProgress();
    }
  }

  async function duplicateExternalCharacter(characterId: string): Promise<void> {
    const chars = await storage.listCharacters();
    const record = chars.find((c) => c.characterId === characterId && c.source?.kind === 'external');
    if (!record?.source) return;
    const asset = await storage.loadModelAsset(record.source.assetId);
    if (!asset) {
      showBanner('原始模型遺失，無法複製。', true);
      return;
    }
    const stamp = Date.now().toString(36);
    const suffix = Math.random().toString(36).slice(2, 7);
    const newAssetId = `asset-${stamp}-${suffix}`;
    const copy: JModelDocument = JSON.parse(JSON.stringify(record)) as JModelDocument;
    copy.characterId = `char-ext-${stamp}-${suffix}`;
    copy.characterName = `${record.characterName}（副本）`.slice(0, 80);
    copy.source = { ...record.source, assetId: newAssetId };
    copy.assetDependencies = { ...record.assetDependencies, baseAssetPath: newAssetId };
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    await storage.saveModelAsset({ ...asset, assetId: newAssetId, createdAt: copy.createdAt });
    await storage.saveCharacter(copy);
    showBanner(`已複製外部角色「${copy.characterName}」。`, false);
  }

  async function deleteExternalCharacter(characterId: string): Promise<void> {
    const chars = await storage.listCharacters();
    const record = chars.find((c) => c.characterId === characterId);
    if (!record) return;
    if (extSession?.characterId === characterId) exitExternalMode();
    await storage.deleteCharacter(characterId);
    const assetId = record.source?.assetId;
    if (assetId && !chars.some((c) => c.characterId !== characterId && c.source?.assetId === assetId)) {
      await storage.deleteModelAsset(assetId);
    }
    showBanner(`已刪除外部角色「${record.characterName}」。`, false);
  }

  async function renameExternalCharacter(characterId: string, name: string): Promise<void> {
    const record = (await storage.listCharacters()).find((c) => c.characterId === characterId);
    if (!record) return;
    record.characterName = name;
    await storage.saveCharacter(record);
    if (extSession?.characterId === characterId) {
      extSession.characterName = name;
      projectNameLabel.textContent = name;
      inspectorTitleEl.textContent = `外部模型：${name}`;
      scheduleExternalSave();
    }
    showBanner(`已更名為「${name}」。`, false);
  }

  async function exportExternalBackup(): Promise<void> {
    if (!extSession) return;
    const asset = await storage.loadModelAsset(extSession.assetId);
    if (!asset) {
      showBanner('找不到原始模型二進位。', true);
      return;
    }
    const blob = new Blob([asset.data], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = asset.fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  const externalInfoHost = {
    getCharacterName: () => extSession?.characterName ?? '',
    getInfo: () => extSession!.controller.info,
    getViewMode: () => extSession?.viewMode ?? ('original' as ExternalViewMode),
    setViewMode: (mode: ExternalViewMode) => setExternalViewMode(mode),
    getRootTransform: () =>
      extSession
        ? (JSON.parse(JSON.stringify(extSession.rootTransform)) as ExternalRootTransform)
        : { position: [0, 0, 0] as [number, number, number], rotationDeg: [0, 0, 0] as [number, number, number], scale: 1 },
    setRootTransform: (t: ExternalRootTransform) => {
      if (!extSession) return;
      extSession.rootTransform = t;
      extSession.controller.setRootTransform(t);
      viewport.requestFrames(6);
      scheduleExternalSave();
    },
    exportBackup: () => void exportExternalBackup(),
    exitToNative: () => exitExternalMode(),
    listExternalCharacters: async () =>
      (await storage.listCharacters()).filter((c) => c.source?.kind === 'external'),
    getActiveCharacterId: () => extSession?.characterId ?? '',
    loadCharacter: async (id: string) => {
      await loadExternalCharacterById(id);
    },
    duplicateCharacter: async (id: string) => {
      await duplicateExternalCharacter(id);
    },
    deleteCharacter: async (id: string) => {
      await deleteExternalCharacter(id);
    },
    renameCharacter: async (id: string, name: string) => {
      await renameExternalCharacter(id, name);
    },
    showBanner: (msg: string, isErr: boolean) => showBanner(msg, isErr),
  };

  const externalPoseHost = {
    getPose: () => extSession!.pose,
    getInfo: () => extSession!.controller.info,
    getVirtualManifest: () => extSession!.controller.virtualManifest,
    getCharacterName: () => extSession?.characterName ?? '',
    mutate: (m: (pose: PoseDomain) => void, record: boolean, label?: string) =>
      mutateExternalPose(m, record, label),
    beginTransaction: (label: string) => beginExternalTransaction(label),
    commitTransaction: () => commitExternalTransaction(),
    undo: () => extUndo(),
    redo: () => extRedo(),
    canUndo: () => (extSession?.undoStack.length ?? 0) > 0,
    canRedo: () => (extSession?.redoStack.length ?? 0) > 0,
    captureThumbnail: () => captureExtThumbnail(),
    saveCustomPose: (pose: JPoseDocument) => storage.saveCustomPose(pose),
    listCustomPoses: () => storage.listCustomPoses(),
    deleteCustomPose: (poseId: string) => storage.deleteCustomPose(poseId),
    showBanner: (msg: string, isErr: boolean) => showBanner(msg, isErr),
  };

  function downloadBytes(data: Uint8Array | ArrayBuffer, fileName: string, mime: string): void {
    const blob = new Blob([data as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /** Build the persistable character document for the current session (shared by save + .jcharacter export). */
  async function buildExternalCharacterDoc(s: ExternalSession): Promise<JModelDocument> {
    const info = s.controller.info;
    const existing = (await storage.listCharacters()).find((c) => c.characterId === s.characterId);
    return {
      formatVersion: 1,
      characterId: s.characterId,
      characterName: s.characterName,
      templateId: 'external-model',
      templateVersion: '1.0.0',
      rigId: 'jg-human-rig',
      rigVersion: '2.0.0',
      locked: false,
      shape: {
        version: 1,
        params: { shoulderWidth: 50, upperArm: 50, eyeSpacing: 50, noseProjection: 50 },
      },
      appearance: createDefaultAppearance('male'),
      assetDependencies: { baseAssetPath: s.assetId, license: 'user-provided' },
      createdAt: existing?.createdAt ?? s.createdAt,
      updatedAt: new Date().toISOString(),
      thumbnailDataUrl: s.thumbnailDataUrl,
      source: {
        kind: 'external',
        assetId: s.assetId,
        fileName: info.fileName,
        format: info.format,
        byteLength: info.byteLength,
        grade: info.grade,
        boneCount: info.boneCount,
        triangleCount: info.triangleCount,
      },
      external: {
        pose: JSON.parse(JSON.stringify(s.pose)) as PoseDomain,
        viewMode: s.viewMode,
        rootTransform: JSON.parse(JSON.stringify(s.rootTransform)) as ExternalRootTransform,
        edit: JSON.parse(JSON.stringify(s.edit)) as ExternalEditState,
      },
    };
  }

  async function exportExternalJCharacter(): Promise<void> {
    if (!extSession) return;
    const s = extSession;
    const asset = await storage.loadModelAsset(s.assetId);
    if (!asset) {
      showBanner('找不到原始模型二進位，無法匯出 .jcharacter。', true);
      return;
    }
    const doc = await buildExternalCharacterDoc(s);
    const pkg = await buildJCharacterPackage(asset.data, asset.format, asset.fileName, doc);
    downloadBytes(pkg, `${s.characterName}.jcharacter`, 'application/octet-stream');
    showBanner(`已匯出「${s.characterName}.jcharacter」（含原始模型與全部編輯狀態，重新匯入可繼續編輯）。`, false);
  }

  async function importJCharacterBuffer(
    buffer: ArrayBuffer
  ): Promise<{ ok: boolean; error?: string }> {
    extImportInFlight = true;
    showImportProgress('正在解析 .jcharacter 封裝…');
    try {
      const parsed = await parseJCharacterPackage(new Uint8Array(buffer));
      const { manifest, character } = parsed;
      const modelBuffer = parsed.modelData.buffer.slice(
        parsed.modelData.byteOffset,
        parsed.modelData.byteOffset + parsed.modelData.byteLength
      ) as ArrayBuffer;
      const controller = await ExternalModelController.loadFromBuffer(modelBuffer, {
        displayName: character.characterName,
        fileName: manifest.originalFileName,
        format: manifest.modelFormat,
        byteLength: modelBuffer.byteLength,
      });
      const stamp = Date.now().toString(36);
      const suffix = Math.random().toString(36).slice(2, 7);
      const assetId = `asset-${stamp}-${suffix}`;
      const characterId = `char-ext-${stamp}-${suffix}`;
      await storage.saveModelAsset({
        assetId,
        fileName: manifest.originalFileName,
        format: manifest.modelFormat,
        byteLength: modelBuffer.byteLength,
        data: modelBuffer,
        createdAt: new Date().toISOString(),
      });
      const ext = character.external;
      const session: ExternalSession = {
        controller,
        characterId,
        assetId,
        characterName: character.characterName,
        createdAt: new Date().toISOString(),
        pose: ext?.pose
          ? (JSON.parse(JSON.stringify(ext.pose)) as PoseDomain)
          : createExternalPoseDomain(),
        viewMode: ext?.viewMode ?? 'original',
        rootTransform: ext?.rootTransform
          ? (JSON.parse(JSON.stringify(ext.rootTransform)) as ExternalRootTransform)
          : { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 },
        edit: ext?.edit
          ? (JSON.parse(JSON.stringify(ext.edit)) as ExternalEditState)
          : createEmptyExternalEditState(),
        undoStack: [],
        redoStack: [],
      };
      enterExternalMode(session, true);
      showBanner(
        `已匯入 .jcharacter「${character.characterName}」，編輯狀態（比例／局部塑形／材質／校準）已還原。`,
        false
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showBanner(`.jcharacter 匯入失敗：${msg}`, true);
      return { ok: false, error: msg };
    } finally {
      extImportInFlight = false;
      hideImportProgress();
    }
  }

  const externalEditHost: ExternalEditHost = {
    getInfo: () => extSession!.controller.info,
    getEditState: () => extSession!.edit,
    mutateEdit: (m, record, label) => mutateExternalEdit(m, record, label),
    beginTransaction: (label) => beginExternalTransaction(label),
    commitTransaction: () => commitExternalTransaction(),
    getMaterialSlots: () => extSession!.controller.materialSlots,
    getRegions: () => extSession!.controller.analyzeRegions(),
    resetEdits: () => {
      if (!extSession) return;
      pushExtUndo();
      extSession.edit = createEmptyExternalEditState();
      extSession.controller.setEditState(extSession.edit);
      extEditPanel?.render();
      viewport.requestFrames(8);
      scheduleExternalSave();
    },
    exportRegionsJson: () => {
      if (!extSession) return;
      const payload = {
        format: 'jgenesis-regions',
        version: 1,
        characterName: extSession.characterName,
        exportedAt: new Date().toISOString(),
        calibration: extSession.edit.calibration,
        regions: extSession.controller.analyzeRegions(),
      };
      downloadBytes(
        new TextEncoder().encode(JSON.stringify(payload, null, 2)),
        `${extSession.characterName}-regions.json`,
        'application/json'
      );
    },
    exportBakedGlb: () => {
      if (!extSession) return;
      const s = extSession;
      void (async () => {
        try {
          const bytes = await s.controller.exportBakedGlb();
          downloadBytes(bytes, `${s.characterName}-baked.glb`, 'model/gltf-binary');
          showBanner('已匯出烘焙 GLB（目前姿勢／比例／局部塑形／材質已烘焙，開啟即為目前造型）。', false);
        } catch (err) {
          showBanner(`烘焙 GLB 匯出失敗：${err instanceof Error ? err.message : String(err)}`, true);
        }
      })();
    },
    exportJCharacter: () => void exportExternalJCharacter(),
    showBanner: (msg, isErr) => showBanner(msg, isErr),
  };

  async function importExternalBuffer(
    buffer: ArrayBuffer,
    fileName: string,
    resourceUrls?: Map<string, string>
  ): Promise<{ ok: boolean; error?: string; grade?: string }> {
    const isGltf = /\.gltf$/i.test(fileName);
    extImportInFlight = true;
    showImportProgress(`正在解析 ${fileName}…`);
    try {
      const controller = await ExternalModelController.loadFromBuffer(
        buffer,
        {
          displayName: fileName.replace(/\.(glb|gltf)$/i, ''),
          fileName,
          format: isGltf ? 'GLTF' : 'GLB',
          byteLength: buffer.byteLength,
        },
        resourceUrls
      );
      const info = controller.info;
      const stamp = Date.now().toString(36);
      const suffix = Math.random().toString(36).slice(2, 7);
      const assetId = `asset-${stamp}-${suffix}`;
      const characterId = `char-ext-${stamp}-${suffix}`;
      await storage.saveModelAsset({
        assetId,
        fileName,
        format: info.format,
        byteLength: buffer.byteLength,
        data: buffer,
        createdAt: new Date().toISOString(),
      });
      const session: ExternalSession = {
        controller,
        characterId,
        assetId,
        characterName: info.displayName,
        createdAt: new Date().toISOString(),
        pose: createExternalPoseDomain(),
        viewMode: 'original',
        rootTransform: { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 },
        edit: createEmptyExternalEditState(),
        undoStack: [],
        redoStack: [],
      };
      enterExternalMode(session, true);
      showBanner(
        `已匯入「${info.displayName}」：${info.triangleCount.toLocaleString('en-US')} 三角面、${info.boneCount} 根骨骼、相容等級 ${info.grade}。全程本機處理，未上傳任何資料。`,
        false
      );
      return { ok: true, grade: info.grade };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showBanner(`模型匯入失敗：${msg}（原有角色與未儲存資料未受影響）`, true);
      return { ok: false, error: msg };
    } finally {
      extImportInFlight = false;
      hideImportProgress();
    }
  }

  async function importExternalFiles(files: File[]): Promise<void> {
    const packageFile = files.find((f) => /\.jcharacter$/i.test(f.name));
    if (packageFile) {
      try {
        const buffer = await packageFile.arrayBuffer();
        await importJCharacterBuffer(buffer);
      } catch (err) {
        showBanner(`.jcharacter 匯入失敗：${err instanceof Error ? err.message : String(err)}`, true);
        hideImportProgress();
      }
      return;
    }
    const mainFile =
      files.find((f) => /\.glb$/i.test(f.name)) ?? files.find((f) => /\.gltf$/i.test(f.name));
    if (!mainFile) {
      showBanner('請選擇 .glb、.gltf 或 .jcharacter 檔案。', true);
      return;
    }
    showImportProgress(`正在讀取 ${mainFile.name}…`);
    try {
      const buffer = await mainFile.arrayBuffer();
      const resourceUrls = new Map<string, string>();
      if (/\.gltf$/i.test(mainFile.name)) {
        type GltfJsonShape = { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
        let json: GltfJsonShape | null = null;
        try {
          json = JSON.parse(new TextDecoder().decode(buffer)) as GltfJsonShape;
        } catch {
          // GLTFLoader will surface the real parse error downstream.
        }
        if (json) {
          const refs = new Set<string>();
          for (const b of json.buffers ?? []) if (b.uri && !b.uri.startsWith('data:')) refs.add(b.uri);
          for (const im of json.images ?? []) if (im.uri && !im.uri.startsWith('data:')) refs.add(im.uri);
          if (refs.size > 0) {
            const byName = new Map(files.map((f) => [f.name, f]));
            const missing: string[] = [];
            for (const ref of refs) {
              const base = decodeURIComponent(ref.split(/[\\/]/).pop() ?? ref);
              const f = byName.get(base);
              if (f) resourceUrls.set(base, URL.createObjectURL(f));
              else missing.push(ref);
            }
            if (missing.length > 0) {
              throw new Error(
                `此 .gltf 需要外部資源檔（${missing.join('、')}）。請將這些檔案與 .gltf 一起選取或拖入；資料夾整包匯入將於二期支援。`
              );
            }
          }
        }
      }
      await importExternalBuffer(buffer, mainFile.name, resourceUrls);
      for (const u of resourceUrls.values()) URL.revokeObjectURL(u);
    } catch (err) {
      showBanner(`模型匯入失敗：${err instanceof Error ? err.message : String(err)}`, true);
      hideImportProgress();
    }
  }

  async function restoreExternalSession(record: {
    assetId: string;
    characterId: string;
    characterName: string;
    data: ExternalCharacterData;
  }): Promise<void> {
    const asset = await storage.loadModelAsset(record.assetId);
    if (!asset) {
      await storage.clearExternalSession();
      return;
    }
    const controller = await ExternalModelController.loadFromBuffer(asset.data, {
      displayName: record.characterName,
      fileName: asset.fileName,
      format: asset.format,
      byteLength: asset.byteLength,
    });
    const session: ExternalSession = {
      controller,
      characterId: record.characterId,
      assetId: record.assetId,
      characterName: record.characterName,
      createdAt: new Date().toISOString(),
      pose: record.data?.pose
        ? (JSON.parse(JSON.stringify(record.data.pose)) as PoseDomain)
        : createExternalPoseDomain(),
      viewMode: record.data?.viewMode ?? 'original',
      rootTransform: record.data?.rootTransform
        ? (JSON.parse(JSON.stringify(record.data.rootTransform)) as ExternalRootTransform)
        : { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 },
      edit: record.data?.edit
        ? (JSON.parse(JSON.stringify(record.data.edit)) as ExternalEditState)
        : createEmptyExternalEditState(),
      undoStack: [],
      redoStack: [],
    };
    enterExternalMode(session, false);
    showBanner(`已還原上次的外部模型「${record.characterName}」與其姿勢。`, false);
  }

  menuImportModelBtn.addEventListener('click', () => importModelInput.click());
  importModelInput.addEventListener('change', () => {
    const files = importModelInput.files ? [...importModelInput.files] : [];
    importModelInput.value = '';
    if (files.length > 0) void importExternalFiles(files);
  });
  canvasHost.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    importProgressEl.classList.remove('hidden');
    importProgressEl.classList.add('drag-over');
    importProgressTextEl.textContent = '放開以匯入模型（GLB / glTF）';
  });
  canvasHost.addEventListener('dragleave', () => {
    if (!extImportInFlight) hideImportProgress();
  });
  canvasHost.addEventListener('drop', (ev) => {
    ev.preventDefault();
    hideImportProgress();
    const files = ev.dataTransfer ? [...ev.dataTransfer.files] : [];
    if (files.length > 0) void importExternalFiles(files);
  });
  window.addEventListener('dragover', (ev) => ev.preventDefault());
  window.addEventListener('drop', (ev) => ev.preventDefault());

  applyUiPreferences();

  // Check IndexedDB autosave draft and offer non-destructive recovery (or auto-restore unfinished work)
  const draft = await storage.readAutosave();
  if (draft?.document) {
    const validEntry = findTemplateByIdAndVersion(
      draft.document.templateId,
      draft.document.templateVersion
    );
    if (validEntry) {
      await activateTemplate(validEntry, draft.document, false, true);
      showBanner(
        `已從本機自動暫存復原未完成作品「${draft.document.projectName}」（${formatShortTime(draft.savedAt)}）。`,
        false,
        [
          {
            label: '捨棄暫存並重置',
            onClick: async () => {
              await storage.clearAutosave();
              const fresh = createStudioProject(
                DEFAULT_TEMPLATE.templateId,
                DEFAULT_TEMPLATE.templateVersion,
                '成年男性示範專案'
              );
              await activateTemplate(DEFAULT_TEMPLATE, fresh, false, true);
              hideBanner();
            },
          },
        ]
      );
    }
  }

  // Restore the last external-model session (subject + pose + view settings)
  // when one was active at last unload. The native autosave draft is untouched.
  const extStored = await storage.readExternalSession();
  if (extStored) {
    try {
      await restoreExternalSession(extStored);
    } catch {
      await storage.clearExternalSession();
    }
  }

  const loadTimeMs = Math.round(performance.now() - startTime);

  window.__JGENESIS__ = {
    ready: true,
    loadTimeMs,
    getProject: () => toLegacyV1(studioDoc),
    getStudioDocument: () => cloneStudioProject(studioDoc),
    getMeasurements: () => {
      flushApply();
      return { ...latestMeasurements };
    },
    getBindings: () => ({ ...activeRig.bindings }),
    getManifest: () => activeRig.manifest,
    getRenderOptions: () => activeRig.getRenderOptions(),
    getSelectedPart: () => selectedPart,
    getHistoryStats: () => history.getStats(),
    setControl: (k, v, recordHistory = true) => updateControlValue(k, v, recordHistory),
    resetControl,
    resetCategory,
    resetAll,
    undo: performUndo,
    redo: performRedo,
    selectPart,
    pickAtNdc: (x, y, isDouble = false) => handleViewportPick(x, y, isDouble),
    setStyle,
    setOutline,
    setInteriorLines,
    setWireframe,
    setProjection: (mode) => {
      viewport.setProjectionMode(mode);
      studioDoc.camera.projection = mode;
      updateControlVisibilityAndValues();
    },
    setQuality: (preset) => {
      studioDoc.rendering.qualityPreset = preset;
      applyAndSync(true, true);
    },
    setFontScale: (scale) => {
      prefs.fontScale = scale;
      applyUiPreferences();
    },
    setPanelCollapsed: (side, collapsed) => {
      if (side === 'left') viewState.isLeftPanelOpen = !collapsed;
      else viewState.isRightPanelOpen = !collapsed;
      applyUiPreferences();
    },
    setMobileSnap: (snap) => {
      prefs.mobileSnap = snap;
      viewState.isRightPanelOpen = snap !== 'min';
      applyUiPreferences();
    },
    setFullscreenMode,
    setPresentationMode,
    getWorkspaceState: () => ({ ...viewState }),
    getBuildInfo: () => ({ ...BUILD_INFO }),
    setTechHudVisible: (visible) => {
      prefs.showTechHud = visible;
      applyUiPreferences();
    },
    openModal,
    setCameraPreset: (preset, animate = false) => {
      flushApply();
      viewport.setCameraPreset(preset, animate);
    },
    getCameraState: () => viewport.getCameraState(),
    switchTemplate: async (templateId) => {
      const entry = findTemplateById(templateId);
      if (!entry) return false;
      return activateTemplate(entry, undefined, false, true);
    },
    orbitBy: (rad) => viewport.orbitBy(rad),
    setBenchmarkMode: (enabled) => viewport.setContinuousBenchmarkMode(enabled),
    saveToIndexedDb: async (name) => {
      if (name) {
        (document.getElementById('input-project-name') as HTMLInputElement).value = name;
        studioDoc.projectName = name;
      }
      await saveCurrentProject(false);
    },
    listIndexedDbProjects: () => storage.listProjects(),
    importJsonText,
    exportJsonText: () => serializeProjectJson(studioDoc),
    getFps: () => viewport.getLastFps(),
    getLastBanner: () => ({ ...lastBanner }),
    setWorkMode,
    getWorkMode: () => workMode,
    selectBone: (boneName) => poseEditor.selectBone(boneName),
    setBoneRotation: (boneName, deg, recordHistory = true) => {
      poseEditor.setBoneEuler(boneName, deg, recordHistory);
      if (recordHistory) applyAndSync(true, true, true);
    },
    setRootTransform: (pos, rotDeg) => {
      mutatePoseDomain(
        (p) => {
          if (pos) p.rootPosition = [...pos];
          if (rotDeg) p.rootRotation = clampJointEulerDeg('Root', rotDeg, p.mode);
        },
        true,
        '調整根節點變換'
      );
      applyAndSync(true, true, true);
    },
    setPelvisOffset: (offset) => {
      mutatePoseDomain((p) => {
        p.pelvisOffset = [...offset];
      }, true, '調整骨盆位移');
      applyAndSync(true, true, true);
    },
    setPoseLimitMode: (mode) => {
      mutatePoseDomain((p) => {
        p.mode = mode;
      }, true, `切換關節限制：${mode}`);
      applyAndSync(true, true, true);
      if (workMode === 'pose') poseEditor.render();
    },
    setJointLock: (boneName, locked) => {
      mutatePoseDomain((p) => {
        if (!p.jointLocks) p.jointLocks = {};
        p.jointLocks[boneName] = locked;
      }, true, `${locked ? '鎖定' : '解鎖'}關節：${boneName}`);
      if (workMode === 'pose') poseEditor.render();
    },
    setSymmetry: (enabled) => {
      mutatePoseDomain((p) => {
        p.symmetryEnabled = enabled;
      }, false);
      if (workMode === 'pose') poseEditor.render();
    },
    mirrorPose: () => {
      poseEditor.mirrorPose();
      applyAndSync(true, true, true);
    },
    setIkChain: (chainId, opts) => {
      mutatePoseDomain((p) => {
        if (!p.ikChains) p.ikChains = getDefaultIkChains();
        const cur = p.ikChains[chainId] ?? getDefaultIkChains()[chainId];
        if (typeof opts.enabled === 'boolean') cur.enabled = opts.enabled;
        if (opts.target) cur.target = [...opts.target];
        if (opts.poleOffset) cur.poleOffset = [...opts.poleOffset];
        if (typeof opts.pinned === 'boolean') cur.pinned = opts.pinned;
        p.ikChains[chainId] = cur;
      }, true, `更新 IK：${chainId}`);
      applyAndSync(true, true, true);
      if (workMode === 'pose') poseEditor.render();
    },
    setSkeletonVisible: (visible, xray = true, showGizmo = true) => {
      skeletonOverlayUserToggle = visible;
      poseEditor.setVisualOptions({ showSkeleton: visible, xray, showGizmo });
      skeletonVis.setVisible(visible);
      skeletonVis.setXray(xray);
      skeletonVis.setGizmoMode(workMode === 'pose' && showGizmo, poseEditor.getVisualOptions().gizmoSpace);
      skeletonVis.sync(studioDoc.pose, viewport.camera);
      viewport.renderOnce();
    },
    applyBuiltinPose: (presetId) => {
      const ok = poseEditor.applyBuiltinPose(presetId);
      applyAndSync(true, true, true);
      return ok;
    },
    applyHandPreset: (side, presetId) => {
      const ok = poseEditor.applyHandPreset(side, presetId);
      applyAndSync(true, true, true);
      return ok;
    },
    resetFullPose: () => {
      poseEditor.resetFullPose();
      applyAndSync(true, true, true);
    },
    saveCustomPose: (name) => poseEditor.saveCurrentAsCustomPose(name),
    listCustomPoses: () => storage.listCustomPoses(),
    exportJPoseText: (name) => poseEditor.exportCurrentJPoseText(name),
    importJPoseText: (raw) => {
      const r = poseEditor.importJPoseText(raw);
      applyAndSync(true, true, true);
      return r;
    },
    getBoneWorldPosition: (boneName) => {
      const v = activeRig.getBoneWorldPosition(boneName);
      return v ? [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)] : null;
    },
    setHandGrip: (side, gripPercent, spreadPercent = 0, thumbPercent) => {
      const map = buildCollisionSafeHandPose(side, gripPercent, spreadPercent, thumbPercent, activeRig.manifest);
      mutatePoseDomain(
        (p) => {
          if (!p.boneRotations) p.boneRotations = {};
          for (const [b, deg] of Object.entries(map)) {
            p.boneRotations[b] = clampJointEulerDeg(b, deg, p.mode);
          }
          if (side === 'r') p.joints.rightIndexPipDeg = 0;
        },
        true,
        `連續握拳 ${side.toUpperCase()} ${gripPercent}%`
      );
      applyAndSync(true, true, true);
    },
    getHandCollisionMetrics: (side) => {
      flushApply();
      return activeRig.getHandCollisionMetrics(side);
    },
    getFootSoleMinY: (side) => {
      flushApply();
      return activeRig.getFootSoleMinY(side);
    },
    // Phase 3 Parametric Sculpting, Appearance, Presets & .jmodel Verification API
    setSculptParam: (key, value, recordHistory = true) => {
      sculptEditor.setSculptParam(key, value, recordHistory);
      applyAndSync(true, true, true);
    },
    getSculptValue: (key) => sculptEditor.getValue(key),
    getActiveSculptParamCount: () => sculptEditor.getActiveParamCount(),
    setSculptLock: (key, locked) => {
      const cur = sculptEditor.isLocked(key);
      if (cur !== locked) sculptEditor.toggleLock(key);
      applyAndSync(false, true, true);
    },
    setAppearance: (patch) => {
      sculptEditor.setAppearance(patch, true);
      applyAndSync(true, true, true);
    },
    getClothingHexColors: () => activeRig.getClothingHexColors(),
    applyRenClumpPrototypeHair: () => activeRig.applyRenClumpPrototypeHair(),
    getMuscleGrooveStrengths: () => activeRig.getMuscleGrooveStrengths(),
    applyBodyPreset: (presetId) => {
        const ok = sculptEditor.applyBodyPreset(presetId);
      applyAndSync(true, true, true);
      return ok;
    },
    applyFacePreset: (presetId) => {
      const ok = sculptEditor.applyFacePreset(presetId);
      applyAndSync(true, true, true);
      return ok;
    },
    setLightingPreset: (presetId) => {
      studioDoc.rendering.lightingPreset = presetId;
      applyAndSync(true, true, true);
    },
    setBackgroundMode: (mode) => {
      studioDoc.rendering.backgroundMode = mode;
      applyAndSync(false, true, true);
    },
    setCelSteps: (steps) => {
      studioDoc.rendering.celSteps = steps;
      applyAndSync(false, true, true);
    },
    setFaceShadowSoftness: (val) => {
      studioDoc.rendering.faceShadowSoftness = Math.max(0, Math.min(100, val));
      applyAndSync(false, true, true);
    },
    applyRandomize: (scope, seed) => {
        const s = sculptEditor.applyRandomize(scope, seed);
      applyAndSync(true, true, true);
      return s;
    },
    toggleBeforeAfterCompare: () => {
      const st = sculptEditor.toggleBeforeAfterCompare();
      applyAndSync(true, true, true);
      return st;
    },
    setHumanSubTab: (tab) => {
      if (workMode !== 'human') setWorkMode('human');
      sculptEditor.setSubTab(tab);
      controlsContainer.classList.toggle('hidden', tab !== 'sculpt');
      updateControlVisibilityAndValues();
    },
    setExpressionState: (state, recordHistory = false) => {
      sculptEditor.setExpressionState(state, recordHistory);
      applyAndSync(true, true, true);
    },
    getExpressionState: () => sculptEditor.getExpressionState(),
    saveCharacter: (name, locked = false) => sculptEditor.saveCurrentAsCharacter(name, locked),
    listCharacters: () => storage.listCharacters(),
    exportJModelText: (name) => sculptEditor.exportCurrentJModelText(name),
    importJModelText: async (raw) => {
      const res = await sculptEditor.importJModelText(raw);
      applyAndSync(true, true, true);
      return res;
    },
    // External Model Import & Shared Skeleton System (Phase 1)
    importExternalModelFromUrl: async (url, fileName) => {
      const res = await fetch(url);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const buf = await res.arrayBuffer();
      return importExternalBuffer(buf, fileName);
    },
    getExternalInfo: () => extSession?.controller.info ?? null,
    isExternalActive: () => Boolean(extSession),
    setExternalViewMode: (mode) => setExternalViewMode(mode),
    applyExternalPosePreset: (presetId) => (extPosePanel ? extPosePanel.applyBuiltinPoseById(presetId) : false),
    applyExternalHandPreset: (side, presetId) =>
      extPosePanel ? extPosePanel.applyHandPresetById(side, presetId) : false,
    setExternalBoneRotation: (boneName, deg) => {
      if (!extSession) return;
      mutateExternalPose(
        (pose) => {
          const clamped = clampJointEulerDeg(boneName, deg, pose.mode);
          if (boneName === 'Root') {
            pose.rootRotation = clamped;
          } else {
            if (!pose.boneRotations) pose.boneRotations = {};
            pose.boneRotations[boneName] = clamped;
          }
        },
        true,
        `QA 旋轉關節 ${boneName}`
      );
      extPosePanel?.render();
    },
    getExternalBoneWorldPosition: (boneName) => {
      if (!extSession) return null;
      const v = extSession.controller.getBoneWorldPosition(boneName);
      return v ? [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)] : null;
    },
    getExternalPose: () => (extSession ? (JSON.parse(JSON.stringify(extSession.pose)) as PoseDomain) : null),
    exitExternalMode: () => exitExternalMode(),
    listExternalCharacters: async () =>
      (await storage.listCharacters()).filter((c) => c.source?.kind === 'external'),
    loadExternalCharacter: (characterId) => loadExternalCharacterById(characterId),
    getExternalEditState: () =>
      extSession ? (JSON.parse(JSON.stringify(extSession.edit)) as ExternalEditState) : null,
    getExternalMeasurements: () => (extSession ? extSession.controller.measure() : null),
    setExternalProportion: (key, factor) => {
      mutateExternalEdit((edit) => {
        edit.proportions.values[key] = factor;
      }, true, `QA 比例 ${key}`);
      extEditPanel?.render();
    },
    setExternalLocalSculpt: (key, value) => {
      mutateExternalEdit((edit) => {
        if (value === 0) delete edit.localSculpt[key];
        else edit.localSculpt[key] = value;
      }, true, `QA 局部塑形 ${key}`);
      extEditPanel?.render();
    },
    setExternalMaterialOverride: (slotKey, override) => {
      mutateExternalEdit((edit) => {
        if (override) edit.materials[slotKey] = override;
        else delete edit.materials[slotKey];
      }, true, 'QA 材質覆寫');
      extEditPanel?.render();
    },
    measureExternalSculpt: (key, value) =>
      extSession ? extSession.controller.measureSculptDisplacement(key, value) : 0,
    resetExternalEdits: () => externalEditHost.resetEdits(),
    getExternalRegions: () => (extSession ? extSession.controller.analyzeRegions() : null),
    exportExternalJCharacterBase64: async () => {
      if (!extSession) return null;
      const asset = await storage.loadModelAsset(extSession.assetId);
      if (!asset) return null;
      const doc = await buildExternalCharacterDoc(extSession);
      const pkg = await buildJCharacterPackage(asset.data, asset.format, asset.fileName, doc);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < pkg.length; i += chunk) {
        binary += String.fromCharCode(...pkg.subarray(i, i + chunk));
      }
      return btoa(binary);
    },
    importExternalJCharacterBase64: async (base64) => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return importJCharacterBuffer(bytes.buffer as ArrayBuffer);
    },
  };
}

bootstrap();
