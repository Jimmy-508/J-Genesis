import { buildCollisionSafeHandPose } from './handSolver';
import {
  clampJointEulerDeg,
  getDefaultIkChains,
  getJointsByRegion,
  JOINT_SPEC_BY_BONE,
  JOINT_SPECS,
  mirrorPoseDomain,
  RIG_REGION_LABELS,
  type RigRegionId,
} from './rigSchema';
import {
  applyJPoseToPoseDomain,
  BUILTIN_HAND_PRESETS,
  BUILTIN_POSE_PRESETS,
  exportPoseToJPose,
  HAND_PRESET_BY_ID,
  parseAndValidateJPose,
  POSE_PRESET_BY_ID,
} from './posePresets';
import type {
  GizmoSpace,
  IkChainId,
  JPoseDocument,
  PoseDomain,
  PoseLimitMode,
  StudioProjectDocument,
  TemplateManifest,
} from './types';

export interface PoseEditorHost {
  getDoc: () => StudioProjectDocument;
  getManifest: () => TemplateManifest;
  getIkEndEffectorWorldPos: (chainId: IkChainId) => [number, number, number];
  captureThumbnail: () => string;
  beginEditTransaction: (label: string) => void;
  commitEditTransaction: () => void;
  mutatePose: (mutator: (pose: PoseDomain) => void, recordHistory: boolean, label?: string) => void;
  onSelectBone: (boneName: string) => void;
  onVisualOptionsChange: (opts: {
    showSkeleton: boolean;
    xray: boolean;
    showGizmo: boolean;
    gizmoSpace: GizmoSpace;
  }) => void;
  showBanner: (msg: string, isError: boolean) => void;
  saveCustomPose: (pose: JPoseDocument) => Promise<JPoseDocument>;
  listCustomPoses: () => Promise<JPoseDocument[]>;
  deleteCustomPose: (poseId: string) => Promise<void>;
}

const IK_LABELS: Record<IkChainId, { label: string; pinLabel: string }> = {
  leftHand: { label: '左手掌 IK', pinLabel: '空間固定' },
  rightHand: { label: '右手掌 IK', pinLabel: '空間固定' },
  leftFoot: { label: '左腳掌 IK', pinLabel: '腳底固定地面' },
  rightFoot: { label: '右腳掌 IK', pinLabel: '腳底固定地面' },
};

const REGION_ORDER: RigRegionId[] = [
  'root',
  'headNeck',
  'spine',
  'leftArm',
  'rightArm',
  'leftHand',
  'rightHand',
  'leftLeg',
  'rightLeg',
];

export class PoseEditorController {
  private readonly container: HTMLElement;
  private readonly host: PoseEditorHost;
  private readonly enableLibraryTab: boolean;

  private activeTab: 'fk' | 'ik' | 'library' = 'fk';
  private activeRegion: RigRegionId = 'headNeck';
  private selectedBone = 'head';
  private showSkeleton = true;
  private xray = true;
  private showGizmo = true;
  private gizmoSpace: GizmoSpace = 'local';
  private handMacroState: Record<'l' | 'r', { grip: number; spread: number; thumb: number }> = {
    l: { grip: 25, spread: 0, thumb: 25 },
    r: { grip: 25, spread: 0, thumb: 25 },
  };
  private customPoses: JPoseDocument[] = [];
  private libraryFilter: 'all' | 'basic' | 'action' | 'combat' | 'custom' = 'all';

  constructor(container: HTMLElement, host: PoseEditorHost, enableLibraryTab = false) {
    this.container = container;
    this.host = host;
    this.enableLibraryTab = enableLibraryTab;
    this.render();
  }

  getSelectedBone(): string {
    return this.selectedBone;
  }

  getVisualOptions() {
    return {
      showSkeleton: this.showSkeleton,
      xray: this.xray,
      showGizmo: this.showGizmo,
      gizmoSpace: this.gizmoSpace,
    };
  }

  setVisualOptions(opts: Partial<{ showSkeleton: boolean; xray: boolean; showGizmo: boolean; gizmoSpace: GizmoSpace }>): void {
    if (typeof opts.showSkeleton === 'boolean') this.showSkeleton = opts.showSkeleton;
    if (typeof opts.xray === 'boolean') this.xray = opts.xray;
    if (typeof opts.showGizmo === 'boolean') this.showGizmo = opts.showGizmo;
    if (opts.gizmoSpace) this.gizmoSpace = opts.gizmoSpace;
    this.host.onVisualOptionsChange(this.getVisualOptions());
    this.render();
  }

  selectBone(boneName: string): void {
    const spec = JOINT_SPEC_BY_BONE.get(boneName);
    if (!spec) return;
    this.selectedBone = boneName;
    this.activeRegion = spec.region;
    this.host.onSelectBone(boneName);
    this.render();
  }

