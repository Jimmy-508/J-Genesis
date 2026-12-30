import * as THREE from 'three';
import { JOINT_SPEC_BY_BONE } from './rigSchema';
import type { GizmoSpace, IkChainId, PoseDomain } from './types';

export type GizmoAxis = 'x' | 'y' | 'z';

export interface SkeletonGizmoCallbacks {
  onSelectBone: (boneName: string) => void;
  onRotateBoneAxis: (boneName: string, axis: GizmoAxis, deltaDeg: number, space: GizmoSpace) => void;
  onRotateStart: (boneName: string) => void;
  onRotateEnd: (boneName: string) => void;
  onDragIkTarget: (chainId: IkChainId, worldPos: [number, number, number]) => void;
  onDragIkStart: (chainId: IkChainId) => void;
  onDragIkEnd: (chainId: IkChainId) => void;
}

const COLOR_LEFT = 0x3b82f6; // Tech blue
const COLOR_RIGHT = 0xf59e0b; // Amber/Orange
const COLOR_CENTER = 0x94a3b8; // Slate silver
const COLOR_SELECTED = 0xd4a853; // Champagne gold
const COLOR_LOCKED = 0xef4444; // Crimson

/**
 * Non-destructive 3D Skeleton X-Ray Overlay, Interactive 3D FK Rotation Rings,
 * and Draggable 3D IK End-Effector Handles (Phase 2 Section IV).
 * Never alters any material on the character meshes!
 */
export class SkeletonVisualizer {
  readonly group = new THREE.Group();
  private readonly linesMesh: THREE.LineSegments;
  private readonly linePositions: Float32Array;
  private readonly bonePairs: Array<[THREE.Bone, THREE.Bone]> = [];
  private jointInstanced: THREE.InstancedMesh | null = null;
  private jointMat: THREE.MeshBasicMaterial;
  private jointBoneOrder: string[] = [];
  private jointBaseRadius: number[] = [];
  private readonly bonesByName = new Map<string, THREE.Bone>();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuatIdent = new THREE.Quaternion();
  private readonly tmpColor = new THREE.Color();

