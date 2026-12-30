import './styles.css';
import { HumanPrototypeController } from './humanRig';
import { ViewportScene } from './viewer';
import {
  DEFAULT_TEMPLATE,
  findTemplateById,
  findTemplateByIdAndVersion,
  TEMPLATE_REGISTRY,
} from './templates';
import {
  clampControlValue,
  cloneProject,
  createNeutralProject,
  parseAndValidateProjectJson,
  POSE_KEYS,
  serializeProjectJson,
  SHAPE_KEYS,
} from './projectSchema';
import type {
  CameraPreset,
  ControlKey,
  MeasurementsMm,
  PoseKey,
  ProjectData,
  RenderOptions,
  RenderStyle,
  ShapeKey,
  TemplateRegistryEntry,
} from './types';

interface ControlDomRefs {
  row: HTMLElement;
  slider: HTMLInputElement;
  num: HTMLInputElement;
  modifiedTag: HTMLElement;
  resetBtn: HTMLButtonElement;
  neutral: number;
}

declare global {
  interface Window {
    __JGENESIS__?: {
      ready: boolean;
      loadTimeMs: number;
      getProject: () => ProjectData;
      getMeasurements: () => MeasurementsMm;
      getBindings: () => HumanPrototypeController['bindings'];
      getManifest: () => HumanPrototypeController['manifest'];
      getRenderOptions: () => RenderOptions;
      setControl: (key: ControlKey, value: number) => void;
      resetControl: (key: ControlKey) => void;
      resetAll: () => void;
      setStyle: (style: RenderStyle) => void;
      setOutline: (enabled: boolean, thickness?: number) => void;
      setCameraPreset: (preset: CameraPreset) => void;
      switchTemplate: (templateId: string) => Promise<boolean>;
      orbitBy: (rad: number) => void;
      importJsonText: (raw: string) => Promise<{ ok: boolean; error?: string; field?: string; switchedTemplate?: boolean }>;
      exportJsonText: () => string;
      getFps: () => number;
      getLastBanner: () => { visible: boolean; text: string; isError: boolean };
    };
  }
}

const EXAMPLE_URL_BY_TEMPLATE: Record<string, string> = {
  'jg-adult-male': './assets/example.json',
  'jg-adult-demo': './assets/example-neutral.json',
};

