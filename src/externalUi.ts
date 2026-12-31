import {
  clampJointEulerDeg,
  getJointsByRegion,
  JOINT_SPEC_BY_BONE,
  mirrorPoseDomain,
  RIG_REGION_LABELS,
  type RigRegionId,
} from './rigSchema';
import {
  applyJPoseToPoseDomain,
  BUILTIN_HAND_PRESETS,
  BUILTIN_POSE_PRESETS,
  exportPoseToJPose,
  parseAndValidateJPose,
} from './posePresets';
import type { ExternalModelInfo } from './externalModel';
import type {
  ExternalRootTransform,
  ExternalViewMode,
  JModelDocument,
  JPoseDocument,
  PoseDomain,
  PoseLimitMode,
  TemplateManifest,
} from './types';

export const EXTERNAL_GRADE_LABELS: Record<ExternalModelInfo['grade'], string> = {
  A: 'A・完全相容',
  B: 'B・部分相容',
  C: 'C・異構骨架',
  D: 'D・無可用骨架（靜態）',
};

export const EXTERNAL_VIEW_MODE_LABELS: Record<ExternalViewMode, string> = {
  original: '原始材質',
  clay: '白模',
  wireframe: '線框',
  skeleton: '骨架',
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

function fmtInt(n: number): string {
  return n.toLocaleString('en-US');
}

function downloadTextFile(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ============================================================================
// Model info + view modes + root transform + external character library
// ============================================================================

export interface ExternalInfoHost {
  getCharacterName: () => string;
  getInfo: () => ExternalModelInfo;
  getViewMode: () => ExternalViewMode;
  setViewMode: (mode: ExternalViewMode) => void;
  getRootTransform: () => ExternalRootTransform;
  setRootTransform: (t: ExternalRootTransform) => void;
  exportBackup: () => void;
  exitToNative: () => void;
  listExternalCharacters: () => Promise<JModelDocument[]>;
  getActiveCharacterId: () => string;
  loadCharacter: (characterId: string) => Promise<void>;
  duplicateCharacter: (characterId: string) => Promise<void>;
  deleteCharacter: (characterId: string) => Promise<void>;
  renameCharacter: (characterId: string, name: string) => Promise<void>;
  showBanner: (msg: string, isError: boolean) => void;
}

export class ExternalInfoPanel {
  private readonly container: HTMLElement;
  private readonly host: ExternalInfoHost;
  private characters: JModelDocument[] = [];

  constructor(container: HTMLElement, host: ExternalInfoHost) {
    this.container = container;
    this.host = host;
    this.render();
    void this.refreshLibrary();
  }

  async refreshLibrary(): Promise<void> {
    this.characters = await this.host.listExternalCharacters();
    this.render();
  }

  render(): void {
    const info = this.host.getInfo();
    const viewMode = this.host.getViewMode();
    const t = this.host.getRootTransform();
    const poseText = info.poseCapable ? '可用' : '不可用';
    const activeId = this.host.getActiveCharacterId();

    const rows: Array<[string, string]> = [
      ['角色名稱', this.host.getCharacterName()],
      ['模型來源', '外部匯入'],
      ['檔案格式', info.format],
      ['檔案名稱', info.fileName],
      ['三角面數', fmtInt(info.triangleCount)],
      ['頂點數', fmtInt(info.vertexCount)],
      ['網格數量', fmtInt(info.meshCount)],
      ['骨骼數量', fmtInt(info.boneCount)],
      ['材質數量', fmtInt(info.materialCount)],
      ['貼圖數量', fmtInt(info.textureCount)],
      ['模型尺寸', `${info.sizeMeters[0]} × ${info.sizeMeters[1]} × ${info.sizeMeters[2]} m`],
      ['骨架相容性', EXTERNAL_GRADE_LABELS[info.grade]],
      ['姿勢控制', poseText],
      ['塑形控制', '不可用（外部模型無 J-Genesis 塑形資料）'],
      ['Morph Targets', info.morphTargetCount > 0 ? `${info.morphTargetCount} 組` : '無'],
      ['內嵌動畫', info.animationClips.length > 0 ? `${info.animationClips.length} 段（播放功能列二期）` : '無'],
      ['綁定檢核', info.ibmPresent ? `IBM 存在，最大偏差 ${info.ibmMaxDeviationMm ?? '?'} mm` : '無 IBM'],
      ['載入時間', `${fmtInt(info.loadTimeMs)} ms`],
    ];

    this.container.innerHTML = `
      <section class="ext-section">
        <h3 class="ext-title">模型資訊</h3>
        <table class="ext-info-table"><tbody>
          ${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}
        </tbody></table>
        <ul class="ext-reasons">
          ${info.gradeReasons.map((r) => `<li>${r}</li>`).join('')}
        </ul>
      </section>
      <section class="ext-section">
        <h3 class="ext-title">檢視模式</h3>
        <div class="ext-seg" role="group" aria-label="外部模型檢視模式">
          ${(Object.keys(EXTERNAL_VIEW_MODE_LABELS) as ExternalViewMode[])
            .map(
              (m) =>
                `<button type="button" class="chip-btn${m === viewMode ? ' active' : ''}" data-view="${m}">${EXTERNAL_VIEW_MODE_LABELS[m]}</button>`
            )
            .join('')}
        </div>
        <p class="ext-note">切回「原始材質」會以匯入時的材質快照逐一還原，不重建、不改色。</p>
      </section>
      <section class="ext-section">
        <h3 class="ext-title">模型位置（整體）</h3>
        ${this.sliderRow('旋轉 Y', 'rotY', t.rotationDeg[1], -180, 180, 1, '°')}
        ${this.sliderRow('縮放', 'scale', Math.round(t.scale * 100), 20, 300, 1, '%')}
        ${this.sliderRow('高度位移', 'posY', t.position[1], -1, 2, 0.01, ' m')}
        <div class="ext-btn-row">
          <button type="button" class="sub-btn" data-act="reset-transform">重置位置</button>
        </div>
      </section>
      <section class="ext-section">
        <h3 class="ext-title">外部角色庫</h3>
        <div class="ext-lib-list">
          ${
            this.characters.length === 0
              ? '<div class="ext-note">尚無外部角色。</div>'
              : this.characters
                  .map((c) => {
                    const isActive = c.characterId === activeId;
                    return `
                    <div class="ext-lib-card${isActive ? ' active' : ''}">
                      ${
                        c.thumbnailDataUrl
                          ? `<img class="pose-thumb" src="${c.thumbnailDataUrl}" alt="">`
                          : '<div class="pose-thumb pose-thumb-empty">無縮圖</div>'
                      }
                      <div class="custom-pose-info">
                        <strong>${c.characterName}</strong>
                        <span>${c.source ? EXTERNAL_GRADE_LABELS[c.source.grade] : ''}｜${c.source ? fmtInt(c.source.triangleCount) : 0} 面</span>
                      </div>
                      <div class="custom-pose-btns">
                        <button type="button" class="sub-btn" data-lib="load" data-id="${c.characterId}" ${isActive ? 'disabled' : ''}>載入</button>
                        <button type="button" class="sub-btn" data-lib="rename" data-id="${c.characterId}">改名</button>
                        <button type="button" class="sub-btn" data-lib="dup" data-id="${c.characterId}">複製</button>
                        <button type="button" class="sub-btn sub-btn-warn" data-lib="del" data-id="${c.characterId}">刪除</button>
                      </div>
                    </div>`;
                  })
                  .join('')
          }
        </div>
      </section>
      <section class="ext-section">
        <div class="ext-btn-row">
          <button type="button" class="sub-btn" data-act="export-backup">匯出原始模型備份</button>
          <button type="button" class="sub-btn sub-btn-warn" data-act="exit">回到內建角色</button>
        </div>
      </section>
    `;

    this.container.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.host.setViewMode(btn.dataset.view as ExternalViewMode);
        this.render();
      });
    });
    this.container.querySelectorAll<HTMLInputElement>('[data-transform]').forEach((input) => {
      input.addEventListener('input', () => {
        const cur = this.host.getRootTransform();
        const key = input.dataset.transform;
        const val = Number(input.value);
        if (key === 'rotY') cur.rotationDeg = [cur.rotationDeg[0], val, cur.rotationDeg[2]];
        if (key === 'scale') cur.scale = val / 100;
        if (key === 'posY') cur.position = [cur.position[0], val, cur.position[2]];
        this.host.setRootTransform(cur);
        const numEl = this.container.querySelector<HTMLInputElement>(`[data-transform-num="${key}"]`);
        if (numEl) numEl.value = input.value;
      });
    });
    this.container.querySelector('[data-act="reset-transform"]')?.addEventListener('click', () => {
      this.host.setRootTransform({ position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 });
      this.render();
    });
    this.container.querySelector('[data-act="export-backup"]')?.addEventListener('click', () => this.host.exportBackup());
    this.container.querySelector('[data-act="exit"]')?.addEventListener('click', () => this.host.exitToNative());
    this.container.querySelectorAll<HTMLButtonElement>('[data-lib]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id!;
        const action = btn.dataset.lib;
        if (action === 'load') await this.host.loadCharacter(id);
        if (action === 'dup') {
          await this.host.duplicateCharacter(id);
          await this.refreshLibrary();
        }
        if (action === 'del') {
          await this.host.deleteCharacter(id);
          await this.refreshLibrary();
        }
        if (action === 'rename') {
          const card = this.characters.find((c) => c.characterId === id);
          const next = window.prompt('輸入新的角色名稱', card?.characterName ?? '');
          if (next && next.trim()) {
            await this.host.renameCharacter(id, next.trim().slice(0, 80));
            await this.refreshLibrary();
          }
        }
      });
    });
  }

  private sliderRow(
    label: string,
    key: string,
    value: number,
    min: number,
    max: number,
    step: number,
    unit: string
  ): string {
    return `
      <div class="pose-axis-row">
        <div class="pose-axis-top"><span>${label}</span>
          <span class="pose-axis-inputs">
            <input type="number" class="control-number" data-transform-num="${key}" value="${value}" min="${min}" max="${max}" step="${step}">
            <span class="control-unit">${unit}</span>
          </span>
        </div>
        <input type="range" class="control-slider" data-transform="${key}" value="${value}" min="${min}" max="${max}" step="${step}">
      </div>`;
  }
}

