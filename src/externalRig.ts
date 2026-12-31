import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clampJointEulerDeg, jointDegToQuaternion } from './rigSchema';
import {
  analyzeExternalModel,
  buildVirtualManifest,
  createExternalPoseDomain,
  type ExternalModelInfo,
  type ExternalModelMeta,
} from './externalModel';
import {
  computeProportionTransforms,
  proportionsAreNeutral,
  type ProportionResult,
} from './externalProportions';
import { ExternalSculptEngine } from './externalSculpt';
import { analyzeRegions as analyzeRegionsImpl, createEmptyCalibration } from './externalRegions';
import type {
  ExternalEditState,
  ExternalMaterialOverride,
  ExternalRootTransform,
  ExternalViewMode,
  PoseDomain,
  TemplateManifest,
} from './types';

export function createEmptyExternalEditState(): ExternalEditState {
  return {
    version: 1,
    proportions: { symmetry: true, values: {} },
    localSculpt: {},
    materials: {},
    calibration: createEmptyCalibration(),
  };
}

export interface ExternalMeasurements {
  heightMeters: number;
  shoulderWidthMeters: number;
  /** Upper + forearm segment length, averaged over both sides. */
  armLengthMeters: number;
  /** Thigh + calf segment length, averaged over both sides. */
  legLengthMeters: number;
  /** Bounding-box top minus the head joint height. */
  headHeightMeters: number;
  boxSize: [number, number, number];
}

interface MaterialPropSnapshot {
  color?: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  opacity?: number;
  transparent?: boolean;
  visible: boolean;
}

export interface MaterialSlot {
  key: string;
  name: string;
  type: string;
  material: THREE.Material;
}

const IDENTITY_TRANSFORM: ExternalRootTransform = {
  position: [0, 0, 0],
  rotationDeg: [0, 0, 0],
  scale: 1,
};

/**
 * Runtime controller for one imported external model. Owns the loaded scene,
 * drives ITS OWN skeleton with the shared PoseDomain math (rest-relative FK),
 * and layers the V2.0 non-destructive edit stack on top:
 *
 *   rest bind data -> proportions (Phase A) -> pose FK -> ground lock
 *   geometry bind positions -> local sculpt (Phase B, mesh level)
 *   material snapshot -> overrides (Phase D)
 *
 * Every layer recomputes from the ORIGINAL bind data; nothing accumulates
 * and the imported binary is never modified. Original materials are
 * preserved through a snapshot table (instances AND property values).
 */
export class ExternalModelController {
  /** Wrapper group carrying the user root transform (position/rotation/scale). */
  readonly root = new THREE.Group();
  readonly sceneRoot: THREE.Object3D;
  readonly info: ExternalModelInfo;
  readonly bonesByName = new Map<string, THREE.Bone>();
  readonly meshes: THREE.Mesh[] = [];
  /** Rebuilt whenever proportions change so pose math follows the edited rig. */
  virtualManifest: TemplateManifest;
  readonly materialSlots: MaterialSlot[] = [];

  private readonly skeletons: THREE.Skeleton[] = [];
  private readonly restPos = new Map<string, THREE.Vector3>();
  private readonly restQuat = new Map<string, THREE.Quaternion>();
  private readonly restScale = new Map<string, THREE.Vector3>();
  private readonly boneParentName = new Map<string, string | null>();
  private restLocalMap: Record<string, [number, number, number]> = {};
  /** Original material assignment per mesh — the ONLY source used to restore. */
  private readonly materialSnapshot = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private readonly materialPropSnapshot = new Map<THREE.Material, MaterialPropSnapshot>();
  private clayMaterial: THREE.MeshStandardMaterial | null = null;
  private wireMaterial: THREE.MeshBasicMaterial | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private currentViewMode: ExternalViewMode = 'original';
  private disposed = false;

  private currentPose: PoseDomain = createExternalPoseDomain();
  private editState: ExternalEditState = createEmptyExternalEditState();
  private propResult: ProportionResult | null = null;
  private sculptEngine: ExternalSculptEngine | null = null;
  private lastRootTransform: ExternalRootTransform = JSON.parse(JSON.stringify(IDENTITY_TRANSFORM));
  private restFootMinY = 0;
  private restBoxMinY = 0;
  private readonly proportionMeasurements: { totalHeight: number; headHeightAboveJoint: number };