async function bootstrap(): Promise<void> {
  const startTime = performance.now();

  const canvasHost = document.getElementById('canvas-host')!;
  const templateSelect = document.getElementById('template-select') as HTMLSelectElement;
  const templateMetaEl = document.getElementById('template-meta')!;
  const statusBannerEl = document.getElementById('status-banner')!;
  const statusMsgEl = document.getElementById('status-message')!;
  const hudBindingEl = document.getElementById('hud-binding-status')!;
  const hudFpsEl = document.getElementById('hud-fps')!;
  const bindingReportEl = document.getElementById('binding-report')!;

  const mShoulderEl = document.getElementById('m-shoulder')!;
  const mUpperArmEl = document.getElementById('m-upperarm')!;
  const mEyesEl = document.getElementById('m-eyes')!;
  const mNoseEl = document.getElementById('m-nose')!;

  const chkOutline = document.getElementById('chk-outline') as HTMLInputElement;
  const sliderOutlineWidth = document.getElementById('slider-outline-width') as HTMLInputElement;
  const valOutlineWidth = document.getElementById('val-outline-width')!;

  // Populate template switcher dropdown
  for (const entry of TEMPLATE_REGISTRY) {
    const opt = document.createElement('option');
    opt.value = entry.templateId;
    opt.textContent = entry.label;
    templateSelect.append(opt);
  }
  templateSelect.value = DEFAULT_TEMPLATE.templateId;

  let lastBanner = { visible: false, text: '', isError: false };
  function showBanner(text: string, isError: boolean): void {
    lastBanner = { visible: true, text, isError };
    statusMsgEl.textContent = text;
    statusBannerEl.classList.remove('hidden', 'info');
    if (!isError) statusBannerEl.classList.add('info');
  }
  function hideBanner(): void {
    lastBanner = { visible: false, text: '', isError: false };
    statusBannerEl.classList.add('hidden');
  }
  document.getElementById('btn-dismiss-banner')!.addEventListener('click', hideBanner);

  const viewport = new ViewportScene(canvasHost);
  viewport.setFpsCallback((fps) => {
    hudFpsEl.textContent = `FPS: ${fps}`;
  });

  // Cache loaded controllers by templateId so switching between Male & Phase 0 Neutral is instant & clean
  const rigCache = new Map<string, HumanPrototypeController>();
  let activeRig: HumanPrototypeController;
  let project: ProjectData = createNeutralProject(
    DEFAULT_TEMPLATE.templateId,
    DEFAULT_TEMPLATE.templateVersion
  );
  let latestMeasurements: MeasurementsMm = {
    shoulderWidthMm: 0,
    upperArmWidthMm: 0,
    eyeSpacingMm: 0,
    noseProjectionMm: 0,
  };
  let currentRenderOpts: RenderOptions = {
    outlineEnabled: true,
    outlineThickness: 1.4,
  };

  const controlRefs = new Map<ControlKey, ControlDomRefs>();

  function renderMeasurements(m: MeasurementsMm): void {
    mShoulderEl.textContent = `${m.shoulderWidthMm.toFixed(1)} mm`;
    mUpperArmEl.textContent = `${m.upperArmWidthMm.toFixed(1)} mm`;
    mEyesEl.textContent = `${m.eyeSpacingMm.toFixed(1)} mm`;
    mNoseEl.textContent = `${m.noseProjectionMm.toFixed(1)} mm`;
  }

  function syncUiFromProject(): void {
    for (const key of SHAPE_KEYS) {
      const ref = controlRefs.get(key);
      if (!ref) continue;
      const val = project.shape[key];
      ref.slider.value = String(val);
      ref.num.value = String(val);
      const isMod = Math.abs(val - ref.neutral) > 1e-6;
      ref.row.classList.toggle('modified', isMod);
      ref.modifiedTag.classList.toggle('hidden', !isMod);
      ref.resetBtn.disabled = !isMod;
    }
    for (const key of POSE_KEYS) {
      const ref = controlRefs.get(key);
      if (!ref) continue;
      const val = project.pose[key];
      ref.slider.value = String(val);
      ref.num.value = String(val);
      const isMod = Math.abs(val - ref.neutral) > 1e-6;
      ref.row.classList.toggle('modified', isMod);
      ref.modifiedTag.classList.toggle('hidden', !isMod);
      ref.resetBtn.disabled = !isMod;
    }

    document.querySelectorAll<HTMLButtonElement>('.style-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.style === project.style);
    });

    chkOutline.checked = currentRenderOpts.outlineEnabled;
    sliderOutlineWidth.value = currentRenderOpts.outlineThickness.toFixed(1);
    valOutlineWidth.textContent = currentRenderOpts.outlineThickness.toFixed(1);
    const outlineDisabled = project.style !== 'toon3';
    chkOutline.disabled = outlineDisabled;
    sliderOutlineWidth.disabled = outlineDisabled || !currentRenderOpts.outlineEnabled;
  }

  let pendingApply = false;
  let pendingShadow = false;

  function flushApply(): void {
    if (!pendingApply) return;
    pendingApply = false;
    activeRig.setRenderOptions(currentRenderOpts);
    latestMeasurements = activeRig.applyProject(project);
    if (pendingShadow) {
      viewport.markShadowDirty();
      pendingShadow = false;
    }
    renderMeasurements(latestMeasurements);
    syncUiFromProject();
  }

  function applyAndSync(markShadow = true, immediate = false): void {
    pendingApply = true;
    if (markShadow) pendingShadow = true;
    if (immediate) {
      flushApply();
      viewport.renderOnce();
    }
  }

  viewport.setBeforeRenderCallback(flushApply);

  function updateBindingDisplay(rig: HumanPrototypeController): void {
    const manifest = rig.manifest;
    templateMetaEl.textContent = `${manifest.templateId} v${manifest.templateVersion}`;
    templateSelect.value = manifest.templateId;

    const ratioLine = manifest.headToBodyRatio
      ? `｜身高：${manifest.heightMeters.toFixed(2)} m（${manifest.headToBodyRatio} 頭身）`
      : `｜身高：${manifest.heightMeters.toFixed(3)} m`;
    const hairLine = manifest.hairSlot
      ? `\n頭髮部件：${manifest.hairSlot.styleId}（${manifest.hairSlot.lockCount} 束，可替換）`
      : '';

    if (rig.bindings.ok) {
      hudBindingEl.textContent = `綁定完整（${rig.bindings.meshCount} 網格 / ${rig.bindings.boneCount} 骨 / ${rig.bindings.targetCount} 鍵）`;
      bindingReportEl.innerHTML = `<span class="binding-ok">✔ 全部綁定驗證通過</span>\n來源：MakeHuman/MPFB2 (${manifest.source.license})${ratioLine}\n單位：${manifest.units}｜座標軸：${manifest.axes.up} 上 / ${manifest.axes.front} 前\n網格：${rig.bindings.meshCount} 件｜骨骼：${rig.bindings.boneCount} 根｜形態鍵：${rig.bindings.targetCount} 組${hairLine}`;
    } else {
      const issues = [
        rig.bindings.missingMeshes.length ? `缺網格：${rig.bindings.missingMeshes.join(', ')}` : '',
        rig.bindings.missingTargets.length ? `缺形態鍵：${rig.bindings.missingTargets.join(', ')}` : '',
        rig.bindings.missingBones.length ? `缺骨骼：${rig.bindings.missingBones.join(', ')}` : '',
      ].filter(Boolean);
      const msg = `原型綁定缺失：${issues.join('；')}`;
      hudBindingEl.textContent = '綁定檢查：有缺項';
      bindingReportEl.innerHTML = `<span class="binding-err">⚠ ${msg}</span>`;
      showBanner(msg, true);
    }
  }

  async function activateTemplate(
    entry: TemplateRegistryEntry,
    nextProject?: ProjectData,
    preserveCamera = false
  ): Promise<boolean> {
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
        getRightElbowTarget: () => activeRig.getRightElbowWorldPosition(),
        getShoulderCenterTarget: () => activeRig.getShoulderCenterWorldPosition(),
        getHeightMeters: () => activeRig.manifest.heightMeters,
      });

      project = nextProject
        ? cloneProject(nextProject)
        : createNeutralProject(activeRig.manifest.templateId, activeRig.manifest.templateVersion);

      updateBindingDisplay(activeRig);
      applyAndSync(true, true);
      if (!preserveCamera) {
        selectCameraPreset('front');
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showBanner(`原型載入失敗：${msg}`, true);
      return false;
    }
  }

  // Unified single update function for slider & numeric input
  function updateControl(key: ControlKey, rawValue: number): void {
    const clamped = clampControlValue(key, rawValue, activeRig.manifest);
    if ((SHAPE_KEYS as readonly string[]).includes(key)) {
      project.shape[key as ShapeKey] = clamped;
    } else {
      project.pose[key as PoseKey] = clamped;
    }
    applyAndSync(true);
  }

  function resetControl(key: ControlKey): void {
    const neutral =
      (SHAPE_KEYS as readonly string[]).includes(key)
        ? activeRig.manifest.shapeControls[key as ShapeKey].neutral
        : activeRig.manifest.poseControls[key as PoseKey].neutral;
    updateControl(key, neutral);
  }

  function resetAll(): void {
    project = createNeutralProject(
      activeRig.manifest.templateId,
      activeRig.manifest.templateVersion
    );
    hideBanner();
    applyAndSync(true);
  }

  function setStyle(style: RenderStyle): void {
    project.style = style;
    applyAndSync(false);
  }

  function setOutline(enabled: boolean, thickness?: number): void {
    currentRenderOpts = {
      outlineEnabled: enabled,
      outlineThickness:
        typeof thickness === 'number' && Number.isFinite(thickness)
          ? Math.max(0.5, Math.min(3.0, thickness))
          : currentRenderOpts.outlineThickness,
    };
    activeRig.setRenderOptions(currentRenderOpts);
    syncUiFromProject();
    viewport.renderOnce();
  }

  async function importJsonText(
    raw: string
  ): Promise<{ ok: boolean; error?: string; field?: string; switchedTemplate?: boolean }> {
    const res = parseAndValidateProjectJson(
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

    const loaded = res.data;
    const targetEntry = findTemplateByIdAndVersion(loaded.templateId, loaded.templateVersion);
    if (!targetEntry) {
      const msg = `找不到對應模板 ${loaded.templateId} v${loaded.templateVersion}。已保留原作品。`;
      showBanner(msg, true);
      return { ok: false, error: msg, field: 'templateId' };
    }

    const switched = targetEntry.templateId !== activeRig.manifest.templateId;
    if (switched) {
      const ok = await activateTemplate(targetEntry, loaded, true);
      if (!ok) return { ok: false, error: '切換相容模板失敗。' };
      showBanner(
        `已自動切換至相容模板 ${loaded.templateId} v${loaded.templateVersion} 並載入專案。`,
        false
      );
      return { ok: true, switchedTemplate: true };
    }

    project = cloneProject(loaded);
    applyAndSync(true);
    showBanner(`已成功讀取專案（${project.templateId} v${project.templateVersion}）。`, false);
    return { ok: true, switchedTemplate: false };
  }

  function mountControl(
    container: HTMLElement,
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
    resetBtn.textContent = '復原';
    resetBtn.disabled = true;
    resetBtn.setAttribute('aria-label', `復原${def.label}`);
    resetBtn.addEventListener('click', () => resetControl(key));

    top.append(labelWrap, resetBtn);

    const inputs = document.createElement('div');
    inputs.className = 'control-inputs';

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = `slider-${key}`;
    slider.className = 'control-slider';
    slider.min = String(def.min);
    slider.max = String(def.max);
    slider.step = '1';
    slider.value = String(def.neutral);
    slider.setAttribute('aria-label', `${def.label}滑桿`);
    slider.addEventListener('input', () => updateControl(key, Number(slider.value)));

    const num = document.createElement('input');
    num.type = 'number';
    num.id = `num-${key}`;
    num.className = 'control-number';
    num.min = String(def.min);
    num.max = String(def.max);
    num.step = '1';
    num.value = String(def.neutral);
    num.addEventListener('change', () => updateControl(key, Number(num.value)));
    num.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        updateControl(key, Number(num.value) + 1);
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        updateControl(key, Number(num.value) - 1);
      }
    });

    const unit = document.createElement('span');
    unit.className = 'control-unit';
    unit.textContent = def.unit;

    inputs.append(slider, num, unit);
    row.append(top, inputs);
    container.append(row);

    controlRefs.set(key, {
      row,
      slider,
      num,
      modifiedTag,
      resetBtn,
      neutral: def.neutral,
    });
  }

  // Camera presets
  const camButtons = document.querySelectorAll<HTMLButtonElement>('.cam-btn[data-camera]');
  function selectCameraPreset(preset: CameraPreset): void {
    flushApply();
    viewport.setCameraPreset(preset);
    camButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.camera === preset);
    });
  }
  camButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCameraPreset(btn.dataset.camera as CameraPreset);
    });
  });
  document.getElementById('btn-reset-view')!.addEventListener('click', () => {
    selectCameraPreset('front');
  });

  // Render style & outline controls (strictly decoupled from geometry)
  document.querySelectorAll<HTMLButtonElement>('.style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setStyle(btn.dataset.style as RenderStyle);
    });
  });
  chkOutline.addEventListener('change', () => {
    setOutline(chkOutline.checked);
  });
  sliderOutlineWidth.addEventListener('input', () => {
    setOutline(currentRenderOpts.outlineEnabled, Number(sliderOutlineWidth.value));
  });

  // Template switcher
  templateSelect.addEventListener('change', async () => {
    const entry = findTemplateById(templateSelect.value);
    if (!entry) return;
    hideBanner();
    const ok = await activateTemplate(entry, undefined, false);
    if (ok) {
      showBanner(`已切換至模板：${entry.label}（${entry.templateId} v${entry.templateVersion}）。`, false);
    }
  });

  // Load default Adult Male 174cm prototype first
  try {
    activeRig = await HumanPrototypeController.load(DEFAULT_TEMPLATE.manifestUrl);
    rigCache.set(DEFAULT_TEMPLATE.templateId, activeRig);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showBanner(`原型載入失敗：${msg}`, true);
    hudBindingEl.textContent = '綁定檢查：載入失敗';
    return;
  }

  // Mount controls from manifest
  const shapeContainer = document.getElementById('shape-controls')!;
  for (const key of SHAPE_KEYS) {
    mountControl(shapeContainer, key, activeRig.manifest.shapeControls[key]);
  }
  const poseContainer = document.getElementById('pose-controls')!;
  for (const key of POSE_KEYS) {
    mountControl(poseContainer, key, activeRig.manifest.poseControls[key]);
  }

  // Activate default template cleanly
  await activateTemplate(DEFAULT_TEMPLATE, undefined, false);

  // File bar actions
  document.getElementById('btn-load-example')!.addEventListener('click', async () => {
    const url = EXAMPLE_URL_BY_TEMPLATE[activeRig.manifest.templateId] ?? './assets/example.json';
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      await importJsonText(text);
    } catch (err) {
      showBanner(`載入範例失敗：${err instanceof Error ? err.message : String(err)}`, true);
    }
  });

  const fileInput = document.getElementById('file-import') as HTMLInputElement;
  document.getElementById('btn-import')!.addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const text = await file.text();
    await importJsonText(text);
  });

  document.getElementById('btn-export')!.addEventListener('click', () => {
    const json = serializeProjectJson(project);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `j-genesis-${project.templateId}-v${project.templateVersion}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner('已下載專案 JSON 檔（UTF-8）。', false);
  });

  document.getElementById('btn-reset-all')!.addEventListener('click', resetAll);

  const loadTimeMs = Math.round(performance.now() - startTime);

  window.__JGENESIS__ = {
    ready: true,
    loadTimeMs,
    getProject: () => cloneProject(project),
    getMeasurements: () => {
      flushApply();
      return { ...latestMeasurements };
    },
    getBindings: () => ({ ...activeRig.bindings }),
    getManifest: () => activeRig.manifest,
    getRenderOptions: () => activeRig.getRenderOptions(),
    setControl: updateControl,
    resetControl,
    resetAll,
    setStyle,
    setOutline,
    setCameraPreset: selectCameraPreset,
    switchTemplate: async (templateId: string) => {
      const entry = findTemplateById(templateId);
      if (!entry) return false;
      return activateTemplate(entry, undefined, false);
    },
    orbitBy: (rad) => viewport.orbitBy(rad),
    importJsonText,
    exportJsonText: () => serializeProjectJson(project),
    getFps: () => viewport.getLastFps(),
    getLastBanner: () => ({ ...lastBanner }),
  };
}

bootstrap();