// ============================================================================
// Pose panel for pose-capable external models (FK + pose library + hands)
// ============================================================================

export interface ExternalPoseHost {
  getPose: () => PoseDomain;
  getInfo: () => ExternalModelInfo;
  getVirtualManifest: () => TemplateManifest;
  getCharacterName: () => string;
  mutate: (mutator: (pose: PoseDomain) => void, recordHistory: boolean, label?: string) => void;
  beginTransaction: (label: string) => void;
  commitTransaction: () => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  captureThumbnail: () => string;
  saveCustomPose: (pose: JPoseDocument) => Promise<JPoseDocument>;
  listCustomPoses: () => Promise<JPoseDocument[]>;
  deleteCustomPose: (poseId: string) => Promise<void>;
  showBanner: (msg: string, isError: boolean) => void;
}

export class ExternalPosePanel {
  private readonly container: HTMLElement;
  private readonly host: ExternalPoseHost;
  private activeTab: 'fk' | 'library' | 'hands' = 'fk';
  private activeRegion: RigRegionId = 'headNeck';
  private selectedBone = 'head';
  private customPoses: JPoseDocument[] = [];

  constructor(container: HTMLElement, host: ExternalPoseHost) {
    this.container = container;
    this.host = host;
    this.render();
    void this.refreshCustomPoses();
  }