  setBoneEuler(boneName: string, deg: [number, number, number], recordHistory = true): void {
    const spec = JOINT_SPEC_BY_BONE.get(boneName);
    if (!spec) return;
    this.host.mutatePose(
      (pose) => {
        if (pose.jointLocks?.[boneName]) return;
        const clamped = clampJointEulerDeg(boneName, deg, pose.mode);
        if (boneName === 'Root') {
          pose.rootRotation = clamped;
        } else {
          if (!pose.boneRotations) pose.boneRotations = {};
          pose.boneRotations[boneName] = clamped;
          if (boneName === 'lowerarm_r') pose.joints.rightElbowDeg = 0;
          if (boneName === 'index_02_r') pose.joints.rightIndexPipDeg = 0;

          // Live left/right symmetry editing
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
      recordHistory,
      `旋轉關節：${spec.label}`
    );
  }

  applyHandPreset(side: 'l' | 'r', presetId: string): boolean {
    const preset = HAND_PRESET_BY_ID.get(presetId);
    if (!preset) return false;
    const map = preset.build(side);
    this.host.mutatePose(
      (pose) => {
        if (!pose.boneRotations) pose.boneRotations = {};
        const locks = pose.jointLocks ?? {};
        for (const [b, deg] of Object.entries(map)) {
          if (locks[b]) continue;
          pose.boneRotations[b] = clampJointEulerDeg(b, deg, pose.mode);
        }
        if (side === 'r') pose.joints.rightIndexPipDeg = 0;
      },
      true,
      `套用${side === 'l' ? '左' : '右'}手勢：${preset.name}`
    );
    this.render();
    return true;
  }

  applyBuiltinPose(presetId: string): boolean {
    const preset = POSE_PRESET_BY_ID.get(presetId);
    if (!preset) return false;
    const manifest = this.host.getManifest();
    const heightScale = manifest ? manifest.heightMeters / 1.74 : 1.0;
    const avail = new Set(manifest.skeleton.bones);
    this.host.mutatePose(
      (pose) => {
        const nextMode = preset.pose.mode ?? pose.mode;
        pose.mode = nextMode;
        pose.joints = { rightElbowDeg: 0, rightIndexPipDeg: 0 };
        pose.rootPosition = preset.pose.rootPosition ? [...preset.pose.rootPosition] : [0, 0, 0];
        pose.rootRotation = preset.pose.rootRotation ? [...preset.pose.rootRotation] : [0, 0, 0];
        const rawP = preset.pose.pelvisOffset ?? [0, 0, 0];
        pose.pelvisOffset = [
          +(rawP[0] * heightScale).toFixed(4),
          +(rawP[1] * heightScale).toFixed(4),
          +(rawP[2] * heightScale).toFixed(4),
        ];
        // Disable active IK overrides when loading an FK pose preset cleanly
        if (pose.ikChains) {
          for (const cid of Object.keys(pose.ikChains) as IkChainId[]) {
            const c = pose.ikChains[cid];
            if (c) c.enabled = false;
          }
        }
        const locks = pose.jointLocks ?? {};
        const nextRot: Record<string, [number, number, number]> = {};
        // Preserve locked bones if any
        if (pose.boneRotations) {
          for (const [b, v] of Object.entries(pose.boneRotations)) {
            if (locks[b]) nextRot[b] = [...v];
          }
        }
        if (preset.pose.boneRotations) {
          for (const [b, deg] of Object.entries(preset.pose.boneRotations)) {
            if (locks[b] || !avail.has(b)) continue;
            nextRot[b] = clampJointEulerDeg(b, deg, nextMode);
          }
        }
        pose.boneRotations = nextRot;
      },
      true,
      `套用姿勢：${preset.name}`
    );
    this.render();
    return true;
  }

  async refreshCustomPoses(): Promise<void> {
    this.customPoses = await this.host.listCustomPoses();
    if (this.activeTab === 'library') this.render();
  }

  async saveCurrentAsCustomPose(poseName: string): Promise<JPoseDocument> {
    const thumb = this.host.captureThumbnail();
    const doc = this.host.getDoc();
    const jpose = exportPoseToJPose(doc.pose, poseName, this.host.getManifest(), {
      category: 'custom',
      thumbnailDataUrl: thumb || undefined,
    });
    const saved = await this.host.saveCustomPose(jpose);
    await this.refreshCustomPoses();
    this.host.showBanner(`已儲存自訂姿勢「${saved.poseName}」至本機姿勢庫（含自動縮圖）。`, false);
    return saved;
  }

  importJPoseText(rawText: string): { ok: boolean; error?: string; skippedBones?: string[] } {
    const res = parseAndValidateJPose(rawText);
    if (!res.ok) {
      this.host.showBanner(res.error, true);
      return { ok: false, error: res.error };
    }
    const manifest = this.host.getManifest();
    let skipped: string[] = [];
    this.host.mutatePose(
      (pose) => {
        const applied = applyJPoseToPoseDomain(pose, res.data, manifest);
        skipped = applied.skippedBones;
        Object.assign(pose, applied.pose);
      },
      true,
      `匯入姿勢：${res.data.poseName}`
    );
    const skipNote = skipped.length > 0 ? `（此模板無 ${skipped.length} 根輔助扭轉骨，已安全略過）` : '';
    this.host.showBanner(`已套用 .jpose 姿勢「${res.data.poseName}」，保留人物原有體型與五官${skipNote}。`, false);
    this.render();
    return { ok: true, skippedBones: skipped };
  }

  exportCurrentJPoseText(poseName?: string): string {
    const doc = this.host.getDoc();
    const jpose = exportPoseToJPose(doc.pose, poseName || `${doc.projectName}_姿勢`, this.host.getManifest());
    return JSON.stringify(jpose, null, 2) + '\n';
  }

  resetFullPose(): void {
    this.host.mutatePose(
      (pose) => {
        pose.joints = { rightElbowDeg: 0, rightIndexPipDeg: 0 };
        pose.boneRotations = {};
        pose.rootPosition = [0, 0, 0];
        pose.rootRotation = [0, 0, 0];
        pose.pelvisOffset = [0, 0, 0];
        pose.ikChains = getDefaultIkChains();
      },
      true,
      '全身姿勢重置'
    );
    this.render();
  }

  mirrorPose(): void {
    this.host.mutatePose(
      (pose) => {
        const mirrored = mirrorPoseDomain(pose);
        Object.assign(pose, mirrored);
      },
      true,
      '左右姿勢鏡像'
    );
    this.render();
  }

  render(): void {
    const doc = this.host.getDoc();
    const pose = doc.pose;
    const manifest = this.host.getManifest();
    const availBones = new Set(manifest.skeleton.bones);
    const locks = pose.jointLocks ?? {};

    this.container.innerHTML = '';

    // 1. Sub-tabs (FK / IK & Helpers / Pose Library in Phase 2.1)
    const tabBar = document.createElement('div');
    tabBar.className = 'pose-subtabs';
    const tabs: Array<{ id: 'fk' | 'ik' | 'library'; label: string }> = [
      { id: 'fk', label: '關節 FK' },
      { id: 'ik', label: 'IK 與輔助' },
      ...(this.enableLibraryTab ? [{ id: 'library' as const, label: '姿勢庫' }] : []),
    ];
    for (const t of tabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tab-btn${this.activeTab === t.id ? ' active' : ''}`;
      b.dataset.poseTab = t.id;
      b.textContent = t.label;
      b.addEventListener('click', () => {
        this.activeTab = t.id;
        if (t.id === 'library') void this.refreshCustomPoses();
        this.render();
      });
      tabBar.append(b);
    }
    this.container.append(tabBar);

    // 2. Shared Top Visual & Limit Mode Bar
    const visBar = document.createElement('div');
    visBar.className = 'pose-vis-bar';
    visBar.innerHTML = `
      <label class="pose-toggle"><input id="pose-show-skeleton" type="checkbox" ${this.showSkeleton ? 'checked' : ''} /> <span>顯示骨架</span></label>
      <label class="pose-toggle"><input id="pose-xray" type="checkbox" ${this.xray ? 'checked' : ''} /> <span>透視</span></label>
      <label class="pose-toggle"><input id="pose-show-gizmo" type="checkbox" ${this.showGizmo ? 'checked' : ''} /> <span>3D 旋轉環</span></label>
      <button id="pose-gizmo-space" type="button" class="sub-btn">${this.gizmoSpace === 'local' ? '局部軸' : '世界軸'}</button>
    `;
    visBar.querySelector('#pose-show-skeleton')!.addEventListener('change', (e) => {
      this.setVisualOptions({ showSkeleton: (e.target as HTMLInputElement).checked });
    });
    visBar.querySelector('#pose-xray')!.addEventListener('change', (e) => {
      this.setVisualOptions({ xray: (e.target as HTMLInputElement).checked });
    });
    visBar.querySelector('#pose-show-gizmo')!.addEventListener('change', (e) => {
      this.setVisualOptions({ showGizmo: (e.target as HTMLInputElement).checked });
    });
    visBar.querySelector('#pose-gizmo-space')!.addEventListener('click', () => {
      this.setVisualOptions({ gizmoSpace: this.gizmoSpace === 'local' ? 'world' : 'local' });
    });
    this.container.append(visBar);

    // Joint Limit Mode selector (Realistic / Stylized / Free)
    const modeRow = document.createElement('div');
    modeRow.className = 'pose-mode-row';
    const modes: Array<{ id: PoseLimitMode; label: string }> = [
      { id: 'realistic', label: '真實人體' },
      { id: 'stylized', label: '動漫模式' },
      { id: 'free', label: '自由模式' },
    ];
    for (const m of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip-btn${pose.mode === m.id ? ' active' : ''}`;
      btn.dataset.limitMode = m.id;
      btn.textContent = m.label;
      btn.addEventListener('click', () => {
        this.host.mutatePose((p) => { p.mode = m.id; }, true, `切換關節限制：${m.label}`);
        this.render();
      });
      modeRow.append(btn);
    }
    this.container.append(modeRow);

    if (this.activeTab === 'fk') {
      this.renderFkTab(pose, availBones, locks);
    } else if (this.activeTab === 'ik') {
      this.renderIkAndHelpersTab(pose, locks);
    } else {
      this.renderLibraryTab(pose);
    }
  }

  private renderFkTab(
    pose: PoseDomain,
    availBones: Set<string>,
    locks: Record<string, boolean>
  ): void {
    // Region selector
    const regionSelect = document.createElement('select');
    regionSelect.id = 'pose-region-select';
    regionSelect.className = 'studio-select';
    for (const r of REGION_ORDER) {
      const opt = document.createElement('option');
      opt.value = r;
      opt.textContent = RIG_REGION_LABELS[r];
      if (r === this.activeRegion) opt.selected = true;
      regionSelect.append(opt);
    }
    regionSelect.addEventListener('change', () => {
      this.activeRegion = regionSelect.value as RigRegionId;
      const list = getJointsByRegion(this.activeRegion).filter((j) => availBones.has(j.bone));
      if (list.length > 0 && !list.some((j) => j.bone === this.selectedBone)) {
        this.selectedBone = list[0].bone;
        this.host.onSelectBone(this.selectedBone);
      }
      this.render();
    });
    this.container.append(regionSelect);

    // Joint chips inside selected region
    const regionJoints = getJointsByRegion(this.activeRegion).filter((j) => availBones.has(j.bone));
    const boneGrid = document.createElement('div');
    boneGrid.className = 'pose-bone-grid';
    for (const j of regionJoints) {
      const rot = j.bone === 'Root' ? pose.rootRotation : pose.boneRotations?.[j.bone];
      const isMod = Boolean(rot && (Math.abs(rot[0]) > 0.1 || Math.abs(rot[1]) > 0.1 || Math.abs(rot[2]) > 0.1));
      const isLocked = Boolean(locks[j.bone]);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pose-bone-chip${this.selectedBone === j.bone ? ' active' : ''}${isMod ? ' modified' : ''}${isLocked ? ' locked' : ''}`;
      btn.dataset.bone = j.bone;
      btn.textContent = `${isLocked ? '[鎖] ' : ''}${j.label}`;
      btn.addEventListener('click', () => this.selectBone(j.bone));
      boneGrid.append(btn);
    }
    this.container.append(boneGrid);

    // Active Joint Inspector Card
    const spec = JOINT_SPEC_BY_BONE.get(this.selectedBone) ?? JOINT_SPECS[0];
    const isLocked = Boolean(locks[spec.bone]);
    const curDeg: [number, number, number] =
      spec.bone === 'Root'
        ? [...(pose.rootRotation ?? [0, 0, 0])]
        : [...(pose.boneRotations?.[spec.bone] ?? [0, 0, 0])];
    const lim = spec.limits[pose.mode];

    const card = document.createElement('div');
    card.className = 'pose-joint-card';
    card.innerHTML = `
      <div class="pose-joint-head">
        <div>
          <strong>${spec.label}</strong>
          <div class="pose-joint-sub">${spec.bone}｜${spec.semanticName}</div>
        </div>
        <div class="pose-joint-actions">
          <button id="btn-joint-lock" type="button" class="sub-btn${isLocked ? ' sub-btn-warn' : ''}">${isLocked ? '已鎖定' : '鎖定'}</button>
          <button id="btn-joint-reset" type="button" class="sub-btn">單關節復原</button>
        </div>
      </div>
    `;
    card.querySelector('#btn-joint-lock')!.addEventListener('click', () => {
      this.host.mutatePose((p) => {
        if (!p.jointLocks) p.jointLocks = {};
        p.jointLocks[spec.bone] = !p.jointLocks[spec.bone];
      }, true, `${isLocked ? '解鎖' : '鎖定'}關節：${spec.label}`);
      this.render();
    });
    card.querySelector('#btn-joint-reset')!.addEventListener('click', () => {
      this.host.mutatePose((p) => {
        if (p.jointLocks?.[spec.bone]) return;
        if (spec.bone === 'Root') {
          p.rootPosition = [0, 0, 0];
          p.rootRotation = [0, 0, 0];
        } else {
          if (spec.bone === 'pelvis') p.pelvisOffset = [0, 0, 0];
          if (p.boneRotations) delete p.boneRotations[spec.bone];
          if (spec.bone === 'lowerarm_r') p.joints.rightElbowDeg = 0;
          if (spec.bone === 'index_02_r') p.joints.rightIndexPipDeg = 0;
        }
      }, true, `復原關節：${spec.label}`);
      this.render();
    });

    // XYZ Axis Sliders + Direct Numeric Input + Nudge Buttons
    const axes: Array<{ idx: 0 | 1 | 2; key: 'x' | 'y' | 'z'; bounds: [number, number]; label: string; active: boolean }> = [
      { idx: 0, key: 'x', bounds: lim.x, label: spec.axisLabels[0] || 'X 軸', active: spec.dof[0] || pose.mode === 'free' },
      { idx: 1, key: 'y', bounds: lim.y, label: spec.axisLabels[1] || 'Y 軸', active: spec.dof[1] || pose.mode === 'free' },
      { idx: 2, key: 'z', bounds: lim.z, label: spec.axisLabels[2] || 'Z 軸', active: spec.dof[2] || pose.mode === 'free' },
    ];

    for (const ax of axes) {
      if (!ax.active) continue;
      const row = document.createElement('div');
      row.className = 'pose-axis-row';
      row.innerHTML = `
        <div class="pose-axis-top">
          <span>${ax.label}</span>
          <span class="pose-rom-hint">${ax.bounds[0]}° ～ ${ax.bounds[1]}°</span>
        </div>
        <div class="pose-axis-inputs">
          <input type="range" id="pose-slider-${ax.key}" class="control-slider" min="${ax.bounds[0]}" max="${ax.bounds[1]}" step="1" value="${curDeg[ax.idx]}" ${isLocked ? 'disabled' : ''} />
          <input type="number" id="pose-num-${ax.key}" class="control-number" min="${ax.bounds[0]}" max="${ax.bounds[1]}" step="1" value="${curDeg[ax.idx]}" ${isLocked ? 'disabled' : ''} />
          <span class="control-unit">°</span>
        </div>
      `;
      const sl = row.querySelector<HTMLInputElement>(`#pose-slider-${ax.key}`)!;
      const num = row.querySelector<HTMLInputElement>(`#pose-num-${ax.key}`)!;
      const applyVal = (v: number, record: boolean) => {
        const latest =
          spec.bone === 'Root'
            ? [...(this.host.getDoc().pose.rootRotation ?? [0, 0, 0])]
            : [...(this.host.getDoc().pose.boneRotations?.[spec.bone] ?? [0, 0, 0])];
        latest[ax.idx] = v;
        this.setBoneEuler(spec.bone, latest as [number, number, number], record);
        sl.value = String(v);
        num.value = String(v);
      };
      sl.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.host.beginEditTransaction(`旋轉 ${spec.label}`);
      });
      sl.addEventListener('input', (e) => {
        e.stopPropagation();
        applyVal(Number(sl.value), false);
      });
      const finish = () => this.host.commitEditTransaction();
      sl.addEventListener('pointerup', finish);
      sl.addEventListener('change', finish);
      num.addEventListener('change', () => applyVal(Number(num.value), true));
      card.append(row);
    }

    // Root world XYZ position OR Pelvis center-of-mass XYZ offset
    if (spec.bone === 'Root' || spec.bone === 'pelvis') {
      const isRoot = spec.bone === 'Root';
      const curPos = isRoot ? [...(pose.rootPosition ?? [0, 0, 0])] : [...(pose.pelvisOffset ?? [0, 0, 0])];
      const posBlock = document.createElement('div');
      posBlock.className = 'pose-pos-block';
      posBlock.innerHTML = `<div class="pose-joint-sub">${isRoot ? '世界座標位移（公尺）' : '骨盆重心位移／蹲低高度（公尺）'}</div>`;
      const pDefs: Array<{ idx: 0 | 1 | 2; label: string; min: number; max: number }> = [
        { idx: 0, label: '左右位移 X', min: isRoot ? -1.5 : -0.4, max: isRoot ? 1.5 : 0.4 },
        { idx: 1, label: isRoot ? '離地高度 Y' : '重心高度 Y', min: isRoot ? -0.5 : -0.65, max: isRoot ? 1.5 : 0.45 },
        { idx: 2, label: '前後位移 Z', min: isRoot ? -1.5 : -0.4, max: isRoot ? 1.5 : 0.4 },
      ];
      for (const pd of pDefs) {
        const r = document.createElement('div');
        r.className = 'pose-axis-inputs';
        r.innerHTML = `
          <span class="pose-pos-lbl">${pd.label}</span>
          <input type="range" class="control-slider" min="${pd.min}" max="${pd.max}" step="0.01" value="${curPos[pd.idx]}" ${isLocked ? 'disabled' : ''} />
          <input type="number" class="control-number" min="${pd.min}" max="${pd.max}" step="0.01" value="${curPos[pd.idx]}" ${isLocked ? 'disabled' : ''} />
          <span class="control-unit">m</span>
        `;
        const sl = r.querySelector<HTMLInputElement>('input[type="range"]')!;
        const nm = r.querySelector<HTMLInputElement>('input[type="number"]')!;
        const updateP = (v: number, record: boolean) => {
          this.host.mutatePose((p) => {
            if (isRoot) {
              const arr: [number, number, number] = [...(p.rootPosition ?? [0, 0, 0])];
              arr[pd.idx] = +v.toFixed(3);
              p.rootPosition = arr;
            } else {
              const arr: [number, number, number] = [...(p.pelvisOffset ?? [0, 0, 0])];
              arr[pd.idx] = +v.toFixed(3);
              p.pelvisOffset = arr;
            }
          }, record, `調整${pd.label}`);
          sl.value = String(v);
          nm.value = String(v);
        };
        sl.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.host.beginEditTransaction(`調整${pd.label}`); });
        sl.addEventListener('input', (e) => { e.stopPropagation(); updateP(Number(sl.value), false); });
        sl.addEventListener('pointerup', () => this.host.commitEditTransaction());
        nm.addEventListener('change', () => updateP(Number(nm.value), true));
        posBlock.append(r);
      }
      card.append(posBlock);
    }

    this.container.append(card);

    // Whole-Hand Continuous Grip Control (0=Open, 25=Relaxed, 50=Half, 75=Near Fist, 100=Full Fist + Collision Guard)
    if (this.activeRegion === 'leftHand' || this.activeRegion === 'rightHand') {
      const side: 'l' | 'r' = this.activeRegion === 'leftHand' ? 'l' : 'r';
      const st = this.handMacroState[side];
      const macroCard = document.createElement('div');
      macroCard.className = 'pose-joint-card';
      macroCard.innerHTML = `<div class="pose-joint-head"><strong>${side === 'l' ? '左手' : '右手'}連續握拳與防穿模控制</strong></div>`;

      const applyMacro = (record: boolean) => {
        const rotMap = buildCollisionSafeHandPose(side, st.grip, st.spread, st.thumb, this.host.getManifest());
        this.host.mutatePose((p) => {
          if (!p.boneRotations) p.boneRotations = {};
          const lks = p.jointLocks ?? {};
          for (const [b, d] of Object.entries(rotMap)) {
            if (!lks[b]) p.boneRotations[b] = clampJointEulerDeg(b, d, p.mode);
          }
          if (side === 'r') p.joints.rightIndexPipDeg = 0;
        }, record, `${side === 'l' ? '左手' : '右手'}連續握拳 ${st.grip}%`);
      };

      // Quick stage buttons: 0 / 25 / 50 / 75 / 100
      const stageRow = document.createElement('div');
      stageRow.className = 'pose-mode-row';
      const stages: Array<{ val: number; lbl: string }> = [
        { val: 0, lbl: '0 張開' },
        { val: 25, lbl: '25 放鬆' },
        { val: 50, lbl: '50 半握' },
        { val: 75, lbl: '75 近拳' },
        { val: 100, lbl: '100 握拳' },
      ];
      for (const sg of stages) {
        const sb = document.createElement('button');
        sb.type = 'button';
        sb.className = `chip-btn${Math.abs(st.grip - sg.val) <= 3 ? ' active' : ''}`;
        sb.dataset.handStage = `${side}-${sg.val}`;
        sb.textContent = sg.lbl;
        sb.addEventListener('click', () => {
          st.grip = sg.val;
          st.thumb = sg.val;
          applyMacro(true);
          this.render();
        });
        stageRow.append(sb);
      }
      macroCard.append(stageRow);

      const macros: Array<{ key: 'grip' | 'spread' | 'thumb'; label: string; min: number; max: number }> = [
        { key: 'grip', label: '握拳開合（0–100）', min: 0, max: 100 },
        { key: 'spread', label: '五指張開／併攏', min: -50, max: 100 },
        { key: 'thumb', label: '拇指對掌（CMC）', min: 0, max: 100 },
      ];
      for (const mc of macros) {
        const row = document.createElement('div');
        row.className = 'pose-axis-inputs';
        row.innerHTML = `
          <span class="pose-pos-lbl">${mc.label}</span>
          <input type="range" id="hand-macro-${side}-${mc.key}" class="control-slider" min="${mc.min}" max="${mc.max}" step="1" value="${Math.round(st[mc.key])}" />
          <span class="control-unit">${Math.round(st[mc.key])}%</span>
        `;
        const sl = row.querySelector<HTMLInputElement>('input')!;
        const unitEl = row.querySelector('.control-unit')!;
        sl.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.host.beginEditTransaction(`${side === 'l' ? '左手' : '右手'}${mc.label}`); });
        sl.addEventListener('input', (e) => {
          e.stopPropagation();
          st[mc.key] = Number(sl.value);
          if (mc.key === 'grip') st.thumb = Number(sl.value);
          unitEl.textContent = `${sl.value}%`;
          applyMacro(false);
        });
        sl.addEventListener('pointerup', () => this.host.commitEditTransaction());
        macroCard.append(row);
      }

      // Quick hand gesture chips
      const handGrid = document.createElement('div');
      handGrid.className = 'pose-preset-mini-grid';
      const list = this.enableLibraryTab ? BUILTIN_HAND_PRESETS : BUILTIN_HAND_PRESETS.slice(0, 4);
      for (const hp of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sub-btn';
        b.textContent = hp.name;
        b.title = hp.description;
        b.addEventListener('click', () => this.applyHandPreset(side, hp.id));
        handGrid.append(b);
      }
      macroCard.append(handGrid);
      this.container.append(macroCard);
    }

    // Region & Full Pose Reset Actions
    const actRow = document.createElement('div');
    actRow.className = 'reset-row';
    actRow.innerHTML = `
      <button id="btn-pose-reset-region" type="button" class="sub-btn">局部姿勢復原</button>
      <button id="btn-pose-reset-all" type="button" class="sub-btn sub-btn-warn">全身姿勢重置</button>
    `;
    actRow.querySelector('#btn-pose-reset-region')!.addEventListener('click', () => {
      const regBones = new Set(getJointsByRegion(this.activeRegion).map((j) => j.bone));
      this.host.mutatePose((p) => {
        const lks = p.jointLocks ?? {};
        if (this.activeRegion === 'root') {
          if (!lks.Root) { p.rootPosition = [0, 0, 0]; p.rootRotation = [0, 0, 0]; }
          if (!lks.pelvis) p.pelvisOffset = [0, 0, 0];
        }
        if (p.boneRotations) {
          for (const b of regBones) {
            if (!lks[b]) delete p.boneRotations[b];
          }
        }
      }, true, `局部姿勢復原：${RIG_REGION_LABELS[this.activeRegion]}`);
      this.render();
    });
    actRow.querySelector('#btn-pose-reset-all')!.addEventListener('click', () => this.resetFullPose());
    this.container.append(actRow);
  }

  private renderIkAndHelpersTab(pose: PoseDomain, locks: Record<string, boolean>): void {
    // Pose Helpers Card (Symmetry, Mirror L<->R, Unlock All, Full Reset)
    const helpCard = document.createElement('div');
    helpCard.className = 'pose-joint-card';
    helpCard.innerHTML = `
      <div class="pose-joint-head"><strong>姿勢對稱、鏡像與鎖定輔助</strong></div>
      <label class="pose-toggle"><input id="pose-symmetry" type="checkbox" ${pose.symmetryEnabled ? 'checked' : ''} /> <span>啟用左右對稱同步編輯</span></label>
      <div class="pose-helper-grid">
        <button id="btn-pose-mirror" type="button" class="sub-btn">左右姿勢鏡像 (L↔R)</button>
        <button id="btn-pose-unlock-all" type="button" class="sub-btn">解除全部鎖定 (${Object.values(locks).filter(Boolean).length})</button>
        <button id="btn-pose-reset-all-2" type="button" class="sub-btn sub-btn-warn">全身姿勢重置</button>
      </div>
    `;
    helpCard.querySelector('#pose-symmetry')!.addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      this.host.mutatePose((p) => { p.symmetryEnabled = checked; }, false);
    });
    helpCard.querySelector('#btn-pose-mirror')!.addEventListener('click', () => this.mirrorPose());
    helpCard.querySelector('#btn-pose-unlock-all')!.addEventListener('click', () => {
      this.host.mutatePose((p) => { p.jointLocks = {}; }, true, '解除全部關節鎖定');
      this.render();
    });
    helpCard.querySelector('#btn-pose-reset-all-2')!.addEventListener('click', () => this.resetFullPose());
    this.container.append(helpCard);

    // 4 Analytic 2-Bone IK Chains (Left/Right Hand, Left/Right Foot)
    const chains = pose.ikChains ?? getDefaultIkChains();
    const order: IkChainId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
    for (const cid of order) {
      const st = chains[cid] ?? getDefaultIkChains()[cid];
      const meta = IK_LABELS[cid];
      const card = document.createElement('div');
      card.className = `pose-joint-card${st.enabled ? ' ik-active' : ''}`;
      card.innerHTML = `
        <div class="pose-joint-head">
          <label class="pose-toggle"><input id="ik-en-${cid}" type="checkbox" ${st.enabled ? 'checked' : ''} /> <strong>${meta.label}</strong></label>
          <label class="pose-toggle"><input id="ik-pin-${cid}" type="checkbox" ${st.pinned ? 'checked' : ''} /> <span>${meta.pinLabel}</span></label>
        </div>
      `;
      card.querySelector(`#ik-en-${cid}`)!.addEventListener('change', (e) => {
        const on = (e.target as HTMLInputElement).checked;
        const liveTarget = this.host.getIkEndEffectorWorldPos(cid);
        this.host.mutatePose((p) => {
          if (!p.ikChains) p.ikChains = getDefaultIkChains();
          const cur = p.ikChains[cid] ?? getDefaultIkChains()[cid];
          cur.enabled = on;
          if (on) cur.target = liveTarget;
          p.ikChains[cid] = cur;
        }, true, `${on ? '啟用' : '停用'} ${meta.label}`);
        this.render();
      });
      card.querySelector(`#ik-pin-${cid}`)!.addEventListener('change', (e) => {
        const pin = (e.target as HTMLInputElement).checked;
        this.host.mutatePose((p) => {
          if (!p.ikChains) p.ikChains = getDefaultIkChains();
          const cur = p.ikChains[cid] ?? getDefaultIkChains()[cid];
          cur.pinned = pin;
          p.ikChains[cid] = cur;
        }, true, `${pin ? '固定' : '取消固定'} ${meta.label}`);
        this.render();
      });

      if (st.enabled) {
        const axisNames = ['目標 X', '目標 Y', '目標 Z'];
        for (let i = 0; i < 3; i++) {
          const r = document.createElement('div');
          r.className = 'pose-axis-inputs';
          const min = i === 1 ? -0.1 : -1.2;
          const max = i === 1 ? 2.1 : 1.2;
          r.innerHTML = `
            <span class="pose-pos-lbl">${axisNames[i]}</span>
            <input type="range" id="ik-target-${cid}-${i}" class="control-slider" min="${min}" max="${max}" step="0.01" value="${st.target[i]}" />
            <input type="number" class="control-number" min="${min}" max="${max}" step="0.01" value="${st.target[i]}" />
          `;
          const sl = r.querySelector<HTMLInputElement>('input[type="range"]')!;
          const nm = r.querySelector<HTMLInputElement>('input[type="number"]')!;
          const setT = (v: number, record: boolean) => {
            this.host.mutatePose((p) => {
              if (!p.ikChains) p.ikChains = getDefaultIkChains();
              const cur = p.ikChains[cid] ?? getDefaultIkChains()[cid];
              const nextT: [number, number, number] = [...cur.target];
              nextT[i] = +v.toFixed(3);
              cur.target = nextT;
              p.ikChains[cid] = cur;
            }, record, `拖曳 ${meta.label}`);
            sl.value = String(v);
            nm.value = String(v);
          };
          sl.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.host.beginEditTransaction(`拖曳 ${meta.label}`); });
          sl.addEventListener('input', (e) => { e.stopPropagation(); setT(Number(sl.value), false); });
          sl.addEventListener('pointerup', () => this.host.commitEditTransaction());
          nm.addEventListener('change', () => setT(Number(nm.value), true));
          card.append(r);
        }
        // Pole vector direction control (Elbow / Knee direction)
        const poleRow = document.createElement('div');
        poleRow.className = 'pose-axis-inputs';
        poleRow.innerHTML = `
          <span class="pose-pos-lbl">${cid.includes('Hand') ? '手肘方向 X' : '膝蓋方向 X'}</span>
          <input type="range" class="control-slider" min="-0.8" max="0.8" step="0.02" value="${st.poleOffset[0]}" />
          <span class="control-unit">${st.poleOffset[0].toFixed(2)}</span>
        `;
        const pSl = poleRow.querySelector<HTMLInputElement>('input')!;
        const pVal = poleRow.querySelector('.control-unit')!;
        pSl.addEventListener('input', (e) => {
          e.stopPropagation();
          const v = Number(pSl.value);
          pVal.textContent = v.toFixed(2);
          this.host.mutatePose((p) => {
            if (!p.ikChains) p.ikChains = getDefaultIkChains();
            const cur = p.ikChains[cid] ?? getDefaultIkChains()[cid];
            cur.poleOffset = [v, cur.poleOffset[1], cur.poleOffset[2]];
            p.ikChains[cid] = cur;
          }, false);
        });
        card.append(poleRow);
      }
      this.container.append(card);
    }
  }

  private renderLibraryTab(_pose: PoseDomain): void {
    // Save Custom Pose + .jpose Import/Export Actions
    const saveCard = document.createElement('div');
    saveCard.className = 'pose-joint-card';
    saveCard.innerHTML = `
      <div class="pose-joint-head"><strong>自訂姿勢與 .jpose 交換</strong></div>
      <div class="input-with-btn">
        <input id="input-custom-pose-name" type="text" class="text-input" maxlength="60" placeholder="輸入自訂姿勢名稱…" />
        <button id="btn-save-custom-pose" type="button" class="btn-primary">儲存姿勢</button>
      </div>
      <div class="reset-row">
        <button id="btn-export-jpose" type="button" class="sub-btn">匯出 .jpose</button>
        <button id="btn-import-jpose" type="button" class="sub-btn">匯入 .jpose</button>
        <input id="file-import-jpose" type="file" accept=".jpose,.json,application/json" hidden />
      </div>
    `;
    const nameIn = saveCard.querySelector<HTMLInputElement>('#input-custom-pose-name')!;
    saveCard.querySelector('#btn-save-custom-pose')!.addEventListener('click', async () => {
      const name = nameIn.value.trim() || `自訂姿勢 ${this.customPoses.length + 1}`;
      await this.saveCurrentAsCustomPose(name);
      nameIn.value = '';
    });
    saveCard.querySelector('#btn-export-jpose')!.addEventListener('click', () => {
      const name = nameIn.value.trim() || `${this.host.getDoc().projectName}_pose`;
      const text = this.exportCurrentJPoseText(name);
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}.jpose`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.host.showBanner('已下載獨立 .jpose 姿勢檔（純骨架旋轉，不含體型與五官）。', false);
    });
    const fIn = saveCard.querySelector<HTMLInputElement>('#file-import-jpose')!;
    saveCard.querySelector('#btn-import-jpose')!.addEventListener('click', () => { fIn.value = ''; fIn.click(); });
    fIn.addEventListener('change', async () => {
      const file = fIn.files?.[0];
      if (file) this.importJPoseText(await file.text());
    });
    this.container.append(saveCard);

    // Category filter bar
    const catRow = document.createElement('div');
    catRow.className = 'pose-mode-row';
    const cats: Array<{ id: 'all' | 'basic' | 'action' | 'combat' | 'custom'; label: string }> = [
      { id: 'all', label: '全部' },
      { id: 'basic', label: '基本' },
      { id: 'action', label: '動作' },
      { id: 'combat', label: '格鬥' },
      { id: 'custom', label: `自訂 (${this.customPoses.length})` },
    ];
    for (const c of cats) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `chip-btn${this.libraryFilter === c.id ? ' active' : ''}`;
      b.textContent = c.label;
      b.addEventListener('click', () => { this.libraryFilter = c.id; this.render(); });
      catRow.append(b);
    }
    this.container.append(catRow);

    // Custom Saved Poses (with Auto Thumbnails, Favorite, Duplicate, Rename, Delete)
    if (this.libraryFilter === 'all' || this.libraryFilter === 'custom') {
      if (this.customPoses.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'pose-lib-section';
        sec.innerHTML = `<div class="pose-joint-sub">本機自訂姿勢庫（IndexedDB）</div>`;
        for (const cp of this.customPoses) {
          const item = document.createElement('div');
          item.className = 'custom-pose-card';
          item.innerHTML = `
            ${cp.metadata.thumbnailDataUrl ? `<img class="pose-thumb" src="${cp.metadata.thumbnailDataUrl}" alt="${cp.poseName}" />` : '<div class="pose-thumb pose-thumb-empty">POSE</div>'}
            <div class="custom-pose-info">
              <strong>${cp.metadata.favorite ? '★ ' : ''}${cp.poseName}</strong>
              <span class="pose-joint-sub">${cp.rigId} v${cp.rigVersion}</span>
              <div class="custom-pose-btns">
                <button type="button" class="sub-btn" data-act="apply">套用</button>
                <button type="button" class="sub-btn" data-act="fav">${cp.metadata.favorite ? '取消收藏' : '收藏'}</button>
                <button type="button" class="sub-btn" data-act="dup">複製</button>
                <button type="button" class="sub-btn" data-act="rename">更名</button>
                <button type="button" class="sub-btn sub-btn-warn" data-act="del">刪除</button>
              </div>
            </div>
          `;
          item.querySelector('[data-act="apply"]')!.addEventListener('click', () => {
            this.importJPoseText(JSON.stringify(cp));
          });
          item.querySelector('[data-act="fav"]')!.addEventListener('click', async () => {
            cp.metadata.favorite = !cp.metadata.favorite;
            await this.host.saveCustomPose(cp);
            await this.refreshCustomPoses();
          });
          item.querySelector('[data-act="dup"]')!.addEventListener('click', async () => {
            const copy: JPoseDocument = JSON.parse(JSON.stringify(cp));
            copy.poseId = `jpose-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            copy.poseName = `${cp.poseName}（副本）`;
            await this.host.saveCustomPose(copy);
            await this.refreshCustomPoses();
          });
          item.querySelector('[data-act="rename"]')!.addEventListener('click', async () => {
            const next = window.prompt('重新命名姿勢：', cp.poseName)?.trim();
            if (next) {
              cp.poseName = next.slice(0, 60);
              await this.host.saveCustomPose(cp);
              await this.refreshCustomPoses();
            }
          });
          item.querySelector('[data-act="del"]')!.addEventListener('click', async () => {
            await this.host.deleteCustomPose(cp.poseId);
            await this.refreshCustomPoses();
          });
          sec.append(item);
        }
        this.container.append(sec);
      }
    }

    // Built-in 18+ Full-Body Presets
    if (this.libraryFilter !== 'custom') {
      const list = BUILTIN_POSE_PRESETS.filter(
        (p) => this.libraryFilter === 'all' || p.category === this.libraryFilter
      );
      const grid = document.createElement('div');
      grid.className = 'pose-preset-grid';
      for (const p of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pose-preset-btn';
        b.dataset.presetId = p.id;
        b.innerHTML = `<span class="preset-title">${p.name}</span><span class="preset-desc">${p.description}</span>`;
        b.addEventListener('click', () => this.applyBuiltinPose(p.id));
        grid.append(b);
      }
      this.container.append(grid);
    }

    // Independent Left/Right 10 Hand Gesture Presets
    const handCard = document.createElement('div');
    handCard.className = 'pose-joint-card';
    handCard.innerHTML = `<div class="pose-joint-head"><strong>手勢預設（左右手獨立套用）</strong></div>`;
    for (const hp of BUILTIN_HAND_PRESETS) {
      const r = document.createElement('div');
      r.className = 'hand-preset-row';
      r.innerHTML = `
        <span class="hand-preset-name" title="${hp.description}">${hp.name}</span>
        <div class="hand-preset-btns">
          <button type="button" class="sub-btn" data-side="l">左手</button>
          <button type="button" class="sub-btn" data-side="r">右手</button>
        </div>
      `;
      r.querySelector('[data-side="l"]')!.addEventListener('click', () => this.applyHandPreset('l', hp.id));
      r.querySelector('[data-side="r"]')!.addEventListener('click', () => this.applyHandPreset('r', hp.id));
      handCard.append(r);
    }
    this.container.append(handCard);
  }
}
