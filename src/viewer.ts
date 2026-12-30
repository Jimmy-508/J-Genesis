import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraPreset } from './types';

export interface CameraTargetProviders {
  getHeadTarget: () => THREE.Vector3;
  getRightHandTarget: () => THREE.Vector3;
  getRightElbowTarget: () => THREE.Vector3;
  getShoulderCenterTarget: () => THREE.Vector3;
  getHeightMeters: () => number;
}

export class ViewportScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private readonly host: HTMLElement;
  private readonly resizeObserver: ResizeObserver;
  private providers: CameraTargetProviders | null = null;
  private currentPreset: CameraPreset = 'front';
  private rafId = 0;

  // FPS tracking
  private fpsFrames = 0;
  private fpsLastTime = performance.now();
  private lastFps = 0;
  private onFpsUpdate: ((fps: number) => void) | null = null;
  private onBeforeRender: (() => void) | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    // Optimal pixel ratio for crisp rendering and sustained >=45 FPS on Intel UHD Graphics 630
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Update shadow map on demand when geometry/pose changes (saves full shadow pass on pure orbit frames!)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1b1f28);

    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.04, 30);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.18;
    this.controls.maxDistance = 6.5;
    this.controls.screenSpacePanning = true;

    this.setupWorldLighting();
    this.setupStageFloor();
    this.setCameraPreset('front');

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(host);
    this.startLoop();
  }

  /**
   * Fixed world-space studio 3-point cel lighting (RENDERING.md):
   * Key light casts clean shadows without acne; cool opposite fill + rim accent
   * highlight facial planes, clavicles, pecs, deltoids, abs, and hair layers.
   */
  private setupWorldLighting(): void {
    const keyLight = new THREE.DirectionalLight(0xfff7ee, 2.35);
    keyLight.position.set(2.2, 3.1, 2.7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 9.0;
    keyLight.shadow.camera.left = -1.35;
    keyLight.shadow.camera.right = 1.35;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.3;
    keyLight.shadow.bias = -0.00015;
    keyLight.shadow.normalBias = 0.022;
    this.scene.add(keyLight);

    // Cool fill light from back-left to separate shadow planes & muscle definition
    const fillLight = new THREE.DirectionalLight(0x9ab5df, 0.72);
    fillLight.position.set(-2.5, 1.5, -1.7);
    this.scene.add(fillLight);

    // Low hemisphere base for natural shadow legibility
    const hemi = new THREE.HemisphereLight(0xdce6f5, 0x353b48, 0.40);
    this.scene.add(hemi);
  }

  private setupStageFloor(): void {
    const floorGeo = new THREE.CircleGeometry(1.45, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x222733,
      roughness: 0.95,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.001;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(2.4, 24, 0x3d4759, 0x2b3240);
    grid.position.y = 0.0;
    this.scene.add(grid);
  }

  setTargetProviders(providers: CameraTargetProviders): void {
    this.providers = providers;
  }

  setFpsCallback(cb: (fps: number) => void): void {
    this.onFpsUpdate = cb;
  }

  setBeforeRenderCallback(cb: () => void): void {
    this.onBeforeRender = cb;
  }

  getLastFps(): number {
    return this.lastFps;
  }

  getCurrentPreset(): CameraPreset {
    return this.currentPreset;
  }

  markShadowDirty(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Moves camera and OrbitControls rotation target to the requested framing preset.
   * Never alters character parameters or pose.
   */
  setCameraPreset(preset: CameraPreset): void {
    this.currentPreset = preset;
    const h = this.providers ? this.providers.getHeightMeters() : 1.74;
    const midY = h * 0.505;
    const fullDist = h * 1.98;
    const head = this.providers ? this.providers.getHeadTarget() : new THREE.Vector3(0, 1.60, 0.08);
    const rHand = this.providers
      ? this.providers.getRightHandTarget()
      : new THREE.Vector3(-0.48, 1.04, 0.28);
    const rElbow = this.providers
      ? this.providers.getRightElbowTarget()
      : new THREE.Vector3(-0.37, 1.20, 0.02);
    const shCenter = this.providers
      ? this.providers.getShoulderCenterTarget()
      : new THREE.Vector3(0, 1.39, 0.02);

    const setOrbitFull = (azDeg: number) => {
      const rad = (azDeg * Math.PI) / 180;
      this.controls.target.set(0, midY, 0.04);
      this.camera.position.set(
        Math.sin(rad) * fullDist,
        midY + 0.05,
        0.04 + Math.cos(rad) * fullDist
      );
    };

    switch (preset) {
      case 'front':
        setOrbitFull(0);
        break;
      case 'frontLeft45':
        // Subject's front-left 45° (camera on +X/+Z)
        setOrbitFull(45);
        break;
      case 'leftSide':
        setOrbitFull(90);
        break;
      case 'backLeft45':
        setOrbitFull(135);
        break;
      case 'back':
        setOrbitFull(180);
        break;
      case 'backRight45':
        setOrbitFull(-135);
        break;
      case 'rightSide':
      case 'side':
        setOrbitFull(-90);
        break;
      case 'frontRight45':
        setOrbitFull(-45);
        break;
      case 'topDown':
        // Full-body overhead inspection view
        this.controls.target.set(0, midY, 0.04);
        this.camera.position.set(0, h + 1.55, 0.36);
        break;
      case 'shoulderTopDown':
        // Tight overhead view right over left & right shoulders + collar + armpits (for Test IV clipping check!)
        this.controls.target.set(0, shCenter.y + 0.02, shCenter.z + 0.02);
        this.camera.position.set(0, shCenter.y + 0.88, shCenter.z + 0.16);
        break;
      case 'bottomUp':
        // Low-angle upward perspective (checks hems, cuffs, chin underside, soles)
        this.controls.target.set(0, midY + 0.05, 0.04);
        this.camera.position.set(0.35, 0.14, 2.35);
        break;
      case 'faceFront':
        this.controls.target.set(head.x, head.y, head.z);
        this.camera.position.set(head.x, head.y + 0.01, head.z + 0.66);
        break;
      case 'faceSide':
        this.controls.target.set(head.x, head.y - 0.015, head.z + 0.04);
        this.camera.position.set(head.x - 0.64, head.y - 0.01, head.z + 0.04);
        break;
      case 'hairCloseup':
        // 3/4 upper-front closeup highlighting layered 3D male short hair, bangs, crown & sideburns
        this.controls.target.set(head.x, head.y + 0.045, head.z - 0.01);
        this.camera.position.set(head.x + 0.40, head.y + 0.24, head.z + 0.48);
        break;
      case 'upperBody':
        // Athletic torso, shoulders, chest, abs & arms framing
        this.controls.target.set(0, h * 0.72, 0.04);
        this.camera.position.set(0.28, h * 0.74, 1.48);
        break;
      case 'rightHand':
        this.controls.target.set(rHand.x, rHand.y - 0.01, rHand.z);
        this.camera.position.set(rHand.x - 0.24, rHand.y + 0.05, rHand.z + 0.34);
        break;
      case 'rightArmBend':
        // Focused framing of right shoulder, bicep/tricep, elbow bend & right hand
        this.controls.target.set(rElbow.x + 0.02, rElbow.y + 0.05, rElbow.z + 0.08);
        this.camera.position.set(rElbow.x - 0.48, rElbow.y + 0.22, rElbow.z + 0.72);
        break;
      case 'feet':
        this.controls.target.set(0, 0.08, 0.08);
        this.camera.position.set(0, 0.24, 0.92);
        break;
    }

    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.renderOnce();
  }

  resetView(): void {
    this.setCameraPreset('front');
  }

  orbitBy(deltaAzimuthRad: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaAzimuthRad);
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  renderOnce(): void {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  private handleResize(): void {
    const width = Math.max(this.host.clientWidth, 160);
    const height = Math.max(this.host.clientHeight, 160);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderOnce();
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      this.onBeforeRender?.();
      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      this.fpsFrames++;
      const elapsed = now - this.fpsLastTime;
      if (elapsed >= 500) {
        this.lastFps = Math.round((this.fpsFrames * 1000) / elapsed);
        this.fpsFrames = 0;
        this.fpsLastTime = now;
        this.onFpsUpdate?.(this.lastFps);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