  private availableBones(): Set<string> {
    return new Set(this.host.getInfo().joints.map((j) => j.name));
  }

  async refreshCustomPoses(): Promise<void> {
    this.customPoses = await this.host.listCustomPoses();
    if (this.activeTab === 'library') this.render();
  }

  /** Applies a built-in full-body pose preset, filtered to bones this model has. */
  applyBuiltinPoseById(presetId: string): boolean {
    const preset = BUILTIN_POSE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return false;
    const avail = this.availableBones();
    const heightScale = this.host.getInfo().heightMeters / 1.74;
    this.host.mutate((pose) => {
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
      const locks = pose.jointLocks ?? {};
      const nextRot: Record<string, [number, number, number]> = {};
      if (pose.boneRotations) {
        for (const [b, v] of Object.entries(pose.boneRotations)) if (locks[b]) nextRot[b] = [...v];
      }
      if (preset.pose.boneRotations) {
        for (const [b, deg] of Object.entries(preset.pose.boneRotations)) {
          if (locks[b] || !avail.has(b)) continue;
          nextRot[b] = clampJointEulerDeg(b, deg, nextMode);
        }
      }
      pose.boneRotations = nextRot;
    }, true, `套用姿勢：${preset.name}`);
    return true;
  }

  /** Applies a built-in hand preset to one side, filtered to available bones. */
  applyHandPresetById(side: 'l' | 'r', presetId: string): boolean {
    const preset = BUILTIN_HAND_PRESETS.find((h) => h.id === presetId);
    if (!preset) return false;
    const map = preset.build(side);
    const avail = this.availableBones();
    this.host.mutate((pose) => {
      if (!pose.boneRotations) pose.boneRotations = {};
      const locks = pose.jointLocks ?? {};
      for (const [b, deg] of Object.entries(map)) {
        if (locks[b] || !avail.has(b)) continue;
        pose.boneRotations[b] = clampJointEulerDeg(b, deg, pose.mode);
      }
    }, true, `套用${side === 'l' ? '左' : '右'}手勢：${preset.name}`);
    return true;
  }

