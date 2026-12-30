import './styles.css';
import * as THREE from 'three';
import { HumanPrototypeController } from './humanRig';
import { ViewportScene } from './viewer';
import { SkeletonVisualizer } from './skeletonVisualizer';
import { PoseEditorController } from './poseEditorUi';
import { SculptEditorController, type HumanSubTab } from './sculptUi';
import type { RandomizeScope } from './sculptSchema';
import { createDefaultAdultAnatomy } from './sculptSchema';
import { ADULT_ANATOMY_PARAM_KEYS, ADULT_ANATOMY_PARAM_LABELS, isAdultTemplate } from './adultAnatomy';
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
  AdultAnatomyDomain,
  AnatomicalPartId,
  AppBuildInfo,
  AppearanceSettings,
  BackgroundMode,
  CameraPreset,
  CelStepMode,
  ControlKey,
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
      setAnatomyReview: (on: boolean) => void;
      getAnatomyReviewOn: () => boolean;
      applyRenClumpPrototypeHair: () => { clumps: number; vertices: number; triangles: number } | null;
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
      saveCharacter: (name: string, locked?: boolean) => Promise<JModelDocument>;
      listCharacters: () => Promise<JModelDocument[]>;
      exportJModelText: (name?: string) => string;
      importJModelText: (raw: string) => Promise<{ ok: boolean; error?: string }>;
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

  // On initial compact viewports, start with drawer closed so 3D viewport is unobstructed
  if (isPortraitCompactViewport() || isLandscapeMobileViewport()) {
    prefs.leftCollapsed = true;
  }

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
    forceAnatomyCovered();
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
    const entry = history.undo();
    if (!entry) return false;
    void applyHistorySnapshot(entry.snapshot);
    return true;
  }

  function performRedo(): boolean {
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

  // ---- Adult Anatomy Module (ADULT_ANATOMY.md): session review state +
  // coverage guards. The review flag is NEVER persisted; preset switches,
  // random generation, template switches and thumbnail captures all force
  // the covered state first (spec §1.4 / §7.3). ----
  let anatomyReviewOn = false;
  const aaRefreshers: Array<() => void> = [];

  function forceAnatomyCovered(): void {
    if (!anatomyReviewOn) return;
    anatomyReviewOn = false;
    activeRig?.setAnatomyReviewOn(false);
    applyAndSync(false);
    refreshAdultAnatomyPanel();
  }

  function setAnatomyReview(on: boolean): void {
    anatomyReviewOn = on;
    activeRig?.setAnatomyReviewOn(on);
    applyAndSync(false);
    refreshAdultAnatomyPanel();
  }

  function mutateAdultAnatomy(fn: (d: AdultAnatomyDomain) => void): void {
    if (!studioDoc.adultAnatomy) studioDoc.adultAnatomy = createDefaultAdultAnatomy();
    fn(studioDoc.adultAnatomy);
    activeRig?.setAnatomyReviewOn(anatomyReviewOn);
    applyAndSync(false);
    scheduleAutosave();
    refreshAdultAnatomyPanel();
  }

  function refreshAdultAnatomyPanel(): void {
    const panel = document.getElementById('panel-adult-anatomy');
    if (!panel) return;
    const d = studioDoc.adultAnatomy ?? createDefaultAdultAnatomy();
    const adult = isAdultTemplate(studioDoc.templateId);
    (document.getElementById('aa-enabled') as HTMLInputElement).checked = d.enabled && adult;
    (document.getElementById('aa-enabled') as HTMLInputElement).disabled = !adult;
    (document.getElementById('aa-variant') as HTMLSelectElement).value = adult ? d.variant : 'none';
    (document.getElementById('aa-variant') as HTMLSelectElement).disabled = !adult;
    (document.getElementById('aa-inherit-skin') as HTMLInputElement).checked = d.material.inheritBodySkin;
    (document.getElementById('aa-hair-enabled') as HTMLInputElement).checked = d.pelvicHair.enabled;
    const reviewBtn = document.getElementById('aa-review-toggle') as HTMLButtonElement;
    reviewBtn.textContent = `解剖檢視：${anatomyReviewOn ? '開' : '關'}`;
    reviewBtn.setAttribute('aria-pressed', String(anatomyReviewOn));
    reviewBtn.disabled = !adult || !d.enabled || d.variant === 'none';
    document.getElementById('aa-cover-state')!.textContent = anatomyReviewOn
      ? '目前狀態：檢視中（未覆蓋）'
      : '目前狀態：覆蓋中';
    document.getElementById('aa-guard-note')!.classList.toggle('hidden', adult);
    for (const fn of aaRefreshers) fn();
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
  btToon.addEventListener('click', () => setStyle('toon3'));
  btClay.addEventListener('click', () => setStyle('clay'));
  btWireframe.addEventListener('click', () => setWireframe(!studioDoc.rendering.wireframe));
  btOutline.addEventListener('click', () => setOutline(!studioDoc.rendering.outlineEnabled));
  sliderOutlineWidth.addEventListener('input', () => {
    setOutline(studioDoc.rendering.outlineEnabled, Number(sliderOutlineWidth.value));
  });
  btInterior.addEventListener('click', () => setInteriorLines(!(studioDoc.rendering.interiorLines ?? true)));
  sliderCreaseThreshold.addEventListener('input', () => {
    setInteriorLines(studioDoc.rendering.interiorLines ?? true, Number(sliderCreaseThreshold.value));
  });

  // ---- Adult Anatomy Module panel (built once; values refreshed on open) ----
  function buildAaSlider(
    container: HTMLElement,
    label: string,
    get: () => number,
    set: (v: number) => void
  ): void {
    const row = document.createElement('div');
    row.className = 'aa-slider-row';
    const lab = document.createElement('label');
    lab.textContent = label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    const val = document.createElement('span');
    val.className = 'mini-val';
    input.addEventListener('input', () => {
      set(Number(input.value));
      val.textContent = input.value;
    });
    row.append(lab, input, val);
    container.appendChild(row);
    aaRefreshers.push(() => {
      input.value = String(get());
      val.textContent = String(get());
    });
  }
  const aaParamsEl = document.getElementById('aa-params')!;
  for (const key of ADULT_ANATOMY_PARAM_KEYS) {
    buildAaSlider(aaParamsEl, ADULT_ANATOMY_PARAM_LABELS[key], () => studioDoc.adultAnatomy?.params[key] ?? (key === 'garmentCompression' ? 65 : 50), (v) =>
      mutateAdultAnatomy((d) => { d.params[key] = v; })
    );
  }
  const aaMatEl = document.getElementById('aa-material-params')!;
  buildAaSlider(aaMatEl, '粗糙度', () => studioDoc.adultAnatomy?.material.roughness ?? 64, (v) =>
    mutateAdultAnatomy((d) => { d.material.roughness = v; })
  );
  buildAaSlider(aaMatEl, '光澤度', () => studioDoc.adultAnatomy?.material.gloss ?? 22, (v) =>
    mutateAdultAnatomy((d) => { d.material.gloss = v; })
  );
  const aaHairEl = document.getElementById('aa-hair-params')!;
  buildAaSlider(aaHairEl, '體毛密度', () => studioDoc.adultAnatomy?.pelvicHair.density ?? 50, (v) =>
    mutateAdultAnatomy((d) => { d.pelvicHair.density = v; })
  );
  buildAaSlider(aaHairEl, '分布範圍', () => studioDoc.adultAnatomy?.pelvicHair.coverage ?? 50, (v) =>
    mutateAdultAnatomy((d) => { d.pelvicHair.coverage = v; })
  );
  // The anatomy module lives in a docked panel / bottom drawer, NOT a modal:
  // opening or closing the panel never touches the review state — review is
  // session state that only forceAnatomyCovered() (template / preset /
  // randomize / thumbnail) or the explicit cover button ends.
  function setAaPanelOpen(open: boolean): void {
    const panel = document.getElementById('panel-adult-anatomy');
    if (!panel) return;
    if (open) openModal(null); // keep modals mutually exclusive with the panel
    panel.classList.toggle('hidden', !open);
    if (open) refreshAdultAnatomyPanel();
  }
  document.getElementById('btn-open-adult-anatomy')!.addEventListener('click', () => setAaPanelOpen(true));
  document.getElementById('aa-close')!.addEventListener('click', () => setAaPanelOpen(false));
  document.querySelectorAll<HTMLButtonElement>('[data-aa-snap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const panel = document.getElementById('panel-adult-anatomy');
      if (!panel) return;
      const snap = btn.dataset.aaSnap ?? 'mid';
      panel.classList.remove('snap-min', 'snap-mid', 'snap-full');
      panel.classList.add(`snap-${snap}`);
      document.querySelectorAll<HTMLButtonElement>('[data-aa-snap]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
    });
  });
  document.getElementById('aa-force-cover')!.addEventListener('click', () => {
    setAnatomyReview(false);
    if (studioDoc.material.appearance?.garmentMode === 'none') {
      sculptEditor.setAppearance({ garmentMode: 'athleticTee' }, true);
      applyAndSync(true, true, true);
    }
    showBanner('已強制恢復基礎衣物覆蓋（解剖檢視關閉）。', false);
  });
  document.getElementById('aa-enabled')!.addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    if (!on) setAnatomyReview(false);
    mutateAdultAnatomy((d) => { d.enabled = on; });
  });
  document.getElementById('aa-variant')!.addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value as AdultAnatomyDomain['variant'];
    if (v === 'none') setAnatomyReview(false);
    mutateAdultAnatomy((d) => { d.variant = v; });
  });
  document.getElementById('aa-review-toggle')!.addEventListener('click', () => setAnatomyReview(!anatomyReviewOn));
  document.getElementById('aa-inherit-skin')!.addEventListener('change', (e) => {
    mutateAdultAnatomy((d) => { d.material.inheritBodySkin = (e.target as HTMLInputElement).checked; });
  });
  document.getElementById('aa-hair-enabled')!.addEventListener('change', (e) => {
    mutateAdultAnatomy((d) => { d.pelvicHair.enabled = (e.target as HTMLInputElement).checked; });
  });
  btGrid.addEventListener('click', () => {
    studioDoc.rendering.showGrid = !studioDoc.rendering.showGrid;
    applyAndSync(false);
    scheduleAutosave();
  });
  btSkeleton.addEventListener('click', () => {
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
    // The anatomy panel shares the mutually-exclusive surface with the modals.
    document.getElementById('panel-adult-anatomy')?.classList.add('hidden');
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

  btnSave.addEventListener('click', () => void saveCurrentProject(false));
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
      forceAnatomyCovered();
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
        forceAnatomyCovered();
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
    setAnatomyReview,
    getAnatomyReviewOn: () => anatomyReviewOn,
    applyRenClumpPrototypeHair: () => activeRig.applyRenClumpPrototypeHair(),
    applyBodyPreset: (presetId) => {
      forceAnatomyCovered();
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
      forceAnatomyCovered();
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
    saveCharacter: (name, locked = false) => sculptEditor.saveCurrentAsCharacter(name, locked),
    listCharacters: () => storage.listCharacters(),
    exportJModelText: (name) => sculptEditor.exportCurrentJModelText(name),
    importJModelText: async (raw) => {
      const res = await sculptEditor.importJModelText(raw);
      applyAndSync(true, true, true);
      return res;
    },
  };
}

bootstrap();
