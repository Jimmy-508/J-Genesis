import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clampJointEulerDeg, jointDegToQuaternion } from './rigSchema';
import {
  analyzeExternalModel,
  buildVirtualManifest,
  type ExternalModelInfo,
  type ExternalModelMeta,
} from './externalModel';
import type {
  ExternalRootTransform,
  ExternalViewMode,
  PoseDomain,
  TemplateManifest,
} from './types';

/**
 * Runtime controller for one imported external model. Owns the loaded scene,
 * drives ITS OWN skeleton with the shared PoseDomain math (rest-relative FK
 * via jointDegToQuaternion fed with a virtual manifest built from the model's
 * own rest positions), preserves original materials byte-for-byte through a
 * snapshot table, and disposes every GPU resource on teardown.
 */
export class ExternalModelController {
  /** Wrapper group carrying the user root transform (position/rotation/scale). */
  readonly root = new THREE.Group();
  readonly sceneRoot: THREE.Object3D;
  readonly info: ExternalModelInfo;
  readonly bonesByName = new Map<string, THREE.Bone>();
  readonly meshes: THREE.Mesh[] = [];
  readonly virtualManifest: TemplateManifest;

  private readonly skeletons: THREE.Skeleton[] = [];
  private readonly restPos = new Map<string, THREE.Vector3>();
  private readonly restQuat = new Map<string, THREE.Quaternion>();
  private readonly restScale = new Map<string, THREE.Vector3>();
  private readonly restLocalMap: Record<string, [number, number, number]> = {};
  /** Original material assignment per mesh — the ONLY source used to restore. */
  private readonly materialSnapshot = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private clayMaterial: THREE.MeshStandardMaterial | null = null;
  private wireMaterial: THREE.MeshBasicMaterial | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private currentViewMode: ExternalViewMode = 'original';
  private disposed = false;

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

    for (const [name, bone] of this.bonesByName.entries()) {
      this.restPos.set(name, bone.position.clone());
      this.restQuat.set(name, bone.quaternion.clone());
      this.restScale.set(name, bone.scale.clone());
      this.restLocalMap[name] = [bone.position.x, bone.position.y, bone.position.z];
    }

    this.virtualManifest = buildVirtualManifest(info, this.restLocalMap);
    this.root.add(sceneRoot);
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

  /**
   * Applies a PoseDomain to the model's own bones. FK only in Phase 1:
   * rotations are rest-relative, clamped by the shared anatomical limits, and
   * finger bases come from the model's own rest positions via the virtual
   * manifest. Bones absent from the model are skipped (the UI disables them).
   */
  applyPose(pose: PoseDomain): void {
    if (this.disposed) return;
    const tmpQ = new THREE.Quaternion();
    for (const [name, bone] of this.bonesByName.entries()) {
      const rp = this.restPos.get(name);
      if (rp) bone.position.copy(rp);
      const rq = this.restQuat.get(name);
      if (rq) bone.quaternion.copy(rq);
      const rs = this.restScale.get(name);
      if (rs) bone.scale.copy(rs);
    }

    const rootBone = this.bonesByName.get('Root');
    if (rootBone) {
      if (pose.rootPosition) {
        rootBone.position.x += pose.rootPosition[0];
        rootBone.position.y += pose.rootPosition[1];
        rootBone.position.z += pose.rootPosition[2];
      }
      if (pose.rootRotation) {
        jointDegToQuaternion('Root', pose.rootRotation, this.virtualManifest, tmpQ, this.restLocalMap);
        const rq = this.restQuat.get('Root');
        if (rq) rootBone.quaternion.copy(rq).multiply(tmpQ);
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
        const rq = this.restQuat.get(boneName);
        if (rq) bone.quaternion.copy(rq).multiply(tmpQ);
        else bone.quaternion.copy(tmpQ);
      }
    }

    this.sceneRoot.updateMatrixWorld(true);
    for (const skel of this.skeletons) skel.update();
  }

  /** Applies the model-level transform (static-mode manipulation / framing). */
  setRootTransform(t: ExternalRootTransform): void {
    this.root.position.set(t.position[0], t.position[1], t.position[2]);
    this.root.rotation.set(
      THREE.MathUtils.degToRad(t.rotationDeg[0]),
      THREE.MathUtils.degToRad(t.rotationDeg[1]),
      THREE.MathUtils.degToRad(t.rotationDeg[2])
    );
    this.root.scale.setScalar(Math.max(0.05, t.scale));
  }

  /**
   * Switches display mode. `original` and `skeleton` restore the EXACT
   * snapshotted material instances — materials are never rebuilt or patched.
   */
  setViewMode(mode: ExternalViewMode): void {
    if (this.disposed) return;
    this.currentViewMode = mode;
    if (mode === 'original' || mode === 'skeleton') {
      for (const [mesh, mat] of this.materialSnapshot.entries()) mesh.material = mat;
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

  /** World-space bounding box of the posed model (for camera framing). */
  getWorldBox(): THREE.Box3 {
    this.sceneRoot.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(this.sceneRoot);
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
    for (const m of materials) {
      for (const key of Object.keys(m)) {
        const v = (m as unknown as Record<string, unknown>)[key];
        if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
      }
    }
    for (const t of textures) t.dispose();
    for (const m of materials) m.dispose();
    for (const g of geometries) g.dispose();
    this.clayMaterial?.dispose();
    this.wireMaterial?.dispose();
    this.clayMaterial = null;
    this.wireMaterial = null;
  }
}