  render(): void {
    const info = this.host.getInfo();
    const avail = this.availableBones();
    if (!avail.has(this.selectedBone)) {
      const first = REGION_ORDER.flatMap((r) => getJointsByRegion(r)).find((s) => avail.has(s.bone));
      if (first) {
        this.selectedBone = first.bone;
        this.activeRegion = first.region;
      }
    }
    const tabs: Array<[string, string]> = [
      ['fk', '關節 FK'],
      ['library', '姿勢庫'],
      ['hands', '手勢'],
    ];
    let body = '';
    if (this.activeTab === 'fk') body = this.renderFk(avail);
    else if (this.activeTab === 'library') body = this.renderLibrary();
    else body = this.renderHands(avail);

    this.container.innerHTML = `
      <div class="pose-subtabs" role="tablist" aria-label="外部模型姿勢編輯">
        ${tabs.map(([id, label]) => `<button type="button" class="chip-btn${this.activeTab === id ? ' active' : ''}" data-tab="${id}">${label}</button>`).join('')}
        <span class="ext-pose-badge">${EXTERNAL_GRADE_LABELS[info.grade]}</span>
      </div>
      ${body}
    `;
    this.bindCommon();
    if (this.activeTab === 'fk') this.bindFk(avail);
    if (this.activeTab === 'library') this.bindLibrary();
    if (this.activeTab === 'hands') this.bindHands();
  }