  // 3D FK Rotation Gizmo Rings (X red, Y green, Z blue)
  private readonly gizmoGroup = new THREE.Group();
  private readonly gizmoRings: Array<{ axis: GizmoAxis; mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private readonly localAxesHelper = new THREE.AxesHelper(0.11);

  // 3D IK Target Handles (Hands & Feet)
  private readonly ikGroup = new THREE.Group();
  private readonly ikHandles = new Map<IkChainId, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();

  // Live state
  private visible = false;
  private selectedBone: string | null = 'head';
  private gizmoSpace: GizmoSpace = 'local';
  private gizmoEnabled = false;

  // Active drag state (isolates pointer from OrbitControls & body picking!)
  private activeGizmoAxis: GizmoAxis | null = null;
  private activeIkChain: IkChainId | null = null;
  private dragStartAngleRad = 0;
  private dragLastAngleRad = 0;
  private dragCenterScreen = new THREE.Vector2();
  private dragPlane = new THREE.Plane();
  private dragHitPoint = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

  constructor() {
    this.group.name = 'JG_SkeletonOverlay';
    this.group.visible = false;

    // Pre-allocate bone line geometry (max 64 segments)
    this.linePositions = new Float32Array(64 * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
      depthWrite: false,
    });
    this.linesMesh = new THREE.LineSegments(lineGeo, lineMat);
    this.linesMesh.frustumCulled = false;
    this.linesMesh.renderOrder = 910;
    this.group.add(this.linesMesh);

    this.jointMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });

    // Build 3-axis 3D FK Rotation Gizmo Rings
    this.gizmoGroup.name = 'JG_FkGizmo';
    this.gizmoGroup.visible = false;
    const ringGeo = new THREE.TorusGeometry(0.125, 0.0065, 10, 48);
    const specs: Array<{ axis: GizmoAxis; color: number; rot: [number, number, number] }> = [
      { axis: 'x', color: 0xef4444, rot: [0, Math.PI / 2, 0] },
      { axis: 'y', color: 0x22c55e, rot: [Math.PI / 2, 0, 0] },
      { axis: 'z', color: 0x3b82f6, rot: [0, 0, 0] },
    ];
    for (const s of specs) {
      const mat = new THREE.MeshBasicMaterial({
        color: s.color,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      mesh.renderOrder = 960;
      mesh.userData = { gizmoAxis: s.axis };
      this.gizmoGroup.add(mesh);
      this.gizmoRings.push({ axis: s.axis, mesh, mat });
    }
    (this.localAxesHelper.material as THREE.Material).depthTest = false;
    this.localAxesHelper.renderOrder = 955;
    this.gizmoGroup.add(this.localAxesHelper);
    this.group.add(this.gizmoGroup);

    // Build 4 interactive IK octahedral handles
    this.ikGroup.name = 'JG_IkHandles';
    const octGeo = new THREE.OctahedronGeometry(0.036, 0);
    const ikChains: Array<{ id: IkChainId; color: number }> = [
      { id: 'leftHand', color: 0x38bdf8 },
      { id: 'rightHand', color: 0xfbbf24 },
      { id: 'leftFoot', color: 0x60a5fa },
      { id: 'rightFoot', color: 0xfb923c },
    ];
    for (const c of ikChains) {
      const mat = new THREE.MeshBasicMaterial({
        color: c.color,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(octGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 970;
      mesh.userData = { ikChainId: c.id };
      this.ikGroup.add(mesh);
      this.ikHandles.set(c.id, { mesh, mat });
    }
    this.group.add(this.ikGroup);
  }

  bindRig(bonesByName: Map<string, THREE.Bone>): void {
    // Dispose previous InstancedMesh (1 draw call for all 57 joints -> preserves 60 FPS!)
    if (this.jointInstanced) {
      this.group.remove(this.jointInstanced);
      this.jointInstanced.geometry.dispose();
      this.jointInstanced = null;
    }
    this.jointBoneOrder = [];
    this.jointBaseRadius = [];
    this.bonesByName.clear();
    this.bonePairs.length = 0;

    for (const [name, bone] of bonesByName.entries()) {
      this.bonesByName.set(name, bone);
      this.jointBoneOrder.push(name);
      const isFinger = /^(thumb|index|middle|ring|pinky)_/.test(name);
      const radius = name === 'Root' ? 0.022 : isFinger ? 0.0065 : 0.0145;
      this.jointBaseRadius.push(radius);

      if (bone.parent && (bone.parent as THREE.Bone).isBone && bone.parent.name !== 'Root') {
        this.bonePairs.push([bone.parent as THREE.Bone, bone]);
      } else if (bone.parent?.name === 'Root' && bone.name === 'pelvis') {
        this.bonePairs.push([bone.parent as THREE.Bone, bone]);
      }
    }

    const unitSphere = new THREE.SphereGeometry(1, 10, 10);
    this.jointInstanced = new THREE.InstancedMesh(unitSphere, this.jointMat, Math.max(1, this.jointBoneOrder.length));
    this.jointInstanced.frustumCulled = false;
    this.jointInstanced.renderOrder = 920;
    this.jointInstanced.visible = this.visible;
    this.group.add(this.jointInstanced);
    this.linesMesh.geometry.setDrawRange(0, this.bonePairs.length * 2);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.group.visible = visible || this.gizmoEnabled || this.hasAnyActiveIk();
    this.linesMesh.visible = visible;
    if (this.jointInstanced) this.jointInstanced.visible = visible;
  }

  setXray(xray: boolean): void {
    (this.linesMesh.material as THREE.LineBasicMaterial).depthTest = !xray;
    this.jointMat.depthTest = !xray;
  }

  setGizmoMode(enabled: boolean, space: GizmoSpace): void {
    this.gizmoEnabled = enabled;
    this.gizmoSpace = space;
    this.gizmoGroup.visible = enabled && Boolean(this.selectedBone && this.bonesByName.has(this.selectedBone));
    this.group.visible = this.visible || this.gizmoEnabled || this.hasAnyActiveIk();
  }

  setSelectedBone(boneName: string | null): void {
    this.selectedBone = boneName;
    this.gizmoGroup.visible = this.gizmoEnabled && Boolean(boneName && this.bonesByName.has(boneName));
  }

  private hasAnyActiveIk(): boolean {
    for (const h of this.ikHandles.values()) {
      if (h.mesh.visible) return true;
    }
    return false;
  }

  isDragging(): boolean {
    return this.activeGizmoAxis !== null || this.activeIkChain !== null;
  }

  /**
   * Syncs joint sphere positions, bone lines, gizmo transform, and IK handle locations with live rig.
   */
  sync(pose: PoseDomain, camera: THREE.Camera): void {
    // Update IK handles visibility & position
    let anyIk = false;
    for (const [chainId, handle] of this.ikHandles.entries()) {
      const chain = pose.ikChains?.[chainId];
      const show = Boolean(chain?.enabled);
      handle.mesh.visible = show;
      if (show && chain) {
        anyIk = true;
        handle.mesh.position.set(chain.target[0], chain.target[1], chain.target[2]);
        handle.mat.color.setHex(chain.pinned ? 0x22c55e : chainId.startsWith('left') ? 0x38bdf8 : 0xfbbf24);
      }
    }

    this.group.visible = this.visible || this.gizmoEnabled || anyIk;
    if (!this.group.visible) return;

    const locks = pose.jointLocks ?? {};
    if (this.visible && this.jointInstanced) {
      for (let i = 0; i < this.jointBoneOrder.length; i++) {
        const name = this.jointBoneOrder[i];
        const bone = this.bonesByName.get(name);
        if (!bone) continue;
        // O(1) read from already-updated bone.matrixWorld (avoids 171 redundant ancestor walks/frame!)
        this.tmpA.setFromMatrixPosition(bone.matrixWorld);
        const spec = JOINT_SPEC_BY_BONE.get(name);
        let mult = 1.0;
        if (name === this.selectedBone) {
          this.tmpColor.setHex(COLOR_SELECTED);
          mult = 1.45;
        } else if (locks[name]) {
          this.tmpColor.setHex(COLOR_LOCKED);
          mult = 1.15;
        } else {
          this.tmpColor.setHex(
            spec?.side === 'left' ? COLOR_LEFT : spec?.side === 'right' ? COLOR_RIGHT : COLOR_CENTER
          );
        }
        const r = this.jointBaseRadius[i] * mult;
        this.tmpScale.set(r, r, r);
        this.tmpMat.compose(this.tmpA, this.tmpQuatIdent, this.tmpScale);
        this.jointInstanced.setMatrixAt(i, this.tmpMat);
        this.jointInstanced.setColorAt(i, this.tmpColor);
      }
      this.jointInstanced.instanceMatrix.needsUpdate = true;
      if (this.jointInstanced.instanceColor) this.jointInstanced.instanceColor.needsUpdate = true;

      let ptr = 0;
      for (const [parentB, childB] of this.bonePairs) {
        this.tmpA.setFromMatrixPosition(parentB.matrixWorld);
        this.tmpB.setFromMatrixPosition(childB.matrixWorld);
        this.linePositions[ptr++] = this.tmpA.x;
        this.linePositions[ptr++] = this.tmpA.y;
        this.linePositions[ptr++] = this.tmpA.z;
        this.linePositions[ptr++] = this.tmpB.x;
        this.linePositions[ptr++] = this.tmpB.y;
        this.linePositions[ptr++] = this.tmpB.z;
      }
      (this.linesMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Position 3D FK Rotation Gizmo at selected bone with screen-consistent scale
    if (this.gizmoEnabled && this.selectedBone && this.bonesByName.has(this.selectedBone)) {
      const bone = this.bonesByName.get(this.selectedBone)!;
      this.tmpA.setFromMatrixPosition(bone.matrixWorld);
      this.gizmoGroup.position.copy(this.tmpA);
      if (this.gizmoSpace === 'local') {
        bone.matrixWorld.decompose(this.tmpB, this.tmpQ, this.tmpScale);
        this.gizmoGroup.quaternion.copy(this.tmpQ);
      } else {
        this.gizmoGroup.quaternion.identity();
      }
      const dist = camera.position.distanceTo(this.tmpA);
      const isFinger = /^(thumb|index|middle|ring|pinky)_/.test(this.selectedBone);
      const scale = Math.max(0.28, Math.min(1.5, dist * (isFinger ? 0.16 : 0.38)));
      this.gizmoGroup.scale.setScalar(scale);
      this.gizmoGroup.visible = true;
    } else {
      this.gizmoGroup.visible = false;
    }
  }

  /** Lightweight camera-only update so orbiting does not re-upload 57 bone matrices every frame */
  syncCameraScale(camera: THREE.Camera): void {
    if (!this.gizmoGroup.visible || !this.selectedBone) return;
    const dist = camera.position.distanceTo(this.gizmoGroup.position);
    const isFinger = /^(thumb|index|middle|ring|pinky)_/.test(this.selectedBone);
    const scale = Math.max(0.28, Math.min(1.5, dist * (isFinger ? 0.16 : 0.38)));
    this.gizmoGroup.scale.setScalar(scale);
  }

  /**
   * Attempts to capture a pointerdown on an IK handle, FK Gizmo ring, or Skeleton joint sphere.
   * Returns true if captured (caller MUST pause OrbitControls & suppress body picking!).
   */
  handlePointerDown(
    ndcX: number,
    ndcY: number,
    clientX: number,
    clientY: number,
    rect: DOMRect,
    camera: THREE.Camera,
    callbacks: SkeletonGizmoCallbacks
  ): boolean {
    if (!this.group.visible) return false;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    // Priority 1: Active IK target handles
    const visibleIkMeshes = [...this.ikHandles.values()].filter((h) => h.mesh.visible).map((h) => h.mesh);
    if (visibleIkMeshes.length > 0) {
      const ikHits = this.raycaster.intersectObjects(visibleIkMeshes, false);
      if (ikHits.length > 0) {
        const chainId = ikHits[0].object.userData.ikChainId as IkChainId;
        this.activeIkChain = chainId;
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), ikHits[0].object.position);
        callbacks.onDragIkStart(chainId);
        return true;
      }
    }

    // Priority 2: 3D FK Rotation Gizmo Rings
    if (this.gizmoGroup.visible && this.selectedBone) {
      const ringMeshes = this.gizmoRings.map((r) => r.mesh);
      const ringHits = this.raycaster.intersectObjects(ringMeshes, false);
      if (ringHits.length > 0) {
        const axis = ringHits[0].object.userData.gizmoAxis as GizmoAxis;
        this.activeGizmoAxis = axis;
        // Project gizmo center to screen coordinates for intuitive circular drag
        this.tmpA.copy(this.gizmoGroup.position).project(camera);
        this.dragCenterScreen.set(
          rect.left + ((this.tmpA.x + 1) / 2) * rect.width,
          rect.top + ((1 - this.tmpA.y) / 2) * rect.height
        );
        this.dragStartAngleRad = Math.atan2(
          clientY - this.dragCenterScreen.y,
          clientX - this.dragCenterScreen.x
        );
        this.dragLastAngleRad = this.dragStartAngleRad;
        for (const r of this.gizmoRings) {
          r.mat.opacity = r.axis === axis ? 1.0 : 0.28;
        }
        callbacks.onRotateStart(this.selectedBone);
        return true;
      }
    }

    // Priority 3: Clickable Skeleton Joint Spheres (single InstancedMesh raycast)
    if (this.visible && this.jointInstanced) {
      const jHits = this.raycaster.intersectObject(this.jointInstanced, false);
      if (jHits.length > 0 && typeof jHits[0].instanceId === 'number') {
        const boneName = this.jointBoneOrder[jHits[0].instanceId];
        if (boneName) {
          callbacks.onSelectBone(boneName);
          return true;
        }
      }
    }

    return false;
  }

  handlePointerMove(
    ndcX: number,
    ndcY: number,
    clientX: number,
    clientY: number,
    camera: THREE.Camera,
    callbacks: SkeletonGizmoCallbacks
  ): boolean {
    if (this.activeIkChain) {
      this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) {
        callbacks.onDragIkTarget(this.activeIkChain, [
          +this.dragHitPoint.x.toFixed(4),
          +this.dragHitPoint.y.toFixed(4),
          +this.dragHitPoint.z.toFixed(4),
        ]);
      }
      return true;
    }

    if (this.activeGizmoAxis && this.selectedBone) {
      const curAngle = Math.atan2(
        clientY - this.dragCenterScreen.y,
        clientX - this.dragCenterScreen.x
      );
      let deltaRad = curAngle - this.dragLastAngleRad;
      if (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
      if (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
      this.dragLastAngleRad = curAngle;
      const deltaDeg = THREE.MathUtils.radToDeg(deltaRad);
      if (Math.abs(deltaDeg) > 0.01) {
        callbacks.onRotateBoneAxis(this.selectedBone, this.activeGizmoAxis, deltaDeg, this.gizmoSpace);
      }
      return true;
    }

    return false;
  }

  handlePointerUp(callbacks: SkeletonGizmoCallbacks): boolean {
    if (this.activeIkChain) {
      const cid = this.activeIkChain;
      this.activeIkChain = null;
      callbacks.onDragIkEnd(cid);
      return true;
    }
    if (this.activeGizmoAxis) {
      const bone = this.selectedBone;
      this.activeGizmoAxis = null;
      for (const r of this.gizmoRings) r.mat.opacity = 0.88;
      if (bone) callbacks.onRotateEnd(bone);
      return true;
    }
    return false;
  }
}