  private constructor(sceneRoot: THREE.Object3D, info: ExternalModelInfo) {
    this.sceneRoot = sceneRoot;
    this.info = info;
    this.root.name = `ExternalModel:${info.fileName}`;

    sceneRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        this.meshes.push(mesh);
        if (mesh.material) this.materialSnapshot.set(mesh, mesh.material);
        const skinned = mesh as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh) {
          // Skinned vertices leave the static bounding sphere; never cull.
          mesh.frustumCulled = false;
          if (skinned.skeleton && !this.skeletons.includes(skinned.skeleton)) {
            this.skeletons.push(skinned.skeleton);
          }
        }
      }
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        if (!this.bonesByName.has(bone.name)) this.bonesByName.set(bone.name, bone);
      }
    });

    // Material slots + property snapshots (Phase D restore source).
    const seenMats = new Set<THREE.Material>();
    for (const mat of this.materialSnapshot.values()) {
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (seenMats.has(m)) continue;
        seenMats.add(m);
        const key = `mat-${this.materialSlots.length}`;
        this.materialSlots.push({ key, name: m.name || `材質 ${this.materialSlots.length + 1}`, type: m.type, material: m });
        this.materialPropSnapshot.set(m, snapshotMaterialProps(m));
      }
    }

    for (const [name, bone] of this.bonesByName.entries()) {
      this.restPos.set(name, bone.position.clone());
      this.restQuat.set(name, bone.quaternion.clone());
      this.restScale.set(name, bone.scale.clone());
      this.restLocalMap[name] = [bone.position.x, bone.position.y, bone.position.z];
      const parent = bone.parent;
      this.boneParentName.set(name, parent && (parent as THREE.Bone).isBone ? parent.name : null);
    }

    this.virtualManifest = buildVirtualManifest(info, this.restLocalMap);
    this.root.add(sceneRoot);
    this.root.updateMatrixWorld(true);
    for (const skel of this.skeletons) skel.update();

    // Rest references for ground lock + head-body-ratio computation.
    const box = this.measureWorldBox();
    this.restBoxMinY = box.isEmpty() ? 0 : box.min.y;
    const footY = this.footMinY();
    this.restFootMinY = footY ?? this.restBoxMinY;
    const head = this.bonesByName.get('head');
    let headAbove = 0.24;
    if (head && !box.isEmpty()) {
      const hp = head.getWorldPosition(new THREE.Vector3());
      headAbove = Math.max(0.05, box.max.y - hp.y);
    }
    this.proportionMeasurements = {
      totalHeight: info.heightMeters || (box.isEmpty() ? 0 : box.max.y - box.min.y),
      headHeightAboveJoint: headAbove,
    };
  }

  /**
   * Builds a controller from an already-parsed glTF scene (also used by tests).
   * Analysis runs on the untouched scene so bind-pose checks stay truthful.
   */
  static fromScene(
    sceneRoot: THREE.Object3D,
    meta: ExternalModelMeta & { animationClips?: Array<{ name: string; durationSec: number }> }
  ): ExternalModelController {
    const info = analyzeExternalModel(sceneRoot, meta);
    return new ExternalModelController(sceneRoot, info);
  }

  /**
   * Loads a GLB / glTF payload fully on-device. `resourceUrls` maps sibling
   * file names (buffer/texture files of a multi-file .gltf) to blob URLs.
   */
  static async loadFromBuffer(
    data: ArrayBuffer,
    meta: ExternalModelMeta,
    resourceUrls?: Map<string, string>
  ): Promise<ExternalModelController> {
    const started = performance.now();
    const manager = new THREE.LoadingManager();
    if (resourceUrls && resourceUrls.size > 0) {
      manager.setURLModifier((url) => {
        const base = decodeURIComponent(url.split(/[\\/]/).pop() ?? url);
        return resourceUrls.get(base) ?? resourceUrls.get(url) ?? url;
      });
    }
    const loader = new GLTFLoader(manager);
    const gltf = await loader.parseAsync(data, '');
    const clips = (gltf.animations ?? []).map((a) => ({
      name: a.name || '(未命名片段)',
      durationSec: +a.duration.toFixed(2),
    }));
    const controller = ExternalModelController.fromScene(gltf.scene, {
      ...meta,
      animationClips: clips,
      loadTimeMs: performance.now() - started,
    });
    return controller;
  }

  get viewMode(): ExternalViewMode {
    return this.currentViewMode;
  }

  get pose(): PoseDomain {
    return this.currentPose;
  }

  getEditState(): ExternalEditState {
    return JSON.parse(JSON.stringify(this.editState)) as ExternalEditState;
  }

  get proportionsActive(): boolean {
    return !proportionsAreNeutral(this.editState.proportions.values);
  }

  // ==========================================================================
  // Compose pipeline: rest -> proportions -> pose -> ground
  // ==========================================================================

  /** Applies a PoseDomain to the model's own bones (rest-relative FK). */
  applyPose(pose: PoseDomain): void {
    this.currentPose = pose;
    this.compose();
  }

  /** Replaces the whole edit state and reapplies every edit layer. */
  setEditState(edit: ExternalEditState, opts?: { recomputeNormals?: boolean }): void {
    this.editState = JSON.parse(JSON.stringify(edit)) as ExternalEditState;
    this.compose();
    this.applySculpt(opts?.recomputeNormals ?? true);
    this.applyMaterialOverrides();
  }

  /** Resets proportions / sculpt / materials / calibration back to the original model. */
  resetEdits(): void {
    this.setEditState(createEmptyExternalEditState());
  }

  private compose(): void {
    if (this.disposed) return;
    const pose = this.currentPose;
    const boneInputs = [...this.bonesByName.keys()].map((name) => ({
      name,
      parentName: this.boneParentName.get(name) ?? null,
      restPos: this.restPos.get(name)!,
      restQuat: this.restQuat.get(name)!,
    }));
    const prop = computeProportionTransforms(boneInputs, this.editState.proportions.values, this.proportionMeasurements);
    this.propResult = prop;

    // Pose math must see the proportioned rig: rebuild the virtual manifest
    // and the live rest-position map from the anatomical (pre-compensation)
    // positions whenever they change.
    const anatomicalMap: Record<string, [number, number, number]> = {};
    for (const [name, v] of prop.anatomicalPositions.entries()) anatomicalMap[name] = [v.x, v.y, v.z];
    this.restLocalMap = anatomicalMap;
    this.virtualManifest = buildVirtualManifest(this.info, anatomicalMap);

    for (const [name, bone] of this.bonesByName.entries()) {
      const p = prop.positions.get(name);
      if (p) bone.position.copy(p);
      const q = prop.quaternions.get(name);
      if (q) bone.quaternion.copy(q);
      const s = prop.scales.get(name);
      const rs = this.restScale.get(name);
      if (s) {
        bone.scale.copy(s);
        // Canonical rigs have unit rest scale; multiply it back so models
        // with non-unit rest scale keep their bind proportions at neutral.
        if (rs) bone.scale.multiply(rs);
      }
    }

    const tmpQ = new THREE.Quaternion();
    const rootBone = this.bonesByName.get('Root');
    if (rootBone) {
      if (pose.rootPosition) {
        rootBone.position.x += pose.rootPosition[0];
        rootBone.position.y += pose.rootPosition[1];
        rootBone.position.z += pose.rootPosition[2];
      }
      if (pose.rootRotation) {
        jointDegToQuaternion('Root', pose.rootRotation, this.virtualManifest, tmpQ, this.restLocalMap);
        rootBone.quaternion.multiply(tmpQ);
      }
    }
    const pelvis = this.bonesByName.get('pelvis');
    if (pelvis && pose.pelvisOffset) {
      pelvis.position.x += pose.pelvisOffset[0];
      pelvis.position.y += pose.pelvisOffset[1];
      pelvis.position.z += pose.pelvisOffset[2];
    }

    if (pose.boneRotations) {
      for (const [boneName, rawDeg] of Object.entries(pose.boneRotations)) {
        if (boneName === 'Root') continue;
        const bone = this.bonesByName.get(boneName);
        if (!bone) continue;
        const clamped = clampJointEulerDeg(boneName, rawDeg, pose.mode);
        if (Math.abs(clamped[0]) < 1e-4 && Math.abs(clamped[1]) < 1e-4 && Math.abs(clamped[2]) < 1e-4) continue;
        jointDegToQuaternion(boneName, clamped, this.virtualManifest, tmpQ, this.restLocalMap);
        bone.quaternion.multiply(tmpQ);
      }
    }

    this.sceneRoot.updateMatrixWorld(true);
    for (const skel of this.skeletons) skel.update();
    this.updateGroundLock();
  }

  /**
   * Keeps the feet on the ground plane after proportion/pose changes: the
   * whole model is shifted by the DELTA of the lowest foot joint relative
   * to its rest height, so the neutral state is bit-identical to Phase 1.
   */
  private updateGroundLock(): void {
    const t = this.lastRootTransform;
    this.root.position.set(t.position[0], t.position[1], t.position[2]);
    this.sceneRoot.updateMatrixWorld(true);
    const now = this.footMinY();
    if (now === null) return;
    const expected = this.restFootMinY * t.scale + t.position[1];
    const delta = now - expected;
    if (Math.abs(delta) > 1e-6) {
      this.root.position.y = t.position[1] - delta;
      this.sceneRoot.updateMatrixWorld(true);
      for (const skel of this.skeletons) skel.update();
    }
  }

  private footMinY(): number | null {
    let min: number | null = null;
    const v = new THREE.Vector3();
    for (const name of ['foot_l', 'foot_r', 'ball_l', 'ball_r']) {
      const bone = this.bonesByName.get(name);
      if (!bone) continue;
      bone.getWorldPosition(v);
      if (min === null || v.y < min) min = v.y;
    }
    return min;
  }

  // ==========================================================================
  // Local sculpt (Phase B)
  // ==========================================================================

  private applySculpt(recomputeNormals: boolean): void {
    if (this.disposed) return;
    if (!this.sculptEngine) {
      const skinned = this.meshes.filter((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
      if (skinned.length === 0) return;
      this.sculptEngine = new ExternalSculptEngine(skinned);
    }
    this.sculptEngine.apply(this.editState.localSculpt, this.editState.calibration, recomputeNormals);
  }

  /** Max bind-space displacement (meters) a sculpt param produces — proof no slider is fake. */
  measureSculptDisplacement(key: string, value: number): number {
    if (!this.sculptEngine) {
      const skinned = this.meshes.filter((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
      if (skinned.length === 0) return 0;
      this.sculptEngine = new ExternalSculptEngine(skinned);
    }
    return this.sculptEngine.measureMaxDisplacement(key, value, this.editState.calibration);
  }

  /** Region statistics (Phase C) computed from the model's own skin weights. */
  analyzeRegions() {
    const inputs = this.meshes
      .filter((m) => (m as THREE.SkinnedMesh).isSkinnedMesh)
      .map((m) => {
        const sm = m as THREE.SkinnedMesh;
        return { geometry: sm.geometry, bindMatrix: sm.bindMatrix, skeleton: sm.skeleton! };
      })
      .filter((i) => i.skeleton);
    return analyzeRegionsImpl(inputs, this.editState.calibration);
  }

  // ==========================================================================
  // Materials (Phase D)
  // ==========================================================================

  /** Restores original material instances AND their original property values. */
  restoreOriginalMaterials(): void {
    for (const [mesh, mat] of this.materialSnapshot.entries()) mesh.material = mat;
    for (const [mat, snap] of this.materialPropSnapshot.entries()) writeMaterialProps(mat, snap);
  }

  /** Applies the edit state's material overrides on top of the originals. */
  applyMaterialOverrides(): void {
    this.restoreOriginalMaterials();
    for (const [key, override] of Object.entries(this.editState.materials)) {
      const slot = this.materialSlots.find((s) => s.key === key);
      if (!slot) continue;
      applyMaterialOverride(slot.material, override);
    }
    // When a non-original view mode is active the clay/wire materials are
    // showing; overrides take visual effect when switching back to original.
  }

  // ==========================================================================
  // Transform / view modes / measurements
  // ==========================================================================

  /** Applies the model-level transform (static-mode manipulation / framing). */
  setRootTransform(t: ExternalRootTransform): void {
    this.lastRootTransform = JSON.parse(JSON.stringify(t)) as ExternalRootTransform;
    this.root.position.set(t.position[0], t.position[1], t.position[2]);
    this.root.rotation.set(
      THREE.MathUtils.degToRad(t.rotationDeg[0]),
      THREE.MathUtils.degToRad(t.rotationDeg[1]),
      THREE.MathUtils.degToRad(t.rotationDeg[2])
    );
    this.root.scale.setScalar(Math.max(0.05, t.scale));
    // Re-run ground lock against the new transform (keeps feet planted).
    if (!this.disposed && this.propResult) this.updateGroundLock();
  }

  /**
   * Switches display mode. `original` and `skeleton` restore the EXACT
   * snapshotted material instances — materials are never rebuilt.
   */
  setViewMode(mode: ExternalViewMode): void {
    if (this.disposed) return;
    this.currentViewMode = mode;
    if (mode === 'original' || mode === 'skeleton') {
      this.applyMaterialOverrides();
    } else if (mode === 'clay') {
      if (!this.clayMaterial) {
        this.clayMaterial = new THREE.MeshStandardMaterial({
          color: 0xe9e9e6,
          roughness: 0.92,
          metalness: 0.0,
        });
      }
      for (const mesh of this.meshes) mesh.material = this.clayMaterial;
    } else if (mode === 'wireframe') {
      if (!this.wireMaterial) {
        this.wireMaterial = new THREE.MeshBasicMaterial({ wireframe: true, color: 0x8fb7ff });
      }
      for (const mesh of this.meshes) mesh.material = this.wireMaterial;
    }
    if (mode === 'skeleton') {
      if (!this.skeletonHelper) {
        this.skeletonHelper = new THREE.SkeletonHelper(this.sceneRoot);
        (this.skeletonHelper.material as THREE.LineBasicMaterial).depthTest = false;
        this.skeletonHelper.renderOrder = 999;
        this.root.add(this.skeletonHelper);
      }
      this.skeletonHelper.visible = true;
    } else if (this.skeletonHelper) {
      this.skeletonHelper.visible = false;
    }
    this.sceneRoot.updateMatrixWorld(true);
  }

  getBoneWorldPosition(boneName: string, out = new THREE.Vector3()): THREE.Vector3 | null {
    const bone = this.bonesByName.get(boneName);
    if (!bone) return null;
    return bone.getWorldPosition(out);
  }

  /** Skinning-aware world bounding box of the current (posed/edited) model. */
  measureWorldBox(): THREE.Box3 {
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    this.sceneRoot.updateMatrixWorld(true);
    for (const mesh of this.meshes) {
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && typeof skinned.computeBoundingBox === 'function') {
        skinned.computeBoundingBox();
        if (skinned.boundingBox) {
          tmp.copy(skinned.boundingBox).applyMatrix4(skinned.matrixWorld);
          box.union(tmp);
        }
      } else if (mesh.geometry) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) {
          tmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
          box.union(tmp);
        }
      }
    }
    return box;
  }

  /** World-space bounding box of the posed model (for camera framing). */
  getWorldBox(): THREE.Box3 {
    return this.measureWorldBox();
  }

  /** Acceptance measurements (§19): bbox + joint distances on the live model. */
  measure(): ExternalMeasurements {
    const box = this.measureWorldBox();
    const size = new THREE.Vector3();
    if (!box.isEmpty()) box.getSize(size);
    const wp = (name: string) => this.getBoneWorldPosition(name, new THREE.Vector3());
    const dist = (a: string, b: string) => {
      const pa = wp(a);
      const pb = wp(b);
      return pa && pb ? pa.distanceTo(pb) : 0;
    };
    const shoulderL = wp('upperarm_l');
    const shoulderR = wp('upperarm_r');
    const shoulder = shoulderL && shoulderR ? shoulderL.distanceTo(shoulderR) : 0;
    const armAvg =
      (dist('upperarm_l', 'lowerarm_l') + dist('lowerarm_l', 'hand_l') + dist('upperarm_r', 'lowerarm_r') + dist('lowerarm_r', 'hand_r')) / 2;
    const legAvg =
      (dist('thigh_l', 'calf_l') + dist('calf_l', 'foot_l') + dist('thigh_r', 'calf_r') + dist('calf_r', 'foot_r')) / 2;
    const head = wp('head');
    return {
      heightMeters: box.isEmpty() ? 0 : +(size.y.toFixed(4)),
      shoulderWidthMeters: +shoulder.toFixed(4),
      armLengthMeters: +armAvg.toFixed(4),
      legLengthMeters: +legAvg.toFixed(4),
      headHeightMeters: head && !box.isEmpty() ? +(box.max.y - head.y).toFixed(4) : 0,
      boxSize: [+size.x.toFixed(4), +size.y.toFixed(4), +size.z.toFixed(4)],
    };
  }

  // ==========================================================================
  // Baked GLB export (Phase F)
  // ==========================================================================

  /**
   * Exports the CURRENT state (pose + proportions + sculpt + material
   * overrides) as a self-consistent GLB: the scene is cloned, the clone's
   * skeletons are re-bound at the current transforms (fresh inverse bind
   * matrices), so the exported file's own bind pose IS the edited state.
   * The live model is untouched. This is a baked snapshot, not an editable
   * round-trip format — use .jcharacter to preserve editability.
   */
  async exportBakedGlb(): Promise<ArrayBuffer> {
    const [{ GLTFExporter }, skeletonUtils] = await Promise.all([
      import('three/examples/jsm/exporters/GLTFExporter.js'),
      import('three/examples/jsm/utils/SkeletonUtils.js'),
    ]);
    const cloned = skeletonUtils.clone(this.sceneRoot) as THREE.Object3D;
    cloned.updateMatrixWorld(true);
    cloned.traverse((obj) => {
      const sm = obj as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh && sm.skeleton) {
        sm.frustumCulled = false;
        sm.skeleton.calculateInverses();
        sm.bind(sm.skeleton);
      }
    });
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(cloned, { binary: true });
    if (result instanceof ArrayBuffer) return result;
    return new TextEncoder().encode(JSON.stringify(result)).buffer as ArrayBuffer;
  }

  /** Releases every GPU resource owned by this model. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.removeFromParent();
    if (this.skeletonHelper) {
      this.skeletonHelper.geometry.dispose();
      (this.skeletonHelper.material as THREE.Material).dispose();
      this.skeletonHelper.removeFromParent();
      this.skeletonHelper = null;
    }
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.sceneRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) geometries.add(mesh.geometry);
    });
    for (const mat of this.materialSnapshot.values()) {
      for (const m of Array.isArray(mat) ? mat : [mat]) materials.add(m);
    }
    if (this.clayMaterial) materials.add(this.clayMaterial);
    if (this.wireMaterial) materials.add(this.wireMaterial);
    for (const m of materials) {
      for (const key of Object.keys(m)) {
        const v = (m as unknown as Record<string, unknown>)[key];
        if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
      }
    }
    for (const t of textures) t.dispose();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
    this.clayMaterial = null;
    this.wireMaterial = null;
  }
}

function snapshotMaterialProps(mat: THREE.Material): MaterialPropSnapshot {
  const m = mat as THREE.MeshStandardMaterial;
  const snap: MaterialPropSnapshot = { visible: mat.visible };
  if (m.color) snap.color = m.color.getHex();
  if (typeof m.roughness === 'number') snap.roughness = m.roughness;
  if (typeof m.metalness === 'number') snap.metalness = m.metalness;
  if (m.emissive) snap.emissive = m.emissive.getHex();
  if (typeof m.emissiveIntensity === 'number') snap.emissiveIntensity = m.emissiveIntensity;
  if (typeof m.opacity === 'number') snap.opacity = m.opacity;
  if (typeof m.transparent === 'boolean') snap.transparent = m.transparent;
  return snap;
}

function writeMaterialProps(mat: THREE.Material, snap: MaterialPropSnapshot): void {
  const m = mat as THREE.MeshStandardMaterial;
  mat.visible = snap.visible;
  if (snap.color !== undefined && m.color) m.color.setHex(snap.color);
  if (snap.roughness !== undefined && typeof m.roughness === 'number') m.roughness = snap.roughness;
  if (snap.metalness !== undefined && typeof m.metalness === 'number') m.metalness = snap.metalness;
  if (snap.emissive !== undefined && m.emissive) m.emissive.setHex(snap.emissive);
  if (snap.emissiveIntensity !== undefined && typeof m.emissiveIntensity === 'number') {
    m.emissiveIntensity = snap.emissiveIntensity;
  }
  if (snap.opacity !== undefined && typeof m.opacity === 'number') m.opacity = snap.opacity;
  if (snap.transparent !== undefined && typeof m.transparent === 'boolean') m.transparent = snap.transparent;
  mat.needsUpdate = true;
}

function applyMaterialOverride(mat: THREE.Material, override: ExternalMaterialOverride): void {
  const m = mat as THREE.MeshStandardMaterial;
  if (override.color !== undefined && m.color) m.color.set(override.color);
  if (override.roughness !== undefined && typeof m.roughness === 'number') {
    m.roughness = Math.max(0, Math.min(1, override.roughness));
  }
  if (override.metalness !== undefined && typeof m.metalness === 'number') {
    m.metalness = Math.max(0, Math.min(1, override.metalness));
  }
  if (override.emissiveIntensity !== undefined && typeof m.emissiveIntensity === 'number') {
    m.emissiveIntensity = Math.max(0, override.emissiveIntensity);
  }
  if (override.visible !== undefined) mat.visible = override.visible;
  mat.needsUpdate = true;
}