  private renderFk(avail: Set<string>): string {
    const pose = this.host.getPose();
    const regions = REGION_ORDER.filter((r) => getJointsByRegion(r).some((s) => avail.has(s.bone)));
    if (!regions.includes(this.activeRegion)) this.activeRegion = regions[0] ?? 'root';
    const bones = getJointsByRegion(this.activeRegion).filter((s) => avail.has(s.bone));
    const spec = JOINT_SPEC_BY_BONE.get(this.selectedBone);
    const mode = pose.mode;
    const curDeg = this.selectedBone === 'Root'
      ? (pose.rootRotation ?? [0, 0, 0])
      : (pose.boneRotations?.[this.selectedBone] ?? [0, 0, 0]);
    const locked = Boolean(pose.jointLocks?.[this.selectedBone]);

    const axisRow = (axisIdx: 0 | 1 | 2) => {
      if (!spec) return '';
      const enabled = spec.dof[axisIdx];
      const [lo, hi] = spec.limits[mode][axisIdx === 0 ? 'x' : axisIdx === 1 ? 'y' : 'z'];
      return `
        <div class="pose-axis-row">
          <div class="pose-axis-top"><span>${spec.axisLabels[axisIdx] || `軸 ${axisIdx}`}</span>
            <span class="pose-axis-inputs">
              <input type="number" class="control-number" data-axis-num="${axisIdx}" value="${curDeg[axisIdx]}" min="${lo}" max="${hi}" step="1" ${enabled && !locked ? '' : 'disabled'}>
              <span class="control-unit">°</span>
            </span>
          </div>
          <input type="range" class="control-slider" data-axis="${axisIdx}" value="${curDeg[axisIdx]}" min="${lo}" max="${hi}" step="1" ${enabled && !locked ? '' : 'disabled'}>
          <div class="pose-rom-hint">範圍 ${lo}° ~ ${hi}°</div>
        </div>`;
    };

    const posRow = (label: string, key: 'rootPosition' | 'pelvisOffset', idx: 0 | 1 | 2) => {
      const val = (pose[key] ?? [0, 0, 0])[idx];
      return `
        <div class="pose-axis-row">
          <div class="pose-axis-top"><span>${label}</span>
            <span class="pose-axis-inputs">
              <input type="number" class="control-number" data-pos-num="${key}:${idx}" value="${val}" min="-1.5" max="1.5" step="0.01">
              <span class="control-unit">m</span>
            </span>
          </div>
          <input type="range" class="control-slider" data-pos="${key}:${idx}" value="${val}" min="-1.5" max="1.5" step="0.01">
        </div>`;
    };

    return `
      <div class="pose-mode-row">
        ${(['realistic', 'stylized', 'free'] as PoseLimitMode[])
          .map(
            (m) =>
              `<button type="button" class="chip-btn${mode === m ? ' active' : ''}" data-mode="${m}">${
                m === 'realistic' ? '真實' : m === 'stylized' ? '風格化' : '自由'
              }</button>`
          )
          .join('')}
        <label class="pose-toggle"><input type="checkbox" id="ext-symmetry" ${pose.symmetryEnabled ? 'checked' : ''}> 左右對稱編輯</label>
      </div>
      <div class="pose-mode-row">
        <button type="button" class="sub-btn" data-act="mirror">左右鏡像</button>
        <button type="button" class="sub-btn" data-act="reset-pose">重置姿勢</button>
        <button type="button" class="sub-btn" data-act="undo" ${this.host.canUndo() ? '' : 'disabled'}>復原</button>
        <button type="button" class="sub-btn" data-act="redo" ${this.host.canRedo() ? '' : 'disabled'}>重做</button>
      </div>
      <div class="pose-bone-grid" role="group" aria-label="關節分區">
        ${regions.map((r) => `<button type="button" class="pose-bone-chip${r === this.activeRegion ? ' active' : ''}" data-region="${r}">${RIG_REGION_LABELS[r]}</button>`).join('')}
      </div>
      <div class="pose-bone-grid">
        ${bones
          .map((s) => {
            const mod = pose.boneRotations?.[s.bone]?.some((v) => Math.abs(v) > 1e-4);
            return `<button type="button" class="pose-bone-chip${s.bone === this.selectedBone ? ' active' : ''}${mod ? ' modified' : ''}" data-bone="${s.bone}">${s.label}</button>`;
          })
          .join('')}
      </div>
      ${
        spec
          ? `<div class="pose-joint-card">
              <div class="pose-joint-head"><strong>${spec.label}</strong><span class="pose-joint-sub">${spec.bone}</span>
                <span class="pose-joint-actions">
                  <button type="button" class="sub-btn" data-act="lock">${locked ? '解除鎖定' : '鎖定'}</button>
                  <button type="button" class="sub-btn" data-act="zero-bone">歸零</button>
                </span>
              </div>
              ${axisRow(0)}${axisRow(1)}${axisRow(2)}
            </div>`
          : ''
      }
      <div class="pose-joint-card">
        <div class="pose-joint-head"><strong>全身與骨盆位移</strong></div>
        ${posRow('根節點 X（左右）', 'rootPosition', 0)}
        ${posRow('根節點 Y（高度）', 'rootPosition', 1)}
        ${posRow('根節點 Z（前後）', 'rootPosition', 2)}
        ${posRow('骨盆 Y（蹲伏）', 'pelvisOffset', 1)}
      </div>
      <p class="ext-note">IK 拖曳與手掌碰撞求解為內建人體專用，外部模型本期提供 FK 控制（二期評估）。</p>
    `;
  }

  private renderLibrary(): string {
    return `
      <div class="pose-preset-grid">
        ${BUILTIN_POSE_PRESETS.map(
          (p) => `<button type="button" class="pose-preset-btn" data-preset="${p.id}"><span class="preset-title">${p.name}</span><span class="preset-desc">${p.description}</span></button>`
        ).join('')}
      </div>
      <div class="pose-lib-section">
        <h4>自訂姿勢（與內建角色共用姿勢庫）</h4>
        <div class="input-with-btn">
          <input type="text" class="text-input" id="ext-pose-name" placeholder="姿勢名稱" maxlength="80">
          <button type="button" class="btn-primary" data-act="save-pose">儲存目前姿勢</button>
        </div>
        <div class="ext-lib-list">
          ${
            this.customPoses.length === 0
              ? '<div class="ext-note">尚無自訂姿勢。</div>'
              : this.customPoses
                  .map(
                    (p) => `
                    <div class="custom-pose-card">
                      ${p.metadata.thumbnailDataUrl ? `<img class="pose-thumb" src="${p.metadata.thumbnailDataUrl}" alt="">` : '<div class="pose-thumb pose-thumb-empty">無縮圖</div>'}
                      <div class="custom-pose-info"><strong>${p.poseName}</strong><span>${p.metadata.updatedAt?.slice(0, 10) ?? ''}</span></div>
                      <div class="custom-pose-btns">
                        <button type="button" class="sub-btn" data-custom="${p.poseId}">套用</button>
                        <button type="button" class="sub-btn sub-btn-warn" data-custom-del="${p.poseId}">刪除</button>
                      </div>
                    </div>`
                  )
                  .join('')
          }
        </div>
      </div>
      <div class="pose-lib-section">
        <h4>.jpose 檔案</h4>
        <div class="ext-btn-row">
          <button type="button" class="sub-btn" data-act="export-jpose">匯出 .jpose</button>
          <button type="button" class="sub-btn" data-act="import-jpose">匯入 .jpose</button>
          <input type="file" id="ext-jpose-input" accept=".jpose,.json" hidden>
        </div>
      </div>
    `;
  }

  private renderHands(avail: Set<string>): string {
    const sideBlock = (side: 'l' | 'r', label: string) => {
      const hasHand = avail.has(`hand_${side}`);
      return `
        <div class="pose-lib-section">
          <h4>${label}</h4>
          ${
            hasHand
              ? `<div class="hand-preset-btns">${BUILTIN_HAND_PRESETS.map(
                  (h) => `<button type="button" class="pose-preset-btn" data-hand="${side}:${h.id}"><span class="hand-preset-name">${h.name}</span></button>`
                ).join('')}</div>`
              : '<div class="ext-note">此模型缺少手掌骨骼，手勢停用。</div>'
          }
        </div>`;
    };
    return sideBlock('l', '左手') + sideBlock('r', '右手');
  }

  private bindCommon(): void {
    this.container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as 'fk' | 'library' | 'hands';
        this.render();
      });
    });
  }

  private setBoneDeg(bone: string, deg: [number, number, number], record: boolean): void {
    const spec = JOINT_SPEC_BY_BONE.get(bone);
    if (!spec) return;
    this.host.mutate((pose) => {
      if (pose.jointLocks?.[bone]) return;
      const clamped = clampJointEulerDeg(bone, deg, pose.mode);
      if (bone === 'Root') {
        pose.rootRotation = clamped;
      } else {
        if (!pose.boneRotations) pose.boneRotations = {};
        pose.boneRotations[bone] = clamped;
        if (pose.symmetryEnabled && spec.mirrorBone !== bone && !pose.jointLocks?.[spec.mirrorBone]) {
          const avail = this.availableBones();
          if (avail.has(spec.mirrorBone)) {
            const [sx, sy, sz] = spec.mirrorSign;
            pose.boneRotations[spec.mirrorBone] = clampJointEulerDeg(
              spec.mirrorBone,
              [clamped[0] * sx, clamped[1] * sy, clamped[2] * sz],
              pose.mode
            );
          }
        }
      }
    }, record, `旋轉關節：${spec.label}`);
  }

  private bindFk(avail: Set<string>): void {
    const q = <T extends Element>(sel: string) => this.container.querySelectorAll<T>(sel);
    q<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode as PoseLimitMode;
        this.host.mutate((pose) => {
          pose.mode = m;
          if (pose.boneRotations) {
            for (const [b, deg] of Object.entries(pose.boneRotations)) {
              pose.boneRotations[b] = clampJointEulerDeg(b, deg, m);
            }
          }
        }, true, '切換姿勢限制模式');
        this.render();
      });
    });
    this.container.querySelector<HTMLInputElement>('#ext-symmetry')?.addEventListener('change', (ev) => {
      const checked = (ev.target as HTMLInputElement).checked;
      this.host.mutate((pose) => {
        pose.symmetryEnabled = checked;
      }, true, '切換左右對稱編輯');
    });
    q<HTMLButtonElement>('[data-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeRegion = btn.dataset.region as RigRegionId;
        const first = getJointsByRegion(this.activeRegion).find((s) => avail.has(s.bone));
        if (first) this.selectedBone = first.bone;
        this.render();
      });
    });
    q<HTMLButtonElement>('[data-bone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedBone = btn.dataset.bone!;
        this.render();
      });
    });
    q<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'mirror') {
          this.host.mutate((pose) => {
            const mirrored = mirrorPoseDomain(pose);
            pose.boneRotations = mirrored.boneRotations;
            pose.rootPosition = mirrored.rootPosition;
            pose.rootRotation = mirrored.rootRotation;
            pose.pelvisOffset = mirrored.pelvisOffset;
          }, true, '左右鏡像姿勢');
          this.render();
        } else if (act === 'reset-pose') {
          this.host.mutate((pose) => {
            pose.boneRotations = {};
            pose.rootPosition = [0, 0, 0];
            pose.rootRotation = [0, 0, 0];
            pose.pelvisOffset = [0, 0, 0];
          }, true, '重置姿勢');
          this.render();
        } else if (act === 'undo') {
          if (this.host.undo()) this.render();
        } else if (act === 'redo') {
          if (this.host.redo()) this.render();
        } else if (act === 'lock') {
          const bone = this.selectedBone;
          this.host.mutate((pose) => {
            if (!pose.jointLocks) pose.jointLocks = {};
            pose.jointLocks[bone] = !pose.jointLocks[bone];
          }, true, '切換關節鎖定');
          this.render();
        } else if (act === 'zero-bone') {
          this.setBoneDeg(this.selectedBone, [0, 0, 0], true);
          this.render();
        }
      });
    });

    const bone = this.selectedBone;
    q<HTMLInputElement>('[data-axis]').forEach((input) => {
      const idx = Number(input.dataset.axis) as 0 | 1 | 2;
      input.addEventListener('pointerdown', () => this.host.beginTransaction(`旋轉關節：${bone}`));
      input.addEventListener('input', () => {
        const pose = this.host.getPose();
        const cur: [number, number, number] =
          bone === 'Root' ? [...(pose.rootRotation ?? [0, 0, 0])] : [...(pose.boneRotations?.[bone] ?? [0, 0, 0])];
        cur[idx] = Number(input.value);
        this.setBoneDeg(bone, cur, false);
        const numEl = this.container.querySelector<HTMLInputElement>(`[data-axis-num="${idx}"]`);
        if (numEl) numEl.value = input.value;
      });
      input.addEventListener('change', () => {
        this.host.commitTransaction();
        this.render();
      });
    });
    q<HTMLInputElement>('[data-axis-num]').forEach((input) => {
      const idx = Number(input.dataset.axisNum) as 0 | 1 | 2;
      input.addEventListener('change', () => {
        const pose = this.host.getPose();
        const cur: [number, number, number] =
          bone === 'Root' ? [...(pose.rootRotation ?? [0, 0, 0])] : [...(pose.boneRotations?.[bone] ?? [0, 0, 0])];
        cur[idx] = Number(input.value);
        this.setBoneDeg(bone, cur, true);
        this.render();
      });
    });
    // Position sliders carry their own key in dataset; bind directly:
    q<HTMLInputElement>('[data-pos]').forEach((input) => {
      const [key, idxStr] = (input.dataset.pos ?? '').split(':');
      const idx = Number(idxStr) as 0 | 1 | 2;
      input.addEventListener('pointerdown', () => this.host.beginTransaction('調整位移'));
      input.addEventListener('change', () => {
        this.host.commitTransaction();
        this.render();
      });
      input.addEventListener('input', () => {
        this.host.mutate((pose) => {
          const arr = [...((pose[key as 'rootPosition' | 'pelvisOffset'] ?? [0, 0, 0]) as [number, number, number])] as [number, number, number];
          arr[idx] = Number(input.value);
          if (key === 'rootPosition') pose.rootPosition = arr;
          else pose.pelvisOffset = arr;
        }, false);
      });
    });
    q<HTMLInputElement>('[data-pos-num]').forEach((input) => {
      const [key, idxStr] = (input.dataset.posNum ?? '').split(':');
      const idx = Number(idxStr) as 0 | 1 | 2;
      input.addEventListener('change', () => {
        this.host.mutate((pose) => {
          const arr = [...((pose[key as 'rootPosition' | 'pelvisOffset'] ?? [0, 0, 0]) as [number, number, number])] as [number, number, number];
          arr[idx] = Number(input.value);
          if (key === 'rootPosition') pose.rootPosition = arr;
          else pose.pelvisOffset = arr;
        }, true, '調整位移');
        this.render();
      });
    });
  }

  private bindLibrary(): void {
    this.container.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = BUILTIN_POSE_PRESETS.find((p) => p.id === btn.dataset.preset);
        if (!preset) return;
        if (this.applyBuiltinPoseById(preset.id)) {
          this.host.showBanner(`已套用姿勢「${preset.name}」。`, false);
        }
      });
    });
    this.container.querySelector('[data-act="save-pose"]')?.addEventListener('click', async () => {
      const nameInput = this.container.querySelector<HTMLInputElement>('#ext-pose-name');
      const name = nameInput?.value.trim() || `${this.host.getCharacterName()} 姿勢`;
      const jpose = exportPoseToJPose(this.host.getPose(), name, this.host.getVirtualManifest(), {
        category: 'custom',
        thumbnailDataUrl: this.host.captureThumbnail() || undefined,
      });
      await this.host.saveCustomPose(jpose);
      await this.refreshCustomPoses();
      this.host.showBanner(`已儲存自訂姿勢「${name}」。`, false);
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-custom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const jpose = this.customPoses.find((p) => p.poseId === btn.dataset.custom);
        if (!jpose) return;
        const { pose: next, skippedBones } = applyJPoseToPoseDomain(
          this.host.getPose(),
          jpose,
          this.host.getVirtualManifest()
        );
        this.host.mutate((pose) => {
          pose.boneRotations = next.boneRotations;
          pose.rootPosition = next.rootPosition;
          pose.rootRotation = next.rootRotation;
          pose.pelvisOffset = next.pelvisOffset;
        }, true, `套用姿勢：${jpose.poseName}`);
        this.host.showBanner(
          skippedBones.length > 0
            ? `已套用「${jpose.poseName}」，${skippedBones.length} 根骨骼在此模型不存在，已略過。`
            : `已套用姿勢「${jpose.poseName}」。`,
          false
        );
      });
    });
    this.container.querySelectorAll<HTMLButtonElement>('[data-custom-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await this.host.deleteCustomPose(btn.dataset.customDel!);
        await this.refreshCustomPoses();
      });
    });
    this.container.querySelector('[data-act="export-jpose"]')?.addEventListener('click', () => {
      const name = `${this.host.getCharacterName()} 姿勢`;
      const jpose = exportPoseToJPose(this.host.getPose(), name, this.host.getVirtualManifest(), { category: 'custom' });
      downloadTextFile(`${name}.jpose.json`, JSON.stringify(jpose, null, 2));
    });
    const fileInput = this.container.querySelector<HTMLInputElement>('#ext-jpose-input');
    this.container.querySelector('[data-act="import-jpose"]')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const text = await file.text();
      const parsed = parseAndValidateJPose(text);
      if (!parsed.ok) {
        this.host.showBanner(`.jpose 匯入失敗：${parsed.error}`, true);
        return;
      }
      const { pose: next, skippedBones } = applyJPoseToPoseDomain(
        this.host.getPose(),
        parsed.data,
        this.host.getVirtualManifest()
      );
      this.host.mutate((pose) => {
        pose.boneRotations = next.boneRotations;
        pose.rootPosition = next.rootPosition;
        pose.rootRotation = next.rootRotation;
        pose.pelvisOffset = next.pelvisOffset;
      }, true, `匯入姿勢：${parsed.data.poseName}`);
      this.host.showBanner(
        skippedBones.length > 0
          ? `已匯入「${parsed.data.poseName}」，略過 ${skippedBones.length} 根不存在的骨骼。`
          : `已匯入姿勢「${parsed.data.poseName}」。`,
        false
      );
    });
  }

  private bindHands(): void {
    this.container.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [side, presetId] = (btn.dataset.hand ?? '').split(':') as ['l' | 'r', string];
        this.applyHandPresetById(side, presetId);
      });
    });
  }
}
